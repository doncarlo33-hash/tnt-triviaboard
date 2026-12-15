import { useState, useEffect } from 'react';
import { LabeledInput, LabeledTextarea, MediaUploadField } from './FormControls.jsx';
import { QuestionTimer } from './QuestionCard.jsx';
import RoundController from './RoundController.jsx';
import { useSettings } from '../settingsStore.js';
import { verifyTriviaAnswer, verifyTriviaAnswersBatch, rewriteSingleQuestion, factCheckTriviaQuestions } from '../utils/ai.js';
import { loadAiStudioDataAsync, sampleStyleExamples, getAvoidAnswersList } from '../utils/aiStudioStore.js';

export default function QuestionModal({
  state,
  modalQuestion,
  closeModal,
  updateState,
  applyBoardScore,
  resetQuestion,
  revokeQuestionTeamScore,
  setRevealAnswer,
  setShowTeams,
  setFullscreenImage,
  playActiveQuestionMedia,
  setAwardSelectedTeamIds,
  setRoundStage,
  restartQuestionTimer,
  toggleQuestionTimer,
  addQuestionTimerSeconds,
  toggleAnswersLocked,
  openNextUnaskedQuestion,
  hasNextUnasked,
  showLeaderboardOnDisplay,
  showBoardOnDisplay,
}) {
  const { categoryIndex, questionIndex } = modalQuestion;
  const category = state.categories[categoryIndex];
  const question = category.questions[questionIndex];
  const questionTitle = question.kind === "booster" ? `${category.title} - Booster` : `${category.title} - ${question.points} points`;
  const isAnswerVisible = Boolean(state.activeQuestion?.revealAnswer);
  const areTeamsVisible = Boolean(state.activeQuestion?.showTeams);
  const isImageFullscreen = Boolean(state.activeQuestion?.fullscreenImage);
  const isTimerRunning = state.activeQuestion?.timerRunning !== false;
  const areAnswersLocked = Boolean(state.activeQuestion?.answersLocked);
  const hasQuestionProgress = Boolean(question.answered || (Array.isArray(question.awardedTeamIds) && question.awardedTeamIds.length > 0));

  return (
    <div className="modal-backdrop" onClick={closeModal}>
      <div className="question-modal-card" onClick={(event) => event.stopPropagation()}>
        <div className="question-modal-header">
          <div>
            <p className="section-label">Question Controls</p>
            <h2>{questionTitle}</h2>
          </div>
          {hasQuestionProgress && (
            <button
              type="button"
              className="secondary-button"
              style={{ borderColor: 'rgba(255, 100, 100, 0.45)', color: '#ffb3b3' }}
              onClick={() => {
                if (window.confirm("Reset this question? Any points awarded for this question will be rolled back and it will be marked unasked.")) {
                  resetQuestion(categoryIndex, questionIndex);
                }
              }}
            >
              Reset Question
            </button>
          )}
        </div>
        <div className="question-modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <LabeledTextarea
                label="Prompt"
                value={question.text}
                onChange={(value) => updateState((draft) => {
                  draft.categories[categoryIndex].questions[questionIndex].text = value;
                  return draft;
                }, { coalesceKey: `q-text-${categoryIndex}-${questionIndex}` })}
              />
              <LabeledInput
                label="Answer"
                value={question.answer}
                onChange={(value) => updateState((draft) => {
                  draft.categories[categoryIndex].questions[questionIndex].answer = value;
                  return draft;
                }, { coalesceKey: `q-ans-${categoryIndex}-${questionIndex}` })}
              />
              <LabeledTextarea
                label="Host Notes (Private — never shown on display)"
                value={question.notes || ""}
                onChange={(value) => updateState((draft) => {
                  draft.categories[categoryIndex].questions[questionIndex].notes = value;
                  return draft;
                }, { coalesceKey: `q-notes-${categoryIndex}-${questionIndex}` })}
              />
              <InlineAiAuthorBar
                state={state}
                category={category}
                question={question}
                categoryIndex={categoryIndex}
                questionIndex={questionIndex}
                updateState={updateState}
              />
              <div className="final-team-card">
                <strong style={{ display: 'block', marginBottom: '10px' }}>Question Media</strong>
                <div className="media-upload-grid" style={{ display: 'grid', gap: '10px' }}>
                  <div className="modal-media-field">
                    <MediaUploadField
                      label="Image"
                      accept="image/*"
                      currentValue={question.imageUrl}
                      onChange={(mediaRef) => updateState((draft) => {
                        draft.categories[categoryIndex].questions[questionIndex].imageUrl = mediaRef;
                        return draft;
                      })}
                    />
                    {question.imageUrl && (
                      <button
                        type="button"
                        className="tiny-button danger-outline-button"
                        onClick={() => updateState((draft) => {
                          draft.categories[categoryIndex].questions[questionIndex].imageUrl = "";
                          return draft;
                        })}
                      >
                        Clear Image
                      </button>
                    )}
                  </div>
                  <div className="modal-media-field">
                    <MediaUploadField
                      label="Audio"
                      accept="audio/*"
                      currentValue={question.audioUrl}
                      onChange={(mediaRef) => updateState((draft) => {
                        draft.categories[categoryIndex].questions[questionIndex].audioUrl = mediaRef;
                        return draft;
                      })}
                    />
                    {question.audioUrl && (
                      <button
                        type="button"
                        className="tiny-button danger-outline-button"
                        onClick={() => updateState((draft) => {
                          draft.categories[categoryIndex].questions[questionIndex].audioUrl = "";
                          return draft;
                        })}
                      >
                        Clear Audio
                      </button>
                    )}
                  </div>
                  <div className="modal-media-field">
                    <MediaUploadField
                      label="Video"
                      accept="video/*"
                      currentValue={question.videoUrl}
                      onChange={(mediaRef) => updateState((draft) => {
                        draft.categories[categoryIndex].questions[questionIndex].videoUrl = mediaRef;
                        return draft;
                      })}
                    />
                    {question.videoUrl && (
                      <button
                        type="button"
                        className="tiny-button danger-outline-button"
                        onClick={() => updateState((draft) => {
                          draft.categories[categoryIndex].questions[questionIndex].videoUrl = "";
                          return draft;
                        })}
                      >
                        Clear Video
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <AIVerificationPanel question={question} />
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="final-team-card">
                <strong>Display Controls</strong>
                {!isAnswerVisible && <QuestionTimer timerState={state.activeQuestion} playTick={false} />}
                <p className="helper-text">Control what appears on the audience question screen.</p>
                <RoundController
                  activeQuestion={{
                    title: questionTitle,
                    question,
                    revealAnswer: isAnswerVisible,
                    showTeams: areTeamsVisible,
                    timerRunning: isTimerRunning,
                    answersLocked: areAnswersLocked,
                  }}
                  setRoundStage={setRoundStage}
                  restartQuestionTimer={restartQuestionTimer}
                  toggleQuestionTimer={toggleQuestionTimer}
                  addQuestionTimerSeconds={addQuestionTimerSeconds}
                  toggleAnswersLocked={toggleAnswersLocked}
                  playActiveQuestionMedia={playActiveQuestionMedia}
                  showLeaderboardOnDisplay={showLeaderboardOnDisplay}
                  showBoardOnDisplay={showBoardOnDisplay}
                />
                <div className="team-tools">
                  <button type="button" className="secondary-button" onClick={() => setRevealAnswer(!isAnswerVisible)}>
                    {isAnswerVisible ? "Hide Answer" : "Show Answer"}
                  </button>
                  <button type="button" className="secondary-button" onClick={() => setShowTeams(!areTeamsVisible)}>
                    {areTeamsVisible ? "Hide Teams" : "Show Teams"}
                  </button>
                  {toggleQuestionTimer && (
                    <button type="button" className="secondary-button" onClick={toggleQuestionTimer}>
                      {isTimerRunning ? "Pause Timer" : "Start Timer"}
                    </button>
                  )}
                  {addQuestionTimerSeconds && (
                    <button type="button" className="secondary-button" onClick={() => addQuestionTimerSeconds(15)}>
                      +15s
                    </button>
                  )}
                  {toggleAnswersLocked && (
                    <button
                      type="button"
                      className={areAnswersLocked ? "primary-button locked-btn" : "secondary-button"}
                      onClick={toggleAnswersLocked}
                    >
                      {areAnswersLocked ? "🔓 Unlock Answers" : "🔒 Lock Answers"}
                    </button>
                  )}
                  {question.imageUrl && (
                    <button type="button" className="secondary-button" onClick={() => setFullscreenImage(!isImageFullscreen)}>
                      {isImageFullscreen ? "Close Image Fullscreen" : "Show Image Fullscreen"}
                    </button>
                  )}
                  {(question.audioUrl || question.videoUrl) && (
                    <button type="button" className="secondary-button" onClick={playActiveQuestionMedia}>
                      Play Media
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <AwardPanel
            title="Award Correct"
            buttonLabel={`+${question.points}`}
            buttonClass="primary-button"
            teams={state.teams}
            question={question}
            submittedAnswers={state.submittedAnswers || {}}
            onApply={(teamIds) => applyBoardScore(teamIds, categoryIndex, question)}
            onRevoke={(teamId) => revokeQuestionTeamScore(categoryIndex, questionIndex, teamId)}
            onSelectionChange={setAwardSelectedTeamIds}
            onClose={closeModal}
            onNextUnasked={openNextUnaskedQuestion ? () => openNextUnaskedQuestion(categoryIndex, questionIndex) : null}
            hasNextUnasked={hasNextUnasked}
          />

        </div>
      </div>
    </div>
  );
}

export function AwardPanel({ title, buttonLabel, buttonClass, teams, question, submittedAnswers = {}, onApply, onRevoke, onSelectionChange, onClose, onNextUnasked, hasNextUnasked }) {
  const { settings, serverAiConfigured } = useSettings();
  const hasApiKey = Boolean(settings?.aiApiKey?.trim()) || serverAiConfigured;
  const [selectedTeamIds, setSelectedTeamIds] = useState([]);
  const [isAutoGrading, setIsAutoGrading] = useState(false);
  const [aiReasons, setAiReasons] = useState({});
  const awardedTeamIds = Array.isArray(question.awardedTeamIds) ? question.awardedTeamIds : [];
  const selectedAwardableTeamIds = selectedTeamIds.filter((teamId) => !awardedTeamIds.includes(teamId));

  const teamIdsString = teams.map(t => t.id).sort().join(',');

  useEffect(() => {
    setAiReasons({});
  }, [question.id]);

  useEffect(() => {
    const nextTeamIds = selectedTeamIds.filter((teamId) => teams.some((team) => team.id === teamId));
    if (nextTeamIds.length !== selectedTeamIds.length) {
      setAwardSelection(nextTeamIds);
    }
  }, [teamIdsString]);

  function setAwardSelection(nextTeamIds) {
    setSelectedTeamIds(nextTeamIds);
    onSelectionChange?.(nextTeamIds);
  }

  function toggleTeam(teamId) {
    setAwardSelection(
      selectedTeamIds.includes(teamId)
        ? selectedTeamIds.filter((entry) => entry !== teamId)
        : [...selectedTeamIds, teamId],
    );
  }

  function selectAllTeams() {
    setAwardSelection(teams.map((team) => team.id));
  }

  function clearSelection() {
    setAwardSelection([]);
  }

  function applySelection() {
    const teamIds = selectedAwardableTeamIds;
    onApply(teamIds);
    setAwardSelection([]);
  }

  async function handleAutoGrade() {
    if (!hasApiKey) {
      alert('Please configure your Gemini API Key in the Settings to use Auto-Grade.');
      return;
    }
    
    const answersToGrade = teams
      .filter(t => submittedAnswers[t.id] && !awardedTeamIds.includes(t.id))
      .map(t => ({ id: t.id, answer: submittedAnswers[t.id] }));

    if (answersToGrade.length === 0) return;

    setIsAutoGrading(true);
    try {
      const results = await verifyTriviaAnswersBatch(settings.aiApiKey, question.text, question.answer, answersToGrade);

      const reasonsMap = {};
      results.forEach((r) => {
        if (r && r.id && r.reason) {
          reasonsMap[r.id] = { isCorrect: Boolean(r.isCorrect), reason: r.reason };
        }
      });
      setAiReasons(reasonsMap);

      const correctIds = results.filter(r => r.isCorrect).map(r => r.id);
      const newSelectedIds = [...new Set([...selectedTeamIds, ...correctIds])];
      setAwardSelection(newSelectedIds);
    } catch (err) {
      console.error("Auto-grade error:", err);
      alert('Auto-grade failed: ' + err.message);
    } finally {
      setIsAutoGrading(false);
    }
  }

  return (
    <div className="final-team-card">
      <strong>{title}</strong>
      <div className="selection-toolbar" style={{ flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <span className="mini-label">Teams</span>
          <div className="selection-actions">
            <button type="button" className="tiny-button" onClick={selectAllTeams}>Select All</button>
            <button type="button" className="tiny-button" onClick={clearSelection}>Clear</button>
            <button 
              type="button" 
              className="tiny-button" 
              onClick={handleAutoGrade}
              disabled={isAutoGrading || Object.keys(submittedAnswers).length === 0}
              style={{ 
                color: Object.keys(submittedAnswers).length === 0 ? 'rgba(255,234,0,0.4)' : '#ffea00', 
                borderColor: Object.keys(submittedAnswers).length === 0 ? 'rgba(255,234,0,0.2)' : 'rgba(255,234,0,0.5)',
                pointerEvents: Object.keys(submittedAnswers).length === 0 ? 'none' : 'auto'
              }}
            >
              {isAutoGrading ? "Grading..." : Object.keys(submittedAnswers).length === 0 ? "Waiting for answers" : "Auto-Grade ✨"}
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {hasNextUnasked && onNextUnasked && (
            <button type="button" className="secondary-button" onClick={onNextUnasked} style={{ padding: '6px 12px', minHeight: '32px', fontSize: '0.85rem' }}>
              Next Unasked →
            </button>
          )}
          {onClose && (
            <button type="button" className="ghost-button" onClick={onClose} style={{ padding: '6px 12px', minHeight: '32px', fontSize: '0.85rem' }}>
              Close
            </button>
          )}
          <button
            type="button"
            className={buttonClass}
            onClick={applySelection}
            disabled={selectedAwardableTeamIds.length === 0}
            style={{ padding: '6px 16px', minHeight: '32px', fontSize: '0.95rem' }}
          >
            {buttonLabel}
          </button>
        </div>
      </div>
      <div className="team-selector-list" style={{ maxHeight: '65vh', overflowY: 'auto', paddingRight: '8px' }}>
        {teams.map((team) => {
          const isSelected = selectedTeamIds.includes(team.id);
          const aiVerdict = aiReasons[team.id];
          return (
            <label key={team.id} className={`team-selector-item${isSelected ? " selected" : ""}`}>
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => toggleTeam(team.id)}
              />
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span className="team-selector-name">{team.name}</span>
                {submittedAnswers[team.id] && (
                  <span style={{ fontSize: '0.85rem', color: '#ffea00', marginTop: '2px' }}>
                    "{submittedAnswers[team.id]}"
                  </span>
                )}
                {aiVerdict && (
                  <span className={`ai-verdict-hint ${aiVerdict.isCorrect ? "correct" : "incorrect"}`}>
                    {aiVerdict.isCorrect ? "✓" : "✗"} {aiVerdict.reason}
                  </span>
                )}
              </div>
              {question.kind !== "booster" && (
                <span className={`double-tag${team.doubleTapStatus === "armed" ? " armed" : ""}${team.doubleTapStatus === "used" ? " used" : ""}`}>
                  {team.doubleTapStatus === "used"
                    ? "Double used"
                    : team.doubleTapStatus === "armed"
                      ? `Double C${(team.doubleTapCategoryIndex ?? 0) + 1}`
                      : "Double ready"}
                </span>
              )}
              {awardedTeamIds.includes(team.id) && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
                  <span className="double-tag used">Awarded</span>
                  {onRevoke && (
                    <button
                      type="button"
                      className="tiny-button"
                      style={{ padding: '3px 8px', fontSize: '0.72rem', borderColor: 'rgba(255, 100, 100, 0.4)', color: '#ffb3b3' }}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onRevoke(team.id);
                      }}
                      title="Roll back points awarded to this team for this question"
                    >
                      Undo
                    </button>
                  )}
                </span>
              )}
            </label>
          );
        })}
      </div>

    </div>
  );
}


function InlineAiAuthorBar({ state, category, question, categoryIndex, questionIndex, updateState }) {
  const { settings, serverAiConfigured } = useSettings();
  const hasApiKey = Boolean(settings?.aiApiKey?.trim()) || serverAiConfigured;
  const [busyAction, setBusyAction] = useState('');
  const [factCheck, setFactCheck] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setFactCheck(null);
    setError(null);
  }, [question.id]);

  async function runRewrite(label, instruction) {
    if (!hasApiKey) return;
    setBusyAction(label);
    setError(null);
    setFactCheck(null);
    try {
      const studioData = await loadAiStudioDataAsync();
      const examples = sampleStyleExamples(studioData.archive, 16);
      const avoidAnswers = getAvoidAnswersList(studioData.archive, state, 140);
      const value = question.kind === 'booster' ? 'BOOST' : question.points;

      const updated = await rewriteSingleQuestion(settings.aiApiKey, {
        categoryTitle: category.title,
        value,
        currentPrompt: question.text,
        currentAnswer: question.answer,
        currentNotes: question.notes,
        instruction,
        styleProfile: studioData.styleProfile,
        customInstructions: studioData.customInstructions,
        examples,
        avoidAnswers,
      });

      updateState((draft) => {
        const target = draft.categories?.[categoryIndex]?.questions?.[questionIndex];
        if (!target) return draft;
        if (updated.prompt) target.text = updated.prompt;
        if (updated.answer) target.answer = updated.answer;
        if (updated.notes !== undefined) target.notes = updated.notes;
        return draft;
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  async function runFactCheck() {
    if (!hasApiKey || !question.text?.trim() || !question.answer?.trim()) return;
    setBusyAction('check');
    setError(null);
    try {
      const results = await factCheckTriviaQuestions(settings.aiApiKey, [
        {
          id: question.id,
          category: category.title,
          value: question.kind === 'booster' ? 'BOOST' : question.points,
          prompt: question.text,
          answer: question.answer,
        },
      ]);
      setFactCheck(results[0] || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  return (
    <div className="ai-inline-author-bar">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <span className="mini-label" style={{ marginBottom: 0 }}>✨ AI Author</span>
        {!hasApiKey && <span className="double-tag used">Add API Key in Settings</span>}
      </div>
      <div className="ai-inline-author-actions">
        <button
          type="button"
          className="tiny-button"
          disabled={!hasApiKey || Boolean(busyAction)}
          title={hasApiKey ? 'Generate a fresh clue in your style' : 'Configure Gemini API Key in Settings'}
          onClick={() => runRewrite('new', 'Write a brand-new, creative trivia question for this category and point value.')}
        >
          {busyAction === 'new' ? '⏳...' : '✨ New Clue'}
        </button>
        <button
          type="button"
          className="tiny-button"
          disabled={!hasApiKey || Boolean(busyAction)}
          onClick={() => runRewrite('easier', 'Rewrite or replace this clue so it is easier and more accessible for pub players.')}
        >
          {busyAction === 'easier' ? '⏳...' : 'Easier'}
        </button>
        <button
          type="button"
          className="tiny-button"
          disabled={!hasApiKey || Boolean(busyAction)}
          onClick={() => runRewrite('harder', 'Rewrite or replace this clue so it is harder and worthy of a higher point value.')}
        >
          {busyAction === 'harder' ? '⏳...' : 'Harder'}
        </button>
        <button
          type="button"
          className="tiny-button"
          disabled={!hasApiKey || Boolean(busyAction)}
          onClick={() => runRewrite('shorter', 'Tighten and shorten this question prompt so it reads fast and punchy aloud.')}
        >
          {busyAction === 'shorter' ? '⏳...' : 'Shorter'}
        </button>
        <button
          type="button"
          className="tiny-button"
          disabled={!hasApiKey || Boolean(busyAction) || !question.text?.trim() || !question.answer?.trim()}
          onClick={runFactCheck}
        >
          {busyAction === 'check' ? '⏳...' : '🛡️ Fact-Check'}
        </button>
      </div>

      {error && (
        <div className="ai-fact-banner error">
          <span>{error}</span>
        </div>
      )}

      {factCheck && (
        <div className={`ai-fact-banner ${factCheck.status || 'ok'}`}>
          <span>
            {factCheck.status === 'ok'
              ? '✓ Factually solid and unambiguous.'
              : `${factCheck.status === 'error' ? '⚠️ Error:' : '🔍 Review:'} ${factCheck.issue}`}
          </span>
          {factCheck.status !== 'ok' && (factCheck.suggestedPrompt || factCheck.suggestedAnswer) && (
            <button
              type="button"
              className="tiny-button"
              onClick={() => {
                updateState((draft) => {
                  const target = draft.categories?.[categoryIndex]?.questions?.[questionIndex];
                  if (!target) return draft;
                  if (factCheck.suggestedPrompt) target.text = factCheck.suggestedPrompt;
                  if (factCheck.suggestedAnswer) target.answer = factCheck.suggestedAnswer;
                  return draft;
                });
                setFactCheck({ ...factCheck, status: 'ok', issue: '' });
              }}
            >
              Apply Fix
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function AIVerificationPanel({ question }) {
  const { settings, serverAiConfigured } = useSettings();
  const hasApiKey = Boolean(settings?.aiApiKey?.trim()) || serverAiConfigured;
  const [guess, setGuess] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  async function handleVerify() {
    if (!guess.trim()) return;
    setLoading(true);
    setResult(null);
    setError(null);
    try {
      const verdict = await verifyTriviaAnswer(settings.aiApiKey, question.text, question.answer, guess);
      setResult(verdict);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="final-team-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <strong>AI Answer Verification</strong>
        {!hasApiKey && <span className="double-tag used">API Key Required in Settings</span>}
      </div>
      
      <div style={{ display: 'flex', gap: '8px' }}>
        <input 
          className="form-input" 
          value={guess} 
          onChange={e => setGuess(e.target.value)} 
          placeholder="Enter team's challenged answer..." 
          style={{ flex: 1 }}
          onKeyDown={e => e.key === 'Enter' && handleVerify()}
          disabled={!hasApiKey || loading}
        />
        <button 
          type="button" 
          className="primary-button" 
          onClick={handleVerify}
          disabled={!hasApiKey || loading || !guess.trim()}
          style={{ whiteSpace: 'nowrap' }}
        >
          {loading ? "Verifying..." : "Verify with AI"}
        </button>
      </div>

      {error && (
        <div style={{ marginTop: '12px', padding: '12px', background: 'rgba(255, 60, 60, 0.1)', borderLeft: '4px solid #ff3c3c', color: '#ffcdcd', fontSize: '0.9rem' }}>
          {error}
        </div>
      )}

      {result && (
        <div style={{ marginTop: '12px', padding: '12px', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '8px', fontSize: '0.95rem', lineHeight: '1.5' }}>
          <strong style={{ color: result.toLowerCase().includes('incorrect') ? '#ff5252' : '#69f0ae' }}>AI Verdict: </strong>
          {result}
        </div>
      )}
    </div>
  );
}
