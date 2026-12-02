// Portrait-mode briefing overlay asking the player to rotate to landscape.
import { useEffect, useState } from 'react';

function isPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}

export function OrientationGuard() {
  const [portrait, setPortrait] = useState(isPortrait);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('nml-rotate-dismissed') === '1');

  useEffect(() => {
    const update = () => setPortrait(isPortrait());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  if (!portrait || dismissed) return null;

  return (
    <div className="rotate-guard" role="dialog" aria-modal="true" aria-label="Rotate your device">
      <div className="rotate-card">
        <div className="stamp stamp-crimson">URGENT</div>
        <div className="rotate-kicker">TACTICAL BRIEFING · ORDER No. 1</div>
        <svg className="rotate-phone" viewBox="0 0 120 120" aria-hidden="true">
          <g className="rotate-phone-body">
            <rect x="38" y="14" width="44" height="86" rx="7" fill="#E6DEC8" stroke="#141413" strokeWidth="5" />
            <rect x="45" y="24" width="30" height="62" fill="#4A5440" stroke="#141413" strokeWidth="2.5" />
            <circle cx="60" cy="93" r="3" fill="#141413" />
          </g>
          <path d="M 18 70 A 44 44 0 0 1 40 22" fill="none" stroke="#C83228" strokeWidth="6" strokeLinecap="round" />
          <path d="M 34 14 L 44 22 L 32 28 Z" fill="#C83228" />
        </svg>
        <h2>Rotate to Landscape</h2>
        <p>The front runs east to west, soldier. Turn your device sideways to take command of the line.</p>
        <button
          className="ink-btn"
          onClick={() => {
            sessionStorage.setItem('nml-rotate-dismissed', '1');
            setDismissed(true);
          }}
        >
          Continue Anyway
        </button>
      </div>
    </div>
  );
}
