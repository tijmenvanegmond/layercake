# Layercake

Formerly Radial Planets (renamed 2026-12-07). The repo folder and the browser save keys keep the old name so saves carry over.

A small browser game. Your planet's surface is a ring of blocks, one per point of planet size (6 to 30). Each block stacks four layers, drawn as an outward-facing wedge:

0. **Deposit** (innermost, underground): bare rock, a mineral deposit, rare crystals (✦) or oil. Mines work any dry block with a deposit; oil under a generator makes an oil well; Dig digs a deposit out for a one-off payout instead.
1. **Terrain** with a **height** of 0 to 3. Higher ground makes the band thicker, so the planet gets a skyline. Neighbours 2+ levels apart are split by a cliff (orange) and share no synergies. Generators gain wind energy on high ground; farms on peaks lose half their food. Dig lowers an empty block by one level (peaks need Deep Excavation). Types: plains, fertile soil, mountains, water, ore vein, geothermal vent. Seeded by planet class.
2. **District**: city, industrial, agricultural, mining, generator. Terrain decides which are allowed; water needs a tech.
3. **Building** (outer): one per block, the district decides which.

**Galaxy.** Every new game generates a ring galaxy of 12 star systems joined by FTL lanes. You start knowing only your home system; survey ships (20 alloys, 40 minerals, from a colony's orbit) fly out and reveal systems one lane out when they arrive, and colony ships can settle any rocky planet in a surveyed system. Freight inside a system is free; trips between systems cost credits. Tab cycles colonies → system map → galaxy map.

**Rivals.** Two AI factions play the same rules elsewhere on the ring: they grow their planets, build ships, survey and settle. Meet them by surveying their systems. Relations sour when your colonies crowd theirs; a trade pact adds research to every colony on both sides. Below -50 they are hostile: with warships they declare war (see Controls → War).

**Trade.** Every faction has a treasury of credits and a market: prices for orbital goods follow what its depots hold against what they keep back. Under a pact you can run trade routes from your depot to one of theirs: sell (carry goods there, paid on delivery) or buy (fly out empty, pay on loading, bring the goods home). The host adds a tariff that shrinks as relations warm, and every deal warms them. Rivals buy your spare goods under a pact, trade with each other, and never sell into your depots unasked; embargo a good to keep them off it.

**Star system.** Each system is generated from its seed: a star (red dwarf to blue giant) and 4 to 7 planets. Distance from the star, scaled by its brightness, decides each planet's zone (hot, temperate, cold) and so its class: desert or volcanic close in; continental, ocean or tropical in the temperate band (always at least one); arctic or barren further out; gas giants past the frost line, which can't be landed on yet. Pick a planet on the system map and send the colony ship; you can redirect it until you land. Ships take months to fly, and years over a lane without a jump gate; late in the game they can jump anywhere on jump fuel; the maps and the sidebar show them in flight with their ETA. More colony ships are built in 6 months at a Space Shipyard of a colony with a level 2 city (200 minerals, 60 alloys, 50 food, from orbit). Orbital goods sit in depots shared across each system; freighters (one per colony to start, more from its shipyard) fly routes from orbit to orbit and back, carrying one cargo per trip (credits per unit between systems), and research is shared. Tab cycles from the system map through your colonies.

**Research.** One tech tree for the whole empire, drawn as the layers of the cake: Interstellar, Orbit & logistics, Surface and Deep, plus Military and Trade branches that are placeholders for now. Techs need earlier techs and unlock buildings, orbitals, a freighter hull and empire-wide bonuses. Every colony's research is pooled each month and spent on the research queue in order; progress on a tech is kept if you drop it. With nothing queued, research banks up and is spent once you queue something. Press T (or the 🔬 button) for the research window: drag to pan, wheel to zoom, click a tech to queue it with whatever it still needs, shift-click to research it next.

**Landing and territory.** A new planet starts hidden. Your colony ship gets 3 orbital scan sweeps (each reveals 5 blocks' terrain and height), then you pick where to land; that block becomes your first City and the clock starts. Cities grow borders: a city's border starts 1 step out and spreads one more step every few months (6, then 12, 18...) up to level + 1 steps (so a new city grows to 2). A step across a cliff costs 2, and borders stop at blocks nobody has scanned. Scanning comes from survey satellites, two kinds by orbit: from high orbit a survey is wide (radius 3) but only shows the surface; from low orbit a deep scan is narrow (radius 1) but shows what lies underground. Wide-Field Optics and Deep Core Sensors widen them. Your colony ship arrives with 3 survey satellites; cities also see one block past their full reach, so borders never wait on fog. Expanding means founding a new city on any scanned land that suits one, even outside your borders, or growing a city (a bigger city scans further). Blocks with a district stay yours even outside any city's reach.

**Orbit.** Orbit has two layers, low and high, with one slot over every block in each, so a planet of n blocks has 2n slots and no more. You pick the layer when you build; high orbit costs 50% more and takes 4 months longer. A block and the block opposite it share one lane (which is why planet sizes are always even): you can build over a block you hold, or over the block opposite it when nobody else holds that, and structures anywhere in a lane can trigger lane synergies. Each structure fits certain layers: Orbital Depot, Space Shipyard, Zero-G Foundry and Orbital Habitat (low or high), Solar Array (high or low), Survey Satellite (high or low; it surveys one block further from high orbit), Defence Platform (high or low), and the Space Elevator (low only, tethered to the block below: it takes that block's building slot and gives it +50% output). Scrap a structure to free its slot (half its cost back).

**Power.** Energy is not a stockpile. Each colony is one power grid: generators (and kept volcanoes, oil wells, orbital Solar Arrays) supply it, and cities, industry, mines, most buildings and orbitals draw on it. The ⚡ chip shows made / used, with the batteries under it: every colony lands with 20 of storage, and each Battery Bank adds 40. When load is over supply the batteries cover the gap; once they are flat, blocks go dark, lowest priority first (orbitals, industry, mines and generators' extras, farms, cities last). A dark block does nothing and draws nothing, and a dark city houses half its pops; on the ring its lights go out. Right-click a block to switch it off by hand, so the grid keeps what you care about lit. Spare power past full batteries is sold for credits. Solar flares halve generators for two months.

**Lifting goods.** Launches up draw power at the launch site, cheapest capacity first: each Space Elevator lifts 60 a month at 0.02 power each, each Spaceport 20 at 0.1, and the colony's own shuttles 10 at 0.2. They run on spare power and may use the batteries down to half. Without an elevator, getting goods up is slow and power-hungry.

**Shipyards.** Ships (colony, survey, freighters, warships, troop ships) are built at Space Shipyards in orbit, from the goods in the depots. Each shipyard works one ship at a time, so a second shipyard doubles the yard's output. Colony ships still need a level 2 city for colonists; a finished one waits in orbit as a ship of its own that you can send, escort or lose.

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

- Click a block, or an orbit slot above it (low or high ring), to open the build menu. On a slot it lists what fits in each layer over that block. It lists only what fits there, with each option's cost (🛰 = paid from orbit), build time and monthly effect. Options that are short of goods or tech are greyed with the reason. Hover an option to preview it on the ring; shift-click keeps it as a tool. Right-click or Esc closes the menu or drops the tool.
- Builds go into the colony's construction queue (one builder, up to 6 orders, paid when ordered, full refund on cancel). Scaffolding on the ring shows the months left.
- Launches are automatic: each month the colony lifts what its builds, shipyards, warships and outbound routes wait for (oldest build first), then tops up a small buffer in the depot with spare capacity. So orbital builds and ships can be ordered with the goods still on the surface. The Logistics panel shows the surface (🏔) and orbital (🛰) stock, what went up this month and why, and what is waiting on launch capacity (build a Spaceport or Space Elevator). Manual launch orders (such as ⬆ 10 alloys a month, or ⬇ to bring goods down) are tucked under "Manual launch orders" as an override.
- Depots: every colony's orbit is a depot (400, +600 per Orbital Depot), and orbital goods are shared across the system. Builds and shipyards draw on every depot in the system; what isn't local is fetched by the nearest idle freighter, and the queue shows "waiting for…" with the ETA. Freighters also move overflow out of full depots. Between systems, add lane routes on a colony's system map: a resource, a destination in another system, and a rule ("carry 25 a trip" or "keep 100 stocked there"); ▲▼ set priority. The galaxy panel's Logistics section lists every route, stalled ones first with the reason, plus waiting jobs and shortages.
- War: build warships at a colony's shipyard (+ Warship, from orbit). Warships gather in named fleets (galaxy panel → Fleets: rename in place, split off the damaged half, merge, pick which fleet takes new ships, and set it to withdraw or fight on). Pick a fleet's ◎ Orders, then right-click a system to send it, or pick a system for Guard / Patrol, or an enemy colony for Blockade; faction rows have Declare war / Offer peace. Fleets sit over a planet in one orbit layer (they arrive in high orbit); a colony panel's "Fleets in orbit" rows move each fleet in the system to a layer over that planet at once. In battle each side hits the other's high orbit first, so high orbit screens low orbit. A fleet alone over an enemy colony blockades it as deep as it sits: from high orbit freighters can't reach the depot; from low also the shipyards and launches stop and raiders take 10% of the depot a month. Fleets in high orbit with no enemy warships in the system also destroy enemy freighters, colony, survey and troop ships passing through. Defence Platforms fight for their planet and keep it from being blockaded until they fall. Warships pay upkeep from a depot in their system or one lane away, or wear down.
- Shared planets: a colony ship can settle beside another faction on any world with free land; you only land on free ground, and borders grow until they meet. Their blocks are hatched in their colour on your ring, and the system map shows a bar of who holds what. Border edges trade research under a pact and sour relations without one.
- Ground war: cities raise infantry (🪖); Barracks train engineers, War Factories tanks and Commando Schools commandos. Colonies at war on one planet fight over their border, a block at a time toward the weaker side (cliffs, cities and Bunkers take longer; armor doubles progress; engineers ignore cliffs and bunkers); a colony with no city and no troops left falls. While your fleet holds an enemy colony's low orbit, its planet panel can send a troop ship (10 infantry, plus that colony's specialists) that lands a beachhead or reinforces your colony there. The defender's cities and Flak Batteries shoot some pods down (never commandos), and Shield Domes keep landings off their block and its neighbours. Each landing plays out on the ring; Esc skips it.
- Trade: the galaxy panel's Trade section shows your credits, every market's prices, your trade routes, rivals buying from you and recent deals; toggle an embargo per good there. Open a trade route from a colony's Freight panel on the system map (Sell or Buy, a good, a foreign depot, and "N a trip" or "buy until N here").
- Double-click drills down: a system on the galaxy map opens its system map, and your colony on a system map opens the planet. Esc goes back up a level (after dropping the tool or clearing the selection).
- The left sidebar lists neighbours: other planets in this system and systems one FTL lane away, with who holds them. Click to jump; ◀ hides it.
- While a scan tool is armed, hovering shows its footprint (pulsing blue = still unknown) and the tooltip says how many unknown blocks it would uncover. It never shows what is underneath before you scan.
- Space pauses. ⏩ runs 3 months per second.
- Hotkeys: 1-5 districts (city, farm, mine, generator, industry), G grow city, S survey before landing, D dig, X demolish, L land, T research tree, M mutes sound. 🏙 in the header switches the ring between pixel art and the classic labelled bands; 🌗 makes the sun move round the planet (city windows light up on the night side).
- Hover a block for a tooltip of what the current tool would do. Locked items show the research they need; costs you can't pay show in red.
- Random events (meteors, good harvests, flares, blights, new veins, uplift) hit every 20-35 months and show as toasts.
- The game saves itself in the browser (localStorage). "New system" starts a new game.

## Rules in one paragraph

Each colony has a surface stockpile (districts, buildings, cities) and an orbital stockpile (orbitals, ships, freight); launch orders move goods between them within the launch capacity. Every month each block yields its district + building + terrain bonus + synergies. Cities house pops; other districts give them jobs, and when there are too few pops, every job block runs at the staffing ratio. Every pop eats 0.4 food a month, and soldiers eat as the pops they were drafted from. When a stockpile would drop below zero, blocks that consume that resource run at half. Power is a flow, not a stockpile: each colony's generators supply its grid, everything else draws, and when draw beats supply (and the batteries are flat) the lowest-priority blocks go dark. The colony itself yields a little (2 minerals, 2 power, 2 food, 1 research) so a bad start can't softlock. Goal: hold every block and have a structure in every lane.

## Layout

| Path | What |
|---|---|
| `src/rules/data.ts` | All content and balance: landing (scans), cities, events, orbit structures, terrain and features (heights, deposit odds, blockers, keep yields), troop types, deposits, dig, districts, buildings, ruin finds, terrain bonuses, synergies, techs, terrain actions, planet classes |
| `src/rules/engine.ts` | Pure rules: `newGame`, `economy` (both stockpiles and launches), `tick`, `check`, `order`/`apply`, `setLift`, `preview`, `territory`, `goalReached` |
| `src/rules/system.ts` | Pure seeded star-system generator |
| `src/rules/*.test.ts` | Rule tests (engine, system, empire) |
| `src/rules/galaxy.ts` | Pure seeded galaxy: systems on a ring, FTL lanes, galaxy-wide planet ids |
| `src/rules/empire.ts` | Pure empire layer: galaxy, known systems, colonies, ships, flights and travel times, shipyards, survey, freighters, rivals and diplomacy, `tickEmpire` |
| `src/rules/war.ts` | Pure war: warships, battles, blockades, interception, depot raids, supply, war and peace, the rivals' war plans |
| `src/rules/shared.ts` | Pure shared planets: syncing several factions' views of one ring, free land, border edges |
| `src/rules/ground.ts` | Pure ground war between colonies on one ring: infantry and specialist troops, defences, flak, fights over the border, beachheads |
| `src/rules/logistics.ts` | Pure logistics: freighter hulls, routes (fixed cargo or keep-stocked, with priority), system depots and requests, the monthly dispatcher (auto-haul in a system, overflow, lane routes), delivery, overview report |
| `src/rules/research.ts` | Pure research: tech status, the queue (with prerequisite chains), pooled monthly research, ETAs, tree layout columns |
| `src/rules/trade.ts` | Pure trade: markets and prices, tariffs, trade route checks and quotes, settling deals between factions |
| `src/rules/testkit.ts` | Shared helpers for the rule tests |
| `src/rules/ai.ts` | Greedy planet planner used by rivals and the smoke test |
| `src/ui/galaxy.ts` | Galaxy map and survey panel |
| `src/ui/state.ts` | The one mutable UI store (`ui`), versioned saves and migrations |
| `src/ui/render.ts` | Header bar, side panels, and the switch between planet and system view |
| `src/ui/planet.ts` | Planet ring: wedges, cliffs, synergy arcs, the two orbit layers and the warships in them |
| `src/ui/pixel.ts` | Pixel-art ring: a strip of 16 px block columns with sprites, bent round the planet onto a canvas under the SVG |
| `src/ui/system.ts` | System map and its side panel |
| `src/rules/navy.ts` | Fleets: grouping, orders (hold, patrol, guard, blockade), withdraw stance, reinforcements |
| `src/ui/navy.ts` | The fleet list, fleet order buttons, layer moves per fleet |
| `src/ui/war.ts` | Warship lines, blockade banner, fleets on the galaxy map, fleet orders |
| `src/ui/research.ts` | The full-screen research window (pannable tree graph and queue) and the side panel's research summary |
| `src/ui/menu.ts` | The context build menu for blocks and orbit slots |
| `src/ui/fleet.ts` | Ships in flight on the maps, and fleet lists with ETAs |
| `src/ui/nav.ts` | Left sidebar: neighbouring planets and systems, your ships in flight |
| `src/ui/feedback.ts` | Turns state changes into effects (bursts, floats, toasts, sounds) |
| `src/ui/input.ts` | Mouse, keyboard, buttons, tooltip |
| `src/ui/util.ts` | DOM helpers, formatting, ring geometry |
| `src/ui/main.ts` | Entry: starfield and the game clock |
| `src/ui/fx.ts` | Juice: particles and floating text on an overlay SVG, toasts, shake, WebAudio blips (no assets) |
