// ─────────────────────────────────────────────────────────────────────────────
// BattleScreen — hosts the canvas, runs the fixed-timestep loop (60 Hz logic,
// rAF render), routes touch input and overlays the React HUD / radial menu.
// The simulation and renderer live in refs; React only sees a 10 Hz snapshot.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sound } from '../audio/SoundEngine';
import { ENEMIES, FACTIONS, SQUADS, TECH } from '../data/factions';
import { FIXED_DT, Simulation } from '../engine/Simulation';
import { awardHeroXp, heroXp, loadSave, markSeen, recordStageClear, saveCheckpoint, selectedHero, stageRecord, updateSave } from '../game/persistence';
import {
  GraphicNovelRenderer,
  type Layout,
  type RenderUi,
  computeLayout,
  toWorld,
} from '../renderer/GraphicNovelRenderer';
import type { BattleCheckpoint, ChallengeMode, StageDef, TowerArchetype } from '../types/game';
import { BattleHUD, BunkerIntel, type ForkArrow, type HudState } from './BattleHUD';
import { FieldManualModal } from './FieldManualModal';
import { InkIcon } from './InkIcon';
import { HAND } from '../renderer/ink';
import { RadialMenu, type Selection } from './RadialMenu';

interface Props {
  stage: StageDef;
  /** Heroic / Iron order the player selected in the War Room. */
  challenge: ChallengeMode | null;
  resume: BattleCheckpoint | null;
  onExit: () => void;
}

type EndState = { result: 'victory' | 'defeat'; stars: number; lives: number } | null;

function snapshot(sim: Simulation): HudState {
  const h = sim.hero;
  return {
    hero: h
      ? {
          id: h.def.id,
          // HUD plate: drop the callsign nickname so the name fits the slot.
          name: h.def.name.replace(/\s*[“\"].*?[”\"]\s*/, ' ').trim(),
          level: h.level,
          hp: h.hp,
          maxHp: h.maxHp,
          alive: h.alive,
          respawn: h.respawnTimer,
          abilityName: h.def.ability.name,
          abilityShort: h.def.ability.short,
          abilityCd: h.abilityCd,
          abilityMax: h.def.ability.cooldown,
          abilityRank: h.abilityRank,
          skills: h.def.skills.map((s, i) => ({ name: s.name, rank: h.ranks[i], kind: s.kind.startsWith('auto') ? 'auto' as const : 'passive' as const })),
        }
      : undefined,
    lives: sim.lives,
    gold: sim.gold,
    wave: sim.displayWave,
    totalWaves: sim.totalWaves,
    launched: sim.wave.launched,
    waveReady: sim.wave.ready,
    countdown: sim.wave.countdown,
    countdownMax: sim.wave.countdownMax,
    abilities: sim.abilities.map((a) => ({
      name: a.def.name,
      shortName: a.def.shortName,
      kind: a.def.kind,
      cooldown: a.cooldown,
      max: a.def.cooldown,
    })),
    over: sim.isOver(),
    attack:
      sim.mode === 'attack' && sim.stage.attack
        ? {
            points: sim.points,
            target: sim.stage.attack.target,
            timer: sim.timer,
            timeLimit: sim.stage.attack.timeLimit,
            income: sim.stage.attack.income,
            route: sim.route,
            routeLabels: sim.stage.attack.fork.labels,
            holding: !!sim.flare,
            squads: SQUADS.map((q, i) => ({
              name: q.name, short: q.short, archetype: q.archetype, cost: q.cost, cooldown: sim.squadCd[i], max: q.cooldown,
              ready: sim.canDeploy(i), locked: sim.squadLocked(i),
            })),
            tech: TECH.map((t) => ({ ...t, owned: sim.tech.has(t.id), affordable: sim.canBuyTech(t.id) })),
          }
        : undefined,
  };
}

/** Painted arrow positions a little way down each branch from the fork. */
function forkArrows(sim: Simulation): ForkArrow[] {
  const fork = sim.stage.attack?.fork;
  if (!fork) return [];
  return sim.paths.slice(0, 2).map((path) => {
    const n = path.nearest(fork);
    const s = path.sample(n.d + 58);
    return { x: s.x, y: s.y, angle: s.angle };
  });
}

export function BattleScreen({ stage, challenge, resume, onExit }: Props) {
  const faction = stage.faction;
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Simulation | null>(null);
  const rendererRef = useRef<GraphicNovelRenderer | null>(null);
  const uiRef = useRef<RenderUi>({ selectedTowerId: -1, selectedPad: -1, previewArchetype: null, rallyTowerId: -1, abilityTargeting: -1, heroSelected: true, heroTargeting: false, pointer: null });
  const bankedRef = useRef(0);
  const pausedRef = useRef(false);
  const speedRef = useRef(1);

  const [layout, setLayout] = useState<Layout>(() => computeLayout(window.innerWidth, window.innerHeight, window.devicePixelRatio));
  const [hud, setHud] = useState<HudState | null>(null);
  const [selection, setSelection] = useState<Selection>({ kind: 'none' });
  const [preview, setPreview] = useState<TowerArchetype | null>(null);
  const [sellConfirm, setSellConfirm] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [rallyTower, setRallyTower] = useState(-1);
  const [targeting, setTargeting] = useState(-1);
  const [heroSelected, setHeroSelected] = useState(true);
  const [heroAim, setHeroAim] = useState(false);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(sound.muted);
  const [banner, setBanner] = useState<{ key: number; title: string; sub: string } | null>(null);
  const [end, setEnd] = useState<EndState>(null);
  const [runId, setRunId] = useState(0);
  const [manual, setManual] = useState(false);
  const [boil, setBoil] = useState(HAND.boilOn);
  const [intel, setIntel] = useState<{ key: number; name: string } | null>(null);
  const [flareTargeting, setFlareTargeting] = useState(false);
  const [techOpen, setTechOpen] = useState(false);
  const [arrows, setArrows] = useState<ForkArrow[]>([]);
  const attackMode = stage.mode === 'attack';

  // Keep render-facing UI state in a ref (read every frame without re-rendering).
  uiRef.current.selectedPad = selection.kind === 'pad' ? selection.pad : -1;
  uiRef.current.selectedTowerId = selection.kind === 'tower' ? selection.towerId : -1;
  uiRef.current.previewArchetype = selection.kind === 'pad' ? preview : null;
  uiRef.current.rallyTowerId = rallyTower;
  uiRef.current.abilityTargeting = targeting;
  uiRef.current.heroSelected = heroSelected;
  uiRef.current.heroTargeting = heroAim;
  uiRef.current.flareTargeting = flareTargeting;
  pausedRef.current = paused || !!end || manual;
  speedRef.current = speed;

  useEffect(() => sound.onMuteChange(setMuted), []);

  const clearSelection = useCallback(() => {
    setSelection({ kind: 'none' });
    setPreview(null);
    setSellConfirm(false);
    setPick(null);
  }, []);

  /** Bank combat XP earned by the hero so far (safe to call repeatedly). */
  const bankHeroXp = useCallback(
    (sim: Simulation) => {
      const h = sim.hero;
      if (!h) return;
      const delta = Math.max(0, Math.round(h.earnedXp - bankedRef.current));
      if (delta <= 0) return;
      awardHeroXp(faction, h.def.id, delta);
      bankedRef.current += delta;
    },
    [faction],
  );

  /** Persist the most recent safe checkpoint (between waves only). */
  const saveNow = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    // Bank hero XP even in attack mode / on defeat: combat progress is meta.
    bankHeroXp(sim);
    if (sim.isOver() || sim.mode === 'attack') return;
    const between = sim.wave.spawners.length === 0 && sim.enemies.length === 0;
    if (between) saveCheckpoint(sim.checkpoint());
  }, [bankHeroXp]);

  // ── Create simulation + renderer (and recreate on restart) ────────────────
  useLayoutEffect(() => {
    const canvas = canvasRef.current!;
    bankedRef.current = 0;
    const heroId = selectedHero(faction);
    const sim = new Simulation(stage, runId === 0 ? resume : null, {
      hero: { id: heroId, xp: heroXp(faction, heroId) },
      onCheckpoint: (cp) => {
        bankHeroXp(sim);
        if (sim.status === 'victory') saveCheckpoint(null);
        else saveCheckpoint(cp);
      },
    });
    simRef.current = sim;
    setArrows(forkArrows(sim));
    setFlareTargeting(false);
    setTechOpen(false);
    if (import.meta.env.DEV) (window as unknown as { __nml?: Simulation }).__nml = sim;
    if (!rendererRef.current) rendererRef.current = new GraphicNovelRenderer(canvas, sim);
    else rendererRef.current.setSimulation(sim);
    if (import.meta.env.DEV) (window as unknown as { __nmlr?: GraphicNovelRenderer }).__nmlr = rendererRef.current;
    const host = hostRef.current!;
    const l = computeLayout(host.clientWidth || window.innerWidth, host.clientHeight || window.innerHeight, window.devicePixelRatio);
    rendererRef.current.resize(l);
    setLayout(l);
    setHud(snapshot(sim));
    setEnd(null);
    setPaused(false);
    clearSelection();
    setRallyTower(-1);
    setTargeting(-1);
    setHeroAim(false);
    setHeroSelected(true);
    setBanner({
      key: Date.now(),
      title: stage.name.toUpperCase(),
      sub:
        stage.mode === 'attack'
          ? `OBJECTIVE: ${stage.attack?.target} breakthrough points in ${Math.floor((stage.attack?.timeLimit ?? 0) / 60)}:${String(Math.floor((stage.attack?.timeLimit ?? 0) % 60)).padStart(2, '0')}. Deploy squads below.`
          : resume && runId === 0
            ? `Resuming before wave ${resume.nextWave + 1}`
            : stage.subtitle,
    });
  }, [runId, stage, faction, challenge, resume, clearSelection]);

  // ── Resize handling ───────────────────────────────────────────────────────
  useEffect(() => {
    const host = hostRef.current!;
    const apply = () => {
      const l = computeLayout(host.clientWidth, host.clientHeight, window.devicePixelRatio);
      rendererRef.current?.resize(l);
      setLayout(l);
    };
    const ro = new ResizeObserver(apply);
    ro.observe(host);
    window.addEventListener('orientationchange', apply);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', apply);
    };
  }, []);

  // ── Main loop ─────────────────────────────────────────────────────────────
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let hudTimer = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const sim = simRef.current;
      const renderer = rendererRef.current;
      if (!sim || !renderer) return;
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (!pausedRef.current) {
        acc += dt * speedRef.current;
        let steps = 0;
        while (acc >= FIXED_DT && steps < 16) {
          sim.step(FIXED_DT);
          acc -= FIXED_DT;
          steps++;
        }
        if (steps >= 16) acc = 0;
      }
      if (sim.events.length) {
        const events = sim.events;
        sim.events = [];
        renderer.consume(events);
        sound.handleEvents(events);
        for (const e of events) {
          if (e.type === 'waveStart') {
            setBanner({
              key: now,
              title: `WAVE ${e.wave} / ${e.total}`,
              sub: e.wave === e.total ? 'Final assault — hold the line!' : `${FACTIONS[sim.enemyFaction].name} advancing`,
            });
          } else if (e.type === 'newEnemy') {
            if (markSeen([e.archetype])) setIntel({ key: now + Math.random(), name: ENEMIES[e.archetype].names[sim.enemyFaction] });
          } else if (e.type === 'victory' || e.type === 'defeat') {
            const result = e.type;
            bankHeroXp(sim);
            if (result === 'victory') recordStageClear(faction, stage.id, sim.stars, challenge);
            window.setTimeout(() => setEnd({ result, stars: sim.stars, lives: sim.lives }), 1400);
          }
        }
      }
      renderer.render(uiRef.current, pausedRef.current ? 0 : dt * speedRef.current);
      hudTimer += dt;
      if (hudTimer > 0.1) {
        hudTimer = 0;
        setHud(snapshot(sim));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ── Background / persistence ──────────────────────────────────────────────
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        setPaused(true);
        setHeroAim(false);
        saveNow();
        sound.suspend();
      } else {
        sound.resume();
      }
    };
    const onHide = () => saveNow();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      saveNow();
    };
  }, [saveNow]);

  useEffect(() => {
    if (!intel) return;
    const id = window.setTimeout(() => setIntel(null), 3200);
    return () => window.clearTimeout(id);
  }, [intel]);

  // A dead hero (or one whose ability is already spent) cannot keep aiming.
  useEffect(() => {
    if (!hud?.hero || !hud.hero.alive || hud.hero.abilityCd > 0) setHeroAim(false);
  }, [hud?.hero?.alive, hud?.hero?.abilityCd]);

  // Banner auto-hide.
  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 2600);
    return () => window.clearTimeout(id);
  }, [banner]);

  // ── Input ─────────────────────────────────────────────────────────────────
  const worldFromEvent = (e: React.PointerEvent) => {
    const rect = hostRef.current!.getBoundingClientRect();
    return toWorld(layout, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    uiRef.current.pointer = worldFromEvent(e);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    sound.unlock();
    const sim = simRef.current;
    if (!sim || sim.isOver() || paused) return;
    const p = worldFromEvent(e);
    uiRef.current.pointer = p;

    if (heroAim) {
      if (sim.useHeroAbility(p)) {
        sound.play('squelch');
        setHeroAim(false);
      } else sound.play('click');
      return;
    }
    if (sim.heroAt(p)) {
      sound.play('click');
      setHeroSelected(true);
      setHeroAim(false);
      setTargeting(-1);
      setRallyTower(-1);
      clearSelection();
      return;
    }
    if (targeting >= 0) {
      if (sim.useAbility(targeting, p)) {
        setTargeting(-1);
        sound.play('squelch');
      } else {
        sound.play('click');
      }
      return;
    }
    if (flareTargeting) {
      if (sim.setFlare(p)) {
        sound.play('squelch');
        setFlareTargeting(false);
      } else sound.play('click');
      return;
    }
    if (sim.mode === 'attack') {
      // Tap a German fortification for intel; anything else clears.
      setTechOpen(false);
      const pad = sim.padAt(p);
      const tower = pad >= 0 ? sim.towerOnPad(pad) : undefined;
      if (tower) {
        sound.play('click');
        if (selection.kind === 'tower' && selection.towerId === tower.id) {
          clearSelection();
          setHeroSelected(true);
        } else {
          setSelection({ kind: 'tower', towerId: tower.id });
          setHeroSelected(false);
        }
      } else if (heroSelected && sim.orderHero(p)) {
        sound.play('click');
      } else clearSelection();
      return;
    }
    if (rallyTower >= 0) {
      sim.setRally(rallyTower, p);
      sound.play('click');
      setRallyTower(-1);
      setSelection({ kind: 'tower', towerId: rallyTower });
      return;
    }
    const pad = sim.padAt(p);
    if (heroSelected && sim.hero?.alive && sim.heroAt(p) === false && sim.padAt(p) < 0) {
      // Tap-to-move: ground taps move the selected hero instead of clearing.
      if (sim.orderHero(p)) {
        sound.play('click');
        return;
      }
    }
    if (pad >= 0) {
      const tower = sim.towerOnPad(pad);
      sound.play('click');
      setSellConfirm(false);
      setPick(null);
      if (tower) {
        setHeroSelected(false);
        if (selection.kind === 'tower' && selection.towerId === tower.id) clearSelection();
        else {
          setSelection({ kind: 'tower', towerId: tower.id });
          setPreview(null);
        }
      } else if (selection.kind === 'pad' && selection.pad === pad) {
        clearSelection();
      } else {
        setSelection({ kind: 'pad', pad });
        setPreview(null);
        setHeroSelected(false);
      }
      return;
    }
    clearSelection();
  };

  // ── Commands ──────────────────────────────────────────────────────────────
  const sim = simRef.current;
  const refreshHud = () => simRef.current && setHud(snapshot(simRef.current));

  const onBuild = (a: TowerArchetype) => {
    if (!sim || selection.kind !== 'pad') return;
    if (sim.build(selection.pad, a)) {
      const t = sim.towerOnPad(selection.pad);
      clearSelection();
      if (t && a === 'barracks') {
        // Barracks immediately offer their rally flag context.
        setSelection({ kind: 'tower', towerId: t.id });
      }
      refreshHud();
    }
  };
  const onUpgrade = () => {
    if (!sim || selection.kind !== 'tower') return;
    if (sim.upgrade(selection.towerId)) {
      sound.play('click');
      refreshHud();
    }
  };
  const onSell = () => {
    if (!sim || selection.kind !== 'tower') return;
    if (!sellConfirm) {
      setSellConfirm(true);
      sound.play('click');
      return;
    }
    sim.sell(selection.towerId);
    clearSelection();
    refreshHud();
  };
  const onRally = () => {
    if (selection.kind !== 'tower') return;
    sound.play('squelch');
    setRallyTower(selection.towerId);
    setSelection({ kind: 'none' });
    setHeroSelected(false);
  };
  const onAbility = (slot: number) => {
    sound.unlock();
    sound.play('click');
    clearSelection();
    setRallyTower(-1);
    setHeroAim(false);
    setTargeting((t) => (t === slot ? -1 : slot));
  };
  const onHeroAbility = () => {
    sound.unlock();
    sound.play('click');
    const live = simRef.current;
    const hero = live?.hero;
    if (!live || !hero || !hero.alive || hero.abilityCd > 0) return;
    clearSelection();
    setTargeting(-1);
    setRallyTower(-1);
    // Rally is self-centred and needs no aim step.
    if (hero.def.ability.kind === 'rally') {
      if (live.useHeroAbility(hero.pos)) sound.play('upgrade');
      setHeroSelected(true);
      setHeroAim(false);
      return;
    }
    setHeroSelected(true);
    setHeroAim((v) => !v);
  };
  const onCallWave = () => {
    sound.unlock();
    simRef.current?.callNextWave();
    refreshHud();
  };
  const togglePause = () => {
    sound.unlock();
    sound.play('click');
    setPaused((v) => !v);
    clearSelection();
    setTargeting(-1);
    setHeroAim(false);
  };
  const toggleMute = () => {
    sound.unlock();
    const m = sound.toggleMute();
    updateSave((d) => {
      d.settings.muted = m;
    });
    if (!m) sound.play('click');
  };
  const toggleSpeed = () => {
    sound.unlock();
    sound.play('click');
    setSpeed((s) => (s === 1 ? 2 : 1));
  };
  const restart = () => {
    sound.play('click');
    if (simRef.current) bankHeroXp(simRef.current);
    saveCheckpoint(null);
    setRunId((r) => r + 1);
  };
  const exit = () => {
    sound.play('click');
    if (simRef.current) bankHeroXp(simRef.current);
    saveNow();
    onExit();
  };

  const f = FACTIONS[faction];
  const bestStars = stageRecord(faction, stage.id).bestStars;

  return (
    <div className={`battle faction-${faction}`} ref={hostRef}>
      <canvas
        ref={canvasRef}
        className="battle-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
      />

      {hud && sim && (
        <>
          {attackMode && selection.kind === 'tower' && sim.towerById(selection.towerId) && (
            <BunkerIntel tower={sim.towerById(selection.towerId)!} layout={layout} />
          )}
          {!attackMode && <RadialMenu
            layout={layout}
            sim={sim}
            gold={hud.gold}
            banned={stage.restrictions?.towers ?? []}
            selection={selection}
            preview={preview}
            sellConfirm={sellConfirm}
            onPreview={(a) => {
              sound.play('click');
              setPreview(a);
            }}
            onBuild={onBuild}
            onUpgrade={onUpgrade}
            onSell={onSell}
            onRally={onRally}
            pick={pick}
            onPick={(k) => {
              sound.play('click');
              setSellConfirm(false);
              setPick(k);
            }}
            onBranch={(i) => {
              if (selection.kind === 'tower' && sim.chooseBranch(selection.towerId, i)) {
                setPick(null);
                refreshHud();
              }
            }}
            onSkill={(i) => {
              if (selection.kind === 'tower' && sim.buySkill(selection.towerId, i)) refreshHud();
            }}
          />}
          <BattleHUD
            faction={faction}
            hud={hud}
            layout={layout}
            callIcons={stage.callIcons}
            speed={speed}
            muted={muted}
            targeting={targeting}
            heroSelected={heroSelected}
            heroTargeting={heroAim}
            onHeroAbility={onHeroAbility}
            onPause={togglePause}
            onMute={toggleMute}
            onSpeed={toggleSpeed}
            onAbility={onAbility}
            onCallWave={onCallWave}
            forkArrows={arrows}
            flareTargeting={flareTargeting}
            techOpen={techOpen}
            onDeploy={(i) => {
              sound.unlock();
              if (sim.deploySquad(i)) sound.play('squelch');
              else sound.play('click');
              refreshHud();
            }}
            onRoute={(r) => {
              sound.play('click');
              sim.setRoute(r);
              refreshHud();
            }}
            onFlare={() => {
              sound.play('squelch');
              setTargeting(-1);
              setHeroAim(false);
              if (sim.flare) {
                sim.setFlare(null);
                setFlareTargeting(false);
              } else setFlareTargeting((v) => !v);
              refreshHud();
            }}
            onTechToggle={() => {
              sound.play('click');
              clearSelection();
              setHeroAim(false);
              setTechOpen((v) => !v);
            }}
            onTech={(id) => {
              if (sim.buyTech(id)) sound.play('upgrade');
              refreshHud();
            }}
            onManual={() => {
              sound.play('squelch');
              clearSelection();
              setTargeting(-1);
              setHeroAim(false);
              setManual(true);
            }}
          />
        </>
      )}

      {rallyTower >= 0 && (
        <div className="target-banner">
          <span>SET RALLY POINT</span>
          <small>Tap inside the ring</small>
        </div>
      )}

      {banner && (
        <div className="wave-banner" key={banner.key}>
          <div className={`wave-banner-title ${banner.title.length > 28 ? 'is-long' : ''}`}>{banner.title}</div>
          <div className="wave-banner-sub">{banner.sub}</div>
        </div>
      )}

      {intel && (
        <button
          className="intel-toast"
          key={intel.key}
          onClick={() => {
            setIntel(null);
            setHeroAim(false);
            setManual(true);
          }}
        >
          <InkIcon name="manual" size={22} />
          <span>
            <small>NEW INTEL · FIELD MANUAL UPDATED</small>
            {intel.name}
          </span>
        </button>
      )}

      {manual && <FieldManualModal faction={attackMode ? FACTIONS[faction].enemyOf : faction} seen={loadSave().seen} onClose={() => setManual(false)} />}

      {paused && !end && (
        <div className="overlay">
          <div className="briefing-card">
            <div className="stamp stamp-crimson">PAUSED</div>
            <h2>Field Briefing</h2>
            <p className="briefing-sub">
              {f.campaign}: {f.campaignTitle} — {stage.name}
            </p>
            <div className="briefing-actions">
              <button className="ink-btn is-primary" onClick={togglePause}>
                <InkIcon name="play" size={22} /> Resume
              </button>
              <button className="ink-btn" onClick={toggleMute}>
                <InkIcon name={muted ? 'mute' : 'sound'} size={22} /> {muted ? 'Sound Off' : 'Sound On'}
              </button>
              <button
                className="ink-btn"
                onClick={() => {
                  sound.play('click');
                  HAND.boilOn = !HAND.boilOn;
                  setBoil(HAND.boilOn);
                  updateSave((d) => {
                    d.settings.boil = HAND.boilOn;
                  });
                }}
              >
                Line Boil: {boil ? 'On' : 'Off'}
              </button>
              <button className="ink-btn" onClick={restart}>
                Restart Stage
              </button>
              <button className="ink-btn" onClick={exit}>
                Retreat to HQ
              </button>
            </div>
            <p className="briefing-foot">Progress auto-saves after every cleared wave.</p>
          </div>
        </div>
      )}

      {end && (
        <div className="overlay">
          <div className={`briefing-card end-card is-${end.result}`}>
            <div className={`stamp ${end.result === 'victory' ? 'stamp-ink' : 'stamp-crimson'}`}>
              {end.result === 'victory' ? 'LINE HELD' : 'LINE BROKEN'}
            </div>
            <h2>{end.result === 'victory' ? 'Victory' : 'Defeat'}</h2>
            {challenge && (
              <div className={`end-challenge ${challenge === 'iron' ? 'is-iron' : ''}`}>
                {challenge === 'heroic' ? 'HEROIC ORDER' : 'IRON ORDER'}
              </div>
            )}
            {end.result === 'victory' ? (
              <>
                <div className="stars">
                  {[0, 1, 2].map((i) => (
                    <InkIcon key={i} name="star" size={46} className={i < end.stars ? 'star-on' : 'star-off'} />
                  ))}
                </div>
                <p className="briefing-sub">
                  {attackMode
                    ? `${sim?.points ?? 0} breakthrough points · ${Math.floor((sim?.timer ?? 0) / 60)}:${String(Math.floor((sim?.timer ?? 0) % 60)).padStart(2, '0')} left`
                    : `${end.lives} ${f.livesLabel.toLowerCase()} remaining`}{' '}
                  · best {Math.max(bestStars, end.stars)}★
                </p>
              </>
            ) : (
              <p className="briefing-sub">
                {attackMode ? 'The assault stalled before the German line broke. Regroup and try again.' : `The ${FACTIONS[f.enemyOf].name} broke through. Regroup and try again.`}
              </p>
            )}
            <div className="briefing-actions">
              <button className="ink-btn is-primary" onClick={restart}>
                {end.result === 'victory' ? 'Fight Again' : 'Retry Stage'}
              </button>
              <button className="ink-btn" onClick={exit}>
                Return to HQ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
