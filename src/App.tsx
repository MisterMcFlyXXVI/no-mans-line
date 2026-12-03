// ─────────────────────────────────────────────────────────────────────────────
// App shell: title screen, war-room campaign map, orientation guard and battle
// host. The war room decides which stage (and challenge order) is deployed.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from 'react';
import { sound } from './audio/SoundEngine';
import { HAND } from './renderer/ink';
import { BattleScreen } from './components/BattleScreen';
import { CampaignMap } from './components/CampaignMap';
import { OrientationGuard } from './components/OrientationGuard';
import { TitleScreen } from './components/TitleScreen';
import { applyChallenge } from './data/campaign';
import { STAGES, stageById } from './data/stages';
import { loadSave, supplyBonus, updateSave } from './game/persistence';
import type { BattleCheckpoint, ChallengeMode, FactionId, SaveData, StageDef } from './types/game';

type Screen =
  | { name: 'title' }
  | { name: 'warroom'; faction: FactionId }
  | {
      name: 'battle';
      faction: FactionId;
      stage: StageDef;
      challenge: ChallengeMode | null;
      resume: BattleCheckpoint | null;
      key: number;
    };

export default function App() {
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const [screen, setScreen] = useState<Screen>(() => {
    // Dev deep link (map review only): ?stage=<id> boots straight into a fight.
    const id = new URLSearchParams(window.location.search).get('stage');
    const stage = id ? stageById(id) : undefined;
    return stage ? { name: 'battle', faction: stage.faction, stage, challenge: null, resume: null, key: 1 } : { name: 'title' };
  });
  const [muted, setMuted] = useState(() => loadSave().settings.muted);

  // Apply saved mute preference and unlock Web Audio on the first gesture.
  useEffect(() => {
    sound.setMuted(loadSave().settings.muted);
    HAND.boilOn = loadSave().settings.boil !== false;
    const unlock = () => sound.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    const off = sound.onMuteChange(setMuted);
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('keydown', unlock, { capture: true });
      off();
    };
  }, []);

  // Persist settings when the app is backgrounded.
  useEffect(() => {
    const persist = () =>
      updateSave((d) => {
        d.settings.muted = sound.muted;
      });
    const onVis = () => document.visibilityState === 'hidden' && persist();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', persist);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', persist);
    };
  }, []);

  // Block pinch-zoom / double-tap zoom gestures on iOS Safari.
  useEffect(() => {
    const prevent = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', prevent, { passive: false });
    document.addEventListener('dblclick', prevent, { passive: false });
    return () => {
      document.removeEventListener('gesturestart', prevent);
      document.removeEventListener('dblclick', prevent);
    };
  }, []);

  const deploy = useCallback(
    (faction: FactionId, stageId: string, challenge: ChallengeMode | null, resume: BattleCheckpoint | null) => {
      const base = stageById(stageId) ?? STAGES[faction];
      sound.unlock();
      sound.play('squelch');
      // Best-effort landscape lock (works in installed PWAs / fullscreen on Android).
      const orientation = window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      orientation?.lock?.('landscape').catch(() => undefined);
      setScreen({
        name: 'battle',
        faction,
        stage: applyChallenge(base, challenge, supplyBonus(faction)),
        challenge,
        resume,
        key: Date.now(),
      });
    },
    [],
  );

  const toggleMute = () => {
    sound.unlock();
    const m = sound.toggleMute();
    setSave(
      updateSave((d) => {
        d.settings.muted = m;
      }),
    );
    if (!m) sound.play('click');
  };

  return (
    <div className="app">
      {screen.name === 'title' && (
        <TitleScreen
          save={save}
          muted={muted}
          onWarRoom={(faction) => {
            sound.unlock();
            sound.play('click');
            setSave(loadSave());
            setScreen({ name: 'warroom', faction });
          }}
          onMute={toggleMute}
        />
      )}
      {screen.name === 'warroom' && (
        <CampaignMap
          key={screen.faction}
          faction={screen.faction}
          save={save}
          onSaveChange={() => setSave(loadSave())}
          onFaction={(faction) => setScreen({ name: 'warroom', faction })}
          onDeploy={(stageId, challenge, resume) => deploy(screen.faction, stageId, challenge, resume)}
          onExit={() => {
            setSave(loadSave());
            setScreen({ name: 'title' });
          }}
        />
      )}
      {screen.name === 'battle' && (
        <BattleScreen
          key={screen.key}
          stage={screen.stage}
          challenge={screen.challenge}
          resume={screen.resume}
          onExit={() => {
            setSave(loadSave());
            setScreen({ name: 'warroom', faction: screen.faction });
          }}
        />
      )}
      <OrientationGuard />
    </div>
  );
}
