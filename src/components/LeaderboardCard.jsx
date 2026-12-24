import { memo, useState, useEffect, useRef, useMemo } from 'react';
import { motion } from 'framer-motion';
import AnimatedNumber from './AnimatedNumber.jsx';
import { LEADERBOARD_TEAMS_PER_COLUMN, BOOSTER_POINTS } from '../config.js';
import { numberOrZero } from '../utils/helpers.js';
import { useSettings } from '../settingsStore.js';
import { useTilt } from '../utils/useTilt.js';

export default memo(function LeaderboardCard({ teams, categories = [], submittedAnswers = {}, allowRoundBreakdown = false, showFinals = true }) {
  const showRoundBreakdownSetting = useSettings((s) => s.settings.showRoundBreakdownOnLeaderboard !== false);
  const tilt = useTilt();
  const showBreakdown = Boolean(allowRoundBreakdown && showRoundBreakdownSetting);
  const { columns: leaderboardColumns, teamsPerColumn } = useMemo(() => getLeaderboardColumns(teams), [teams]);
  const densityClass = leaderboardColumns.length > 4 ? " compact ultra-compact" : leaderboardColumns.length > 2 ? " compact" : "";
  const submittedTeamIds = useMemo(
    () => new Set(Object.keys(submittedAnswers || {}).filter((k) => Boolean(submittedAnswers[k]))),
    [submittedAnswers]
  );
  const boosterMaps = useMemo(
    () =>
      Array.from({ length: 6 }, (_, roundIdx) => {
        const boosterQ =
          categories?.[roundIdx]?.questions?.find((q) => q?.kind === 'booster') ||
          categories?.[roundIdx]?.questions?.[6];
        const awardedSet = new Set(Array.isArray(boosterQ?.awardedTeamIds) ? boosterQ.awardedTeamIds : []);
        const awardedPoints =
          boosterQ?.awardedPoints && typeof boosterQ.awardedPoints === 'object' ? boosterQ.awardedPoints : {};
        return { awardedSet, awardedPoints };
      }),
    [categories]
  );
  const prevRanksRef = useRef({});
  const [rankDeltas, setRankDeltas] = useState({});
  const rankKey = teams.map((t) => `${t.id}:${t.total}`).join('|');

  useEffect(() => {
    const currentRanks = {};
    teams.forEach((team, idx) => {
      currentRanks[team.id] = idx + 1;
    });

    const prev = prevRanksRef.current;
    const hasPrev = Object.keys(prev).length > 0;
    const hasAnyScore = teams.some((t) => (t.total || 0) > 0);
    let timeoutId;

    if (hasPrev && hasAnyScore) {
      const nextDeltas = {};
      let changed = false;
      teams.forEach((team, idx) => {
        const newRank = idx + 1;
        const oldRank = prev[team.id];
        if (typeof oldRank === 'number' && oldRank !== newRank) {
          nextDeltas[team.id] = oldRank - newRank;
          changed = true;
        }
      });
      if (changed) {
        setRankDeltas(nextDeltas);
        timeoutId = window.setTimeout(() => setRankDeltas({}), 6000);
      }
    }

    prevRanksRef.current = currentRanks;
    return () => {
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [rankKey]);

  if (showBreakdown) {
    const roundCount = 6;
    const hasFinalScores = showFinals && teams.some((t) => numberOrZero(t.f1) !== 0 || numberOrZero(t.f2) !== 0);
    const tableDensity = teams.length > 12 ? ' ultra-dense' : teams.length > 8 ? ' dense' : '';

    return (
      <section
        className={`leaderboard-card leaderboard-breakdown-card tilt-card${tableDensity}`}
        ref={tilt.ref}
        onMouseMove={tilt.onMouseMove}
        onMouseLeave={tilt.onMouseLeave}
      >
        <div className="leaderboard-head leaderboard-breakdown-head">
          <div>
            <p className="section-label">Standings</p>
            <h2>Leaderboard</h2>
          </div>
          <div className="leaderboard-legend-group">
            <div className="leaderboard-legend-pill is-gold">
              <span className="leaderboard-swatch swatch-gold" aria-hidden="true" />
              <span>2X</span>
            </div>
            <div className="leaderboard-legend-pill is-green">
              <span className="leaderboard-swatch swatch-green" aria-hidden="true" />
              <span>+{BOOSTER_POINTS}</span>
            </div>
            <div className="leaderboard-legend-pill is-split">
              <span className="leaderboard-swatch swatch-split" aria-hidden="true" />
              <span>Both</span>
            </div>
          </div>
        </div>

        <div className={`leaderboard-breakdown-table${hasFinalScores ? ' has-finals' : ''}`}>
          <div className="leaderboard-breakdown-header-row">
            <span className="lb-col-rank">#</span>
            <span className="lb-col-team">Team</span>
            {Array.from({ length: roundCount }, (_, idx) => (
              <span key={`r-head-${idx}`} className="lb-col-round">R{idx + 1}</span>
            ))}
            {hasFinalScores && (
              <>
                <span className="lb-col-round lb-col-final">F1</span>
                <span className="lb-col-round lb-col-final">F2</span>
              </>
            )}
            <span className="lb-col-total">Total</span>
          </div>

          <div className="leaderboard-breakdown-rows">
            {teams.map((team, idx) => {
              const rank = idx + 1;
              const isArmed = team.doubleTapStatus === 'armed';
              const isUsed = team.doubleTapStatus === 'used';
              const hasSubmitted = submittedTeamIds.has(team.id);
              const podiumClass = rank === 1 ? ' podium-1' : rank === 2 ? ' podium-2' : rank === 3 ? ' podium-3' : '';
              const delta = rankDeltas[team.id] || 0;

              return (
                <motion.div
                  layout
                  initial={{ opacity: 0, x: -15 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                  className={`leaderboard-breakdown-row${podiumClass}${isArmed ? ' row-energized' : ''}`}
                  key={team.id}
                >
                  <span className={`leaderboard-rank${podiumClass}`}>{rank}</span>
                  <span className={`leaderboard-name lb-team-cell${isArmed ? ' energized' : ''}`}>
                    {delta !== 0 && (
                      <span className={`rank-delta ${delta > 0 ? 'up' : 'down'}`}>
                        {delta > 0 ? `▲${delta}` : `▼${Math.abs(delta)}`}
                      </span>
                    )}
                    <span className="leaderboard-name-text">{team.name}</span>
                    {isArmed && <span className="double-tap-live-badge" title="Double Tap Active">⚡ 2X</span>}
                    {isUsed && <span className="double-tap-used-pill" title="Double Tap Used">2X ✓</span>}
                    {hasSubmitted && <span className="submitted-live-badge" title="Answer Locked In">✓</span>}
                  </span>

                  {Array.from({ length: roundCount }, (_, roundIdx) => {
                    const { awardedSet, awardedPoints } = boosterMaps[roundIdx];
                    const hasBooster = awardedSet.has(team.id);
                    const isDoubleTapRound =
                      (team.doubleTapStatus === 'armed' || team.doubleTapStatus === 'used') &&
                      team.doubleTapCategoryIndex === roundIdx;
                    const boosterPts = hasBooster ? (numberOrZero(awardedPoints[team.id]) || BOOSTER_POINTS) : 0;
                    const roundTotal = numberOrZero(team.rounds?.[roundIdx]) + boosterPts;
                    const highlightClass = isDoubleTapRound && hasBooster
                      ? ' is-double-bonus'
                      : isDoubleTapRound
                        ? ' is-double-tap'
                        : hasBooster
                          ? ' is-bonus-won'
                          : '';
                    const tooltipParts = [`Round ${roundIdx + 1}: ${roundTotal} pts`];
                    if (isDoubleTapRound) tooltipParts.push('2X Double Tap');
                    if (hasBooster) tooltipParts.push(`+${boosterPts} Bonus`);
                    return (
                      <span
                        key={`${team.id}-r${roundIdx}`}
                        className={`lb-round-cell${highlightClass}${roundTotal === 0 && !highlightClass ? ' is-zero' : ''}`}
                        title={tooltipParts.join(' • ')}
                      >
                        <span className="lb-round-val">{roundTotal}</span>
                        {hasBooster && !isDoubleTapRound && <span className="lb-bonus-tag">+{boosterPts}</span>}
                        {isDoubleTapRound && !hasBooster && <span className="lb-double-tag">2X</span>}
                        {isDoubleTapRound && hasBooster && <span className="lb-split-tag">2X+{boosterPts}</span>}
                      </span>
                    );
                  })}

                  {hasFinalScores && (
                    <>
                      <span className={`lb-round-cell lb-final-cell${numberOrZero(team.f1) > 0 ? ' is-pos' : numberOrZero(team.f1) < 0 ? ' is-neg' : ' is-zero'}`}>
                        {numberOrZero(team.f1) > 0 ? `+${numberOrZero(team.f1)}` : numberOrZero(team.f1)}
                      </span>
                      <span className={`lb-round-cell lb-final-cell${numberOrZero(team.f2) > 0 ? ' is-pos' : numberOrZero(team.f2) < 0 ? ' is-neg' : ' is-zero'}`}>
                        {numberOrZero(team.f2) > 0 ? `+${numberOrZero(team.f2)}` : numberOrZero(team.f2)}
                      </span>
                    </>
                  )}

                  <span className="leaderboard-score lb-total-cell">
                    <AnimatedNumber value={team.total} />
                  </span>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`leaderboard-card tilt-card${densityClass}`}
      style={{ "--leaderboard-column-count": leaderboardColumns.length }}
      ref={tilt.ref}
      onMouseMove={tilt.onMouseMove}
      onMouseLeave={tilt.onMouseLeave}
    >
      <div className="leaderboard-head">
        <p className="section-label">Standings</p>
        <h2>Leaderboard</h2>
      </div>
      <div className="leaderboard-list">
        {leaderboardColumns.map((column) => (
          <div className="leaderboard-column" key={`leaderboard-column-${column.columnIndex}`}>
            {column.teams.map((team, teamIndex) => {
              const rank = column.columnIndex * teamsPerColumn + teamIndex + 1;
              const isArmed = team.doubleTapStatus === "armed";
              const isUsed = team.doubleTapStatus === "used";
              const hasSubmitted = submittedTeamIds.has(team.id);
              const podiumClass = rank === 1 ? " podium-1" : rank === 2 ? " podium-2" : rank === 3 ? " podium-3" : "";
              const delta = rankDeltas[team.id] || 0;
              return (
                <motion.div 
                  layout
                  initial={{ opacity: 0, x: -15 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ type: "spring", stiffness: 350, damping: 30 }}
                  className={`leaderboard-row${podiumClass}${isArmed ? " row-energized" : ""}`} 
                  key={team.id}
                >
                  <span className={`leaderboard-rank${podiumClass}`}>{rank}</span>
                  {delta !== 0 && (
                    <span className={`rank-delta ${delta > 0 ? "up" : "down"}`}>
                      {delta > 0 ? `▲${delta}` : `▼${Math.abs(delta)}`}
                    </span>
                  )}
                  <span className={`leaderboard-name${isArmed ? " energized" : ""}`}>
                    <span className="leaderboard-name-text">{team.name}</span>
                    {isArmed && <span className="double-tap-live-badge" title="Double Tap Active">⚡ 2X</span>}
                    {isUsed && <span className="double-tap-used-pill" title="Double Tap Used">2X ✓</span>}
                    {hasSubmitted && <span className="submitted-live-badge" title="Answer Locked In">✓</span>}
                  </span>
                  <span className="leaderboard-score">
                    <AnimatedNumber value={team.total} />
                  </span>
                </motion.div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
});

export function getLeaderboardColumns(teams, teamsPerColumn = LEADERBOARD_TEAMS_PER_COLUMN) {
  const columnCount = Math.max(1, Math.ceil(teams.length / teamsPerColumn));
  const columns = Array.from({ length: columnCount }, (_, columnIndex) => ({
    columnIndex,
    teams: teams.slice(columnIndex * teamsPerColumn, (columnIndex + 1) * teamsPerColumn),
  })).filter((column) => column.teams.length > 0);

  return { columns, teamsPerColumn };
}
