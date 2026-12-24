import { lazy, Suspense, useMemo, useRef, useState, useCallback } from "react";
import { STORAGE_KEY, QUESTION_TIMER_SECONDS } from './config.js';
import { getScreenMode, numberOrZero, getTeamTotal, getClampedFinalWagerPair, parseQuestionRows, getQuestionMediaTarget, computeRemainingSeconds, updateFinalWager, getFirstPlaceTiedTeams } from './utils/helpers.js';
import { createDefaultState, normalizeState, loadState, getCurrentCategoryIndex, getActiveQuestion, getRankedTeams, createTeam, createDefaultTieBreaker } from './utils/state.js';
import { saveMediaFile, inlineGameMediaRefs, storeInlineGameMediaRefs } from './utils/media.js';
import { audioEngine } from './utils/audio.js';
import { useRemoteHost } from './utils/remote.js';
import { useSettings } from './settingsStore.js';
import { generateSingleCategory } from './utils/ai.js';
import { loadAiStudioData, sampleStyleExamples, getAvoidAnswersList } from './utils/aiStudioStore.js';
import { useDisplaySync } from './hooks/useDisplaySync.js';
import { useSpotifyAutoDuck } from './hooks/useSpotifyAutoDuck.js';
import { useDisplayWindow } from './hooks/useDisplayWindow.js';
import { useGameHotkeys } from './hooks/useGameHotkeys.js';

import RoundController from './components/RoundController.jsx';
import QuestionCard from './components/QuestionCard.jsx';
import ScoreboardPanel, { DoubleTapCell } from './components/ScoreboardPanel.jsx';
import FinalRoundPanel from './components/FinalRoundPanel.jsx';
import { updateTeamDoubleTap } from './utils/teams.js';
import QuestionModal from './components/QuestionModal.jsx';
import GameBoard from './components/GameBoard.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { PlayerJoinQR } from './components/DisplayViews.jsx';

const PlayerScreen = lazy(() => import('./components/PlayerScreen.jsx'));
const DisplayScreen = lazy(() => import('./components/DisplayScreen.jsx'));
const BackgroundEffects = lazy(() => import('./components/BackgroundEffects.jsx'));
const SettingsPanel = lazy(() => import('./components/SettingsPanel.jsx'));
const AudioSetupModal = lazy(() => import('./components/AudioSetupModal.jsx'));
const HotkeyGuide = lazy(() => import('./components/HotkeyGuide.jsx'));
const TieBreakerModal = lazy(() => import('./components/TieBreakerModal.jsx'));
const PublishLeaderboardModal = lazy(() => import('./components/PublishLeaderboardModal.jsx'));
const AiStudioPanel = lazy(() => import('./components/AiStudioPanel.jsx'));

const LoadingFallback = (
  <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-soft)', fontFamily: 'var(--body)' }}>
    Loading…
  </div>
);

export default function App() {
  const screen = getScreenMode();
  if (screen === "player") {
    return (
      <ErrorBoundary>
        <Suspense fallback={LoadingFallback}>
          <PlayerScreen />
        </Suspense>
      </ErrorBoundary>
    );
  }
  return <HostOrDisplayApp isDisplayScreen={screen === "display"} />;
}

function HostOrDisplayApp({ isDisplayScreen }) {
  const isPlayerScreen = false;
  const [state, setState] = useState(() => loadState(STORAGE_KEY));
  const { settings, updateSettings, serverAiConfigured } = useSettings();
  const [modalQuestion, setModalQuestion] = useState(null);
  const [adminView, setAdminView] = useState("board");
  const [finalAdminQuestionIndex, setFinalAdminQuestionIndex] = useState(0);
  const [showAudioSetup, setShowAudioSetup] = useState(false);
  const [showHotkeyGuide, setShowHotkeyGuide] = useState(false);
  const [showHostQR, setShowHostQR] = useState(false);
  const [showTieBreakerModal, setShowTieBreakerModal] = useState(false);
  const [showPublishLeaderboardModal, setShowPublishLeaderboardModal] = useState(false);
  const [tieAlertContext, setTieAlertContext] = useState(null); // null | 'final' | 'endGame'
  const [aiFillingCategoryIndex, setAiFillingCategoryIndex] = useState(null);
  const [undoCount, setUndoCount] = useState(0);
  const undoStackRef = useRef([]);
  const lastCoalesceRef = useRef({ key: null, time: 0 });

  const updateState = useCallback((updater, options = {}) => {
    const now = Date.now();
    const coalesceKey = options?.coalesceKey || null;
    const shouldCoalesce =
      Boolean(coalesceKey) &&
      lastCoalesceRef.current.key === coalesceKey &&
      now - lastCoalesceRef.current.time < 1500;

    lastCoalesceRef.current = { key: coalesceKey, time: now };

    setState((current) => {
      const clonedCurrent = structuredClone(current);
      const nextState = updater(clonedCurrent);
      if (options?.recordUndo !== false && !shouldCoalesce) {
        undoStackRef.current.push(current);
        if (undoStackRef.current.length > 30) {
          undoStackRef.current.shift();
        }
        setUndoCount(undoStackRef.current.length);
      }
      return nextState || clonedCurrent;
    });
  }, []);

  // WebRTC Remote Host
  const handleIncomingMessage = useCallback((msg) => {
    if (msg && msg.type === 'CLAIM_TEAM' && msg.teamId && msg.playerId) {
      updateState(draft => {
        if (!draft.teamClaims) draft.teamClaims = {};
        for (const [tId, pId] of Object.entries(draft.teamClaims)) {
          if (pId === msg.playerId) delete draft.teamClaims[tId];
        }
        draft.teamClaims[msg.teamId] = msg.playerId;
      });
    }
    else if (msg && msg.type === 'RELEASE_TEAM' && msg.teamId && msg.playerId) {
      updateState(draft => {
        if (draft.teamClaims && draft.teamClaims[msg.teamId] === msg.playerId) {
          delete draft.teamClaims[msg.teamId];
        }
      });
    }
    else if (msg && msg.type === 'SUBMIT_ANSWER' && msg.teamId) {
      updateState(draft => {
        if (
          !draft.activeQuestion ||
          draft.activeQuestion.answersLocked ||
          draft.activeQuestion.revealAnswer ||
          draft.activeQuestion.showTeams
        ) {
          return draft;
        }
        if (!draft.submittedAnswers) {
          draft.submittedAnswers = {};
        }
        draft.submittedAnswers[msg.teamId] = msg.answer;
      });
    }
    else if (msg && msg.type === 'SUBMIT_FINAL_WAGERS' && msg.teamId && Array.isArray(msg.wagers)) {
      updateState(draft => {
        updateFinalWager(draft, 0, msg.teamId, msg.wagers[0]);
        updateFinalWager(draft, 1, msg.teamId, msg.wagers[1]);
        if (!draft.finalWagersSubmitted) draft.finalWagersSubmitted = {};
        draft.finalWagersSubmitted[msg.teamId] = true;
      });
    }
    else if (msg && msg.type === 'REGISTER_TEAM' && msg.teamName && msg.playerId) {
      updateState(draft => {
        if (!draft.allowSelfRegister) return draft;
        const cleanName = String(msg.teamName).trim().slice(0, 40);
        if (!cleanName) return draft;
        if (!draft.teamClaims) draft.teamClaims = {};
        const existingTeam = draft.teams.find(t => t.name.trim().toLowerCase() === cleanName.toLowerCase());
        if (existingTeam) {
          if (!draft.teamClaims[existingTeam.id] || draft.teamClaims[existingTeam.id] === msg.playerId) {
            for (const [tId, pId] of Object.entries(draft.teamClaims)) {
              if (pId === msg.playerId) delete draft.teamClaims[tId];
            }
            draft.teamClaims[existingTeam.id] = msg.playerId;
          }
          return draft;
        }
        const newTeam = createTeam(cleanName);
        draft.teams.push(newTeam);
        for (const [tId, pId] of Object.entries(draft.teamClaims)) {
          if (pId === msg.playerId) delete draft.teamClaims[tId];
        }
        draft.teamClaims[newTeam.id] = msg.playerId;
      });
    }
    else if (msg && msg.type === 'SUBMIT_TIEBREAKER' && msg.teamId && msg.guess !== undefined) {
      updateState(draft => {
        if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
        if (draft.tieBreaker.revealResult) return draft;
        if (!draft.tieBreaker.guesses) draft.tieBreaker.guesses = {};
        draft.tieBreaker.guesses[msg.teamId] = String(msg.guess).trim();
      });
    }
  }, [updateState]);


  const { roomId, connectionCount } = useRemoteHost(state, handleIncomingMessage, !isDisplayScreen && !isPlayerScreen);
  const [broadcastRoomId, setBroadcastRoomId] = useState(null);

  const rankedTeams = useMemo(() => getRankedTeams(state.teams), [state.teams]);
  const firstPlaceTie = useMemo(() => getFirstPlaceTiedTeams(rankedTeams), [rankedTeams]);
  const currentCategoryIndex = useMemo(() => getCurrentCategoryIndex(state.categories), [state.categories]);
  const activeQuestion = useMemo(() => getActiveQuestion(state), [state.activeQuestion, state.categories, state.finalRound.questions]);

  const {
    displayWindowRef,
    magicDisplayLaunch,
    toggleDisplayFullscreen,
    setOpeningMusicPlaying,
    startOpeningGame,
    showOpeningScreen,
    showEndGameOnDisplay,
  } = useDisplayWindow(updateState);

  useDisplaySync({
    state,
    setState,
    roomId,
    isDisplayScreen,
    isPlayerScreen,
    setBroadcastRoomId,
    theme: settings.theme,
    displayWindowRef,
    currentCategoryIndex,
  });

  useSpotifyAutoDuck({
    enabled: !isDisplayScreen && !isPlayerScreen,
    activeQuestion,
    settings,
  });

  function handleUndo() {
    if (undoStackRef.current.length > 0) {
      const prevState = undoStackRef.current.pop();
      lastCoalesceRef.current = { key: null, time: 0 };
      setUndoCount(undoStackRef.current.length);
      setState(prevState);
    }
  }

  useGameHotkeys({
    modalQuestion,
    activeQuestion: state.activeQuestion,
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
  });

  function resetGame() {
    const confirmed = window.confirm("Reset the board, teams, wagers, and scores?");
    if (!confirmed) {
      return;
    }
    setState(createDefaultState());
    setAdminView("board");
    setModalQuestion(null);
  }

  function startGameOver() {
    const confirmed = window.confirm("Start this game over? Questions, answers, and media will stay loaded.");
    if (!confirmed) {
      return;
    }
    updateState((draft) => {
      draft.categories.forEach(c => {
        c.titleRevealed = false;
        c.questions.forEach(q => {
          q.answered = false;
          q.awardedTeamIds = [];
          q.awardedPoints = {};
        });
      });
      draft.teams.forEach(t => {
        t.tb = 0; t.dbl = 0; t.doubleTapStatus = "ready"; t.doubleTapCategoryIndex = null;
        t.rounds = [0, 0, 0, 0, 0, 0]; t.f1 = 0; t.f2 = 0; t.boost = 0;
      });
      draft.activeQuestion = null;
      draft.awardMoment = null;
      draft.displayView = "board";
      draft.displayCategoryIndex = 0;
      draft.hasStartedGame = false;
      draft.openingMusicPlaying = false;
      draft.submittedAnswers = {};
      draft.finalWagersSubmitted = {};
      draft.tieBreaker = createDefaultTieBreaker();
      if (draft.finalRound && draft.finalRound.questions) {
        draft.finalRound.questions.forEach(q => {
          q.wagers = {}; q.correctTeamIds = [];
        });
      }
      return draft;
    });
    setAdminView("board");
    setModalQuestion(null);
  }

  async function exportGame() {
    try {
      const exportState = await inlineGameMediaRefs(state);
      const blob = new Blob([JSON.stringify(exportState, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "tnt-trivia-game.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Could not export game state", error);
      window.alert("The game could not be exported.");
    }
  }

  function importGame(event) {
    const [file] = event.target.files || [];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const importedState = await storeInlineGameMediaRefs(JSON.parse(reader.result));
        setState(normalizeState(importedState));
        setModalQuestion(null);
      } catch (error) {
        console.error(error);
        window.alert("That file could not be imported.");
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  }

  async function importQuestionsSpreadsheet(event) {
    const [file] = event.target.files || [];
    if (!file) {
      return;
    }

    try {
      const [XLSX, buffer] = await Promise.all([
        import("xlsx"),
        file.arrayBuffer(),
      ]);
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "" });
      const imported = parseQuestionRows(rows);

      updateState((draft) => {
        imported.forEach((entry) => {
          if (entry.kind === "category") {
            const category = draft.categories[entry.categoryIndex];
            if (category && entry.title) {
              category.title = entry.title;
            }
            return;
          }

          if (entry.kind === "final") {
            const finalQuestion = draft.finalRound.questions[entry.questionIndex];
            if (!finalQuestion) {
              return;
            }
            finalQuestion.title = entry.title || finalQuestion.title;
            finalQuestion.text = entry.prompt || finalQuestion.text;
            finalQuestion.answer = entry.answer || finalQuestion.answer;
            finalQuestion.notes = entry.notes || finalQuestion.notes;
            return;
          }

          if (entry.kind === "tieBreaker") {
            if (!draft.tieBreaker) {
              draft.tieBreaker = createDefaultTieBreaker();
            }
            draft.tieBreaker.prompt = entry.prompt || draft.tieBreaker.prompt;
            draft.tieBreaker.targetAnswer = entry.answer || draft.tieBreaker.targetAnswer;
            draft.tieBreaker.guesses = {};
            draft.tieBreaker.revealResult = false;
            draft.tieBreaker.winnerTeamId = null;
            return;
          }

          const category = draft.categories[entry.categoryIndex];
          if (category && entry.categoryTitle) {
            category.title = entry.categoryTitle;
          }

          const question = category?.questions?.[entry.questionIndex];
          if (!question) {
            return;
          }
          question.text = entry.prompt || question.text;
          question.answer = entry.answer || question.answer;
          question.notes = entry.notes || question.notes;
        });
        return draft;
      });
    } catch (error) {
      console.error(error);
      window.alert("The spreadsheet could not be imported. Use columns like Category, Value, Prompt, and Answer.");
    }

    event.target.value = "";
  }

  async function importQuestionMediaFiles(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) {
      return;
    }

    try {
      const importedFiles = await Promise.all(
        files.map(async (file) => {
          const target = getQuestionMediaTarget(file);
          if (!target) {
            return null;
          }
          return {
            ...target,
            mediaRef: await saveMediaFile(file),
          };
        }),
      );
      const matchedFiles = importedFiles.filter(Boolean);

      if (matchedFiles.length === 0) {
        window.alert("No media files matched a round and point value. Use names like 1.10.png, 2-60.mp3, Round 3 boost.mp4, or 4_20 question.jpg.");
        event.target.value = "";
        return;
      }

      updateState((draft) => {
        matchedFiles.forEach((entry) => {
          const question = draft.categories?.[entry.categoryIndex]?.questions?.[entry.questionIndex];
          if (!question) {
            return;
          }
          if (entry.mediaType === "image") {
            question.imageUrl = entry.mediaRef;
          }
          if (entry.mediaType === "audio") {
            question.audioUrl = entry.mediaRef;
          }
          if (entry.mediaType === "video") {
            question.videoUrl = entry.mediaRef;
          }
        });
        return draft;
      });
    } catch (error) {
      console.error(error);
      window.alert("The media files could not be imported.");
    }

    event.target.value = "";
  }

  async function downloadSpreadsheetTemplate() {
    try {
      const XLSX = await import("xlsx");
      const rows = [];
      for (let c = 1; c <= 6; c += 1) {
        const catTitle = state.categories?.[c - 1]?.title || `Category ${c}`;
        rows.push({ Category: c, Value: "", "Category Title": catTitle, Prompt: "", Answer: "", Notes: "" });
        [10, 20, 30, 40, 50, 60, "BOOST"].forEach((val) => {
          rows.push({
            Category: c,
            Value: val,
            "Category Title": "",
            Prompt: "",
            Answer: "",
            Notes: "",
          });
        });
      }
      rows.push({ Category: "Final 1", Value: "", "Category Title": "Final Category 1", Prompt: "", Answer: "", Notes: "" });
      rows.push({ Category: "Final 2", Value: "", "Category Title": "Final Category 2", Prompt: "", Answer: "", Notes: "" });
      rows.push({ Category: "Tie Breaker", Value: "", "Category Title": "Tie Breaker", Prompt: "", Answer: "", Notes: "" });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Trivia Questions");
      XLSX.writeFile(wb, "tnt-trivia-template.xlsx");
    } catch (err) {
      console.error("Failed to generate spreadsheet template", err);
      window.alert("Could not generate the spreadsheet template.");
    }
  }

  function createActiveTimerFields() {
    const duration = Math.max(5, numberOrZero(settings.questionTimerSeconds) || QUESTION_TIMER_SECONDS);
    const autoStart = settings.autoStartTimer !== false;
    return {
      timerDuration: duration,
      timerRemaining: duration,
      timerRunning: autoStart,
      timerStartedAt: autoStart ? Date.now() : null,
      answersLocked: false,
    };
  }

  function freezeQuestionTimer(aq) {
    if (!aq) return;
    aq.timerRemaining = computeRemainingSeconds(aq, Date.now());
    aq.timerRunning = false;
    aq.timerStartedAt = null;
  }

  function findNextUnasked(currentCatIdx, currentQIdx) {
    const cats = state.categories || [];
    for (let offset = 0; offset < cats.length; offset += 1) {
      const catIdx = (currentCatIdx + offset) % cats.length;
      const questions = cats[catIdx]?.questions || [];
      const startQ = offset === 0 ? currentQIdx + 1 : 0;
      for (let qIdx = startQ; qIdx < questions.length; qIdx += 1) {
        if (catIdx === currentCatIdx && qIdx === currentQIdx) continue;
        if (!questions[qIdx].answered) {
          return { categoryIndex: catIdx, questionIndex: qIdx };
        }
      }
    }
    for (let qIdx = 0; qIdx < currentQIdx; qIdx += 1) {
      if (!cats[currentCatIdx]?.questions?.[qIdx]?.answered) {
        return { categoryIndex: currentCatIdx, questionIndex: qIdx };
      }
    }
    return null;
  }

  function openQuestionModal(categoryIndex, questionIndex) {
    setModalQuestion({ categoryIndex, questionIndex });
    const timerFields = createActiveTimerFields();
    setState((current) => {
      const draft = structuredClone(current);
      draft.activeQuestion = {
        type: "board",
        categoryIndex,
        questionIndex,
        revealAnswer: false,
        showTeams: false,
        fullscreenImage: false,
        mediaPlayTrigger: 0,
        timerRestartKey: 0,
        selectedTeamIds: [],
        ...timerFields,
      };
      draft.displayView = "board";
      draft.submittedAnswers = {};
      return draft;
    });
  }

  function openNextUnaskedQuestion(categoryIndex, questionIndex) {
    const nextTarget = findNextUnasked(categoryIndex, questionIndex);
    const timerFields = createActiveTimerFields();
    updateState((draft) => {
      const currentQ = draft.categories?.[categoryIndex]?.questions?.[questionIndex];
      if (currentQ) {
        currentQ.answered = true;
      }
      if (nextTarget) {
        draft.activeQuestion = {
          type: "board",
          categoryIndex: nextTarget.categoryIndex,
          questionIndex: nextTarget.questionIndex,
          revealAnswer: false,
          showTeams: false,
          fullscreenImage: false,
          mediaPlayTrigger: 0,
          timerRestartKey: 0,
          selectedTeamIds: [],
          ...timerFields,
        };
        draft.displayView = "board";
        draft.submittedAnswers = {};
      } else {
        draft.activeQuestion = null;
        draft.displayView = "board";
      }
      return draft;
    });
    setModalQuestion(nextTarget);
  }

  function closeQuestionModal() {
    if (!modalQuestion) {
      return;
    }
    const { categoryIndex, questionIndex } = modalQuestion;
    updateState((draft) => {
      const question = draft.categories?.[categoryIndex]?.questions?.[questionIndex];
      if (question) {
        question.answered = true;
      }
      draft.activeQuestion = null;
      draft.displayView = "board";
      return draft;
    });
    setModalQuestion(null);
  }

  function getQuestionAwardedDelta(question, team, categoryIndex) {
    const recorded = question.awardedPoints?.[team.id];
    if (typeof recorded === "number" && Number.isFinite(recorded)) {
      return recorded;
    }
    if (question.kind === "booster") {
      return question.points;
    }
    const multiplier = team.doubleTapCategoryIndex === categoryIndex ? 2 : 1;
    return question.points * multiplier;
  }

  function revokeQuestionTeamScore(categoryIndex, questionIndex, teamId) {
    updateState((draft) => {
      const question = draft.categories?.[categoryIndex]?.questions?.[questionIndex];
      if (!question || !Array.isArray(question.awardedTeamIds) || !question.awardedTeamIds.includes(teamId)) {
        return draft;
      }
      const team = draft.teams.find((entry) => entry.id === teamId);
      if (team) {
        const delta = getQuestionAwardedDelta(question, team, categoryIndex);
        if (question.kind === "booster") {
          team.boost = Math.max(0, numberOrZero(team.boost) - delta);
        } else {
          team.rounds[categoryIndex] = Math.max(0, numberOrZero(team.rounds[categoryIndex]) - delta);
        }
      }
      question.awardedTeamIds = question.awardedTeamIds.filter((id) => id !== teamId);
      if (question.awardedPoints && typeof question.awardedPoints === "object") {
        delete question.awardedPoints[teamId];
      }
      return draft;
    });
  }

  function resetQuestion(categoryIndex, questionIndex) {
    updateState((draft) => {
      const question = draft.categories?.[categoryIndex]?.questions?.[questionIndex];
      if (!question) {
        return draft;
      }
      const awardedIds = Array.isArray(question.awardedTeamIds) ? question.awardedTeamIds : [];
      awardedIds.forEach((teamId) => {
        const team = draft.teams.find((entry) => entry.id === teamId);
        if (!team) return;
        const delta = getQuestionAwardedDelta(question, team, categoryIndex);
        if (question.kind === "booster") {
          team.boost = Math.max(0, numberOrZero(team.boost) - delta);
        } else {
          team.rounds[categoryIndex] = Math.max(0, numberOrZero(team.rounds[categoryIndex]) - delta);
        }
      });
      question.answered = false;
      question.awardedTeamIds = [];
      question.awardedPoints = {};

      if (
        draft.activeQuestion?.type === "board" &&
        draft.activeQuestion.categoryIndex === categoryIndex &&
        draft.activeQuestion.questionIndex === questionIndex
      ) {
        draft.activeQuestion.revealAnswer = false;
        draft.activeQuestion.showTeams = false;
        draft.activeQuestion.selectedTeamIds = [];
      }
      return draft;
    });
  }

  function resetCategory(categoryIndex) {
    const category = state.categories?.[categoryIndex];
    if (!category) return;
    const confirmed = window.confirm(
      `Reset Category ${categoryIndex + 1} ("${category.title}")? This will mark all questions in this category as unasked and roll back Round ${categoryIndex + 1} scores.`
    );
    if (!confirmed) return;

    updateState((draft) => {
      const draftCategory = draft.categories?.[categoryIndex];
      if (!draftCategory) return draft;

      draftCategory.questions.forEach((question) => {
        if (question.kind === "booster" && Array.isArray(question.awardedTeamIds)) {
          question.awardedTeamIds.forEach((teamId) => {
            const team = draft.teams.find((entry) => entry.id === teamId);
            if (team) {
              const delta = getQuestionAwardedDelta(question, team, categoryIndex);
              team.boost = Math.max(0, numberOrZero(team.boost) - delta);
            }
          });
        }
        question.answered = false;
        question.awardedTeamIds = [];
        question.awardedPoints = {};
      });

      draft.teams.forEach((team) => {
        team.rounds[categoryIndex] = 0;
        if (team.doubleTapCategoryIndex === categoryIndex) {
          team.doubleTapStatus = "ready";
          team.doubleTapCategoryIndex = null;
        }
      });

      if (draft.activeQuestion?.type === "board" && draft.activeQuestion.categoryIndex === categoryIndex) {
        draft.activeQuestion = null;
      }
      return draft;
    });

    if (modalQuestion?.categoryIndex === categoryIndex) {
      setModalQuestion(null);
    }
  }

  function applyBoardScore(teamIds, categoryIndex, question) {
    updateState((draft) => {
      if (!Array.isArray(teamIds) || teamIds.length === 0) {
        return draft;
      }

      const draftQuestion = draft.categories?.[categoryIndex]?.questions?.find((entry) => entry.id === question.id);
      if (!draftQuestion) {
        return draft;
      }

      const awardedTeamIds = Array.isArray(draftQuestion.awardedTeamIds) ? draftQuestion.awardedTeamIds : [];
      const nextTeamIds = [...new Set(teamIds)].filter(
        (teamId) => draft.teams.some((team) => team.id === teamId) && !awardedTeamIds.includes(teamId),
      );
      if (nextTeamIds.length === 0) {
        return draft;
      }

      if (!draftQuestion.awardedPoints || typeof draftQuestion.awardedPoints !== "object") {
        draftQuestion.awardedPoints = {};
      }

      const recipients = [];
      nextTeamIds.forEach((teamId) => {
        const team = draft.teams.find((entry) => entry.id === teamId);
        if (!team) {
          return;
        }

        if (draftQuestion.kind === "booster") {
          const delta = draftQuestion.points;
          team.boost += delta;
          draftQuestion.awardedPoints[teamId] = delta;
          recipients.push({ teamId, name: team.name, delta, total: getTeamTotal(team) });
          return;
        }

        const multiplier =
          team.doubleTapStatus === "armed" && team.doubleTapCategoryIndex === categoryIndex ? 2 : 1;
        const delta = draftQuestion.points * multiplier;
        team.rounds[categoryIndex] += delta;
        draftQuestion.awardedPoints[teamId] = delta;
        recipients.push({ teamId, name: team.name, delta, total: getTeamTotal(team) });
      });

      if (nextTeamIds.length > 0) {
        audioEngine.play('award');
      }

      draftQuestion.awardedTeamIds = [...new Set([...awardedTeamIds, ...nextTeamIds])];

      draft.awardMoment = {
        id: crypto.randomUUID(),
        title: draftQuestion.kind === "booster" ? "Booster Awarded" : `${draftQuestion.points} Point Question`,
        recipients,
      };
      if (
        draft.activeQuestion?.type === "board" &&
        draft.activeQuestion.categoryIndex === categoryIndex &&
        draft.activeQuestion.questionIndex === draft.categories?.[categoryIndex]?.questions?.findIndex((entry) => entry.id === draftQuestion.id)
      ) {
        draft.activeQuestion.revealAnswer = false;
        draft.activeQuestion.showTeams = true;
        draft.activeQuestion.selectedTeamIds = [];
      }
      return draft;
    });
  }

  function setActiveFinalQuestion(questionIndex) {
    const timerFields = createActiveTimerFields();
    updateState((draft) => {
      draft.activeQuestion = {
        type: "final",
        questionIndex,
        revealAnswer: false,
        showTeams: false,
        fullscreenImage: false,
        mediaPlayTrigger: 0,
        timerRestartKey: 0,
        selectedTeamIds: [],
        ...timerFields,
      };
      draft.displayView = "board";
      draft.submittedAnswers = {};
      return draft;
    });
  }

  function setRevealAnswer(revealAnswer) {
    updateState((draft) => {
      if (!draft.activeQuestion) {
        return draft;
      }
      draft.activeQuestion.revealAnswer = revealAnswer;
      if (revealAnswer) {
        draft.activeQuestion.showTeams = false;
        draft.activeQuestion.fullscreenImage = false;
        draft.activeQuestion.answersLocked = true;
        freezeQuestionTimer(draft.activeQuestion);
      }
      return draft;
    });
  }

  function setShowTeams(showTeams) {
    updateState((draft) => {
      if (!draft.activeQuestion) {
        return draft;
      }
      draft.activeQuestion.showTeams = showTeams;
      if (showTeams) {
        draft.activeQuestion.revealAnswer = false;
        draft.activeQuestion.fullscreenImage = false;
        draft.activeQuestion.answersLocked = true;
        freezeQuestionTimer(draft.activeQuestion);
      }
      return draft;
    });
  }

  function setRoundStage(stage) {
    updateState((draft) => {
      if (!draft.activeQuestion) {
        return draft;
      }

      draft.displayView = "board";
      if (stage === "question") {
        const duration = Math.max(5, numberOrZero(settings.questionTimerSeconds) || QUESTION_TIMER_SECONDS);
        const autoStart = settings.autoStartTimer !== false;
        draft.activeQuestion.revealAnswer = false;
        draft.activeQuestion.showTeams = false;
        draft.activeQuestion.fullscreenImage = false;
        draft.activeQuestion.answersLocked = false;
        draft.activeQuestion.timerDuration = duration;
        draft.activeQuestion.timerRemaining = duration;
        draft.activeQuestion.timerRunning = autoStart;
        draft.activeQuestion.timerStartedAt = autoStart ? Date.now() : null;
        draft.activeQuestion.timerRestartKey = numberOrZero(draft.activeQuestion.timerRestartKey) + 1;
      }
      if (stage === "answer") {
        draft.activeQuestion.revealAnswer = true;
        draft.activeQuestion.showTeams = false;
        draft.activeQuestion.fullscreenImage = false;
        draft.activeQuestion.answersLocked = true;
        freezeQuestionTimer(draft.activeQuestion);
      }
      if (stage === "teams") {
        draft.activeQuestion.revealAnswer = false;
        draft.activeQuestion.showTeams = true;
        draft.activeQuestion.fullscreenImage = false;
        draft.activeQuestion.answersLocked = true;
        freezeQuestionTimer(draft.activeQuestion);
      }
      return draft;
    });
  }

  function restartQuestionTimer() {
    updateState((draft) => {
      if (!draft.activeQuestion) {
        return draft;
      }
      const duration = Math.max(5, numberOrZero(settings.questionTimerSeconds) || QUESTION_TIMER_SECONDS);
      draft.activeQuestion.timerDuration = duration;
      draft.activeQuestion.timerRemaining = duration;
      draft.activeQuestion.timerRunning = true;
      draft.activeQuestion.timerStartedAt = Date.now();
      draft.activeQuestion.answersLocked = false;
      draft.activeQuestion.timerRestartKey = numberOrZero(draft.activeQuestion.timerRestartKey) + 1;
      return draft;
    });
  }

  function toggleQuestionTimer() {
    updateState((draft) => {
      if (!draft.activeQuestion) return draft;
      const aq = draft.activeQuestion;
      if (aq.timerRunning) {
        freezeQuestionTimer(aq);
      } else {
        const currentRem = computeRemainingSeconds(aq, Date.now());
        aq.timerRemaining = currentRem > 0 ? currentRem : (numberOrZero(aq.timerDuration) || QUESTION_TIMER_SECONDS);
        aq.timerRunning = true;
        aq.timerStartedAt = Date.now();
      }
      return draft;
    });
  }

  function addQuestionTimerSeconds(delta = 15) {
    updateState((draft) => {
      if (!draft.activeQuestion) return draft;
      const aq = draft.activeQuestion;
      const currentRem = computeRemainingSeconds(aq, Date.now());
      const nextRem = Math.max(0, currentRem + delta);
      aq.timerRemaining = nextRem;
      aq.timerDuration = Math.max(numberOrZero(aq.timerDuration) || QUESTION_TIMER_SECONDS, nextRem);
      if (aq.timerRunning) {
        aq.timerStartedAt = Date.now();
      }
      if (nextRem > 0 && aq.answersLocked) {
        aq.answersLocked = false;
      }
      return draft;
    });
  }

  function toggleAnswersLocked() {
    updateState((draft) => {
      if (!draft.activeQuestion) return draft;
      draft.activeQuestion.answersLocked = !draft.activeQuestion.answersLocked;
      return draft;
    });
  }

  function openTieBreakerModal(preselectTeamIds = null) {
    const idsToSelect = Array.isArray(preselectTeamIds) && preselectTeamIds.length > 0
      ? preselectTeamIds
      : ((!state.tieBreaker?.teamIds || state.tieBreaker.teamIds.length === 0) && firstPlaceTie.isTied
          ? firstPlaceTie.tiedTeams.map((t) => t.id)
          : null);

    if (idsToSelect) {
      updateState((draft) => {
        if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
        draft.tieBreaker.teamIds = idsToSelect;
        return draft;
      });
    }
    setTieAlertContext(null);
    setShowTieBreakerModal(true);
  }

  function handleEndOfGameClick() {
    if (firstPlaceTie.isTied) {
      setTieAlertContext("endGame");
      return;
    }
    showEndGameOnDisplay();
  }

  function showTieBreakerOnDisplay() {
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "tieBreaker";
      return draft;
    });
    setModalQuestion(null);
  }

  async function handleAiFillCategory(categoryIndex) {
    if (!settings?.aiApiKey?.trim() && !serverAiConfigured) {
      window.alert('Please add your Google Gemini API Key in Settings first.');
      setAdminView('settings');
      return;
    }
    const targetCat = state.categories?.[categoryIndex];
    if (!targetCat) return;

    const hasExistingPrompts = targetCat.questions.some((q) => q.text?.trim());
    if (hasExistingPrompts) {
      const ok = window.confirm(`Replace existing questions in Category ${categoryIndex + 1} ("${targetCat.title}") with AI-generated clues? (Undoable with Ctrl+Z)`);
      if (!ok) return;
    }

    setAiFillingCategoryIndex(categoryIndex);
    try {
      const studioData = loadAiStudioData();
      const examples = sampleStyleExamples(studioData.archive, 20);
      const avoidAnswers = getAvoidAnswersList(studioData.archive, state, 160);
      const existingTitles = state.categories.map((c, idx) => (idx === categoryIndex ? '' : c.title));

      const generated = await generateSingleCategory(settings.aiApiKey, {
        categoryTitle: targetCat.title,
        existingCategoryTitles: existingTitles,
        styleProfile: studioData.styleProfile,
        customInstructions: studioData.customInstructions,
        examples,
        avoidAnswers,
      });

      updateState((draft) => {
        const draftCat = draft.categories?.[categoryIndex];
        if (!draftCat) return draft;
        draftCat.title = generated.title;
        draftCat.questions.forEach((q, qIdx) => {
          const src = generated.questions[qIdx];
          if (!src) return;
          q.text = src.prompt;
          q.answer = src.answer;
          q.notes = src.notes || '';
        });
        return draft;
      });
    } catch (err) {
      console.error(err);
      window.alert(`AI Fill failed: ${err.message}`);
    } finally {
      setAiFillingCategoryIndex(null);
    }
  }

  function setFullscreenImage(fullscreenImage) {
    updateState((draft) => {
      if (!draft.activeQuestion) {
        return draft;
      }
      draft.activeQuestion.fullscreenImage = fullscreenImage;
      return draft;
    });
  }

  function playActiveQuestionMedia() {
    updateState((draft) => {
      if (!draft.activeQuestion) {
        return draft;
      }
      draft.activeQuestion.mediaPlayTrigger = numberOrZero(draft.activeQuestion.mediaPlayTrigger) + 1;
      return draft;
    });
  }

  function setAwardSelectedTeamIds(selectedTeamIds) {
    updateState((draft) => {
      if (!draft.activeQuestion) {
        return draft;
      }
      draft.activeQuestion.selectedTeamIds = selectedTeamIds;
      return draft;
    });
  }

  function showPlayerJoinOnDisplay() {
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "playerJoin";
      return draft;
    });
  }

  function showBoardOnDisplay() {
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "board";
      return draft;
    });
  }

  function showLeaderboardOnDisplay() {
    audioEngine.play('swoosh');
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "leaderboard";
      return draft;
    });
  }

  function showSocialOnDisplay() {
    audioEngine.play('swoosh');
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "social";
      return draft;
    });
  }

  function showHalftimeOnDisplay() {
    audioEngine.play('swoosh');
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "halftime";
      return draft;
    });
  }

  function showFinalInstructionsOnDisplay() {
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "finalInstructions";
      return draft;
    });
  }

  function showRulesOnDisplay() {
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "rules";
      return draft;
    });
  }

  function showPostGameRecapOnDisplay() {
    updateState((draft) => {
      draft.activeQuestion = null;
      draft.displayView = "recap";
      draft.openingMusicPlaying = false;
      return draft;
    });
  }

  function showDisplayCategory(categoryIndex) {
    updateState((draft) => {
      draft.displayCategoryIndex = categoryIndex;
      draft.activeQuestion = null;
      draft.displayView = "board";
      return draft;
    });
  }

  function applyFinalResults(questionIndex) {
    const question = state.finalRound.questions[questionIndex];
    if (!question) {
      return;
    }

    const projectedTeams = state.teams.map((team) => {
      const wagerPair = getClampedFinalWagerPair(state.finalRound, team);
      const wager = wagerPair[questionIndex];
      const delta = question.correctTeamIds.includes(team.id) ? wager : wager * -1;
      return questionIndex === 0
        ? { ...team, f1: delta }
        : { ...team, f2: delta };
    });

    updateState((draft) => {
      const draftQuestion = draft.finalRound.questions[questionIndex];
      if (!draftQuestion) {
        return draft;
      }

      draft.teams.forEach((team) => {
        const wagerPair = getClampedFinalWagerPair(draft.finalRound, team);
        draft.finalRound.questions.forEach((entry, index) => {
          entry.wagers[team.id] = wagerPair[index];
        });
        const wager = wagerPair[questionIndex];
        const delta = draftQuestion.correctTeamIds.includes(team.id) ? wager : wager * -1;
        if (questionIndex === 0) {
          team.f1 = delta;
        } else {
          team.f2 = delta;
        }
      });
      return draft;
    });

    if (questionIndex === 1 && getFirstPlaceTiedTeams(projectedTeams).isTied) {
      setTieAlertContext("final");
    }
  }

  if (isDisplayScreen) {
    return (
      <ErrorBoundary>
        <Suspense fallback={LoadingFallback}>
          <BackgroundEffects />
          <DisplayScreen state={state} setState={setState} hostRoomId={roomId || broadcastRoomId} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      {showHostQR && (
        <div className="modal-backdrop" onClick={() => setShowHostQR(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ background: 'transparent', boxShadow: 'none' }}>
            <PlayerJoinQR roomId={roomId} />
            <button className="secondary-button" style={{ marginTop: '20px', width: '100%', background: '#111' }} onClick={() => setShowHostQR(false)}>Close</button>
          </div>
        </div>
      )}
      <div className="shell">
        <header className="hero studio-header">
          <div className="hero-top-row">
            <div className="hero-brand">
              <div>
                <p className="eyebrow">TNT Trivia Game Control Room</p>
                <h1>TNT Control Program</h1>
              </div>
              <div className="hero-status-badges">
                <span className="status-badge">
                  {!state.hasStartedGame
                    ? "🎬 Opening Screen"
                    : currentCategoryIndex !== null
                      ? `Round ${currentCategoryIndex + 1} of 6`
                      : "All Rounds Complete"}
                </span>
                <span className={`status-badge${connectionCount > 0 ? " live" : ""}`}>
                  {connectionCount > 0 ? `🟢 ${connectionCount} Connected` : "⚪ Remote Ready"}
                </span>
              </div>
            </div>

            <nav className="hero-nav-tabs" aria-label="Control views">
              <button type="button" className={`nav-tab-btn${adminView === "board" ? " active" : ""}`} onClick={() => setAdminView("board")}>
                📋 Board
              </button>
              <button type="button" className={`nav-tab-btn${adminView === "scoreboard" ? " active" : ""}`} onClick={() => setAdminView("scoreboard")}>
                🏆 Scoreboard ({state.teams.length})
              </button>
              <button type="button" className={`nav-tab-btn${adminView === "final" ? " active" : ""}`} onClick={() => setAdminView("final")}>
                🔥 Final Round
              </button>
              <button type="button" className={`nav-tab-btn${adminView === "aiStudio" ? " active" : ""}`} onClick={() => setAdminView("aiStudio")}>
                ✨ AI Studio
              </button>
              <button type="button" className={`nav-tab-btn${adminView === "settings" ? " active" : ""}`} onClick={() => setAdminView("settings")}>
                ⚙️ Settings
              </button>
            </nav>

            <div className="hero-quick-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={handleUndo}
                disabled={undoCount === 0}
                title="Undo last action (Ctrl+Z)"
              >
                ↩ Undo {undoCount > 0 ? `(${undoCount})` : ""}
              </button>
              <button type="button" className="primary-button" onClick={magicDisplayLaunch}>
                🚀 Launch Display
              </button>
              <button type="button" className="secondary-button" onClick={toggleDisplayFullscreen}>
                ⛶ Fullscreen
              </button>
            </div>
          </div>

          <div className="hero-utility-bar">
            <div className="utility-group">
              <button type="button" className="tiny-button" onClick={() => setOpeningMusicPlaying(!state.openingMusicPlaying)}>
                {state.openingMusicPlaying ? "⏸ Pause Intro Music" : "▶ Intro Music"}
              </button>
              {!state.hasStartedGame ? (
                <button type="button" className="primary-button utility-pill" onClick={startOpeningGame}>
                  🎬 Start Game
                </button>
              ) : (
                <button type="button" className="tiny-button" onClick={showOpeningScreen}>
                  🎬 Opening Screen
                </button>
              )}
              <button type="button" className="tiny-button" onClick={() => setShowAudioSetup(true)}>
                🔊 Audio Setup
              </button>
              <button type="button" className="tiny-button" onClick={() => setShowHotkeyGuide(true)}>
                ⌨️ Hotkeys (?)
              </button>
            </div>

            <div className="utility-group">
              <button type="button" className="tiny-button" onClick={() => setShowHostQR(true)}>
                📱 Player QR
              </button>
              <button type="button" className="tiny-button" onClick={() => {
                const url = new URL(window.location.href);
                url.searchParams.set('screen', 'player');
                url.searchParams.set('room', roomId);
                navigator.clipboard.writeText(url.toString());
                alert(`Copied Player Connect URL: ${url.toString()}`);
              }}>
                🔗 Copy Player Link
              </button>
              <button type="button" className="tiny-button" onClick={() => {
                const url = new URL(window.location.href);
                url.searchParams.set('screen', 'display');
                url.searchParams.set('room', roomId);
                navigator.clipboard.writeText(url.toString());
                alert(`Copied Remote Display URL: ${url.toString()}`);
              }}>
                🖥️ Copy Display Link
              </button>
            </div>

            <div className="utility-group">
              <button type="button" className="tiny-button" onClick={exportGame}>📤 Export JSON</button>
              <label className="tiny-button file-label" htmlFor="importFile">📥 Import JSON</label>
              <input id="importFile" type="file" accept=".json,application/json" hidden onChange={importGame} />
              <button type="button" className="tiny-button" onClick={startGameOver}>🔄 Start Over</button>
              <button type="button" className="tiny-button danger-outline-button" onClick={resetGame}>🗑️ Reset All</button>
            </div>
          </div>
        </header>

        <main className={`layout${adminView === "scoreboard" || adminView === "aiStudio" ? " layout-full" : ""}`}>
          {adminView === "board" ? (
            !state.hasStartedGame ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: '24px', textAlign: 'center', backgroundColor: 'var(--panel-bg)', borderRadius: '12px', padding: '40px', flex: '1 1 auto' }}>
                <div style={{ width: '320px', maxWidth: '100%', borderRadius: '16px', padding: '24px', background: 'radial-gradient(circle, rgba(255, 120, 48, 0.22), rgba(8, 11, 18, 0.92))', border: '1px solid rgba(255, 198, 72, 0.35)', boxShadow: '0 12px 36px rgba(0,0,0,0.45)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                  <img
                    src={settings.logoSrc || '/trivia-logo.png'}
                    alt="TNT Trivia logo"
                    onError={(e) => { e.currentTarget.src = '/trivia-logo.png'; }}
                    style={{ width: '190px', height: 'auto', objectFit: 'contain', filter: 'brightness(1.12) drop-shadow(0 0 22px rgba(255, 150, 56, 0.5))' }}
                  />
                  <img
                    src={settings.nameLogoSrc || '/tnt-name-transparent.png'}
                    alt="TNT Trivia"
                    onError={(e) => { e.currentTarget.src = '/tnt-name-transparent.png'; }}
                    style={{ width: '240px', maxWidth: '100%', height: 'auto', objectFit: 'contain', filter: 'brightness(0) invert(1) drop-shadow(0 0 12px rgba(255,255,255,0.4))' }}
                  />
                </div>
                <h2>Opening Screen is Live</h2>
                <p className="muted" style={{ maxWidth: '460px' }}>The audience display is showing the intro animation &amp; live lobby overlay. Click Start Game below or in the top menu to reveal the board.</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', width: '100%', maxWidth: '640px', textAlign: 'left' }}>
                  <label className="final-question-editor">
                    <span className="mini-label">Venue Name</span>
                    <input
                      type="text"
                      value={settings.openingVenue || ''}
                      placeholder="Hammers Dueling Piano Bar"
                      onChange={(e) => updateSettings({ openingVenue: e.target.value })}
                    />
                  </label>
                  <label className="final-question-editor">
                    <span className="mini-label">Prize / Jackpot</span>
                    <input
                      type="text"
                      value={settings.openingPrize || ''}
                      placeholder="$100 Pot"
                      onChange={(e) => updateSettings({ openingPrize: e.target.value })}
                    />
                  </label>
                  <label className="final-question-editor">
                    <span className="mini-label">Welcome Tagline</span>
                    <input
                      type="text"
                      value={settings.openingTagline || ''}
                      placeholder="Live Trivia Starting Soon"
                      onChange={(e) => updateSettings({ openingTagline: e.target.value })}
                    />
                  </label>
                </div>
                <button className="primary-button" style={{ fontSize: '1.2rem', padding: '16px 32px' }} onClick={startOpeningGame}>Start Game Now</button>

                <div style={{ display: 'flex', gap: '16px', marginTop: '24px', flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button type="button" className="ghost-button" onClick={downloadSpreadsheetTemplate}>📥 Template (.xlsx)</button>
                  <label className="secondary-button file-label" htmlFor="openingQuestionSpreadsheet">Import Question Spreadsheet</label>
                  <input
                    id="openingQuestionSpreadsheet"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    hidden
                    onChange={importQuestionsSpreadsheet}
                  />
                  <label className="secondary-button file-label" htmlFor="openingQuestionMediaFiles">Import Question Media</label>
                  <input
                    id="openingQuestionMediaFiles"
                    type="file"
                    accept="image/*,audio/*,video/*"
                    multiple
                    hidden
                    onChange={importQuestionMediaFiles}
                  />
                </div>
              </div>
            ) : (
              <GameBoard
                categories={state.categories}
                displayCategoryIndex={state.displayCategoryIndex}
                updateState={updateState}
                importQuestionsSpreadsheet={importQuestionsSpreadsheet}
                downloadSpreadsheetTemplate={downloadSpreadsheetTemplate}
                importQuestionMediaFiles={importQuestionMediaFiles}
                showDisplayCategory={showDisplayCategory}
                openQuestionModal={openQuestionModal}
                resetCategory={resetCategory}
                resetQuestion={resetQuestion}
                aiFillCategory={handleAiFillCategory}
                aiFillingCategoryIndex={aiFillingCategoryIndex}
              />
            )
          ) : adminView === "scoreboard" ? (
            <ScoreboardPanel
              teams={rankedTeams}
              updateState={updateState}
              currentCategoryIndex={currentCategoryIndex}
              teamClaims={state.teamClaims || {}}
              allowSelfRegister={Boolean(state.allowSelfRegister)}
              onToggleSelfRegister={() => updateState((draft) => {
                draft.allowSelfRegister = !draft.allowSelfRegister;
                return draft;
              })}
              onOpenTieBreaker={() => openTieBreakerModal()}
              fullscreen
            />
          ) : adminView === "final" ? (
            <FinalRoundPanel
              state={state}
              updateState={updateState}
              setActiveFinalQuestion={setActiveFinalQuestion}
              applyFinalResults={applyFinalResults}
              selectedQuestionIndex={finalAdminQuestionIndex}
              setSelectedQuestionIndex={setFinalAdminQuestionIndex}
              firstPlaceTie={firstPlaceTie}
              onOpenTieBreaker={openTieBreakerModal}
            />
          ) : adminView === "aiStudio" ? (
            <Suspense fallback={LoadingFallback}>
              <AiStudioPanel
                state={state}
                updateState={updateState}
                onOpenSettings={() => setAdminView("settings")}
                onSwitchToBoard={() => setAdminView("board")}
              />
            </Suspense>
          ) : adminView === "settings" ? (
            <Suspense fallback={LoadingFallback}>
              <SettingsPanel updateState={updateState} allowSelfRegister={Boolean(state.allowSelfRegister)} />
            </Suspense>
          ) : null}

          {adminView !== "scoreboard" && adminView !== "aiStudio" && (
          <aside className="stack">
            <section className="panel display-feed-panel">
              <div className="panel-header display-feed-header">
                <div>
                  <p className="section-label">Audience Preview</p>
                  <h2>Display Feed</h2>
                </div>
                <span className="display-feed-live-pill">
                  <span className="display-feed-live-dot" aria-hidden="true" />
                  {!state.hasStartedGame
                    ? "Opening"
                    : activeQuestion
                      ? "Question Live"
                      : state.displayView === "leaderboard"
                        ? "Leaderboard"
                        : state.displayView === "halftime"
                          ? "Halftime"
                          : state.displayView === "social"
                            ? "Social Media"
                            : state.displayView === "playerJoin"
                              ? "Player QR"
                              : state.displayView === "rules"
                                ? "Rules"
                                : state.displayView === "finalInstructions"
                                  ? "Final Rules"
                                  : state.displayView === "tieBreaker"
                                    ? "Tie-Breaker"
                                    : state.displayView === "endGame"
                                      ? "End of Game"
                                      : state.displayView === "recap"
                                        ? "Recap"
                                        : "Board Live"}
                </span>
              </div>

              {activeQuestion && (
                <div className="display-feed-active-controls">
                  <button
                    className="secondary-button display-feed-btn"
                    onClick={() => setRevealAnswer(!state.activeQuestion?.revealAnswer)}
                  >
                    {state.activeQuestion?.revealAnswer ? "Hide Answer" : "Reveal Answer"}
                  </button>
                  <button
                    className="secondary-button display-feed-btn"
                    onClick={() => setShowTeams(!state.activeQuestion?.showTeams)}
                  >
                    {state.activeQuestion?.showTeams ? "Hide Teams" : "Show Teams"}
                  </button>
                  {activeQuestion.question.imageUrl && (
                    <button
                      className="secondary-button display-feed-btn"
                      onClick={() => setFullscreenImage(!state.activeQuestion?.fullscreenImage)}
                    >
                      {state.activeQuestion?.fullscreenImage ? "Close Image" : "Fullscreen Image"}
                    </button>
                  )}
                  {(activeQuestion.question.audioUrl || activeQuestion.question.videoUrl) && (
                    <button className="secondary-button display-feed-btn" onClick={playActiveQuestionMedia}>
                      Play Media
                    </button>
                  )}
                </div>
              )}

              <div className="display-feed-grid">
                <button
                  className={`ghost-button display-feed-btn${state.hasStartedGame && !activeQuestion && state.displayView === "board" ? " is-active-view" : ""}`}
                  onClick={showBoardOnDisplay}
                >
                  Board
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "leaderboard" ? " is-active-view" : ""}`}
                  onClick={showLeaderboardOnDisplay}
                >
                  Leaderboard
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "halftime" ? " is-active-view" : ""}`}
                  onClick={showHalftimeOnDisplay}
                >
                  Half Time
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "social" ? " is-active-view" : ""}`}
                  onClick={showSocialOnDisplay}
                >
                  Social Media
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "playerJoin" ? " is-active-view" : ""}`}
                  onClick={showPlayerJoinOnDisplay}
                >
                  Player QR
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "rules" ? " is-active-view" : ""}`}
                  onClick={showRulesOnDisplay}
                >
                  Game Rules
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "finalInstructions" ? " is-active-view" : ""}`}
                  onClick={showFinalInstructionsOnDisplay}
                >
                  Final Rules
                </button>
                <button
                  className={`${firstPlaceTie.isTied ? "primary-button" : "ghost-button"} display-feed-btn${!firstPlaceTie.isTied && state.displayView === "tieBreaker" ? " is-active-view" : ""}`}
                  onClick={() => openTieBreakerModal()}
                  title={firstPlaceTie.isTied ? `Tie for 1st Place: ${firstPlaceTie.tiedTeams.map((t) => t.name).join(' vs. ')}` : 'Open Tie-Breaker controls'}
                >
                  {firstPlaceTie.isTied ? "⚖️ Tie! Break Now" : "⚖️ Tie-Breaker"}
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "endGame" ? " is-active-view" : ""}`}
                  onClick={handleEndOfGameClick}
                >
                  End of Game
                </button>
                <button
                  className={`ghost-button display-feed-btn${state.displayView === "recap" ? " is-active-view" : ""}`}
                  onClick={showPostGameRecapOnDisplay}
                >
                  Post Game Recap
                </button>
                <button
                  className={`${state.displayView === "endGame" || state.displayView === "recap" ? "primary-button" : "secondary-button"} display-feed-btn display-feed-btn-full`}
                  onClick={() => setShowPublishLeaderboardModal(true)}
                >
                  🌐 Publish Scores to Website Leaderboard
                </button>
              </div>

              <div className="display-feed-body">
                {activeQuestion && (
                  <RoundController
                    activeQuestion={activeQuestion}
                    setRoundStage={setRoundStage}
                    restartQuestionTimer={restartQuestionTimer}
                    toggleQuestionTimer={toggleQuestionTimer}
                    addQuestionTimerSeconds={addQuestionTimerSeconds}
                    toggleAnswersLocked={toggleAnswersLocked}
                    playActiveQuestionMedia={playActiveQuestionMedia}
                    showLeaderboardOnDisplay={showLeaderboardOnDisplay}
                    showBoardOnDisplay={showBoardOnDisplay}
                  />
                )}

                {!state.hasStartedGame ? (
                  <div className="question-viewer-empty">
                    <h3>Opening Screen</h3>
                    <p>The audience display is showing the TNT Trivia lobby.</p>
                  </div>
                ) : !activeQuestion ? (
                  <div className="question-viewer-empty">
                    <h3>Board is live</h3>
                    <p>The audience display will show the board until you open a question.</p>
                  </div>
                ) : (
                  <QuestionCard {...activeQuestion} teams={rankedTeams} />
                )}
              </div>
            </section>

            <section className="panel doubletap-sidebar-panel">
              <div className="panel-header doubletap-sidebar-header">
                <div>
                  <p className="section-label">Round {currentCategoryIndex !== null ? currentCategoryIndex + 1 : '—'}</p>
                  <h2>Double Tap</h2>
                </div>
                <span className="doubletap-ready-pill">
                  {rankedTeams.filter((t) => t.doubleTapStatus === 'ready').length} / {rankedTeams.length} Ready
                </span>
              </div>
              <div className="doubletap-sidebar-list">
                {rankedTeams.map((team) => (
                  <div key={team.id} className="doubletap-sidebar-row">
                    <span className="doubletap-sidebar-name">{team.name}</span>
                    <DoubleTapCell
                      team={team}
                      currentCategoryIndex={currentCategoryIndex}
                      onToggle={() => updateTeamDoubleTap(updateState, team.id, currentCategoryIndex)}
                    />
                  </div>
                ))}
              </div>
            </section>

          </aside>
          )}
        </main>

        {modalQuestion && (
          <QuestionModal
            state={state}
            modalQuestion={modalQuestion}
            closeModal={closeQuestionModal}
            updateState={updateState}
            applyBoardScore={applyBoardScore}
            resetQuestion={resetQuestion}
            revokeQuestionTeamScore={revokeQuestionTeamScore}
            setRevealAnswer={setRevealAnswer}
            setShowTeams={setShowTeams}
            setFullscreenImage={setFullscreenImage}
            playActiveQuestionMedia={playActiveQuestionMedia}
            setAwardSelectedTeamIds={setAwardSelectedTeamIds}
            setRoundStage={setRoundStage}
            restartQuestionTimer={restartQuestionTimer}
            toggleQuestionTimer={toggleQuestionTimer}
            addQuestionTimerSeconds={addQuestionTimerSeconds}
            toggleAnswersLocked={toggleAnswersLocked}
            openNextUnaskedQuestion={openNextUnaskedQuestion}
            hasNextUnasked={Boolean(findNextUnasked(modalQuestion.categoryIndex, modalQuestion.questionIndex))}
            showLeaderboardOnDisplay={showLeaderboardOnDisplay}
            showBoardOnDisplay={showBoardOnDisplay}
          />
        )}
        
        <Suspense fallback={null}>
          {tieAlertContext && firstPlaceTie.isTied && (
            <div className="modal-backdrop" onClick={() => setTieAlertContext(null)}>
              <div
                className="question-modal-card"
                style={{ maxWidth: '520px' }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="question-modal-header">
                  <div>
                    <p className="section-label" style={{ color: '#fbbf24' }}>First-Place Tie Detected</p>
                    <h2>⚖️ Tie for 1st Place!</h2>
                  </div>
                </div>
                <p style={{ margin: '0 0 12px', lineHeight: 1.5 }}>
                  {tieAlertContext === 'endGame'
                    ? 'There is currently a tie for 1st place before ending the game:'
                    : 'After the final two questions, there is a tie for 1st place:'}
                </p>
                <div
                  className="final-team-card"
                  style={{
                    marginBottom: '16px',
                    border: '1px solid rgba(245, 158, 11, 0.5)',
                    background: 'rgba(245, 158, 11, 0.12)',
                  }}
                >
                  <strong style={{ display: 'block', fontSize: '1.05rem', marginBottom: '4px' }}>
                    {firstPlaceTie.tiedTeams.map((t) => t.name).join('  vs.  ')}
                  </strong>
                  <span style={{ color: 'var(--ink-soft)', fontSize: '0.9rem' }}>
                    Tied at <strong>{firstPlaceTie.topTotal} pts</strong>
                    {firstPlaceTie.topTb > 0 ? ` (TB: ${firstPlaceTie.topTb})` : ''}
                  </span>
                </div>
                <div className="hero-actions" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => openTieBreakerModal(firstPlaceTie.tiedTeams.map((t) => t.id))}
                  >
                    ⚖️ Open Tie-Breaker
                  </button>
                  {tieAlertContext === 'endGame' ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setTieAlertContext(null);
                        showEndGameOnDisplay();
                      }}
                    >
                      End Game Anyway
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => setTieAlertContext(null)}
                  >
                    {tieAlertContext === 'endGame' ? 'Cancel' : 'Dismiss'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {showTieBreakerModal && (
            <TieBreakerModal
              state={{ ...state, teams: rankedTeams }}
              updateState={updateState}
              onShowOnDisplay={showTieBreakerOnDisplay}
              onClose={() => setShowTieBreakerModal(false)}
            />
          )}
          {showPublishLeaderboardModal && (
            <PublishLeaderboardModal
              state={state}
              rankedTeams={rankedTeams}
              onClose={() => setShowPublishLeaderboardModal(false)}
            />
          )}
          {showAudioSetup && (
            <AudioSetupModal onClose={() => setShowAudioSetup(false)} />
          )}
          {showHotkeyGuide && (
            <HotkeyGuide onClose={() => setShowHotkeyGuide(false)} />
          )}
        </Suspense>
      </div>
    </ErrorBoundary>
  );
}
