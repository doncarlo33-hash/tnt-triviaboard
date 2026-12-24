import { useEffect, useRef } from 'react';
import { STORAGE_KEY, AWARD_MOMENT_DURATION_MS } from '../config.js';
import { normalizeState } from '../utils/state.js';
import { applyThemeToBody } from '../settingsStore.js';

export function useDisplaySync({
  state,
  setState,
  roomId,
  isDisplayScreen,
  isPlayerScreen,
  setBroadcastRoomId,
  theme,
  displayWindowRef,
  currentCategoryIndex,
}) {
  const isHostScreen = !isDisplayScreen && !isPlayerScreen;
  const lastBroadcastTimeRef = useRef(0);
  const lastRawStateRef = useRef(null);
  const channelRef = useRef(null);

  // Persist game state to localStorage (Admin / Host only, debounced)
  useEffect(() => {
    if (!isHostScreen) return undefined;
    const timeoutId = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (error) {
        console.error("Could not save game state", error);
        window.alert("The game state could not be saved. Large media files are now stored separately; try uploading that media again.");
      }
    }, 300);
    return () => window.clearTimeout(timeoutId);
  }, [state, isHostScreen]);

  // Persist roomId to localStorage so the display screen can pick it up immediately
  useEffect(() => {
    if (roomId && isHostScreen) {
      window.localStorage.setItem('trivia_active_room_id', roomId);
    }
  }, [roomId, isHostScreen]);

  // Keep a single persistent BroadcastChannel open for the lifetime of the screen
  useEffect(() => {
    if (isPlayerScreen) return undefined;

    const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('trivia-state-sync')
      : null;
    channelRef.current = channel;

    if (!isDisplayScreen) {
      return () => {
        if (channel) channel.close();
        channelRef.current = null;
      };
    }

    if (channel) {
      channel.onmessage = (event) => {
        if (event.data?.type === 'STATE_UPDATE') {
          lastBroadcastTimeRef.current = Date.now();
          setState(event.data.state);
          if (event.data.roomId) {
            setBroadcastRoomId(event.data.roomId);
          }
        }
      };
    }

    // Fallback polling for initial load or browsers without BroadcastChannel
    const interval = window.setInterval(() => {
      if (Date.now() - lastBroadcastTimeRef.current < 2000) {
        return;
      }
      try {
        const rawState = window.localStorage.getItem(STORAGE_KEY);
        if (rawState && rawState !== lastRawStateRef.current) {
          lastRawStateRef.current = rawState;
          const parsed = JSON.parse(rawState);
          setState(normalizeState(parsed));
        }
        const rawSettings = window.localStorage.getItem('trivia-scoreboard-settings');
        if (rawSettings) {
          const { theme: storedTheme } = JSON.parse(rawSettings);
          if (storedTheme) applyThemeToBody(storedTheme);
        }
        const storedRoomId = window.localStorage.getItem('trivia_active_room_id');
        if (storedRoomId) {
          setBroadcastRoomId((prev) => (storedRoomId !== prev ? storedRoomId : prev));
        }
      } catch (e) {}
    }, 1000);

    return () => {
      if (channel) channel.close();
      channelRef.current = null;
      window.clearInterval(interval);
    };
  }, [isDisplayScreen, isPlayerScreen, setState, setBroadcastRoomId]);

  // Admin screen pushes state updates through the persistent BroadcastChannel
  useEffect(() => {
    if (!isHostScreen) return;
    channelRef.current?.postMessage({ type: 'STATE_UPDATE', state, roomId });
  }, [isHostScreen, state, roomId]);

  // Apply theme class to body whenever settings change, and push to display window
  useEffect(() => {
    if (isPlayerScreen) return;
    applyThemeToBody(theme);

    const displayWindow = displayWindowRef.current || window.__triviaDisplayWindow;
    if (displayWindow && !displayWindow.closed && displayWindow.__triviaDisplayControls?.setTheme) {
      displayWindow.__triviaDisplayControls.setTheme(theme);
    }
  }, [theme, displayWindowRef, isPlayerScreen]);

  // Auto-clear awardMoment overlay after duration (Host only)
  useEffect(() => {
    if (!isHostScreen || !state.awardMoment) {
      return undefined;
    }

    const awardMomentId = state.awardMoment.id;
    const timeoutId = window.setTimeout(() => {
      setState((current) => {
        if (current.awardMoment?.id !== awardMomentId) {
          return current;
        }
        const draft = structuredClone(current);
        draft.awardMoment = null;
        return draft;
      });
    }, AWARD_MOMENT_DURATION_MS);

    return () => window.clearTimeout(timeoutId);
  }, [isHostScreen, state.awardMoment?.id, setState]);

  // Auto-transition armed Double Tap to "used" once its category completes (Host only)
  useEffect(() => {
    if (!isHostScreen || currentCategoryIndex === null) {
      return;
    }
    setState((current) => {
      const needsUpdate = current.teams.some(
        (team) =>
          team.doubleTapStatus === "armed" &&
          team.doubleTapCategoryIndex !== null &&
          team.doubleTapCategoryIndex < currentCategoryIndex
      );
      if (!needsUpdate) return current;

      const draft = structuredClone(current);
      draft.teams.forEach((team) => {
        if (
          team.doubleTapStatus === "armed" &&
          team.doubleTapCategoryIndex !== null &&
          team.doubleTapCategoryIndex < currentCategoryIndex
        ) {
          team.doubleTapStatus = "used";
        }
      });
      return draft;
    });
  }, [isHostScreen, currentCategoryIndex, setState]);
}
