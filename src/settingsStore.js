import { create } from 'zustand';
import {
  LOGO_SRC, NAME_LOGO_SRC, OPENING_ANIMATION_SRC, OPENING_EXPLOSION_VIDEO_SRC, OPENING_EXPLOSION_AUDIO_SRC, END_GAME_MUSIC_SRC, VENMO_QR_SRC
} from './config.js';

const SETTINGS_KEY = 'trivia-scoreboard-settings';

export const DEFAULT_SOCIAL_MEDIA = {
  eyebrow: 'Connect With Us',
  heading: 'Follow TNT Trivia',
  footerText: 'Point your phone camera at any code to scan • Tag your team photo with #TNTTrivia',
  facebookEnabled: true,
  facebookHandle: '@triviainthetavern',
  facebookTagline: 'Follow for weekly schedules & bonus clues',
  facebookQrSrc: '/qr-facebook.png',
  facebookUrl: '',
  instagramEnabled: true,
  instagramHandle: '@tnt.trivia',
  instagramTagline: 'Tag your team photos & trivia night moments',
  instagramQrSrc: '/qr-instagram.png',
  instagramUrl: '',
  venmoEnabled: true,
  venmoHandle: '@doncarlo33',
  venmoTagline: 'Enjoying trivia? Tip your host!',
  venmoQrSrc: VENMO_QR_SRC,
  venmoUrl: '',
};

const defaultSettings = {
  theme: 'theme-classic',
  logoSrc: LOGO_SRC,
  nameLogoSrc: NAME_LOGO_SRC,
  openingAnimationSrc: OPENING_ANIMATION_SRC,
  openingExplosionVideoSrc: OPENING_EXPLOSION_VIDEO_SRC,
  openingExplosionAudioSrc: OPENING_EXPLOSION_AUDIO_SRC,
  endGameMusicSrc: END_GAME_MUSIC_SRC,
  sfxTickSrc: '',
  sfxDingSrc: '/correct-answer-ding-achieve-win-success-3-SBA-300419317.wav',
  sfxSwooshSrc: '/fireball-swoosh-SBA-300139578.wav',
  sfxAwardSrc: '/good-idea-shiny-achievement-achieve-3-SBA-300462164.wav',
  sfxBuzzerSrc: '/flash-whoosh-swoosh-SBA-300463416.wav',
  sfxDrumrollSrc: '',
  sfxStreakSrc: '',
  sfxCategoryRevealSrc: '/magic-poof-spell-2-SBA-300420753.wav',
  aiApiKey: '',
  muteSoundEffects: false,
  hidePlayerQR: false,
  showRoundBreakdownOnLeaderboard: true,
  hostIpOverride: '',
  questionTimerSeconds: 60,
  autoStartTimer: true,
  openingVenue: 'Hammers Dueling Piano Bar',
  openingPrize: '$100 Pot',
  openingTagline: 'Live Trivia Starting Soon',
  spotifyAutoDuck: true,
  spotifyAutoPauseOnMedia: true,
  spotifyNormalVolume: 85,
  spotifyDuckVolume: 20,
  spotifyDeviceId: '',
  spotifyPlaylistUri: '',
  socialMedia: DEFAULT_SOCIAL_MEDIA,
};

function mergeSettings(raw = {}) {
  const safeRaw = raw && typeof raw === 'object' ? raw : {};
  return {
    ...defaultSettings,
    ...safeRaw,
    socialMedia: {
      ...DEFAULT_SOCIAL_MEDIA,
      ...(safeRaw.socialMedia && typeof safeRaw.socialMedia === 'object' ? safeRaw.socialMedia : {}),
    },
  };
}

function loadSettings() {
  if (typeof window === 'undefined') return mergeSettings();
  try {
    const saved = window.localStorage.getItem(SETTINGS_KEY);
    if (saved) return mergeSettings(JSON.parse(saved));
  } catch (e) {}
  return mergeSettings();
}

const ALL_THEME_CLASSES = [
  'theme-classic', 'theme-blue', 'theme-cyberpunk', 'theme-matrix', 'theme-dark',
  'theme-christmas', 'theme-halloween', 'theme-stpatricks', 'theme-july4th', 'theme-thanksgiving'
];

function applyThemeToBody(theme, animate = false) {
  const currentTheme = ALL_THEME_CLASSES.find(c => document.body.classList.contains(c)) || 'theme-classic';
  const nextTheme = theme || 'theme-classic';
  
  if (currentTheme === nextTheme) return;

  const updateDOM = () => {
    document.body.classList.remove(...ALL_THEME_CLASSES);
    if (nextTheme !== 'theme-classic') {
      document.body.classList.add(nextTheme);
    }
  };

  if (animate && document.startViewTransition) {
    document.documentElement.classList.add('theme-transitioning');
    const transition = document.startViewTransition(updateDOM);
    if (transition.finished) {
      transition.finished.finally(() => {
        document.documentElement.classList.remove('theme-transitioning');
      });
    } else {
      // Fallback if transition.finished is somehow not implemented
      setTimeout(() => document.documentElement.classList.remove('theme-transitioning'), 1500);
    }
  } else {
    updateDOM();
  }
}

// BroadcastChannel for instant cross-window settings sync
const settingsChannel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('trivia-settings')
  : null;

export const useSettings = create((set) => ({
  settings: loadSettings(),
  serverAiConfigured: false,
  updateSettings: (newSettings) => {
    set((current) => {
      const nextSettings = mergeSettings({
        ...current.settings,
        ...newSettings,
        socialMedia: newSettings?.socialMedia
          ? { ...(current.settings?.socialMedia || {}), ...newSettings.socialMedia }
          : current.settings?.socialMedia,
      });
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(nextSettings));
        } catch (e) {}
        // Broadcast to all other windows (display screen, etc.)
        settingsChannel?.postMessage({ type: 'settings-update', settings: nextSettings });
      }
      return { settings: nextSettings };
    });
  }
}));

if (typeof window !== 'undefined') {
  // BroadcastChannel listener — fires instantly in all other same-origin windows
  if (settingsChannel) {
    settingsChannel.onmessage = (event) => {
      if (event.data?.type === 'settings-update') {
        const nextSettings = mergeSettings(event.data.settings);
        useSettings.setState({ settings: nextSettings });
        applyThemeToBody(nextSettings.theme);
      }
    };
  }

  // Fallback: storage event for tabs not using BroadcastChannel
  window.addEventListener('storage', (event) => {
    if (event.key !== SETTINGS_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue);
      const nextSettings = mergeSettings(parsed);
      useSettings.setState({ settings: nextSettings });
      applyThemeToBody(nextSettings.theme);
    } catch (error) {}
  });

  // Check whether the server (/api/gemini) has GEMINI_API_KEY configured
  fetch('/api/gemini', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.configured) {
        useSettings.setState({ serverAiConfigured: true });
      }
    })
    .catch(() => {});
}

export { applyThemeToBody, ALL_THEME_CLASSES };
