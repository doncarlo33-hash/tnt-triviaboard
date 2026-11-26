import React from 'react';
import { getQuestionLabel } from '../utils/helpers.js';
import { audioEngine } from '../utils/audio.js';

export default React.memo(function GameBoard({
  categories,
  displayCategoryIndex,
  updateState,
  importQuestionsSpreadsheet,
  downloadSpreadsheetTemplate,
  importQuestionMediaFiles,
  showDisplayCategory,
  openQuestionModal,
  resetCategory,
  resetQuestion,
  aiFillCategory,
  aiFillingCategoryIndex,
}) {
  return (
    <section className="panel panel-wide admin-workspace-panel">
      <div className="panel-header">
        <div>
          <p className="section-label">Board Setup</p>
          <h2>Categories and Questions</h2>
        </div>
        <div className="hero-actions">
          {downloadSpreadsheetTemplate && (
            <button type="button" className="ghost-button" onClick={downloadSpreadsheetTemplate}>
              📥 Template (.xlsx)
            </button>
          )}
          <label className="secondary-button file-label" htmlFor="questionSpreadsheet">📊 Import Spreadsheet</label>
          <input
            id="questionSpreadsheet"
            type="file"
            accept=".xlsx,.xls,.csv"
            hidden
            onChange={importQuestionsSpreadsheet}
          />
          <label className="secondary-button file-label" htmlFor="questionMediaFiles">🎬 Import Media</label>
          <input
            id="questionMediaFiles"
            type="file"
            accept="image/*,audio/*,video/*"
            multiple
            hidden
            onChange={importQuestionMediaFiles}
          />
        </div>
      </div>

      <div className="board-editor">
        {categories.map((category, categoryIndex) => {
          const answeredCount = category.questions.filter((q) => q.answered).length;
          const hasProgress = category.questions.some(
            (q) => q.answered || (Array.isArray(q.awardedTeamIds) && q.awardedTeamIds.length > 0)
          );
          return (
            <div className={`board-card${displayCategoryIndex === categoryIndex ? " active-category-card" : ""}`} key={category.id}>
              <div className="board-card-top">
                <span className="mini-label" style={{ marginBottom: 0 }}>Round {categoryIndex + 1}</span>
                <span className="board-card-progress">{answeredCount}/{category.questions.length}</span>
              </div>
              <input
                type="text"
                className="category-title-input"
                value={category.title}
                aria-label={`Category ${categoryIndex + 1} title`}
                placeholder={`Category ${categoryIndex + 1}`}
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  updateState((draft) => {
                    draft.categories[categoryIndex].title = nextTitle;
                    return draft;
                  }, { coalesceKey: `cat-title-${categoryIndex}` });
                }}
              />
              <div className="board-card-actions">
                <button
                  type="button"
                  className={`tiny-button${category.titleRevealed ? " revealed-btn" : ""}`}
                  onClick={() => {
                    if (!category.titleRevealed) {
                      audioEngine.play('categoryReveal');
                    }
                    updateState((draft) => {
                      draft.categories[categoryIndex].titleRevealed = !draft.categories[categoryIndex].titleRevealed;
                      return draft;
                    });
                  }}
                >
                  {category.titleRevealed ? "👁️ Title Shown" : "🔒 Reveal Title"}
                </button>
                <button
                  type="button"
                  className={displayCategoryIndex === categoryIndex ? "primary-button" : "tiny-button"}
                  onClick={() => showDisplayCategory(categoryIndex)}
                >
                  {displayCategoryIndex === categoryIndex ? "📺 Live on Display" : "Show Category"}
                </button>
                {aiFillCategory && (
                  <button
                    type="button"
                    className="tiny-button ai-fill-btn"
                    disabled={aiFillingCategoryIndex === categoryIndex}
                    onClick={() => aiFillCategory(categoryIndex)}
                    title="Generate 7 clues in your writing style for this category"
                  >
                    {aiFillingCategoryIndex === categoryIndex ? "⏳ Filling..." : "✨ AI Fill"}
                  </button>
                )}
                {hasProgress && (
                  <button
                    type="button"
                    className="tiny-button danger-outline-button"
                    onClick={() => resetCategory(categoryIndex)}
                  >
                    ↺ Reset Category
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="game-board">
        {categories.map((category, categoryIndex) => (
          <div className="board-column" key={category.id}>
            <div className="board-column-title">{category.title}</div>
            {category.questions.map((question, questionIndex) => {
              const hasPrompt = Boolean(question.text?.trim());
              const hasNotes = Boolean(question.notes?.trim());
              const hasMedia = Boolean(question.imageUrl || question.audioUrl || question.videoUrl);
              const awardedCount = Array.isArray(question.awardedTeamIds) ? question.awardedTeamIds.length : 0;
              const canReset = question.answered || awardedCount > 0;

              return (
                <div className="question-cell-wrap" key={question.id}>
                  <button
                    type="button"
                    className={`question-cell${question.answered ? " answered" : ""}${question.kind === "booster" ? " booster-cell" : ""}`}
                    onClick={() => openQuestionModal(categoryIndex, questionIndex)}
                  >
                    <span className="question-cell-value">
                      {question.kind === "booster" ? "⚡ BOOST" : getQuestionLabel(question)}
                    </span>
                    <span className="question-cell-indicators">
                      {hasPrompt && <span className="cell-dot" title="Prompt ready" />}
                      {hasNotes && <span className="cell-notes-tag" title="Host notes attached">📝</span>}
                      {hasMedia && <span className="cell-media-tag" title="Media attached">🎬</span>}
                      {awardedCount > 0 && <span className="cell-award-tag" title={`${awardedCount} team(s) awarded`}>✓{awardedCount}</span>}
                    </span>
                  </button>
                  {canReset && resetQuestion && (
                    <button
                      type="button"
                      className="cell-quick-reset"
                      title="Reset this question and roll back its points"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Reset ${category.title} (${getQuestionLabel(question)}) and roll back awarded points?`)) {
                          resetQuestion(categoryIndex, questionIndex);
                        }
                      }}
                    >
                      ↺
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
});
