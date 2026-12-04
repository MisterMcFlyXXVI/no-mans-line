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
      stage('push-1', 'Omaha Beachhead Breakout', 'Punch through the bluffs before the Germans reinforce.', 0.08, 0.62, 'push-1'),
      stage('push-2', 'Pointe du Hoc Cliffs', 'Scale the cliffs and silence the coastal casemates.', 0.29, 0.3, 'push-2'),
      stage('push-3', 'Sainte-Mère-Église Night Drop', 'Rally the scattered paratroopers and take the church square.', 0.5, 0.6, 'push-3'),
      stage('push-4', 'Bocage Hedgerow Ambush', 'Fight through the sunken lanes and hidden MG-42 nests.', 0.71, 0.32, 'push-4'),
      stage('push-5', 'Carentan Causeway', 'Carry the causeways under the guns of the 88s.', 0.92, 0.6, 'push-5'),
    ],
  },
  {
    id: 'breakout',
    name: 'THE BREAKOUT',
    region: 'Saint-Lô · Falaise · Seine · Paris · Hürtgen · 1944',
    stages: [
      stage('push-6', 'Saint-Lô Ruins', 'Take the rubble and the high ground above it.', 0.08, 0.34, 'push-6'),
      stage('push-7', 'Falaise Pocket', 'Shut the corridor and break the Panzer ambushes.', 0.29, 0.62, 'push-7'),
      stage('push-8', 'Seine River Crossing', 'Force both bridges before the far bank is reinforced.', 0.5, 0.3, 'push-8'),
      stage('push-9', 'Outskirts of Paris', 'Break the barricades and the fortified belt.', 0.71, 0.6, 'push-9'),
      stage('push-10', 'Hürtgen Forest Edge', 'Crack the bunker line before the forest swallows the advance.', 0.92, 0.32, 'push-10'),
    ],
  },
  {
    id: 'ardennes',
    name: 'THE ARDENNES WINTER',
    region: 'Bastogne · Foy · Elsenborn · St. Vith · Meuse · Dec 1944',
    stages: [
      stage('push-11', 'Bastogne Perimeter', 'Break the ring around Bastogne, north or east.', 0.08, 0.6, 'push-11'),
      stage('push-12', 'Foy Snowfields', 'Cross the open snow and the frozen creek.', 0.29, 0.32, 'push-12'),
      stage('push-13', 'Elsenborn Ridge', 'Take the terraced switchbacks down from the crest.', 0.5, 0.62, 'push-13'),
      stage('push-14', 'St. Vith Crossroads', 'Clear the town junction on both roads.', 0.71, 0.3, 'push-14'),
      stage('push-15', 'Meuse River Bridge', 'Storm the Dinant bridge and break the dug-in King Tiger.', 0.92, 0.6, 'push-15'),
    ],
  },
  {
    id: 'rhine',
    name: 'CROSSING THE RHINE',
    region: 'Westwall · Aachen · Remagen · Ruhr · 1945',
    stages: [
      stage('push-16', "Siegfried Dragon's Teeth", 'Breach the teeth belt and the pillbox line. Col. Callahan joins.', 0.08, 0.34, 'push-16'),
      stage('push-17', 'Aachen Urban Siege', 'Clear the first German city, street by street.', 0.29, 0.62, 'push-17'),
      stage('push-18', 'Remagen Ludendorff Bridge', 'Seize the last standing bridge over the Rhine.', 0.5, 0.3, 'push-18'),
      stage('push-19', 'Ruhr Industrial Pocket', 'Fight west through the rail yards and the foundries.', 0.71, 0.6, 'push-19'),
      stage('push-20', 'The Final Stronghold', 'Break the last fortress and its King Tiger II command.', 0.92, 0.34, 'push-20'),
    ],
  },
];

// ── Campaign II — THE WALL (Axis, defending) ────────────────────────────────

const WALL_THEATERS: TheaterDef[] = [
  {
    id: 'atlantic',
    name: 'THE ATLANTIC WALL',
    region: 'Cherbourg · Caen · Villers-Bocage · Calais · 1944',
    stages: [
      stage('wall-1', 'Atlantic Wall Sector 4', 'Hold the strongpoint against the landing.', 0.08, 0.6, 'wall-1'),
      stage('wall-2', 'Cherbourg Peninsula', 'Seal both coastal approaches to the last deep-water port.', 0.29, 0.32, 'wall-2'),
      stage('wall-3', 'Caen Defensive Arc', 'Hold the open armour approaches north of the city.', 0.5, 0.62, 'wall-3'),
      stage('wall-4', 'Villers-Bocage Chokepoint', 'Ambush the armour in the village bottleneck.', 0.71, 0.3, 'wall-4'),
      stage('wall-5', 'Calais Coastal Battery', 'Hold the heaviest battery in the west against the T28.', 0.92, 0.6, 'wall-5'),
    ],
  },
  {
    id: 'low-countries',
    name: 'THE LOW COUNTRIES',
    region: 'Arnhem · Nijmegen · Oosterbeek · Scheldt · Eindhoven · 1944',
    stages: [
      stage('wall-6', 'Arnhem Bridgehead', 'Hold the central bridge against the airborne drops.', 0.08, 0.34, 'wall-6'),
      stage('wall-7', 'Nijmegen Corridor', 'Close the dual-lane highway before the column reaches the Waal.', 0.29, 0.62, 'wall-7'),
      stage('wall-8', 'Oosterbeek Perimeter', 'Hold the shrinking wooded perimeter on all sides.', 0.5, 0.3, 'wall-8'),
      stage('wall-9', 'Scheldt Estuary Floodlands', 'Hold the narrow dikes above the flooded polders.', 0.71, 0.6, 'wall-9'),
      stage('wall-10', 'Eindhoven Highway', 'Stop the heavy armoured columns on the road to Eindhoven.', 0.92, 0.32, 'wall-10'),
    ],
  },
  {
    id: 'wacht-am-rhein',
    name: 'WINTER COUNTER-OFFENSIVE',
    region: 'Schnee Eifel · Losheim · Malmedy · Houffalize · Dec 1944',
    stages: [
      stage('wall-11', 'Schnee Eifel Breakthrough', 'Hold the west and south roads off the heights.', 0.08, 0.34, 'wall-11'),
      stage('wall-12', 'Losheim Gap', 'Stop the armoured column in the corridor.', 0.29, 0.62, 'wall-12'),
      stage('wall-13', 'Malmedy Crossroads', 'Hold the junction where the winter lanes cross.', 0.5, 0.3, 'wall-13'),
      stage('wall-14', 'Houffalize Ridge', 'Turn every switchback into a killing ground.', 0.71, 0.6, 'wall-14'),
      stage('wall-15', 'Ardennes Retreat Line', 'Stop the heavy armour and the T28 on the retreat line.', 0.92, 0.34, 'wall-15'),
    ],
  },
  {
    id: 'fatherland',
    name: 'DEFENSE OF THE FATHERLAND',
    region: 'Hürtgen · Roer · Westwall · Seelow · Berlin · 1945',
    stages: [
      stage('wall-16', 'Hürtgen Bunker Complex', 'Man the casemate line. Generalfeldmarschall Krell takes command.', 0.08, 0.6, 'wall-16'),
      stage('wall-17', 'Roer River Dam', 'Hold both roads off the dam crest.', 0.29, 0.32, 'wall-17'),
      stage('wall-18', 'Westwall Fortifications', 'Hold the teeth belt and the bunkers on the bluff.', 0.5, 0.62, 'wall-18'),
      stage('wall-19', 'Seelow Heights Line', 'Turn the terraced ridges against the massed armour.', 0.71, 0.3, 'wall-19'),
      stage('wall-20', 'Berlin Inner Ring', 'Eight waves through the ruins, and the T28s come last.', 0.92, 0.6, 'wall-20'),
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
