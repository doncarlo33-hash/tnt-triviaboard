import { useState, useEffect, useRef, useCallback } from 'react';
import Peer from 'peerjs';

const hostConnections = [];

// ---------------------------------------------------------------------------
// Relay helpers – talk to the triviaRelay Vite plugin over plain HTTP
// ---------------------------------------------------------------------------

const RELAY_POLL_MS = 400; // how often the player polls for new state

function relayBaseUrl() {
  // The relay lives on the same origin that served the page.
  return window.location.origin;
}

async function relayPushState(roomId, state, stateSeq) {
  try {
    await fetch(`${relayBaseUrl()}/api/relay/${roomId}/state`, {
      method: 'PUT',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...state, _hostNow: Date.now(), _stateSeq: stateSeq }),
    });
  } catch { /* best-effort */ }
}

async function relayPollState(roomId) {
  try {
    const res = await fetch(`${relayBaseUrl()}/api/relay/${roomId}/state`, { cache: 'no-store' });
    if (res.status === 204 || !res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function relaySendMessage(roomId, msg) {
  try {
    await fetch(`${relayBaseUrl()}/api/relay/${roomId}/messages`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg),
    });
  } catch { /* best-effort */ }
}

async function relayPollMessages(roomId) {
  try {
    const res = await fetch(`${relayBaseUrl()}/api/relay/${roomId}/messages`, { cache: 'no-store' });
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}

// Quick probe – if the relay endpoint exists the Vite plugin is active.
async function relayAvailable() {
  try {
    const res = await fetch(`${relayBaseUrl()}/api/relay/_ping/state`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(1500),
    });
    // If it returns HTML (like a Vercel catch-all SPA route), the relay is NOT actually there.
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      return false;
    }
    // 204 = no state yet, but the route exists
    return res.status === 200 || res.status === 204;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// useRemoteHost  –  admin / host side
// ---------------------------------------------------------------------------

export function useRemoteHost(state, onMessage, enabled = true) {
  const [roomId, setRoomId] = useState(null);
  const [connections, setConnections] = useState([]);
  const [relayReady, setRelayReady] = useState(false);
  const peerRef = useRef(null);
  const relayActiveRef = useRef(false);
  const roomIdRef = useRef(null);
  const stateRef = useRef(state);
  const onMessageRef = useRef(onMessage);
  const stateSeqRef = useRef(0);
  stateRef.current = state;
  onMessageRef.current = onMessage;

  // --- PeerJS (kept for production / when relay is unavailable) ---
  useEffect(() => {
    if (!enabled) return;
    const id = Math.random().toString(36).substring(2, 8).toUpperCase();
    const fullId = `tnt-${id}`;

    // Probe relay and start PeerJS in parallel
    relayAvailable().then((ok) => {
      relayActiveRef.current = ok;
      setRelayReady(ok);
      if (ok) console.log('[relay] Relay available – using server relay for player sync');
    });

    const peer = new Peer(fullId);
    peerRef.current = peer;

    peer.on('open', (peerId) => {
      roomIdRef.current = peerId;
      setRoomId(peerId);
    });

    peer.on('connection', (conn) => {
      conn.on('open', () => {
        if (!hostConnections.includes(conn)) hostConnections.push(conn);
        setConnections([...hostConnections]);
        conn.send(JSON.stringify({ ...stateRef.current, _hostNow: Date.now(), _stateSeq: stateSeqRef.current }));
      });

      conn.on('data', (data) => {
        try {
          const parsed = typeof data === 'string' ? JSON.parse(data) : data;
          if (onMessageRef.current) onMessageRef.current(parsed);
        } catch (e) {
          console.error("Failed to parse incoming message to host", e);
        }
      });

      conn.on('close', () => {
        const idx = hostConnections.indexOf(conn);
        if (idx > -1) hostConnections.splice(idx, 1);
        setConnections([...hostConnections]);
      });
    });

    // Attach global audio broadcaster for audioEngine
    window.__broadcastAudioEvent = (msg) => {
      hostConnections.forEach(conn => {
        if (conn.open) conn.send(msg);
      });
    };

    return () => {
      hostConnections.length = 0;
      delete window.__broadcastAudioEvent;
      peer.destroy();
    };
  }, [enabled]);

  // Increment sequence number on every state change
  useEffect(() => {
    stateSeqRef.current += 1;
  }, [state]);

  // --- Broadcast state to PeerJS clients ---
  useEffect(() => {
    if (hostConnections.length > 0) {
      const timeoutId = window.setTimeout(() => {
        const stateStr = JSON.stringify({ ...state, _hostNow: Date.now(), _stateSeq: stateSeqRef.current });
        hostConnections.forEach(conn => {
          if (conn.open) conn.send(stateStr);
        });
      }, 50);
      return () => window.clearTimeout(timeoutId);
    }
  }, [state]);

  // --- Push state to relay (debounced) ---
  useEffect(() => {
    if (!roomIdRef.current || !relayReady) return;

    const timeoutId = window.setTimeout(() => {
      relayPushState(roomIdRef.current, state, stateSeqRef.current);
    }, 80);
    return () => window.clearTimeout(timeoutId);
  }, [state, roomId, relayReady]);

  // --- Poll relay for player messages ---
  useEffect(() => {
    if (!roomIdRef.current || !relayReady) return;

    const intervalId = window.setInterval(async () => {
      const msgs = await relayPollMessages(roomIdRef.current);
      msgs.forEach((msg) => {
        if (onMessageRef.current) onMessageRef.current(msg);
      });
    }, RELAY_POLL_MS);

    return () => window.clearInterval(intervalId);
  }, [roomId, relayReady]);

  return { roomId, connectionCount: connections.length };
}

// ---------------------------------------------------------------------------
// useRemoteClient  –  player / audience side
// ---------------------------------------------------------------------------

function applyRemotePayload(raw, setRemoteState, lastSeqRef) {
  if (!raw) return;
  if (raw.type === 'AUDIO_PLAY') {
    window.dispatchEvent(new CustomEvent('remote-audio-play', { detail: raw }));
    return;
  }
  const payload = raw.type === 'STATE_UPDATE' ? raw.state : raw;
  if (!payload || typeof payload !== 'object') return;

  const seq = typeof payload._stateSeq === 'number' ? payload._stateSeq : null;
  if (seq !== null && lastSeqRef && seq === lastSeqRef.current) {
    return; // Identical state already applied — skip redundant re-render
  }
  if (seq !== null && lastSeqRef) {
    lastSeqRef.current = seq;
  }

  const hostNow = typeof payload._hostNow === 'number' && Number.isFinite(payload._hostNow)
    ? payload._hostNow
    : typeof raw._hostNow === 'number' && Number.isFinite(raw._hostNow)
      ? raw._hostNow
      : null;
  if (hostNow !== null) {
    setRemoteState({ ...payload, _clockOffset: Date.now() - hostNow });
  } else {
    setRemoteState(payload);
  }
}

export function useRemoteClient(targetRoomId) {
  const [remoteState, setRemoteState] = useState(null);
  const [status, setStatus] = useState('connecting');
  const peerRef = useRef(null);
  const connRef = useRef(null);
  const relayActiveRef = useRef(false);
  const peerConnectedRef = useRef(false);
  const lastSeqRef = useRef(-1);

  useEffect(() => {
    lastSeqRef.current = -1;
    if (!targetRoomId) {
      setStatus('disconnected');
      return;
    }

    let destroyed = false;

    // --- Try relay first ---
    relayAvailable().then((ok) => {
      if (destroyed) return;
      relayActiveRef.current = ok;

      if (ok) {
        console.log('[relay] Relay available – using server relay');
        setStatus('connected');

        // Start polling for state
        const poll = async () => {
          if (destroyed || peerConnectedRef.current) return; // stop if PeerJS took over
          const state = await relayPollState(targetRoomId);
          if (state && !destroyed && !peerConnectedRef.current) {
            applyRemotePayload(state, setRemoteState, lastSeqRef);
          }
        };

        poll(); // first poll immediately
        const intervalId = window.setInterval(poll, RELAY_POLL_MS);

        // Store cleanup for the relay interval
        relayActiveRef._intervalId = intervalId;
      }
    });

    // --- Also try PeerJS (will take over if it connects) ---
    const peer = new Peer();
    peerRef.current = peer;

    peer.on('open', () => {
      const conn = peer.connect(targetRoomId);
      connRef.current = conn;

      conn.on('open', () => {
        if (destroyed) return;
        peerConnectedRef.current = true;
        setStatus('connected');
        console.log('[peerjs] WebRTC connection established – using PeerJS');

        // Stop relay polling since PeerJS is faster
        if (relayActiveRef._intervalId) {
          window.clearInterval(relayActiveRef._intervalId);
          relayActiveRef._intervalId = null;
        }
      });

      conn.on('data', (data) => {
        try {
          const parsed = typeof data === 'string' ? JSON.parse(data) : data;
          applyRemotePayload(parsed, setRemoteState, lastSeqRef);
        } catch (e) {
          console.error("Failed to parse remote state", e);
        }
      });

      conn.on('close', () => {
        if (destroyed) return;
        peerConnectedRef.current = false;
        // If relay is active, keep going; otherwise mark disconnected
        if (!relayActiveRef.current) {
          setStatus('disconnected');
        }
      });
    });

    peer.on('error', (err) => {
      console.warn("[peerjs] PeerJS Error", err);
      // Only set error if relay isn't available either
      if (!relayActiveRef.current && !destroyed) {
        setStatus('error');
      }
    });

    return () => {
      destroyed = true;
      if (relayActiveRef._intervalId) {
        window.clearInterval(relayActiveRef._intervalId);
        relayActiveRef._intervalId = null;
      }
      peer.destroy();
    };
  }, [targetRoomId]);

  return { remoteState, status, connRef };
}

// ---------------------------------------------------------------------------
// usePlayerConnection  –  wraps useRemoteClient + send via relay or PeerJS
// ---------------------------------------------------------------------------

export function usePlayerConnection(targetRoomId) {
  const { remoteState, status, connRef } = useRemoteClient(targetRoomId);

  const sendMessage = useCallback((msg) => {
    let sent = false;
    // Try PeerJS first
    if (connRef.current) {
      try {
        connRef.current.send(JSON.stringify(msg));
        sent = true;
      } catch (e) {
        console.warn("PeerJS send failed", e);
      }
    }
    // Fall back to relay if PeerJS couldn't send AND relay is active
    if (!sent && targetRoomId) {
      relaySendMessage(targetRoomId, msg);
    }
  }, [targetRoomId, connRef]);

  return { remoteState, status, sendMessage };
}
