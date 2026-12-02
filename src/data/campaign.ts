// ─────────────────────────────────────────────────────────────────────────────
// War Room campaign data: 20 stages across 4 theaters for each campaign, plus
// the six-branch star trees. Map coordinates are 0..1 inside a theater band
// (drawn by CampaignMap.tsx), so the illustrated sheet stays resolution-free.
// ─────────────────────────────────────────────────────────────────────────────
import type { CampaignProgress, ChallengeMode, FactionId, StageDef } from '../types/game';

export interface CampaignStageDef {
  /** Stable progress id used by persistence (e.g. 'push-3'). */
  id: string;
  /** Linked battlefield layout; absent while the sector is still unsurveyed. */
  stageId?: string;
  name: string;
  brief: string;
  /** Map position inside the theater band (0..1). */
  x: number;
  y: number;
}

export interface TheaterDef {
  id: string;
  name: string;
  region: string;
  stages: CampaignStageDef[];
}

export interface CampaignDef {
  faction: FactionId;
  title: string;
  campaign: string;
  tagline: string;
  /** Direction of the offensive, used to orient the map arrow. */
  advancing: boolean;
  theaters: TheaterDef[];
}

const stage = (id: string, name: string, brief: string, x: number, y: number, stageId?: string): CampaignStageDef => ({
  id, name, brief, x, y, stageId,
});

// ── Campaign I — THE PUSH (Allied, attacking) ───────────────────────────────

const PUSH_THEATERS: TheaterDef[] = [
  {
    id: 'beachhead',
    name: 'THE BEACHHEAD',
    region: 'Normandy · 6–12 June 1944',
    stages: [
      stage('push-1', 'Omaha Beachhead Breakout', 'Punch through the bluffs before the Germans reinforce.', 0.1, 0.62, 'push-1'),
      stage('push-2', 'Les Moulins Draw', 'Clear the draw and the bunkers covering the exit.', 0.28, 0.3),
      stage('push-3', 'Vierville Crossroads', 'Take the crossroads and unblock the armour.', 0.46, 0.6),
      stage('push-4', 'Pointe du Hoc', 'Scale the cliffs and silence the coastal guns.', 0.64, 0.32),
      stage('push-5', 'D-Day +1: The Causeway', 'Hold the causeway against the counter-attack.', 0.82, 0.58),
    ],
  },
  {
    id: 'bocage',
    name: 'THE BOCAGE',
    region: 'Cotentin · Saint-Lô · July 1944',
    stages: [
      stage('push-6', 'Hedgerow Hell', 'Fight field by field through the sunken lanes.', 0.1, 0.34),
      stage('push-7', 'La Haye-du-Puits', 'Break the first belt of the Westwall of Normandy.', 0.28, 0.62),
      stage('push-8', 'Saint-Lô Ruins', 'Take the rubble and the high ground above it.', 0.46, 0.3),
      stage('push-9', 'Coutances Gap', 'Exploit the gap before it closes.', 0.64, 0.6),
      stage('push-10', 'Operation Cobra', 'Carpet-bomb the line, then drive through it.', 0.82, 0.32),
    ],
  },
  {
    id: 'falaise',
    name: 'THE FALAISE ROAD',
    region: 'Mortain · Falaise · Seine · August 1944',
    stages: [
      stage('push-11', 'Mortain Counterattack', 'Hold the high ground against four panzer divisions.', 0.1, 0.6),
      stage('push-12', 'Argentan Shoulder', 'Close the northern jaw of the pocket.', 0.28, 0.3),
      stage('push-13', 'Falaise Pocket', 'Shut the corridor at Chambois.', 0.46, 0.62),
      stage('push-14', 'Seine Crossing', 'Force the river before the ferries burn.', 0.64, 0.3),
      stage('push-15', 'The Paris Road', 'Race the armour to the city outskirts.', 0.82, 0.58),
    ],
  },
  {
    id: 'rhine',
    name: 'THE RHINE',
    region: 'Aachen · Ardennes · Remagen · 1944–45',
    stages: [
      stage('push-16', 'Aachen Siege', 'Reduce the first German city on the frontier.', 0.1, 0.32),
      stage('push-17', 'Hürtgen Forest', 'Grind through the dark timber and the minefields.', 0.28, 0.62),
      stage('push-18', 'Bastogne Relief', 'Break the ring and relieve the airborne.', 0.46, 0.3),
      stage('push-19', 'Remagen Bridge', 'Seize the bridge intact.', 0.64, 0.6),
      stage('push-20', 'The Ruhr Pocket', 'Close the last pocket and end the campaign.', 0.82, 0.34),
    ],
  },
];

// ── Campaign II — THE WALL (Axis, defending) ────────────────────────────────

const WALL_THEATERS: TheaterDef[] = [
  {
    id: 'atlantic',
    name: 'THE ATLANTIC WALL',
    region: 'Calvados · 6–10 June 1944',
    stages: [
      stage('wall-1', 'Atlantic Wall Sector 4', 'Hold the strongpoint against the landing.', 0.1, 0.6, 'wall-1'),
      stage('wall-2', 'Utah Beach Flank', 'Seal the flooded marsh exits.', 0.28, 0.32),
      stage('wall-3', 'Grandcamp Battery', 'Keep the coastal guns firing.', 0.46, 0.62),
      stage('wall-4', 'Omaha Draw 63', 'Deny the Americans the draw.', 0.64, 0.3),
      stage('wall-5', 'Carentan Approaches', 'Hold the causeway locks.', 0.82, 0.6),
    ],
  },
  {
    id: 'hedgerows',
    name: 'THE HEDGEROWS',
    region: 'Cotentin · Caen · June–July 1944',
    stages: [
      stage('wall-6', 'Bocage Line', 'Turn every field into a killing ground.', 0.1, 0.34),
      stage('wall-7', 'La Fière Causeway', 'Contest the marsh crossing.', 0.28, 0.6),
      stage('wall-8', 'Villers-Bocage', 'Ambush the armour in the sunken road.', 0.46, 0.32),
      stage('wall-9', 'Caen Perimeter', 'Hold the factory belt north of the city.', 0.64, 0.6),
      stage('wall-10', 'Hill 112', 'Deny the height to the British armour.', 0.82, 0.34),
    ],
  },
  {
    id: 'westwall',
    name: 'THE WESTWALL',
    region: 'Aachen · Hürtgen · Ardennes · 1944',
    stages: [
      stage('wall-11', 'Aachen Outworks', 'Defend the Westwall approaches.', 0.1, 0.58),
      stage('wall-12', 'Hürtgen Line', 'Bleed them in the timber.', 0.28, 0.3),
      stage('wall-13', 'Monschau Ridge', 'Hold the ridge and the dams.', 0.46, 0.62),
      stage('wall-14', 'Ardennes Watch', 'Mass for the winter offensive.', 0.64, 0.32),
      stage('wall-15', 'Bastogne Ring', 'Encircle the crossroads town.', 0.82, 0.6),
    ],
  },
  {
    id: 'rhine-defence',
    name: 'THE RHINE',
    region: 'Remagen · Ruhr · Berlin · 1945',
    stages: [
      stage('wall-16', 'Remagen Bridgehead', 'Contain the bridgehead.', 0.1, 0.3),
      stage('wall-17', 'Wesel Garrison', 'Hold the river line.', 0.28, 0.62),
      stage('wall-18', 'Ruhr Pocket', 'Break out of the encirclement.', 0.46, 0.3),
      stage('wall-19', 'Berlin Approaches', 'Man the last roadblocks.', 0.64, 0.6),
      stage('wall-20', 'The Final Line', 'Hold the line or lose the war.', 0.82, 0.34),
    ],
  },
];

export const CAMPAIGNS: Record<FactionId, CampaignDef> = {
  allied: {
    faction: 'allied',
    campaign: 'CAMPAIGN I',
    title: 'THE PUSH',
    tagline: 'Allied Offensive — Normandy to the Rhine',
    advancing: true,
    theaters: PUSH_THEATERS,
  },
  axis: {
    faction: 'axis',
    campaign: 'CAMPAIGN II',
    title: 'THE WALL',
    tagline: 'Axis Defense — Fortress Europe',
    advancing: false,
    theaters: WALL_THEATERS,
  },
};

/** Flattened stage list, in map order. */
export const campaignStages = (faction: FactionId): CampaignStageDef[] =>
  CAMPAIGNS[faction].theaters.flatMap((t) => t.stages);

export const stageEntry = (faction: FactionId, id: string): CampaignStageDef | undefined =>
  campaignStages(faction).find((s) => s.id === id);

export const theaterOf = (faction: FactionId, id: string): TheaterDef | undefined =>
  CAMPAIGNS[faction].theaters.find((t) => t.stages.some((s) => s.id === id));

/**
 * A stage is open once every stage before it in map order is cleared. The
 * first stage of a campaign is always open. Sectors with no battlefield
 * layout yet stay locked and say so in the panel.
 */
export function stageUnlocked(faction: FactionId, id: string, progress: CampaignProgress): boolean {
  const list = campaignStages(faction);
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return false;
  if (i === 0) return true;
  return list.slice(0, i).every((s) => progress.stages[s.id]?.cleared);
}

/** True when the stage has a battle layout and every earlier stage is cleared. */
export function stagePlayable(faction: FactionId, entry: CampaignStageDef, progress: CampaignProgress): boolean {
  return !!entry.stageId && stageUnlocked(faction, entry.id, progress);
}

/** Heroic/Iron are earned by three-starring the standard mission. */
export const challengesUnlocked = (stars: number): boolean => stars >= 3;

/**
 * Build the StageDef for a launch: challenge limits plus the supply bonus the
 * campaign's star tree has bought (10 supplies per star spent).
 */
export function applyChallenge(base: StageDef, challenge: ChallengeMode | null, supplyBonus = 0): StageDef {
  const stage: StageDef = {
    ...base,
    attack: base.attack ? { ...base.attack } : undefined,
    restrictions: undefined,
  };
  if (supplyBonus > 0) {
    stage.startGold = base.startGold + supplyBonus;
    if (stage.attack) stage.attack.startSupplies = base.attack!.startSupplies + supplyBonus;
  }
  if (!challenge) return stage;
  stage.startLives = 1;
  if (stage.attack) {
    stage.attack.timeLimit = Math.max(90, Math.round(base.attack!.timeLimit * (challenge === 'heroic' ? 0.75 : 0.6)));
    stage.attack.income = Math.max(1, Math.round(base.attack!.income * 0.85));
  } else {
    stage.startGold = Math.round(stage.startGold * 0.85);
  }
  if (challenge === 'iron') {
    // Iron Mode: the depot will not release these units to the sector.
    stage.restrictions =
      base.faction === 'allied'
        ? { squads: ['sherman', 'pershing'], towers: [] }
        : { squads: [], towers: ['antitank'] };
  }
  return stage;
}

// ── Six-branch star trees ───────────────────────────────────────────────────

export interface UpgradeTier {
  name: string;
  effect: string;
  /** Stars spent to buy this tier. */
  cost: number;
}

export interface UpgradeBranch {
  id: string;
  name: string;
  blurb: string;
  /** InkIcon name. */
  icon: string;
  tiers: UpgradeTier[];
}

const tier = (name: string, effect: string, cost: number): UpgradeTier => ({ name, effect, cost });

const SEVEN = [1, 1, 2, 2, 3];

export const UPGRADE_TREES: Record<FactionId, UpgradeBranch[]> = {
  allied: [
    {
      id: 'rifles', name: 'Riflemen & Rangers', icon: 'barracks',
      blurb: 'Foxhole infantry doctrine — from basic drill to veteran assault teams.',
      tiers: [
        tier('Foxhole Drill', 'Rifle squads dig deeper and hold longer.', SEVEN[0]),
        tier('Garand Marksmanship', 'Squad rifle volleys find their mark.', SEVEN[1]),
        tier('Ranger Grenades', 'Grenade bundles break up packed assaults.', SEVEN[2]),
        tier('Automatic Rifles', 'BAR teams join every foxhole.', SEVEN[3]),
        tier('Veteran NCOs', 'Battle-hardened sergeants steady the line.', SEVEN[4]),
      ],
    },
    {
      id: 'sappers', name: 'Sappers & Medics', icon: 'upgrade',
      blurb: 'Engineers open the way; medics keep the squads on it.',
      tiers: [
        tier('Field Dressings', 'Combat medics carry more supplies.', SEVEN[0]),
        tier('Bangalore Torpedoes', 'Sappers clear wire and mines faster.', SEVEN[1]),
        tier('Combat Engineers', 'Demolition charges crack concrete.', SEVEN[2]),
        tier('Forward Aid Station', 'Casualties return to the squad.', SEVEN[3]),
        tier('Assault Pioneers', 'Flamethrower teams join the engineers.', SEVEN[4]),
      ],
    },
    {
      id: 'lightarmor', name: 'Light Armor (M3/M8)', icon: 'rapid',
      blurb: 'Greyhounds and halftracks: speed, recon and mounted firepower.',
      tiers: [
        tier('Greyhound Recon', 'M8 crews scout the next hedgerow.', SEVEN[0]),
        tier('Halftrack Escort', 'M3s carry a full rifle squad.', SEVEN[1]),
        tier('Armored Screen', 'Recon troops spot for the batteries.', SEVEN[2]),
        tier('37mm HVAP', 'Light guns get tungsten rounds.', SEVEN[3]),
        tier('Cavalry Charge', 'Armoured cars spearhead the break-out.', SEVEN[4]),
      ],
    },
    {
      id: 'heavytanks', name: 'Heavy Tanks (Sherman/Pershing)', icon: 'antitank',
      blurb: 'Armour that takes the hits so the infantry does not.',
      tiers: [
        tier('Sherman 75', 'M4 crews drill on the coaxial gun.', SEVEN[0]),
        tier('Wet Stowage', 'Shermans stop brewing up when hit.', SEVEN[1]),
        tier('76mm Upgun', 'Longer barrels, better penetration.', SEVEN[2]),
        tier('Pershing 90mm', 'M26s join the spearhead.', SEVEN[3]),
        tier('Armored Spearhead', 'Tanks lead, infantry follows.', SEVEN[4]),
      ],
    },
    {
      id: 'air', name: 'P-47 Air Support', icon: 'strafe',
      blurb: 'Thunderbolts on call — strafing, rockets and napalm.',
      tiers: [
        tier('Armed Recon', 'Fighters spot for the guns.', SEVEN[0]),
        tier('HVAR Rockets', 'Rocket salvos hit the bunkers.', SEVEN[1]),
        tier('Napalm Canisters', 'Fire bombs burn out strongpoints.', SEVEN[2]),
        tier('Fighter-Bomber Wing', 'More aircraft per sortie.', SEVEN[3]),
        tier('Cab Rank', 'Air support on permanent call.', SEVEN[4]),
      ],
    },
    {
      id: 'airborne', name: '101st Airborne Drop', icon: 'hero',
      blurb: 'Screaming Eagles falling behind the line with silk and steel.',
      tiers: [
        tier('Pathfinders', 'Drop zones are marked before the sticks jump.', SEVEN[0]),
        tier('Silk Drop', 'Paratroopers land closer to the fight.', SEVEN[1]),
        tier('Extra Stick', 'One more parachute per drop.', SEVEN[2]),
        tier('Band of Brothers', 'Airborne squads fight harder.', SEVEN[3]),
        tier('Screaming Eagles', 'The whole battalion is on call.', SEVEN[4]),
      ],
    },
  ],
  axis: [
    {
      id: 'trenches', name: 'Wehrmacht Trenches', icon: 'barracks',
      blurb: 'Timbered trenches, interlocking fire and concrete.',
      tiers: [
        tier('Dig In', 'Grenadiers improve their slit trenches.', SEVEN[0]),
        tier('Timber Revetments', 'Shell splinters are shrugged off.', SEVEN[1]),
        tier('Interlocking Fire', 'Neighbouring trenches cover each other.', SEVEN[2]),
        tier('Concrete Bunkers', 'Reinforced shelters replace the timber.', SEVEN[3]),
        tier('Fortress Line', 'The sector becomes a strongpoint.', SEVEN[4]),
      ],
    },
    {
      id: 'mg42', name: 'MG-42 Pillboxes', icon: 'rapid',
      blurb: "Hitler's buzzsaw in a concrete box.",
      tiers: [
        tier('Sighted Lanes', 'Pre-registered killing zones.', SEVEN[0]),
        tier('Extra Belt', 'Ammunition is stockpiled beside the gun.', SEVEN[1]),
        tier('Wider Arc', 'The embrasure is opened up.', SEVEN[2]),
        tier('Steel Mantlet', 'An armoured shield protects the crew.', SEVEN[3]),
        tier('Buzzsaw Nest', 'Twin belts, one trigger.', SEVEN[4]),
      ],
    },
    {
      id: 'howitzer', name: 'Howitzer & Nebelwerfer', icon: 'artillery',
      blurb: 'Indirect fire from the 10.5cm battery and the rocket launchers.',
      tiers: [
        tier('Registration', 'Batteries pre-register the road.', SEVEN[0]),
        tier('Heavy Shells', 'Bigger charges, wider blast.', SEVEN[1]),
        tier('Rocket Batteries', 'Nebelwerfer salvoes join the fire plan.', SEVEN[2]),
        tier('Counter-Battery', 'Enemy guns are suppressed first.', SEVEN[3]),
        tier('Rolling Barrage', 'A curtain of steel walks the road.', SEVEN[4]),
      ],
    },
    {
      id: 'flak', name: 'Flak 88 & Pak 43', icon: 'antitank',
      blurb: 'The Acht-Acht and the long 88: any armour, any range.',
      tiers: [
        tier('Predictor Gear', 'Faster laying and ranging.', SEVEN[0]),
        tier('Tungsten Cores', 'PzGr. 40 rounds reach the crews.', SEVEN[1]),
        tier('Camouflaged Pit', 'The gun hides until it fires.', SEVEN[2]),
        tier('Long Barrel', 'Pak 43 conversions reach further.', SEVEN[3]),
        tier('Killing Ground', 'Every road is already ranged.', SEVEN[4]),
      ],
    },
    {
      id: 'barrage150', name: '150mm Artillery Barrage', icon: 'barrage',
      blurb: 'Corps-level sFH 18 fire missions.',
      tiers: [
        tier('Forward Observers', 'Observers walk the shells in.', SEVEN[0]),
        tier('Extra Battery', 'One more gun joins the mission.', SEVEN[1]),
        tier('Creeping Fire', 'The barrage walks down the road.', SEVEN[2]),
        tier('Smoke Rounds', 'Smoke blinds the attackers.', SEVEN[3]),
        tier('Corps Artillery', 'The whole corps fires for you.', SEVEN[4]),
      ],
    },
    {
      id: 'pioneers', name: 'Pioneer Reinforcements', icon: 'reinforce',
      blurb: 'Pioniere reserves, minefields and repairs.',
      tiers: [
        tier('Reserve Squad', 'A squad of Pioniere is kept back.', SEVEN[0]),
        tier('Combat Engineers', 'Faster repairs to the line.', SEVEN[1]),
        tier('Minefields', 'Pre-laid mines cover the approaches.', SEVEN[2]),
        tier('Fortification Repair', 'Damaged bunkers are patched mid-fight.', SEVEN[3]),
        tier('Last Reserve', 'Everything the sector has left.', SEVEN[4]),
      ],
    },
  ],
};

export const branchById = (faction: FactionId, id: string): UpgradeBranch | undefined =>
  UPGRADE_TREES[faction].find((b) => b.id === id);
