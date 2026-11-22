import { useRef, useCallback } from 'react';
import { SCREEN_PARAM } from '../config.js';

function getDisplayUrl() {
  const url = new URL(window.location.href);
  url.searchParams.set(SCREEN_PARAM, "display");
  return url.toString();
}

function waitForDisplayControls(displayWindow) {
  return new Promise((resolve) => {
    let attempts = 0;

    function checkControls() {
      const controls = displayWindow?.__triviaDisplayControls;
      if (controls) {
        resolve(controls);
        return;
      }
      attempts += 1;
      if (attempts >= 10) {
        resolve(null);
        return;
      }
      window.setTimeout(checkControls, 100);
    }

    checkControls();
  });
}

export function useDisplayWindow(updateState) {
  const displayWindowRef = useRef(null);

  const openOrGetDisplayWindow = useCallback(() => {
    const knownWindow = displayWindowRef.current || window.__triviaDisplayWindow;
    if (knownWindow && !knownWindow.closed) {
      displayWindowRef.current = knownWindow;
      return knownWindow;
    }

    displayWindowRef.current = window.open(getDisplayUrl(), "trivia-display");
    return displayWindowRef.current;
  }, []);

  const openDisplayScreen = useCallback(() => {
    displayWindowRef.current = openOrGetDisplayWindow();
  }, [openOrGetDisplayWindow]);

  const magicDisplayLaunch = useCallback(async () => {
    try {
      if ('getScreenDetails' in window) {
        const screenDetails = await window.getScreenDetails();
        const externalScreen = screenDetails.screens.find((s) => s !== screenDetails.currentScreen) || screenDetails.currentScreen;

        const features = [
          `left=${externalScreen.availLeft}`,
          `top=${externalScreen.availTop}`,
          `width=${externalScreen.availWidth}`,
          `height=${externalScreen.availHeight}`,
          `popup=1`,
          `fullscreen=1`,
        ].join(',');

        const win = window.open(getDisplayUrl(), "trivia-display", features);
        displayWindowRef.current = win;
      } else {
        alert("Your browser doesn't support the Multi-Screen Window Placement API. Falling back to normal open.");
        openDisplayScreen();
      }
    } catch (err) {
      console.error("Magic launch failed:", err);
      openDisplayScreen();
    }
  }, [openDisplayScreen]);

  const toggleDisplayFullscreen = useCallback(async () => {
    const displayWindow = openOrGetDisplayWindow();

    if (displayWindow && displayWindow.__triviaDisplayControls) {
      const succeeded = await displayWindow.__triviaDisplayControls.toggleFullscreen();
      if (!succeeded) {
        window.alert("The browser blocked fullscreen. Please click the button again.");
      }
      return;
    }

    const controls = await waitForDisplayControls(displayWindow);
    if (!controls) {
      window.alert("The display screen is still loading. Try Display Fullscreen again in a moment.");
      return;
    }

    const succeeded = await controls.toggleFullscreen();
    if (!succeeded) {
      window.alert("The browser blocked fullscreen because the window was still loading. Click Display Fullscreen again now that it is open.");
    }
  }, [openOrGetDisplayWindow]);

  const setOpeningMusicPlaying = useCallback((isPlaying) => {
    const controls = (displayWindowRef.current || window.__triviaDisplayWindow)?.__triviaDisplayControls;
    if (isPlaying) {
      controls?.playOpeningMusic?.();
    } else {
      controls?.pauseOpeningMusic?.();
    }

    updateState((draft) => {
      draft.openingMusicPlaying = isPlaying;
      return draft;
    });
  }, [updateState]);

  const startOpeningGame = useCallback(() => {
    displayWindowRef.current?.__triviaDisplayControls?.pauseOpeningMusic?.();
    updateState((draft) => {
      draft.hasStartedGame = true;
      draft.openingMusicPlaying = false;
      draft.activeQuestion = null;
      draft.displayView = "board";
      return draft;
    });
  }, [updateState]);

  const showOpeningScreen = useCallback(() => {
    updateState((draft) => {
      draft.hasStartedGame = false;
      draft.activeQuestion = null;
      draft.displayView = "board";
      return draft;
    });
  }, [updateState]);

  const showEndGameOnDisplay = useCallback(() => {
    const controls = (displayWindowRef.current || window.__triviaDisplayWindow)?.__triviaDisplayControls;
    controls?.playEndGameMusic?.();

    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "endGame";
      draft.openingMusicPlaying = false;
      return draft;
    });
  }, [updateState]);

  return {
    displayWindowRef,
    openDisplayScreen,
    magicDisplayLaunch,
    toggleDisplayFullscreen,
    setOpeningMusicPlaying,
    startOpeningGame,
    showOpeningScreen,
    showEndGameOnDisplay,
  };
}

