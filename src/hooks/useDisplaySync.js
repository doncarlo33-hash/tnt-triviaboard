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
  const lastBroadcastTimeRef = useRef(0);
  const lastRawStateRef = useRef(null);

  // Persist game state to localStorage (debounced)
  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (error) {
        console.error("Could not save game state", error);
        window.alert("The game state could not be saved. Large media files are now stored separately; try uploading that media again.");
      }
    }, 300);
    return () => window.clearTimeout(timeoutId);
  }, [state]);

  // Persist roomId to localStorage so the display screen can pick it up immediately
  useEffect(() => {
    if (roomId && !isDisplayScreen && !isPlayerScreen) {
      window.localStorage.setItem('trivia_active_room_id', roomId);
    }
  }, [roomId, isDisplayScreen, isPlayerScreen]);

  // Fast cross-tab sync for display window using BroadcastChannel
  useEffect(() => {
    const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('trivia-state-sync')
      : null;

    if (isDisplayScreen) {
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

      // Fallback polling for initial load or unsupported browsers
      const interval = setInterval(() => {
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
        clearInterval(interval);
      };
    } else {
      if (channel) {
        channel.postMessage({ type: 'STATE_UPDATE', state, roomId });
      }
      return () => {
        if (channel) channel.close();
      };
    }
  }, [isDisplayScreen, state, roomId, setState, setBroadcastRoomId]);

  // Apply theme class to body whenever settings change, and push to display window
  useEffect(() => {
    applyThemeToBody(theme);

    const displayWindow = displayWindowRef.current || window.__triviaDisplayWindow;
    if (displayWindow && !displayWindow.closed && displayWindow.__triviaDisplayControls?.setTheme) {
      displayWindow.__triviaDisplayControls.setTheme(theme);
    }
  }, [theme, displayWindowRef]);

  // Auto-clear awardMoment overlay after duration
  useEffect(() => {
    if (!state.awardMoment) {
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
  }, [state.awardMoment?.id, setState]);

  // Auto-transition armed Double Tap to "used" once its category completes
  useEffect(() => {
    if (currentCategoryIndex === null) {
      return;
    }
    setState((current) => {
      let changed = false;
      const draft = structuredClone(current);
      draft.teams.forEach((team) => {
        if (
          team.doubleTapStatus === "armed" &&
          team.doubleTapCategoryIndex !== null &&
          team.doubleTapCategoryIndex < currentCategoryIndex
        ) {
          team.doubleTapStatus = "used";
          changed = true;
        }
      });
      return changed ? draft : current;
    });
  }, [currentCategoryIndex, setState]);
}

