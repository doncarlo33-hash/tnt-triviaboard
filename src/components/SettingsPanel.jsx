import { DEFAULT_SOCIAL_MEDIA, useSettings } from '../settingsStore.js';
import SpotifyControlPanel from './SpotifyControlPanel.jsx';

const SOCIAL_CARD_EDITOR_CONFIG = [
  {
    id: 'facebook',
    title: 'Facebook Card',
    toggleLabel: 'Show Facebook Card',
    enabledKey: 'facebookEnabled',
    handleKey: 'facebookHandle',
    taglineKey: 'facebookTagline',
    urlKey: 'facebookUrl',
    qrSrcKey: 'facebookQrSrc',
    handlePlaceholder: '@triviainthetavern',
    urlPlaceholder: 'https://facebook.com/triviainthetavern',
    qrPlaceholder: '/qr-facebook.png',
  },
  {
    id: 'instagram',
    title: 'Instagram Card',
    toggleLabel: 'Show Instagram Card',
    enabledKey: 'instagramEnabled',
    handleKey: 'instagramHandle',
    taglineKey: 'instagramTagline',
    urlKey: 'instagramUrl',
    qrSrcKey: 'instagramQrSrc',
    handlePlaceholder: '@tnt.trivia',
    urlPlaceholder: 'https://instagram.com/tnt.trivia',
    qrPlaceholder: '/qr-instagram.png',
  },
  {
    id: 'venmo',
    title: 'Venmo Tip Card',
    toggleLabel: 'Show Venmo Card',
    enabledKey: 'venmoEnabled',
    handleKey: 'venmoHandle',
    taglineKey: 'venmoTagline',
    urlKey: 'venmoUrl',
    qrSrcKey: 'venmoQrSrc',
    handlePlaceholder: '@doncarlo33',
    urlPlaceholder: 'https://venmo.com/u/doncarlo33',
    qrPlaceholder: '/dc-venmo.png',
  },
];

function ThemeCard({ theme, selected, onSelect }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '8px',
        padding: '14px 18px',
        borderRadius: '14px',
        cursor: 'pointer',
        background: selected
          ? `linear-gradient(135deg, ${theme.accent}33, ${theme.strong}22)`
          : `${theme.bg}cc`,
        border: selected
          ? `2px solid ${theme.strong}`
          : '2px solid rgba(255,255,255,0.08)',
        boxShadow: selected
          ? `0 0 16px ${theme.accent}66, inset 0 0 0 1px ${theme.strong}44`
          : 'none',
        transition: 'all 0.2s ease',
        minWidth: '110px',
        color: '#fff',
        fontFamily: 'var(--body)',
      }}
    >
      <span style={{ fontSize: '2rem', lineHeight: 1 }}>{theme.emoji}</span>
      <span style={{
        fontSize: '0.8rem',
        fontWeight: 600,
        letterSpacing: '0.04em',
        color: selected ? theme.strong : 'rgba(255,255,255,0.7)',
        textAlign: 'center',
        lineHeight: 1.3,
      }}>{theme.name}</span>
      {selected && (
        <span style={{
          fontSize: '0.65rem',
          background: theme.accent,
          color: '#fff',
          padding: '2px 8px',
          borderRadius: '999px',
          fontWeight: 700,
          letterSpacing: '0.06em',
        }}>ACTIVE</span>
      )}
    </button>
  );
}

export default function SettingsPanel({ updateState, allowSelfRegister = false }) {
  const { settings, updateSettings, serverAiConfigured } = useSettings();
  const social = { ...DEFAULT_SOCIAL_MEDIA, ...(settings.socialMedia || {}) };

  function updateSocial(patch) {
    const nextSocial = { ...social, ...patch };
    updateSettings({ socialMedia: nextSocial });
    if (updateState) {
      updateState((draft) => {
        draft.socialMedia = nextSocial;
        return draft;
      });
    }
  }

  function handleResetSocial() {
    updateSocial({ ...DEFAULT_SOCIAL_MEDIA });
  }

  function handleThemeChange(themeId) {
    updateSettings({ theme: themeId });
    // Also write into game state so the display window picks it up
    // via the already-proven state sync channel
    if (updateState) {
      updateState(draft => {
        draft.displayTheme = themeId;
        return draft;
      });
    }
  }

  return (
    <section className="panel panel-wide admin-workspace-panel">
      <div className="panel-header">
        <div>
          <p className="section-label">Configuration</p>
          <h2>Game Settings</h2>
        </div>
      </div>

      <div className="settings-grid" style={{ display: 'grid', gap: '24px', padding: '16px' }}>
        
        <div className="settings-group">
          <h3>Visual Theme</h3>
          <p style={{ color: 'var(--ink-soft)', fontSize: '0.85rem', margin: '4px 0 16px' }}>
            Choose a display theme for the game board and audience screen.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

            {/* Base themes */}
            <div>
              <p className="mini-label" style={{ marginBottom: '10px' }}>Base Themes</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                {[
                  { id: 'theme-classic', name: 'Classic Fire', emoji: '🔥', accent: '#c6532b', strong: '#ffbe56', bg: '#05070b' },
                  { id: 'theme-blue',    name: 'Jeopardy Blue', emoji: '🎯', accent: '#1565c0', strong: '#42a5f5', bg: '#040a1a' },
                  { id: 'theme-cyberpunk', name: 'Cyberpunk',   emoji: '⚡', accent: '#e040fb', strong: '#00e5ff', bg: '#0a0012' },
                  { id: 'theme-matrix',    name: 'Matrix',      emoji: '💻', accent: '#00ff41', strong: '#008f11', bg: '#010201' },
                  { id: 'theme-dark',   name: 'Midnight',      emoji: '🌑', accent: '#78909c', strong: '#b0bec5', bg: '#0c0c0c' },
                ].map(theme => (
                  <ThemeCard key={theme.id} theme={theme} selected={settings.theme === theme.id} onSelect={() => handleThemeChange(theme.id)} />
                ))}
              </div>
            </div>

            {/* Holiday themes */}
            <div>
              <p className="mini-label" style={{ marginBottom: '10px' }}>Holiday Themes</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                {[
                  { id: 'theme-christmas',    name: 'Christmas',        emoji: '🎄', accent: '#c0392b', strong: '#f1c40f', bg: '#0a1a0f' },
                  { id: 'theme-halloween',    name: 'Halloween',        emoji: '🎃', accent: '#e65c00', strong: '#b026ff', bg: '#0d0608' },
                  { id: 'theme-stpatricks',   name: "St. Patrick's",    emoji: '🍀', accent: '#2e7d32', strong: '#ffd600', bg: '#041508' },
                  { id: 'theme-july4th',      name: 'July 4th',         emoji: '🎆', accent: '#c62828', strong: '#e3f2fd', bg: '#07060f' },
                  { id: 'theme-thanksgiving', name: 'Thanksgiving',     emoji: '🦃', accent: '#bf5700', strong: '#f0a500', bg: '#120b04' },
                ].map(theme => (
                  <ThemeCard key={theme.id} theme={theme} selected={settings.theme === theme.id} onSelect={() => handleThemeChange(theme.id)} />
                ))}
              </div>
            </div>

          </div>
        </div>
        
        <div className="settings-group">
          <h3>Display &amp; Gameplay Preferences</h3>
          <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input 
                type="checkbox" 
                checked={settings.hidePlayerQR || false} 
                onChange={e => updateSettings({ hidePlayerQR: e.target.checked })} 
              />
              Hide Player QR Code on Audience Display
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input 
                type="checkbox" 
                checked={settings.showRoundBreakdownOnLeaderboard !== false} 
                onChange={e => updateSettings({ showRoundBreakdownOnLeaderboard: e.target.checked })} 
              />
              Show Round-by-Round Scores &amp; Green +50 Bonus Cells on Audience Leaderboard
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input 
                type="checkbox" 
                checked={settings.autoStartTimer !== false} 
                onChange={e => updateSettings({ autoStartTimer: e.target.checked })} 
              />
              Auto-start question timer immediately when opening a question
            </label>

            {updateState && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input 
                  type="checkbox" 
                  checked={Boolean(allowSelfRegister)} 
                  onChange={e => updateState((draft) => {
                    draft.allowSelfRegister = e.target.checked;
                    return draft;
                  })} 
                />
                Allow players to register new team names directly from their phones
              </label>
            )}

            <label className="final-question-editor" style={{ maxWidth: '280px' }}>
              <span className="mini-label">Default Question Timer Duration</span>
              <select
                value={settings.questionTimerSeconds || 60}
                onChange={e => updateSettings({ questionTimerSeconds: Number(e.target.value) })}
              >
                <option value={30}>30 seconds</option>
                <option value={45}>45 seconds</option>
                <option value={60}>60 seconds (Default)</option>
                <option value={90}>90 seconds</option>
                <option value={120}>120 seconds</option>
              </select>
            </label>
            
            <label className="final-question-editor" style={{ maxWidth: '400px' }}>
              <span className="mini-label">Local Network IP Override (for PWA)</span>
              <p style={{ color: 'var(--ink-soft)', fontSize: '0.8rem', margin: '4px 0 8px', lineHeight: '1.4' }}>
                If you installed the game as a PWA from localhost, enter your computer's local IP address (e.g., 192.168.1.5) here so players can still connect via the QR code.
              </p>
              <input 
                type="text" 
                value={settings.hostIpOverride || ''} 
                onChange={e => updateSettings({ hostIpOverride: e.target.value })} 
                placeholder="e.g. 192.168.1.5" 
              />
            </label>
          </div>
        </div>

        <div className="settings-group">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <h3>Social Media Screen</h3>
              <p style={{ color: 'var(--ink-soft)', fontSize: '0.85rem', margin: '4px 0 0' }}>
                Changes sync live to the Audience Display. Paste any URL to auto-generate a crisp vector QR, or leave blank to use the image path.
              </p>
            </div>
            <button type="button" className="tiny-button" onClick={handleResetSocial}>
              Reset Defaults
            </button>
          </div>

          <div style={{ display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginTop: '16px' }}>
            <label className="final-question-editor">
              <span className="mini-label">Eyebrow Label</span>
              <input
                type="text"
                value={social.eyebrow || ''}
                onChange={e => updateSocial({ eyebrow: e.target.value })}
                placeholder="Connect With Us"
              />
            </label>
            <label className="final-question-editor">
              <span className="mini-label">Main Heading</span>
              <input
                type="text"
                value={social.heading || ''}
                onChange={e => updateSocial({ heading: e.target.value })}
                placeholder="Follow TNT Trivia"
              />
            </label>
            <label className="final-question-editor">
              <span className="mini-label">Bottom Promo / Schedule Bar</span>
              <input
                type="text"
                value={social.footerText || ''}
                onChange={e => updateSocial({ footerText: e.target.value })}
                placeholder="Point your phone camera at any code to scan..."
              />
            </label>
          </div>

          <div style={{ display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', marginTop: '16px' }}>
            {SOCIAL_CARD_EDITOR_CONFIG.map((card) => {
              const enabled = social[card.enabledKey] !== false;
              return (
                <div
                  key={card.id}
                  style={{
                    display: 'grid',
                    gap: '10px',
                    padding: '14px',
                    borderRadius: '14px',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.09)',
                    opacity: enabled ? 1 : 0.65,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <strong style={{ fontSize: '0.95rem' }}>{card.title}</strong>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.82rem' }}>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={e => updateSocial({ [card.enabledKey]: e.target.checked })}
                      />
                      {card.toggleLabel}
                    </label>
                  </div>

                  <label className="final-question-editor">
                    <span className="mini-label">Handle</span>
                    <input
                      type="text"
                      value={social[card.handleKey] || ''}
                      onChange={e => updateSocial({ [card.handleKey]: e.target.value })}
                      placeholder={card.handlePlaceholder}
                    />
                  </label>

                  <label className="final-question-editor">
                    <span className="mini-label">Tagline / Call-to-Action</span>
                    <input
                      type="text"
                      value={social[card.taglineKey] || ''}
                      onChange={e => updateSocial({ [card.taglineKey]: e.target.value })}
                    />
                  </label>

                  <label className="final-question-editor">
                    <span className="mini-label">Dynamic QR URL (Optional)</span>
                    <input
                      type="url"
                      value={social[card.urlKey] || ''}
                      onChange={e => updateSocial({ [card.urlKey]: e.target.value })}
                      placeholder={card.urlPlaceholder}
                    />
                  </label>

                  <label className="final-question-editor">
                    <span className="mini-label">Fallback QR Image Path</span>
                    <input
                      type="text"
                      value={social[card.qrSrcKey] || ''}
                      onChange={e => updateSocial({ [card.qrSrcKey]: e.target.value })}
                      placeholder={card.qrPlaceholder}
                    />
                  </label>
                </div>
              );
            })}
          </div>
        </div>

        <SpotifyControlPanel />

        <div className="settings-group">
          <h3>AI Verification</h3>
          {serverAiConfigured ? (
            <p style={{ color: '#4ade80', fontSize: '0.85rem', margin: '4px 0 12px', fontWeight: 600 }}>
              ✓ Server Gemini API key is configured — AI features work automatically without entering a key here.
            </p>
          ) : (
            <p style={{ color: 'var(--ink-soft)', fontSize: '0.85rem', margin: '4px 0 16px' }}>
              Enter your Google Gemini API key to enable AI answer verification and AI Studio, or configure <code>GEMINI_API_KEY</code> in <code>.env.local</code> / Vercel Environment Variables.
            </p>
          )}
          <div style={{ display: 'grid', gap: '12px', marginTop: '12px', maxWidth: '400px' }}>
            <label className="final-question-editor">
              <span className="mini-label">
                {serverAiConfigured ? 'Google Gemini API Key (Optional Override)' : 'Google Gemini API Key'}
              </span>
              <input 
                type="password" 
                autoComplete="new-password"
                name="aiApiKey-custom"
                data-lpignore="true"
                data-1p-ignore="true"
                value={settings.aiApiKey || ''} 
                onChange={e => updateSettings({ aiApiKey: e.target.value })} 
                placeholder={serverAiConfigured ? 'Using server key (leave blank)' : 'AIzaSy...'} 
              />
            </label>
          </div>
        </div>

        <div className="settings-group" style={{ display: 'grid', gap: '16px', gridTemplateColumns: '1fr 1fr' }}>
          <div>
            <h3>Visual Assets</h3>
            <div style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
              <label className="final-question-editor">
                <span className="mini-label">Main Logo URL</span>
                <input value={settings.logoSrc} onChange={e => updateSettings({ logoSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Name Logo URL</span>
                <input value={settings.nameLogoSrc} onChange={e => updateSettings({ nameLogoSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Opening Animation Video URL</span>
                <input value={settings.openingAnimationSrc} onChange={e => updateSettings({ openingAnimationSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Opening Explosion Video URL</span>
                <input value={settings.openingExplosionVideoSrc} onChange={e => updateSettings({ openingExplosionVideoSrc: e.target.value })} />
              </label>
            </div>
          </div>

          <div>
            <h3>Audio Assets</h3>
            <div style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
              <label className="final-question-editor" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input 
                  type="checkbox" 
                  checked={settings.muteSoundEffects || false} 
                  onChange={e => updateSettings({ muteSoundEffects: e.target.checked })} 
                  style={{ width: '18px', height: '18px', accentColor: 'var(--accent-strong)' }}
                />
                <span className="mini-label" style={{ marginBottom: 0, marginTop: '2px' }}>Mute Sound Effects</span>
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Opening Explosion Audio URL</span>
                <input value={settings.openingExplosionAudioSrc} onChange={e => updateSettings({ openingExplosionAudioSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">End Game Music URL</span>
                <input value={settings.endGameMusicSrc} onChange={e => updateSettings({ endGameMusicSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Tick SFX URL</span>
                <input value={settings.sfxTickSrc} onChange={e => updateSettings({ sfxTickSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Ding SFX URL</span>
                <input value={settings.sfxDingSrc} onChange={e => updateSettings({ sfxDingSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Swoosh SFX URL</span>
                <input value={settings.sfxSwooshSrc} onChange={e => updateSettings({ sfxSwooshSrc: e.target.value })} />
              </label>
              <label className="final-question-editor">
                <span className="mini-label">Award SFX URL</span>
                <input value={settings.sfxAwardSrc} onChange={e => updateSettings({ sfxAwardSrc: e.target.value })} />
              </label>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
}
