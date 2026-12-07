# Layercake

Formerly Radial Planets (renamed 2026-12-07). The repo folder and the browser save keys keep the old name so saves carry over.

A small browser game. Your planet's surface is a ring of blocks, one per point of planet size (6 to 30). Each block stacks four layers, drawn as an outward-facing wedge:

0. **Deposit** (innermost, underground): bare rock, a mineral deposit, rare crystals (✦) or oil. Mines work any dry block with a deposit; oil under a generator makes an oil well; Dig digs a deposit out for a one-off payout instead.
1. **Terrain** with a **height** of 0 to 3. Higher ground makes the band thicker, so the planet gets a skyline. Neighbours 2+ levels apart are split by a cliff (orange) and share no synergies. Generators gain wind energy on high ground; farms on peaks lose half their food. Dig lowers an empty block by one level (peaks need Deep Excavation). Types: plains, fertile soil, mountains, water, ore vein, geothermal vent. Seeded by planet class.
2. **District**: city, industrial, agricultural, mining, generator. Terrain decides which are allowed; water needs a tech.
3. **Building** (outer): one per block, the district decides which.

**Galaxy.** Every new game generates a ring galaxy of 12 star systems joined by FTL lanes. You start knowing only your home system; survey ships (20 alloys, 40 energy, from a colony's orbit) fly out and reveal systems one lane out when they arrive, and colony ships can settle any rocky planet in a surveyed system. Freight between systems costs double. Tab cycles colonies → system map → galaxy map.

**Rivals.** Two AI factions play the same rules elsewhere on the ring: they grow their planets, build ships, survey and settle. Meet them by surveying their systems. Relations sour when your colonies crowd theirs; a trade pact adds research to every colony on both sides. Below -50 they are hostile: with warships they declare war (see Controls → War).

**Star system.** Each system is generated from its seed: a star (red dwarf to blue giant) and 4 to 7 planets. Distance from the star, scaled by its brightness, decides each planet's zone (hot, temperate, cold) and so its class: desert or volcanic close in; continental, ocean or tropical in the temperate band (always at least one); arctic or barren further out; gas giants past the frost line, which can't be landed on yet. Pick a planet on the system map and send the colony ship; you can redirect it until you land. Ships take months to fly (more across FTL lanes); the maps and the sidebar show them in flight with their ETA. More colony ships are built in 6 months at a colony with a level 2 city (200 minerals, 60 alloys, 50 food, from orbit). Orbital goods sit in depots shared across each system; freighters (one per colony to start, more from its shipyard) fly routes from orbit to orbit and back, carrying one cargo per trip (energy per unit at the source), and research is shared. Tab cycles from the system map through your colonies.

**Landing and territory.** A new planet starts hidden. Your colony ship gets 3 orbital scan sweeps (each reveals 5 blocks' terrain and height), then you pick where to land; that block becomes your first City and the clock starts. Cities grow borders: a city's border starts 1 step out and spreads one more step every few months (6, then 12, 18...) up to level + 1 steps (so a new city grows to 2). A step across a cliff costs 2, and borders stop at blocks nobody has scanned. Expanding means ground-scanning past your edge (reveals terrain and height), a deep survey (any range, reveals the deposit), then founding a new city on any scanned land that suits one, even outside your borders, or growing a city (up to level 4). Blocks with a district stay yours even outside any city's reach.

**Orbit.** Every block has an orbit stacked outward above it, with no cap; each level up costs 50% more. A block and the block opposite it share one lane (which is why planet sizes are always even): holding either one lets you build over both, and structures anywhere in a lane can trigger lane synergies. Structures: Survey Satellite, Solar Array, Orbital Habitat, Zero-G Foundry, and the Space Elevator (lowest slot only, +50% output on the block below). Hover a block to see its lane.

Neighbouring blocks trigger **synergies** (the ring wraps), drawn as glowing arcs: green good, red bad. Hover a block with a tool to see what placing it would change, including new synergies (dashed).

The idea comes from the Stellaris mod `stellaris-radial-planets`; the rules here are a standalone port of its tables.

## Run

```
npm install
npm run dev        # http://localhost:5173
npm test           # rule tests (node --test, no extra packages)
npm run typecheck
npm run build      # static site in dist/
```

Needs Node 22.18 or newer (the tests run TypeScript directly).

## Controls

- Click a block, or the ＋ above it in orbit, to open the build menu. It lists only what fits there, with each option's cost (🛰 = paid from orbit), build time and monthly effect. Options that are short of goods or tech are greyed with the reason. Hover an option to preview it on the ring; shift-click keeps it as a tool. Right-click or Esc closes the menu or drops the tool.
- Builds go into the colony's construction queue (one builder, up to 6 orders, paid when ordered, full refund on cancel). Scaffolding on the ring shows the months left.
- The Logistics panel shows the surface (🏔) and orbital (🛰) stock and the launch capacity. Set standing launch orders there, such as ⬆ 10 alloys a month.
- Depots: every colony's orbit is a depot (400, +600 per Orbital Depot), and orbital goods are shared across the system. Builds and shipyards draw on every depot in the system; what isn't local is fetched by the nearest idle freighter, and the queue shows "waiting for…" with the ETA. Freighters also move overflow out of full depots. Between systems, add lane routes on a colony's system map: a resource, a destination in another system, and a rule ("carry 25 a trip" or "keep 100 stocked there"); ▲▼ set priority. The galaxy panel's Logistics section lists every route, stalled ones first with the reason, plus waiting jobs and shortages.
- War: build warships at a colony (+ Warship, from orbit). On the galaxy map pick a system and "Send n from X" to move a fleet; faction rows have Declare war / Offer peace. A fleet alone in an enemy system blockades its colonies (no launches, no freight, shipyard stops, 10% of the depot raided a month) and destroys its freighters, colony and survey ships passing through. Warships pay upkeep from a depot in their system or one lane away, or wear down.
- Shared planets: a colony ship can settle beside another faction on any world with free land; you only land on free ground, and borders grow until they meet. Their blocks are hatched in their colour on your ring, and the system map shows a bar of who holds what. Border edges trade research under a pact and sour relations without one.
- Ground war: cities raise a garrison (🪖). Colonies at war on one planet fight over their border, a block at a time toward the side with fewer units (cliffs and cities take longer); a colony with no city and no units left falls. While your fleet holds an enemy colony's orbit, its planet panel can send a troop ship (10 units) that lands a beachhead or reinforces your colony there.
- Double-click drills down: a system on the galaxy map opens its system map, and your colony on a system map opens the planet. Esc goes back up a level (after dropping the tool or clearing the selection).
- The left sidebar lists neighbours: other planets in this system and systems one FTL lane away, with who holds them. Click to jump; ◀ hides it.
- While a scan tool is armed, hovering shows its footprint (pulsing blue = still unknown) and the tooltip says how many unknown blocks it would uncover. It never shows what is underneath before you scan.
- Space pauses. ⏩ runs 3 months per second.
- Hotkeys: 1-5 districts (city, farm, mine, generator, industry), G grow city, S ground scan (or orbital scan before landing), V deep survey, D dig, X demolish, L land, M mutes sound.
- Hover a block for a tooltip of what the current tool would do. Locked items show the research they need; costs you can't pay show in red.
- Random events (meteors, good harvests, flares, blights, new veins, uplift) hit every 20-35 months and show as toasts.
- The game saves itself in the browser (localStorage). "New system" starts a new game.

## Rules in one paragraph

Each colony has a surface stockpile (districts, buildings, cities) and an orbital stockpile (orbitals, ships, freight); launch orders move goods between them within the launch capacity. Every month each block yields its district + building + terrain bonus + synergies. Cities provide workers; other districts need them, and when there are too few, every job block runs at the staffing ratio. When a stockpile would drop below zero, blocks that consume that resource run at half. The colony itself yields a little (2 minerals, 1 energy, 1 food, 1 research) so a bad start can't softlock. Goal: hold every block and have a structure in every lane.

## Layout

| Path | What |
|---|---|
| `src/rules/data.ts` | All content and balance: landing (scans), cities, events, orbit structures, terrain (heights, deposit odds), deposits, dig, districts, buildings, terrain bonuses, synergies, techs, terrain actions, planet classes |
| `src/rules/engine.ts` | Pure rules: `newGame`, `economy` (both stockpiles and launches), `tick`, `check`, `order`/`apply`, `setLift`, `preview`, `territory`, `goalReached` |
| `src/rules/system.ts` | Pure seeded star-system generator |
| `src/rules/*.test.ts` | Rule tests (engine, system, empire) |
| `src/rules/galaxy.ts` | Pure seeded galaxy: systems on a ring, FTL lanes, galaxy-wide planet ids |
| `src/rules/empire.ts` | Pure empire layer: galaxy, known systems, colonies, ships, flights and travel times, shipyards, survey, freighters, rivals and diplomacy, `tickEmpire` |
| `src/rules/war.ts` | Pure war: warships, battles, blockades, interception, depot raids, supply, war and peace, the rivals' war plans |
| `src/rules/shared.ts` | Pure shared planets: syncing several factions' views of one ring, free land, border edges |
| `src/rules/ground.ts` | Pure ground war between colonies on one ring: units raised by cities, fights over the border, beachheads |
| `src/rules/logistics.ts` | Pure logistics: freighter hulls, routes (fixed cargo or keep-stocked, with priority), system depots and requests, the monthly dispatcher (auto-haul in a system, overflow, lane routes), delivery, overview report |
| `src/rules/testkit.ts` | Shared helpers for the rule tests |
| `src/rules/ai.ts` | Greedy planet planner used by rivals and the smoke test |
| `src/ui/galaxy.ts` | Galaxy map and survey panel |
| `src/ui/state.ts` | The one mutable UI store (`ui`), versioned saves and migrations |
| `src/ui/render.ts` | Header bar, side panels, and the switch between planet and system view |
| `src/ui/planet.ts` | Planet ring: wedges, cliffs, synergy arcs, orbit stacks |
| `src/ui/system.ts` | System map and its side panel |
| `src/ui/war.ts` | Warship lines, blockade banner, fleets on the galaxy map, fleet orders |
| `src/ui/menu.ts` | The context build menu for blocks and orbit slots |
| `src/ui/fleet.ts` | Ships in flight on the maps, and fleet lists with ETAs |
| `src/ui/nav.ts` | Left sidebar: neighbouring planets and systems, your ships in flight |
| `src/ui/feedback.ts` | Turns state changes into effects (bursts, floats, toasts, sounds) |
| `src/ui/input.ts` | Mouse, keyboard, buttons, tooltip |
| `src/ui/util.ts` | DOM helpers, formatting, ring geometry |
| `src/ui/main.ts` | Entry: starfield and the game clock |
| `src/ui/fx.ts` | Juice: particles and floating text on an overlay SVG, toasts, shake, WebAudio blips (no assets) |
