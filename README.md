# NO MAN'S LINE

A mobile-first WWII tactical tower defense game with a hand-inked graphic-novel look.
You can play two campaigns:

- **CAMPAIGN I: THE PUSH.** You play the Allies, holding a Normandy crossroads against a German counterattack.
- **CAMPAIGN II: THE WALL.** You play the Axis, holding a coastal strongpoint against an Allied landing.

All art and sound are generated in code (Canvas 2D and the Web Audio API). The project has **no image or audio files**. The only exceptions are the small home-screen app icons, which are rendered from `public/icon.svg`.

---

## Phase 1 contents

| Area | What's in it |
| --- | --- |
| **Engine** (`src/engine/`) | Headless fixed-timestep simulation (60 Hz logic, `requestAnimationFrame` render). Units follow smoothed spline paths with lane jitter. Soldiers block enemies in 1v1 melee and respawn after death. Armour is reduced by armour-piercing damage. Also: AoE shells, homing AT rounds, healing medics, and halftracks that drop off passengers when destroyed |
| **Renderer** (`src/renderer/`) | Terrain is pre-drawn once to an offscreen canvas: halftone, crosshatching, inked roads with ruts and pebbles, and props (sandbags, wire, pines, hedgerows, craters, ruins, bunkers, hedgehogs). Scorch marks and craters stay on a separate layer. Also: muzzle flashes, tracers, smoke, comic sound-effect text (`BOOM!`), paper grain and a vignette |
| **Audio** (`src/audio/`) | Synthesised rifle and MG bursts, mortar thump with whistle and blast, metallic AT-gun crack, radio-squelch UI clicks, air-raid siren and wave horn |
| **Roster** (`src/data/factions.ts`) | 4 towers per side with 3 tiers each, 2 global abilities per side, 5 enemy types and two 6-wave Stage 1 timelines |
| **UI** (`src/components/`) | Title screen styled as a war-room map table. Radial build menu sized for thumbs. Battle HUD, pause and end screens, and a "rotate your device" overlay |
| **Mobile / PWA** | Landscape layout with safe-area padding. Pinch zoom and pull-to-refresh are disabled. Includes `manifest.json` and Apple meta tags. Progress auto-saves when a wave is cleared and when you leave the page |

### How to play
- **Tap an empty pad** to open the build menu. Tap a tower once to see its stats, then tap it again to build it.
- **Tap a built tower** to see its range and the Upgrade and Sell buttons (Sell asks you to confirm). Barracks also get a Rally button.
- **Tap the skull or star icon** at a spawn point to call the next wave early. Calling early gives bonus supplies and shortens ability cooldowns.
- **Ability buttons** (bottom left): tap one, then tap the map to aim it. Tap the button again to cancel.

---

## Run it on your computer

You need [Node.js](https://nodejs.org) version 20 or newer.

```bash
npm install        # one time: downloads the dependencies
npm run dev        # starts a local server, open the URL it prints
```

To test on your phone, make sure the phone is on the same Wi-Fi as your computer. `npm run dev` also prints a **Network** URL such as `http://192.168.x.x:5173`. Open that URL on your phone.

Other commands:

```bash
npm run typecheck  # TypeScript check (no output means no errors)
npm run build      # production build into dist/
npm run simtest    # a bot plays Stage 1 on both sides without a browser (balance check)
```

---

## Deploy to Vercel (step by step)

No API keys or environment variables are needed. The game is a static site.

1. Go to <https://vercel.com> and click **Sign Up**. Choose **Continue with GitHub**.
2. On your Vercel dashboard, click **Add New… → Project**.
3. Find **no-mans-line** in the list of GitHub repositories and click **Import**.
   - If the repository isn't listed, click **Adjust GitHub App Permissions** and give Vercel access to it.
4. Vercel should detect **Vite** on its own. Make sure these settings match. They are also stored in `vercel.json`, so you shouldn't need to change anything:
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
5. Click **Deploy**. After about a minute you get a URL like `https://no-mans-line.vercel.app`.
6. By default Vercel builds the repository's main branch. To deploy this work, merge it into `main`. Vercel also builds a preview URL for every branch and pull request you push.

### Install it on an iPhone like an app
1. Open your Vercel URL in **Safari**.
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Start the game from the new home-screen icon. It opens full screen with no browser bars.

---

## Project layout

```
src/
  types/game.ts                    TypeScript types for every game entity
  data/factions.ts                 palette, towers, enemies, abilities, Stage 1 waves
  data/stages.ts                   the two Stage 1 maps (paths, pads, props)
  engine/Simulation.ts             headless battle simulation
  engine/path.ts, rng.ts           spline paths and seeded random numbers
  renderer/GraphicNovelRenderer.ts per-frame drawing, effects, decals, screen layout
  renderer/terrain.ts              offscreen terrain and prop drawing
  renderer/sprites.ts              infantry, vehicle and tower drawings
  renderer/ink.ts                  ink, halftone, hatching and paper-grain helpers
  audio/SoundEngine.ts, sfx.ts     Web Audio engine and synthesised sound recipes
  components/                      BattleScreen, BattleHUD, RadialMenu, TitleScreen, ...
  game/persistence.ts              localStorage saves
  App.tsx                          screen switching and orientation guard
```

Already structured for later phases: each tower has two locked Tier-4 `branches` (Phase 2), and the HUD has a placeholder hero slot (Phase 3).
