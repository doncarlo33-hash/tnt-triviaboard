import { useState } from 'react';
import { computeTieBreakerResults, getFirstPlaceTiedTeams, getTeamTotal, numberOrZero } from '../utils/helpers.js';
import { createDefaultTieBreaker } from '../utils/state.js';

function getTopTiedTeamIds(teams) {
  if (!Array.isArray(teams) || teams.length < 2) {
    return teams.map((t) => t.id);
  }
  const ranked = [...teams]
    .map((team) => ({
      ...team,
      total: typeof team.total === 'number' ? team.total : getTeamTotal(team),
      tb: numberOrZero(team.tb),
    }))
    .sort((a, b) => b.total - a.total || b.tb - a.tb || a.name.localeCompare(b.name));

  const groups = new Map();
  ranked.forEach((team) => {
    const key = `${team.total}:${team.tb}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(team.id);
  });
  for (const ids of groups.values()) {
    if (ids.length >= 2) {
      return ids;
    }
  }
  return ranked.slice(0, 2).map((t) => t.id);
}

export default function TieBreakerModal({ state, updateState, onShowOnDisplay, onClose }) {
  const tieBreaker = state.tieBreaker || createDefaultTieBreaker();
  const [awardedNotice, setAwardedNotice] = useState("");
  const results = computeTieBreakerResults(tieBreaker, state.teams);
  const selectedIds = tieBreaker.teamIds || [];
  const topTiedIds = getTopTiedTeamIds(state.teams);
  const firstPlaceTie = getFirstPlaceTiedTeams(state.teams);
  const rankedTeams = [...state.teams]
    .map((team) => ({
      ...team,
      total: typeof team.total === 'number' ? team.total : getTeamTotal(team),
      tb: numberOrZero(team.tb),
    }))
    .sort((a, b) => b.total - a.total || b.tb - a.tb || a.name.localeCompare(b.name));

  const toggleTeam = (teamId) => {
    updateState((draft) => {
      if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
      const ids = draft.tieBreaker.teamIds || [];
      draft.tieBreaker.teamIds = ids.includes(teamId)
        ? ids.filter((id) => id !== teamId)
        : [...ids, teamId];
      return draft;
    });
  };

  const selectTopTied = () => {
    updateState((draft) => {
      if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
      draft.tieBreaker.teamIds = topTiedIds;
      return draft;
    });
  };

  const toggleReveal = () => {
    updateState((draft) => {
      if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
      const nextReveal = !draft.tieBreaker.revealResult;
      draft.tieBreaker.revealResult = nextReveal;
      draft.tieBreaker.winnerTeamId = nextReveal ? results.winnerTeamId : null;
      return draft;
    });
  };

  const awardTieBreakerPoint = () => {
    if (!results.winnerTeamId) return;
    const winningEntries = results.entries.filter((e) => e.isWinner);
    updateState((draft) => {
      winningEntries.forEach((entry) => {
        const team = draft.teams.find((t) => t.id === entry.teamId);
        if (team) {
          team.tb = numberOrZero(team.tb) + 1;
        }
      });
      if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
      draft.tieBreaker.winnerTeamId = results.winnerTeamId;
      return draft;
    });
    const names = winningEntries.map((e) => e.name).join(', ');
    setAwardedNotice(`Awarded +1 TB to ${names}`);
  };

  const awardTeamTieBreakerPoint = (teamId, teamName) => {
    updateState((draft) => {
      const team = draft.teams.find((t) => t.id === teamId);
      if (team) {
        team.tb = numberOrZero(team.tb) + 1;
      }
      if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
      draft.tieBreaker.winnerTeamId = teamId;
      return draft;
    });
    setAwardedNotice(`Awarded +1 TB to ${teamName}`);
  };

  const clearTieBreaker = () => {
    setAwardedNotice("");
    updateState((draft) => {
      if (!draft.tieBreaker) {
        draft.tieBreaker = createDefaultTieBreaker();
        return draft;
      }
      draft.tieBreaker.guesses = {};
      draft.tieBreaker.revealResult = false;
      draft.tieBreaker.winnerTeamId = null;
      return draft;
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="question-modal-card tiebreaker-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="question-modal-header">
          <div>
            <p className="section-label">Tie-Breaker Controls</p>
            <h2>⚖️ Tie-Breaker</h2>
          </div>
          <div className="hero-actions">
            <button type="button" className="primary-button" onClick={onShowOnDisplay}>
              📺 Show on Display
            </button>
            <button type="button" className="secondary-button" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        {firstPlaceTie.isTied && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '10px 14px',
              marginBottom: '12px',
              borderRadius: '10px',
              background: 'rgba(245, 158, 11, 0.16)',
              border: '1px solid rgba(245, 158, 11, 0.55)',
            }}
          >
            <span style={{ fontWeight: 600 }}>
              ⚠️ 1st Place Tie ({firstPlaceTie.topTotal} pts): {firstPlaceTie.tiedTeams.map((t) => t.name).join(' vs. ')}
            </span>
            <button
              type="button"
              className="tiny-button primary-button"
              onClick={() => updateState((draft) => {
                if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
                draft.tieBreaker.teamIds = firstPlaceTie.tiedTeams.map((t) => t.id);
                return draft;
              })}
            >
              Select 1st-Place Tied Teams
            </button>
          </div>
        )}

        <div className="tiebreaker-modal-grid">
          <div className="final-team-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <label className="final-question-editor">
              <span className="mini-label">Tie-Breaker Question Prompt</span>
              <textarea
                rows={3}
                value={tieBreaker.prompt}
                placeholder="e.g. In what year was the Eiffel Tower completed? Or how many feet tall is..."
                onChange={(e) => {
                  const val = e.target.value;
                  updateState((draft) => {
                    if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
                    draft.tieBreaker.prompt = val;
                    return draft;
                  }, { coalesceKey: 'tb-prompt' });
                }}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '12px', alignItems: 'end' }}>
              <label className="final-question-editor">
                <span className="mini-label">Official Answer / Target Number</span>
                <input
                  type="text"
                  value={tieBreaker.targetAnswer}
                  placeholder="e.g. 1889 (or text answer)"
                  onChange={(e) => {
                    const val = e.target.value;
                    updateState((draft) => {
                      if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
                      draft.tieBreaker.targetAnswer = val;
                      return draft;
                    }, { coalesceKey: 'tb-target' });
                  }}
                />
              </label>

              <label className="checkbox-row" style={{ paddingBottom: '10px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(tieBreaker.closestWithoutGoingOver)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updateState((draft) => {
                      if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
                      draft.tieBreaker.closestWithoutGoingOver = checked;
                      return draft;
                    });
                  }}
                />
                Closest without going over
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
              <span className="mini-label" style={{ marginBottom: 0 }}>
                Participating Teams ({selectedIds.length === 0 ? 'All' : selectedIds.length})
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="tiny-button" onClick={selectTopTied}>
                  Select Top Tied Teams
                </button>
                <button
                  type="button"
                  className="tiny-button"
                  onClick={() => updateState((draft) => {
                    if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
                    draft.tieBreaker.teamIds = [];
                    return draft;
                  })}
                >
                  All Teams
                </button>
              </div>
            </div>

            <div className="tiebreaker-chip-list">
              {rankedTeams.map((team) => {
                const isSelected = selectedIds.includes(team.id);
                return (
                  <button
                    key={team.id}
                    type="button"
                    className={`tiny-button${isSelected ? ' primary-button' : ''}`}
                    onClick={() => toggleTeam(team.id)}
                  >
                    {team.name} ({team.total}{team.tb > 0 ? ` • TB ${team.tb}` : ''})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="final-team-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Team Guesses &amp; Live Scoring</strong>
              {results.target !== null && (
                <span className="viewer-badge">Target: {results.target}</span>
              )}
            </div>

            <div className="tiebreaker-entries-list">
              {results.entries.map((entry) => (
                <div
                  key={entry.teamId}
                  className={`tiebreaker-entry-row${entry.isWinner ? ' winner' : ''}${entry.isOver ? ' over' : ''}`}
                >
                  <div className="tiebreaker-entry-name">
                    <strong>{entry.name}</strong>
                    {entry.isWinner && <span className="viewer-badge">👑 Closest</span>}
                    {entry.isOver && <span className="double-tag used">OVER</span>}
                    {!entry.isOver && entry.diff !== null && (
                      <span className="helper-text">Off by {Number(entry.diff.toFixed(4))}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <input
                      type="text"
                      value={entry.rawGuess}
                      placeholder="Guess..."
                      onChange={(e) => {
                        const val = e.target.value;
                        updateState((draft) => {
                          if (!draft.tieBreaker) draft.tieBreaker = createDefaultTieBreaker();
                          if (!draft.tieBreaker.guesses) draft.tieBreaker.guesses = {};
                          draft.tieBreaker.guesses[entry.teamId] = val;
                          return draft;
                        }, { coalesceKey: `tb-guess-${entry.teamId}` });
                      }}
                    />
                    <button
                      type="button"
                      className="tiny-button"
                      title={`Award +1 Tie-Breaker win to ${entry.name}`}
                      onClick={() => awardTeamTieBreakerPoint(entry.teamId, entry.name)}
                    >
                      +1 TB
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {awardedNotice && (
              <div className="viewer-badge" style={{ justifyContent: 'center' }}>
                ✓ {awardedNotice}
              </div>
            )}

            <div className="hero-actions" style={{ marginTop: 'auto', paddingTop: '8px' }}>
              <button type="button" className="primary-button" onClick={toggleReveal}>
                {tieBreaker.revealResult ? "🙈 Hide Result" : "🎯 Reveal Target & Winner"}
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={!results.winnerTeamId}
                onClick={awardTieBreakerPoint}
              >
                🏆 Award +1 TB to Winner
              </button>
              <button type="button" className="ghost-button danger-outline-button" onClick={clearTieBreaker}>
                ↺ Clear Guesses &amp; Reveal
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

