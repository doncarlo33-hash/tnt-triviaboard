import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from 'vite-plugin-pwa';
import geminiHandler from './api/gemini.js';
import publishLeaderboardHandler from './api/publish-leaderboard.js';
import spotifyAuthHandler from './api/spotify-auth.js';
import spotifyHandler from './api/spotify.js';

const LOCAL_API_ROUTES = {
  '/api/gemini': geminiHandler,
  '/api/publish-leaderboard': publishLeaderboardHandler,
  '/api/spotify-auth': spotifyAuthHandler,
  '/api/spotify': spotifyHandler,
};

const LOCAL_ENV_KEYS = [
  'GEMINI_API_KEY',
  'LAGNIAPPE_TRIVIA_API_KEY',
  'SPOTIFY_CLIENT_ID',
  'SPOTIFY_CLIENT_SECRET',
  'SPOTIFY_REDIRECT_URI',
];

/**
 * Lightweight in-memory relay so phones on the same LAN can exchange data
 * with the host via the Vite dev-server when PeerJS/WebRTC fails.
 */
function triviaRelay() {
  const rooms = new Map();

  function getRoom(id) {
    let room = rooms.get(id);
    if (!room) {
      room = { state: null, messages: [] };
      rooms.set(id, room);
    }
    return room;
  }

  return {
    name: 'trivia-relay',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = req.url?.match(/^\/api\/relay\/([^/]+)\/(state|messages)$/);
        if (!match) return next();

        const room = getRoom(match[1]);
        const resource = match[2];

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', resource === 'state' ? 'GET, PUT, OPTIONS' : 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          return res.end();
        }

        if (resource === 'state') {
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
        } else {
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
            res.end(JSON.stringify(room.messages.splice(0)));
            return;
          }
        }

        res.statusCode = 405;
        res.end();
      });
    },
  };
}

/**
 * Mounts all Vercel serverless handlers in ./api/*.js directly on Vite's dev
 * and preview servers so local behavior stays 100% identical to production.
 */
function localApiRoutes(env) {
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
      const handler = LOCAL_API_ROUTES[pathname];
      if (!handler) return next();

      for (const key of LOCAL_ENV_KEYS) {
        if (env[key] && !process.env[key]) {
          process.env[key] = env[key];
        }
      }

      const wrappedRes = wrapRes(res);
      const runHandler = () =>
        Promise.resolve(handler(req, wrappedRes)).catch((err) => {
          if (!wrappedRes.headersSent) {
            wrappedRes.status(500).json({ error: err?.message || 'Local API handler error' });
          }
        });

      if (req.method === 'POST' || req.method === 'PUT') {
        let rawBody = '';
        req.on('data', (chunk) => { rawBody += chunk; });
        req.on('end', () => {
          req.body = rawBody;
          runHandler();
        });
        return;
      }

      runHandler();
    });
  }

  return {
    name: 'local-api-routes',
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
      strictPort: true,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'zustand'],
            'vendor-motion': ['framer-motion'],
            'vendor-remote': ['peerjs', 'qrcode.react'],
            'vendor-media': ['howler', 'react-markdown', 'react-confetti'],
          },
        },
      },
    },
    plugins: [
      triviaRelay(),
      localApiRoutes(env),
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        devOptions: {
          enabled: true,
          suppressWarnings: true,
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api\//],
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
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
      }),
    ],
  };
});
