# Layercake: the vision

_Draft 2, 2026-12-06. Direction chosen by Tijmen: **B. Radial 4X**, a full galaxy grand strategy game where planets are the economic engine._

## The pitch

**Rings all the way down.** Every scale of the game is the same shape: a ring of slots where neighbours matter. Blocks ring a planet. Layers ring its core. Moons ring their planet. Planets ring their star. Systems ring the galaxy's arms. Learn adjacency once on a single planet, and it carries you from your first landing to an interstellar civilisation that rebuilds stars.

**You don't just build on worlds, you shape them.** In most 4X games a planet is a card with slots. Here a planet is a cross-section you can dig into, raise up, flood, heat, freeze, and finally move. Terraforming is the signature verb, not a late-game button.

## What makes it unique

- **One grammar at every zoom level.** The synergy rules that link a farm and a water block also link a gas-giant skimmer and its moon, or two systems on a trade arm. Zoom is continuous: block → planet → system → galaxy.
- **Vertical worlds.** Each planet is a disc: core, mantle, crust, surface, atmosphere, orbit. Deeper rings have fewer, richer slots. Shafts connect layers. Space elevators connect the surface to orbit.
- **Living planets.** Worlds push back. Climate drifts with what you build, plates shift and move blocks, volcanoes erupt, and life spreads or dies. A planet is closer to a patient than to a parking lot.
- **Megastructures that span scales.** A core tap reaches from the surface to the core. A ringworld turns an orbit into a surface. A Dyson swarm turns a star's orbit ring into an energy grid. A planet engine moves a world into another zone.

## The five eras (one long arc)

1. **Landfall** _(mostly built)._ One ship, one planet, the surface ring: scan, land, borders, districts, synergies, digging, orbit lanes.
2. **Deep world.** Subsurface rings down to the core (crust deposits, mantle heat, core power), shafts and quakes, and an atmosphere layer with temperature and air meters that your districts push around. Terraforming v1: push a planet across a threshold and its class changes (desert to continental, arctic to ocean), and its blocks change with it.
3. **The system.** Several colonies, moons as small rings, an asteroid belt you can mine, gas giants as orbit-only colonies, freight lanes, and orbital resonance (planets on neighbouring orbits trigger synergies). The first megastructures appear, along with a planet engine that moves a world between zones.
4. **The galaxy.** A ring galaxy of generated systems joined by FTL lanes. Rival factions with their own species and planet preferences. Diplomacy is borders, trade, treaties and pressure. Conflict is orbital sieges and surface fronts that move block by block, using the rules borders already follow.
5. **Ascension.** Four ways to win, each a playstyle:
   - **Architect:** megastructures in every system.
   - **Gardener:** bring dead worlds to life across the galaxy.
   - **Federation:** a galactic union through diplomacy.
   - **Dominion:** conquest.

## Design calls made (2026-12-06, while Tijmen was away; all reversible)

- **A stockpile per planet**, joined by freight routes. Each route carries 1 to 10 units of one resource a month and costs 0.2 energy per unit at the source, with at most 2 routes out of each colony.
- **Research is shared.** A tech learned at any colony is known at all of them. Research points are still spent from the colony that does the research.
- **Colony ships are built.** A ship costs 200 minerals, 60 alloys and 50 food at a colony with a level 2 city. You start with one ship.
- **Real-time with pause.** Every colony ticks together, and news from colonies you aren't viewing shows up as toasts. Tab cycles from the system map through each colony.
- **Saves are versioned**, and old saves migrate.
- **The galaxy is a ring of 12 systems.** Each is joined to its ring neighbours by FTL lanes, plus 3 long lanes across. Your home system is known from the start.
- **Survey ships** cost 20 alloys and 40 energy from a colony, and reveal one unknown system one lane out from a known one. Colony ships can go to any rocky planet in a surveyed system. Freight between systems costs twice the energy.
- **Two rival factions** (Veyl Concord, Osk Directorate) start a third and two thirds of the way around the ring, already landed. Each runs the same planet rules through a greedy planner, saves up for colony ships, surveys outward and settles free worlds, avoiding your systems.
- **Diplomacy is peaceful for now.** You make first contact when you know a system they hold (or they know yours). Relations run from -100 to 100. They drop 0.25 a month for each pair of your and their colonies in the same or neighbouring systems, and drop 30 when you settle a system they hold. A trade pact (needs relation of at least -10) gives every colony on both sides +1 research a month and warms relations. Below -50 they are hostile, which is where war will hook in.
- **Planets have galaxy-wide ids** (system × 100 + index), so colonies and freight work across systems without special cases.

## Design calls made (2026-12-07, logistics milestone; all reversible)

Tijmen asked for separate stock on the planet and off it, build times, travel times and transfer speeds, and a build menu that depends on what you click.

- **Two stockpiles per colony.** Surface stock pays for districts, buildings, city growth, scans and terrain work. Orbital stock pays for orbital structures, colony ships, survey ships and freight. Blocks and the colony's base yield feed the surface; orbital structures feed orbit (solar power stays in orbit, and habitats eat food from orbit). Research is data, so research made in orbit lands on the surface. Shortages are counted per pool.
- **Launches are standing orders** (resource, amount a month, up or down), run every month in order. Capacity: 10 units up a month from shuttles, +20 per Spaceport, +50 per Space Elevator. Going down is free with twice the capacity. Going up costs 0.25 surface energy per unit, or 0.1 with an elevator. An order never moves goods that aren't there.
- **Some goods only exist in orbit for now**: the Zero-G Foundry's alloys and solar power. Truly orbit-only goods can be added later.
- **Construction queue**: one builder per colony and at most 6 orders. Costs are paid when you order, and cancelling refunds everything. Districts take 3 months, cities and buildings 4, terrain work 3, digging 2, city growth 2 + the new level. Orbitals take 4 months, +2 for each slot higher. Scans, demolish and research stay instant. A finished order that no longer fits is refunded.
- **Context menu instead of the build palette.** Clicking a block or an orbit slot (＋) lists only what fits there. Options that are short of goods or tech, or wait on a busy builder, show greyed with the reason. Hovering previews the result; shift-click keeps the choice as a tool. The hotkeys still arm tools.
- **Ships fly.** Months = 1 + 0.6 × AU travelled (across the system, or the planet's distance from the star at both ends) + 4 per FTL lane hop. A spare colony ship launches from your nearest landed colony; a ship in orbit can still be redirected. If someone settles the target first, the ship waits for new orders. Survey ships reveal their system when they arrive.
- **Colony ships take 6 months** at the shipyard, one at a time per colony.
- **Freighters**: replaced the same day by the logistics foundation below.
- **Rivals play by the same rules**: their AI lifts what its next ship needs, queues its builds and flies its ships. They now expand a little slower, to about 2 colonies in 25 years.
- **Saves went to version 7.** Old stock stays on the surface, every colony gets the starting orbital cargo (120 minerals, 30 energy, 10 food, 40 alloys), nothing is in flight, and old freight routes carry at least 5 per trip.

## Logistics foundation (2026-12-07, Tijmen: "a robust logistic system for trading & war later"; all reversible)

- **One cargo model** in `src/rules/logistics.ts`. Nodes are colony orbits. Freighters are hulls you own: each has a home colony, a hold of 25, and is docked or away. A trip loads at the source, pays orbital energy there (0.2 per unit, ×2 between systems), flies as a Flight with its path of systems, unloads on arrival, and flies back empty.
- **Orbital goods are not pooled.** Each colony keeps its own orbital stock; goods only move by freighter, in a system or across lanes alike (Tijmen: "freighters also carry between planets").
- **Routes are data**: from, to, resource, a rule and a priority. The rule is either "carry N a trip" (5/10/25/50) or "keep N stocked there" (50/100/200/500, which counts cargo already on its way). There are at most 4 routes out of a colony.
- **The dispatcher** runs every month. Each colony's docked freighters take its routes by priority, one trip per route per month. Leftover freighters at a colony with **share with system** on balance it: each sends its biggest surplus (above the sharing colonies' average, at least 5) to the sharing colony with least of it.
- **Hulls**: every colony gets one freighter when its colony ship arrives (the ship's tender). More cost 30 alloys and 20 minerals from orbit and take 2 months at the shipyard, which builds one hull at a time.
- **Overview**: the galaxy panel lists every route with its status (stalled routes first, with the reason: nothing to carry, no freighter, freighters busy), freighter counts, and surface and orbit shortages. System panels show the system's combined orbital goods, cargo in flight included.
- **War hooks**: flights carry their path; `laneOpen` in galaxy.ts decides which lanes can be flown (always open for now) and pathing respects it; cargo lives in the flight until it lands (so it can be intercepted); `deliver` drops cargo whose destination is gone. Trading with rivals can later be a route to a foreign node under a pact.
- **Saves are at version 8.** Every landed colony gets one freighter, every old route gets its own freighter at its source and becomes a fixed-cargo route, and nobody shares yet.

## System depots (2026-12-07, Tijmen: "orbital goods shared system wide by default, stored in depots, moved from there to where used by freighters"; all reversible)

- **Replaces the per-colony pools above.** Every colony's orbit is a depot. Its goods count for the whole system: an order or a shipyard job checks the local depot plus the spare goods in the other depots of the system ("Needs X in the system's depots").
- **Nothing is used until it arrives.** An order takes what the local depot has and waits for the rest; the queue shows "waiting for 30⚙", then the freighter's ETA. A waiting job doesn't count down its build months.
- **Capacity**: a starter depot holds 400; each Orbital Depot (new orbital, 60 minerals + 20 alloys) adds 600. Launches up stop when the depot is full.
- **Freighters haul inside a system by themselves.** Each month the nearest idle freighter in the system carries goods to every request (waiting orders, waiting yards, and 6 months of orbital upkeep) from the depot with the most spare, then moves overflow from full depots to the one with most room. There are no in-system routes and no share toggle any more.
- **Routes are only for lanes** between systems, depot to depot, with the same rules and priority as before.
- **Depots don't jam** (Tijmen: a depot full of other goods left no room for what a build needed). Each month, goods nobody waits for (beyond waiting builds, yards and 6 months of upkeep) go down to the surface by themselves, most plentiful first, when the depot is over capacity or a launch up needs room. Goods with their own launch order up aren't sent down to make room for another. Launches for goods that builds wait for go first. Uses the free down capacity; the Logistics panel says what went down and which goods fill a nearly full depot.
- **Saves are at version 9.** Share flags and same-system routes are dropped; each colony's orbital stock becomes its starter depot.

## Trade (2026-12-07, Tijmen: "one thread for trade"; credits chosen by Tijmen, the rest reversible)

- **Credits** (Tijmen's pick over barter). Each faction has a treasury, a ledger rather than cargo: money moves at once, goods only by freighter. Everyone starts with ¢200; selling earns credits, buying spends them. Nothing else costs credits yet.
- **Markets**. Each faction prices each orbital good from supply (what its depots hold) and demand (what they keep back: goods waited on, 6 months of orbital upkeep, and a floor of 40; rivals keep more back for their ships). Price = base × ((want + 100) / (have + 100))^0.8, between ¼ and 4 times base. Bases: ⛏ 1, ⚡ 1.2, 🌾 1.5, ⚙ 4. Only goods in orbit trade, so surface surplus has to be lifted first.
- **Trade routes are lane routes with a side**, from your depot to a depot of a faction you have a pact with, in a system you know. **Sell** carries goods out and is paid on delivery. **Buy** flies out empty, pays on loading, and brings the goods home ("N a trip" or "buy until N here"). A trip only flies if the host can pay (or you can), and it trades at the host's price on arrival, so prices can move while it flies. Fees and freighters are the normal logistics ones.
- **War hooks**: the outbound trip is a Flight of kind `trade` (with its path, and its cargo when selling) and the way home is ordinary freight with the goods bought or not sold, so both legs can be intercepted. A trip that arrives after the pact ended, or at a colony that is gone, is turned away and flies its cargo home.
- **Tariffs and relations**. The host charges a tariff by how it feels about the visitor: 5% friendly (40+), 10% neutral, 20% wary. Buyers pay price + tariff, sellers get price − tariff. Every deal between you and a rival warms relations by 0.5.
- **Rivals trade**. Every 6 months each AI drops trade routes that no longer pay and opens its best new one (at most 2), if the margin is 20% or more after tariffs. They lift surface surpluses (300+) to orbit to sell. They buy from your depots under a pact (only what your depots can spare, at your prices), but never sell into them unasked, since that would spend your credits. Rivals that have met sign a pact of their own and trade with each other. A pact shares charts: a rival with a pact knows where your colonies are.
- **Embargo**: per good, rivals may not buy it from your depots.
- **UI**: credits in the header; on the galaxy panel a Trade section with every market's prices (red scarce, green glut), embargo toggles, your trade routes with live prices, rivals buying from you, and recent deals; the trade route form sits in each colony's Freight panel on the system map.
- **Saves are at version 10.** Everyone gets ¢200; rivals get empty routes and partners, and a rival with no freighter gets one at its first colony (new games give every rival one, like yours).
- **Open for later**: other uses for credits (buying ships or tech, upkeep), trade buildings that cut tariffs, price history, rivals offering one-off deals, sanctions as a war lever.

## Pillars (every feature must serve one)

1. **Adjacency is everything.** Placement puzzles at every scale.
2. **Shape the world.** Terrain, climate and position are all things you can change.
3. **Depth over breadth.** A few planets you know intimately beat a hundred that are just numbers.
4. **Readable at a glance.** Every layer shows up as a ring you can read without opening a menu.
5. **Light and moddable.** It stays a web game, and all content lives in data files.

## First slice (the next sessions, toward Radial 4X)

1. **Foundations** _(done 2026-12-06, except git and the zoom layer)_. Set up git. Split `main.ts` (52 KB) into render, input, feedback and state modules. Add an empire-state module in the rules with a pure `tickEmpire()` that ticks many colonies. Make saves versioned. Add a zoom/camera layer so one view can move between planet, system and galaxy.
2. **Empire of colonies** _(done 2026-12-06)_. Colony ships are built from alloys at a grown city. Every planet keeps its own ring and stock, joined by freight lanes, and research is shared across the empire.
3. **Galaxy map** _(done 2026-12-06)_. A generated ring galaxy of systems joined by FTL lanes. Survey ships reveal systems. Outposts and borders come with the rival faction.
4. **First rival faction** _(peaceful part done 2026-12-06; war is next)_. An AI empire running the same rules (pure engine, so the AI gets the same `check`/`apply` as you), with borders, contact and basic diplomacy (peace, trade, rivalry). War comes next: orbital sieges, then surface fronts that move block by block.

Deep worlds and terraforming stay in the vision as the depth inside each planet, scheduled after the rival.

Megastructures, deep layers and terraforming come after the slice has been played and feels right.

**Tech outlook:** the rules stay pure TypeScript with tests. SVG is fine up to system scale. The galaxy view will probably want Canvas or WebGL (for example PixiJS), behind the same render interface.

## Choose a direction

These are three ways to aim the same vision, and they differ in what the game is mostly about:

- **A. Worldsmith (recommended).** Planet-shaping is the heart, and factions and war are pressure, not the point. Closest to what's unique here, and the cheapest to make excellent.
- **B. Radial 4X.** A full grand strategy game: galaxy, factions, diplomacy, war. Planets are the economic engine. Biggest scope, and the most like Stellaris.
- **C. Generation ships.** A run-based campaign: each run is one system, from landfall to megastructure. At the end you launch a seed ship that carries tech and a species trait to the next system on a galaxy map. Strong pacing, and it's shippable early.
