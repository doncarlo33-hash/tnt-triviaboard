import { useState, useEffect, useRef } from 'react';
import { useTilt } from '../utils/useTilt.js';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import { motion } from 'framer-motion';
import { useMediaUrl } from '../utils/media.js';
import { QUESTION_TIMER_SECONDS, DISPLAY_AWARD_TEAMS_PER_COLUMN } from '../config.js';
import { formatTimer, numberOrZero, computeRemainingSeconds } from '../utils/helpers.js';
import { audioEngine } from '../utils/audio.js';
import { getLeaderboardColumns } from './LeaderboardCard.jsx';



export default function QuestionCard({ title, subtitle, question, displayMode = false, hideHeader = false, revealAnswer = false, showTeams = false, fullscreenImage = false, mediaPlayTrigger = 0, selectedTeamIds = [], teams = [], awardMoment = null }) {
  const tilt = useTilt();
  const showQuestionContent = !displayMode || !showTeams;
  const showHeader = showQuestionContent && !hideHeader;
  const showAnswerReveal = Boolean(question.answer && displayMode && revealAnswer && showQuestionContent);
  const showPromptContent = showQuestionContent && !showAnswerReveal;
  const imageUrl = useMediaUrl(question.imageUrl);
  const audioUrl = useMediaUrl(question.audioUrl);
  const videoUrl = useMediaUrl(question.videoUrl);
  const [fullscreenImageUrl, setFullscreenImageUrl] = useState("");
  const audioRef = useRef(null);
  const videoRef = useRef(null);

  useEffect(() => {
    if (!displayMode) {
      return;
    }
    setFullscreenImageUrl(fullscreenImage && imageUrl ? imageUrl : "");
  }, [displayMode, fullscreenImage, imageUrl]);

  useEffect(() => {
    if (!displayMode || mediaPlayTrigger <= 0) {
      return;
    }
    [audioRef.current, videoRef.current].forEach((mediaElement) => {
      if (!mediaElement) {
        return;
      }
      mediaElement.currentTime = 0;
      mediaElement.play().catch((error) => console.error("Question media failed", error));
    });
  }, [displayMode, mediaPlayTrigger]);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96, y: 15 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 25 }}
      className={`question-viewer-card${displayMode ? " display-mode jeopardy-mode" : " tilt-card"}`}
      {...(!displayMode ? { ref: tilt.ref, onMouseMove: tilt.onMouseMove, onMouseLeave: tilt.onMouseLeave } : {})}
    >
      {showHeader && (
        <div className="viewer-header">
          <div>
            <h3 className="viewer-category-title">{title}</h3>
            <p className="muted">{subtitle}</p>
          </div>
        </div>
      )}
      {!displayMode && (
        <div className="viewer-badge-row">
          {question.answered && <span className="viewer-badge">Already asked</span>}
          {question.answer && <span className="viewer-badge">Answer saved</span>}
        </div>
      )}
      {showPromptContent && (
        <>
          <div className="viewer-text">
            <ReactMarkdown>{question.text || "No prompt entered yet."}</ReactMarkdown>
          </div>
          <div className="viewer-media">
            {imageUrl && (
              <button type="button" className="viewer-image-button" onClick={() => setFullscreenImageUrl(imageUrl)}>
                <img src={imageUrl} alt={title} />
              </button>
            )}
            {audioUrl && <audio ref={audioRef} src={audioUrl} controls autoPlay={displayMode} />}
            {videoUrl && <video ref={videoRef} src={videoUrl} controls autoPlay={displayMode} playsInline />}
          </div>
        </>
      )}
      {question.answer && !displayMode && (
        <div className="helper-text">
          <ReactMarkdown>{`**Answer:** ${question.answer}`}</ReactMarkdown>
        </div>
      )}
      {showAnswerReveal && (
        <div className="answer-reveal-stage">
          {question.text && (
            <div className="answer-context-prompt">
              <ReactMarkdown>{question.text}</ReactMarkdown>
            </div>
          )}
          <motion.div 
            className="answer-reveal-card"
            initial={{ opacity: 0, rotateX: -90, y: 20 }}
            animate={{ opacity: 1, rotateX: 0, y: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 20, mass: 1.2 }}
          >
            <p className="answer-reveal-label">Correct Answer</p>
            <div className="answer-reveal-text">
              <ReactMarkdown>{question.answer}</ReactMarkdown>
            </div>
          </motion.div>
        </div>
      )}
      {displayMode && showTeams && <DisplayTeamsList teams={teams} selectedTeamIds={selectedTeamIds} awardPoints={question.points} awardMoment={awardMoment} />}
      {fullscreenImageUrl && createPortal(
        <div className="image-lightbox" onClick={() => setFullscreenImageUrl("")}>
          <button type="button" className="image-lightbox-close" onClick={() => setFullscreenImageUrl("")}>
            Close
          </button>
          <img src={fullscreenImageUrl} alt={`${title} full screen`} onClick={(event) => event.stopPropagation()} />
        </div>,
        document.body,
      )}
    </motion.div>
  );
}

export function QuestionTimer({ timerKey, timerState = null, clockOffsetMs = 0, playTick = false }) {
  const timerSeconds = useQuestionTimer(timerKey, timerState, clockOffsetMs, playTick);
  const totalDuration = Math.max(1, numberOrZero(timerState?.timerDuration) || QUESTION_TIMER_SECONDS);
  const pct = Math.max(0, Math.min(100, (timerSeconds / totalDuration) * 100));
  const isPaused = Boolean(timerState && !timerState.timerRunning && timerSeconds > 0);
  const statusClass = timerSeconds <= 10 ? " ending" : timerSeconds <= 25 ? " warning" : isPaused ? " paused" : "";
  const label = isPaused ? "PAUSED" : timerSeconds === 0 ? "TIME'S UP" : "Time";

  return (
    <div className={`question-timer${statusClass}`}>
      <div className="question-timer-top">
        <span>{label}</span>
        <strong>{formatTimer(timerSeconds)}</strong>
      </div>
      <div className="question-timer-bar" aria-hidden="true">
        <div className="question-timer-bar-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function useQuestionTimer(timerKey, timerState = null, clockOffsetMs = 0, playTick = false) {
  const getInitialSeconds = () => {
    if (timerState) {
      return computeRemainingSeconds(timerState, Date.now(), clockOffsetMs);
    }
    return QUESTION_TIMER_SECONDS;
  };

  const [secondsRemaining, setSecondsRemaining] = useState(getInitialSeconds);
  const prevSecondRef = useRef(getInitialSeconds());

  useEffect(() => {
    if (timerState) {
      const nextInitial = computeRemainingSeconds(timerState, Date.now(), clockOffsetMs);
      setSecondsRemaining(nextInitial);
      prevSecondRef.current = nextInitial;

      if (!timerState.timerRunning || nextInitial <= 0) {
        return undefined;
      }

      const intervalId = window.setInterval(() => {
        const next = computeRemainingSeconds(timerState, Date.now(), clockOffsetMs);
        if (next !== prevSecondRef.current) {
          if (playTick) {
            if (next > 0 && next <= 10 && next < prevSecondRef.current) {
              audioEngine.playLocal('tick', 0.5);
            } else if (next === 0 && prevSecondRef.current > 0) {
              audioEngine.playLocal('tick', 1.0);
            }
          }
          prevSecondRef.current = next;
          setSecondsRemaining(next);
        }
      }, 250);

      return () => window.clearInterval(intervalId);
    }

    if (!timerKey) {
      setSecondsRemaining(QUESTION_TIMER_SECONDS);
      prevSecondRef.current = QUESTION_TIMER_SECONDS;
      return undefined;
    }

    setSecondsRemaining(QUESTION_TIMER_SECONDS);
    prevSecondRef.current = QUESTION_TIMER_SECONDS;
    const intervalId = window.setInterval(() => {
      setSecondsRemaining((current) => {
        const next = Math.max(0, current - 1);
        if (playTick) {
          if (next > 0 && next <= 10) {
            audioEngine.playLocal('tick', 0.5);
          } else if (next === 0 && current > 0) {
            audioEngine.playLocal('tick', 1.0);
          }
        }
        prevSecondRef.current = next;
        return next;
      });
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [
    timerKey,
    timerState?.timerDuration,
    timerState?.timerRemaining,
    timerState?.timerRunning,
    timerState?.timerStartedAt,
    timerState?.timerRestartKey,
    clockOffsetMs,
    playTick,
  ]);

  return secondsRemaining;
}

function DisplayTeamsList({ teams, selectedTeamIds = [], awardPoints = 0, awardMoment = null }) {
  const { columns: leaderboardColumns, teamsPerColumn } = getLeaderboardColumns(teams, DISPLAY_AWARD_TEAMS_PER_COLUMN);
  const densityClass = leaderboardColumns.length > 4 ? " compact ultra-compact" : leaderboardColumns.length > 2 ? " compact" : "";
  const selectedTeamSet = new Set(selectedTeamIds);
  const awardingTeamIds = new Set((awardMoment?.recipients || []).map((recipient) => recipient.teamId));

  return (
    <section
      className={`leaderboard-card display-teams-card${densityClass}`}
      style={{
        "--leaderboard-column-count": leaderboardColumns.length,
        "--display-team-row-count": Math.min(teamsPerColumn, teams.length || 1),
      }}
    >
      <div className="leaderboard-head">
        <p className="section-label">Teams</p>
        <h2>Leaderboard</h2>
      </div>
      <div className="leaderboard-list">
        {leaderboardColumns.map((column) => (
          <div className="leaderboard-column" key={`display-teams-column-${column.columnIndex}`}>
            {column.teams.map((team, teamIndex) => {
              const rank = column.columnIndex * teamsPerColumn + teamIndex + 1;
              const isSelected = selectedTeamSet.has(team.id);
              const isAwarding = awardingTeamIds.has(team.id);
              const isArmed = team.doubleTapStatus === "armed";
              const podiumClass = rank === 1 ? " podium-1" : rank === 2 ? " podium-2" : rank === 3 ? " podium-3" : "";
              return (
                <motion.div 
                  layout
                  initial={{ opacity: 0, x: -15 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ type: "spring", stiffness: 350, damping: 30 }}
                  className={`leaderboard-row${podiumClass}${isSelected ? " selected" : ""}${isAwarding ? " awarding" : ""}`} 
                  key={team.id}
                >
                  <span className={`leaderboard-rank${podiumClass}`}>{rank}</span>
                  <span className={`leaderboard-name${isArmed ? " energized" : ""}`}>
                    <span className="leaderboard-name-text">{team.name}</span>
                    {isArmed && <span className="double-tap-live-badge">⚡ 2X</span>}
                  </span>
                  <span className="leaderboard-score">
                    {isSelected && <span className="leaderboard-award">+{awardPoints}</span>}
                    <span className="leaderboard-total">{team.total}</span>
                  </span>
                </motion.div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
