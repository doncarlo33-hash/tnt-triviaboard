import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import Confetti from 'react-confetti';
import { QRCodeSVG } from 'qrcode.react';
import AnimatedNumber from './AnimatedNumber.jsx';
import { FINAL_ROUND_INSTRUCTIONS, VENMO_QR_SRC } from '../config.js';
import { getPostGameRecap, getHalftimeStats, computeTieBreakerResults } from '../utils/helpers.js';
import { DEFAULT_SOCIAL_MEDIA, useSettings } from '../settingsStore.js';

const FINAL_ROUND_STEP_META = [
  { step: 'Step 1', icon: '🎰', title: 'Jeopardy-Style Wagering' },
  { step: 'Step 2', icon: '✌️', title: 'Two Final Categories' },
  { step: 'Step 3', icon: '⚖️', title: 'Watch Your Total Cap' },
];

export function FinalRoundInstructions() {
  return (
    <section className="broadcast-stage final-instructions-stage">
      <div className="broadcast-stage-head">
        <p className="broadcast-stage-eyebrow">Final Round</p>
        <h2 className="broadcast-stage-title">Wagering Instructions</h2>
      </div>

      <div className="final-steps-grid">
        {FINAL_ROUND_INSTRUCTIONS.map((instruction, index) => {
          const meta = FINAL_ROUND_STEP_META[index] || {
            step: `Step ${index + 1}`,
            icon: '🎯',
            title: `Rule ${index + 1}`,
          };
          return (
            <motion.article
              key={instruction}
              className={`final-step-card${index === FINAL_ROUND_INSTRUCTIONS.length - 1 ? ' is-accent' : ''}`}
              initial={{ opacity: 0, y: 22, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.4, delay: index * 0.1, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="final-step-head">
                <span className="final-step-icon" aria-hidden="true">{meta.icon}</span>
                <span className="final-step-badge">{meta.step}</span>
              </div>
              <h3 className="final-step-title">{meta.title}</h3>
              <p className="final-step-body">{instruction}</p>
            </motion.article>
          );
        })}
      </div>

      <div className="broadcast-stage-footer">
        <span aria-hidden="true">💡</span>
        <span>Example: With 300 pts, you can wager 200 on Q1 and 100 on Q2 (max 300 combined).</span>
      </div>
    </section>
  );
}

const GAME_RULES = [
  {
    num: '01',
    icon: '✍️',
    title: 'All-Answer Game',
    body: <>I ask a question, and every team writes an answer down.</>,
  },
  {
    num: '02',
    icon: '⬇️',
    title: 'Keep Boards Down',
    body: <>Keep your boards <strong>DOWN</strong> until I tell everyone to put them up.</>,
  },
  {
    num: '03',
    icon: '⬆️',
    title: 'Hold Boards Up',
    body: <>Keep your boards <strong>UP</strong> until I say put them down.</>,
  },
  {
    num: '04',
    icon: '🎯',
    title: '6 Rounds • 6 Questions',
    body: <>Questions are <strong>10 to 60 points</strong> each, plus a <strong>50-point booster</strong>.</>,
  },
  {
    num: '05',
    icon: '⚡',
    title: 'Double Tap a Category',
    body: <>Before each category, call <strong>DOUBLE TAP</strong> to double any <strong>10–60 pt</strong> question in that round.</>,
    highlight: true,
  },
  {
    num: '06',
    icon: '🧠',
    title: 'Use It Wisely',
    body: <>You can only Double Tap <strong>ONCE</strong>, and you don&apos;t know future categories — choose wisely!</>,
    highlight: true,
  },
];

export function GameRulesView() {
  return (
    <section className="broadcast-stage game-rules-stage">
      <div className="broadcast-stage-head">
        <p className="broadcast-stage-eyebrow">TNT Trivia • Game Format</p>
        <h2 className="broadcast-stage-title">How to Play</h2>
      </div>

      <div className="rules-cards-grid">
        {GAME_RULES.map((rule, index) => (
          <motion.article
            key={rule.num}
            className={`rule-spotlight-card${rule.highlight ? ' is-highlight' : ''}`}
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.36, delay: index * 0.06, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="rule-card-badge">
              <span className="rule-card-num">{rule.num}</span>
              <span className="rule-card-icon" aria-hidden="true">{rule.icon}</span>
            </div>
            <div className="rule-card-copy">
              <h3>{rule.title}</h3>
              <p>{rule.body}</p>
            </div>
          </motion.article>
        ))}
      </div>

      <div className="broadcast-stage-footer">
        <span aria-hidden="true">🏆</span>
        <span>Highest total after the Final Round takes the crown • Good luck, teams!</span>
      </div>
    </section>
  );
}



const SOCIAL_CARD_SPECS = [
  {
    id: 'facebook',
    platform: 'Facebook',
    badge: 'Follow Us',
    enabledKey: 'facebookEnabled',
    handleKey: 'facebookHandle',
    taglineKey: 'facebookTagline',
    qrSrcKey: 'facebookQrSrc',
    urlKey: 'facebookUrl',
    icon: (
      <svg viewBox="0 0 320 512" fill="currentColor" aria-hidden="true">
        <path d="M80 299.3V512H216V299.3H288L304 186.3H216V130C216 103.1 234.3 96 248.8 96H304V0H214.3C117 0 80 62.4 80 152.1V186.3H16V299.3H80Z" />
      </svg>
    ),
  },
  {
    id: 'instagram',
    platform: 'Instagram',
    badge: 'Tag Your Team',
    enabledKey: 'instagramEnabled',
    handleKey: 'instagramHandle',
    taglineKey: 'instagramTagline',
    qrSrcKey: 'instagramQrSrc',
    urlKey: 'instagramUrl',
    icon: (
      <svg viewBox="0 0 448 512" fill="currentColor" aria-hidden="true">
        <path d="M224.1 141c-63.6 0-114.9 51.3-114.9 114.9s51.3 114.9 114.9 114.9S339 319.5 339 255.9 287.7 141 224.1 141zm0 189.6c-41.1 0-74.7-33.5-74.7-74.7s33.5-74.7 74.7-74.7 74.7 33.5 74.7 74.7-33.6 74.7-74.7 74.7zm146.4-194.3c0 14.9-12 26.8-26.8 26.8-14.9 0-26.8-12-26.8-26.8s12-26.8 26.8-26.8 26.8 12 26.8 26.8zm76.1 27.2c-1.7-35.9-9.9-67.7-36.2-93.9-26.2-26.2-58-34.4-93.9-36.2-37-2.1-147.9-2.1-184.9 0-35.8 1.7-67.6 9.9-93.9 36.1s-34.4 58-36.2 93.9c-2.1 37-2.1 147.9 0 184.9 1.7 35.9 9.9 67.7 36.2 93.9s58 34.4 93.9 36.2c37 2.1 147.9 2.1 184.9 0 35.9-1.7 67.7-9.9 93.9-36.2 26.2-26.2 34.4-58 36.2-93.9 2.1-37 2.1-147.8 0-184.8zM398.8 388c-7.8 19.6-22.9 34.7-42.6 42.6-29.5 11.7-99.5 9-132.1 9s-102.7 2.6-132.1-9c-19.6-7.8-34.7-22.9-42.6-42.6-11.7-29.5-9-99.5-9-132.1s-2.6-102.7 9-132.1c7.8-19.6 22.9-34.7 42.6-42.6 29.5-11.7 99.5-9 132.1-9s102.7-2.6 132.1 9c19.6 7.8 34.7 22.9 42.6 42.6 11.7 29.5 9 99.5 9 132.1s2.7 102.7-9 132.1z" />
      </svg>
    ),
  },
  {
    id: 'venmo',
    platform: 'Venmo',
    badge: 'Tip Your Host',
    enabledKey: 'venmoEnabled',
    handleKey: 'venmoHandle',
    taglineKey: 'venmoTagline',
    qrSrcKey: 'venmoQrSrc',
    urlKey: 'venmoUrl',
    icon: (
      <svg viewBox="0 0 512 512" fill="currentColor" aria-hidden="true">
        <path d="M392.4 76c14.6 24 21.2 48.8 21.2 80 0 99.6-85.1 229-154.2 319.8H117.7L56.5 96.4l138.3-13.1 33.6 270.1C259.6 302.4 298.2 222.4 298.2 168c0-29.8-5.1-50.2-13.1-67L392.4 76z" />
      </svg>
    ),
  },
];

export function SocialMediaView({ socialOverride = null }) {
  const { settings } = useSettings();
  const social = {
    ...DEFAULT_SOCIAL_MEDIA,
    ...(settings.socialMedia || {}),
    ...(socialOverride || {}),
  };

  const cards = SOCIAL_CARD_SPECS
    .filter((spec) => social[spec.enabledKey] !== false)
    .map((spec) => ({
      ...spec,
      handle: social[spec.handleKey] || '',
      tagline: social[spec.taglineKey] || '',
      qrSrc: social[spec.qrSrcKey] || '',
      url: (social[spec.urlKey] || '').trim(),
    }));

  return (
    <section className="social-media-stage">
      <div className="social-stage-head">
        {social.eyebrow?.trim() && (
          <p className="social-stage-eyebrow">{social.eyebrow}</p>
        )}
        <h2 className="social-stage-title">{social.heading || 'Follow TNT Trivia'}</h2>
      </div>

      {cards.length === 0 ? (
        <div className="social-empty-notice">
          <p>No social cards are enabled. Turn on at least one card in Game Settings.</p>
        </div>
      ) : (
        <div
          className="social-cards-grid"
          data-count={cards.length}
          style={{ '--social-cols': Math.max(1, cards.length) }}
        >
          {cards.map((card, index) => (
            <motion.article
              key={card.id}
              className={`social-spotlight-card social-card--${card.id}`}
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.42, delay: index * 0.1, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="social-card-head">
                <span className="social-platform-icon">{card.icon}</span>
                <div className="social-platform-meta">
                  <h3>{card.platform}</h3>
                  <span>{card.badge}</span>
                </div>
              </div>

              <div className="social-qr-slot">
                <div className="social-qr-stage">
                  <span className="social-qr-corner tl" aria-hidden="true" />
                  <span className="social-qr-corner tr" aria-hidden="true" />
                  <span className="social-qr-corner bl" aria-hidden="true" />
                  <span className="social-qr-corner br" aria-hidden="true" />
                  <div className="social-qr-frame">
                    {card.url ? (
                      <QRCodeSVG
                        value={card.url}
                        size={256}
                        level="M"
                        bgColor="#ffffff"
                        fgColor="#0b0f17"
                        style={{ width: '100%', height: '100%', display: 'block' }}
                      />
                    ) : (
                      <img
                        className="social-qr-img"
                        src={card.qrSrc}
                        alt={`Scan to connect on ${card.platform}${card.handle ? ` (${card.handle})` : ''}`}
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="social-card-footer">
                {card.handle.trim() && <p className="social-card-handle">{card.handle}</p>}
                {card.tagline.trim() && <p className="social-card-tagline">{card.tagline}</p>}
              </div>
            </motion.article>
          ))}
        </div>
      )}

      {social.footerText?.trim() && (
        <div className="social-stage-footer">
          <span aria-hidden="true">📷</span>
          <span>{social.footerText}</span>
        </div>
      )}
    </section>
  );
}

export function EndGameWinners({ teams }) {
  const { settings } = useSettings();
  const social = { ...DEFAULT_SOCIAL_MEDIA, ...(settings.socialMedia || {}) };
  const [winner, secondPlace, thirdPlace] = teams;
  const [windowSize, setWindowSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [showConfetti, setShowConfetti] = useState(false);
  const [revealStep, setRevealStep] = useState(0); // 0 = none, 1 = 3rd, 2 = 2nd, 3 = winner

  useEffect(() => {
    function handleResize() {
      setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    }
    window.addEventListener('resize', handleResize);

    const timers = [
      setTimeout(() => setRevealStep(1), 1000),
      setTimeout(() => setRevealStep(2), 3000),
      setTimeout(() => {
        setRevealStep(3);
        setShowConfetti(true);
      }, 6000),
      setTimeout(() => setShowConfetti(false), 14000),
    ];

    return () => {
      window.removeEventListener('resize', handleResize);
      timers.forEach(clearTimeout);
    };
  }, []);

  const championRevealed = revealStep >= 3;
  const secondRevealed = revealStep >= 2;
  const thirdRevealed = revealStep >= 1;
  const venmoUrl = (social.venmoUrl || '').trim();
  const venmoQrSrc = social.venmoQrSrc || VENMO_QR_SRC;
  const venmoHandle = social.venmoHandle || '@doncarlo33';
  const socialHandles = [social.facebookHandle, social.instagramHandle].filter(Boolean).join(' • ');

  return (
    <>
      <Confetti
        width={windowSize.width}
        height={windowSize.height}
        numberOfPieces={showConfetti ? 320 : 0}
        recycle={false}
        colors={['#ffbe56', '#c6532b', '#ff6b35', '#ffd700', '#ff4444', '#ffffff']}
      />

      <section className="broadcast-stage end-game-stage">
        <div className="firework-ring" aria-hidden="true" style={{ opacity: championRevealed ? 1 : 0 }}>
          {Array.from({ length: 10 }).map((_, index) => (
            <span key={index} />
          ))}
        </div>

        <div className="broadcast-stage-head">
          <p className="broadcast-stage-eyebrow">
            {championRevealed ? '🏆 Official Final Results' : 'Drumroll Please...'}
          </p>
          <h2 className="broadcast-stage-title">
            {championRevealed ? "Tonight's Champions!" : 'Final Podium'}
          </h2>
        </div>

        <div className="endgame-podium-layout">
          {winner ? (
            <motion.article
              className={`endgame-champion-card${championRevealed ? ' is-revealed' : ' is-pending'}`}
              animate={championRevealed ? { scale: [0.92, 1.03, 1], opacity: 1 } : { scale: 0.98, opacity: 0.72 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            >
              <span className="endgame-rank-pill gold">
                {championRevealed ? '👑 1st Place Champion' : '🔒 1st Place'}
              </span>
              {championRevealed ? (
                <>
                  <strong className="endgame-champion-name">{winner.name}</strong>
                  <div className="endgame-champion-score">
                    <AnimatedNumber value={winner.total} />
                    <span>PTS</span>
                  </div>
                </>
              ) : (
                <p className="endgame-suspense-copy">
                  {secondRevealed ? 'And tonight’s winner is...' : 'Counting the final wagers...'}
                </p>
              )}
            </motion.article>
          ) : (
            <div className="endgame-champion-card is-revealed">
              <p className="end-game-empty">No teams yet.</p>
            </div>
          )}

          {(secondPlace || thirdPlace) && (
            <div className="endgame-runners-grid">
              {secondPlace && (
                <motion.article
                  className={`endgame-runner-card silver${secondRevealed ? ' is-revealed' : ' is-pending'}`}
                  animate={secondRevealed ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0.45, y: 10, scale: 0.97 }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                >
                  <span className="endgame-rank-pill silver">🥈 2nd Place</span>
                  {secondRevealed ? (
                    <>
                      <strong className="endgame-runner-name">{secondPlace.name}</strong>
                      <span className="endgame-runner-score">{secondPlace.total} pts</span>
                    </>
                  ) : (
                    <span className="endgame-runner-pending">Up next...</span>
                  )}
                </motion.article>
              )}

              {thirdPlace && (
                <motion.article
                  className={`endgame-runner-card bronze${thirdRevealed ? ' is-revealed' : ' is-pending'}`}
                  animate={thirdRevealed ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0.45, y: 10, scale: 0.97 }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                >
                  <span className="endgame-rank-pill bronze">🥉 3rd Place</span>
                  {thirdRevealed ? (
                    <>
                      <strong className="endgame-runner-name">{thirdPlace.name}</strong>
                      <span className="endgame-runner-score">{thirdPlace.total} pts</span>
                    </>
                  ) : (
                    <span className="endgame-runner-pending">Standing by...</span>
                  )}
                </motion.article>
              )}
            </div>
          )}
        </div>

        <div className="broadcast-stage-footer">
          <span aria-hidden="true">🎉</span>
          <span>
            Thanks for playing TNT Trivia!{socialHandles ? ` • Follow ${socialHandles}` : ''}
          </span>
        </div>
      </section>

      <aside className="endgame-tip-sidebar">
        <div className="endgame-tip-head">
          <span className="endgame-tip-badge">Tip Your Host</span>
          <h3>Venmo</h3>
        </div>
        <div className="endgame-tip-qr-slot">
          <div className="social-qr-stage endgame-tip-qr-stage">
            <span className="social-qr-corner tl" aria-hidden="true" />
            <span className="social-qr-corner tr" aria-hidden="true" />
            <span className="social-qr-corner bl" aria-hidden="true" />
            <span className="social-qr-corner br" aria-hidden="true" />
            <div className="social-qr-frame">
              {venmoUrl ? (
                <QRCodeSVG
                  value={venmoUrl}
                  size={256}
                  level="M"
                  bgColor="#ffffff"
                  fgColor="#0b0f17"
                  style={{ width: '100%', height: '100%', display: 'block' }}
                />
              ) : (
                <img
                  className="social-qr-img"
                  src={venmoQrSrc}
                  alt={`Venmo QR code for trivia host tips (${venmoHandle})`}
                />
              )}
            </div>
          </div>
        </div>
        <div className="endgame-tip-footer">
          <p className="endgame-tip-handle">{venmoHandle}</p>
          <p className="endgame-tip-copy">Enjoyed tonight&apos;s trivia? Scan to tip your host!</p>
        </div>
      </aside>
    </>
  );
}

export function HostTipCard({ text = "Enjoyed the trivia? Feel free to tip your trivia host!" }) {
  return (
    <aside className="host-tip-card">
      <p>{text}</p>
      <img src={VENMO_QR_SRC} alt="Venmo QR code for trivia host tips" />
    </aside>
  );
}

const RECAP_RANK_MEDALS = ['🥇', '🥈', '🥉'];

export function PostGameRecap({ teams }) {
  const { settings } = useSettings();
  const social = { ...DEFAULT_SOCIAL_MEDIA, ...(settings.socialMedia || {}) };
  const recap = getPostGameRecap(teams);
  const topTeams = teams.slice(0, 5);
  const maxScore = Math.max(1, ...topTeams.map((t) => Math.max(0, t.total || 0)));
  const socialHandles = [social.facebookHandle, social.instagramHandle].filter(Boolean).join(' • ');

  const highlightStats = [
    { id: 'race', icon: '🏁', label: 'Closest Race', value: recap.closestRace },
    { id: 'round', icon: '🔥', label: 'Best Round', value: recap.bestRoundLabel },
    { id: 'swing', icon: '⚡', label: 'Final Swing', value: recap.finalSwingLabel },
  ];

  return (
    <section className="broadcast-stage recap-stage">
      <div className="broadcast-stage-head">
        <p className="broadcast-stage-eyebrow">Post-Game Recap</p>
        <h2 className="broadcast-stage-title">Game Highlights</h2>
      </div>

      <div className="recap-broadcast-body">
        <div className="recap-highlights-col">
          <motion.article
            className="recap-champion-spotlight"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="endgame-rank-pill gold">👑 Tonight&apos;s Champion</span>
            <strong className="recap-champion-name">{recap.winner?.name || 'No teams yet'}</strong>
            <div className="recap-champion-score">
              <AnimatedNumber value={recap.winner ? recap.winner.total : 0} />
              <span>PTS</span>
            </div>
          </motion.article>

          <div className="recap-stats-stack">
            {highlightStats.map((stat, index) => (
              <motion.article
                key={stat.id}
                className="recap-stat-card"
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.36, delay: 0.08 + index * 0.07, ease: [0.22, 1, 0.36, 1] }}
              >
                <span className="recap-stat-icon" aria-hidden="true">{stat.icon}</span>
                <div className="recap-stat-copy">
                  <span className="recap-stat-label">{stat.label}</span>
                  <strong className="recap-stat-value">{stat.value}</strong>
                </div>
              </motion.article>
            ))}
          </div>
        </div>

        <div className="recap-standings-panel">
          <div className="recap-standings-head">
            <h3>Final Top 5</h3>
            <span className="recap-team-count">{teams.length} {teams.length === 1 ? 'Team' : 'Teams'}</span>
          </div>

          {topTeams.length === 0 ? (
            <div className="social-empty-notice">
              <p>No team scores recorded yet.</p>
            </div>
          ) : (
            <div className="recap-standings-list">
              {topTeams.map((team, index) => {
                const pct = Math.max(6, Math.min(100, Math.round((Math.max(0, team.total || 0) / maxScore) * 100)));
                const tierClass = index === 0 ? ' is-gold' : index === 1 ? ' is-silver' : index === 2 ? ' is-bronze' : '';
                return (
                  <motion.div
                    className={`recap-standing-row${tierClass}`}
                    key={team.id}
                    initial={{ opacity: 0, x: 18 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.36, delay: 0.08 + index * 0.06, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <span className="recap-standing-rank">
                      {RECAP_RANK_MEDALS[index] || `#${index + 1}`}
                    </span>
                    <div className="recap-standing-main">
                      <strong className="recap-standing-name">{team.name}</strong>
                      <div className="recap-standing-bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <b className="recap-standing-score">{team.total}</b>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="broadcast-stage-footer">
        <span aria-hidden="true">🎉</span>
        <span>
          Thanks for playing TNT Trivia!{socialHandles ? ` • Follow ${socialHandles}` : ''}
        </span>
      </div>
    </section>
  );
}



function ScrambledText({ text, delay = 0 }) {
  const [display, setDisplay] = useState(text.replace(/[A-Za-z0-9]/g, '-'));
  
  useEffect(() => {
    let timeoutId;
    let intervalId;
    
    timeoutId = setTimeout(() => {
      let iteration = 0;
      const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()";
      
      intervalId = setInterval(() => {
        setDisplay(prev => prev.split('').map((char, index) => {
          if (index < iteration) {
            return text[index];
          }
          if (text[index] === ' ') return ' ';
          return chars[Math.floor(Math.random() * chars.length)];
        }).join(''));
        
        if (iteration >= text.length) {
          clearInterval(intervalId);
        }
        
        iteration += 1/3;
      }, 30);
    }, delay);
    
    return () => {
      clearTimeout(timeoutId);
      clearInterval(intervalId);
    };
  }, [text, delay]);

  return <span>{display}</span>;
}

export function FinalCategoriesView({ questions }) {
  return (
    <section
      className="final-instructions-card"
      style={{
        maxWidth: '1280px',
        width: '92%',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
      }}
    >
      <p className="section-label" style={{ fontSize: '1.4rem', letterSpacing: '4px', opacity: 0.8 }}>Final Round</p>
      <h2 style={{ fontSize: '3.5rem', marginBottom: '20px', textShadow: '0 4px 12px rgba(0,0,0,0.5)' }}>Categories</h2>
      
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: questions.length > 1 ? '1fr 1fr' : '1fr', 
        gap: '40px', 
        marginTop: '32px', 
        width: '100%',
        alignItems: 'stretch',
      }}>
        {questions.map((q, i) => (
          <div key={q.id || i} className="panel" style={{ 
            padding: '56px 40px', 
            minHeight: '300px',
            textAlign: 'center', 
            display: 'flex', 
            flexDirection: 'column', 
            alignItems: 'center',
            justifyContent: 'center',
            gap: '24px', 
            background: 'linear-gradient(145deg, rgba(198, 83, 43, 0.3) 0%, rgba(20, 30, 48, 0.9) 100%)', 
            border: '2px solid var(--accent-strong)',
            boxShadow: '0 20px 50px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(255,244,220,0.1), 0 0 30px rgba(198, 83, 43, 0.4)',
            borderRadius: '24px'
          }}>
            <span className="mini-label" style={{ fontSize: '1.2rem', color: 'var(--accent-strong)' }}>Question {i + 1}</span>
            <h3 style={{ 
              fontSize: 'clamp(2rem, 4.2vw, 3.4rem)', 
              margin: 0, 
              color: '#ffffff',
              fontWeight: 800,
              lineHeight: 1.2,
              textShadow: '0 4px 16px rgba(0,0,0,0.6)'
            }}><ScrambledText text={q.title} delay={i * 1000 + 500} /></h3>
          </div>
        ))}
      </div>
    </section>
  );
}

export function PlayerJoinQR({ roomId, compact = false }) {
  const { settings } = useSettings();
  if (!roomId) return null;
  
  const url = new URL(window.location.href);
  
  if (settings.hostIpOverride) {
    url.hostname = settings.hostIpOverride;
  }
  
  url.searchParams.set('screen', 'player');
  url.searchParams.set('room', roomId);
  const joinUrl = url.toString();

  const isLocalhost = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && !settings.hostIpOverride;

  if (compact) {
    return (
      <div className="intro-qr-card">
        <span className="intro-qr-eyebrow">PLAY ON YOUR PHONE</span>
        <h3 className="intro-qr-title">Scan to Join</h3>
        <div className="intro-qr-frame">
          <QRCodeSVG value={joinUrl} size={172} />
        </div>
        <div className="intro-qr-room">
          <span>ROOM</span>
          <strong>{roomId}</strong>
        </div>
        {isLocalhost && (
          <p className="intro-qr-warning">
            Localhost QR — set Network IP in Settings for phones
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="player-join-qr" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', background: 'var(--panel-bg)', padding: '30px', borderRadius: '16px', border: '2px solid var(--accent-strong)', boxShadow: '0 10px 40px rgba(0,0,0,0.5)' }}>
      <h3 style={{ margin: '0 0 20px 0', fontSize: '1.8rem', color: '#fff' }}>Scan to Join Game</h3>
      <div style={{ background: '#fff', padding: '16px', borderRadius: '12px' }}>
        <QRCodeSVG value={joinUrl} size={250} />
      </div>
      <p style={{ marginTop: '20px', fontSize: '1.2rem', color: 'var(--text-muted)' }}>Room ID: <strong style={{ color: '#fff', letterSpacing: '2px' }}>{roomId}</strong></p>
      {isLocalhost && (
        <div style={{ marginTop: '20px', padding: '12px', background: 'rgba(255, 68, 68, 0.1)', border: '1px solid #ff4444', borderRadius: '8px', maxWidth: '300px', textAlign: 'center' }}>
          <p style={{ color: '#ff4444', fontSize: '0.9rem', margin: 0, lineHeight: '1.4' }}>
            <strong>Warning:</strong> You are accessing the game via localhost. 
            Phones cannot connect to this QR code. 
            Please open the game using your computer's <strong>Network IP address</strong> instead.
          </p>
        </div>
      )}
    </div>
  );
}

export function HalftimeStatsBar({ teams, categories }) {
  const stats = getHalftimeStats(teams, categories);

  return (
    <div className="halftime-stats-bar">
      <div className="halftime-stat-pill">
        <span>Leader Margin</span>
        <strong>{stats.leaderMargin}</strong>
      </div>
      <div className="halftime-stat-pill">
        <span>Best Round</span>
        <strong>{stats.bestRound}</strong>
      </div>
      <div className="halftime-stat-pill">
        <span>Top Booster</span>
        <strong>{stats.topBooster}</strong>
      </div>
      <div className="halftime-stat-pill">
        <span>Double Taps • {stats.cluesPlayed}/{stats.totalClues} Clues</span>
        <strong>{stats.doubleTapsRemaining}</strong>
      </div>
    </div>
  );
}

export function TieBreakerView({ tieBreaker, teams }) {
  const results = computeTieBreakerResults(tieBreaker, teams);
  const revealed = Boolean(tieBreaker?.revealResult);

  return (
    <section className="tiebreaker-stage-card">
      <div className="tiebreaker-stage-head">
        <p className="section-label">⚡ Tie-Breaker Round</p>
        {tieBreaker?.closestWithoutGoingOver && (
          <span className="jeopardy-chip" style={{ marginBottom: 0 }}>
            Closest Without Going Over
          </span>
        )}
      </div>

      <h2 className="tiebreaker-stage-prompt">
        {tieBreaker?.prompt || "Closest Numeric Guess Wins the Tie-Breaker!"}
      </h2>

      {revealed && (
        <div className="tiebreaker-target-banner">
          <span>Official Target Number</span>
          <strong>{results.target !== null ? results.target : (tieBreaker?.targetAnswer || "—")}</strong>
        </div>
      )}

      <div className="tiebreaker-team-grid">
        {results.entries.map((entry) => {
          const hasGuess = Boolean(entry.rawGuess.trim());
          return (
            <div
              key={entry.teamId}
              className={`tiebreaker-team-card${revealed && entry.isWinner ? " tiebreaker-winner-row" : ""}${revealed && entry.isOver ? " over" : ""}`}
            >
              <strong className="tiebreaker-team-name">{entry.name}</strong>
              {!revealed ? (
                <span className={`tiebreaker-status-pill ${hasGuess ? "locked" : "waiting"}`}>
                  {hasGuess ? "✓ Guess Locked In" : "Thinking..."}
                </span>
              ) : (
                <div className="tiebreaker-revealed-values">
                  <span className="tiebreaker-guess-val">{hasGuess ? entry.rawGuess : "No guess"}</span>
                  {entry.isWinner ? (
                    <span className="tiebreaker-win-badge">👑 WINNER</span>
                  ) : entry.isOver ? (
                    <span className="tiebreaker-over-badge">OVER</span>
                  ) : entry.diff !== null ? (
                    <span className="tiebreaker-diff-label">Off by {Number(entry.diff.toFixed(4))}</span>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

