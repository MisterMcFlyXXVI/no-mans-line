# NO MAN'S LINE

A mobile-first WWII tactical tower defense game with a hand-inked graphic-novel look.
You can play two campaigns, and they play differently:

- **CAMPAIGN I: THE PUSH (attack).** Reverse tower defense. You command Allied squads breaking out of Omaha Beach through pre-built German defenses: trenches, MG-42 pillboxes, a Nebelwerfer, a Flak 88 and minefields.
- **CAMPAIGN II: THE WALL (defend).** Classic tower defense. You build German towers on the Atlantic Wall against 8 waves of Allied attackers.

All art and sound are generated in code (Canvas 2D and the Web Audio API). The project has **no image or audio files**. The only exceptions are the small home-screen app icons, which are rendered from `public/icon.svg`.

---

## Phase 1 contents

| Area | What's in it |
| --- | --- |
| **Engine** (`src/engine/`) | Headless fixed-timestep simulation (60 Hz logic, `requestAnimationFrame` render). Units follow smoothed spline paths with lane jitter. Soldiers block enemies in 1v1 melee and respawn after death. Armour is reduced by armour-piercing damage. Also: AoE shells, homing AT rounds, healing medics, and halftracks that drop off passengers when destroyed |
| **Renderer** (`src/renderer/`) | Terrain is pre-drawn once to an offscreen canvas: halftone, crosshatching, inked roads with ruts and pebbles, and props (sandbags, wire, pines, hedgerows, craters, ruins, bunkers, hedgehogs). Scorch marks and craters stay on a separate layer. Also: muzzle flashes, tracers, smoke, comic sound-effect text (`BOOM!`), paper grain and a vignette |
| **Audio** (`src/audio/`) | Synthesised rifle and MG bursts, mortar thump with whistle and blast, metallic AT-gun crack, radio-squelch UI clicks, air-raid siren and wave horn |
| **Roster** (`src/data/factions.ts`) | 4 towers per side with 3 tiers each, 2 global abilities per side, all 14 enemy classes and ten 8-wave campaign timelines per side |
| **UI** (`src/components/`) | Title screen styled as a war-room map table. Radial build menu sized for thumbs. Battle HUD, pause and end screens, and a "rotate your device" overlay |
| **Mobile / PWA** | Landscape layout with safe-area padding. Pinch zoom and pull-to-refresh are disabled. Includes `manifest.json` and Apple meta tags. Progress auto-saves when a wave is cleared and when you leave the page |

## Phase 3 contents: the attacking campaign and the art pass

| Area | What's in it |
| --- | --- |
| **Attack mode** (`mode: 'attack'`) | Each stage sets its own supply budget and income; earn bonuses for destroying bunkers and capturing road checkpoints. **Win** by getting the required breakthrough points to the exit before the clock runs out (infantry 1 pt, halftrack 2, Sherman 3, Pershing 5) |
| **Squad Deployment Bar** | Rifles, Rangers (camouflaged), Sappers (clear mines and wire, wreck bunkers), Medic, M3 Halftrack, M4 Sherman (high-explosive shells pin bunkers so they can't fire), M26 Pershing |
| **Orders** | Tap the painted **arrows** at the fork to send new squads down the main road or the mined flank. **HOLD** drops a rally flare on the road and squads wait there; **ADVANCE** releases them. **TECH** buys in-mission upgrades (Sherman 76mm gun, Thompson SMGs, satchel charges, armoured skirts) |
| **Support** | The P-47 strafing run damages and pins German bunkers. The 101st Airborne drop parachutes a Ranger squad onto the road behind the German line |
| **Bunker intel** | Tap any German fortification to see its health, armour, range and Tier 4 skills |
| **Art** | Normandy hedgerows rebuilt as organic foliage on earth banks. Burlap sandbags dug into dirt berms. Towers drawn 45% larger with cast shadows, recoiling crew and brass chevron rank badges. Combat callouts stay horizontal and fan out instead of stacking. Slimmer health bars that only appear once a unit is damaged. Dirt patches, gravel road edges and spent shell casings around bunkers |

## Phase 2 contents

| Area | What's in it |
| --- | --- |
| **Tier 4 specialisations** (`src/data/branches.ts`) | A Tier 3 tower offers a choice of two Tier 4 branches: 16 in total, 8 per side. Each branch has 2 skills you can train up to rank 3 from the build menu |
| **14-class enemy roster** | Riflemen, scouts (break free of a single blocker), assault troops (throw grenades), medics, flamethrowers (explode on death), sappers (disarm mines and cut wire), officers (speed and armour aura), paratroopers (drop in mid-map), recon cars (can't be blocked), halftracks (unload troops at half health), tanks, rocket carriers, heavy tanks and a super-heavy boss with three health bars |
| **Status effects** | Burn, spotter mark, suppression, stun, armour shred, panic and blinding smoke, each with an icon over the affected enemy. Ground hazards: mines, barbed wire, phosphorus fire and smoke clouds |
| **Field Manual** | Book icon in the HUD and on the title screen. **Unit Dossier** lists all 14 enemies (rocket carrier, heavy tank and boss unlock when first met). **Ordnance & Towers** shows the full upgrade tree with every skill |
| **Audio** | New synthesised sounds: Nebelwerfer screech, flamethrower hiss, sniper crack, landmine, parachute, rockets |
| **Campaign maps** | Ten playable stages per campaign across two theaters, each with its own lanes, choke points, fortifications and 8-wave defense script. The Axis roster fields the Calliope, Pershing, heavy tanks and T28 bosses. |

### How to play: The Push (attack)
- Tap a **squad card** at the bottom to deploy that squad on the road the arrow is pointing to. Each card shows its supply cost and a cooldown ring.
- Mix your forces. Tanks soak fire and pin bunkers, Sappers clear minefields and demolish bunkers, and Medics keep infantry alive.
- Use **HOLD** to gather infantry behind a Sherman, then **ADVANCE** into the machine-gun killzone together.

### How to play: The Wall (defend)
- **Tap an empty pad** to open the build menu. Tap a tower once to see its stats, then tap it again to build it.
- **Tap a built tower** to see its range and the Upgrade and Sell buttons (Sell asks you to confirm). Barracks also get a Rally button.
- **At Tier 3** the Upgrade button splits into two **specialisation** buttons, **A** and **B**. Tap one to read about it, then tap again to buy it.
- **At Tier 4** the same two spots become **skill** buttons. The dots show the current rank (up to 3). Tap once to inspect, then again to train.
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
npm run simtest    # bots play both campaigns (defense waves and the attack mission), plus a gauntlet of every enemy type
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
  data/factions.ts                 palette, towers, 14 enemies, abilities, Stage 1 waves
  data/branches.ts                 16 Tier-4 specialisations and their skills
  data/stages.ts                   ten campaign maps per side (paths, pads, props)
  engine/Simulation.ts             headless battle simulation
  engine/path.ts, rng.ts           spline paths and seeded random numbers
  renderer/GraphicNovelRenderer.ts per-frame drawing, effects, decals, screen layout
  renderer/terrain.ts              offscreen terrain and prop drawing
  renderer/sprites.ts              infantry, vehicle and tower drawings
  renderer/ink.ts                  ink, halftone, hatching and paper-grain helpers
  audio/SoundEngine.ts, sfx.ts     Web Audio engine and synthesised sound recipes
  components/                      BattleScreen, BattleHUD, RadialMenu, FieldManualModal, TitleScreen, ...
  game/persistence.ts              localStorage saves
  App.tsx                          screen switching and orientation guard
```

The HUD keeps a placeholder hero slot for Phase 3.
