function getOrigin(req) {
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1:5175';
  return `${proto}://${host}`;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  });
  return map;
}

function buildCookie(name, value, { maxAge, isHttps }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

async function getValidAccessToken(req, res) {
  const clientId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
  const clientSecret = (process.env.SPOTIFY_CLIENT_SECRET || '').trim();
  const cookies = parseCookies(req);
  const accessToken = cookies.sp_access_token || '';
  const refreshToken = cookies.sp_refresh_token || '';
  const expiresAt = Number(cookies.sp_expires_at || 0);
  const isHttps = getOrigin(req).startsWith('https://');

  if (accessToken && expiresAt > Date.now() + 60_000) {
    return { accessToken, hasRefresh: Boolean(refreshToken) };
  }

  if (!refreshToken || !clientId || !clientSecret) {
    return { accessToken: null, hasRefresh: Boolean(refreshToken) };
  }

  const refreshRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });

  const data = await refreshRes.json().catch(() => ({}));
  if (!refreshRes.ok || !data.access_token) {
    return { accessToken: null, hasRefresh: false };
  }

  const nextExpiresAt = Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000;
  const nextCookies = [
    buildCookie('sp_access_token', data.access_token, { maxAge: 3600, isHttps }),
    buildCookie('sp_expires_at', String(nextExpiresAt), { maxAge: 2592000, isHttps }),
  ];
  if (data.refresh_token) {
    nextCookies.push(buildCookie('sp_refresh_token', data.refresh_token, { maxAge: 2592000, isHttps }));
  }
  res.setHeader('Set-Cookie', nextCookies);
  return { accessToken: data.access_token, hasRefresh: true };
}

async function spotifyFetch(accessToken, path, { method = 'GET', body } = {}) {
  const upstream = await fetch(`https://api.spotify.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (upstream.status === 204) {
    return { ok: true, status: 204, data: null };
  }

  const text = await upstream.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: upstream.ok, status: upstream.status, data, rawText: text };
}

export default async function handler(req, res) {
  const clientId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
  const clientSecret = (process.env.SPOTIFY_CLIENT_SECRET || '').trim();
  const configured = Boolean(clientId && clientSecret);
  const url = new URL(req.url, getOrigin(req));
  const queryAction = url.searchParams.get('action') || 'status';

  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET' && queryAction === 'status') {
    if (!configured) {
      return res.status(200).json({ configured: false, connected: false, devices: [], playback: null });
    }
    try {
      const { accessToken } = await getValidAccessToken(req, res);
      if (!accessToken) {
        return res.status(200).json({ configured: true, connected: false, devices: [], playback: null });
      }
      const [playbackRes, devicesRes] = await Promise.all([
        spotifyFetch(accessToken, '/me/player'),
        spotifyFetch(accessToken, '/me/player/devices'),
      ]);

      const playback = playbackRes.ok && playbackRes.data
        ? {
            isPlaying: Boolean(playbackRes.data.is_playing),
            trackName: playbackRes.data.item?.name || '',
            artistName: (playbackRes.data.item?.artists || []).map((a) => a.name).join(', '),
            volumePercent: playbackRes.data.device?.volume_percent ?? null,
            deviceId: playbackRes.data.device?.id || '',
            deviceName: playbackRes.data.device?.name || '',
          }
        : null;

      const devices = devicesRes.ok && Array.isArray(devicesRes.data?.devices)
        ? devicesRes.data.devices.map((d) => ({
            id: d.id,
            name: d.name,
            type: d.type,
            isActive: Boolean(d.is_active),
            volumePercent: d.volume_percent ?? null,
          }))
        : [];

      return res.status(200).json({ configured: true, connected: true, playback, devices });
    } catch (err) {
      return res.status(200).json({
        configured: true,
        connected: false,
        devices: [],
        playback: null,
        error: err?.message || 'Spotify status check failed',
      });
    }
  }

  if (req.method === 'GET' && queryAction === 'playlists') {
    const { accessToken } = await getValidAccessToken(req, res);
    if (!accessToken) {
      return res.status(401).json({ error: 'Not connected to Spotify.' });
    }
    const result = await spotifyFetch(accessToken, '/me/playlists?limit=50');
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.data?.error?.message || 'Could not load Spotify playlists.',
      });
    }
    const playlists = (result.data?.items || [])
      .filter(Boolean)
      .map((pl) => {
        const count =
          typeof pl.tracks?.total === 'number'
            ? pl.tracks.total
            : typeof pl.items?.total === 'number'
              ? pl.items.total
              : null;
        return {
          id: pl.id,
          name: pl.name,
          uri: pl.uri || (pl.id ? `spotify:playlist:${pl.id}` : ''),
          tracksTotal: count,
        };
      });
    return res.status(200).json({ playlists });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { accessToken } = await getValidAccessToken(req, res);
  if (!accessToken) {
    return res.status(401).json({ error: 'Not connected to Spotify. Connect your account in Settings.' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }

  const { action, deviceId, contextUri, volume } = body;
  const deviceQuery = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';

  try {
    if (action === 'volume') {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(volume) || 0)));
      let targetDeviceId = deviceId || '';
      if (!targetDeviceId) {
        const devRes = await spotifyFetch(accessToken, '/me/player/devices');
        const list = devRes.ok && Array.isArray(devRes.data?.devices) ? devRes.data.devices : [];
        targetDeviceId = list.find((d) => d.is_active)?.id || '';
      }
      const q = targetDeviceId
        ? `?volume_percent=${clamped}&device_id=${encodeURIComponent(targetDeviceId)}`
        : `?volume_percent=${clamped}`;
      const r = await spotifyFetch(accessToken, `/me/player/volume${q}`, { method: 'PUT' });
      if (!r.ok) {
        return res.status(r.status).json({ error: r.data?.error?.message || 'Could not set Spotify volume.' });
      }
      return res.status(200).json({ ok: true, volume: clamped });
    }

    if (action === 'pause') {
      const r = await spotifyFetch(accessToken, `/me/player/pause${deviceQuery}`, { method: 'PUT' });
      if (!r.ok && r.status !== 403 && r.status !== 404) {
        return res.status(r.status).json({ error: r.data?.error?.message || 'Could not pause Spotify.' });
      }
      return res.status(200).json({ ok: true });
    }

    if (action === 'play') {
      let targetDeviceId = deviceId || '';

      if (!targetDeviceId) {
        const devRes = await spotifyFetch(accessToken, '/me/player/devices');
        const list = devRes.ok && Array.isArray(devRes.data?.devices) ? devRes.data.devices : [];
        const activeDev = list.find((d) => d.is_active);
        const computerDev = list.find((d) => String(d.type || '').toLowerCase() === 'computer');
        targetDeviceId = activeDev?.id || computerDev?.id || list[0]?.id || '';

        if (!targetDeviceId) {
          return res.status(404).json({
            error: 'No Spotify device found. Open the Spotify app on your laptop or phone, tap play on any song for 1 second to wake it up, then try again.',
          });
        }
      }

      const playQuery = `?device_id=${encodeURIComponent(targetDeviceId)}`;
      const playBody = contextUri
        ? { context_uri: contextUri, offset: { position: 0 }, position_ms: 0 }
        : undefined;
      let r = await spotifyFetch(accessToken, `/me/player/play${playQuery}`, {
        method: 'PUT',
        body: playBody,
      });

      // If the device is asleep/inactive, transfer playback to it first and retry
      if (!r.ok && (r.status === 404 || r.status === 403)) {
        await spotifyFetch(accessToken, '/me/player', {
          method: 'PUT',
          body: { device_ids: [targetDeviceId], play: !contextUri },
        });
        await new Promise((resolve) => setTimeout(resolve, 350));
        r = await spotifyFetch(accessToken, `/me/player/play${playQuery}`, {
          method: 'PUT',
          body: playBody,
        });
      }

      if (!r.ok) {
        return res.status(r.status).json({
          error: r.data?.error?.message || 'Could not start Spotify playback. Make sure Spotify is open on your device.',
        });
      }

      if (volume !== undefined && volume !== null) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(volume) || 0)));
        const vq = `?volume_percent=${clamped}&device_id=${encodeURIComponent(targetDeviceId)}`;
        await spotifyFetch(accessToken, `/me/player/volume${vq}`, { method: 'PUT' }).catch(() => {});
      }
      return res.status(200).json({ ok: true, deviceId: targetDeviceId });
    }

    if (action === 'next') {
      const r = await spotifyFetch(accessToken, `/me/player/next${deviceQuery}`, { method: 'POST' });
      if (!r.ok) {
        return res.status(r.status).json({ error: r.data?.error?.message || 'Could not skip track.' });
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: `Unsupported action: ${action}` });
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Spotify API request failed.' });
  }
}
