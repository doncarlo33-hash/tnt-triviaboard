import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { OPENING_EXPLOSION_LEAD_SECONDS, LOGO_SRC, NAME_LOGO_SRC } from '../config.js';
import { useSettings, applyThemeToBody } from '../settingsStore.js';
import { useMediaUrl } from '../utils/media.js';
import { useRemoteClient } from '../utils/remote.js';
import { getActiveQuestion, getRankedTeams } from '../utils/state.js';
import LeaderboardCard from './LeaderboardCard.jsx';
import QuestionCard, { QuestionTimer } from './QuestionCard.jsx';
import { FinalRoundInstructions, GameRulesView, EndGameWinners, PostGameRecap, HostTipCard, FinalCategoriesView, SocialMediaView, PlayerJoinQR, HalftimeStatsBar, TieBreakerView } from './DisplayViews.jsx';
import { getQuestionLabel } from '../utils/helpers.js';
import { audioEngine } from '../utils/audio.js';

function CrownOvertakeOverlay({ event, onComplete }) {
  useEffect(() => {
    const timer = setTimeout(() => onComplete(), 3500);
    return () => clearTimeout(timer);
  }, [onComplete]);

  if (!event || !event.newLeader) return null;

  return (
    <div className="crown-overtake-overlay">
      <div className="crown-icon">👑</div>
      <div className="crown-text">{event.newLeader.name} takes the lead!</div>
      {event.oldLeader && <div className="crown-subtext">Dethroning {event.oldLeader.name}</div>}
    </div>
  );
}

export default function DisplayScreen({ state: localState, setState, hostRoomId }) {
  const { settings } = useSettings();
  

  const resolvedLogoSrc = useMediaUrl(settings.logoSrc || LOGO_SRC) || LOGO_SRC;
  const resolvedNameLogoSrc = useMediaUrl(settings.nameLogoSrc || NAME_LOGO_SRC) || NAME_LOGO_SRC;
  const resolvedEndGameMusicSrc = useMediaUrl(settings.endGameMusicSrc);
  const resolvedOpeningExplosionAudioSrc = useMediaUrl(settings.openingExplosionAudioSrc);
  const resolvedOpeningExplosionVideoSrc = useMediaUrl(settings.openingExplosionVideoSrc);
  
  // Wrap applyThemeToBody to play sound on change
  const previousThemeRef = useRef(null);
  const applyThemeWithSoundRef = useRef(null);
  applyThemeWithSoundRef.current = (theme) => {
    if (!theme) return;
    
    const isThemeChange = previousThemeRef.current && previousThemeRef.current !== theme;
    
    if (isThemeChange) {
      audioEngine.playLocal('swoosh', 0.6);
    }
    
    // Only animate if it's an actual change during the session, not the first load.
    const shouldAnimate = Boolean(isThemeChange);
    previousThemeRef.current = theme;
    
    applyThemeToBody(theme, shouldAnimate);
  };
  const applyThemeWithSound = useCallback((theme) => applyThemeWithSoundRef.current(theme), []);

  // Apply theme via Zustand (works for same-window, BroadcastChannel updates)
  useEffect(() => {
    applyThemeWithSound(settings.theme);
  }, [settings.theme, applyThemeWithSound]);

  // Listen for direct postMessage from admin window (reliable across PWA/browser boundaries)
  useEffect(() => {
    function handleMessage(event) {
      if (event.data?.type === 'trivia-theme-change') {
        applyThemeWithSound(event.data.theme);
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  // Remote Control support
  const roomId = useMemo(() => new URLSearchParams(window.location.search).get('room'), []);
  const activeRoomId = roomId || hostRoomId;
  const { remoteState, status: remoteStatus } = useRemoteClient(roomId);

  useEffect(() => {
    function handleRemoteAudio(e) {
      if (e.detail && e.detail.key) {
        audioEngine.playLocal(e.detail.key, e.detail.volume);
      }
    }
    window.addEventListener('remote-audio-play', handleRemoteAudio);
    return () => window.removeEventListener('remote-audio-play', handleRemoteAudio);
  }, []);
  
  // Use remote state if available and connected, otherwise fall back to local storage state
  const state = (roomId && remoteState) ? remoteState : localState;
  const rankedTeams = useMemo(() => getRankedTeams(state.teams || []), [state.teams]);
  const activeQuestion = useMemo(
    () => getActiveQuestion(state),
    [state.activeQuestion, state.categories, state.finalRound?.questions]
  );

  const previousLeaderIdRef = useRef(rankedTeams[0]?.id ?? null);
  const [overtakeEvent, setOvertakeEvent] = useState(null);

  useEffect(() => {
    const currentLeader = rankedTeams[0];
    const currentLeaderId = currentLeader?.id ?? null;
    const prevId = previousLeaderIdRef.current;

    if (currentLeaderId && prevId && currentLeaderId !== prevId) {
      const oldLeader = rankedTeams.find((t) => t.id === prevId);
      // Only trigger if new leader actually has more points (prevent triggering on team deletion/reset)
      if (oldLeader && currentLeader.total > oldLeader.total) {
        setOvertakeEvent({ newLeader: currentLeader, oldLeader, timestamp: Date.now() });
        audioEngine.playLocal('swoosh', 0.8);
      }
    }
    if (currentLeaderId) {
      previousLeaderIdRef.current = currentLeaderId;
    }
  }, [rankedTeams]);

  // Apply theme from game state — syncs reliably via the existing proven state channel
  useEffect(() => {
    if (state.displayTheme) {
      applyThemeWithSound(state.displayTheme);
    }
  }, [state.displayTheme, applyThemeWithSound]);

  const openingMusicRef = useRef(null);
  const openingExplosionAudioRef = useRef(null);
  const openingExplosionVideoRef = useRef(null);
  const endGameMusicRef = useRef(null);
  const hasStartedOpeningExplosionRef = useRef(false);
  const openingExplosionTimerRef = useRef(null);
  const finishOpeningTimerRef = useRef(null);
  const isOpeningMusicPlayingRef = useRef(false);
  const [isOpeningExplosionActive, setIsOpeningExplosionActive] = useState(false);
  const displayCategoryIndex = Number.isInteger(state.displayCategoryIndex) ? state.displayCategoryIndex : 0;
  const displayCategory = state.categories[displayCategoryIndex] || state.categories[0];

  const [hasInteracted, setHasInteracted] = useState(false);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
      return true;
    } catch (error) {
      console.error("Fullscreen toggle failed", error);
      return false;
    }
  }

  async function playOpeningMusic() {
    const audio = openingMusicRef.current;
    if (!audio) {
      return;
    }

    try {
      pauseEndGameMusic();
      resetOpeningExplosion();
      await audio.play();
      isOpeningMusicPlayingRef.current = true;
      scheduleOpeningExplosion();
    } catch (error) {
      console.error("Opening music failed", error);
    }
  }

  function pauseOpeningMusic() {
    openingMusicRef.current?.pause();
    clearOpeningExplosionTimer();
    isOpeningMusicPlayingRef.current = false;
  }

  function clearOpeningExplosionTimer() {
    if (openingExplosionTimerRef.current) {
      window.clearTimeout(openingExplosionTimerRef.current);
      openingExplosionTimerRef.current = null;
    }
    if (finishOpeningTimerRef.current) {
      window.clearTimeout(finishOpeningTimerRef.current);
      finishOpeningTimerRef.current = null;
    }
  }

  function resetOpeningExplosion() {
    clearOpeningExplosionTimer();
    hasStartedOpeningExplosionRef.current = false;
    setIsOpeningExplosionActive(false);

    const explosionVideo = openingExplosionVideoRef.current;
    if (explosionVideo) {
      explosionVideo.pause();
      explosionVideo.currentTime = 0;
    }

    const explosionAudio = openingExplosionAudioRef.current;
    if (explosionAudio) {
      explosionAudio.pause();
      explosionAudio.currentTime = 0;
    }

    const mainMusic = openingMusicRef.current;
    if (mainMusic) {
      mainMusic.pause();
      mainMusic.currentTime = 0;
    }
  }

  function scheduleOpeningExplosion() {
    const audio = openingMusicRef.current;
    if (!audio || audio.paused || !Number.isFinite(audio.duration) || audio.duration <= 0) {
      return;
    }

    clearOpeningExplosionTimer();
    const millisecondsUntilExplosion = Math.max(
      0,
      (audio.duration - audio.currentTime - OPENING_EXPLOSION_LEAD_SECONDS) * 1000,
    );
    openingExplosionTimerRef.current = window.setTimeout(startOpeningExplosionVideo, millisecondsUntilExplosion);
  }

  function startOpeningExplosionVideo() {
    if (hasStartedOpeningExplosionRef.current) {
      return;
    }
    hasStartedOpeningExplosionRef.current = true;
    setIsOpeningExplosionActive(true);

    const explosionVideo = openingExplosionVideoRef.current;
    if (explosionVideo) {
      explosionVideo.currentTime = 0;
      explosionVideo.play().catch((error) => console.error("Explosion video failed", error));
    }
  }

  function syncOpeningExplosion(event) {
    const audio = event.currentTarget;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
      return;
    }
    if (audio.duration - audio.currentTime <= OPENING_EXPLOSION_LEAD_SECONDS) {
      startOpeningExplosionVideo();
    }
  }

  async function playEndGameMusic() {
    const audio = endGameMusicRef.current;
    if (!audio) {
      return;
    }

    try {
      pauseOpeningMusic();
      audio.currentTime = 0;
      await audio.play();
    } catch (error) {
      console.error("End game music failed", error);
    }
  }

  function pauseEndGameMusic() {
    endGameMusicRef.current?.pause();
  }

  function finishOpeningMusic() {
    if (!isOpeningMusicPlayingRef.current) {
      return; // Ignore spurious onEnded events if music wasn't actually playing
    }

    isOpeningMusicPlayingRef.current = false;
    clearOpeningExplosionTimer();
    startOpeningExplosionVideo();
    const explosionAudio = openingExplosionAudioRef.current;
    if (explosionAudio) {
      explosionAudio.currentTime = 0;
      explosionAudio.play().catch((error) => console.error("Explosion audio failed", error));
    }

    finishOpeningTimerRef.current = window.setTimeout(() => {
      finishOpeningTimerRef.current = null;
      setState((current) => {
        const draft = structuredClone(current);
        draft.hasStartedGame = true;
        draft.openingMusicPlaying = false;
        draft.activeQuestion = null;
        draft.displayView = "board";
        return draft;
      });
      setIsOpeningExplosionActive(false);
    }, 2100);
  }

  useEffect(() => {
    // Only attempt cross-tab commands if we are running locally (no room param)
    if (!roomId && window.opener && !window.opener.closed) {
      window.opener.__triviaDisplayWindow = window;
    }
  }, []);

  useEffect(() => {
    function handleDoubleClick() {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => console.error("dblclick fullscreen failed:", err));
      } else {
        document.exitFullscreen().catch(err => console.error("exit fullscreen failed:", err));
      }
    }
    window.addEventListener('dblclick', handleDoubleClick);
    return () => window.removeEventListener('dblclick', handleDoubleClick);
  }, []);

  useEffect(() => {
    window.__triviaDisplayControls = {
      toggleFullscreen,
      playOpeningMusic,
      pauseOpeningMusic,
      playEndGameMusic,
      pauseEndGameMusic,
      setTheme: (theme) => applyThemeWithSound(theme),
    };
    return () => {
      clearOpeningExplosionTimer();
      delete window.__triviaDisplayControls;
    };
  }, []);

  useEffect(() => {
    if (state.openingMusicPlaying) {
      playOpeningMusic();
    } else {
      pauseOpeningMusic();
    }
  }, [state.openingMusicPlaying]);

  useEffect(() => {
    if (state.displayView === "endGame") {
      playEndGameMusic();
    } else {
      pauseEndGameMusic();
    }
  }, [state.displayView]);

  useEffect(() => {
    if (!state.hasStartedGame) {
      resetOpeningExplosion();
    }
  }, [state.hasStartedGame]);

  const showQuestionTimer = activeQuestion && !activeQuestion.revealAnswer;
  const showQuestionMeta = activeQuestion && !activeQuestion.showTeams;
  const showQuestionTopbar = showQuestionTimer || showQuestionMeta;
  const submittedCount = Object.keys(state.submittedAnswers || {}).filter((k) => Boolean(state.submittedAnswers[k])).length;
  const activeBoardCategories = state.displayCategoryIndex !== null ? [displayCategory] : state.categories;
  const totalBoardQuestions = activeBoardCategories.reduce((acc, cat) => acc + (cat?.questions?.length || 0), 0);
  const answeredBoardQuestions = activeBoardCategories.reduce(
    (acc, cat) => acc + (cat?.questions?.filter((q) => q.answered).length || 0),
    0
  );
  const remainingBoardQuestions = Math.max(0, totalBoardQuestions - answeredBoardQuestions);
  const boardProgressPct = totalBoardQuestions > 0 ? Math.round((answeredBoardQuestions / totalBoardQuestions) * 100) : 0;

  const openingTeams = useMemo(() => (Array.isArray(state.teams) ? state.teams : []), [state.teams]);
  const claimedTeamIds = useMemo(
    () => new Set(Object.values(state.teamClaims || {}).filter(Boolean)),
    [state.teamClaims]
  );
  const checkedInCount = claimedTeamIds.size;
  const openingVenue = (settings.openingVenue || '').trim();
  const openingPrize = (settings.openingPrize || '').trim();
  const openingTagline = (settings.openingTagline || '').trim() || 'Live Trivia Starting Soon';

  return (
    <div className={`display-shell${!state.hasStartedGame ? " intro-display-shell" : ""}`} onClick={() => setHasInteracted(true)}>
      {!hasInteracted && (
        <div className="audio-arm-splash" role="button" tabIndex={0}>
          <div className="audio-arm-card">
            <div className="audio-arm-logo-ring">
              <img
                src={resolvedLogoSrc}
                alt="TNT Trivia"
                className="audio-arm-logo"
                onError={(e) => { e.currentTarget.src = LOGO_SRC; }}
              />
            </div>
            <p className="audio-arm-eyebrow">AUDIENCE DISPLAY READY</p>
            <h1 className="audio-arm-title">TNT Trivia Live</h1>
            {openingVenue && <p className="audio-arm-venue">{openingVenue}</p>}
            <div className="audio-arm-cta">
              <span className="audio-arm-pulse" aria-hidden="true" />
              <span>🔊 Click Anywhere to Enable Audio &amp; Go Live</span>
            </div>
            <p className="audio-arm-sub">Unlocks opening theme music, explosion finale &amp; game sound effects</p>
          </div>
        </div>
      )}
      {roomId && (
        <div className="remote-status-badge">
          {remoteStatus === 'connected' ? '🟢 Remote Linked' : remoteStatus === 'connecting' ? '🟡 Linking...' : '🔴 Remote Offline'}
        </div>
      )}
      <audio ref={endGameMusicRef} src={resolvedEndGameMusicSrc} />
      {!state.hasStartedGame ? (
        <section className={`intro-screen${isOpeningExplosionActive ? " exploding" : ""}`}>
          <audio
            ref={openingMusicRef}
            src="/opening-theme.mp3"
            onLoadedMetadata={scheduleOpeningExplosion}
            onDurationChange={scheduleOpeningExplosion}
            onTimeUpdate={syncOpeningExplosion}
            onEnded={finishOpeningMusic}
          />
          <audio ref={openingExplosionAudioRef} src={resolvedOpeningExplosionAudioSrc} />
          <div className="intro-stage-bg" aria-hidden="true">
            <div className="intro-spotlight intro-spotlight-left" />
            <div className="intro-spotlight intro-spotlight-right" />
            <div className="intro-center-glow" />
            <div className="intro-embers" />
          </div>

          <div className="intro-overlay">
            <header className="intro-broadcast-top">
              <div className="intro-venue-block">
                <div className="intro-live-pill">
                  <span className="intro-live-dot" aria-hidden="true" />
                  <span>{openingTagline}</span>
                </div>
                {openingVenue && <h1 className="intro-venue-name">{openingVenue}</h1>}
              </div>

              <div className="intro-top-badges">
                {openingPrize && (
                  <div className="intro-prize-pill">
                    <span className="intro-prize-icon" aria-hidden="true">🏆</span>
                    <div className="intro-prize-copy">
                      <span className="intro-prize-label">TONIGHT&apos;S PRIZE</span>
                      <strong>{openingPrize}</strong>
                    </div>
                  </div>
                )}
              </div>
            </header>

            <div className={`intro-middle-row${activeRoomId && !settings.hidePlayerQR ? ' has-qr' : ''}`}>
              <div className="intro-hero-showcase">
                <div className="intro-hero-ring" aria-hidden="true" />
                <div className="intro-hero-aura" aria-hidden="true" />
                <img
                  className="intro-hero-logo"
                  src={resolvedLogoSrc}
                  alt="TNT Trivia logo"
                  onError={(e) => { e.currentTarget.src = LOGO_SRC; }}
                />
                {resolvedNameLogoSrc && (
                  <img
                    className="intro-hero-wordmark"
                    src={resolvedNameLogoSrc}
                    alt="TNT Trivia"
                    onError={(e) => { e.currentTarget.src = NAME_LOGO_SRC; }}
                  />
                )}
              </div>

              {activeRoomId && !settings.hidePlayerQR && (
                <div className="intro-qr-dock">
                  <PlayerJoinQR roomId={activeRoomId} compact />
                </div>
              )}
            </div>

            <footer className="intro-teams-bar">
              <div className="intro-teams-head">
                <span className="intro-teams-label">
                  {checkedInCount > 0
                    ? `LIVE CHECK-IN • ${checkedInCount} PHONE ${checkedInCount === 1 ? 'TEAM' : 'TEAMS'} CONNECTED`
                    : `TEAMS IN LOBBY • ${openingTeams.length} ${openingTeams.length === 1 ? 'TEAM' : 'TEAMS'}`}
                </span>
                {activeRoomId && !settings.hidePlayerQR && (
                  <span className="intro-teams-hint">Scan QR to check in your team &amp; play along</span>
                )}
              </div>
              <div className="intro-teams-marquee">
                {openingTeams.length > 0 ? (() => {
                  const repeatCount = Math.max(1, Math.ceil(8 / openingTeams.length));
                  const repeatedTeams = Array.from({ length: repeatCount }, (_, rIdx) =>
                    openingTeams.map((team) => ({ team, rIdx }))
                  ).flat();
                  return (
                    <div
                      className="intro-teams-track"
                      style={{ '--ticker-duration': `${Math.max(22, repeatedTeams.length * 3.2)}s` }}
                    >
                      {[0, 1].map((dupIndex) => (
                        <div
                          key={dupIndex}
                          className="intro-teams-group"
                          aria-hidden={dupIndex === 1 ? 'true' : undefined}
                        >
                          {repeatedTeams.map(({ team, rIdx }, itemIdx) => {
                            const isClaimed = claimedTeamIds.has(team.id);
                            const isCycleStart = itemIdx % openingTeams.length === 0;
                            return (
                              <span
                                key={`${dupIndex}-${rIdx}-${team.id}`}
                                className="intro-ticker-item-wrap"
                              >
                                {isCycleStart && (
                                  <span className="intro-ticker-divider" aria-hidden="true">
                                    ★ TNT TRIVIA ★
                                  </span>
                                )}
                                <div className={`intro-team-chip${isClaimed ? ' is-claimed' : ''}`}>
                                  <span className={`intro-team-dot${isClaimed ? ' online' : ''}`} aria-hidden="true" />
                                  <span className="intro-team-name">{team.name}</span>
                                  {isClaimed && <span className="intro-team-phone-tag">READY</span>}
                                </div>
                              </span>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  );
                })() : (
                  <span className="intro-teams-empty">Waiting for teams to check in...</span>
                )}
              </div>
            </footer>
          </div>

          <video
            ref={openingExplosionVideoRef}
            className={`intro-explosion-video${isOpeningExplosionActive ? " active" : ""}`}
            src={resolvedOpeningExplosionVideoSrc}
            preload="auto"
            muted
            playsInline
            aria-hidden="true"
          />
        </section>
      ) : (
        <div className="display-frame">
          <header className="display-header tnt-header">
            <div className="display-brand">
              <img className="display-brand-logo" src={settings.logoSrc} alt="TNT Trivia logo" />
              <img className="display-brand-name" src={settings.nameLogoSrc} alt="TNT Trivia" />
            </div>
          </header>


          <AnimatePresence mode="wait">
            {activeQuestion ? (
              <motion.section 
                key="question"
                initial={{ opacity: 0, rotateY: -90, scale: 0.6 }}
                animate={{ opacity: 1, rotateY: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 1.05, filter: "blur(8px)" }}
                transition={{ duration: 0.6, type: "spring", bounce: 0.3 }}
                className="display-jeopardy-stage"
              >
                {showQuestionTopbar && (
                  <div className="display-question-topbar">
                    {showQuestionTimer && (
                      <QuestionTimer
                        timerKey={`${activeQuestion.question.id}-${activeQuestion.timerRestartKey}`}
                        timerState={activeQuestion}
                        clockOffsetMs={state._clockOffset || 0}
                        playTick={true}
                      />
                    )}
                    {showQuestionMeta && (
                      <div className="display-question-meta">
                        <h3 className="viewer-category-title">{activeQuestion.title}</h3>
                        <p className="muted">{activeQuestion.subtitle}</p>
                      </div>
                    )}
                    {(activeQuestion.answersLocked || submittedCount > 0) && (
                      <div className="display-topbar-right">
                        {activeQuestion.answersLocked && (
                          <span className="display-locked-badge">🔒 LOCKED</span>
                        )}
                        {submittedCount > 0 && (
                          <div className="display-submitted-counter">
                            <span>📱 Locked In</span>
                            <strong>{submittedCount} / {state.teams.length}</strong>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className="jeopardy-board-frame question-zoom-frame">
                  <QuestionCard {...activeQuestion} teams={rankedTeams} displayMode hideHeader awardMoment={state.awardMoment} />
                </div>
              </motion.section>
            ) : state.displayView === "leaderboard" ? (
              <motion.main 
                key="leaderboard"
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -30 }}
                transition={{ duration: 0.4 }}
                className="display-leaderboard-only"
              >
                <LeaderboardCard teams={rankedTeams} categories={state.categories} submittedAnswers={state.submittedAnswers} allowRoundBreakdown />
              </motion.main>
            ) : state.displayView === "halftime" ? (
              <motion.main 
                key="halftime"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.05 }}
                transition={{ duration: 0.4 }}
                className="display-halftime-screen"
                style={{ display: 'flex', flexDirection: 'column', gap: '18px', width: '100%', padding: '0 32px' }}
              >
                <HalftimeStatsBar teams={rankedTeams} categories={state.categories} />
                <div className="display-halftime-body" style={{ display: 'flex', flexDirection: 'row', gap: '28px', alignItems: 'stretch', justifyContent: 'center', width: '100%', flex: '1 1 auto', minHeight: 0 }}>
                  <div style={{ flex: '1 1 auto', maxWidth: '1400px', width: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                    <LeaderboardCard teams={rankedTeams} categories={state.categories} submittedAnswers={state.submittedAnswers} allowRoundBreakdown />
                  </div>
                  <div style={{ flex: '0 0 320px', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                    <HostTipCard text="Enjoying the trivia? Feel free to tip your host!" />
                  </div>
                </div>
              </motion.main>
            ) : state.displayView === "tieBreaker" ? (
              <motion.main
                key="tieBreaker"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.05 }}
                transition={{ duration: 0.4 }}
                className="display-instructions-screen"
              >
                <TieBreakerView tieBreaker={state.tieBreaker} teams={rankedTeams} />
              </motion.main>
            ) : state.displayView === "social" ? (
              <motion.main
                key="social"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.05 }}
                transition={{ duration: 0.4 }}
                className="display-social-screen"
              >
                <SocialMediaView socialOverride={state.socialMedia} />
              </motion.main>
            ) : state.displayView === "rules" ? (
              <motion.main
                key="rules"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.4 }}
                className="display-rules-screen"
              >
                <GameRulesView />
              </motion.main>
            ) : state.displayView === "playerJoin" ? (
              <motion.main 
                key="playerJoin"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.1 }}
                transition={{ duration: 0.4, type: "spring", bounce: 0.4 }}
                className="display-leaderboard-only"
                style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}
              >
                {activeRoomId ? (
                  <div style={{ transform: 'scale(1.5)' }}>
                    <PlayerJoinQR roomId={activeRoomId} />
                  </div>
                ) : (
                  <div style={{ background: 'rgba(0,0,0,0.5)', padding: '40px', borderRadius: '16px', textAlign: 'center' }}>
                    <h2 style={{ color: '#ffea00', marginBottom: '16px' }}>Network Not Ready</h2>
                    <p>Wait for the game to connect or host to join a room.</p>
                  </div>
                )}
              </motion.main>
            ) : state.displayView === "finalInstructions" ? (
              <motion.main 
                key="instructions"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="display-instructions-screen"
              >
                <FinalRoundInstructions />
              </motion.main>
            ) : state.displayView === "finalCategories" ? (
              <motion.main 
                key="finalCategories"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.05 }}
                transition={{ duration: 0.4 }}
                className="display-instructions-screen"
              >
                <FinalCategoriesView questions={state.finalRound.questions} />
              </motion.main>
            ) : state.displayView === "endGame" ? (
              <motion.main 
                key="endgame"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ type: "spring", stiffness: 200, damping: 20 }}
                className="display-end-game-screen"
              >
                <EndGameWinners teams={rankedTeams} />
              </motion.main>
            ) : state.displayView === "recap" ? (
              <motion.main 
                key="recap"
                initial={{ opacity: 0, x: 50 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -50 }}
                transition={{ duration: 0.4 }}
                className="display-recap-screen"
              >
                <PostGameRecap teams={rankedTeams} />
              </motion.main>
            ) : (
              <motion.main 
                key="board"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.4 }}
                className="display-layout"
              >
                <section className="display-board">
                  <div className="display-board-stage-header">
                    <div className="display-round-pill">
                      {state.displayCategoryIndex !== null ? `ROUND ${displayCategoryIndex + 1} OF 6` : "ALL 6 CATEGORIES"}
                    </div>
                    <div className="display-round-progress-meta">
                      <span>{remainingBoardQuestions} {remainingBoardQuestions === 1 ? "Clue" : "Clues"} Left</span>
                      <div className="display-round-progress-track">
                        <div className="display-round-progress-fill" style={{ width: `${boardProgressPct}%` }} />
                      </div>
                    </div>
                  </div>
                  <div className={`display-board-grid${state.displayCategoryIndex !== null ? " single-category-board" : ""}`}>
                    {activeBoardCategories.map((category) => (
                      <div className="display-board-column" key={category.id}>
                        <div className={`display-column-title display-column-title-button${category.titleRevealed ? " revealed" : " concealed"}`}>
                          {category.titleRevealed ? category.title : "MYSTERY CATEGORY"}
                        </div>
                        {category.questions.map((question) => {
                          const hasMedia = Boolean(question.imageUrl || question.audioUrl || question.videoUrl);
                          return (
                            <div
                              key={question.id}
                              className={`display-question-cell${question.answered ? " answered" : ""}${question.kind === "booster" ? " booster-cell" : ""}`}
                            >
                              {question.answered ? "" : (
                                <>
                                  <span>{question.kind === "booster" ? "⚡ BOOST" : getQuestionLabel(question)}</span>
                                  {hasMedia && <span className="display-cell-media-icon" aria-hidden="true">🎬</span>}
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </section>
                <aside className="display-sidebar">
                  <LeaderboardCard teams={rankedTeams} categories={state.categories} submittedAnswers={state.submittedAnswers} allowRoundBreakdown showFinals={false} />
                </aside>
              </motion.main>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {overtakeEvent && <CrownOvertakeOverlay event={overtakeEvent} onComplete={() => setOvertakeEvent(null)} />}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
