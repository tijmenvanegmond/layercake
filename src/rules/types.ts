// Shared types for the rules. Pure data: no DOM, no randomness, no time.

/** Goods: stockpiled on the surface and in orbit, carried by freighters, traded. Energy is not a good: see Yield.energy. */
export const RESOURCES = ["minerals", "food", "alloys", "research", "fuel"] as const;
export type Resource = (typeof RESOURCES)[number];
/** Goods plus power: what a block's yield can hold besides workers. */
export type Output = Resource | "energy";
export const OUTPUTS: readonly Output[] = [...RESOURCES, "energy"];

/** Per-tick amounts. Positive = produced, negative = upkeep / input. `workers`: positive = provided, negative = jobs.
 *  `energy` is power, not a good: positive = supply to the colony's grid, negative = load on it (see engine powerGrid). */
export type Yield = Partial<Record<Output | "workers", number>>;
/** Fractional bonus on a block's positive output, e.g. { food: 0.5 } = +50% food. */
export type Mult = Partial<Record<Output, number>>;
export type Stock = Record<Resource, number>;

export interface Effect {
  add?: Yield;
  mult?: Mult;
}

export interface TerrainDef {
  id: string;
  name: string;
  color: string;
  /** Tech needed before a district can go on this terrain. */
  needsTech?: string;
  /** Heights a freshly seeded block of this terrain can have (picked at random). */
  heights: number[];
  /** Chance (0..1) per deposit type when seeding. */
  deposits: Record<string, number>;
  /** With this tech known, districts that list this terrain can be built here despite the blocker (no landing still). */
  buildTech?: string;
  /** A blocker: no district and no landing here. The text says why and what to do instead (clear it, tap it, keep it). */
  blocker?: string;
  /** What a held block of this terrain gives while nothing stands on it (the "keep it" choice). */
  keep?: { effect: Effect; desc: string; tech?: string }[];
}

/** What an excavated ruin turns out to hold. Picked per block from the planet's seed, so a deep scan can tell in advance. */
export interface RuinFindDef { id: string; weight: number; gain: Partial<Stock>; text: string }

export interface DistrictDef {
  /** Building slots at each level (index = level), if not the usual 1, and 2 from LEVELS.slot2. */
  slots?: number[];
  /** Ground war: more infantry the colony keeps, and months more the enemy needs to take this block. */
  garrison?: number;
  fort?: number;
  id: string;
  name: string;
  short: string;
  color: string;
  terrain: string[];
  /** Also allowed on any block with a deposit underneath. */
  anyDeposit?: boolean;
  /** Tech needed before it can be built. */
  tech?: string;
  /** Tech needed on these terrains only. */
  terrainTech?: Record<string, string>;
  cost: number; // minerals
  yield: Yield;
}

export interface BuildingDef {
  id: string;
  name: string;
  short: string;
  districts: string[];
  cost: number; // minerals
  effect: Effect;
  desc: string;
  tech?: string;
  /** Only in a colony with a city of this specialization (CITY_FOCI id). What already stands keeps working without. */
  spec?: string;
  /** Orbital structures over this block cost this fraction less. */
  orbitDiscount?: number;
  /** Ground war (ground.ts): extra share of landing troops this building's flak shoots down. */
  flak?: number;
  /** Months more the enemy needs to take this block. */
  fort?: number;
  /** Guns that shoot up at enemy warships in orbit (berths.ts skyFire, Tijmen 2026-12-11): `attack` a month at the
   *  low-orbit slot right above (and, with `arc`, that many slots either side: rockets); `high`: the high-orbit slot
   *  right above too (plasma). */
  skyGuns?: { attack: number; arc: number; high?: boolean };
  /** Landings can't come down within this many steps, and the enemy needs a month more to take those blocks. */
  shield?: number;
  /** More infantry the colony's cities can keep. */
  garrison?: number;
  /** Troops that can be recruited on the planet while this building stands there (TROOPS). */
  unlocks?: TroopId[];
  /** Power this building stores: it covers shortfalls and refills from spare power (POWER). */
  battery?: number;
  /** Happiness this building adds to its colony while lit (HAPPY.cap for all of them together). */
  happy?: number;
  /** Only on blocks of these terrains, until `anyTerrainTech` is known. */
  terrain?: string[];
  /** Only on a district over this deposit (DEPOSITS id). */
  deposit?: string;
  /** Credits a month while lit (see Economy.credits). */
  credits?: number;
  /** Runs on wind (climate.ts windOf): its output goes with how thick the air is; nothing on an airless world. */
  wind?: boolean;
  /** Runs on the tide: only on water next to land, +1 power per shore beside it (climate.ts). */
  tidal?: boolean;
  anyTerrainTech?: string;
  /** Only on ground of this band (climate.ts); if the ground leaves it later, the building gives CLIMATE.offBand of its yield. */
  band?: Band;
  /** Sun Mirrors: more power for each bare block of its band beside it that you hold (climate.ts mirrorsOf). */
  mirrors?: boolean;
  /** Taps the planet's molten core (core.ts): output scales with the heat left, and each lit one drains it. */
  core?: boolean;
}

/** Ground troop types besides infantry (which cities raise, counted in GameState.units). */
export type TroopId = "armor" | "engineer" | "commando" | "artillery" | "mech";
/** Every kind of ground unit. */
export type UnitId = TroopId | "infantry";
export type Troops = Partial<Record<TroopId, number>>;
/** A ground stack (Tijmen 2026-12-10): troops standing on one block of a ring, moved block by block by orders instead
 *  of the old automatic front. `to` is where it is headed (along the ring, the short way round that isn't blocked by
 *  open water); `push` counts months toward the next block (walking, or winning a fight for it). */
export interface Stack { id: number; block: number; units: number; troops: Troops; to?: number; push?: number;
  /** Split off by hand (Tijmen 2026-12-13): never merged with another stack on its block until you merge them. */
  apart?: boolean;
  /** The way it last stepped round the ring (1: up the block numbers, -1: down), for which way it faces on screen. */
  face?: 1 | -1;
  /** Waiting to go up (armies.ts callTransports, Tijmen 2026-12-19 "right click a army into orbit, transports get
   *  there"): it boards the first transports with seats over its planet. */
  embark?: boolean;
  /** Damage taken that hasn't killed a whole tank or mech yet (GROUND.mend a month comes off). */
  wear?: number }
export interface TroopDef {
  id: UnitId;
  name: string;
  /** Fighting strength of one unit. */
  power: number;
  /** Seats one takes aboard a transport. */
  seats: number;
  desc: string;
  /** One recruiting order: how many, months, goods from the surface, and a tech it needs. */
  recruit: { size: number; months: number; cost: Partial<Stock>; tech?: string };
}

/** A district placed on a given terrain gets this on top. */
export interface TerrainBonusDef {
  district: string;
  /** Only when this building is on the block. */
  building?: string;
  /** Set at least one of terrain / deposit / minHeight; every one that is set must match. */
  terrain?: string;
  deposit?: string;
  minHeight?: number;
  /** Effect is applied once per height level at or above minHeight. */
  perLevel?: boolean;
  /** Only once this tech is known. */
  tech?: string;
  effect: Effect;
  desc: string;
}

/** Matches one side of a neighbour pair. Every field that is set must match. */
export interface Match {
  terrain?: string;
  deposit?: string;
  district?: string;
  /** Either of the block's buildings. */
  building?: string;
  /** A city's specialization (CityFocusDef id). */
  focus?: string;
}

/** Fires once for every pair of neighbouring blocks where one matches `a` and the other `b`. */
export interface SynergyDef {
  id: string;
  name: string;
  a: Match;
  b: Match;
  onA?: Effect;
  onB?: Effect;
  desc: string;
  /** Negative synergies are drawn in red. */
  bad?: boolean;
  /** Credits a month this pair earns its colony's faction (credits aren't a Yield: see Economy.credits). */
  credits?: number;
  /** More infantry the colony can keep (ground.ts garrisonCap). */
  garrison?: number;
  /** Only once this tech is researched. */
  tech?: string;
  /** Fires both ways round when both blocks match both sides (two mines on deposits feed each other). */
  both?: boolean;
}

/** What a city of level LEVELS.focus specializes in (Block.focus); it unlocks the BuildingDefs with its `spec`. Its effect lands on the city's block; its synergies are in SYNERGIES
 *  (Match.focus), so where the city stands on the ring matters. */
export interface CityFocusDef {
  id: string;
  name: string;
  short: string;
  color: string;
  desc: string;
  effect: Effect;
  /** Credits a month (see Economy.credits). */
  credits?: number;
  /** Happiness this focus adds to its colony while lit, as on BuildingDef. */
  happy?: number;
  /** A military focus: the city takes military district buildings and recruits armies (RECRUIT). */
  military?: boolean;
  /** Ground war, as on BuildingDef: more infantry, months more to take the block, share of landings shot down. */
  garrison?: number;
  fort?: number;
  flak?: number;
}

/** A research branch: one band ("layer") of the tech tree. */
export interface TechBranchDef {
  id: string;
  name: string;
  color: string;
  desc: string;
  /** Set while the branch is only placeholders that another feature (war, trade) will fill. */
  soon?: string;
}

/** Empire-wide modifiers a tech grants once known. Effects on single blocks go in TERRAIN_BONUSES with `tech`. */
export interface TechMods {
  /** Each depot holds this fraction more (0.5 = +50%). */
  depotMult?: number;
  /** Extra launch capacity up per month at every colony (down gets twice this, like the rest). */
  launchUp?: number;
  /** Launch capacity (up and down) this fraction more at every colony (0.5 = +50%). */
  launchMult?: number;
  /** Fee for automatic convoys between systems this fraction more (-0.5 = half). */
  convoyFee?: number;
  /** Blocks added to a survey's radius. */
  surveyScan?: number;
  /** Blocks added to a deep scan's radius. */
  deepScan?: number;
  /** Survey ships cost this fraction of their price. */
  surveyCostMult?: number;
  /** Months taken off building a colony ship. */
  colonyShipMonths?: number;
  /** Extra freighters every new colony arrives with. */
  tenders?: number;
  /** Months taken off building a warship. */
  warshipMonths?: number;
  /** Extra units every troop ship carries. */
  troopUnits?: number;
  /** Extra builders at every colony (orders built side by side). */
  builders?: number;
  /** Clearing actions (jungle, swamp, ice) take this fraction of their months. */
  clearMult?: number;
}

export interface TechDef {
  id: string;
  name: string;
  /** TECH_BRANCHES id. */
  branch: string;
  cost: number; // research
  /** Techs that must be known first. */
  requires?: string[];
  desc: string;
  mods?: TechMods;
  /** Placeholder: can't be researched yet. Names the feature that will fill it in ("war", "trade"). */
  soon?: string;
}

export interface TerrainActionDef {
  id: string;
  name: string;
  from: string;
  to: string;
  tech?: string;
  /** Paid in minerals. */
  cost: number;
  /** One-off minerals gained. */
  minerals: number;
  /** Height the block gets afterwards (default: unchanged). */
  height?: number;
  /** Months of work (default BUILD_TIME.terrain). */
  months?: number;
  /** One-off goods gained when done (on top of `minerals`). */
  gain?: Partial<Stock>;
  /** A clearing job: Clearing Crews speed it up. */
  clear?: boolean;
  /** Excavating ruins: pays out the block's RUIN_FINDS entry. */
  find?: boolean;
  /** Deposit the block is left on. */
  deposit?: string;
  desc: string;
}

export interface DepositDef {
  id: string;
  name: string;
  color: string;
}

/** Digging lowers a block by one level and digs up whatever deposit is under it. */
export interface DigDef {
  /** Minerals per dig. */
  cost: number;
  /** Minerals from the rock itself. */
  minerals: number;
  /** One-off payout for digging out a deposit (the deposit is gone afterwards). */
  payout: Record<string, Yield>;
  /** Digging a block this high needs this tech. */
  highTech: { height: number; tech: string };
}

export interface OrbitalDef {
  /** Needs the block below held by you with this district (orbital cannons stand over a military district). */
  onDistrict?: string;
  id: string;
  /** Structure family (the level 1 id); `level` 1-3 within it. */
  kind: string;
  level: number;
  /** The level this upgrades (built over it in the same slot). */
  from?: string;
  name: string;
  short: string;
  cost: Partial<Record<Resource, number>>;
  effect: Effect;
  /** Paid from the surface stock (a grounded structure's foot), on top of `cost` from orbit. */
  groundCost?: Partial<Record<Resource, number>>;
  /** Orbit layers it can go in (0 low, 1 high). The first is its home layer, which the build menu suggests. */
  layers: Layer[];
  /** Also stands on the block below: needs that block held by you with its building slot free, and takes that slot. */
  grounded?: boolean;
  /** Multiplier applied to the anchor block (the block under this end of the lane). */
  anchor?: Effect;
  /** No longer offered or orderable (orders queued before it was retired still finish). */
  retired?: boolean;
  /** On build: scans round the block below, a survey from high orbit or a deep scan from low (see SCAN). */
  scanner?: boolean;
  /** Orbit storage it adds to the colony's depot. */
  storage?: number;
  /** A shipyard: ships it works on at once, and the biggest hull it builds (1 frigates, 2 cruisers, 3 battleships: ShipClassDef.yard). */
  yard?: { jobs: number; size?: number };
  /** Guns: fights enemy warships over the planet like a ship that never moves. */
  guns?: { hp: number; attack: number };
  /** Launch capacity in elevators (LAUNCH.elevator units each). */
  lift?: number;
  /** Done when built: does its job (a survey) and comes down; never takes the slot. */
  oneShot?: boolean;
  /** Extra hull a month for your warships over this planet. */
  repair?: number;
  desc: string;
  tech?: string;
}

/** Orbit layers around a planet: 0 low, 1 high. Each layer has one slot over every block. */
export type Layer = 0 | 1;

/** An orbital right over a block with this district (any layer): onBlock lands on the block below. */
export interface SkyLinkDef {
  id: string;
  name: string;
  /** Orbital family (kind). */
  orbital: string;
  district: string;
  /** The layers it works from (Tijmen 2026-12-16: solar over the ground only from low orbit). */
  layers: number[];
  onBlock: Effect;
  desc: string;
  bad?: boolean;
}

/** Two orbit structures next to each other (side by side in a layer, or stacked over one block). */
export interface OrbitSynergyDef {
  id: string;
  name: string;
  a: string;
  b: string;
  onA?: Effect;
  onB?: Effect;
  desc: string;
  /** A bad link (drawn red). */
  bad?: boolean;
  /** A chain link: side a must be a cargo hub (a depot next to an elevator or to another hub; economy.ts cargoHubs). */
  chain?: boolean;
}

/** Something that happens out of the blue. Picked by weight every EVENTS.every months (seeded, so replays match). */
export interface EventDef {
  id: string;
  weight: number;
  /** Added to the stockpile (negative = lost). */
  stock?: Partial<Stock>;
  /** Special effects on a random block you hold. */
  special?: "new_deposit" | "uplift";
  /** Generators make half their power for this many months, and batteries are drained. */
  flare?: number;
  text: string;
  good: boolean;
}

/** What a line of news is about, so that clicking it goes there (input.ts goTo). The narrowest thing still there wins:
 *  your fleet, warship, mining ship or drone (by id), else the planet (a block on it), else the system. A colony's own
 *  log only gives the block: the reader knows the planet. */
export interface NewsAt {
  fleet?: number; ship?: number; miner?: number; drone?: number;
  planet?: number; block?: number; sys?: number;
  /** A faction, for news about how you stand with it. */
  side?: string;
  research?: true;
}
/** What a line of news is about, for the alarm panel's filters. Left out where its place says enough (notes.ts topicOf):
 *  research, a faction, else a world. */
export type NewsTopic = "war" | "worlds" | "ships" | "factions" | "research" | "game";
export interface LogEntry { tick: number; text: string; kind: "good" | "bad" | "info"; at?: NewsAt; topic?: NewsTopic }

export type Zone = "hot" | "temperate" | "cold";
/** How thick a world's air is (climate.ts): it shifts the temperature and drives the wind. */
export type Atmo = "none" | "thin" | "normal" | "thick" | "crushing";
/** A world's climate band at one height (climate.ts bandOf). */
export type Band = "scorched" | "hot" | "mild" | "cold" | "frozen";
/** A world's climate (climate.ts, Tijmen 2026-12-17): `temp` in degrees at height 1 (each level up is CLIMATE.lapse
 *  colder), how thick the air is, and the sea level: blocks lower than `sea` are under water. Rings, belts and hand-built
 *  test states have none and behave as before. */
export interface Climate {
  temp: number; atmo: Atmo; sea: number;
  /** Degrees the world has warmed (industry, power plants, Core Taps: climate.ts climateMonth); every view of a shared
   *  world keeps the same value (syncRing). The sea and the bands go by temp + warm. */
  warm?: number;
  /** Sea levels the warming has raised the sea by so far (CLIMATE.rise), so a cooling world can bring them back down. */
  risen?: number;
  /** The shift (nextShift) the colony was last warned is coming, so it is said once. */
  warned?: string;
}
export interface PlanetClassDef {
  id: string;
  name: string;
  /** Where around a star this class forms. */
  zone: Zone;
  color: string;
  desc: string;
  weights: Record<string, number>;
  /** Not a planet: this class is a moon, an asteroid belt or a ringworld (BODIES), never picked for a planet. */
  body?: Body;
}
export type Body = "planet" | "moon" | "belt" | "ring";
export interface BodyDef {
  name: string;
  /** Blocks (rounded to even). */
  size: { min: number; max: number };
  /** Power per unit launched, times this (low gravity: less; a ringworld's spin flings goods out for nothing). */
  liftPower: number;
  /** Extra launch capacity a month. */
  liftUp: number;
  /** Added to the colony's base yield. */
  base?: { energy?: number; minerals?: number; food?: number; research?: number };
  /** Colony ships can't land here: why. */
  settle?: string;
  /** Made ground: no deposits, no mines, no digging. */
  noMining?: boolean;
  /** Made ground is level: every block at height 1, so no cliffs. */
  flat?: boolean;
  /** A ring habitat: low orbit is its inner orbit (in the hollow), high its outer one (past the rim), and it takes no
   *  elevators (launches are free). */
  hull?: boolean;
  desc: string;
}

/** A star kind: luminosity shifts where the temperate zone sits. */
export interface StarDef {
  id: string;
  name: string;
  color: string;
  luminosity: number;
  weight: number;
}

/** One body in a generated system. Gas giants can't be landed on (yet). */
export interface SystemPlanet {
  name: string;
  /** Orbit distance in AU. */
  orbit: number;
  zone: Zone;
  /** rocky and gas are planets; moon, belt and ring are the other bodies (see BODIES). */
  kind: "rocky" | "gas" | "moon" | "belt" | "ring";
  planetClass: string;
  size: number;
  seed: number;
  /** A moon's planet (its index in the system). */
  parent?: number;
  /** Sunlight here, 1 = a yellow star at 1 AU (luminosity / orbit squared): it sets the world's temperature (climate.ts). */
  sun?: number;
}

export interface StarSystem {
  seed: number;
  name: string;
  star: string;
  planets: SystemPlanet[];
}

export interface Block {
  terrain: string;
  /** 0 (sea level) .. MAX_HEIGHT. Neighbours CLIFF or more apart share no synergies. */
  height: number;
  /** What lies underground: "none", "minerals", "crystals". */
  deposit: string;
  district: string | null;
  building: string | null;
  /** The second building, on a district of level LEVELS.slot2 or more. */
  building2?: string | null;
  /** The third building, on a district whose `slots` give it three (a Military district at level 3). */
  building3?: string | null;
  /** The colony ship landed here (LANDER): a Landing Site (a level 1 city with the ship's kit) until it is unpacked into
   *  a city of level LANDER.unpackTo, which keeps the reactor and hydroponics (isLandingSite: not yet unpacked). */
  lander?: boolean;
  /** A city's specialisation (CITY_FOCI id), from level LEVELS.focus. */
  focus?: string;
  /** District level (1..LEVELS.max; 0 without a district; levelOf reads it). A city claims blocks within `level` steps. */
  level: number;
  /** City border: how many steps it has grown so far (up to its reach), and months of growth toward the next step. */
  border: number;
  growth: number;
  /** Derived after every action: inside some city's reach, or has a district on it. */
  owned: boolean;
  vision: Vision;
  /** Shared planets (shared.ts): held by another faction on this ring (its id, or "player"). Synced from that faction's
   *  own view every month: it yields nothing here, isn't owned, can't be built on, and city borders stop at it. */
  holder?: string;
  /** Taken by force (ground war): yours even without a city in reach. */
  taken?: boolean;
  /** The colony's month (GameState.tick) when it was taken: the conquered malus fades from then (HAPPY.occupiedFade). */
  takenAt?: number;
  /** Devastation (damage.ts): 0 (unset) .. DAMAGE.ruin. Its district and buildings give that share less. */
  damage?: number;
  /** The colony's month (GameState.tick) this block last took damage: repairs wait DAMAGE.calm months after it. */
  hitAt?: number;
  /** Under the sea or an ice shelf (climate.ts): the ground it covers, which Reclaim brings back. */
  under?: string;
  /** Its district went under a rising sea or a melting shelf (climate.ts): it does nothing until reclaimed or the sea
   *  falls, then comes back damaged. */
  drowned?: boolean;
}

/** The colony ship flying round a world before it lands (flight.ts). */
export interface ColonyShip {
  /** The block it is over. */
  at: number;
  /** Where it is flying to, or null when it holds over `at`. */
  to: number | null;
  /** In low orbit (slower, scans deep right under it) rather than high (surveys the surface either side). */
  low: boolean;
  /** Touch down on `to` once there. */
  land: boolean;
  /** Coming down on `at` to land: months left until it touches down (FLIGHT.descent; absent while it flies or holds). */
  descent?: number;
  battery: number;
  /** Battery it recharges a month here (more near the star). */
  charge: number;
}

/** 0 = unknown, 1 = seen from orbit (terrain, height), 2 = surveyed (deposit too). */
export type Vision = 0 | 1 | 2;

export interface GameState {
  seed: number;
  planetClass: string;
  /** "orbit": scanning and choosing a landing site. "colony": the game proper. */
  phase: "orbit" | "colony";
  /** The colony ship in orbit (phase "orbit" only, see FLIGHT): gone once it lands. */
  ship?: ColonyShip;
  /** Survey drones built in its orbit slots this month, waiting to join the empire's drones (probes.ts). */
  drones?: { block: number; low: boolean }[];
  blocks: Block[];
  /** Orbital structures in two layers over each block: orbit[block][layer] (0 low, 1 high), null when empty.
   *  Higher layers cost more and take longer. Block i and block i + n/2 share one lane. */
  orbit: (string | null)[][];
  /** Damage taken by orbital structures that can be shot at (defence platforms), keyed "block-layer". */
  orbitDamage?: Record<string, number>;
  /** Auto repair of damaged blocks switched off (damage.ts): it is on unless this is set. */
  noRepair?: boolean;
  /** Goods on the ground: districts, buildings and the city draw from here. */
  stock: Stock;
  /** Goods in orbit: orbital structures, ships and freight draw from here. Research is data and always lands on the surface. */
  orbitStock: Stock;
  /** Standing launch orders, run every month within the colony's launch capacity. */
  lifts: Lift[];
  /** The depot's capacity split per good, in percent (DEPOT.shares where unset; together at most 100). */
  shares?: Partial<Record<Resource, number>>;
  /** Per good, whether the planet feeds its depot share or drains it (feeds where unset). See DEPOT in data.ts. */
  plan?: Partial<Record<Resource, Plan>>;
  /** Construction queue: the colony's builders (builders()) work the first orders that have their goods; the rest wait.
   *  Costs are paid when ordered. */
  queue: Order[];
  /** Goods in the other depots of this system (set by the empire each month; not this planet's to spend directly,
   *  but orders can count on them: freighters bring them here). */
  nearby?: Stock;
  /** What this depot's requests need kept in orbit (waiting builds and yards, orbital upkeep; set by the empire each month).
   *  Goods up to this amount are never sent down to make room. Without it, the queue's waiting goods count. */
  wants?: Partial<Stock>;
  techs: string[];
  /** An enemy fleet holds this colony's orbit (set by the empire each month, see war.ts): freighters can't reach the depot.
   *  How deep it holds is `siege`: high (1) only that, low (0, the default) also stops
   *  the shipyards and launches, and raids the depot. The surface economy always runs. */
  blockaded?: boolean;
  /** Orbitals occupied by an enemy's zone of control (zones.ts), as "block-layer": switched off. */
  occupied?: string[];
  /** Occupied orbitals with an enemy warship sitting right in their slot, and the month that began (zones.ts): after
   *  ZONE.capture months it is that side's, if it has a colony on this ring to hold it. */
  seized?: Record<string, number>;
  siege?: Layer;
  /** Ground war (ground.ts): this colony's garrison (raised by its cities): it defends every block the colony holds and
   *  never attacks. Troops that land, or are mustered from it, stand on the ring as `stacks` and move by orders. */
  units?: number;
  stacks?: Stack[];
  /** Damage on the garrison's tanks and mechs, as Stack.wear. */
  wear?: number;
  /** Troops in training (ground.ts recruit): `left` months to go; at 0 they wait for pops to draft. Orders on one
   *  block are trained one after another. */
  training?: { block: number; unit: UnitId; left: number }[];
  /** A colony that began as a troop landing (ground.ts), not a colony ship: if it falls, the invasion failed (the news
   *  says the landing force was wiped out, never that a colony fell), even if it took cities on the way. */
  beachhead?: boolean;
  /** Specialist troops (armor, engineers, commandos, artillery), trained by buildings. */
  troops?: Troops;
  /** Population: one number for the colony (fractions grow into whole pops). Housing comes from blocks that give workers
   *  (cities), jobs from blocks that take them. Undefined (hand-built test states) means "exactly as many as housing". */
  pops?: number;
  /** The whole pop count last reported in the log (undefined: the count now). Growth is news once it passes this and a
   *  fall once a whole pop below it, so a count hovering round a whole number isn't news every month. */
  popsShown?: number;
  /** Power stored in the colony's Battery Banks (up to their capacity). */
  charge?: number;
  /** Blocks switched off by hand: they draw no power and do nothing (housing halved), so the rest stays lit. */
  off?: number[];
  /** A rival colony saving up for its best build: it doesn't weigh its options again before this month (ai.ts aiBuild). */
  aiRest?: number;
  /** It was already short (of power or a good) when it began that rest, so running short doesn't break it. */
  aiRestPinched?: boolean;
  /** Months left of a solar flare: generators at half. */
  flare?: number;
  /** Last month ended with blocks shed for want of power (so the log says so once, not every month). */
  browned?: boolean;
  /** Sea level, temperature and air (climate.ts); undefined on rings and belts: no climate. */
  climate?: Climate;
  /** Degrees this colony's own industry, plants and taps added this month, for syncing a shared world's warming. */
  warmAdd?: number;
  /** Heat left in the planet's molten core (core.ts); undefined = untouched (full). Shared planets keep it in step. */
  core?: number;
  /** Heat this colony's taps drew this month, for syncing a shared core (cleared by the sync). */
  coreDrain?: number;
  /** Levy: cities raise infantry faster and keep more, drafting pops for it. */
  levy?: boolean;
  /** Unrest (0..1, pops.ts): builds while happiness is low, slows every job (HAPPY.slow at 1); full unrest on a shared
   *  planet makes a city defect to a happier neighbour. */
  unrest?: number;
  /** Happiness as the pops feel it (pops.ts): eases toward what the colony gives (happiness().target) by HAPPY.ease a
   *  month, so it never jumps. Undefined: exactly the target. */
  mood?: number;
  /** War scars: months left of the fear that fighting or bombardment on this planet left (happiness, HAPPY.scars). */
  scars?: number;
  /** Old automatic front progress (before ground stacks, save v22); unused, kept so old saves type-check. */
  push?: Record<string, number>;
  tick: number;
  /** Recent happenings, newest last (capped). The UI shows new entries as toasts. */
  log: LogEntry[];
  /** Month of the next random event. */
  nextEvent: number;
}

export type Plan = "feed" | "drain";
/** A standing order to move goods between the surface and orbit every month (up draws power at the launch site; down is free). */
export interface Lift { resource: Resource; amount: number; up: boolean }
/** A paid build waiting for (or under) construction. */
export interface Order {
  action: Action; left: number; total: number;
  /** What was taken so far (refunded on cancel). */
  paid: { surface: Partial<Stock>; orbit: Partial<Stock> };
  /** Orbital goods still to arrive at this depot before work can start (freighters bring them from other depots). */
  waiting?: Partial<Stock>;
}

export type Action =
  | { kind: "district"; id: string; block: number }
  | { kind: "building"; id: string; block: number }
  | { kind: "terrain"; id: string; block: number }
  | { kind: "demolish"; block: number }
  | { kind: "dig"; block: number }
  | { kind: "scan"; block: number }
  | { kind: "land"; block: number }
  /** The colony ship in orbit: fly to `block` (and touch down there with `land`). */
  | { kind: "fly"; block: number; land?: boolean }
  /** The colony ship in orbit: drop to low orbit (deep scans) or climb to high (surface surveys). */
  | { kind: "altitude"; low: boolean }
  /** Level up; a city reaching LEVELS.focus picks its specialization with it (`focus`, ring.ts picksSpec). */
  | { kind: "upgrade"; block: number; focus?: string }
  /** Change the specialization of a city of level LEVELS.focus or more. */
  | { kind: "focus"; id: string; block: number }
  | { kind: "orbital"; id: string; block: number; layer: Layer }
  | { kind: "deorbit"; block: number; layer: Layer }
  | { kind: "research"; id: string }
  /** Ring habitats: add two segments, one right after `block` and one right after its lane partner, so every lane keeps
   *  its pair (Tijmen 2026-12-16: you place where the ring grows). */
  | { kind: "extend"; block: number };
