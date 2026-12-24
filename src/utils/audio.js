import { Howl } from 'howler';
import { useSettings } from '../settingsStore.js';
import { isIndexedDbMediaRef, getMediaRecord } from './media.js';
import { MEDIA_REF_PREFIX, SCREEN_PARAM } from '../config.js';

function isPlayerView() {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get(SCREEN_PARAM) === 'player';
  } catch {
    return false;
  }
}

class AudioEngine {
  constructor() {
    this.sounds = {};
    this.currentSettings = null;

    // Player phones never play host/display sound effects — skip downloading ~9MB of audio assets
    if (isPlayerView()) return;

    useSettings.subscribe((state) => {
      this.syncSounds(state.settings);
    });

    this.syncSounds(useSettings.getState().settings);
  }

  syncSounds(settings) {
    if (this.currentSettings === settings) return;
    this.currentSettings = settings;

    this.updateSound('tick', settings.sfxTickSrc);
    this.updateSound('ding', settings.sfxDingSrc);
    this.updateSound('swoosh', settings.sfxSwooshSrc);
    this.updateSound('award', settings.sfxAwardSrc);
    this.updateSound('buzzer', settings.sfxBuzzerSrc);
    this.updateSound('drumroll', settings.sfxDrumrollSrc);
    this.updateSound('streak', settings.sfxStreakSrc);
    this.updateSound('categoryReveal', settings.sfxCategoryRevealSrc);
    // Large music/explosion tracks are played via <audio> on DisplayScreen; lazy-load only if tested in Audio Setup
    this.updateSound('endGame', settings.endGameMusicSrc, { loop: true, preload: false });
    this.updateSound('explosion', settings.openingExplosionAudioSrc, { preload: false });
  }

  async updateSound(key, src, options = {}) {
    if (!src) return;

    let resolvedSrc = src;
    if (isIndexedDbMediaRef(src)) {
      try {
        const record = await getMediaRecord(src.slice(MEDIA_REF_PREFIX.length));
        if (record?.dataUrl) {
          resolvedSrc = record.dataUrl;
        }
      } catch (err) {
        console.error("Could not load media for audio", err);
      }
    }

    if (this.sounds[key] && this.sounds[key]._src === resolvedSrc) {
      return;
    }

    if (this.sounds[key]) {
      this.sounds[key].unload();
    }

    const sound = new Howl({
      src: [resolvedSrc],
      preload: true,
      ...options,
    });
    sound._src = resolvedSrc;
    this.sounds[key] = sound;
  }

  playLocal(key, volume = 1.0) {
    if (this.currentSettings?.muteSoundEffects) return;
    const sound = this.sounds[key];
    if (sound) {
      sound.volume(volume);
      sound.play();
    }
  }

  play(key, volume = 1.0) {
    this.playLocal(key, volume);

    if (typeof window !== 'undefined' && typeof window.__broadcastAudioEvent === 'function') {
      const msg = JSON.stringify({ type: 'AUDIO_PLAY', key, volume });
      window.__broadcastAudioEvent(msg);
    }
  }

  stop(key) {
    this.sounds[key]?.stop();
  }
}

export const audioEngine = new AudioEngine();
