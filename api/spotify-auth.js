const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

function getOrigin(req) {
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1:5175';
  return `${proto}://${host}`;
}

function getRedirectUri(req) {
  const configured = (process.env.SPOTIFY_REDIRECT_URI || '').trim();
  if (configured) return configured;
  return `${getOrigin(req)}/api/spotify-auth`;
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

export default async function handler(req, res) {
  const clientId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
  const clientSecret = (process.env.SPOTIFY_CLIENT_SECRET || '').trim();
  const url = new URL(req.url, getOrigin(req));
  const action = url.searchParams.get('action') || '';
  const code = url.searchParams.get('code');
  const oauthError = url.searchParams.get('error');
  const isHttps = getOrigin(req).startsWith('https://');

  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'POST' && action === 'logout') {
    res.setHeader('Set-Cookie', [
      buildCookie('sp_access_token', '', { maxAge: 0, isHttps }),
      buildCookie('sp_refresh_token', '', { maxAge: 0, isHttps }),
      buildCookie('sp_expires_at', '', { maxAge: 0, isHttps }),
    ]);
    return res.status(200).json({ ok: true });
  }

  if (oauthError) {
    res.statusCode = 302;
    res.setHeader('Location', `/?spotify_error=${encodeURIComponent(oauthError)}`);
    return res.end();
  }

  if (code) {
    if (!clientId || !clientSecret) {
      res.statusCode = 302;
      res.setHeader('Location', '/?spotify_error=missing_server_credentials');
      return res.end();
    }

    try {
      const redirectUri = getRedirectUri(req);
      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });

      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData.access_token) {
        const msg = tokenData.error_description || tokenData.error || 'token_exchange_failed';
        res.statusCode = 302;
        res.setHeader('Location', `/?spotify_error=${encodeURIComponent(msg)}`);
        return res.end();
      }

      const expiresAt = Date.now() + Math.max(60, Number(tokenData.expires_in) || 3600) * 1000;
      const cookies = [
        buildCookie('sp_access_token', tokenData.access_token, { maxAge: 3600, isHttps }),
        buildCookie('sp_expires_at', String(expiresAt), { maxAge: 2592000, isHttps }),
      ];
      if (tokenData.refresh_token) {
        cookies.push(buildCookie('sp_refresh_token', tokenData.refresh_token, { maxAge: 2592000, isHttps }));
      }
      res.setHeader('Set-Cookie', cookies);
      res.statusCode = 302;
      res.setHeader('Location', '/?spotify=connected');
      return res.end();
    } catch (err) {
      res.statusCode = 302;
      res.setHeader('Location', `/?spotify_error=${encodeURIComponent(err?.message || 'oauth_failed')}`);
      return res.end();
    }
  }

  if (action === 'login') {
    if (!clientId || !clientSecret) {
      return res.status(503).json({
        error: 'SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not configured on the server.',
      });
    }
    const redirectUri = getRedirectUri(req);
    const authUrl = new URL('https://accounts.spotify.com/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('scope', SPOTIFY_SCOPES);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('show_dialog', 'true');

    res.statusCode = 302;
    res.setHeader('Location', authUrl.toString());
    return res.end();
  }

  return res.status(400).json({ error: 'Invalid Spotify auth request.' });
}
