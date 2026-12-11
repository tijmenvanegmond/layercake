# How Layercake works

How each system is built and the calls Tijmen made along the way (dates are when he made them). Moved here from CLAUDE.md on 2026-12-11, unchanged apart from the headings; the vision and the design-call log are in ROADMAP.md. Where this and the code disagree, the code wins.

## The planet: blocks, features, districts, pops and power

- Built: height + deposits + dig, fog + orbital scan + landing, growing city borders (border grows in tick() up to reach = level + 1, scanned blocks only, cliffs cost 2; ownership is derived in settle()), ground scan, new cities allowed on ground-scanned land outside borders, orbit in two layers (low/high = 0/1, state.orbit[block][layer], null = empty, one slot per block per layer; OrbitalDef.layers says where each fits; mid orbit was removed on Tijmen's call 2026-12-10, save v21), with block i and i + n/2 sharing one lane (so sizes are even).
- Surface scan vs deep survey, oil, seeded random events (engine stays pure: state.log + state.nextEvent), research unlocks.
- Features: TERRAIN entries with `blocker` (volcano, jungle, ice, swamp, ruins) take no district and no landing; each is cleared (TERRAIN_ACTIONS with clear/find) or kept (TerrainDef.keep, some yields need a tech).
- Building on volcanoes and planet tapping (Tijmen 2026-12-11, no save bump: `GameState.core` undefined = full): TerrainDef.buildTech lets districts that list a blocker terrain go on it once known (Lava Foundations: generators, mines, industry on volcanoes). The Core Tap (BuildingDef.core, terrain/anyTerrainTech: volcano until Mantle Bores) taps the molten core in core.ts: coreMax by class/body (rings and belts none), output x tapFactor(heat) (full down to CORE.fadeBelow), each lit tap drains CORE.tapDrain a month in coreMonth (from tick), seeded quakes below CORE.quakeBelow knock buildings near taps down, a dead core turns volcanoes into mountains and vents into plains (CORE.dead). Shared planets draw on one core: each tick records coreDrain, syncRing sets every view to sharedCore(). Rivals stop new taps below CORE.aiStop.
- Small structures were removed on Tijmen's call (clarity); don't bring them back.
- District levels (Tijmen 2026-12-11, save v24; replaced the two-slot "expand" upgrade): Block.level, districts 1..LEVELS.max = 3, cities 1..CITY.maxLevel = 5 (levelOf/maxLevelOf in ring.ts; a city's level is also its size), raised by the "upgrade" order. LEVELS/LEVEL_PERKS in data.ts: L2 +50% own yield (jobs too), L3 second building slot (slotsOf, Block.building2) plus hub for districts (isHub: synergies landing on it +50% gains, +1 fort), a focus for cities; cities L4 hub, L5 (Dense Zoning) focus counts double (focusMult). A district's L3 needs colony pops. Use buildingsOn/hasBuilding/defenceOf/structure rather than reading b.building alone.
- Cities of level 3 take a focus (Block.focus, CITY_FOCI; focus synergies match Match.focus; Market credits are Economy.credits, Citadel garrison via SynergyDef.garrison).
- The build menu (src/ui/menu.ts) opens on the block's card (level pips, slots, yield, jobs, power, focus, synergies, defence); each choice's full stats are its tooltip (a tipProvider in menu.ts).
- Pops: one number per colony (GameState.pops; undefined = exactly housing, for hand-built test states).
- Housing = positive `workers` yields (cities), jobs = negative ones; staffing = pops / jobs.
- Growth, starvation and overcrowding run in tick() via popGrowth(); recruitment drafts pops in ground.ts raise() (levy = GameState.levy, setLevy/demobilise); troop ships take crews from the garrison then pops, colony ships take POP.colonists; migration between factions on shared rings is src/rules/pops.ts, run monthly in tickEmpire.
- Pops and soldiers eat food per head (foodUpkeep, in economy's net; cities have no food upkeep of their own). Balance in POP (data.ts).
- Power (engine economy().power, POWER in data.ts): energy is not a good (not in RESOURCES/Stock); Yield.energy is supply (+) or load (-) on one grid per colony (Tijmen picked one pool, not flow along the ring); batteries (GameState.charge) cover shortfalls, then blocks go dark in POWER.shed order (state.off = switched off by hand); launches draw power; spare power sells for credits (powerSales in empire.ts); lane freight fees are credits, in-system hauls free.

## Orbit

- Space elevators are grounded (take the block's building slot) and give the cheapest launch tier; ships come from Space Shipyards in orbit (low or high, one job each); warships park over a planet in a layer (Warship.planet/layer), battles are per planet with high screening low, and blockade depth is state.siege.
- Orbitals (Tijmen 2026-12-08: keep the eight types, level them up; survey satellites deorbit): each level is its own ORBITALS entry (kind = family, level, from = the level below, cost = the step), so a slot holds one id; upgrading is an "orbital" action onto the slot holding `from` (menu offers it on a built slot); countOrbital/isOrbital match the family; depot storage, yard jobs/cruisers, guns, lift and Starport repair are fields on the entry.
- Satellites are oneShot (survey, never take the slot).
- Orbit is drawn as 16x16 palette sprites per level (src/ui/sprites.ts, SVG <image>s, scale via orbitScale).

## Galaxy, empire, logistics, research and trade

- Each game is a generated star system (src/rules/system.ts, data in STARS/SYSTEM); Empire layer in src/rules/empire.ts over a galaxy (src/rules/galaxy.ts); planets are addressed galaxy-wide as system*100+index (pid/sysOf/idxOf), colonies are {planet, state}.
- Logistics: GameState has stock (surface) and orbitStock, standing lifts and a construction queue; the player uses order() (paid now, built over months), apply() is the instant version for tests, previews and hypotheticals.
- Empire has fleet (flights with depart/arrive months and a path of systems) and yards; travelTime()/pathBetween()/laneOpen() live in galaxy.ts.
- Each colony orbit is a depot (capacity via depotCapacity); orbital goods count system-wide through state.nearby (withNearby/nearbyFor), orders and yards wait for missing goods, and the dispatcher hauls them with the nearest idle freighter (requests, overflow, then lane routes, which only run between systems).
- All freight goes through src/rules/logistics.ts (hulls, depots, requests, routes, dispatch, deliver); trade and war should build on it rather than adding parallel transport.
- Research is a tree (TECHS with branch + requires, TECH_BRANCHES) with an empire-wide queue in src/rules/research.ts: colonies' research is pooled monthly into the queue (empire.research); the engine's apply({kind:"research"}) stays as the instant version for tests and rivals.
- Trade (src/rules/trade.ts): credits are a per-faction ledger, markets price orbital goods by supply and demand, trade routes are lane routes with `trade.side` to a foreign depot under a pact; outbound trips are Flights of kind "trade" settled for all factions at once in settleTrades(), and the way home is ordinary freight.
- Bodies (src/rules/bodies.ts, Tijmen 2026-12-10): moons (settled like planets, 6-10 blocks, cheap launches), asteroid belts (system map only, never entered: mining ships built at a shipyard (Yard kind "miner") are assigned to a belt, Empire/Rival.miners, berths = size shared by all, each ship at the belt ships beltYield to the depot in that system) and ring habitats (built at a shipyard, extended two segments at a time with the "extend" action, no mining; drawn inside out via util rad and warpGeo.inv = ringInv(n) (bigger rings draw bigger: rim at 290 for 6 segments up to 490 at 26+, instead of ringZoom); two orbit layers drawn out past the rim (util orbitRadius/layerAt, RING_ORBIT), no elevators (BodyDef.hull, fitsLayer), flat ground via BodyDef.flat) are SystemPlanet kinds listed after a system's planets; PlanetClassDef.body picks their BODIES rules.

## Fleets and space war

- Fleets (src/rules/navy.ts, UI src/ui/navy.ts): every warship has Warship.fleet, Empire/Rival.navy holds named fleets with an order (hold, patrol, guard, blockade; rivals "ai") and a stance (withdraw pulls back to repair, hold fights on); new ships join the nearest fleet with reinforce; navyMonth runs after warMonth, and rivals' repairing fleets sit out their war plans (besidesRepairs).
- Command is Stellaris-style (src/ui/command.ts): the outliner (#fleetbar) picks a fleet (ui.fleet) or army (ui.army = the planet it waits over), right-clicks on the maps order it (Shift queues Fleet.route; an enemy glyph's data-efleet gives an attack order), stances are aggressive/evasive/passive (stanceOf reads pre-v19 values); armies are your Landers, raised at home (raiseArmy), moved alone or aboard an escort (Fleet.army, unloadArmies before navyMonth).
- System navigation (src/rules/nav.ts): lanes end at jump points on each system's rim; warship trips are segments (planet → jump, lane, jump → jump across each system on the way, jump → planet) timed by navSegs/fleetTime with Warship.from/dest, long in-system hops take time, and warMonth's intercept() stops ships passing through a system an enemy holds; src/ui/movers.ts draws every warship marker (parked and under way, plus jump points) between months using clock.phase, as src/ui/fleetart.ts fleetMarker (pixel ships + a count/strength chip, gold ring on the picked fleet, red for sides at war; one badge per side per system on the galaxy map, one marker per side per planet on a system map; a click on yours picks it), only moving the markers' transforms when nothing else changed.
- War lives in src/rules/war.ts (warships, battles, blockades, interception, raids, supply, rival war plans; UI in src/ui/war.ts): a fleet alone in a system holds it, which sets state.blockaded on the enemy colonies there and Empire/Rival.avoid for routing.
- Warships have classes (SHIP_CLASSES: frigate = the WARSHIP numbers, fast; cruiser = heavy, slow, needs a Drydock = shipyard level 2; Warship.cls, absent = frigate; fleets fly at the slowest ship).
- warMonth records empire.battles (every unit's hull before and damage taken); src/ui/battle.ts plays the battle over the planet in view with exactly those losses, holding the clock like arcade.ts.
- Rival planets in known systems open read-only (ui.foreign: ui.state is their ring with their blocks as holder, no menu, side panel = war.ts foreignPanel with the orbit fleets and invasion; the bar keeps your own colony).

## Shared planets, invasions and the ground war

- Shared planets are a core mechanic (Tijmen: "a USP"): several factions' colonies on one planet, each its own GameState, synced by src/rules/shared.ts (block.holder marks other factions' blocks; syncPlanets runs monthly and in withColony, only at the top level, never in a rival's asEmpire view).
- Ground war (src/rules/ground.ts) is colony vs colony on a shared ring; invasions land a beachhead colony.
- Ground stacks (Tijmen 2026-12-10, save v22): the garrison (GameState.units/troops) only defends its colony's blocks and never attacks; troops that land, or are mustered from the garrison (muster/standDown), stand on blocks as GameState.stacks and move by orders (orderMove, routeOf: the short way round that open water doesn't cut). march() runs every stack's step monthly in groundWar (walkCost to walk; stepping onto enemy land or an enemy stack is a fight with attrition, push and stepCost, each side's strength scaled by fightMods: forts, Shield Domes, city streets, high ground, cliffs, attacking out of the sea, GROUND.terrain; a stack with less than one whole soldier is gone; stacks under way march on rings you hold alone too); rivals order theirs with groundOrders (testkit commandGround does it for your side in tests); empire.groundFights records the month's fights.
- UI src/ui/ground.ts: chips on the ring (click picks ui.stack, right-click a block sends it), order paths, panel rows and outliner rows.
- Invasions (Tijmen 2026-12-08): troop ships that arrive wait in high orbit as one force per side per planet (Empire/Rival.landers, landings() in empire.ts); the player picks the block (orderDrop, checkDrop, dropTargets; ui.drop arms the pick on the ring), rivals drop at bestDrop as soon as they blockade.
- Pods are shot by ground flak plus every enemy ship or platform in low orbit (GROUND.orbitFlak), less your low-orbit cover (coverOf); your warships in low orbit with no enemy there also bombard the colony's troops (bombardment, GROUND.bombard; bombarding = breaching); a waiting force with enemy guns in high orbit and no escort loses GROUND.exposed a month.
- Troops: infantry (`units`, raised by cities) plus specialists in `troops` (armor, engineers, commandos; TROOPS) trained by buildings with `trains`; fights compare strength().
- Defence buildings: flak, fort, shield, garrison fields on BuildingDef; they build only on the Military district (DistrictDef garrison/fort), and the Orbital/Siege Cannon (OrbitalDef.onDistrict) sits in low orbit over one.
- Warships in low orbit with no enemy there hold Shield Domes down (breaching), and drops may also land on free land (freeSites).
- The defender's cities and Flak Batteries shoot down part of each landing (flakLosses, commandos exempt); empire.drops records this month's landings, and src/ui/arcade.ts plays them out on the ring (one drop pod per unit, each streaking down on its own onto the block, exactly the rules' losses hit; the clock holds until it ends or is skipped). Landed troops form a stack on that block. On a ring habitat (warpGeo.inv) the strip runs down past the rim to the ring's orbits (arcade LOW rows): pods climb over the rim from the transports outside, turn in the interior (RING_TURN_ROW) and come down onto the inner face; the rules are the same as on a planet.

## Saves, the clock and the end of the game

- Saves are versioned: bump SAVE_VERSION and add a MIGRATIONS step instead of changing the save key.
- economy() is memoised per GameState object, so rules must never change a state (or an Economy) in place: always return a new one.
- The running clock autosaves every 3 s (actions save at once), a frame counts at most 0.25 s of play, and yearly checkpoints (save key + "-check"/"-back") back the end screen's rewind.
- Empty colonies and game over: deserted() colonies (no pops, troops or city) are abandoned; gameOver() in empire.ts, end screen in src/ui/over.ts.

## UI and art

- UI state is one store `ui` in src/ui/state.ts (ui.state is a getter/setter onto the viewed colony).
- The planet build UI is the context menu in src/ui/menu.ts.
- UI look (Tijmen 2026-12-08: pixel style everywhere, no monthly yield popups, don't over-explain; the game is intuitive): src/ui/icons.ts draws 8x8 pixel icons and 9-slice frames (CSS vars --f-*, worn with border-image) at start-up; px() swaps emoji in panel HTML for icons, so keep writing emoji in strings. Fonts are Pixelify Sans + Silkscreen (OFL, src/ui/fonts). The planet side panel is tabbed (ui.tab: colony, logistics, research, synergies); options (sound, ring style, new game) sit behind the ☰ popover. Keep help text to a line or a title tooltip. UI juice lives in src/ui/fx.ts (overlay SVG so planet re-renders never cut effects; WebAudio synth, no asset files).
- Ring art is pixel art (src/ui/pixel.ts): each block is a 16 px column of a flat strip (strata, features, palette-string sprites for districts and buildings, plus troops along the fronts), bent round the ring onto a canvas under the SVG by a WebGL shader (src/ui/warp.ts, CPU lookup-table fallback), redrawn only when the blocks, frame or size change; the SVG keeps the hit areas and overlays (#planet.px makes them transparent).
- Frames tick 6 times a second of unpaused play.
- Animation (Tijmen 2026-12-08): action motion runs in short bursts on each block's own clock (blockFrame), while ambient loops (smoke, steam, beacons, blinkers) run all the time on an ambient clock with its own speed and phase per block (ambient), so nothing pulses in step; dark blocks show neither.
- ui.art.pixel switches to the classic labelled bands, ui.art.night moves the sun.
- Tooltips: src/ui/tip.ts is the only one (native titles, SVG <title> included, become data-tip as they appear; tipProvider() adds rich tips such as the ring and the bar chips in src/ui/restip.ts; Shift holds a tip).
- The bar's graphs read src/ui/history.ts, a UI-only rolling 24 months per colony stored under the save key + "-hist" (not in the save, no SAVE_VERSION bump).

## Direction

- Direction: Radial 4X (see ROADMAP.md).
- Not built yet (from the mod plan): more landings later in the game.
