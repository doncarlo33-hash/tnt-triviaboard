import { useMemo, useState } from 'react';
import { numberOrZero } from '../utils/helpers.js';

const LEADERBOARD_URL = 'https://www.lagniappekc.com/tnt-trivia/leaderboard/';
const VENUE_STORAGE_KEY = 'tnt_publish_last_venue';
const JACKPOT_STORAGE_KEY = 'tnt_publish_last_jackpot';

function getLocalDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function slugifyVenue(venue) {
  return String(venue || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'tnt-trivia';
}

function readStored(key, fallback) {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

export default function PublishLeaderboardModal({ state, rankedTeams, onClose }) {
  const [eventDate, setEventDate] = useState(() => getLocalDateString());
  const [venue, setVenue] = useState(() => readStored(VENUE_STORAGE_KEY, 'Hammers Dueling Piano Bar'));
  const [jackpot, setJackpot] = useState(() => readStored(JACKPOT_STORAGE_KEY, '$100 Pot'));
  const [playerCount, setPlayerCount] = useState(() => String(Math.max(rankedTeams.length * 4, rankedTeams.length || 0)));
  const [customGameId, setCustomGameId] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState('');
  const [successInfo, setSuccessInfo] = useState(null);

  const autoGameId = useMemo(
    () => `${eventDate || getLocalDateString()}-${slugifyVenue(venue)}`,
    [eventDate, venue],
  );
  const gameId = customGameId.trim() || autoGameId;

  const categories = useMemo(
    () =>
      (state.categories || [])
        .map((cat) => String(cat?.title || '').trim())
        .filter(Boolean),
    [state.categories],
  );

  const standings = useMemo(() => {
    let lastKey = null;
    let currentRank = 0;
    return (rankedTeams || []).map((team, idx) => {
      const total = numberOrZero(team.total);
      const tb = numberOrZero(team.tb);
      const key = `${total}:${tb}`;
      if (key !== lastKey) {
        currentRank = idx + 1;
        lastKey = key;
      }
      return {
        teamName: String(team.name || `Team ${idx + 1}`).trim(),
        score: total,
        rank: currentRank,
      };
    });
  }, [rankedTeams]);

  async function handlePublish(e) {
    e?.preventDefault?.();
    setError('');
    setSuccessInfo(null);

    if (!venue.trim()) {
      setError('Please enter a venue name.');
      return;
    }
    if (!eventDate.trim()) {
      setError('Please enter an event date.');
      return;
    }
    if (standings.length === 0) {
      setError('At least one team is required to publish standings.');
      return;
    }

    try {
      window.localStorage.setItem(VENUE_STORAGE_KEY, venue.trim());
      window.localStorage.setItem(JACKPOT_STORAGE_KEY, jackpot.trim());
    } catch {}

    const payload = {
      gameId,
      eventDate: eventDate.trim(),
      venue: venue.trim(),
      jackpot: jackpot.trim(),
      playerCount: Math.max(0, Math.round(numberOrZero(playerCount))),
      categories,
      standings,
    };

    setIsPublishing(true);
    try {
      const response = await fetch('/api/publish-leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Publish failed (${response.status} ${response.statusText})`);
      }
      setSuccessInfo({
        gameId: data.gameId || payload.gameId,
        leaderboardUrl: data.leaderboardUrl || LEADERBOARD_URL,
        publishedAt: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      });
    } catch (err) {
      setError(err?.message || 'Failed to publish scores to the website leaderboard.');
    } finally {
      setIsPublishing(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="question-modal-card"
        style={{ maxWidth: '680px', width: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="question-modal-header">
          <div>
            <p className="section-label">Website Sync</p>
            <h2>🌐 Publish Scores to Website Leaderboard</h2>
          </div>
          <button type="button" className="secondary-button" onClick={onClose}>
            Close
          </button>
        </div>

        <form onSubmit={handlePublish} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <label className="final-question-editor">
              <span className="mini-label">Event Date</span>
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                required
              />
            </label>

            <label className="final-question-editor">
              <span className="mini-label">Venue</span>
              <input
                type="text"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Hammers Dueling Piano Bar"
                required
              />
            </label>

            <label className="final-question-editor">
              <span className="mini-label">Jackpot</span>
              <input
                type="text"
                value={jackpot}
                onChange={(e) => setJackpot(e.target.value)}
                placeholder="$100 Pot"
              />
            </label>

            <label className="final-question-editor">
              <span className="mini-label">Player Count</span>
              <input
                type="number"
                min="0"
                value={playerCount}
                onChange={(e) => setPlayerCount(e.target.value)}
                placeholder="25"
              />
            </label>
          </div>

          <label className="final-question-editor">
            <span className="mini-label">Game ID (Auto: {autoGameId})</span>
            <input
              type="text"
              value={customGameId}
              onChange={(e) => setCustomGameId(e.target.value)}
              placeholder={autoGameId}
            />
            <span style={{ color: 'var(--ink-soft)', fontSize: '0.8rem', marginTop: '4px' }}>
              Re-clicking Publish with the same Game ID safely overwrites/updates this game&apos;s scores without double-counting.
            </span>
          </label>

          <div className="final-team-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Standings Preview ({standings.length} {standings.length === 1 ? 'Team' : 'Teams'})</strong>
              <span style={{ color: 'var(--ink-soft)', fontSize: '0.82rem' }}>
                {categories.length} {categories.length === 1 ? 'Category' : 'Categories'}
              </span>
            </div>

            {categories.length > 0 && (
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
                <strong>Categories:</strong> {categories.join(' • ')}
              </div>
            )}

            <div style={{ display: 'grid', gap: '6px', maxHeight: '190px', overflowY: 'auto', paddingRight: '4px' }}>
              {standings.map((entry, idx) => (
                <div
                  key={`${entry.teamName}-${idx}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    background: idx === 0 ? 'rgba(245, 158, 11, 0.14)' : 'rgba(255, 255, 255, 0.04)',
                    border: idx === 0 ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <span>
                    <strong style={{ marginRight: '8px', color: idx === 0 ? '#fbbf24' : 'var(--ink-soft)' }}>
                      #{entry.rank}
                    </strong>
                    {entry.teamName}
                  </span>
                  <strong>{entry.score} pts</strong>
                </div>
              ))}
            </div>
          </div>

          {error && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(239, 68, 68, 0.55)',
                color: '#fca5a5',
                fontSize: '0.9rem',
              }}
            >
              <strong>Publish Failed:</strong> {error}
            </div>
          )}

          {successInfo && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'rgba(34, 197, 94, 0.14)',
                border: '1px solid rgba(34, 197, 94, 0.55)',
                color: '#86efac',
                fontSize: '0.92rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <strong>
                ✓ Published to Website Leaderboard! (Game ID: <code>{successInfo.gameId}</code> at {successInfo.publishedAt})
              </strong>
              <span>
                View live leaderboard:{' '}
                <a
                  href={successInfo.leaderboardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#4ade80', textDecoration: 'underline', fontWeight: 600 }}
                >
                  {successInfo.leaderboardUrl}
                </a>
              </span>
              <span style={{ fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
                Need to fix a score? Just click Publish again with the same Game ID to safely overwrite without double-counting.
              </span>
            </div>
          )}

          <div className="hero-actions" style={{ justifyContent: 'flex-end', marginTop: '4px' }}>
            <button
              type="submit"
              className="primary-button"
              disabled={isPublishing || standings.length === 0}
            >
              {isPublishing
                ? 'Publishing...'
                : successInfo
                  ? '🔄 Re-Publish / Update Leaderboard'
                  : '🌐 Publish Scores to Website Leaderboard'}
            </button>
            <button type="button" className="ghost-button" onClick={onClose}>
              Done
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
