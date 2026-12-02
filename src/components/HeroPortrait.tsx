// ─────────────────────────────────────────────────────────────────────────────
// Shared hero portrait: the same hand-inked figure the battlefield draws,
// rendered into a small canvas for the HUD slot and the War Room roster.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useRef } from 'react';
import { heroById } from '../data/heroes';
import { drawHeroIcon } from '../renderer/sprites';
import type { HeroId } from '../types/game';

interface Props {
  id: HeroId;
  level: number;
  width?: number;
  height?: number;
  className?: string;
}

export function HeroPortrait({ id, level, width = 72, height = 76, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const def = heroById(id);
    if (!canvas || !def) return;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHeroIcon(ctx, def, level, width, height, 1.4);
  }, [id, level, width, height]);

  return <canvas ref={ref} className={`hero-portrait-canvas ${className ?? ''}`} style={{ width, height }} aria-hidden="true" />;
}
