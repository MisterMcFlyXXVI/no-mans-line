// Bold single-colour SVG ink icons for the touch UI (no image assets).
import type { CSSProperties, ReactElement } from 'react';

export type IconName =
  | 'barracks'
  | 'rapid'
  | 'artillery'
  | 'antitank'
  | 'strafe'
  | 'reinforce'
  | 'barrage'
  | 'upgrade'
  | 'sell'
  | 'rally'
  | 'pause'
  | 'play'
  | 'sound'
  | 'mute'
  | 'skull'
  | 'star'
  | 'tag'
  | 'cross'
  | 'supplies'
  | 'lock'
  | 'hero'
  | 'check'
  | 'manual';

const PATHS: Record<IconName, ReactElement> = {
  barracks: (
    <g>
      <path d="M6 22 C6 8 34 8 34 22 L37 23 L37 25 L3 25 L3 23 Z" />
      <path d="M11 15 Q20 9 29 15" fill="none" stroke="var(--icon-bg)" strokeWidth="1.6" />
      <ellipse cx="9" cy="32" rx="7" ry="4.2" />
      <ellipse cx="20" cy="32" rx="7" ry="4.2" />
      <ellipse cx="31" cy="32" rx="7" ry="4.2" />
      <path d="M9 29.5 V34.5 M20 29.5 V34.5 M31 29.5 V34.5" stroke="var(--icon-bg)" strokeWidth="1.2" />
    </g>
  ),
  rapid: (
    <g>
      <rect x="4" y="16" width="14" height="9" rx="1.5" />
      <rect x="17" y="18" width="21" height="4.5" />
      <rect x="22" y="16.5" width="1.8" height="7.5" fill="var(--icon-bg)" />
      <rect x="27" y="16.5" width="1.8" height="7.5" fill="var(--icon-bg)" />
      <path d="M10 25 L4 36 M10 25 L16 36 M10 25 L10 37" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
    </g>
  ),
  artillery: (
    <g>
      <path d="M17 33 L27 6 L32 8 L23 34 Z" />
      <ellipse cx="20" cy="34" rx="12" ry="3.5" />
      <path d="M26 20 L32 34" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="33" cy="4" r="2.5" />
    </g>
  ),
  antitank: (
    <g>
      <rect x="4" y="17" width="34" height="4.5" rx="1" />
      <rect x="34" y="15.5" width="5" height="7.5" />
      <path d="M10 10 L16 12 L16 27 L10 29 Z" />
      <circle cx="14" cy="31" r="5" />
      <circle cx="14" cy="31" r="2" fill="var(--icon-bg)" />
      <path d="M8 21 L1 33" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </g>
  ),
  strafe: (
    <g>
      <path d="M20 3 C23 3 23 10 23 14 L38 20 L38 23 L23 21 L22 31 L27 35 L27 37 L20 35.5 L13 37 L13 35 L18 31 L17 21 L2 23 L2 20 L17 14 C17 10 17 3 20 3 Z" />
    </g>
  ),
  reinforce: (
    <g>
      <path d="M4 16 C4 4 36 4 36 16 C31 13 27 13 20 16 C13 13 9 13 4 16 Z" />
      <path d="M5 16 L20 27 M35 16 L20 27 M20 16 L20 27" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="20" cy="29" r="3.2" />
      <path d="M17 32 h6 l1 6 h-8 Z" />
    </g>
  ),
  barrage: (
    <g>
      <path d="M8 4 l4 0 l0 10 l-2 3 l-2 -3 Z" />
      <path d="M18 2 l4 0 l0 10 l-2 3 l-2 -3 Z" />
      <path d="M28 4 l4 0 l0 10 l-2 3 l-2 -3 Z" />
      <path d="M20 21 L23 27 L30 24 L26 30 L34 33 L25 33 L24 39 L20 34 L16 39 L15 33 L6 33 L14 30 L10 24 L17 27 Z" />
    </g>
  ),
  upgrade: (
    <g>
      <path d="M6 22 L20 10 L34 22 L34 28 L20 16 L6 28 Z" />
      <path d="M6 33 L20 21 L34 33 L34 38 L20 27 L6 38 Z" />
    </g>
  ),
  sell: (
    <g>
      <circle cx="20" cy="20" r="15" />
      <text x="20" y="27" textAnchor="middle" fontSize="20" fontWeight="900" fill="var(--icon-bg)" fontFamily="Impact, 'Arial Black', sans-serif">$</text>
    </g>
  ),
  rally: (
    <g>
      <rect x="9" y="4" width="3" height="32" />
      <path d="M12 5 L34 11 L12 19 Z" />
      <ellipse cx="11" cy="36" rx="8" ry="2.5" />
    </g>
  ),
  pause: (
    <g>
      <rect x="9" y="7" width="8" height="26" rx="1" />
      <rect x="23" y="7" width="8" height="26" rx="1" />
    </g>
  ),
  play: <path d="M11 6 L33 20 L11 34 Z" />,
  sound: (
    <g>
      <path d="M5 15 H12 L21 7 V33 L12 25 H5 Z" />
      <path d="M26 13 Q31 20 26 27 M30 9 Q38 20 30 31" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </g>
  ),
  mute: (
    <g>
      <path d="M5 15 H12 L21 7 V33 L12 25 H5 Z" />
      <path d="M26 14 L36 26 M36 14 L26 26" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
    </g>
  ),
  skull: (
    <g>
      <path d="M20 4 C10 4 5 11 5 18 C5 24 9 27 11 28 L11 34 L29 34 L29 28 C31 27 35 24 35 18 C35 11 30 4 20 4 Z" />
      <circle cx="14" cy="18" r="4.4" fill="var(--icon-bg)" />
      <circle cx="26" cy="18" r="4.4" fill="var(--icon-bg)" />
      <path d="M20 22 L17.5 27 H22.5 Z" fill="var(--icon-bg)" />
      <path d="M16 30 V34 M20 30 V34 M24 30 V34" stroke="var(--icon-bg)" strokeWidth="1.6" />
    </g>
  ),
  star: <path d="M20 3 L24.7 15 L37.5 15.5 L27.5 23.5 L31 36 L20 28.7 L9 36 L12.5 23.5 L2.5 15.5 L15.3 15 Z" />,
  tag: (
    <g>
      <path d="M12 6 H26 C30 6 32 8 32 12 V20 L29 23 V30 C29 34 27 36 23 36 H12 C9 36 8 34 8 31 V11 C8 8 9 6 12 6 Z" />
      <circle cx="13" cy="11" r="2" fill="var(--icon-bg)" />
      <rect x="12" y="17" width="13" height="2.2" fill="var(--icon-bg)" />
      <rect x="12" y="22" width="10" height="2.2" fill="var(--icon-bg)" />
      <rect x="12" y="27" width="12" height="2.2" fill="var(--icon-bg)" />
      <path d="M13 9 Q4 4 6 1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="1.6 1.4" />
    </g>
  ),
  cross: (
    <g>
      <path d="M16 3 H24 L23 15 L35 14 V22 L23 21 L24 37 H16 L17 21 L5 22 V14 L17 15 Z" />
      <path d="M18.5 7 H21.5 L21 17 L31 17 V19.5 L21 19.5 L21.5 33 H18.5 L19 19.5 L9 19.5 V17 L19 17 Z" fill="var(--icon-bg)" />
    </g>
  ),
  supplies: (
    <g>
      <rect x="5" y="14" width="30" height="21" rx="2" />
      <rect x="5" y="9" width="30" height="7" rx="1.5" />
      <rect x="17" y="9" width="6" height="26" fill="var(--icon-bg)" />
      <rect x="18.5" y="9" width="3" height="26" />
    </g>
  ),
  lock: (
    <g>
      <rect x="8" y="18" width="24" height="18" rx="2" />
      <path d="M13 18 V12 C13 4 27 4 27 12 V18" fill="none" stroke="currentColor" strokeWidth="4" />
    </g>
  ),
  hero: (
    <g>
      <path d="M8 17 C8 5 32 5 32 17 L34 18 L6 18 Z" />
      <circle cx="20" cy="22" r="6.5" />
      <path d="M6 38 C6 29 13 27 20 27 C27 27 34 29 34 38 Z" />
    </g>
  ),
  check: <path d="M5 21 L11 15 L17 21 L31 7 L37 13 L17 33 Z" />,
  manual: (
    <g>
      <path d="M8 5 H31 C33 5 34 6 34 8 V35 H11 C9 35 8 34 8 32 Z" />
      <rect x="5" y="9" width="5" height="3" rx="1" />
      <rect x="5" y="18" width="5" height="3" rx="1" />
      <rect x="5" y="27" width="5" height="3" rx="1" />
      <rect x="15" y="10" width="14" height="8" fill="var(--icon-bg)" />
      <path d="M17 14 H27" stroke="currentColor" strokeWidth="1.6" />
      <rect x="15" y="22" width="14" height="2.2" fill="var(--icon-bg)" />
      <rect x="15" y="27" width="10" height="2.2" fill="var(--icon-bg)" />
    </g>
  ),
};

export function InkIcon({ name, size = 28, style, className }: { name: IconName; size?: number; style?: CSSProperties; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="currentColor"
      aria-hidden="true"
      style={style}
    >
      {PATHS[name]}
    </svg>
  );
}
