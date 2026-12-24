import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from 'vite-plugin-pwa';
import spotifyAuthHandler from './api/spotify-auth.js';
import spotifyHandler from './api/spotify.js';

/**
 * Lightweight in-memory relay so phones on the same LAN can exchange data
 * with the host via the Vite dev-server when PeerJS/WebRTC fails.
 *
 * Endpoints:
 *   PUT  /api/relay/:roomId/state        – host pushes serialised game state
 *   GET  /api/relay/:roomId/state        – player polls current state
 *   POST /api/relay/:roomId/messages     – player posts a message
 *   GET  /api/relay/:roomId/messages     – host polls & drains messages
 */
function triviaRelay() {
  const rooms = new Map(); // roomId → { state: string|null, messages: [] }

  function getRoom(id) {
    if (!rooms.has(id)) rooms.set(id, { state: null, messages: [] });
    return rooms.get(id);
  }

  return {
    name: 'trivia-relay',
    configureServer(server) {
      // ---------- state ----------
      server.middlewares.use((req, res, next) => {
        const stateMatch = req.url?.match(/^\/api\/relay\/([^/]+)\/state$/);
        if (!stateMatch) return next();

        const room = getRoom(stateMatch[1]);

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          return res.end();
        }

        if (req.method === 'PUT') {
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            room.state = body;
            res.statusCode = 204;
            res.end();
          });
          return;
        }

        if (req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          if (room.state) {
            res.end(room.state);
          } else {
            res.statusCode = 204;
            res.end();
          }
          return;
        }

        res.statusCode = 405;
        res.end();
      });

      // ---------- messages ----------
      server.middlewares.use((req, res, next) => {
        const msgMatch = req.url?.match(/^\/api\/relay\/([^/]+)\/messages$/);
        if (!msgMatch) return next();

        const room = getRoom(msgMatch[1]);

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          return res.end();
        }

        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            try { room.messages.push(JSON.parse(body)); } catch {}
            res.statusCode = 204;
            res.end();
          });
          return;
        }

        if (req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          const msgs = room.messages.splice(0); // drain
          res.end(JSON.stringify(msgs));
          return;
        }

        res.statusCode = 405;
        res.end();
      });
    },
  };
}

/**
 * Local dev/preview proxy for /api/gemini so GEMINI_API_KEY in .env.local
 * works identically to the Vercel serverless function in api/gemini.js.
 */
function geminiProxy(env) {
  const GEMINI_MODEL = 'gemini-2.5-flash';

  function attachMiddleware(middlewares) {
    middlewares.use((req, res, next) => {
      if (req.url !== '/api/gemini') return next();

      const apiKey = (env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');

      if (req.method === 'GET') {
        res.statusCode = 200;
        return res.end(JSON.stringify({ configured: Boolean(apiKey) }));
      }

      if (req.method !== 'POST') {
        res.statusCode = 405;
        return res.end(JSON.stringify({ error: 'Method not allowed' }));
      }

      if (!apiKey) {
        res.statusCode = 503;
        return res.end(JSON.stringify({
          error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY to .env.local (or enter one in Settings).',
        }));
      }

      let rawBody = '';
      req.on('data', (chunk) => { rawBody += chunk; });
      req.on('end', async () => {
        try {
          const { prompt, temperature = 0.7, maxOutputTokens = 2048, jsonMode = false } = JSON.parse(rawBody || '{}');
          if (!prompt || typeof prompt !== 'string') {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'Missing prompt.' }));
          }

          const generationConfig = { temperature, maxOutputTokens };
          if (jsonMode) {
            generationConfig.responseMimeType = 'application/json';
          }

          const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const upstream = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig,
            }),
          });

          const data = await upstream.json().catch(() => ({}));
          if (!upstream.ok) {
            res.statusCode = upstream.status;
            return res.end(JSON.stringify({
              error: data.error?.message || `Gemini API Error: ${upstream.status} ${upstream.statusText}`,
            }));
          }

          const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!text) {
            res.statusCode = 502;
            return res.end(JSON.stringify({ error: 'Invalid response format from Gemini API.' }));
          }

          res.statusCode = 200;
          res.end(JSON.stringify({ text }));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: err?.message || 'Failed to reach Gemini API.' }));
        }
      });
    });
  }

  return {
    name: 'gemini-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

/**
 * Local dev/preview proxy for /api/publish-leaderboard so LAGNIAPPE_TRIVIA_API_KEY
 * in .env.local works identically to api/publish-leaderboard.js on Vercel.
 */
function leaderboardPublishProxy(env) {
  const UPSTREAM_URL = 'https://www.lagniappekc.com/api/trivia/report-game';

  function attachMiddleware(middlewares) {
    middlewares.use((req, res, next) => {
      if (req.url !== '/api/publish-leaderboard') return next();

      const apiKey = (env.LAGNIAPPE_TRIVIA_API_KEY || process.env.LAGNIAPPE_TRIVIA_API_KEY || '').trim();
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');

      if (req.method === 'GET') {
        res.statusCode = 200;
        return res.end(JSON.stringify({ configured: Boolean(apiKey) }));
      }

      if (req.method !== 'POST') {
        res.statusCode = 405;
        return res.end(JSON.stringify({ error: 'Method not allowed' }));
      }

      if (!apiKey) {
        res.statusCode = 503;
        return res.end(JSON.stringify({
          error: 'LAGNIAPPE_TRIVIA_API_KEY is not configured on the server. Add it to .env.local (or Vercel Environment Variables).',
        }));
      }

      let rawBody = '';
      req.on('data', (chunk) => { rawBody += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(rawBody || '{}');
          if (!body.gameId || !body.eventDate || !body.venue || !Array.isArray(body.standings) || body.standings.length === 0) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: 'Missing required fields: gameId, eventDate, venue, and standings.' }));
          }

          const payload = {
            gameId: String(body.gameId).trim(),
            eventDate: String(body.eventDate).trim(),
            venue: String(body.venue).trim(),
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
            res.statusCode = upstream.status;
            return res.end(JSON.stringify({
              error: parsed?.error || parsed?.message || rawText || `Website API error: ${upstream.status} ${upstream.statusText}`,
            }));
          }

          res.statusCode = 200;
          res.end(JSON.stringify({
            ok: true,
            gameId: payload.gameId,
            leaderboardUrl: 'https://www.lagniappekc.com/tnt-trivia/leaderboard/',
            upstream: parsed || { message: rawText || 'Published' },
          }));
        } catch (err) {
          res.statusCode = 502;
          res.end(JSON.stringify({ error: err?.message || 'Failed to reach lagniappekc.com leaderboard API.' }));
        }
      });
    });
  }

  return {
    name: 'leaderboard-publish-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

/**
 * Local dev/preview mount for /api/spotify-auth and /api/spotify so Spotify OAuth
 * and playback control work identically locally and on Vercel.
 */
function spotifyLocalProxy(env) {
  function wrapRes(res) {
    if (typeof res.status !== 'function') {
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
    }
    if (typeof res.json !== 'function') {
      res.json = (payload) => {
        if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(payload));
        return res;
      };
    }
    return res;
  }

  function attachMiddleware(middlewares) {
    middlewares.use((req, res, next) => {
      const pathname = (req.url || '').split('?')[0];
      if (pathname !== '/api/spotify-auth' && pathname !== '/api/spotify') {
        return next();
      }

      if (env.SPOTIFY_CLIENT_ID && !process.env.SPOTIFY_CLIENT_ID) {
        process.env.SPOTIFY_CLIENT_ID = env.SPOTIFY_CLIENT_ID;
      }
      if (env.SPOTIFY_CLIENT_SECRET && !process.env.SPOTIFY_CLIENT_SECRET) {
        process.env.SPOTIFY_CLIENT_SECRET = env.SPOTIFY_CLIENT_SECRET;
      }
      if (env.SPOTIFY_REDIRECT_URI && !process.env.SPOTIFY_REDIRECT_URI) {
        process.env.SPOTIFY_REDIRECT_URI = env.SPOTIFY_REDIRECT_URI;
      }

      const handler = pathname === '/api/spotify-auth' ? spotifyAuthHandler : spotifyHandler;
      const wrappedRes = wrapRes(res);

      if (req.method === 'POST' || req.method === 'PUT') {
        let rawBody = '';
        req.on('data', (chunk) => { rawBody += chunk; });
        req.on('end', () => {
          req.body = rawBody;
          Promise.resolve(handler(req, wrappedRes)).catch((err) => {
            wrappedRes.status(500).json({ error: err?.message || 'Spotify local handler error' });
          });
        });
        return;
      }

      Promise.resolve(handler(req, wrappedRes)).catch((err) => {
        wrappedRes.status(500).json({ error: err?.message || 'Spotify local handler error' });
      });
    });
  }

  return {
    name: 'spotify-local-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
  server: {
    port: 5175,
    strictPort: true
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'zustand'],
          'vendor-motion': ['framer-motion'],
          'vendor-remote': ['peerjs', 'qrcode.react'],
          'vendor-media': ['howler', 'react-markdown', 'react-confetti'],
        }
      }
    }
  },
  plugins: [
    triviaRelay(),
    geminiProxy(env),
    leaderboardPublishProxy(env),
    spotifyLocalProxy(env),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true, // Enable PWA in development
        suppressWarnings: true, // Suppress glob warnings in dev
      },
      workbox: {
        // Never let the service worker intercept /api/ routes (relay endpoints)
        navigateFallbackDenylist: [/^\/api\//],
        // Don't precache /api/ routes
        globIgnores: ['**/api/**'],
      },
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'mask-icon.svg'],
      manifest: {
        name: 'TNT Trivia Scoreboard',
        short_name: 'TNT Trivia',
        description: 'A real-time trivia game scoreboard with admin controls and an audience display.',
        theme_color: '#05070b',
        background_color: '#05070b',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone', 'browser'],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
  };
});
