import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import AnimatedNumber from './AnimatedNumber.jsx';
import { LEADERBOARD_TEAMS_PER_COLUMN } from '../config.js';
import { useTilt } from '../utils/useTilt.js';

export default function LeaderboardCard({ teams, submittedAnswers = {} }) {
  const tilt = useTilt();
  const { columns: leaderboardColumns, teamsPerColumn } = getLeaderboardColumns(teams);
  const densityClass = leaderboardColumns.length > 4 ? " compact ultra-compact" : leaderboardColumns.length > 2 ? " compact" : "";
  const submittedTeamIds = new Set(Object.keys(submittedAnswers || {}).filter((k) => Boolean(submittedAnswers[k])));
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
}

export function getLeaderboardColumns(teams, teamsPerColumn = LEADERBOARD_TEAMS_PER_COLUMN) {
  const columnCount = Math.max(1, Math.ceil(teams.length / teamsPerColumn));
  const columns = Array.from({ length: columnCount }, (_, columnIndex) => ({
    columnIndex,
    teams: teams.slice(columnIndex * teamsPerColumn, (columnIndex + 1) * teamsPerColumn),
  })).filter((column) => column.teams.length > 0);

  return { columns, teamsPerColumn };
}
