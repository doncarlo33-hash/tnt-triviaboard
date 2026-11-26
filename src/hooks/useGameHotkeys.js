import { useEffect } from 'react';

export function useGameHotkeys({
  modalQuestion,
  activeQuestion,
  handleUndo,
  setShowHotkeyGuide,
  closeQuestionModal,
  setRevealAnswer,
  restartQuestionTimer,
  toggleQuestionTimer,
  toggleAnswersLocked,
  showBoardOnDisplay,
  showLeaderboardOnDisplay,
  setRoundStage,
}) {
  useEffect(() => {
    function handleKeyDown(event) {
      const tag = event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }

      if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        handleUndo();
        return;
      }

      switch (event.key) {
        case '?':
          setShowHotkeyGuide((prev) => !prev);
          break;
        case 'Escape':
          if (modalQuestion) closeQuestionModal();
          break;
        case ' ':
          if (activeQuestion) {
            event.preventDefault();
            setRevealAnswer(!activeQuestion.revealAnswer);
          }
          break;
        case 'r':
        case 'R':
          if (activeQuestion) restartQuestionTimer();
          break;
        case 'p':
        case 'P':
          if (activeQuestion && toggleQuestionTimer) {
            event.preventDefault();
            toggleQuestionTimer();
          }
          break;
        case 'k':
        case 'K':
          if (activeQuestion && toggleAnswersLocked) {
            event.preventDefault();
            toggleAnswersLocked();
          }
          break;
        case 'b':
        case 'B':
          showBoardOnDisplay();
          break;
        case 'l':
        case 'L':
          showLeaderboardOnDisplay();
          break;
        case '1':
          if (activeQuestion) setRoundStage('question');
          break;
        case '2':
          if (activeQuestion) setRoundStage('answer');
          break;
        case '3':
          if (activeQuestion) setRoundStage('teams');
          break;
        default:
          break;
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    modalQuestion,
    activeQuestion,
    handleUndo,
    setShowHotkeyGuide,
    closeQuestionModal,
    setRevealAnswer,
    restartQuestionTimer,
    toggleQuestionTimer,
    toggleAnswersLocked,
    showBoardOnDisplay,
    showLeaderboardOnDisplay,
    setRoundStage,
  ]);
}

