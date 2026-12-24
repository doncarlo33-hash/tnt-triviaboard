import { useCallback, useEffect, useState } from 'react';
import { useSettings } from '../settingsStore.js';

function normalizePlaylistUri(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.startsWith('spotify:playlist:')) return value;
  const match = value.match(/playlist\/([a-zA-Z0-9]+)/);
  if (match) return `spotify:playlist:${match[1]}`;
  return value;
}

export default function SpotifyControlPanel() {
  const { settings, updateSettings } = useSettings();
  const [status, setStatus] = useState({ loading: true, configured: false, connected: false, devices: [], playback: null });
  const [playlists, setPlaylists] = useState([]);
  const [customPlaylistInput, setCustomPlaylistInput] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const refreshStatus = useCallback(async (alsoLoadPlaylists = false) => {
    setError('');
    try {
      const res = await fetch('/api/spotify?action=status', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      setStatus({
        loading: false,
        configured: Boolean(data.configured),
        connected: Boolean(data.connected),
        devices: Array.isArray(data.devices) ? data.devices : [],
        playback: data.playback || null,
      });

      if (data.connected && alsoLoadPlaylists) {
        const plRes = await fetch('/api/spotify?action=playlists', { cache: 'no-store' });
        const plData = await plRes.json().catch(() => ({}));
        if (plRes.ok && Array.isArray(plData.playlists)) {
          setPlaylists(plData.playlists);
        }
      }
    } catch (err) {
      setStatus((prev) => ({ ...prev, loading: false }));
      setError(err?.message || 'Could not check Spotify status.');
    }
  }, []);

  useEffect(() => {
    refreshStatus(true);
  }, [refreshStatus]);

  async function sendCommand(action, extra = {}, successMessage = '') {
    setBusyAction(action);
    setError('');
    setNotice('');
    try {
      const deviceId = (settings.spotifyDeviceId || '').trim() || undefined;
      const res = await fetch('/api/spotify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, deviceId, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Spotify ${action} failed.`);
      }
      if (successMessage) setNotice(successMessage);
      setTimeout(() => refreshStatus(false), 600);
    } catch (err) {
      setError(err?.message || 'Spotify request failed.');
    } finally {
      setBusyAction('');
    }
  }

  async function handleDisconnect() {
    setBusyAction('logout');
    setError('');
    setNotice('');
    try {
      await fetch('/api/spotify-auth?action=logout', { method: 'POST' });
      setPlaylists([]);
      setStatus((prev) => ({ ...prev, connected: false, playback: null, devices: [] }));
      setNotice('Disconnected from Spotify.');
    } catch (err) {
      setError(err?.message || 'Could not disconnect Spotify.');
    } finally {
      setBusyAction('');
    }
  }

  function handlePlayPlaylist() {
    const uri = normalizePlaylistUri(customPlaylistInput || settings.spotifyPlaylistUri);
    if (!uri) {
      setError('Select a playlist from the dropdown or paste a Spotify playlist link first.');
      return;
    }
    updateSettings({ spotifyPlaylistUri: uri });
    sendCommand(
      'play',
      { contextUri: uri, volume: Number(settings.spotifyNormalVolume ?? 85) },
      'Started playlist on Spotify!'
    );
  }

  return (
    <div className="settings-group">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ marginBottom: '4px' }}>🎧 Spotify DJ &amp; Auto-Ducking</h3>
          <p style={{ color: 'var(--ink-soft)', fontSize: '0.85rem', margin: 0 }}>
            Automatically lower Spotify volume when a question opens, pause during audio/video clues, and resume when you return to the board.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {status.connected ? (
            <>
              <button
                type="button"
                className="tiny-button"
                onClick={() => refreshStatus(true)}
                disabled={Boolean(busyAction)}
              >
                ↻ Refresh
              </button>
              <button
                type="button"
                className="ghost-button danger-outline-button"
                onClick={handleDisconnect}
                disabled={Boolean(busyAction)}
              >
                Disconnect
              </button>
            </>
          ) : status.configured ? (
            <a href="/api/spotify-auth?action=login" className="primary-button" style={{ textDecoration: 'none' }}>
              Connect Spotify
            </a>
          ) : null}
        </div>
      </div>

      {status.loading ? (
        <p style={{ color: 'var(--ink-soft)', fontSize: '0.85rem', marginTop: '12px' }}>Checking Spotify connection…</p>
      ) : !status.configured ? (
        <div
          style={{
            marginTop: '12px',
            padding: '12px 14px',
            borderRadius: '10px',
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            fontSize: '0.86rem',
            lineHeight: 1.5,
          }}
        >
          <strong>Server Credentials Needed:</strong> Add <code>SPOTIFY_CLIENT_ID</code> and <code>SPOTIFY_CLIENT_SECRET</code> to Vercel Environment Variables (and <code>.env.local</code> for local dev), then redeploy/restart to enable the <strong>Connect Spotify</strong> button.
        </div>
      ) : !status.connected ? (
        <p style={{ color: 'var(--ink-soft)', fontSize: '0.86rem', marginTop: '12px' }}>
          Spotify credentials are configured! Click <strong>Connect Spotify</strong> above (requires Spotify Premium) to link your playlists and enable auto-ducking.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: '14px', marginTop: '14px' }}>
          <div
            className="final-team-card"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              borderColor: 'rgba(34, 197, 94, 0.45)',
              background: 'rgba(34, 197, 94, 0.08)',
            }}
          >
            <div>
              <strong style={{ color: '#4ade80', display: 'block', fontSize: '0.85rem' }}>
                ✓ Spotify Connected {status.playback?.deviceName ? `• ${status.playback.deviceName}` : ''}
              </strong>
              <span style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>
                {status.playback?.trackName
                  ? `${status.playback.isPlaying ? '▶ Playing:' : '⏸ Paused:'} ${status.playback.trackName}${status.playback.artistName ? ` — ${status.playback.artistName}` : ''}`
                  : 'Open Spotify on your laptop/device or pick a playlist below to start music.'}
              </span>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="tiny-button primary-button"
                disabled={Boolean(busyAction)}
                onClick={() => sendCommand('play', { volume: Number(settings.spotifyNormalVolume ?? 85) })}
              >
                ▶ Play
              </button>
              <button
                type="button"
                className="tiny-button"
                disabled={Boolean(busyAction)}
                onClick={() => sendCommand('pause')}
              >
                ⏸ Pause
              </button>
              <button
                type="button"
                className="tiny-button"
                disabled={Boolean(busyAction)}
                onClick={() => sendCommand('next')}
              >
                ⏭ Next
              </button>
              <button
                type="button"
                className="tiny-button"
                disabled={Boolean(busyAction)}
                onClick={() => sendCommand('volume', { volume: Number(settings.spotifyDuckVolume ?? 20) }, `Ducked to ${settings.spotifyDuckVolume ?? 20}%`)}
              >
                🔉 Test Duck
              </button>
              <button
                type="button"
                className="tiny-button"
                disabled={Boolean(busyAction)}
                onClick={() => sendCommand('volume', { volume: Number(settings.spotifyNormalVolume ?? 85) }, `Restored to ${settings.spotifyNormalVolume ?? 85}%`)}
              >
                🔊 Restore
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            <label className="final-question-editor">
              <span className="mini-label">Select Your Spotify Playlist</span>
              <select
                value={settings.spotifyPlaylistUri || ''}
                onChange={(e) => {
                  setCustomPlaylistInput('');
                  updateSettings({ spotifyPlaylistUri: e.target.value });
                }}
              >
                <option value="">-- Choose a Playlist ({playlists.length}) --</option>
                {playlists.map((pl) => (
                  <option key={pl.id} value={pl.uri}>
                    {pl.name}{typeof pl.tracksTotal === 'number' && pl.tracksTotal > 0 ? ` (${pl.tracksTotal} tracks)` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="final-question-editor">
              <span className="mini-label">Or Paste Any Playlist Link / URI</span>
              <input
                type="text"
                value={customPlaylistInput}
                onChange={(e) => setCustomPlaylistInput(e.target.value)}
                placeholder="https://open.spotify.com/playlist/..."
              />
            </label>

            <label className="final-question-editor">
              <span className="mini-label">Playback Device</span>
              <select
                value={settings.spotifyDeviceId || ''}
                onChange={(e) => updateSettings({ spotifyDeviceId: e.target.value })}
              >
                <option value="">Active Spotify Device (Auto)</option>
                {status.devices.map((dev) => (
                  <option key={dev.id} value={dev.id}>
                    {dev.name} ({dev.type}){dev.isActive ? ' • Active' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="primary-button"
              disabled={Boolean(busyAction)}
              onClick={handlePlayPlaylist}
            >
              {busyAction === 'play' ? 'Starting…' : '▶ Play Selected Playlist'}
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', paddingTop: '6px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.spotifyAutoDuck !== false}
                onChange={(e) => updateSettings({ spotifyAutoDuck: e.target.checked })}
              />
              Auto-duck volume when a question opens
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.spotifyAutoPauseOnMedia !== false}
                onChange={(e) => updateSettings({ spotifyAutoPauseOnMedia: e.target.checked })}
              />
              Auto-pause on audio/video questions (resume after)
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', maxWidth: '460px' }}>
            <label className="final-question-editor">
              <span className="mini-label">Normal Volume ({settings.spotifyNormalVolume ?? 85}%)</span>
              <input
                type="range"
                min="10"
                max="100"
                value={settings.spotifyNormalVolume ?? 85}
                onChange={(e) => updateSettings({ spotifyNormalVolume: Number(e.target.value) })}
              />
            </label>

            <label className="final-question-editor">
              <span className="mini-label">Question Duck Volume ({settings.spotifyDuckVolume ?? 20}%)</span>
              <input
                type="range"
                min="0"
                max="80"
                value={settings.spotifyDuckVolume ?? 20}
                onChange={(e) => updateSettings({ spotifyDuckVolume: Number(e.target.value) })}
              />
            </label>
          </div>
        </div>
      )}

      {notice && (
        <p style={{ color: '#4ade80', fontSize: '0.85rem', marginTop: '10px', fontWeight: 600 }}>✓ {notice}</p>
      )}
      {error && (
        <p style={{ color: '#fca5a5', fontSize: '0.85rem', marginTop: '10px' }}>⚠ {error}</p>
      )}
    </div>
  );
}
