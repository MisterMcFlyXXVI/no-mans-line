// ─────────────────────────────────────────────────────────────────────────────
// App shell: campaign selection, orientation guard and battle host.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from 'react';
import { sound } from './audio/SoundEngine';
import { HAND } from './renderer/ink';
import { BattleScreen } from './components/BattleScreen';
import { OrientationGuard } from './components/OrientationGuard';
import { TitleScreen } from './components/TitleScreen';
import { loadSave, updateSave } from './game/persistence';
import type { BattleCheckpoint, FactionId, SaveData } from './types/game';

type Screen = { name: 'title' } | { name: 'battle'; faction: FactionId; resume: BattleCheckpoint | null; key: number };

export default function App() {
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const [screen, setScreen] = useState<Screen>({ name: 'title' });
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

  const deploy = useCallback((faction: FactionId, resume: BattleCheckpoint | null) => {
    sound.unlock();
    sound.play('squelch');
    // Best-effort landscape lock (works in installed PWAs / fullscreen on Android).
    const orientation = window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    orientation?.lock?.('landscape').catch(() => undefined);
    setScreen({ name: 'battle', faction, resume, key: Date.now() });
  }, []);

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
      {screen.name === 'title' ? (
        <TitleScreen save={save} muted={muted} onDeploy={deploy} onMute={toggleMute} />
      ) : (
        <BattleScreen
          key={screen.key}
          faction={screen.faction}
          resume={screen.resume}
          onExit={() => {
            setSave(loadSave());
            setScreen({ name: 'title' });
          }}
        />
      )}
      <OrientationGuard />
    </div>
  );
}
