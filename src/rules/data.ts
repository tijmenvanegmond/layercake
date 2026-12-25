// All game content lives here. Change balance by editing these tables; the engine reads nothing else.
// Ported from the Stellaris mod's tools/generate.py (terrain, districts, buildings, terrain bonuses,
// synergies, techs, terrain actions), with Stellaris jobs/modifiers turned into direct per-tick yields.
import type {
  Body, BodyDef, BuildingDef, CityFocusDef, DepositDef, RuinFindDef, TroopDef, EventDef, OrbitalDef, OrbitSynergyDef, SkyLinkDef, DigDef, DistrictDef, PlanetClassDef, Resource, StarDef, Stock, SynergyDef, TechBranchDef, TechDef,
  TerrainActionDef, TerrainBonusDef, TerrainDef, Atmo, Band, Zone,
} from "./types.ts";

export const MAX_HEIGHT = 3;
/** Neighbours this many levels apart (or more) are separated by a cliff and share no synergies. */
export const CLIFF = 2;

export const TERRAIN: TerrainDef[] = [
  { id: "plains", name: "Plains", color: "#a08a5a", heights: [1, 1, 2], deposits: { minerals: 0.12, crystals: 0.04, oil: 0.1 } },
  { id: "fertile", name: "Fertile Soil", color: "#5f8f3e", heights: [1], deposits: { minerals: 0.06 } },
  { id: "mountain", name: "Mountains", color: "#7d7480", heights: [3], deposits: { minerals: 0.5, crystals: 0.12 } },
  { id: "water", name: "Water", color: "#2f6fa8", needsTech: "ocean_platforms", heights: [0], deposits: { oil: 0.2 } },
  { id: "ore", name: "Ore Vein", color: "#9a4f3a", heights: [1, 2], deposits: { minerals: 1 } },
  { id: "geothermal", name: "Geothermal Vent", color: "#c9762a", heights: [1, 2], deposits: { crystals: 0.25 } },
  // Features: blockers you clear, tap or keep. Each one is a choice, not just a hole in the map.
  { id: "volcano", name: "Volcano", color: "#a8402c", heights: [2, 3], deposits: { crystals: 0.35, minerals: 0.2 },
    blocker: "A live volcano: nothing settles on it until Lava Foundations. Keep it for energy (Magma Taps) and minerals (Volcanic Drilling)",
    buildTech: "lava_foundations",
    keep: [{ effect: { add: { energy: 3 } }, desc: "Magma Taps: kept volcano +3 energy", tech: "magma_taps" },
      { effect: { add: { minerals: 2, research: 1 } }, desc: "Volcanic Drilling: kept volcano +2 minerals, +1 research", tech: "volcanic_drilling" }] },
  { id: "jungle", name: "Jungle", color: "#2e6b3c", heights: [1], deposits: { minerals: 0.05, oil: 0.08 },
    blocker: "Dense jungle: clear it first, or keep it for food and research",
    keep: [{ effect: { add: { food: 1 } }, desc: "Kept jungle: +1 food" },
      { effect: { add: { research: 1 } }, desc: "Xenobotany: kept jungle +1 research", tech: "xenobotany" }] },
  { id: "ice", name: "Ice Sheet", color: "#bcdbe8", heights: [1, 2], deposits: { minerals: 0.1, crystals: 0.06 },
    blocker: "A glacier: thaw it into plains, mine it (Cold Works), or keep it for meltwater",
    buildTech: "cold_works",
    keep: [{ effect: { add: { food: 1 } }, desc: "Kept ice: +1 food (meltwater)" }] },
  { id: "swamp", name: "Swamp", color: "#4f5e36", heights: [0, 1], deposits: { oil: 0.3 },
    blocker: "Swamp: drain it into plains first, or keep it for its gas",
    keep: [{ effect: { add: { energy: 1 } }, desc: "Kept swamp: +1 energy (gas)" }] },
  { id: "crater", name: "Crater", color: "#6e5d50", heights: [0, 1], deposits: { minerals: 0.45, crystals: 0.3 } },
  { id: "ruins", name: "Ruins", color: "#8d7f62", heights: [1, 2], deposits: { minerals: 0.1 },
    blocker: "Ruins of an older people: excavate them once for what they hold, or keep them for steady research",
    keep: [{ effect: { add: { research: 1 } }, desc: "Kept ruins: +1 research" }] },
  // Features that need research before you can clear them: until then, keep them and live with them
  { id: "toxic_marsh", name: "Toxic Marsh", color: "#7a8a2a", heights: [0, 1], deposits: { oil: 0.25, crystals: 0.05 },
    blocker: "A toxic marsh: its fumes cost neighbouring cities and farms. Bioremediation turns it into fertile soil",
    keep: [{ effect: { add: { research: 1 } }, desc: "Kept marsh: +1 research (toxin samples)" },
      { effect: { add: { energy: 2 } }, desc: "Bioremediation: kept marsh +2 energy (digesters)", tech: "bioremediation" }] },
  { id: "crystal_spires", name: "Crystal Spires", color: "#b48ce0", heights: [2, 3], deposits: { crystals: 0.8 },
    blocker: "Crystal spires: they hum with research and boost labs next door. Resonance Cutting harvests them for a windfall",
    keep: [{ effect: { add: { research: 2 } }, desc: "Kept spires: +2 research" }] },
  { id: "chasm", name: "Chasm", color: "#3e3448", heights: [0], deposits: { minerals: 0.5, crystals: 0.1 },
    blocker: "A chasm: a cliff to both sides. Deep Core Sensors mine its walls; Deep Excavation fills it in",
    keep: [{ effect: { add: { minerals: 3 } }, desc: "Deep Core Sensors: kept chasm +3 minerals (exposed strata)", tech: "deep_core" }] },
  // Climate ground (climate.ts): never rolled, only made by a world's climate. Salt flats are old sea beds on a world
  // too hot for water; an ice shelf is a frozen sea, flat ground at the waterline that melts back into sea if warmed.
  { id: "salt_flat", name: "Salt Flats", color: "#d8cfb8", heights: [0], deposits: { crystals: 0.25, minerals: 0.1 } },
  { id: "shelf", name: "Ice Shelf", color: "#dcecf4", heights: [0], deposits: { oil: 0.15 } },
  { id: "wreck", name: "Crashed Starship", color: "#8a8e9a", heights: [1, 2], deposits: { minerals: 0.2 },
    blocker: "A crashed starship from before your time. Salvage Rigs strip it for alloys and research",
    keep: [{ effect: { add: { research: 1 } }, desc: "Kept wreck: +1 research (studying its drives)" }] },
];

export const DEPOSITS: DepositDef[] = [
  { id: "none", name: "Bare rock", color: "#2a2438" },
  { id: "minerals", name: "Mineral deposit", color: "#b0603e" },
  { id: "crystals", name: "Rare crystals", color: "#a46be0" },
  { id: "oil", name: "Oil field", color: "#3d3a4a" },
];

export const DISTRICTS: DistrictDef[] = [
  { id: "city", name: "City", short: "Ci", color: "#d9d4c7", terrain: ["plains", "fertile", "mountain", "water", "salt_flat", "shelf"], cost: 150,
    yield: { workers: 4, energy: -1 } },
  { id: "industry", name: "Industrial", short: "In", color: "#c0563f", terrain: ["plains", "fertile", "ore", "water", "salt_flat", "shelf"], cost: 150,
    yield: { workers: -2, minerals: -2, energy: -1, alloys: 2 } },
  { id: "farm", name: "Agricultural", short: "Ag", color: "#79b84a", terrain: ["plains", "fertile", "water", "shelf"], terrainTech: { shelf: "cold_works" }, cost: 100,
    yield: { workers: -2, food: 4 } },
  { id: "mine", name: "Mining", short: "Mi", color: "#9a8fa6", terrain: ["mountain", "ore", "crater", "volcano", "salt_flat", "ice", "shelf"], terrainTech: { shelf: "cold_works" }, anyDeposit: true, cost: 100,
    yield: { workers: -2, minerals: 4, energy: -1 } },
  { id: "energy", name: "Generator", short: "En", color: "#e8c33a", terrain: ["plains", "mountain", "geothermal", "volcano", "water", "salt_flat", "shelf"], cost: 100,
    yield: { workers: -2, energy: 4 } },
  // Military (Tijmen 2026-12-10): barracks, bunkers, flak, domes and the orbital cannon go here and nowhere else.
  // A bare one comes with a base garrison of 4 infantry (Tijmen 2026-12-11: drafted at once when it is built), holds
  // that many more, raises infantry like a city of its level, and takes the enemy a month longer.
  { id: "military", name: "Military", short: "Mil", color: "#8a6a5a", terrain: ["plains", "fertile", "mountain", "ore", "crater", "salt_flat", "shelf"], cost: 100,
    yield: { workers: -1, energy: -1 }, garrison: 4, fort: 1, slots: [0, 1, 2, 3] }, // a slot per level (Tijmen 2026-12-13)
];

export const BUILDINGS: BuildingDef[] = [
  { id: "arcology", name: "Arcology", short: "Arc", districts: ["city"], cost: 200, tech: "arcology_project",
    effect: { add: { workers: 3, energy: -1 } }, desc: "+3 workers" },
  { id: "observatory", name: "Observatory", short: "Obs", districts: ["city"], spec: "science", cost: 150,
    effect: { add: { research: 1, energy: -1 } }, desc: "+1 research, +1 more per height level" },
  { id: "spaceport", name: "Spaceport", short: "Spt", districts: ["city"], spec: "market", cost: 250, tech: "orbital_logistics", orbitDiscount: 0.3,
    effect: { add: { alloys: 1, energy: -2 } }, desc: "+1 alloy; orbit over this block costs 30% less" },
  { id: "lab", name: "Research Campus", short: "Lab", districts: ["city"], spec: "science", cost: 150,
    effect: { add: { workers: -1, research: 3, energy: -1 } }, desc: "+3 research" },
  { id: "park", name: "Biosphere Park", short: "Prk", districts: ["city"], cost: 100,
    effect: { add: { workers: 1, food: 1 } }, happy: 8, desc: "+1 worker, +1 food, +8 happiness" },
  { id: "foundry", name: "Foundry", short: "Fnd", districts: ["industry"], spec: "foundry", cost: 200,
    effect: { add: { workers: -1, minerals: -1, alloys: 2 } }, desc: "+2 alloys from 1 mineral" },
  { id: "recycler", name: "Recycler", short: "Rcy", districts: ["industry"], cost: 150,
    effect: { add: { minerals: 2 } }, desc: "+2 minerals" },
  { id: "purifier", name: "Water Purifier", short: "Pur", districts: ["farm"], cost: 100,
    effect: { add: { food: 2, energy: -1 } }, desc: "+2 food for 1 power" },
  { id: "smelter", name: "Smelter", short: "Sme", districts: ["mine"], spec: "foundry", cost: 200,
    effect: { add: { minerals: -2, energy: -1, alloys: 2 } }, desc: "Turns 2 minerals into 2 alloys on site" },
  { id: "battery", name: "Battery Bank", short: "Bat", districts: ["energy"], cost: 100, battery: 40,
    effect: {}, desc: "Stores 40 power: covers shortfalls and launches, refills from spare power" },
  { id: "hydroponics", name: "Hydroponics Bay", short: "Hyd", districts: ["farm"], spec: "farming", cost: 150,
    effect: { mult: { food: 0.5 } }, desc: "+50% food here" },
  { id: "refinery", name: "Ore Refinery", short: "Ref", districts: ["mine"], spec: "mining", cost: 150,
    effect: { mult: { minerals: 0.5 } }, desc: "+50% minerals here" },
  // Tijmen 2026-12-24: "mining building especially for oil/crystals?". A bare mine still works either deposit a little;
  // these work it properly: oil is power for its neighbours (and warms the world), crystals are research you can also sell.
  { id: "oil_rig", name: "Oil Rig", short: "Oil", districts: ["mine"], spec: "mining", deposit: "oil", cost: 150,
    effect: { add: { workers: -1, energy: 6 } }, desc: "+6 power from the oil field; fuels a Power Plant or industry next door. Slowly warms the planet" },
  { id: "crystal_harvester", name: "Crystal Harvester", short: "Cry", districts: ["mine"], spec: "mining", deposit: "crystals", cost: 200, credits: 2,
    effect: { add: { workers: -1, energy: -1, research: 3 } }, desc: "+3 research and +2 credits from the crystals; feeds a Research Campus next door" },
  // Tijmen 2026-12-24: "ship jumping a later game thing, for a special jumpfuel unit"
  { id: "fuel_refinery", name: "Fuel Refinery", short: "Fue", districts: ["industry"], tech: "jump_drive", cost: 300,
    effect: { add: { workers: -1, energy: -3, fuel: 2 } }, desc: "+2 jump fuel for 3 power; twice that beside an Oil Rig" },
  { id: "power_plant", name: "Power Plant", short: "Pwr", districts: ["energy"], cost: 150,
    effect: { mult: { energy: 0.5 } }, desc: "+50% power here" },
  // Tijmen 2026-12-16: "windmills (higher up the more energy)", then "it should've been a wind turbine". Needs no fuel and
  // no power of its own; on a peak it beats a Power Plant, at sea level it's barely worth the slot. Goes in fields too.
  { id: "wind_turbine", name: "Wind Turbine", short: "Wnd", districts: ["energy", "farm"], cost: 80, wind: true,
    effect: { add: { energy: 1 } }, desc: "+1 power, +1 more per height level: the higher, the windier. Thicker air, more wind" },
  // Climate (2026-12-18): power from the tide on a generator out at sea, the more shore beside it the better
  { id: "tidal", name: "Tidal Generator", short: "Tid", districts: ["energy"], cost: 80, terrain: ["water"], tidal: true,
    effect: { add: { energy: 1 } }, desc: "+1 power, +2 more for each shore beside it" },
  // Extreme ground (Tijmen 2026-12-24 "we need options to build on scorched and frozen lands")
  { id: "sun_mirrors", name: "Sun Mirrors", short: "Mir", districts: ["energy"], cost: 120, tech: "buried_cities", band: "scorched", mirrors: true,
    effect: { add: { energy: 2 } }, desc: "+2 power, +3 more for each bare scorched block of yours beside it" },
  { id: "solar_furnace", name: "Solar Furnace", short: "SFu", districts: ["industry"], spec: "foundry", cost: 200, tech: "buried_cities", band: "scorched",
    effect: { add: { workers: -1, minerals: -1, alloys: 3 } }, desc: "+3 alloys from 1 mineral, melted by the sun" },
  { id: "cryo_lab", name: "Cryo Lab", short: "Cry", districts: ["city"], spec: "science", cost: 200, tech: "cold_works", band: "frozen",
    effect: { add: { workers: -1, research: 5, energy: -2 } }, desc: "+5 research: computers that only run this cold" },
  { id: "vertical_farm", name: "Vertical Farm", short: "VFm", districts: ["city"], spec: "farming", cost: 150, tech: "vertical_farms",
    effect: { add: { food: 3, energy: -1 } }, desc: "+3 food in the city" },
  // planet tapping (core.ts): a bore down to the molten core. Big output, but it drains the planet's core for everyone on it
  // (2026-12-12, Tijmen "core draining isn't worth it": a burst of alloys, twice the drain; 2026-12-16 "too weak, no big
  // impact": twice the output again, the best single building in the game while the core lasts, and it drains it faster)
  { id: "core_tap", name: "Core Tap", short: "Tap", districts: ["mine", "energy"], spec: "mining", cost: 300, tech: "core_tap",
    terrain: ["volcano"], anyTerrainTech: "mantle_bores", core: true,
    effect: { add: { alloys: 8, minerals: 6, energy: 8 } }, desc: "+8 alloys, +6 minerals, +8 power smelted from the molten core, up to +50% while it is full, more on a volcanic world. Drains the core 3 a month" },
  // defences and barracks (ground war, ground.ts): military districts only
  { id: "flak_battery", name: "Flak Battery", short: "Flk", districts: ["military"], cost: 120, flak: 0.08, skyGuns: { attack: 6, arc: 2 },
    effect: { add: { energy: -1 } }, desc: "Shoots down 8% more of every landing on this planet, and hits enemy warships in low orbit up to 2 slots either side" },
  { id: "rocket_battery", name: "Rocket Battery", short: "Rkt", districts: ["military"], cost: 160, skyGuns: { attack: 8, arc: 4 },
    effect: { add: { energy: -1 } }, desc: "Rockets arc up at enemy warships in low orbit, up to 4 slots either side" },
  { id: "plasma_battery", name: "Plasma Battery", short: "Pls", districts: ["military"], spec: "citadel", cost: 240, tech: "war_orbital_defence", skyGuns: { attack: 14, arc: 2, high: true },
    effect: { add: { energy: -3 } }, desc: "Fires up into low and high orbit: hits enemy warships up to 2 slots either side" },
  { id: "bunker", name: "Bunker", short: "Bnk", districts: ["military"], cost: 100, fort: 2,
    effect: {}, desc: "The enemy needs 2 months more to take this block" },
  { id: "shield_dome", name: "Shield Dome", short: "Shd", districts: ["military"], spec: "citadel", cost: 220, tech: "war_orbital_defence", shield: 3,
    effect: { add: { energy: -2 } }, desc: "No landings within 3 blocks either side, and the enemy needs a month more to take them" },
  { id: "barracks", name: "Barracks", short: "Brk", districts: ["military"], cost: 120, garrison: 3, unlocks: ["engineer"],
    effect: { add: { food: -1 } }, desc: "+3 infantry in the garrison; recruit engineers on this planet" },
  { id: "war_factory", name: "War Factory", short: "WF", districts: ["military"], spec: "citadel", cost: 200, unlocks: ["armor", "mech"],
    effect: { add: { alloys: -1 } }, desc: "Recruit tanks on this planet, and mechs once you know Mech Walkers" },
  { id: "commando_school", name: "Commando School", short: "Cmd", districts: ["military"], spec: "citadel", cost: 180, tech: "war_ground_forces", unlocks: ["commando"],
    effect: { add: { energy: -1 } }, desc: "Recruit commandos on this planet" },
  { id: "artillery_park", name: "Artillery Park", short: "Art", districts: ["military"], cost: 130, unlocks: ["artillery"],
    effect: { add: { minerals: -1 } }, desc: "Recruit artillery on this planet: guns that shell enemy troops a block away" },
];

/** City specializations (Tijmen 2026-12-24: "I want the lvl3 city lvl up to be a specialization choice, mining, agriculture,
 *  science, citadel, foundry, each should unlock their associated buildings"): growing a city to LEVELS.focus picks one.
 *  The effect is on the city itself, its neighbour synergies are below (Match.focus), and it unlocks the BUILDINGS with its
 *  `spec` everywhere in its colony (ring.ts specialized). Forge, Academy and Military City became Foundry, Science and
 *  Citadel; Market stayed as a sixth (Tijmen: "leave it"). */
export const CITY_FOCI: CityFocusDef[] = [
  { id: "mining", name: "Mining City", short: "Min", color: "#b98a5e", desc: "+3 minerals; a mine next door +50% minerals",
    effect: { add: { minerals: 3, energy: -1 } } },
  { id: "farming", name: "Farm City", short: "Frm", color: "#79b84a", desc: "+3 food; a farm next door +50% food",
    effect: { add: { food: 3, energy: -1 } } },
  { id: "science", name: "Science City", short: "Sci", color: "#6fa8e8", desc: "+3 research; +2 more next to a mine (core samples)",
    effect: { add: { research: 3, energy: -1 } } },
  // takes military buildings in its slots and recruits armies like a military district (Tijmen 2026-12-18)
  { id: "citadel", name: "Citadel", short: "Cit", color: "#b08070", military: true,
    desc: "Takes military buildings and recruits armies like a military district; +4 infantry, 2 months more to take, flak; +2 infantry next to a military district",
    effect: { add: { workers: -1 } }, garrison: 4, fort: 2, flak: 0.04 },
  { id: "foundry", name: "Foundry City", short: "Fnd", color: "#e0703a", desc: "+2 alloys from 1 mineral; neighbouring industry +50% alloys",
    effect: { add: { alloys: 2, minerals: -1, energy: -1 } } },
  { id: "market", name: "Market City", short: "Mkt", color: "#e8c95a", desc: "+3 credits a month; +2 next to a farm, +1 next to industry; +5 happiness",
    effect: {}, credits: 3, happy: 5 },
];
/** District levels (Tijmen 2026-12-11: "a level system which adds extras instead of a separate unlock for 2 buildings";
 *  "maybe only 3 for districts, 5 for cities"). Every district starts at level 1 and levels up with an "upgrade" order:
 *  districts up to `max`, cities up to CITY.maxLevel. A city's level is also its size (reach, housing, garrison, street
 *  fighting: CITY); other districts grow their own output. What each level adds is in LEVEL_PERKS, the numbers are here. */
export const LEVELS = {
  max: 3,
  /** Non-city districts: level L costs the district's cost * mult[L] minerals (cities pay CITY.upgradeCost[L]). */
  mult: [0, 0, 0.8, 1.5],
  /** Alloys a city pays for level L, on top. */
  alloys: [0, 0, 0, 0, 30, 60],
  /** Pops the colony needs before a non-city district reaches level L: more output means more jobs to fill. */
  pops: [0, 0, 0, 6],
  /** Non-city districts: their own yield (jobs and upkeep too) times this at level L. A Military district's garrison too. */
  output: [0, 1, 1.5, 1.5],
  /** The level that brings the second building slot. */
  slot2: 3,
  /** The city level that is a choice of specialization (Tijmen 2026-12-24; was a separate focus from level 2). */
  focus: 3,
  /** Hub level (districts at hub, cities at cityHub): synergies landing on the block count hubBoost more (gains only),
   *  and it takes hubFort months longer to take. */
  hub: 3, cityHub: 4, hubBoost: 0.5, hubFort: 1,
  /** A city's top level: its specialization counts perkFocus times. */
  perk: 5, perkFocus: 2,
  /** City levels from techLevel up need this tech. */
  tech: "dense_zoning", techLevel: 5,
  /** Changing a city's specialization costs this many minerals (a level 3 city from before that has none picks free). */
  focusCost: 200,
};
/** What each district level adds, for the menu (the numbers are in LEVELS and CITY). */
export const LEVEL_PERKS: { level: number; text?: string; military?: string; city: string }[] = [
  { level: 2, text: "+50% output (and jobs)", military: "Second building slot, +50% garrison, recruits bigger armies", city: "+2 housing, +1 reach, a school: +2 research" },
  { level: 3, text: "Second building slot; hub: synergies here +50%, a month longer to take", military: "Third building slot; hub: synergies here +50%, a month longer to take", city: "+2 housing, +1 reach, second building slot, picks a specialization that unlocks its buildings" },
  { level: 4, city: "+2 housing, +1 reach, hub: synergies here +50%, a month longer to take" },
  { level: 5, city: "+2 housing, +1 reach, its specialization counts double" },
];

/** Excavating ruins pays out one of these (seeded per block: a deep scan shows which). */
export const RUIN_FINDS: RuinFindDef[] = [
  { id: "archive", weight: 3, gain: { research: 120 }, text: "an archive of the old builders: +120 research" },
  { id: "cache", weight: 2, gain: { alloys: 60 }, text: "a sealed alloy cache: +60 alloys" },
  { id: "seeds", weight: 2, gain: { food: 150 }, text: "a seed vault: +150 food" },
  { id: "quarry", weight: 2, gain: { minerals: 220 }, text: "cut stone stacked for a city never built: +220 minerals" },
  { id: "dust", weight: 1, gain: { minerals: 40 }, text: "nothing but dust and broken stone: +40 minerals" },
];

export const TERRAIN_BONUSES: TerrainBonusDef[] = [
  { district: "farm", terrain: "fertile", effect: { add: { food: 2 } }, desc: "Farm on fertile soil: +2 food" },
  { district: "mine", deposit: "minerals", effect: { add: { minerals: 2 } }, desc: "Mine on a mineral deposit: +2 minerals" },
  { district: "mine", deposit: "crystals", effect: { add: { research: 3 } }, desc: "Mine on rare crystals: +3 research" },
  { district: "mine", terrain: "ore", effect: { add: { minerals: 1 } }, desc: "Surface ore vein: +1 mineral" },
  { district: "energy", minHeight: 2, perLevel: true, effect: { add: { energy: 1 } }, desc: "Wind on high ground: +1 energy per level above 1" },
  { district: "farm", minHeight: 3, effect: { mult: { food: -0.5 } }, desc: "Farming on peaks: -50% food" },
  { district: "energy", terrain: "geothermal", effect: { add: { energy: 3 } }, desc: "Generator on a vent: +3 energy" },
  { district: "energy", terrain: "volcano", effect: { add: { energy: 4 } }, desc: "Generator on a volcano: +4 energy (lava heat)" },
  { district: "industry", terrain: "volcano", effect: { add: { alloys: 1 } }, desc: "Industry on a volcano: +1 alloy (forge heat)" },
  { district: "mine", terrain: "ice", effect: { add: { food: 3 }, mult: { minerals: -0.5 } }, desc: "Ice mine: +3 food (meltwater), half the ore" },
  { district: "mine", terrain: "shelf", effect: { add: { food: 3 }, mult: { minerals: -0.5 } }, desc: "Ice mine: +3 food (meltwater), half the ore" },
  { district: "mine", terrain: "mountain", effect: { add: { minerals: 1 } }, desc: "Mine in the mountains: +1 mineral" },
  { district: "city", terrain: "mountain", effect: { add: { workers: -1 } }, desc: "City in the mountains: -1 worker" },
  { district: "farm", terrain: "water", effect: { add: { food: 1 } }, desc: "Aquaculture: +1 food" },
  { district: "mine", deposit: "oil", effect: { add: { energy: 5 }, mult: { minerals: -0.75 } }, desc: "Oil well: +5 energy, little ore" },
  { district: "energy", building: "wind_turbine", minHeight: 1, perLevel: true, effect: { add: { energy: 1 } }, desc: "Wind Turbine up high: +1 power per height level" },
  { district: "farm", building: "wind_turbine", minHeight: 1, perLevel: true, effect: { add: { energy: 1 } }, desc: "Wind Turbine up high: +1 power per height level" },
  { district: "city", building: "observatory", minHeight: 1, perLevel: true, effect: { add: { research: 1 } }, desc: "Observatory up high: +1 research per height level" },
  // from research
  { district: "mine", deposit: "minerals", tech: "prospecting", effect: { add: { minerals: 1 } }, desc: "Prospecting: +1 mineral on a deposit" },
  { district: "farm", terrain: "fertile", tech: "soil_science", effect: { add: { food: 1 } }, desc: "Soil Science: +1 food on fertile soil" },
  { district: "city", building: "arcology", tech: "dense_living", effect: { add: { workers: 2 } }, desc: "Dense Living: Arcology +2 workers" },
  { district: "energy", terrain: "geothermal", tech: "geothermal_taps", effect: { add: { energy: 2 } }, desc: "Geothermal Taps: +2 energy on a vent" },
  { district: "mine", deposit: "crystals", tech: "crystal_lattices", effect: { add: { research: 2 } }, desc: "Crystal Lattices: +2 research on crystals" },
];

export const SYNERGIES: SynergyDef[] = [
  { id: "ore_feed", name: "Ore feed", a: { district: "mine" }, b: { building: "foundry" },
    onB: { add: { alloys: 2 } }, desc: "Mine next to a Foundry: Foundry +2 alloys" },
  { id: "campus", name: "Campus", a: { building: "lab" }, b: { building: "lab" },
    onA: { add: { research: 2 } }, onB: { add: { research: 2 } }, desc: "Two Research Campuses side by side: +2 research each" },
  { id: "smog", name: "Smog", a: { district: "industry" }, b: { district: "farm" }, bad: true,
    onB: { mult: { food: -0.25 } }, desc: "Industry next to a farm: farm -25% food" },
  { id: "green_belt", name: "Green belt", a: { building: "park" }, b: { building: "arcology" },
    onB: { add: { workers: 2 } }, desc: "Park next to an Arcology: Arcology +2 workers" },
  { id: "grid_tie", name: "Grid tie", a: { building: "power_plant" }, b: { district: "industry" },
    onB: { add: { alloys: 1 } }, desc: "Power Plant next to industry: +1 alloy" },
  { id: "irrigation", name: "Irrigation", a: { terrain: "water" }, b: { district: "farm" },
    onB: { add: { food: 1 } }, desc: "Farm next to water: +1 food" },
  { id: "dust", name: "Mining dust", a: { district: "mine" }, b: { district: "city" }, bad: true,
    onB: { add: { workers: -1 } }, desc: "Mine next to a city: city -1 worker" },
  { id: "vent_tap", name: "Vent tap", a: { terrain: "geothermal" }, b: { district: "industry" },
    onB: { mult: { alloys: 0.25 } }, desc: "Industry next to a vent: +25% alloys" },
  { id: "commute", name: "Commuters", a: { district: "city" }, b: { district: "industry" },
    onB: { add: { alloys: 1 } }, desc: "City next to industry: +1 alloy" },
  { id: "pipeline", name: "Pipeline", a: { district: "mine", deposit: "oil" }, b: { district: "industry" },
    onB: { add: { alloys: 1, energy: 1 } }, desc: "Oil well next to industry: +1 alloy, +1 energy" },
  { id: "fuel_line", name: "Fuel line", a: { building: "oil_rig" }, b: { building: "power_plant" },
    onB: { add: { energy: 3 } }, desc: "Oil Rig next to a Power Plant: +3 power" },
  { id: "petrochemicals", name: "Petrochemicals", a: { building: "oil_rig" }, b: { district: "industry" },
    onB: { add: { alloys: 1 } }, desc: "Oil Rig next to industry: +1 alloy" },
  { id: "deep_wells", name: "Deep wells", a: { building: "oil_rig" }, b: { building: "fuel_refinery" },
    onB: { add: { fuel: 2 } }, desc: "Oil Rig next to a Fuel Refinery: +2 jump fuel" },
  { id: "lens_works", name: "Lens works", a: { building: "crystal_harvester" }, b: { building: "lab" },
    onB: { add: { research: 2 } }, desc: "Crystal Harvester next to a Research Campus: +2 research" },
  { id: "skyline", name: "Skyline", a: { building: "arcology" }, b: { building: "arcology" },
    onA: { add: { workers: 1 } }, onB: { add: { workers: 1 } }, desc: "Arcologies side by side: +1 worker each" },
  { id: "star_lab", name: "Star lab", a: { building: "observatory" }, b: { building: "lab" },
    onB: { add: { research: 2 } }, desc: "Observatory next to a Research Campus: +2 research" },
  { id: "waste_heat", name: "Waste heat", a: { building: "power_plant" }, b: { district: "farm" },
    onB: { add: { food: 2 } }, desc: "Power Plant warms a neighbouring farm: +2 food" },
  // features
  { id: "ash_soil", name: "Ash soil", a: { terrain: "volcano" }, b: { district: "farm" },
    onB: { add: { food: 1 } }, desc: "Farm next to a volcano: +1 food from the ash" },
  { id: "miasma", name: "Miasma", a: { terrain: "swamp" }, b: { district: "city" }, bad: true,
    onB: { add: { workers: -1 } }, desc: "Swamp next to a city: city -1 worker" },
  { id: "cold_snap", name: "Cold snap", a: { terrain: "ice" }, b: { district: "farm" }, bad: true,
    onB: { mult: { food: -0.25 } }, desc: "Ice next to a farm: farm -25% food" },
  { id: "drill_yard", name: "Drill yard", a: { district: "military" }, b: { district: "city" }, bad: true,
    onB: { add: { workers: -1 } }, desc: "Military district next to a city: city -1 worker (noise)" },
  { id: "fumes", name: "Toxic fumes", a: { terrain: "toxic_marsh" }, b: { district: "city" }, bad: true,
    onB: { add: { workers: -1 } }, desc: "Toxic marsh next to a city: city -1 worker" },
  { id: "fumes_farm", name: "Tainted fields", a: { terrain: "toxic_marsh" }, b: { district: "farm" }, bad: true,
    onB: { mult: { food: -0.25 } }, desc: "Toxic marsh next to a farm: farm -25% food" },
  { id: "resonance", name: "Resonance", a: { terrain: "crystal_spires" }, b: { building: "lab" },
    onB: { add: { research: 2 } }, desc: "Crystal spires next to a Research Campus: +2 research" },
  { id: "spire_sight", name: "Spire sight", a: { terrain: "crystal_spires" }, b: { building: "observatory" },
    onB: { add: { research: 1 } }, desc: "Crystal spires next to an Observatory: +1 research" },
  // terrain kept next door, and buildings that feed each other (2026-12-12: more links, terrain + building)
  { id: "cooling", name: "Cooling water", a: { terrain: "water" }, b: { building: "power_plant" },
    onB: { add: { energy: 2 } }, desc: "Power Plant next to water: +2 power" },
  { id: "ice_cooling", name: "Ice cooling", a: { terrain: "ice" }, b: { building: "power_plant" },
    onB: { add: { energy: 2 } }, desc: "Power Plant next to ice: +2 power" },
  { id: "hot_springs", name: "Hot springs", a: { terrain: "geothermal" }, b: { building: "park" },
    onB: { add: { workers: 2 } }, desc: "Biosphere Park next to a vent: +2 workers (spa town)" },
  { id: "scrap_drive", name: "Scrap drive", a: { district: "city" }, b: { building: "recycler" },
    onB: { add: { minerals: 2 } }, desc: "City next to a Recycler: Recycler +2 minerals" },
  { id: "hot_metal", name: "Hot metal", a: { building: "smelter" }, b: { building: "foundry" },
    onA: { add: { alloys: 1 } }, onB: { add: { alloys: 1 } }, desc: "Smelter next to a Foundry: +1 alloy each" },
  { id: "clean_water", name: "Clean water", a: { building: "purifier" }, b: { district: "city" },
    onB: { add: { workers: 1 } }, desc: "Water Purifier next to a city: city +1 worker" },
  { id: "microgrid", name: "Microgrid", a: { building: "battery" }, b: { district: "city" },
    onB: { add: { energy: 1 } }, desc: "Battery Bank next to a city: city +1 power" },
  { id: "salvage_yard", name: "Salvage yard", a: { terrain: "wreck" }, b: { district: "industry" },
    onB: { add: { alloys: 1 } }, desc: "Industry next to a crashed starship: +1 alloy (salvage)" },
  { id: "reverse_eng", name: "Reverse engineering", a: { terrain: "wreck" }, b: { building: "lab" },
    onB: { add: { research: 2 } }, desc: "Research Campus next to a crashed starship: +2 research" },
  { id: "dig_site", name: "Dig site", a: { terrain: "ruins" }, b: { building: "lab" },
    onB: { add: { research: 2 } }, desc: "Research Campus next to ruins: +2 research" },
  { id: "heritage", name: "Heritage walk", a: { terrain: "ruins" }, b: { building: "park" },
    onB: { add: { workers: 1, food: 1 } }, desc: "Biosphere Park next to ruins: +1 worker, +1 food" },
  { id: "field_station", name: "Field station", a: { terrain: "jungle" }, b: { building: "lab" },
    onB: { add: { research: 1 } }, desc: "Research Campus next to jungle: +1 research" },
  { id: "ejecta", name: "Ejecta", a: { terrain: "crater" }, b: { district: "mine" },
    onB: { add: { minerals: 1 } }, desc: "Mine next to a crater: +1 mineral (thrown-out rock)" },
  { id: "lookout", name: "Lookout", a: { building: "observatory" }, b: { district: "military" }, garrison: 2,
    desc: "Observatory next to a military district: +2 infantry (it sees them coming)" },
  { id: "pests", name: "Pests", a: { terrain: "jungle" }, b: { district: "farm" }, bad: true,
    onB: { add: { food: -1 } }, desc: "Jungle next to a farm: farm -1 food" },
  // Lateral Drilling: mines reach sideways into the deposits under the blocks next to them (Tijmen 2026-12-12)
  { id: "side_seam", name: "Side seam", a: { deposit: "minerals" }, b: { district: "mine" }, tech: "lateral_drilling", both: true,
    onB: { add: { minerals: 1 } }, desc: "Mine next to a mineral deposit: +1 mineral (Lateral Drilling)" },
  { id: "side_crystals", name: "Crystal drift", a: { deposit: "crystals" }, b: { district: "mine" }, tech: "lateral_drilling", both: true,
    onB: { add: { research: 1 } }, desc: "Mine next to rare crystals: +1 research (Lateral Drilling)" },
  { id: "side_oil", name: "Side well", a: { deposit: "oil" }, b: { district: "mine" }, tech: "lateral_drilling", both: true,
    onB: { add: { energy: 1 } }, desc: "Mine next to an oil field: +1 power (Lateral Drilling)" },
  // city specializations (CITY_FOCI)
  { id: "factory_town", name: "Factory town", a: { focus: "foundry" }, b: { district: "industry" },
    onB: { mult: { alloys: 0.5 } }, desc: "Foundry City next to industry: +50% alloys there" },
  { id: "core_samples", name: "Core samples", a: { focus: "science" }, b: { district: "mine" },
    onA: { add: { research: 2 } }, desc: "Science City next to a mine: +2 research" },
  { id: "market_days", name: "Market days", a: { focus: "market" }, b: { district: "farm" }, credits: 2,
    desc: "Market City next to a farm: +2 credits" },
  { id: "wholesale", name: "Wholesale", a: { focus: "market" }, b: { district: "industry" }, credits: 1,
    desc: "Market City next to industry: +1 credit" },
  { id: "farm_belt", name: "Farm belt", a: { focus: "farming" }, b: { district: "farm" },
    onB: { mult: { food: 0.5 } }, desc: "Farm City next to a farm: +50% food there" },
  { id: "pit_town", name: "Pit town", a: { focus: "mining" }, b: { district: "mine" },
    onB: { mult: { minerals: 0.5 } }, desc: "Mining City next to a mine: +50% minerals there" },
  { id: "bastion", name: "Bastion", a: { focus: "citadel" }, b: { district: "military" }, garrison: 2,
    onA: { add: { workers: 1 } }, desc: "Citadel next to a military district: +2 infantry, the drill yard's noise is muffled" },
  { id: "hum", name: "Grid hum", a: { district: "energy" }, b: { building: "park" }, bad: true,
    onB: { add: { workers: -1 } }, desc: "Generator next to a park: park -1 worker" },
];

// ------------------------------------------------------------------ research
// The tech tree is drawn as layers of a cake: Interstellar on top, Deep at the bottom. A tech's column is the length of
// its longest chain of requirements, so `requires` alone decides the layout. Research is pooled across the empire
// and goes into the queue (empire.ts); a tech's `cost` is research points.
export const TECH_BRANCHES: TechBranchDef[] = [
  { id: "interstellar", name: "Interstellar", color: "#b48cff", desc: "Survey ships, colony ships and reaching other stars" },
  { id: "orbit", name: "Orbit & logistics", color: "#7fa8ff", desc: "Launches, depots, freighters and orbital structures" },
  { id: "surface", name: "Surface", color: "#79b84a", desc: "Cities, farms and reshaping the ground" },
  { id: "deep", name: "Deep", color: "#c9762a", desc: "Mining, digging and the core" },
  { id: "military", name: "Military", color: "#e0607a", desc: "Fleets, sieges and surface fronts" },
  // PLACEHOLDER(trade): the rival-trade feature fills this branch. Keep the ids; remove `soon`.
  { id: "trade", name: "Trade", color: "#4fd1c5", desc: "Trading with rival factions", soon: "trade" },
];

export const TECHS: TechDef[] = [
  // Interstellar
  { id: "stellar_cartography", name: "Stellar Cartography", branch: "interstellar", cost: 60,
    desc: "Survey ships cost half.", mods: { surveyCostMult: 0.5 } },
  { id: "colony_pods", name: "Colony Pods", branch: "interstellar", cost: 140, requires: ["stellar_cartography"],
    desc: "Colony ships take 2 months less at the shipyard.", mods: { colonyShipMonths: 2 } },
  { id: "habitat_rings", name: "Habitat Rings", branch: "orbit", cost: 280, requires: ["elevator_theory"],
    desc: "Space Shipyards can build a Ring habitat: a spinning ring you live inside, extended two segments at a time." },
  { id: "tender_fleets", name: "Tender Fleets", branch: "interstellar", cost: 220, requires: ["colony_pods", "bulk_haulers"],
    desc: "Every new colony arrives with a second freighter.", mods: { tenders: 1 } },
  { id: "jump_drive", name: "Jump Drive", branch: "interstellar", cost: 450, requires: ["tender_fleets", "freight_lines"],
    desc: "Ships can jump to any charted system without a gate, there in a month, for jump fuel. Unlocks the Fuel Refinery that makes it, and Jump Struts: ring habitats with enough of them send ships far without fuel." },
  // Orbit & logistics
  { id: "wide_field", name: "Wide-Field Optics", branch: "orbit", cost: 60, desc: "Surveys reach 1 block further.", mods: { surveyScan: 1 } },
  { id: "orbital_logistics", name: "Orbital Logistics", branch: "orbit", cost: 100, desc: "Unlocks the Spaceport (needs a Market City) and the Zero-G Foundry." },
  { id: "compressed_storage", name: "Compressed Storage", branch: "orbit", cost: 120, requires: ["orbital_logistics"],
    desc: "Every depot holds 50% more.", mods: { depotMult: 0.5 } },
  { id: "bulk_haulers", name: "Bulk Haulers", branch: "orbit", cost: 150, requires: ["orbital_logistics"],
    desc: "Bulk Haulers replace your freighters: 6 containers instead of 4 (25 goods each)." },
  { id: "elevator_theory", name: "Elevator Theory", branch: "orbit", cost: 160, requires: ["orbital_logistics"], desc: "Unlocks the Space Elevator." },
  { id: "salvage_rigs", name: "Salvage Rigs", branch: "orbit", cost: 110, requires: ["orbital_logistics"],
    desc: "Crashed starships can be salvaged: +100 alloys and +50 research." },
  { id: "freight_lines", name: "Freight Lines", branch: "orbit", cost: 140, requires: ["orbital_logistics"],
    desc: "Launch capacity +50% at every colony, convoys between systems pay half the lane fee: room for farm and forge worlds to trade.", mods: { launchMult: 0.5, convoyFee: -0.5 } },
  { id: "jump_clippers", name: "Jump Clippers", branch: "orbit", cost: 240, requires: ["bulk_haulers", "freight_lines"],
    desc: "Jump Clippers replace your Bulk Haulers: 8 containers, and they fly twice as fast where there is no gate. With the Jump Drive, one can jump food to troops about to starve." },
  { id: "ironclads", name: "Ironclads", branch: "orbit", cost: 380, requires: ["jump_clippers", "war_orbital_defence"],
    desc: "Ironclads replace your Jump Clippers: 12 containers, and armour that takes them past enemy warships and through a high-orbit blockade." },
  { id: "mass_drivers", name: "Mass Drivers", branch: "orbit", cost: 220, requires: ["elevator_theory"],
    desc: "Every colony launches 20 more units a month.", mods: { launchUp: 20 } },
  // Surface
  { id: "ocean_platforms", name: "Ocean Platforms", branch: "surface", cost: 40, desc: "Districts can be built on water." },
  { id: "soil_science", name: "Soil Science", branch: "surface", cost: 50, desc: "Farms on fertile soil: +1 food." },
  { id: "arcology_project", name: "Arcology Project", branch: "surface", cost: 60, desc: "Unlocks the Arcology." },
  { id: "dense_zoning", name: "Dense Zoning", branch: "surface", cost: 80, requires: ["arcology_project"], desc: "Cities can grow to level 5, where their specialization counts double." },
  { id: "land_reclamation", name: "Land Reclamation", branch: "surface", cost: 120, requires: ["ocean_platforms"], desc: "Empty water can be drained into fertile soil." },
  { id: "vertical_farms", name: "Vertical Farms", branch: "surface", cost: 130, requires: ["soil_science", "arcology_project"], desc: "Unlocks the Vertical Farm, a city building (needs a Farm City)." },
  { id: "dense_living", name: "Dense Living", branch: "surface", cost: 200, requires: ["arcology_project"], desc: "Arcologies: +2 workers." },
  { id: "construction_drones", name: "Construction Drones", branch: "surface", cost: 110, requires: ["arcology_project"], mods: { builders: 1 },
    desc: "Every colony has one more builder: one more order goes up at the same time." },
  { id: "clearing_crews", name: "Clearing Crews", branch: "surface", cost: 70, mods: { clearMult: 0.5 },
    desc: "Clearing jungle, draining swamps and thawing ice take half as long." },
  { id: "xenobotany", name: "Xenobotany", branch: "surface", cost: 100, requires: ["soil_science"],
    desc: "Jungles you keep give +1 research." },
  { id: "bioremediation", name: "Bioremediation", branch: "surface", cost: 150, requires: ["xenobotany", "clearing_crews"],
    desc: "Toxic marshes can be cleaned into fertile soil; kept ones give +2 energy." },
  { id: "cold_works", name: "Cold Works", branch: "surface", cost: 80, requires: ["soil_science"],
    desc: "Building on frozen land: heated greenhouses for farms, mines on ice, and the Cryo Lab." },
  // Deep
  { id: "prospecting", name: "Prospecting", branch: "deep", cost: 40, desc: "Mines on mineral deposits: +1 mineral." },
  { id: "lateral_drilling", name: "Lateral Drilling", branch: "deep", cost: 90, requires: ["prospecting"], desc: "Mines tap the deposits under the blocks next to them: +1 mineral, research or power for each." },
  { id: "deep_excavation", name: "Deep Excavation", branch: "deep", cost: 80, requires: ["prospecting"], desc: "Mountain peaks (height 3) can be dug down." },
  { id: "deep_core", name: "Deep Core Sensors", branch: "deep", cost: 90, requires: ["prospecting"], desc: "Deep scans reach 1 block further.", mods: { deepScan: 1 } },
  { id: "buried_cities", name: "Buried Cities", branch: "deep", cost: 80, requires: ["prospecting"],
    desc: "Building on scorched land: cities dug in under the heat, Sun Mirrors and the Solar Furnace." },
  { id: "geothermal_taps", name: "Geothermal Taps", branch: "deep", cost: 140, requires: ["deep_excavation"], desc: "Generators on vents: +2 energy." },
  { id: "crystal_lattices", name: "Crystal Lattices", branch: "deep", cost: 150, requires: ["deep_core"], desc: "Mines on rare crystals: +2 research." },
  { id: "magma_taps", name: "Magma Taps", branch: "deep", cost: 110, requires: ["prospecting"],
    desc: "Volcanoes you keep give +3 energy." },
  { id: "volcanic_drilling", name: "Volcanic Drilling", branch: "deep", cost: 200, requires: ["magma_taps", "crystal_lattices"],
    desc: "Volcanoes you keep give +2 minerals and +1 research." },
  { id: "resonance_cutting", name: "Resonance Cutting", branch: "deep", cost: 180, requires: ["crystal_lattices"],
    desc: "Crystal spires can be harvested: +150 research and a crystal deposit left behind." },
  { id: "lava_foundations", name: "Lava Foundations", branch: "deep", cost: 150, requires: ["magma_taps"],
    desc: "Generators, mines and industry can be built on volcanoes (generators +4 power, industry +1 alloy there)." },
  { id: "core_tap", name: "Core Tap", branch: "deep", cost: 320, requires: ["lava_foundations", "geothermal_taps"],
    desc: "Unlocks the Core Tap on a volcano's mine or generator: big output that drains the planet's molten core." },
  { id: "heat_exchangers", name: "Heat Exchangers", branch: "deep", cost: 240, requires: ["core_tap"],
    desc: "Core Taps keep full output until the core is down to 25% (not 50%). The ground still quakes below 50%." },
  { id: "mantle_bores", name: "Mantle Bores", branch: "deep", cost: 400, requires: ["core_tap", "crystal_lattices"],
    desc: "Core Taps can go on any mine or generator, not only on volcanoes." },
  { id: "war_orbital_defence", name: "Orbital Defence", branch: "military", cost: 120,
    desc: "Unlocks Defence Platforms, the Orbital Cannon (on a military district) and the Shield Dome." },
  { id: "war_siege", name: "Siege Doctrine", branch: "military", cost: 200, requires: ["war_orbital_defence"], mods: { warshipMonths: 1 },
    desc: "Warships come off the slipway a month sooner (3 months instead of 4), the Siege Cannon, and the Fleet Yard (battleships)." },
  { id: "war_ground_forces", name: "Ground Forces", branch: "military", cost: 200, requires: ["war_orbital_defence"], mods: { troopUnits: 5 },
    desc: "Troop ships carry 15 infantry instead of 10, artillery reaches 2 blocks, and unlocks the Commando School." },
  { id: "war_mechs", name: "Mech Walkers", branch: "military", cost: 320, requires: ["war_ground_forces"],
    desc: "War Factories build mechs: towering walkers that climb straight up cliffs." },
  // PLACEHOLDER(trade): filled in by the rival-trade feature. Change desc, cost and requires freely; keep the ids stable.
  { id: "trade_charters", name: "Trade Charters", branch: "trade", cost: 100, requires: ["stellar_cartography"], soon: "trade",
    desc: "Placeholder: lane routes to a rival's depot under a pact." },
  { id: "trade_exchanges", name: "Commodity Exchanges", branch: "trade", cost: 180, requires: ["trade_charters", "compressed_storage"], soon: "trade",
    desc: "Placeholder: buy and sell goods at going rates." },
];

export const TERRAIN_ACTIONS: TerrainActionDef[] = [
  { id: "reclaim", name: "Reclaim", from: "water", to: "fertile", tech: "land_reclamation", cost: 80, minerals: 0, height: 1,
    desc: "Shallow sea (one level deep) to dry ground at the waterline" },
  { id: "clear_jungle", name: "Clear jungle", from: "jungle", to: "plains", cost: 30, minerals: 30, months: 6, clear: true,
    desc: "Fell the jungle into open plains (+30 minerals of timber). Slow: 6 months" },
  { id: "drain", name: "Drain swamp", from: "swamp", to: "plains", cost: 50, minerals: 0, height: 1, months: 5, clear: true,
    desc: "Drain the swamp into plains at height 1" },
  { id: "thaw", name: "Thaw ice", from: "ice", to: "plains", cost: 60, minerals: 0, gain: { food: 40 }, months: 5, clear: true,
    desc: "Melt the glacier down to plains (+40 food of meltwater)" },
  { id: "fill_crater", name: "Fill crater", from: "crater", to: "plains", cost: 40, minerals: 0, height: 1, months: 3,
    desc: "Level the crater into plains at height 1" },
  { id: "excavate", name: "Excavate ruins", from: "ruins", to: "plains", cost: 30, minerals: 0, months: 4, find: true,
    desc: "Dig the ruins out once for what they hold (a deep scan shows what), leaving plains" },
  { id: "detox", name: "Clean marsh", from: "toxic_marsh", to: "fertile", tech: "bioremediation", cost: 90, minerals: 0, height: 1, months: 6, clear: true,
    desc: "Clean the marsh into fertile soil at height 1. Slow: 6 months" },
  { id: "harvest_spires", name: "Harvest spires", from: "crystal_spires", to: "plains", tech: "resonance_cutting", cost: 60, minerals: 0, height: 2, months: 4,
    gain: { research: 150 }, deposit: "crystals", desc: "Cut the spires down (+150 research), leaving plains on a crystal deposit" },
  { id: "fill_chasm", name: "Fill chasm", from: "chasm", to: "plains", tech: "deep_excavation", cost: 120, minerals: 0, height: 1, months: 5,
    desc: "Fill the chasm into plains at height 1. Slow: 5 months" },
  { id: "salvage", name: "Salvage wreck", from: "wreck", to: "plains", tech: "salvage_rigs", cost: 40, minerals: 40, months: 4,
    gain: { alloys: 100, research: 50 }, desc: "Strip the wreck: +100 alloys, +50 research, +40 minerals of scrap, leaving plains" },
];

/** Dig: lower an empty block by one level. Mountains and ore veins become plains; any deposit is dug out for a one-off payout. */
export const DIG: DigDef = {
  cost: 20,
  minerals: 30,
  payout: { minerals: { minerals: 200 }, crystals: { research: 60 }, oil: { alloys: 60 } },
  highTech: { height: 3, tech: "deep_excavation" },
};

export const PLANET_CLASSES: PlanetClassDef[] = [
  { id: "continental", name: "Continental", zone: "temperate", color: "#4f9cff", desc: "Balanced land and sea.", weights: { plains: 30, fertile: 20, mountain: 10, water: 35, ore: 5, geothermal: 3, jungle: 5, swamp: 4, ruins: 2, crater: 2, volcano: 1, chasm: 1, wreck: 1 } },
  { id: "ocean", name: "Ocean", zone: "temperate", color: "#2f7fd8", desc: "Mostly sea with scattered islands. Rich in oil, hungry for Ocean Platforms.", weights: { plains: 14, fertile: 12, mountain: 4, water: 65, ore: 2, geothermal: 3, swamp: 5, ruins: 2, volcano: 2, toxic_marsh: 3 } },
  { id: "tropical", name: "Tropical", zone: "temperate", color: "#4fcf7a", desc: "Lush and fertile, few minerals. Jungle everywhere: clear it or live off it.", weights: { plains: 20, fertile: 40, mountain: 8, water: 25, ore: 2, geothermal: 5, jungle: 22, swamp: 8, ruins: 3, volcano: 2, toxic_marsh: 6 } },
  { id: "desert", name: "Desert", zone: "hot", color: "#ffb35c", desc: "Dry plains and ore, little food.", weights: { plains: 45, fertile: 8, mountain: 20, water: 5, ore: 12, geothermal: 8, crater: 6, ruins: 4, volcano: 2, chasm: 4, wreck: 2, crystal_spires: 2 } },
  { id: "volcanic", name: "Volcanic", zone: "hot", color: "#ff6a3d", desc: "Vents, peaks and live volcanoes: energy and cliffs.", weights: { plains: 20, fertile: 3, mountain: 30, water: 3, ore: 14, geothermal: 30, volcano: 16, crater: 5, chasm: 4, crystal_spires: 3 } },
  { id: "arctic", name: "Arctic", zone: "cold", color: "#bfe8ff", desc: "Frozen plains and mountains under ice sheets.", weights: { plains: 35, fertile: 8, mountain: 25, water: 15, ore: 10, geothermal: 5, ice: 22, crater: 4, ruins: 2, crystal_spires: 5, wreck: 1 } },
  // Not planets (PlanetClassDef.body): moons, asteroid belts and ringworlds. Their zone is unused.
  { id: "rock_moon", name: "Rocky moon", zone: "cold", body: "moon", color: "#a89c90", desc: "A small airless rock: ore, craters and cheap launches.", weights: { plains: 38, mountain: 18, ore: 16, crater: 20, ice: 4, geothermal: 3, chasm: 3, wreck: 2 } },
  { id: "ice_moon", name: "Ice moon", zone: "cold", body: "moon", color: "#cfe8f4", desc: "An ice shell over a hidden sea: thaw it for water and food.", weights: { plains: 24, ice: 30, water: 14, mountain: 8, ore: 6, geothermal: 8, crater: 6, crystal_spires: 3 } },
  { id: "lava_moon", name: "Tidal moon", zone: "hot", body: "moon", color: "#ff8a4a", desc: "Kneaded by its giant: vents and volcanoes everywhere, power to spare.", weights: { plains: 22, mountain: 14, ore: 12, geothermal: 30, volcano: 16, crater: 4 } },
  { id: "asteroid", name: "Asteroid belt", zone: "cold", body: "belt", color: "#9a8a7a", desc: "Loose rock round the star: no one lives here, but mining ships can work it.", weights: { plains: 24, ore: 34, mountain: 18, crater: 18, ice: 8, crystal_spires: 3, wreck: 2 } },
  { id: "ring_habitat", name: "Ring habitat", zone: "temperate", body: "ring", color: "#9fe0c8", desc: "A spinning ring you built, lived on from the inside. Nothing to mine: it is all made ground.", weights: { plains: 46, fertile: 30, water: 24 } },
  { id: "barren", name: "Barren", zone: "cold", color: "#b49a86", desc: "Dead rock full of ore and craters.", weights: { plains: 40, fertile: 5, mountain: 25, water: 5, ore: 15, geothermal: 10, crater: 14, ruins: 3, volcano: 3, chasm: 5, wreck: 3, crystal_spires: 2 } },
];

/** Star kinds. Luminosity scales where the temperate band sits (in AU, ~0.75-1.6 x sqrt(L)). */
export const STARS: StarDef[] = [
  { id: "red", name: "Red dwarf", color: "#ff7a5c", luminosity: 0.15, weight: 30 },
  { id: "orange", name: "Orange star", color: "#ffb15c", luminosity: 0.5, weight: 25 },
  { id: "yellow", name: "Yellow star", color: "#ffe27a", luminosity: 1, weight: 30 },
  { id: "white", name: "White star", color: "#f2f6ff", luminosity: 3, weight: 10 },
  { id: "blue", name: "Blue giant", color: "#8fb8ff", luminosity: 10, weight: 5 },
];
/** Colony ships: you start with one; more are built at a colony with a grown city. */
export const COLONY_SHIP = {
  start: 1,
  cost: { minerals: 200, alloys:100, food: 100 } as Partial<Stock>,
  minCityLevel: 2,
  /** Months in the shipyard. */
  buildMonths: 6,
};
/** The colony ship once it has landed (Tijmen 2026-12-17, "make colony ships actually land and be a special starting
 *  city"): it stands on its block as a Landing Site, a level 1 city that keeps the ship's kit (reactor, hydroponics,
 *  armoured hull), until its one upgrade unpacks it into a city of level `unpackTo` for `unpackCost` minerals. Tijmen
 *  2026-12-19: "unpack to a lvl 2 city for cheap" (was level 3 for 500): about half a level 2 upgrade (250), in 2 months.
 *  The city keeps the reactor and the hydroponics for good; the hull is cut up for it (its fort goes). */
export const LANDER = {
  name: "Landing Site",
  effect: { add: { energy: 3, food: 2 } },
  desc: "The colony ship's reactor and hydroponics: +3 power, +2 food",
  /** The hull, until it is unpacked: months longer to take. */
  fort: 1,
  unpackTo: 2,
  unpackCost: 120,
  /** Months the unpacking takes (an ordinary level 2 takes 4). */
  unpackMonths: 2,
  perk: "Unpacks into a level 2 city, cheap: +2 housing, +1 reach, a school; keeps the reactor and hydroponics, the hull goes",
};
/** Flight times in months: a base, plus distance from the star (in AU) to fly in and out of a system, plus each FTL lane hop.
 *  `slow`: a lane without a jump gate takes this many times a ship's perHop. */
export const TRAVEL = { base: 1, perAU: 0.6, perHop: 4, slow: 5 };
/** Moving through a system (src/rules/nav.ts). Distances are in system-map units: planets orbit 110-470 out from the
 *  star (log scale of their AU), and every lane ends at a jump point on the system's edge (jumpR), toward the system it
 *  leads to. Warships fly from their planet out to the jump point, along the lane (SHIP_CLASSES perHop months), and in
 *  from the far jump point to their planet; passing through a system means crossing it from one jump point to the next. */
export const NAV = {
  orbitMin: 110, orbitMax: 470, jumpR: 490,
  /** Months a frigate takes to cross a system's whole width (2 x jumpR); slower classes scale with their perHop. */
  cross: 1.5,
  /** A move inside a system shorter than this (months) is instant: changing layer, or hopping to a near planet. */
  instant: 0.34,
  /** Where an unknown planet counts as orbiting (estimates by system only). */
  typicalR: 300,
};
/** A jump gate, built by a shipyard at the jump point toward a neighbouring system: it jumps every ship (anyone's) out
 *  along that lane in `lane` months, without fuel; each way needs its own. */
export const GATE = { lane: 1, cost: { alloys: 60, minerals: 100 } as Partial<Stock>, months: 6 };
/** The galaxy: systems spaced around a ring, joined to their ring neighbours plus a few long FTL lanes across. */
export const GALAXY = { systems: 12, chords: 3, minChordGap: 3 };
/** A survey ship reveals one unknown system on an FTL lane from a system you know. */
export const SURVEY_SHIP = { cost: { alloys: 20, minerals: 40 } as Partial<Stock>, prepMonths: 1 };
/** Freight between systems costs this much more per unit (hauls inside a system are free). */
export const INTERSTELLAR_FREIGHT_MULT = 2;

/** Rival factions: AI empires on the same rules. Relations run -100..100. */
export const RIVALS = [
  { id: "veyl", name: "Veyl Concord", color: "#e0607a" },
  { id: "osk", name: "Osk Directorate", color: "#4fd1c5" },
];
export const DIPLOMACY = {
  /** Months between a rival's big decisions (ships, surveys). */
  thinkEvery: 12,
  /** Relation lost per month for each pair of colonies in the same or lane-adjacent systems. */
  friction: 0.25,
  /** Relation gained per month while a trade pact holds. */
  pactWarmth: 0.5,
  /** A pact needs at least this relation. */
  pactMin: -10,
  /** Research per month each colony gets from every trade pact. */
  pactResearch: 1,
  /** Settling a system the other side already holds costs this much relation. */
  intrusion: 20,
  /** Hostile below this. */
  hostile: -50,
  /** Without a shared border, a sour relation mends by this much a month (back up to 0). */
  cooling: 0.1,
};

/** Freight: freighters (hulls you build and own) carry one cargo per trip from orbit to orbit and fly back empty.
 *  Each colony's idle freighters serve its routes by priority, then balance its system if it shares. Hauls inside a
 *  system are free; trips between systems cost credits (creditsPerUnit x INTERSTELLAR_FREIGHT_MULT a unit). */
export const FREIGHT = {
  /** Goods in one container: a freighter's hold is a number of them, and its sprite shows each one (Tijmen 2026-12-24). */
  container: 25,
  creditsPerUnit: 0.2,
  /** Cargo per trip for a "fixed" route (capped by the hold). */
  amounts: [5, 10, 25, 50, 100, 200, 300],
  /** Stock levels for a "keep" route: top the destination up to this. */
  keepLevels: [100, 250, 500, 2000],
  /** In-system hauls wait until they can carry at least this much (or all that is asked, if less). */
  shareMin: 10,
  /** Automatic convoys between systems wait for a load of at least this much (or all that is asked, if less). */
  convoyMin: 20,
  /** The longest round trip (months) they make: for goods something waits for, and to top up a depot's share. */
  convoyFar: { need: 60, keep: 24 },
  /** Routes allowed out of one colony. */
  perColony: 4,
};
/** Warships: built at a colony's shipyard from orbital goods, they fly in stacks along FTL lanes (warships ignore
 *  blockades) and draw upkeep from their side's depots. See war.ts. */
export const WARSHIP = {
  cost: { alloys: 50, minerals: 50 } as Partial<Stock>,
  buildMonths: 4,
  hp: 30,
  /** Damage each ship deals per month of battle (focused on the weakest enemy ship). */
  attack: 10,
  /** Months per FTL lane hop (moving inside a system is free). */
  perHop: 3,
  /** Per ship per month, from a depot in the system or one lane away. */
  upkeep: { alloys: 0.75 } as Partial<Stock>,
  /** Hull points back per month at a system with one of your (unblockaded) colonies, when upkeep is paid. */
  repair: 5,
  /** Hull points lost per month out of supply. */
  attrition: 3,
};
/** Warship classes. Frigates are the WARSHIP numbers above: cheap, quick between systems. Cruisers are the line:
 *  three times the hull, hit harder, slow, and need a Drydock (shipyard level 2). Battleships (2026-12-12) are the
 *  siege ships: eight frigates of hull, very slow, and the heaviest bombs (a ship bombs for its attack); they need a
 *  Fleet Yard (level 3). `yard`: the shipyard size a class needs. A fleet flies at its slowest ship. */
export type ShipClass = "frigate" | "cruiser" | "battleship" | "transport" | "colony";
export const SHIP_CLASS_IDS: ShipClass[] = ["frigate", "cruiser", "battleship", "transport"];
export interface ShipClassDef {
  id: ShipClass; name: string; cost: Partial<Stock>; buildMonths: number; hp: number; attack: number; perHop: number;
  upkeep: Partial<Stock>; repair: number; desc: string; yard: number;
  /** Jump fuel it burns a lane when it jumps without a gate (jump.ts). */
  fuel: number;
  /** Blocks it covers either side of its slot, [low orbit, high orbit]: it blockades
   *  them, meets the drop pods over them, and fires at enemies within that many slots (formations.ts). */
  cover: [number, number];
  /** Troop transports (armies.ts): seats aboard, one per soldier (Ground Forces adds TechDef.mods.troopUnits). */
  hold?: number;
  /** Battleships (Tijmen 2026-12-19 "only battle ships reach past their sight line across the planet, with large
   *  powerful salvos"): instead of firing every month within reach, it fires one salvo every this many months, that
   *  much attack at once, at the heaviest enemy anywhere over the planet. */
  salvo?: number;
}
export const SHIP_CLASSES: Record<ShipClass, ShipClassDef> = {
  frigate: { id: "frigate", name: "Frigate", cost: WARSHIP.cost, buildMonths: WARSHIP.buildMonths, hp: WARSHIP.hp, attack: WARSHIP.attack, perHop: 1.5,
    upkeep: WARSHIP.upkeep, repair: WARSHIP.repair, desc: "Cheap and fast: raids, pickets and blockades", yard: 1, cover: [2, 3], fuel: 2 },
  cruiser: { id: "cruiser", name: "Cruiser", cost: { alloys: 140, minerals: 80 }, buildMonths: 7, hp: 90, attack: 25, perHop: 3,
    upkeep: { alloys: 2 }, repair: 8, desc: "Line ship: heavy hull and guns, slow. Needs a Drydock", yard: 2, cover: [2, 4], fuel: 4 },
  battleship: { id: "battleship", name: "Battleship", cost: { alloys: 320, minerals: 160 }, buildMonths: 12, hp: 240, attack: 55, perHop: 4.5,
    upkeep: { alloys: 4.5 }, repair: 12, desc: "Siege ship: heaviest hull and bombs, and a salvo every few months that reaches across the planet. Needs a Fleet Yard", yard: 3, cover: [3, 5], salvo: 3, fuel: 10 },
  // Tijmen 2026-12-18 ("make troop ships real ships"): a transport is a ship like any other. It joins a fleet, flies,
  // parks and can be shot down with whoever is aboard; empty, it comes back for the next army. No guns.
  transport: { id: "transport", name: "Transport", cost: { alloys: 30, minerals: 40 }, buildMonths: 2, hp: 40, attack: 0, perHop: 2,
    upkeep: { alloys: 0.25 }, repair: 5, desc: "Carries an army: troops board it from the ground and drop or land from it. No guns: keep an escort", yard: 1, cover: [0, 0], hold: 10, fuel: 2 },
  // Tijmen 2026-12-24 ("we need colony ships to be real ships"): it waits, jumps and can be shot like every ship
  // (settlers.ts). Slow, no guns, and it lives off its own stores: no upkeep. Built by its own order (COLONY_SHIP: it
  // needs a grown city and colonists), so it isn't in SHIP_CLASS_IDS.
  colony: { id: "colony", name: "Colony ship", cost: COLONY_SHIP.cost, buildMonths: COLONY_SHIP.buildMonths, hp: 60, attack: 0, perHop: 4,
    upkeep: {}, repair: 5, desc: "Carries colonists to a new world: scans it from orbit, then lands as its first city. No guns: keep an escort", yard: 1, cover: [0, 0], fuel: 4 },
};
/** Warships in orbit slots (berths.ts, Tijmen 2026-12-11): in low orbit each ship holds a slot, covers a few blocks
 *  either side of it (ShipClassDef.cover: drop cover, pods), and bombs the block right under it: `wear` damage
 *  (DAMAGE) per point of attack a month. */
export const BERTH = { wear: 1 };
/** Fleets in high orbit (formations.ts, 2026-12-17). `speed`: a ship moves one slot a month per this many blocks of
 *  the ring (at least `minSpeed`). `warn`: months ahead a fleet sees an enemy fleet coming and goes to meet it where it comes in. `platformCover`: blocks a defence platform covers either side of its own. */
/** Jumping without a gate (jump.ts, Tijmen 2026-12-24 "a later game thing, for a special jumpfuel unit"): with the `tech`,
 *  ships in high orbit charge `charge` months in their slot, then are at once over a world of any charted system. Each burns its
 *  class's `fuel` for every lane between the two systems. A depot has a `tank` for fuel beside its other goods, and one with
 *  warships parked over it asks for fuel enough for `ready` lanes. */
export const JUMP = { tech: "jump_drive", charge: 1, tank: 300, ready: 3,
  /** Ship fuel (the sum of the classes') a rival wants to be able to move before it counts on jumping to war. */
  army: 16 };
/** Jump struts (jump.ts, Tijmen 2026-12-25 "its a ring world and you jump-gate struts in inner orbit allowing for ships in
 *  the middle to do long jumps"): from `min` of them on, ships over that ring jump from its middle without fuel, one lane
 *  far for every `perLane` struts that work. */
export const STRUT = { min: 4, perLane: 2,
  /** Struts a rival at odds with somebody puts up on a ring of its own. */
  ai: 8 };
/** A ship sees the half of the planet facing it from high orbit (`high`: blocks either side, as a share of the ring) and
 *  `low` blocks either side from low orbit; it fires only at what it sees (battleship salvos excepted). */
export const SIGHT = { high: 0.25, low: 2 };
export const FORM = { speed: 5, minSpeed: 2, warn: 2, platformCover: 2 };
/** Zones of control (zones.ts, Tijmen 2026-12-18 "ships should occupy the orbitals next to them"): every warship and armed
 *  platform parked over a planet holds its own orbit slot and `reach` slots either side of it, in its own
 *  layer. An orbital in a slot an enemy holds (and its own side doesn't) is occupied: it is switched off. A warship
 *  sitting right in an occupied orbital's slot for `capture` months takes it over (Tijmen 2026-12-19 "ships capture
 *  orbitals under it"), into its side's colony on that ring. */
export const ZONE = { reach: 1, capture: 2 };
/** Devastation (damage.ts, Tijmen 2026-12-17): each block carries damage 0..`ruin`. A damaged block's district and
 *  buildings give (and use) that much less; at `ruin` it is a ruin that gives nothing, and damage that reaches `ruin`
 *  knocks down one structure (a building, else a district level) and settles back to `afterFall`. Nothing can be built
 *  on a block at `noBuild` or more until it is repaired below. Sources: bombs (BERTH.wear per attack), artillery
 *  (`shell` per point of shell power), a block taken by force (`taken`) or in a revolt (`revolt`), a quake (`quake` on
 *  the block, `quakeNear` next door). */
export const DAMAGE = {
  ruin: 100, afterFall: 60, noBuild: 50,
  shell: 20, taken: 45, revolt: 25, quake: 50, quakeNear: 20,
  /** Auto repair: once a block has been left alone `calm` months it heals `repair` a month, `nearCity` more within a
   *  step of one of your cities, all of it times `droneMult` with the `drones` tech; each point costs `minerals`. */
  calm: 3, repair: 4, nearCity: 4, drones: "construction_drones", droneMult: 2, minerals: 0.5,
};
/** Fleets: named groups of warships with standing orders (src/rules/navy.ts). */
export const FLEET = {
  /** A fleet set to withdraw pulls back to repair when its hull falls below this share... */
  withdrawHull: 0.35,
  /** ...and when the enemy over its planet outguns everything of its side there by this factor. */
  withdrawOdds: 1.2,
  /** A repairing fleet goes back to its orders at this share of its hull. */
  repairedAt: 0.9,
  /** Months a patrol stays at each stop. */
  patrolStay: 2,
  /** A guarding fleet answers an enemy fleet at a colony system of yours this many lanes from its post. */
  guardRange: 2,
  /** Longest fleet name. */
  nameMax: 24,
};
export const WAR = {
  /** Extra damage for a fleet fighting in a system where its side has a colony. */
  defence: 0.5,
  /** Share of its attack a unit deals in a month of battle (Tijmen 2026-12-19 "battles happen over months"). */
  pace: 0.4,
  /** Share of each good a blockaded depot loses to raiders every month. */
  raid: 0.1,
  /** Relation lost by declaring war. */
  declarePenalty: 30,
  /** Nobody talks peace before this many months of war. */
  minMonths: 12,
  /** After this many months a rival takes peace even when it thinks it is winning. */
  weary: 48,
  /** Relation after peace (above hostile, so the next war isn't immediate). */
  peaceRelation: -30,
  /** Rivals start building warships below this relation (or once at war)... */
  aiArmBelow: -30,
  /** ...(and fortify their worlds once they make this many alloys a month, or once at war)... */
  aiArmAlloys: 3,
  /** ...declare war when hostile and holding this many... */
  aiReady: 3,
  /** ...and keep at most this many, one more per aiFleetPer colonies. */
  aiFleet: 5,
  aiFleetPer: 4,
  /** Build-up before a rival war: no rival starts one in the first `opening` months of the game, nor within
   *  `afterContact` months of meeting you. */
  opening: 120,
  afterContact: 36,
  /** A hostile rival first masses its fleet at its system nearest you, in the open, for `warning` months (a warning
   *  `lastCall` months before the end), and demands tribute: pay, or mend relations, and it stands down. */
  warning: 12,
  lastCall: 3,
  /** Tribute it asks: `tribute` credits plus `tributePerColony` for each of your colonies. Paying sets the relation to
   *  hostile + `tributeRelief`. */
  tribute: 100,
  tributePerColony: 25,
  tributeRelief: 20,
  /** Months of a war it started before a rival's invasion fleet may leave: it gathers in the open meanwhile. */
  siege: 6,
  /** The fleet it wants before it goes: this many times the guard over the target (hull x guns), and at least this many
   *  warships flying with the troop ships. After `patience` months it goes with what it has. */
  aiMargin: 1.5,
  aiEscort: 2,
  patience: 36,
  /** Months it rests after taking a colony before it gathers for the next. */
  digest: 36,
};

/** Ground war on a planet's ring (ground.ts). Units are troops: cities raise them, troop ships carry them. */
/** Ground troops (ground.ts). Cities raise infantry for the garrison; every kind is recruited at a military district or
 *  Citadel (`recruit`: how many come at once, months, and goods from the surface). All but infantry need their
 *  building somewhere on the planet (BuildingDef.unlocks). `seats`: room each takes aboard a transport. */
export const TROOPS: TroopDef[] = [
  { id: "infantry", name: "Infantry", power: 1, seats: 1, desc: "The bulk of every army, and the first to take hits: a screen for the rest",
    recruit: { size: 10, months: 3, cost: { minerals: 40, food: 20 } } },
  { id: "engineer", name: "Engineers", power: 1, seats: 1, desc: "Get the whole army over cliffs and halve what forts are worth",
    recruit: { size: 2, months: 3, cost: { minerals: 40, alloys: 5 } } },
  { id: "artillery", name: "Artillery", power: 0.5, seats: 1, desc: "Shells enemy troops a block away every month (two with Ground Forces), mechs twice as hard; weak up close",
    recruit: { size: 2, months: 3, cost: { minerals: 60, alloys: 10 } } },
  { id: "commando", name: "Commandos", power: 2, seats: 1, desc: "Their pods come down dark: flak can't hit them",
    recruit: { size: 2, months: 4, cost: { minerals: 60, alloys: 15 } } },
  { id: "armor", name: "Tanks", power: 3, seats: 1, desc: "Take ground twice as fast in every fight they win",
    recruit: { size: 2, months: 4, cost: { minerals: 80, alloys: 25 } } },
  { id: "mech", name: "Mech", power: 8, seats: 4, desc: "Climbs straight up cliffs, and a cliff gives no cover against it. Artillery hits it twice as hard, and it fills 4 seats",
    recruit: { size: 1, months: 6, cost: { minerals: 120, alloys: 80 }, tech: "war_mechs" } },
];

/** Population (pops.ts and the engine). Pops are one number per colony: cities (and anything else that gives
 *  workers) house them, districts give them jobs, and job blocks run at pops / jobs when there are too few.
 *  Each month, with room to house them and food in store: pops grow by base + rate * pops * (free housing share),
 *  each new pop eating `foodPerPop` from the stock. Out of food they starve; over housing they drift away. */
export const POP = {
  /** Food every pop eats a month, and every soldier (infantry eat what the pops they were drafted from ate: a fifth
   *  of a pop each; specialists a whole pop's). Cities themselves eat nothing: their people do. */
  food: 0.4,
  /** Pops a colony ship sets down (and a new colony ship takes from the colony that builds it). */
  landing: 3,
  colonists: 2,
  base: 0.15,
  rate: 0.08,
  foodPerPop: 6,
  /** Growth multipliers: more than `idle` pops without a job, no food surplus, an enemy fleet in orbit. */
  idle: 1,
  jobless: 0.5,
  noSurplus: 0.5,
  blockade: 0.5,
  /** Share of pops lost a month while the food store is empty and food runs short. */
  starve: 0.05,
  /** While a colony starves, this share of its infantry (at least `desertMin`) goes home each month and works again. */
  desert: 0.15,
  desertMin: 1,
  /** Share of the pops over housing that leave each month. */
  overcrowd: 0.1,
  /** Recruitment: pops one infantry unit takes, pops one specialist takes, and pops a colony never drafts below. */
  infantry: 0.2,
  specialist: 1,
  reserve: 2,
  /** Levy (a colony setting): cities raise infantry this many times faster, up to this many times the garrison cap. */
  levy: { raise: 2, cap: 1.5 },
  /** Shared planets: each month this share of the gap moves from a crowded or jobless colony to a neighbour with room. */
  migrate: 0.1,
  /** A city taken in ground war: this share of the people it housed die or flee; the rest stay and join the taker
   *  (Tijmen 2026-12-18: invaded cities dropped to 0 pops; was half). Its share of the loser's food store comes too. */
  cityDeaths: 0.2,
};

/** Happiness (0..100 per colony, pops.ts happiness()): what pops feel, what unrest it breeds, and where they drift. */
export const HAPPY = {
  base: 50,
  /** At or above this, pops are glad (the UI's smiling face). */
  glad: 55,
  /** Share of the pops without a home or without a job (beyond POP.idle): up to this much off. */
  homeless: 30,
  jobless: 30,
  /** A new colony's pioneer spirit: this much at landing, fading to nothing over `months`. */
  pioneer: { pts: 20, months: 36 },
  /** Each city level above 1 (more amenities): this much, up to `comfortCap`. */
  comfort: 2,
  comfortCap: 12,
  /** Parks and Market Cities together add at most this much. */
  cap: 16,
  /** Blocks shed for want of power; the food store empty and short; a food surplus. */
  brownout: 10,
  starving: 25,
  fed: 5,
  /** An enemy fleet in orbit: holding high orbit only, or low orbit too. */
  blockade: [10, 5],
  /** Months of fear fighting or bombardment leaves; each month of it left costs `scar`, up to `scarCap`. */
  scars: 6,
  scar: 2,
  scarCap: 10,
  /** Each conquered city held (taken by force): this much, up to `occupiedCap`, fading to nothing over `occupiedFade` months. */
  occupied: 5,
  occupiedCap: 15,
  occupiedFade: 60,
  /** Occupation (Tijmen 2026-12-12: standing-army oppression): while a colony holds conquered cities, its troops on its own
   *  land (garrison and stacks) hold unrest down. They don't make anyone happier (pops still drift to happier neighbours),
   *  but unrest only builds below `unrestBelow` minus the order: `pts` per soldier per pop, up to `cap`. */
  order: { pts: 10, cap: 20 },
  /** The levy (drafting more pops). */
  levy: 10,
  /** Happiness moves at most this many points a month toward what the colony gives (it never jumps). */
  ease: 2,
  /** Unrest builds while happiness is below `unrestBelow` (by the gap / `unrestRate` a month) and fades by `calm` above it. */
  unrestBelow: 35,
  unrestRate: 150,
  calm: 0.05,
  /** At full unrest every job runs this much slower. */
  slow: 0.3,
  /** A revolt (full unrest on a shared planet) leaves this much unrest behind. */
  afterRevolt: 0.5,
  /** Content pops drift to a neighbour this much happier or more: per point over it, this share of the pops wants to go. */
  drift: 10,
  driftShare: 0.003,
  /** Migration to other planets in the system is this much slower than across a border on one ring. */
  systemRate: 0.4,
  /** A rival whose pops move to you: its relation drops this much per pop. */
  poached: 1,
  /** Rivals mind their people: below `unhappy` they build parks; at `levyOff` unrest the levy ends. */
  ai: { unhappy: 45, levyOff: 0.4 },
};


/** Recruiting (Tijmen 2026-12-18 "you recruit armies at military districts", 2026-12-24 "how you recruit them"): a
 *  military district (or a Citadel) trains one order of TROOPS[..].recruit at a time and keeps up to `queue` in line.
 *  Paid from the surface when ordered, drafted from the pops when ready, and it stands on the block as a stack. Infantry
 *  orders grow with the district (LEVELS.output) and Ground Forces' troopUnits. Rivals keep `aiKeep` of each kind per
 *  building that unlocks it, and `aiReserve` minerals in hand. */
export const RECRUIT = { queue: 3, aiKeep: 2, aiReserve: 60 };

export const GROUND = {
  /** Units a month each city raises per level, up to `cap` per level (for its own side of the ring). A city's first
   *  `cap` per level is its base garrison, drafted at once when it is built or grows a level (Tijmen 2026-12-18). */
  raise: 0.25,
  cap: 3,
  /** Every city has its own flak cannon (Tijmen 2026-12-18): it fires up at enemy warships in low orbit within `arc`
   *  slots, `attack` per city level (and shoots down pods: `flak` below). */
  cityGun: { attack: 2, arc: 1 },
  /** In a month of fighting, each side loses this share of the other side's units (simultaneous). */
  attrition: 0.2,
  /** Armies eat (Tijmen 2026-12-18): a troop ship's pods come down with this many months of the troops' food, and while a
   *  colony's food runs out (depot and store), each of its stacks on the ring loses this share of its strength a month. */
  rations: 6,
  /** ...and their transports leave this many months more in the depot overhead, enough for the first convoy to get there
   *  from home (4 lanes take 17 months). Troops eat from the depot first, unless an enemy holds low orbit (2026-12-24). */
  stores: 14,
  hunger: 0.1,
  /** Transports pick troops up and set them down from low orbit right over them (Tijmen 2026-12-19): a transport
   *  in a low slot this many blocks from the troops' block or less. */
  pickup: 2,
  /** Months of winning to take one block: 1, +1 across a cliff, + the city's level for a city. */
  cliffExtra: 1,
  /** City defences shoot down landing troops: this share per city level the defender holds on the ring, up to flakMax. */
  flak: 0.04,
  flakMax: 0.5,
  /** Flak Batteries can push the shot-down share up to this. */
  flakMaxBatteries: 0.75,
  /** Rivals: months before another troop ship after a landing is shot down or wiped out, and how strong a first
   *  landing must be (after flak) against the defenders' strength before they try. */
  retryMonths: 12,
  aiOdds: 0.5,
  /** Troop ships' worth a rival will gather in high orbit over one target before giving it up as too strong. */
  aiGather: 5,
  /** Drops: troop ships wait in high orbit (out of reach of the ground and the pods' path) until you pick a block.
   *  Every enemy warship or platform in low orbit the pods fall past shoots down this much more, up to dropMax. */
  orbitFlak: 0.1,
  dropMax: 0.9,
  /** Your warships in low orbit cover the pods: this share less shot down per 10 attack, up to coverMax. */
  cover: 0.15,
  coverMax: 0.75,
  /** Your warships in low orbit (with no enemy there) bombard: the ground loses this much strength per point of attack. */
  bombard: 0.02,
  /** Ground stacks (Tijmen 2026-12-10): months to walk one block (+cliffExtra up a cliff, +rough over a feature that
   *  takes no landing; engineers ignore both), +water over open sea (wading, landing craft: engineers too). */
  walk: 1,
  rough: 1,
  water: 2,
  /** Rivals' stacks: they muster this share of their garrison (when it holds at least aiMuster units) and only attack a
   *  block they outmatch by aiEdge; otherwise they wait for more troops. */
  /** Terrain in a ground fight (Tijmen 2026-12-10): multipliers on each side's strength for the block fought over.
   *  The defender of its own block: +fort per fort point (Bunker, Fortress, military district; engineers halve it),
   *  +dome under its Shield Dome, +city per city level. Height: the higher side gets +height per level of difference
   *  (up to heightMax), and +cliff more for the defender at the top of a cliff (engineers climb it). Attacking out of
   *  open sea: the attacker fights at `water`. */
  terrain: { fort: 0.15, dome: 0.2, city: 0.05, height: 0.1, heightMax: 0.3, cliff: 0.2, water: 0.6 },
  aiMuster: 4,
  aiShare: 0.6,
  aiEdge: 1.2,
  /** Artillery (Tijmen 2026-12-13, "artillery, bombing enemy forces in tiles next to it"): each gun in a stack hits the
   *  strongest enemy stack within `range` blocks for `shell` strength a month, or, with no stack in reach, the garrison of
   *  an enemy block in reach (softening it before an assault). The garrison's guns fire from its own land at enemy
   *  stacks in reach (never at the other garrison). Ground Forces (rangeTech) adds a block of range. Shells fired up a
   *  cliff do `cliff` as much; fired downhill, `high` more. Nothing lands under the target's Shield Dome. */
  artillery: { shell: 0.5, range: 1, rangeTech: "war_ground_forces", cliff: 0.5, high: 0.25,
    /** A mech is a tall target: shells hit it this many times as hard (a mixed stack: by the mechs' share of it). */
    mech: 2 },
  /** Damage short of killing the next tank or mech stays on it (Stack.wear), and this much is mended a month. */
  mend: 0.25,
};

/** Shared planets (shared.ts): a ring several factions settle. Per border edge (two neighbouring blocks held by two
 *  factions), every month: with a trade pact both sides gain `exchange` research; without one, relations sour by `tension`. */
export const SHARED = { exchange: 0.5, tension: 0.05 };

/** The first freighter class: built at any landed colony's shipyard, from orbital stock. Every new colony gets one of the
 *  newest class (the colony ship's tender). */
export const FREIGHTER = { hold: 4 * FREIGHT.container, cost: { alloys: 30, minerals: 20 } as Partial<Stock>, buildMonths: 2 };
/** Freighter classes, oldest first (Tijmen 2026-12-24: "give freighters an upgrade path, each one replacing the next").
 *  Research brings the next class: shipyards build only the newest one a side knows, and older ships refit into it by
 *  themselves, one a month per colony as they dock at home, for `refit` from that depot (logistics.ts refitHulls).
 *  Each class carries more containers (Tijmen: "25 per, 4,6,8,12"), then lanes take half the time, then it gets through a war. */
export interface HullDef {
  id: string; name: string; hold: number; cost: Partial<Stock>; buildMonths: number;
  /** The research that brings it (none: the first class). */
  tech?: string;
  /** What an older freighter pays to become one. */
  refit: Partial<Stock>;
  /** Months per lane (TRAVEL.perHop for the older classes). */
  perHop: number;
  /** Jump fuel it burns a lane when it jumps (none: this class can't; jump.ts). */
  fuel?: number;
  /** Armoured: enemy warships don't stop or sink it, and it docks under a blockade from high orbit (not from low orbit). */
  armoured?: boolean;
  /** What is new about it, for its card. */
  desc: string;
}
export const HULLS: HullDef[] = [
  { id: "freighter", name: "Freighter", ...FREIGHTER, refit: {}, perHop: TRAVEL.perHop, desc: "Hauls goods between depots by itself" },
  { id: "bulk", name: "Bulk Hauler", hold: 6 * FREIGHT.container, cost: { alloys: 60, minerals: 40 }, buildMonths: 3, tech: "bulk_haulers", refit: { alloys: 20 }, perHop: TRAVEL.perHop, desc: "Half as much again in the hold" },
  { id: "clipper", name: "Jump Clipper", hold: 8 * FREIGHT.container, cost: { alloys: 80, minerals: 50 }, buildMonths: 3, tech: "jump_clippers", refit: { alloys: 30 }, perHop: TRAVEL.perHop / 2, fuel: 4, desc: "Flies twice as fast between the stars, with a bigger hold; jumps on fuel when troops would starve" },
  { id: "ironclad", name: "Ironclad", hold: 12 * FREIGHT.container, cost: { alloys: 140, minerals: 80 }, buildMonths: 4, tech: "ironclads", refit: { alloys: 50 }, perHop: TRAVEL.perHop / 2, fuel: 6, armoured: true, desc: "The biggest hold, and flies past enemy warships and through a high-orbit blockade" },
];

/** Asteroid belts are mined by mining ships: built at a Space Shipyard like a freighter, then told to work a belt (or a
 *  debris field, DEBRIS), where each ship digs `yield` a month (plus the belt's own `extra`, picked by its seed) into
 *  its hold. Full (`hold`), it flies the load to its depot (the nearest colony, or the one you pick), unloads, and goes
 *  back. A belt has room for `size` ships working it (BODIES.belt), shared by every faction. */
export const BELT = {
  miner: { alloys: 50, minerals: 30 } as Partial<Stock>,
  minerMonths: 3,
  yield: { minerals: 6 } as Partial<Stock>,
  /** What else a belt gives per ship, one per belt by its seed: metal-rich, icy, crystal or plain rock. */
  extras: [{ name: "metal-rich", give: { alloys: 3 } }, { name: "icy", give: { food: 4 } }, { name: "crystalline", give: { research: 3 } }, { name: "rocky", give: { minerals: 4 } }] as { name: string; give: Partial<Stock> }[],
  /** Goods a mining ship carries before it flies home to unload. */
  hold: 60,
  /** Months per AU a mining ship takes to cross a system (light tugs, quicker than TRAVEL); trips between systems take
   *  the usual time. */
  perAU: 0.3,
  /** Ships a rival keeps per belt in a system it holds, and how often it thinks about adding one (months). */
  aiMiners: 2, aiEvery: 6,
};
/** Debris fields: what is left of the warships and armed stations destroyed in a battle, drifting over the planet they
 *  fell at. Mining ships salvage them (no berths: anyone can pick at a field). A field drifts apart slowly. */
export const DEBRIS = {
  /** Share of a wreck's build cost (its alloys and minerals) left in the field. */
  share: 0.4,
  /** Research per wreck, from picking through enemy (and your own) hulls. */
  research: 6,
  /** Goods one mining ship salvages a month: faster than digging rock. */
  rate: 16,
  /** Share of each good that drifts off a month, and below how many goods in all a field is gone. */
  decay: 0.015, min: 4,
  /** A mining ship caught by an enemy fleet leaves this share of its cost (and its hold). */
  minerShare: 0.5,
  /** An auto miner only bothers with a field holding at least this much. */
  worth: 20,
};
/** Ring habitats: built at a Space Shipyard (needs Habitat Rings), then extended two segments at a time. */
export const RING = {
  tech: "habitat_rings",
  /** Tijmen 2026-12-16 "too cheap": a whole world, so about three battleships' worth (was 260a + 300m, 10 months). */
  cost: { alloys: 900, minerals: 1200 } as Partial<Stock>,
  buildMonths: 18,
  /** Extending: two new segments, paid on the surface; each extension costs `grow` x the first more than the last. */
  extend: { minerals: 240, alloys: 120, grow: 0.3, months: 6 },
  /** Settlers the ring's first city starts with. */
  pops: 3,
};

/** What kind of body a world is (PlanetClassDef.body; absent = planet). */
export const BODIES: Record<Body, BodyDef> = {
  planet: { name: "Planet", size: { min: 12, max: 64 }, liftPower: 1, liftUp: 0, desc: "" },
  moon: { name: "Moon", size: { min: 6, max: 10 }, liftPower: 0.5, liftUp: 10,
    desc: "Low gravity: launches draw half the power and 10 more go up a month" },
  belt: { name: "Asteroid belt", size: { min: 4, max: 8 }, liftPower: 1, liftUp: 0, settle: "Asteroid belts can't be settled (yet): assign mining ships to it",
    desc: "Loose rock round the star. Nobody can live here yet, but mining ships assigned to it ship ore to your depot in the system every month" },
  ring: { name: "Ring habitat", size: { min: 6, max: 48 }, liftPower: 0, liftUp: 10, noMining: true, hull: true, flat: true, settle: "Ring habitats are built, not settled: build one at a shipyard",
    desc: "A spinning ring you live inside: the ground faces in, and its inner orbit sits in the hollow over the ground and its outer orbit circles outside the rim. Its spin flings launches out for free, so it needs no elevators. All made ground: nothing to mine or dig. Extend it two segments at a time" },
};

export const SYSTEM = {
  planets: { min: 4, max: 7 },
  /** Temperate band, in AU scaled by sqrt(luminosity). */
  temperate: [0.75, 1.6] as const,
  /** Beyond this (scaled AU) bodies are mostly gas giants. */
  frostLine: 2.7,
  gasChance: 0.7,
  rockySize: { min: 12, max: 32 },
  /** Gas giants: big rings (up to MAX_BLOCKS). */
  gasSize: { min: 40, max: 64 },
  /** The fallback temperate world every system gets. */
  homeSize: { min: 16, max: 22 },
  /** Moons: chance of a first and a second moon round a gas giant, and of one round a rocky planet this big or bigger. */
  moons: { gas: [0.85, 0.45], rocky: 0.25, rockyMin: 20 },
  /** Chance a system has an asteroid belt (in its widest gap between planets). */
  beltChance: 0.45,
  syllables: ["ka", "lo", "ve", "ri", "tan", "sol", "mer", "ix", "ae", "dor", "nu", "zel", "or", "phi", "ra", "the", "ul", "cy"],
};


export const START_STOCK: Stock = { minerals: 400, food: 40, alloys: 0, research: 0, fuel: 0 };
/** What the colony ship leaves parked in orbit when it lands: enough for a first orbital or two. */
export const START_ORBIT: Stock = { minerals: 120, food: 10, alloys: 40, research: 0, fuel: 0 };

/** Power: energy is not stored like goods. Each colony is one grid: generators (positive energy) give supply, everything
 *  else (negative energy) draws load. Batteries cover a shortfall while they hold charge; when load is still over supply,
 *  blocks go dark in `shed` order (lowest first): a dark block does nothing and draws nothing, and a dark city houses
 *  half. Launches draw spare power too (and the batteries down to half). Spare power, once the batteries are full, is
 *  sold for credits. */
export const POWER = {
  /** The landing craft's own cells: every colony stores this much without Battery Banks (and lands full). */
  baseBattery: 20,
  /** Credits per unit of spare power a month. */
  creditsPerSpare: 0.5,
  /** Which blocks go dark first when power runs short (lower first); orbital structures under "orbit". */
  shed: { orbit: 0, industry: 1, mine: 2, energy: 2, military: 3, farm: 3, city: 4 } as Record<string, number>,
  /** A solar flare: generators make this share of their power. */
  flare: 0.5,
};

/** Surface <-> orbit launches. Capacity is units per month; going down is free and twice as fast as going up.
 *  Going up draws power per unit at the launch site, cheapest capacity first: elevators, then spaceports, then shuttles. */
export const LAUNCH = {
  /** Shuttles from the colony itself: slow and dear. */
  base: 20,
  upEnergy: 0.05,
  /** Per Spaceport building. */
  spaceport: 20,
  spaceportEnergy: 0.03,
  /** Per Space Elevator: the fast, cheap way up. */
  elevator: 60,
  elevatorEnergy: 0.01,
  downMult: 2,
  amounts: [1, 2, 5, 10, 20, 50, 100, 200],
};

/** Orbital depots: every colony's orbit stores goods for the whole system, up to its capacity (Orbital Depots and
 *  research grow it). The capacity is split into a share per good (GameState.shares, percent, `shares` by default), and
 *  per good the planet feeds its share (launches top it up from the surface) or drains it (freighters fill it from the
 *  rest of the system and launches bring it down to the surface). Launches stop when the depot is full; freighters move
 *  overflow to depots with room. */
export const DEPOT = { base: 400, perDepot: 600, shares: { minerals: 40, alloys: 30, food: 30 } as Partial<Stock>, shareStep: 5 };

/** Automatic launches: every month launch capacity lifts what orbit waits for (builds, shipyards, upkeep, outbound
 *  routes), then manual launch orders, then feeds each good's depot share from what the surface can spare. */
export const AUTO_LIFT = {
  /** A feeding surface keeps this much of a good (or `feedMonths` of its own use, if more) and lifts only the rest. */
  keepSurface: 50, feedMonths: 3,
  /** A draining surface is kept stocked from the depot up to `drainMonths` of its use (at least `drainMin`). */
  drainMonths: 6, drainMin: 30,
};

/** Build times in months. A colony's builders (BUILDERS) work the first orders of the queue side by side. */
export const BUILD_TIME = {
  district: 3, city: 4, building: 4, terrain: 3, dig: 2,
  /** A district level (a city growing too): base + the new level. */
  upgrade: 2,
  /** Changing a city's specialization. */
  focus: 2,
  /** Orbital: base + perLevel x the layer (0 low, 1 high; higher is slower). */
  orbital: 4, orbitalPerLevel: 4,
  /** Orders in the queue at once (being built and waiting). */
  queueMax: 8,
};
/** Builders per colony: each works one order at a time, so this many orders go up side by side. One to start, one more
 *  for every city of level `cityLevel` or more (up to `fromCities`), and research adds more (TechMods builders). */
export const BUILDERS = { base: 1, cityLevel: 3, fromCities: 2 };
/** Shipyard jobs that can wait per colony beyond the slipways working (a job waits its turn, paid when ordered). */
export const YARD_QUEUE = 4;

// ------------------------------------------------------------------ landing
/** Scanning: a scan over a block sees every block within its radius. Two kinds, set by the satellite's orbit:
 *  a survey (high orbit) is wide (`survey`) but only shows the surface (terrain and height); a deep scan (low orbit) is
 *  narrow (`deep`) but shows what lies underground too. Research widens both (TechMods surveyScan / deepScan).
 *  Cities also see the surface `cityBeyond` blocks past their full reach, so a border never waits on fog. Held land is
 *  always seen deep. */
export const SCAN = { survey: 3, deep: 1, cityBeyond: 1 };
/** The colony ship in orbit before it lands (Tijmen 2026-12-18: "a real colony ship phase, it flies around and scans,
 *  you can move it"; "scans cost battery energy?"). It flies along its orbit `speed` blocks a month (low orbit, high
 *  orbit) and sweeps the ground under it as it goes: from high orbit the surface `sweep[1]` blocks either side, from
 *  low orbit deep (deposits too) right under it (`sweep[0]`); Wide-Field Optics and Deep Core Sensors widen both.
 *  Every block a sweep shows for the first time draws `cost` battery (low, high); with the battery flat it flies on
 *  blind. A survey satellite (radius SCAN.survey, anywhere on the ring) draws `satellite`. The battery holds `battery`
 *  and recharges `charge` a month in sunlight like Earth's, scaled by the world's sunlight (`sunMin`..`sunMax`), so
 *  ships near the star scan more. It lands on the block under it. */
/** Survey drones (probes.ts; Tijmen 2026-12-18: "survey satellites should just be little spaceships, and move between
 *  planets"): small ships that fly and sweep like the colony ship (FLIGHT speeds, sweeps and costs) on a battery of
 *  `battery`, and fly on to other planets. Every colony ship carries `carried`; a Survey Drone built in an orbit slot
 *  launches one more. */
export const DRONE = { battery: 20, carried: 1 };
export const FLIGHT = {
  speed: [2, 3] as const,
  sweep: [0, 1] as const,
  cost: [2, 1] as const,
  satellite: 10,
  battery: 30,
  charge: 1,
  sunMin: 0.5,
  sunMax: 3,
  /** Months the ship takes to come down once it is over the block it lands on, from low / high orbit (Tijmen
   *  2026-12-19: "make the landing sequence real time"): it lands as the clock runs, not in a cutscene. */
  descent: [1, 2] as const,
};
/** Cities claim land: a city of level L holds every block within L + baseReach steps (and scans one further, see SCAN).
 *  A step across a cliff counts as cliffSteps.
 *  Upgrading to level L costs upgradeCost[L] minerals; every level above 1 adds perLevel to the city's yield. */
export const CITY = {
  maxLevel: 5,
  baseReach: 2,
  /** A new city's border starts this many steps out, then grows one step every growMonths * (border) months. */
  startBorder: 1,
  growMonths: 6,
  cliffSteps: 2,
  upgradeCost: [0, 0, 250, 450, 700, 1000],
  perLevel: { workers: 2, energy: -1 },
  /** Research a city makes from `schoolLevel` up: the way into the tree before a Science City (2026-12-24). */
  school: 2, schoolLevel: 2,
};

// ------------------------------------------------------------------ events
export const EVENTS_EVERY = { min: 20, max: 35 }; // months between events
export const EVENTS: EventDef[] = [
  { id: "meteors", weight: 3, stock: { minerals: 120 }, text: "Meteor shower! +120 minerals scooped up", good: true },
  { id: "harvest", weight: 3, stock: { food: 80 }, text: "Bumper harvest: +80 food", good: true },
  { id: "eureka", weight: 2, stock: { research: 40 }, text: "Eureka moment: +40 research", good: true },
  { id: "flare", weight: 2, flare: 2, text: "Solar flare: batteries drained, generators at half power for 2 months", good: false },
  { id: "blight", weight: 2, stock: { food: -40 }, text: "Crop blight: -40 food", good: false },
  { id: "vein", weight: 2, special: "new_deposit", text: "Geologists found a new mineral deposit", good: true },
  { id: "uplift", weight: 1, special: "uplift", text: "A tremor pushed the ground up one level", good: false },
];

// ------------------------------------------------------------------ orbit
// Orbit has two layers over the planet: low and high. Each layer has one slot over every block, so a planet of
// n blocks has 2n slots and no more. Block i and the block opposite it (i + n/2) share one lane, which is why planet
// sizes are even. Holding a block lets you build over it, and over the block opposite it when nobody else holds that.
// Each layer up costs more and takes longer: cost * (1 + ORBIT_COST_STEP * layer).
export const ORBIT_COST_STEP = 0.5;
export const LAYERS = [
  { id: 0, name: "Low orbit", short: "Low", desc: "Close in: elevator tops, shipyards, depots, foundries. Warships here cover drops and bombard. Shielded by high orbit in battle." },
  { id: 1, name: "High orbit", short: "High", desc: "Defence platforms and fleet anchorage: fleets arrive here, and it is hit first in battle." },
] as const;
/** A ring habitat's two orbits are the same layers by other names (Tijmen 2026-12-16): low orbit is the inner orbit, in
 *  the hollow over its ground (which faces in), and high orbit the outer one, past its rim. Where stellar constructs
 *  will dock, the inner orbit is the one next to the hub. */
export const RING_LAYERS = [
  { id: 0, name: "Inner orbit", short: "Inner", desc: "In the hollow, over the ground: shipyards, depots, foundries. Warships here cover drops and bombard. Shielded by the outer orbit in battle." },
  { id: 1, name: "Outer orbit", short: "Outer", desc: "Past the rim: defence platforms and fleet anchorage. Fleets arrive here, troop ships wait here, and it is hit first in battle." },
] as const;
/** The eight orbital structures. Most upgrade in place: an upgrade is its own entry (`from` the level below, `cost` is
 *  the step's price), so a slot holds one id and the rest of the rules read that entry. `kind` is the family id.
 *  Survey satellites are one-shot: they scan when done and come down (they never take a slot). */
export const ORBITALS: OrbitalDef[] = [
  { id: "depot", kind: "depot", level: 1, name: "Orbital Depot", short: "Dep", cost: { minerals: 60, alloys: 20 }, effect: {}, layers: [0, 1], storage: 600,
    desc: "Stores 600 more goods in orbit (each colony starts with 400)" },
  { id: "depot2", kind: "depot", level: 2, from: "depot", name: "Freight Depot", short: "Dep", cost: { minerals: 60, alloys: 40 }, effect: {}, layers: [0, 1], storage: 1400,
    desc: "Stores 1400 goods" },
  { id: "depot3", kind: "depot", level: 3, from: "depot2", name: "Starport", short: "Dep", cost: { minerals: 80, alloys: 80 }, effect: { add: { energy: -1 } }, layers: [0, 1], storage: 2400, repair: 5, tech: "orbital_logistics",
    desc: "Stores 2400 goods; your warships over this planet repair 5 more hull a month" },
  { id: "shipyard", kind: "shipyard", level: 1, name: "Space Shipyard", short: "Yrd", cost: { minerals: 80, alloys: 10 }, effect: {}, layers: [0, 1], yard: { jobs: 1 },
    desc: "Builds frigates, freighters, troop, survey and colony ships, one at a time" },
  { id: "shipyard2", kind: "shipyard", level: 2, from: "shipyard", name: "Drydock", short: "Yrd", cost: { minerals: 60, alloys: 60 }, effect: { add: { energy: -1 } }, layers: [0, 1], yard: { jobs: 1, size: 2 },
    desc: "Also builds cruisers" },
  { id: "shipyard3", kind: "shipyard", level: 3, from: "shipyard2", name: "Fleet Yard", short: "Yrd", cost: { minerals: 100, alloys: 100 }, effect: { add: { energy: -2 } }, layers: [0, 1], yard: { jobs: 2, size: 3 }, tech: "war_siege",
    desc: "Works on two ships at once, and builds battleships" },
  // no longer built (Tijmen 2026-12-19: "merge the survey drone build orders, and remove em from the tile build options"):
  // survey drones come from the Yard (ships.ts buildDrone); kept so orders queued in older saves still finish
  { id: "satellite", kind: "satellite", level: 1, name: "Survey Drone", short: "Drn", cost: { minerals: 100 }, scanner: true, layers: [1, 0], oneShot: true, retired: true,
    effect: {}, desc: "A little survey ship: it flies round the orbit scanning (high: the surface, low: underground) and can fly on to other worlds" },
  { id: "solar", kind: "solar", level: 1, name: "Solar Array", short: "Sol", cost: { alloys: 30 }, effect: { add: { energy: 4 } }, layers: [1, 0], desc: "+4 power to the colony below" },
  { id: "solar2", kind: "solar", level: 2, from: "solar", name: "Solar Wing", short: "Sol", cost: { alloys: 40 }, effect: { add: { energy: 9 } }, layers: [1, 0], desc: "+9 power" },
  { id: "solar3", kind: "solar", level: 3, from: "solar2", name: "Solar Crown", short: "Sol", cost: { alloys: 60 }, effect: { add: { energy: 15 } }, layers: [1, 0], tech: "orbital_logistics", desc: "+15 power" },
  { id: "habitat", kind: "habitat", level: 1, name: "Orbital Habitat", short: "Hab", cost: { alloys: 60 }, effect: { add: { workers: 4, food: -2 } }, layers: [0, 1], desc: "+4 workers, eats 2 food" },
  { id: "habitat2", kind: "habitat", level: 2, from: "habitat", name: "Habitat Ring", short: "Hab", cost: { alloys: 70 }, effect: { add: { workers: 9, food: -4 } }, layers: [0, 1], desc: "+9 workers, eats 4 food" },
  { id: "habitat3", kind: "habitat", level: 3, from: "habitat2", name: "Habitat Torus", short: "Hab", cost: { alloys: 100 }, effect: { add: { workers: 15, food: -6 } }, layers: [0, 1], tech: "orbital_logistics", desc: "+15 workers, eats 6 food" },
  { id: "zero_g", kind: "zero_g", level: 1, name: "Zero-G Foundry", short: "ZeG", cost: { alloys: 50 }, tech: "orbital_logistics", layers: [0, 1],
    effect: { add: { workers: -2, minerals: -2, energy: -1, alloys: 4 } }, desc: "+4 alloys from 2 minerals" },
  { id: "zero_g2", kind: "zero_g", level: 2, from: "zero_g", name: "Zero-G Works", short: "ZeG", cost: { alloys: 60 }, tech: "orbital_logistics", layers: [0, 1],
    effect: { add: { workers: -3, minerals: -4, energy: -2, alloys: 9 } }, desc: "+9 alloys from 4 minerals" },
  { id: "zero_g3", kind: "zero_g", level: 3, from: "zero_g2", name: "Zero-G Forge", short: "ZeG", cost: { alloys: 90 }, tech: "mass_drivers", layers: [0, 1],
    effect: { add: { workers: -4, minerals: -6, energy: -3, alloys: 15 } }, desc: "+15 alloys from 6 minerals" },
  { id: "elevator", kind: "elevator", level: 1, name: "Space Elevator", short: "Elv", cost: { alloys: 50 }, groundCost: { minerals: 200 }, layers: [0], grounded: true, tech: "elevator_theory", lift: 1,
    effect: { add: { energy: -2 } }, anchor: { mult: { minerals: 0.5, energy: 0.5, food: 0.5, alloys: 0.5, research: 0.5 } },
    desc: "Low orbit only, tethered to the block below (it takes that block's building slot). Lifts 60 goods a month at 0.02 power each, and the block below gets +50% output" },
  { id: "elevator2", kind: "elevator", level: 2, from: "elevator", name: "Twin Tether", short: "Elv", cost: { alloys: 80 }, groundCost: { minerals: 150 }, layers: [0], grounded: true, tech: "mass_drivers", lift: 2,
    effect: { add: { energy: -3 } }, anchor: { mult: { minerals: 0.75, energy: 0.75, food: 0.75, alloys: 0.75, research: 0.75 } },
    desc: "Lifts 120 goods a month, and the block below gets +75% output" },
  { id: "defence", kind: "defence", level: 1, name: "Defence Platform", short: "Def", cost: { alloys: 60, minerals: 40 }, tech: "war_orbital_defence", effect: { add: { energy: -1 } }, layers: [1, 0],
    guns: { hp: 60, attack: 10 }, desc: "Fights enemy warships over this planet (60 hull, hits like a frigate, repairs 10 a month out of battle). A planet with guns can't be blockaded until they fall" },
  { id: "defence2", kind: "defence", level: 2, from: "defence", name: "Defence Station", short: "Def", cost: { alloys: 80, minerals: 40 }, tech: "war_orbital_defence", effect: { add: { energy: -2 } }, layers: [1, 0],
    guns: { hp: 110, attack: 18 }, desc: "110 hull, hits almost like two frigates" },
  { id: "defence3", kind: "defence", level: 3, from: "defence2", name: "Bastion", short: "Def", cost: { alloys: 120, minerals: 60 }, tech: "war_siege", effect: { add: { energy: -3 } }, layers: [1, 0],
    guns: { hp: 180, attack: 28 }, desc: "180 hull, hits like a cruiser" },
  { id: "strut", kind: "strut", level: 1, name: "Jump Strut", short: "Jmp", cost: { alloys: 120, minerals: 60 }, tech: "jump_drive", effect: { add: { energy: -2 } }, layers: [0], ringOnly: true,
    desc: `Reaches into the middle of the ring. With ${STRUT.min} working struts your ships over the ring jump from there without fuel, one lane far for every ${STRUT.perLane} struts` },
  // Ground-based guns: they stand on a military district and fire up through every layer. Low orbit is screened by high
  // orbit, so a cannon is the last gun to fall; it also shoots at enemy drop pods coming down past it. Built and paid for
  // on the ground (no launches needed), so a blockaded colony can still put one up and fight back (2026-12-11).
  { id: "cannon", kind: "cannon", level: 1, name: "Orbital Cannon", short: "Can", cost: {}, groundCost: { alloys: 50, minerals: 110 }, tech: "war_orbital_defence",
    effect: { add: { energy: -2 } }, layers: [0], onDistrict: "military", guns: { hp: 90, attack: 16 },
    desc: "Low orbit over a military district you hold: fires at enemy ships over this planet (90 hull, hits hard) and at drop pods; screened by high orbit. Paid from the ground: a blockade can't stop it" },
  { id: "cannon2", kind: "cannon", level: 2, from: "cannon", name: "Siege Cannon", short: "Can", cost: {}, groundCost: { alloys: 90, minerals: 100 }, tech: "war_siege",
    effect: { add: { energy: -3 } }, layers: [0], onDistrict: "military", guns: { hp: 150, attack: 30 },
    desc: "150 hull, hits harder than a cruiser" },
];
/** Orbit links (economy.ts orbitSynergies): two structures next to each other in orbit, side by side in a layer or one
 *  right above the other. A pair of the same kind fires both ways round (each gets onB). Kept few (Tijmen 2026-12-16:
 *  "bit too many positives"). */
export const ORBIT_SYNERGIES: OrbitSynergyDef[] = [
  { id: "freight", name: "Freight line", a: "elevator", b: "zero_g", onB: { add: { alloys: 2 } }, desc: "Zero-G Foundry next to a Space Elevator: +2 alloys" },
  // the supply chain (Tijmen 2026-12-16): elevator -> depot -> forges and shipyards
  { id: "cargo_hub", name: "Cargo hub", a: "elevator", b: "depot", desc: "Orbital Depot next to a Space Elevator: a cargo hub, forges and shipyards next to it gain" },
  { id: "cargo_relay", name: "Cargo hub", a: "depot", b: "depot", chain: true, desc: "Orbital Depot next to a cargo hub: becomes a hub too, carrying the chain on" },
  { id: "supply_forge", name: "Supply chain", a: "depot", b: "zero_g", chain: true, onB: { add: { alloys: 3 } }, desc: "Zero-G Foundry next to a cargo hub: +3 alloys" },
  { id: "supply_yard", name: "Supply chain", a: "depot", b: "shipyard", chain: true, onB: { add: { alloys: 2 } }, desc: "Shipyard next to a cargo hub: +2 alloys" },
  { id: "solar_field", name: "Solar field", a: "solar", b: "solar", onB: { add: { energy: 1 } }, desc: "Solar Arrays next to each other: +1 power each" },
  { id: "microgravity_lab", name: "Microgravity lab", a: "zero_g", b: "habitat", onB: { add: { research: 2 } }, desc: "Orbital Habitat next to a Zero-G Foundry: +2 research" },
  { id: "exhaust", name: "Yard exhaust", a: "shipyard", b: "solar", onB: { add: { energy: -2 } }, bad: true, desc: "Solar Array next to a Space Shipyard: -2 power (exhaust fouls the panels)" },
];
/** Sky links (economy.ts skyLinks): an orbital right over a block, in one of its layers, changes the district below. */
export const SKY_LINKS: SkyLinkDef[] = [
  { id: "power_feed", name: "Power feed", orbital: "solar", district: "energy", layers: [0], onBlock: { add: { energy: 2 } }, desc: "Solar Array in low orbit right over a Generator district: +2 power, beamed down" },
  { id: "sun_shade", name: "Sun shade", orbital: "solar", district: "farm", layers: [0], onBlock: { mult: { food: -0.25 } }, bad: true, desc: "Solar Array in low orbit right over a farm: -25% food, it shades the fields" },
];
/** Building off the end of a Space Elevator (Tijmen 2026-12-16): an orbital beside the elevator in low orbit, or right
 *  above it in high orbit, costs this much less (its goods come up the tether). */
export const TETHER = { discount: 0.3 };
/** Defence platforms repair this much a month out of battle. */
export const DEFENCE = { repair: 10 };
/** The colony itself: a small base yield so a bad start never softlocks. */
export const BASE_YIELD = { minerals: 2, energy: 2, food: 2, research: 1 };
/** Sizes are rounded to even numbers so the orbit lane's two ends both sit over a block. */
/** The planet's molten core (core.ts): heat that Core Taps draw on. Every view of a shared planet draws on the same core.
 *  Heat = blocks x perBlock x the class's (or body's) factor. Taps run at full output down to `fadeBelow` of the heat, then
 *  fall off to nothing; below `quakeBelow` quakes shake buildings near taps; at zero the core is dead: volcanoes go extinct
 *  (mountains) and vents go quiet (plains). A tidal moon's giant kneads heat back in (`regen` a month). */
export const CORE = {
  /** 2026-12-16 (Tijmen "it should last 10x as long"): 10 -> 150, with taps drawing 3 instead of 2. */
  perBlock: 150,
  classMult: { volcanic: 1.6, lava_moon: 1.2, barren: 0.6, arctic: 0.9 } as Record<string, number>,
  bodyMult: { planet: 1, moon: 0.5, belt: 0, ring: 0 } as Record<string, number>,
  regen: { lava_moon: 0.9 } as Record<string, number>,
  /** Heat a lit tap draws a month. */
  tapDrain: 3,
  /** A full core: taps run at this times their output, easing to x1 where they start to fade. */
  surge: 1.5,
  fadeBelow: 0.5,
  /** Heat Exchangers: taps keep full output down to this instead (quakes still start at quakeBelow). */
  exchangers: { tech: "heat_exchangers", fadeBelow: 0.25 },
  quakeBelow: 0.5,
  /** Chance a month of a quake, per tap, at no heat left (scaled down toward quakeBelow), capped at quakeMax. */
  quake: 0.06,
  quakeMax: 0.4,
  /** Quakes hit buildings within this many steps of a tap. */
  quakeReach: 2,
  /** What each terrain turns into once the core is dead. */
  dead: { volcano: "mountain", geothermal: "plains" } as Record<string, string>,
  /** Rivals stop putting up new taps below this much heat. */
  aiStop: 0.6,
};

/** Climate (climate.ts, Tijmen 2026-12-17/18): every planet and moon has a temperature, an atmosphere and a sea level.
 *  Temperature (degrees at height 1) = `base` - `perDoubling` x log2(distance), distance = 1 / sqrt(sunlight), plus the
 *  air's shift and the class's own (`classShift`); each height level up is `lapse` colder. A block's band (`bands`, by
 *  its own temperature) decides what can be built there: only buried cities on `noCity` ground, only greenhouses on frozen `noFarm` ground.
 *  The sea: blocks lower than the sea level are water; at height 0 hotter than `boil` the seas are gone (old sea beds
 *  are salt flats, sea level 0), colder than `freeze` (or on an airless world) they are an ice shelf. Generators on
 *  scorched ground run on the heat (+`thermal`). Wind buildings make `wind` x their power. */
export const CLIMATE = {
  base: 20, perDoubling: 40, lapse: 8,
  boil: 85, freeze: -5,
  bands: [{ id: "scorched", min: 55 }, { id: "hot", min: 32 }, { id: "mild", min: 5 }, { id: "cold", min: -15 }, { id: "frozen", min: -Infinity }] as { id: Band; min: number }[],
  bandName: { scorched: "Scorched", hot: "Hot", mild: "Mild", cold: "Cold", frozen: "Frozen" } as Record<Band, string>,
  noCity: ["scorched"] as Band[],
  noFarm: ["scorched", "frozen"] as Band[],
  thermal: 2,
  /** Sealed districts (climate.ts sealOf): a city on `noCity` ground is dug in and cooled, a farm on `noFarm` ground or
   *  an ice shelf is under glass. Each needs its `tech` to build. The cooling or heating takes `power`, plus `perLevel`
   *  for each level above 1; a frozen one beside a `warmBy` district or `warmGround` is heated for nothing. Dark (no
   *  power), it takes `harm` damage a month, up to `harmCap`. Bombs and shells do `bombs` of their damage to a
   *  buried city. */
  seal: { power: 2, perLevel: 1, warmBy: ["energy", "industry"], warmGround: ["geothermal", "volcano"], harm: 8, harmCap: 60, bombs: 0.5,
    tech: { city: "buried_cities", farm: "cold_works" } as Record<string, string> },
  /** Sun Mirrors: power for each bare block beside them. A building made for one band gives `offBand` of its yield elsewhere. */
  mirror: 3, offBand: 0.5,
  /** Open dry ground every new world keeps at least this much of (an island rises if the sea took it all). */
  island: 3,
  atmo: {
    none: { name: "No air", temp: -20, wind: 0 },
    thin: { name: "Thin air", temp: -10, wind: 0.5 },
    normal: { name: "Breathable air", temp: 0, wind: 1 },
    thick: { name: "Thick air", temp: 15, wind: 1.5 },
    crushing: { name: "Crushing air", temp: 40, wind: 2 },
  } as Record<Atmo, { name: string; temp: number; wind: number }>,
  /** Odds of each kind of air per class (moons and planets); classes left out get normal air. */
  classAtmo: {
    continental: { normal: 4, thick: 1, thin: 1 }, ocean: { normal: 3, thick: 2 }, tropical: { thick: 3, normal: 2 },
    desert: { thin: 3, normal: 2, crushing: 1 }, volcanic: { thick: 3, crushing: 2, thin: 1 },
    arctic: { thin: 2, normal: 3 }, barren: { none: 3, thin: 2 },
    rock_moon: { none: 4, thin: 1 }, ice_moon: { none: 2, thin: 2 }, lava_moon: { thin: 2, none: 1, thick: 1 },
  } as Record<string, Partial<Record<Atmo, number>>>,
  /** Degrees each class adds on top of its sunlight (a tidal moon is kneaded hot by its giant). */
  classShift: { lava_moon: 45, volcanic: 8, arctic: -8, ice_moon: -10 } as Record<string, number>,
  /** Sea level by class (1 elsewhere: today's sea, water at height 0). */
  classSea: { ocean: 2, desert: 0 } as Record<string, number>,
  /** Where no sunlight is known (tests, the old one-planet game): distance by zone. */
  zoneDistance: { hot: 0.6, temperate: 1, cold: 1.8 } as Record<Zone, number>,
  /** Warming (climateMonth, Tijmen 2026-12-18 "go ahead"): degrees a month each of these adds while lit (an
   *  industrial district per level, a Power Plant, an Oil Rig, a Core Tap), times the air's `hold`; the world sheds `cool` of its
   *  warming a month, so a steady load settles at load / cool. Past each `rise` the sea comes up a level (a liquid sea
   *  only), and goes back down `fall` degrees below it. A drowned block comes back at `drownDamage`. Rivals put up no
   *  new Core Taps when the next rise is less than `aiWary` months off. */
  load: { industry: 0.003, power_plant: 0.002, oil_rig: 0.003, core_tap: 0.01 } as Record<string, number>,
  hold: { none: 0.25, thin: 0.6, normal: 1, thick: 1.5, crushing: 2 } as Record<Atmo, number>,
  cool: 0.005,
  rise: [6, 14],
  fall: 1,
  drownDamage: 40,
  aiWary: 120,
  /** Months ahead the news warns of the next shift. */
  warnMonths: 24,
  /** Migrated saves (v31 -> v32) keep their sea level 1 and liquid seas: their temperature is held inside these. */
  keepLiquid: [-12, 76] as const,
};

export const MIN_BLOCKS = 12;
/** The biggest gas giants. */
export const MAX_BLOCKS = 64;
/** Bigger rings mean more room, so more of the same costs more: past `free` of one district or building on a colony,
 *  each one more costs `step` more (built and queued count). Orbital structures of one family likewise. Research gets
 *  dearer as you know more: every tech known adds `tech` to the cost of the next. */
export const SPRAWL = { free: 4, step: 0.12, orbitalFree: 3, orbitalStep: 0.1, tech: 0.03 };
/** Fraction of the mineral cost returned on demolish. */
export const REFUND = 0.5;
/** Win: hold every block and have at least one structure in every lane (any layer). */
export const GOAL = "Hold every block and put a structure in every orbit lane";

/** Trade with other factions. Credits are a faction's treasury: a ledger, not cargo. Goods still only move by freighter.
 *  Each faction's market prices its orbital goods from supply (what its depots hold) and demand (what they keep back). */
export const MARKET = {
  /** Credits every faction starts with. */
  startCredits: 200,
  /** Price in credits of one unit when supply meets demand. */
  base: { minerals: 1, food: 1.5, alloys: 4, fuel: 10 } as Partial<Record<Resource, number>>,
  /** Price = base * ((want + depth) / (have + depth)) ^ elasticity, kept within [min, max] times base. */
  depth: 100,
  elasticity: 0.8,
  min: 0.25,
  max: 4,
  /** Units of each good every depot keeps back before it sells (on top of what its builds wait for and its upkeep). */
  floor: 40,
  /** Rivals keep more back: they save up for colony and survey ships in orbit. */
  aiFloor: { minerals: 200, food: 60, alloys: 80 } as Partial<Record<Resource, number>>,
  /** Tariff the host charges a visitor, by how the host feels about them: buyers pay more, sellers get less. */
  tariff: { friendly: 0.05, neutral: 0.1, wary: 0.2 },
  /** How rivals feel about each other (they don't keep relations with each other yet). */
  rivalRelation: 10,
  /** Relation gained per completed deal between you and a rival. */
  warmth: 0.5,
  /** Trade routes an AI faction runs at most, and the margin it wants before opening one. */
  aiRoutes: 2,
  aiMargin: 1.2,
  /** An AI lifts a good to orbit to sell once this much of it piles up on the surface. */
  aiExport: 300,
  /** Months between an AI's looks at its trade routes. */
  aiEvery: 6,
  /** Deals remembered for the trade overview. */
  log: 30,
};

/** What each choice is for, in a few words: the one line on its build card (Tijmen 2026-12-24: the numbers only on hover).
 *  One without a line here shows its `desc`. */
export const BUILD_ROLE: Record<string, string> = {
  // districts
  city: "Homes, and new land around it", farm: "Grows food", mine: "Digs up minerals", energy: "Powers the colony",
  industry: "Forges alloys from minerals", military: "Garrison, guns and recruits",
  buried: "Homes dug in under the heat, kept cool with power", glass: "Grows food under glass, kept warm with power",
  // buildings
  arcology: "Room for more workers", observatory: "Research, more the higher it stands", spaceport: "Cheaper orbit overhead, some alloys", lab: "Makes research",
  park: "Keeps people happy", foundry: "More alloys from minerals", recycler: "Minerals out of scrap", purifier: "More food from clean water",
  smelter: "Turns ore into alloys on site", battery: "Stores power for the lean months", hydroponics: "Half as much food again here", refinery: "Half as much ore again here",
  oil_rig: "Pumps up power, fuels its neighbours", crystal_harvester: "Research, and gems to sell", fuel_refinery: "Makes the fuel ships jump on",
  power_plant: "Half as much power again here", wind_turbine: "Power, more the higher it stands", tidal: "Power from the tide, best by a shore", vertical_farm: "Grows food inside the city",
  core_tap: "Huge output, drains the core", sun_mirrors: "Power, more beside open scorched ground", solar_furnace: "Alloys melted by the sun", cryo_lab: "The strongest research building",
  flak_battery: "Shoots down landing troops", rocket_battery: "Hits ships in low orbit", plasma_battery: "Hits ships in low and high orbit", bunker: "Makes the block hard to take",
  shield_dome: "No landings nearby", barracks: "Bigger garrison, trains engineers", war_factory: "Builds tanks and mechs", commando_school: "Trains commandos",
  artillery_park: "Trains artillery",
  // orbitals, by family
  depot: "Stores goods in orbit", strut: "Free long jumps from the ring's middle", shipyard: "Builds your ships", solar: "Power for the colony below", habitat: "Workers living in orbit",
  zero_g: "Forges alloys in orbit", elevator: "Lifts goods, boosts the block below", defence: "Guards this world in orbit", cannon: "Fires at enemy ships and drop pods",
  // shaping the land
  reclaim: "Sea into fertile land", clear_jungle: "Jungle into plains", drain: "Swamp into plains", thaw: "Ice into plains", fill_crater: "Crater into plains",
  excavate: "Dig up what they left, then plains", detox: "Marsh into fertile land", harvest_spires: "Research now, then plains", fill_chasm: "Chasm into plains",
  salvage: "Strip it for alloys, then plains", dig: "One level lower, its deposit dug out",
};
