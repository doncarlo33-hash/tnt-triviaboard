import { useEffect, useRef } from 'react';

/**
 * Automatically ducks Spotify volume when a trivia question opens, pauses Spotify
 * during audio/video questions, and restores playback/volume when the question closes.
 */
export function useSpotifyAutoDuck({ enabled, activeQuestion, settings }) {
  const connectedRef = useRef(false);
  const modeRef = useRef('normal'); // 'normal' | 'ducked' | 'paused'
  const lastQuestionIdRef = useRef(null);

  // Check Spotify connection status on host mount and handle OAuth return query params
  useEffect(() => {
    if (!enabled) return;

    let active = true;
    const params = new URLSearchParams(window.location.search);
    if (params.has('spotify') || params.has('spotify_error')) {
      params.delete('spotify');
      params.delete('spotify_error');
      const cleanQuery = params.toString();
      const nextUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }

    fetch('/api/spotify?action=status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          connectedRef.current = Boolean(data.connected);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !connectedRef.current) return;

    const autoDuck = settings?.spotifyAutoDuck !== false;
    const autoPauseOnMedia = settings?.spotifyAutoPauseOnMedia !== false;
    if (!autoDuck && !autoPauseOnMedia) return;

    const deviceId = (settings?.spotifyDeviceId || '').trim() || undefined;
    const normalVolume = Math.max(0, Math.min(100, Number(settings?.spotifyNormalVolume ?? 85)));
    const duckVolume = Math.max(0, Math.min(100, Number(settings?.spotifyDuckVolume ?? 20)));

    const question = activeQuestion?.question || null;
    const questionId = question?.id || null;

    if (!questionId) {
      if (modeRef.current === 'paused') {
        modeRef.current = 'normal';
        lastQuestionIdRef.current = null;
        fetch('/api/spotify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'play', deviceId, volume: normalVolume }),
        }).catch(() => {});
      } else if (modeRef.current === 'ducked') {
        modeRef.current = 'normal';
        lastQuestionIdRef.current = null;
        fetch('/api/spotify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'volume', volume: normalVolume, deviceId }),
        }).catch(() => {});
      }
      return;
    }

    if (lastQuestionIdRef.current === questionId) return;
    lastQuestionIdRef.current = questionId;

    const hasAudioOrVideo = Boolean(
      String(question.audioUrl || '').trim() || String(question.videoUrl || '').trim()
    );

    if (hasAudioOrVideo && autoPauseOnMedia) {
      modeRef.current = 'paused';
      fetch('/api/spotify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'pause', deviceId }),
      }).catch(() => {});
    } else if (autoDuck) {
      modeRef.current = 'ducked';
      fetch('/api/spotify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'volume', volume: duckVolume, deviceId }),
      }).catch(() => {});
    }
  }, [
    enabled,
    activeQuestion?.question?.id,
    activeQuestion?.question?.audioUrl,
    activeQuestion?.question?.videoUrl,
    settings?.spotifyAutoDuck,
    settings?.spotifyAutoPauseOnMedia,
    settings?.spotifyNormalVolume,
    settings?.spotifyDuckVolume,
    settings?.spotifyDeviceId,
  ]);
}
