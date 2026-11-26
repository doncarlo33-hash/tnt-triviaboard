import { useState, useEffect, useRef, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import { usePlayerConnection } from '../utils/remote.js';
import {
  generateUUID,
  getTeamTotal,
  getFinalWagerBudget,
  getClampedFinalWagerPair,
  computeRemainingSeconds,
  isQuestionLocked,
  formatTimer,
  computeTieBreakerResults,
  numberOrZero,
  clampNumber,
} from '../utils/helpers.js';
import { getRankedTeams, getActiveQuestion } from '../utils/state.js';

const TEAM_GRADIENTS = [
  'linear-gradient(135deg, #FF416C 0%, #FF4B2B 100%)',
  'linear-gradient(135deg, #00B4DB 0%, #0083B0 100%)',
  'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
  'linear-gradient(135deg, #8E2DE2 0%, #4A00E0 100%)',
  'linear-gradient(135deg, #f12711 0%, #f5af19 100%)',
  'linear-gradient(135deg, #ec008c 0%, #fc6767 100%)',
  'linear-gradient(135deg, #00d2ff 0%, #3a7bd5 100%)',
  'linear-gradient(135deg, #F09819 0%, #EDDE5D 100%)',
];

export default function PlayerScreen() {
  const searchParams = new URLSearchParams(window.location.search);
  const roomId = searchParams.get('room');
  
  const { remoteState: state, status, sendMessage } = usePlayerConnection(roomId);
  const [teamId, setTeamId] = useState(() => localStorage.getItem('trivia_player_teamId') || '');
  const [playerId] = useState(() => {
    let id = localStorage.getItem('trivia_playerId');
    if (!id) {
      id = generateUUID();
      localStorage.setItem('trivia_playerId', id);
    }
    return id;
  });

  const [answer, setAnswer] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [lastQuestionId, setLastQuestionId] = useState(null);
  const [newTeamName, setNewTeamName] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);

  const [secondsRemaining, setSecondsRemaining] = useState(60);
  const [wager1, setWager1] = useState(0);
  const [wager2, setWager2] = useState(0);
  const [wagerLocked, setWagerLocked] = useState(false);
  const [tbGuess, setTbGuess] = useState('');
  const [tbSubmitted, setTbSubmitted] = useState(false);

  const isEditingAnswerRef = useRef(false);
  const isEditingWagersRef = useRef(false);
  const isEditingTbRef = useRef(false);

  // Auto-claim newly registered team created via self-registration
  useEffect(() => {
    if (!teamId && state?.teamClaims) {
      const matchedEntry = Object.entries(state.teamClaims).find(([, pId]) => pId === playerId);
      if (matchedEntry) {
        const [matchedTeamId] = matchedEntry;
        setTeamId(matchedTeamId);
        localStorage.setItem('trivia_player_teamId', matchedTeamId);
        setIsRegistering(false);
        setNewTeamName('');
      }
    }
  }, [state?.teamClaims, teamId, playerId]);

  // Clear saved teamId if that team was removed by the host
  useEffect(() => {
    if (state && teamId && !(state.teams || []).some((t) => t.id === teamId)) {
      setTeamId('');
      localStorage.removeItem('trivia_player_teamId');
    }
  }, [state, teamId]);

  // Auto-reset form when a new question starts or restore answer on reconnect
  useEffect(() => {
    if (state?.activeQuestion) {
      const q = state.activeQuestion;
      const qId = q.type === 'board' ? `board-${q.categoryIndex}-${q.questionIndex}` : `final-${q.questionIndex}`;
      const existingAnswer = state.submittedAnswers?.[teamId];

      if (qId !== lastQuestionId) {
        isEditingAnswerRef.current = false;
        if (existingAnswer) {
          setAnswer(existingAnswer);
          setSubmitted(true);
        } else {
          setAnswer('');
          setSubmitted(false);
        }
        setLastQuestionId(qId);
      } else if (existingAnswer && !isEditingAnswerRef.current) {
        setAnswer(existingAnswer);
        setSubmitted(true);
      }
    } else {
      isEditingAnswerRef.current = false;
      setLastQuestionId(null);
      setAnswer('');
      setSubmitted(false);
    }
  }, [state?.activeQuestion, state?.submittedAnswers, lastQuestionId, teamId]);

  // Sync live countdown timer on player screen
  const activeQuestionView = useMemo(() => (state ? getActiveQuestion(state) : null), [state]);
  const rankedTeams = useMemo(() => (state ? getRankedTeams(state.teams || []) : []), [state?.teams]);
  const clockOffset = state?._clockOffset || 0;
  useEffect(() => {
    if (!activeQuestionView) return undefined;
    const syncTime = () => {
      setSecondsRemaining(computeRemainingSeconds(activeQuestionView, Date.now(), clockOffset));
    };
    syncTime();
    if (!activeQuestionView.timerRunning) return undefined;
    const intervalId = window.setInterval(syncTime, 250);
    return () => window.clearInterval(intervalId);
  }, [
    activeQuestionView?.question?.id,
    activeQuestionView?.timerDuration,
    activeQuestionView?.timerRemaining,
    activeQuestionView?.timerRunning,
    activeQuestionView?.timerStartedAt,
    activeQuestionView?.timerRestartKey,
    clockOffset,
  ]);

  // Sync Final Round wagers when entering final round views
  useEffect(() => {
    if (!state || !teamId) return;
    const teamObj = (state.teams || []).find((t) => t.id === teamId);
    if (!teamObj) return;
    const inFinalView = state.displayView === 'finalInstructions' || state.displayView === 'finalCategories';
    if (!inFinalView) {
      isEditingWagersRef.current = false;
      setWagerLocked(false);
      return;
    }
    if (state.finalWagersSubmitted?.[teamId] && !isEditingWagersRef.current) {
      const [cw1, cw2] = getClampedFinalWagerPair(state.finalRound || { questions: [] }, teamObj);
      setWager1(cw1);
      setWager2(cw2);
      setWagerLocked(true);
    }
  }, [state?.displayView, state?.finalWagersSubmitted, teamId]);

  // Sync Tie-Breaker guess state
  useEffect(() => {
    if (!state || !teamId) return;
    if (state.displayView !== 'tieBreaker') {
      isEditingTbRef.current = false;
      setTbGuess('');
      setTbSubmitted(false);
      return;
    }
    const existingTb = state.tieBreaker?.guesses?.[teamId];
    if (existingTb && !isEditingTbRef.current) {
      setTbGuess(existingTb);
      setTbSubmitted(true);
    }
  }, [state?.displayView, state?.tieBreaker?.guesses, teamId]);

  const handleSelectTeam = (id) => {
    if (id === '') {
      if (teamId) {
        sendMessage({ type: 'RELEASE_TEAM', teamId, playerId });
      }
    } else {
      sendMessage({ type: 'CLAIM_TEAM', teamId: id, playerId });
    }
    setTeamId(id);
    localStorage.setItem('trivia_player_teamId', id);
  };

  // Auto-claim team on reconnect
  useEffect(() => {
    if (teamId && status === 'connected') {
      sendMessage({ type: 'CLAIM_TEAM', teamId, playerId });
    }
  }, [teamId, status]);

  const handleRegisterTeam = (e) => {
    e.preventDefault();
    const clean = newTeamName.trim();
    if (!clean) return;
    setIsRegistering(true);
    sendMessage({ type: 'REGISTER_TEAM', teamName: clean, playerId });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!answer.trim() || !teamId) return;
    if (isQuestionLocked(activeQuestionView, secondsRemaining)) return;

    isEditingAnswerRef.current = false;
    sendMessage({
      type: 'SUBMIT_ANSWER',
      teamId,
      playerId,
      answer: answer.trim()
    });
    setSubmitted(true);
  };

  const renderContent = () => {
    if (!roomId) {
      return (
        <div className="player-main">
          <div className="player-card error">
            <h2>No Room ID Provided</h2>
            <p>Please scan the QR code on the display screen to join.</p>
          </div>
        </div>
      );
    }

    if (status === 'connecting') {
      return (
        <div className="player-main">
          <div className="player-card pulse">
            <h2>Connecting...</h2>
            <p style={{ opacity: 0.7, marginTop: '10px' }}>Linking to host game</p>
          </div>
        </div>
      );
    }

    if (status === 'disconnected' || status === 'error') {
      return (
        <div className="player-main">
          <div className="player-card error">
            <h2>Disconnected</h2>
            <p>Lost connection to the host. The host may have closed their browser.</p>
            <button className="primary-button" onClick={() => window.location.reload()}>Reconnect</button>
          </div>
        </div>
      );
    }

    if (!state) {
      return (
        <div className="player-main">
          <div className="player-card pulse">
            <h2>Waiting for game data...</h2>
          </div>
        </div>
      );
    }

    if (!teamId) {
      return (
        <div className="player-main">
          <div className="player-card">
            <h2 style={{ textAlign: 'center', marginBottom: '20px' }}>Select Your Team</h2>
            <div className="team-selector-list">
              {state.teams.map((t, index) => {
                const claimer = state.teamClaims?.[t.id];
                const isClaimedByOther = claimer && claimer !== playerId;
                const gradient = TEAM_GRADIENTS[index % TEAM_GRADIENTS.length];
                return (
                  <button 
                    key={t.id} 
                    className="team-select-btn" 
                    onClick={() => handleSelectTeam(t.id)}
                    style={{ 
                      background: isClaimedByOther ? 'rgba(255,255,255,0.1)' : gradient,
                      opacity: isClaimedByOther ? 0.5 : 1,
                      pointerEvents: isClaimedByOther ? 'none' : 'auto',
                      color: isClaimedByOther ? '#999' : '#fff'
                    }}
                    disabled={isClaimedByOther}
                  >
                    <span className="team-name">{t.name}</span>
                    {isClaimedByOther && <span className="team-claimed-tag">Taken</span>}
                  </button>
                );
              })}
            </div>

            {state.allowSelfRegister && (
              <form onSubmit={handleRegisterTeam} className="self-register-box">
                <p className="self-register-label">Or Create a New Team</p>
                <div className="self-register-row">
                  <input
                    type="text"
                    placeholder="Enter team name..."
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    maxLength={40}
                    className="player-input self-register-input"
                    disabled={isRegistering}
                  />
                  <button
                    type="submit"
                    className="primary-button self-register-btn"
                    disabled={!newTeamName.trim() || isRegistering}
                  >
                    {isRegistering ? "Joining..." : "Create"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      );
    }

    const teamIndex = state.teams.findIndex(t => t.id === teamId);
    const team = state.teams[teamIndex];
    if (!team) {
      return null;
    }

    const teamRank = rankedTeams.findIndex(t => t.id === teamId) + 1;
    const teamTotal = getTeamTotal(team);
    const teamGradient = TEAM_GRADIENTS[teamIndex % TEAM_GRADIENTS.length];

    const isQuestionActive = Boolean(activeQuestionView && state.displayView === 'board');
    const isFinalWagerScreen = !isQuestionActive && (state.displayView === 'finalInstructions' || state.displayView === 'finalCategories');
    const isTieBreakerScreen = !isQuestionActive && state.displayView === 'tieBreaker';

    const timerDuration = Math.max(1, numberOrZero(activeQuestionView?.timerDuration) || 60);
    const timerPct = Math.max(0, Math.min(100, (secondsRemaining / timerDuration) * 100));
    const locked = isQuestionLocked(activeQuestionView, secondsRemaining);

    // Determine scoring feedback for this team if host showed teams / awarded points
    const awardRecipient = state.awardMoment?.recipients?.find((r) => r.teamId === teamId);
    const isBoardAwarded = Boolean(activeQuestionView?.question?.awardedTeamIds?.includes(teamId));
    const teamWonPoints = Boolean(awardRecipient || isBoardAwarded);
    const pointsWon = awardRecipient?.delta ?? activeQuestionView?.question?.awardedPoints?.[teamId] ?? activeQuestionView?.question?.points ?? 0;
    const showScoringOutcome = Boolean(activeQuestionView && (activeQuestionView.showTeams || (state.awardMoment && teamWonPoints)));

    const budget = getFinalWagerBudget(team);
    const q1Title = state.finalRound?.questions?.[0]?.title || 'Final Question 1';
    const q2Title = state.finalRound?.questions?.[1]?.title || 'Final Question 2';

    const tb = state.tieBreaker || {};
    const tbParticipating = !tb.teamIds?.length || tb.teamIds.includes(teamId);
    const tbResults = computeTieBreakerResults(tb, state.teams);
    const myTbEntry = tbResults.entries.find((e) => e.teamId === teamId);

    return (
      <>
        <header className="player-header" style={{ background: teamGradient }}>
          <div className="player-team-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3>{team.name}</h3>
              {team.doubleTapStatus === 'armed' && (
                <span className="player-double-badge">⚡ 2X</span>
              )}
            </div>
            <span className="player-score">#{teamRank} • {teamTotal} pts</span>
          </div>
          <button className="text-button change-team-btn" onClick={() => handleSelectTeam('')}>Leave</button>
        </header>

        <main className="player-main">
          {isQuestionActive ? (
            <div className="player-card active-card">
              <div className="player-question-top">
                <div className="question-indicator">
                  {activeQuestionView.title} • {activeQuestionView.subtitle}
                </div>
                <div className={`player-timer-pill${secondsRemaining <= 10 ? " ending" : !activeQuestionView.timerRunning ? " paused" : ""}`}>
                  {!activeQuestionView.timerRunning && secondsRemaining > 0 ? "⏸ " : ""}
                  {formatTimer(secondsRemaining)}
                </div>
              </div>

              <div className="player-timer-bar" aria-hidden="true">
                <div
                  className={`player-timer-bar-fill${secondsRemaining <= 10 ? " ending" : ""}`}
                  style={{ width: `${timerPct}%` }}
                />
              </div>

              <div className="player-question-prompt">
                <ReactMarkdown>{activeQuestionView.question.text || "Look at the main screen!"}</ReactMarkdown>
              </div>

              {showScoringOutcome ? (
                <div className={`player-result-banner ${teamWonPoints ? "win" : "miss"}`}>
                  {teamWonPoints ? (
                    <>
                      <div className="success-icon">🎉</div>
                      <h2>+{pointsWon} pts! Correct!</h2>
                      <p>Total score: {teamTotal} pts</p>
                    </>
                  ) : (
                    <>
                      <div className="success-icon">👏</div>
                      <h2>Nice try!</h2>
                      <p>Get ready for the next clue.</p>
                    </>
                  )}
                  {answer && (
                    <div className="submitted-answer-box">
                      <strong>Your Answer:</strong>
                      <span>{answer}</span>
                    </div>
                  )}
                  {activeQuestionView.question.answer && (
                    <div className="player-official-answer">
                      <strong>Official Answer:</strong>
                      <span>{activeQuestionView.question.answer}</span>
                    </div>
                  )}
                </div>
              ) : locked ? (
                <div className="submission-success">
                  <div className="success-icon">🔒</div>
                  <h2>
                    {activeQuestionView.revealAnswer
                      ? "Answers Locked"
                      : secondsRemaining <= 0
                        ? "Time's Up!"
                        : "Answers Locked"}
                  </h2>
                  <p>
                    {activeQuestionView.revealAnswer
                      ? "The official answer has been revealed."
                      : "Submissions are closed for this question."}
                  </p>
                  {answer && (
                    <div className="submitted-answer-box">
                      <strong>Your Locked Answer:</strong>
                      <span>{answer}</span>
                    </div>
                  )}
                  {activeQuestionView.revealAnswer && activeQuestionView.question.answer && (
                    <div className="player-official-answer">
                      <strong>Official Answer:</strong>
                      <span>{activeQuestionView.question.answer}</span>
                    </div>
                  )}
                </div>
              ) : submitted ? (
                <div className="submission-success">
                  <div className="success-icon">✅</div>
                  <h2>Answer Locked In!</h2>
                  <p>You can still edit until time runs out or the host locks answers.</p>
                  <div className="submitted-answer-box">
                    <strong>Your Answer:</strong>
                    <span>{answer}</span>
                  </div>
                  <button 
                    className="secondary-button change-answer-btn" 
                    onClick={() => {
                      isEditingAnswerRef.current = true;
                      setSubmitted(false);
                    }}
                  >
                    Change Answer
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="player-form">
                  <input
                    type="text"
                    placeholder="Type your answer here..."
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    className="player-input"
                    autoComplete="off"
                    autoFocus
                  />
                  <button 
                    type="submit" 
                    className="primary-button player-submit-btn"
                    disabled={!answer.trim()}
                    style={{ background: answer.trim() ? teamGradient : 'rgba(255,255,255,0.2)' }}
                  >
                    Submit Answer
                  </button>
                </form>
              )}
            </div>
          ) : isFinalWagerScreen ? (
            <div className="player-card active-card">
              <div className="question-indicator" style={{ background: '#f59e0b', color: '#111' }}>
                🔥 Final Round Wagers
              </div>
              <p style={{ margin: '0 0 16px', opacity: 0.85 }}>
                Available Budget: <strong style={{ color: '#ffea00' }}>{budget} pts</strong>
              </p>
              {wagerLocked ? (
                <div className="submission-success">
                  <div className="success-icon">✅</div>
                  <h2>Wagers Locked In!</h2>
                  <div className="submitted-answer-box">
                    <strong>{state.displayView === 'finalCategories' ? q1Title : 'Final Question 1'}:</strong>
                    <span>{wager1} pts</span>
                  </div>
                  <div className="submitted-answer-box">
                    <strong>{state.displayView === 'finalCategories' ? q2Title : 'Final Question 2'}:</strong>
                    <span>{wager2} pts</span>
                  </div>
                  <button
                    type="button"
                    className="secondary-button change-answer-btn"
                    onClick={() => {
                      isEditingWagersRef.current = true;
                      setWagerLocked(false);
                    }}
                  >
                    Adjust Wagers
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean1 = clampNumber(numberOrZero(wager1), 0, budget);
                    const clean2 = clampNumber(numberOrZero(wager2), 0, Math.max(0, budget - clean1));
                    isEditingWagersRef.current = false;
                    setWager1(clean1);
                    setWager2(clean2);
                    sendMessage({
                      type: 'SUBMIT_FINAL_WAGERS',
                      teamId,
                      playerId,
                      wagers: [clean1, clean2],
                    });
                    setWagerLocked(true);
                  }}
                  className="player-form"
                >
                  <label className="player-wager-field">
                    <span>{state.displayView === 'finalCategories' ? q1Title : 'Final Question 1'} Wager</span>
                    <input
                      type="number"
                      min="0"
                      max={budget}
                      value={wager1}
                      onChange={(e) => {
                        const next1 = clampNumber(numberOrZero(e.target.value), 0, budget);
                        setWager1(next1);
                        if (next1 + wager2 > budget) {
                          setWager2(Math.max(0, budget - next1));
                        }
                      }}
                      className="player-input"
                    />
                  </label>
                  <label className="player-wager-field">
                    <span>{state.displayView === 'finalCategories' ? q2Title : 'Final Question 2'} Wager</span>
                    <input
                      type="number"
                      min="0"
                      max={Math.max(0, budget - wager1)}
                      value={wager2}
                      onChange={(e) => {
                        const next2 = clampNumber(numberOrZero(e.target.value), 0, Math.max(0, budget - wager1));
                        setWager2(next2);
                      }}
                      className="player-input"
                    />
                  </label>
                  <p style={{ textAlign: 'center', margin: '0 0 14px', opacity: 0.8 }}>
                    Remaining Budget: <strong>{Math.max(0, budget - wager1 - wager2)} pts</strong>
                  </p>
                  <button
                    type="submit"
                    className="primary-button player-submit-btn"
                    style={{ background: teamGradient }}
                  >
                    Lock In Wagers
                  </button>
                </form>
              )}
            </div>
          ) : isTieBreakerScreen ? (
            <div className="player-card active-card">
              <div className="question-indicator" style={{ background: '#8b5cf6' }}>
                ⚖️ Tie-Breaker Round
              </div>
              {!tbParticipating ? (
                <div className="waiting-card">
                  <div className="waiting-icon">👀</div>
                  <h2>Tie-Breaker in Progress</h2>
                  <p>Watch the main screen to see who breaks the tie!</p>
                </div>
              ) : (
                <>
                  <p className="player-question-prompt" style={{ marginBottom: '16px' }}>
                    {tb.prompt || "Enter your closest numeric guess!"}
                  </p>
                  {tb.closestWithoutGoingOver && (
                    <p style={{ textAlign: 'center', color: '#ffea00', fontSize: '0.9rem', marginBottom: '12px' }}>
                      Rule: Closest without going over!
                    </p>
                  )}
                  {tb.revealResult ? (
                    <div className={`player-result-banner ${myTbEntry?.isWinner ? "win" : "miss"}`}>
                      <div className="success-icon">{myTbEntry?.isWinner ? "👑" : "⚖️"}</div>
                      <h2>{myTbEntry?.isWinner ? "You Won the Tie-Breaker!" : "Tie-Breaker Complete"}</h2>
                      <p>Target Number: <strong>{tbResults.target ?? tb.targetAnswer}</strong></p>
                      {myTbEntry?.rawGuess && (
                        <div className="submitted-answer-box">
                          <strong>Your Guess:</strong>
                          <span>{myTbEntry.rawGuess}</span>
                        </div>
                      )}
                    </div>
                  ) : tbSubmitted ? (
                    <div className="submission-success">
                      <div className="success-icon">✅</div>
                      <h2>Guess Locked In!</h2>
                      <div className="submitted-answer-box">
                        <strong>Your Guess:</strong>
                        <span>{tbGuess}</span>
                      </div>
                      <button
                        type="button"
                        className="secondary-button change-answer-btn"
                        onClick={() => {
                          isEditingTbRef.current = true;
                          setTbSubmitted(false);
                        }}
                      >
                        Change Guess
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!tbGuess.trim()) return;
                        isEditingTbRef.current = false;
                        sendMessage({
                          type: 'SUBMIT_TIEBREAKER',
                          teamId,
                          playerId,
                          guess: tbGuess.trim(),
                        });
                        setTbSubmitted(true);
                      }}
                      className="player-form"
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="Enter a number..."
                        value={tbGuess}
                        onChange={(e) => setTbGuess(e.target.value)}
                        className="player-input"
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="primary-button player-submit-btn"
                        disabled={!tbGuess.trim()}
                        style={{ background: tbGuess.trim() ? teamGradient : 'rgba(255,255,255,0.2)' }}
                      >
                        Lock In Guess
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="player-card waiting-card">
              <div className="waiting-icon">👀</div>
              <h2>Get Ready!</h2>
              <p>Look at the main screen. Waiting for the next question...</p>
            </div>
          )}
        </main>
      </>
    );
  };

  return (
    <div className="player-screen-container">
      {renderContent()}
      <style>{`
        .player-screen-container {
          min-height: 100vh;
          background: #0f172a;
          color: white;
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
          display: flex;
          flex-direction: column;
        }
        .player-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 20px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.1);
          box-shadow: 0 4px 15px rgba(0,0,0,0.3);
        }
        .player-team-info h3 {
          margin: 0;
          font-size: 1.6rem;
          color: #fff;
          text-shadow: 0 2px 4px rgba(0,0,0,0.3);
          font-weight: 800;
        }
        .player-score {
          font-size: 1.1rem;
          color: rgba(255,255,255,0.9);
          font-weight: 600;
          background: rgba(0,0,0,0.2);
          padding: 4px 12px;
          border-radius: 20px;
          display: inline-block;
          margin-top: 5px;
        }
        .change-team-btn {
          background: rgba(0,0,0,0.3) !important;
          color: white !important;
          border-radius: 8px !important;
          padding: 8px 16px !important;
        }
        .player-main {
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
        }
        .player-card {
          background: #1e293b;
          border: 1px solid rgba(255, 255, 255, 0.05);
          border-radius: 20px;
          padding: 30px;
          width: 100%;
          max-width: 500px;
          box-shadow: 0 20px 40px rgba(0,0,0,0.4);
        }
        .player-card.error {
          border-color: #ef4444;
          text-align: center;
        }
        .pulse {
          animation: pulse 2s infinite;
        }
        @keyframes pulse {
          0% { transform: scale(1); }
          50% { transform: scale(1.02); }
          100% { transform: scale(1); }
        }
        .team-selector-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .team-select-btn {
          width: 100%;
          padding: 16px 20px;
          border: none;
          border-radius: 12px;
          font-size: 1.3rem;
          font-weight: bold;
          cursor: pointer;
          transition: transform 0.2s, box-shadow 0.2s;
          display: flex;
          justify-content: space-between;
          align-items: center;
          box-shadow: 0 4px 10px rgba(0,0,0,0.2);
        }
        .team-select-btn:active {
          transform: scale(0.98);
        }
        .team-claimed-tag {
          font-size: 0.9rem;
          background: rgba(0,0,0,0.3);
          padding: 4px 10px;
          border-radius: 12px;
          text-transform: uppercase;
        }
        .waiting-card {
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .waiting-icon {
          font-size: 4rem;
          margin-bottom: 20px;
          animation: float 3s ease-in-out infinite;
        }
        @keyframes float {
          0% { transform: translateY(0px); }
          50% { transform: translateY(-10px); }
          100% { transform: translateY(0px); }
        }
        .waiting-card h2 {
          font-size: 2rem;
          margin-bottom: 10px;
        }
        .waiting-card p {
          opacity: 0.7;
          font-size: 1.1rem;
        }
        .question-indicator {
          background: #ef4444;
          color: white;
          text-transform: uppercase;
          font-weight: bold;
          font-size: 0.8rem;
          padding: 6px 12px;
          border-radius: 20px;
          display: inline-block;
          margin-bottom: 20px;
          letter-spacing: 1px;
        }
        .player-input {
          width: 100%;
          padding: 24px;
          font-size: 1.5rem;
          background: rgba(0,0,0,0.4);
          border: 2px solid rgba(255,255,255,0.1);
          border-radius: 12px;
          color: white;
          margin-bottom: 20px;
          box-sizing: border-box;
          transition: all 0.2s;
          text-align: center;
        }
        .player-input:focus {
          outline: none;
          border-color: rgba(255,255,255,0.5);
          background: rgba(0,0,0,0.6);
          box-shadow: 0 0 20px rgba(255,255,255,0.1);
        }
        .player-submit-btn {
          width: 100%;
          padding: 20px;
          font-size: 1.4rem;
          font-weight: bold;
          border-radius: 12px;
          border: none;
          color: white;
          text-shadow: 0 2px 4px rgba(0,0,0,0.3);
          box-shadow: 0 8px 20px rgba(0,0,0,0.2);
          transition: transform 0.1s;
        }
        .player-submit-btn:active {
          transform: translateY(2px);
        }
        .player-submit-btn:disabled {
          box-shadow: none;
          color: rgba(255,255,255,0.4);
        }
        .submission-success {
          text-align: center;
        }
        .success-icon {
          font-size: 4rem;
          margin-bottom: 20px;
          animation: pop 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275);
        }
        @keyframes pop {
          0% { transform: scale(0); }
          100% { transform: scale(1); }
        }
        .submission-success h2 {
          font-size: 2rem;
          margin-bottom: 10px;
        }
        .submitted-answer-box {
          margin-top: 24px;
          padding: 20px;
          background: rgba(0,0,0,0.3);
          border-radius: 12px;
          border: 1px solid rgba(255,255,255,0.1);
        }
        .submitted-answer-box strong {
          display: block;
          margin-bottom: 8px;
          opacity: 0.7;
          text-transform: uppercase;
          font-size: 0.9rem;
          letter-spacing: 1px;
        }
        .submitted-answer-box span {
          font-size: 1.8rem;
          font-weight: bold;
          color: #ffea00;
          word-break: break-word;
        }
        .change-answer-btn {
          margin-top: 24px;
          width: 100%;
          padding: 16px;
          border-radius: 12px;
          font-size: 1.1rem;
        }
        .player-double-badge {
          font-size: 0.78rem;
          font-weight: 900;
          padding: 3px 9px;
          border-radius: 999px;
          background: rgba(0,0,0,0.4);
          color: #ffea00;
          border: 1px solid rgba(255,234,0,0.6);
        }
        .player-question-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          margin-bottom: 10px;
          flex-wrap: wrap;
        }
        .player-question-top .question-indicator {
          margin-bottom: 0;
        }
        .player-timer-pill {
          font-weight: 900;
          font-size: 1.05rem;
          padding: 5px 12px;
          border-radius: 999px;
          background: rgba(255,255,255,0.12);
          color: #fff;
          font-variant-numeric: tabular-nums;
        }
        .player-timer-pill.ending {
          background: rgba(239, 68, 68, 0.35);
          color: #fecaca;
          border: 1px solid #ef4444;
        }
        .player-timer-pill.paused {
          background: rgba(245, 158, 11, 0.28);
          color: #fde68a;
        }
        .player-timer-bar {
          width: 100%;
          height: 6px;
          border-radius: 999px;
          background: rgba(255,255,255,0.1);
          overflow: hidden;
          margin-bottom: 16px;
        }
        .player-timer-bar-fill {
          height: 100%;
          background: linear-gradient(90deg, #f59e0b, #ffea00);
          transition: width 0.35s linear;
        }
        .player-timer-bar-fill.ending {
          background: linear-gradient(90deg, #dc2626, #ef4444);
        }
        .player-question-prompt {
          font-size: 1.15rem;
          line-height: 1.45;
          padding: 14px 16px;
          border-radius: 14px;
          background: rgba(0,0,0,0.28);
          border: 1px solid rgba(255,255,255,0.08);
          margin-bottom: 18px;
          text-align: center;
        }
        .player-question-prompt p {
          margin: 0;
        }
        .player-official-answer {
          margin-top: 16px;
          padding: 16px;
          border-radius: 12px;
          background: rgba(16, 185, 129, 0.16);
          border: 1px solid rgba(16, 185, 129, 0.4);
          text-align: center;
        }
        .player-official-answer strong {
          display: block;
          font-size: 0.8rem;
          text-transform: uppercase;
          letter-spacing: 1px;
          color: #6ee7b7;
          margin-bottom: 6px;
        }
        .player-official-answer span {
          font-size: 1.45rem;
          font-weight: 800;
          color: #fff;
        }
        .player-result-banner {
          text-align: center;
          padding: 18px;
          border-radius: 16px;
        }
        .player-result-banner.win {
          background: rgba(16, 185, 129, 0.18);
          border: 1px solid rgba(16, 185, 129, 0.45);
        }
        .player-result-banner.miss {
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.12);
        }
        .player-wager-field {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-bottom: 12px;
        }
        .player-wager-field span {
          font-size: 0.85rem;
          font-weight: 700;
          color: rgba(255,255,255,0.8);
          text-transform: uppercase;
          letter-spacing: 0.06em;
        }
        .player-wager-field .player-input {
          margin-bottom: 0;
          padding: 16px;
        }
        .self-register-box {
          margin-top: 22px;
          padding-top: 18px;
          border-top: 1px solid rgba(255,255,255,0.1);
        }
        .self-register-label {
          margin: 0 0 10px;
          text-align: center;
          font-size: 0.9rem;
          opacity: 0.75;
          text-transform: uppercase;
          letter-spacing: 0.08em;
        }
        .self-register-row {
          display: flex;
          gap: 8px;
        }
        .self-register-input {
          margin-bottom: 0 !important;
          padding: 14px 16px !important;
          font-size: 1.05rem !important;
          text-align: left !important;
          flex: 1;
        }
        .self-register-btn {
          border-radius: 12px;
          padding: 0 18px;
          font-weight: 700;
          border: none;
          cursor: pointer;
        }
      `}</style>
    </div>
  );
}

