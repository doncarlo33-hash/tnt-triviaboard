const UPSTREAM_URL = 'https://www.lagniappekc.com/api/trivia/report-game';

function validatePayload(body) {
  if (!body || typeof body !== 'object') {
    return 'Missing JSON payload.';
  }
  if (!body.gameId || typeof body.gameId !== 'string' || !body.gameId.trim()) {
    return 'Missing required field: gameId.';
  }
  if (!body.eventDate || typeof body.eventDate !== 'string' || !body.eventDate.trim()) {
    return 'Missing required field: eventDate.';
  }
  if (!body.venue || typeof body.venue !== 'string' || !body.venue.trim()) {
    return 'Missing required field: venue.';
  }
  if (!Array.isArray(body.standings) || body.standings.length === 0) {
    return 'Missing required field: standings (must include at least one team).';
  }
  return null;
}

export default async function handler(req, res) {
  const apiKey = (process.env.LAGNIAPPE_TRIVIA_API_KEY || '').trim();
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    return res.status(200).json({ configured: Boolean(apiKey) });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!apiKey) {
    return res.status(503).json({
      error: 'LAGNIAPPE_TRIVIA_API_KEY is not configured on the server. Add it to Vercel Environment Variables (or .env.local for local dev).',
    });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }

  const validationError = validatePayload(body);
  if (validationError) {
    return res.status(400).json({ error: validationError });
  }

  const payload = {
    gameId: body.gameId.trim(),
    eventDate: body.eventDate.trim(),
    venue: body.venue.trim(),
    jackpot: typeof body.jackpot === 'string' ? body.jackpot.trim() : '',
    playerCount: Number.isFinite(Number(body.playerCount)) ? Math.max(0, Math.round(Number(body.playerCount))) : 0,
    categories: Array.isArray(body.categories)
      ? body.categories.map((c) => String(c || '').trim()).filter(Boolean)
      : [],
    standings: body.standings.map((entry, idx) => ({
      teamName: String(entry?.teamName || `Team ${idx + 1}`).trim(),
      score: Number.isFinite(Number(entry?.score)) ? Number(entry.score) : 0,
      rank: Number.isFinite(Number(entry?.rank)) ? Number(entry.rank) : idx + 1,
    })),
  };

  try {
    const upstream = await fetch(UPSTREAM_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Trivia-Api-Key': apiKey,
      },
      body: JSON.stringify(payload),
    });

    const rawText = await upstream.text();
    let parsed = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!upstream.ok) {
      const errorMessage =
        parsed?.error ||
        parsed?.message ||
        rawText ||
        `Website API error: ${upstream.status} ${upstream.statusText}`;
      return res.status(upstream.status).json({ error: errorMessage });
    }

    return res.status(200).json({
      ok: true,
      gameId: payload.gameId,
      leaderboardUrl: 'https://www.lagniappekc.com/tnt-trivia/leaderboard/',
      upstream: parsed || { message: rawText || 'Published' },
    });
  } catch (err) {
    return res.status(502).json({
      error: err?.message || 'Failed to reach lagniappekc.com leaderboard API.',
    });
  }
}
