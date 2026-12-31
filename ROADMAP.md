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

## Planet climate (2026-12-17/18, Tijmen: "oceans levels, everything below a certain level gets flooded", "planet temperature based on its solar position + atmosphere", "were not doing dike districts, there is an option to reclaim shallow seas", "no devastation on unbuild tiles")
- First slice (save v31): sea level per world over the block heights, temperature from sunlight + air + class, each height level colder, scorched/frozen bands gate cities and fields, seas boil to salt flats or freeze to ice shelves, Reclaim only on shallow sea, Tidal Generators, wind by air, heat power on scorched ground. Brief: https://claude.ai/artifact/Nfe3Y4iv59yTxkyWPySDnp
- Empty blocks take no devastation and shed what they had.
- Warming (Tijmen "go ahead" 2026-12-18): industry, power plants and core taps warm the world they stand on (shared by every faction there, thicker air holds more), it settles where load meets cooling; at +6° and +14° liquid seas rise a level and drown low districts (Reclaim brings them back damaged), shelves melt, seas can boil to salt flats. Warned 2 years ahead, rivals keep off the waterline.
- Next: terraforming.

## Pop happiness and migration between factions (2026-12-11, Tijmen: "what if pops could migrate, this would mean implementing pop happiness though"; all reversible)
- Happiness is one 0-100 score per colony, derived (not stored) from what the colony already is, with the breakdown in the tooltip; a face chip sits next to pops.
- Low happiness breeds unrest that slows jobs (up to 30%); at full unrest on a shared planet a city defects to a clearly happier neighbour with its people. A colony keeps its last city (it only strikes).
- Content pops drift to a neighbour more than 10 happier: same ring first, then the system's other planets, slower. Rivals resent losing people to you (relation per pop).
- War rallies people: no levy penalty while war scars last. New colonies get a pioneer bonus that fades over three years, so a fresh, jobless colony isn't born in unrest.
- Later: a planetary council vote and sabotage on shared planets.

## Occupation: troops hold conquered cities (2026-12-12, Tijmen: "once occupying a rivals cities, happiness is at 30~ so they keep flipping back, standing army oppression could fix it"; all reversible)
- While a colony holds conquered cities, its troops on its own land (garrison plus stacks standing there) hold unrest down: 10 points a soldier per pop, up to 20. A soldier a pop keeps a colony at 25 calm; two a pop hold it down to 15.
- Oppression doesn't make anyone happier: the face stays sad and content pops still drift to happier neighbours. The choice is troops at home or at the front (and the levy: more troops, less happiness).
- The conquered malus fades over 5 years (Block.takenAt, save v26); once it's gone the troops stop counting.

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

## Design calls made (2026-12-08, slowdown, empty colonies and game over; all reversible)
- Slowdown: no leak turned up in 3,600-month browser runs; what grew was the month's own cost (economy() recomputed ~4 times per colony per month, 10.2 ms a month in a 8-colony late game) and the catch-up after a hidden tab (rAF stops, then every missed month ran in one frame: 20 minutes away at speed 3 = 3,600 months at once). Now: economy() is kept per state object (WeakMap; states are never changed in place, settleTrades no longer does), 4.5 ms; a frame counts at most 0.25 s; the save is written every 3 s of play (and on leaving the page) instead of every month; graph history every 5 s; battle/drop shows run one animation loop.
- 0 pops: nothing divides by it. A starving garrison goes home to farm (POP.desert 15% a month, at least 1 infantry, back to pops); no drafting while food runs out within 6 months. A colony with no pops, no troops and no city (none on order) is abandoned: dropped, its land free. One with a city stays as an empty outpost (settlers trickle back with POP.base once there is food).
- Game over: lost when you hold no colony (landed, in orbit or a foothold) and no colony ship flies, once the clock has run; won when every rival is gone (gone factions play no more turns). The end screen (src/ui/over.ts) stops the clock: a short summary (Empire.best keeps peak colonies and pops), New game, Keep playing after a win (Empire.playOn), and a rewind to a yearly checkpoint (save key + "-check"/"-back", one to two years back). No save version bump (new fields are optional).

## Design calls made (2026-12-08, orbitals and space battles; all reversible)

- Tijmen kept the eight orbital types and asked for levels; survey satellites now deorbit after their survey (old ones in saves come down, half refunded).
- Levels: Depot (Freight Depot 1400, Starport 2400 + faster repairs), Shipyard (Drydock: cruisers, Fleet Yard: two jobs), Solar (+9, +15), Habitat (+9, +15 workers), Zero-G (+9, +15 alloys), Elevator (Twin Tether: twice the lift, +75%), Defence (Station 110/18, Bastion 180/28). Satellites have one level. Higher levels need Orbital Logistics, Mass Drivers or Siege Doctrine.
- Two ship classes: frigates (old warships; 2 months a lane instead of 3) and cruisers (90 hull, 25 damage, 4 months a lane, need a Drydock; 140 alloys + 80 minerals, upkeep 2 alloys after the power grid merge). Rivals build every third ship as a cruiser once they have a Drydock, and upgrade their shipyard when well stocked.
- Battles over the planet you are viewing play out in orbit (frigate beams, heavy bolts from cruisers and platforms, hull bars), with exactly the damage the rules dealt; Esc/Space/Skip ends it. Elsewhere they stay a toast and the map explosions.

## Design calls made (2026-12-08, power grid; all reversible)

Tijmen asked for energy to work as a grid instead of a stockpiled resource, and picked one pool per colony (not power flowing along the ring).

- **Energy left the goods.** RESOURCES is minerals, food, alloys, research; `Yield.energy` stays and means power: positive is supply, negative is load. Nothing stores or carries energy, so it can't be lifted, hauled, traded or stolen.
- **The grid** (engine `economy().power`): supply = generators etc. + the colony base (2); load = everything else lit. Batteries (POWER.baseBattery 20 per colony, +40 per Battery Bank, which no longer makes power) cover a shortfall and refill from spare power. When they are flat, consumers go dark in POWER.shed order (orbitals, industry, mines, farms, cities last; biggest draw first, then whatever still fits is switched back on). Dark = no yield, no jobs, no draw; a dark city houses half. Manual switch-off per block (`setPower`, state.off). One log line when blocks go dark, one when power is back; no monthly popups.
- **Spare power sells**: once the batteries are full, every unit of spare power earns 0.5 credits a month (empire.credits, rivals too). Credits now have an income without trade partners.
- **Where stockpiled energy was a currency**: launches draw power per unit (0.2 shuttles / 0.1 spaceport / 0.02 elevator) from spare power and the top half of the batteries; dark spaceports and elevators lift nothing. Freight inside a system is free, lane trips pay credits (0.4 a unit). Surveys, deep surveys, terrain jobs and digs cost minerals (10 / 30 / as before / 20). Survey ships 20 alloys + 40 minerals; warships 50 alloys + 50 minerals, upkeep 0.75 alloys. Digging out oil pays 60 alloys. Solar flares drain the batteries and halve generators for 2 months.
- **Rivals** build a generator first whenever their grid is (about to be) short.
- **Save v18** (17 is the orbitals overhaul's): each colony's old energy stock charges its batteries; every other trace of energy (stock keys, lifts, routes, waiting goods, cargo, deals) is stripped.
- Ideas not built: power along the ring (Tijmen picked one pool), a priority list you can reorder, power beamed between colonies, raids that black out an enemy grid.

## Design calls made (2026-12-08, food per head; all reversible)

Tijmen said yes to pops eating food per head.

- **Every pop eats POP.food (0.4) a month**; soldiers eat as the pops they were drafted from (0.08 per infantry, 0.4 per specialist), so a big standing army or a levy strains food. Cities no longer have their own food upkeep (their people eat instead).
- **Colony base food 1 -> 2**, so a fresh landing (3 pops) stays slightly positive and early growth isn't strangled. Farms stay at 4 (one farm feeds 10 pops). Greedy-bot sims: early growth the same or faster, fewer starving months than the old city upkeep on most classes; volcanic worlds (few farm sites) starve more.
- **Colony panel** has a Food section: farms, base, pops, garrison and new pops, the net, and a warning with months left before the store runs out (red while starving).
- **Rivals** farm ahead for the pops still to come into free housing (and whenever food is short), before more cities.
- No save change: the shape is the same, only the economy differs, so SAVE_VERSION stays 15.

## Design calls made (2026-12-07, pops; all reversible)

Tijmen asked for pops, growth and recruitment, and picked one pop count per colony with jobs on blocks (not per city, not per block).

- **Pops replace the fixed worker count.** Housing is what cities give (the old `workers` supply), jobs are what districts take; job blocks run at pops / jobs. The ring shows a small 👥 count in the core under each city; the top bar shows pops/housing, growth and staffing.
- **Growth** is logistic into free housing, plus a small base, and each new pop eats food from the store (POP.foodPerPop). Halved when jobless, without a food surplus, or under blockade. Out of food: pops starve. Over housing: they drift away. City food upkeep stays as it was (pops don't eat per head yet: that would rebalance every planet).
- **Recruitment drafts pops**: 0.2 per infantry, 1 per specialist, never below a reserve of 2. A **levy** (colony setting, button in the garrison panel) raises infantry twice as fast up to 1.5x the garrison; standing down sends the extra back to work. Troop ships take their infantry from the garrison first, then the pops; colony ships take 2 colonists.
- **War kills pops**: infantry lost in fights were pops already; a city taken in ground war loses its share of the colony's pops, half die, half join the taker.
- **Migration** on shared planets: homeless or jobless pops move to a neighbour on the ring with free homes and jobs, whoever runs it (refugees cross fronts too).
- **Rivals** levy while at war or arming, stand down in peace, and plan cities by housing instead of workers.
- Troops pushed off every block they held on a ring now get a new beachhead from their next landing (before, reinforcements landed on a block that wasn't theirs and never fought).
- Old saves (v14) load with pops = housing, so nothing runs short on load.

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

## War, slice 1: orbital war (2026-12-07, Tijmen: "a thread for war"; all reversible)

Tijmen didn't describe the feel yet, so this follows the default plan: war grows out of logistics. Ground war is next (see below).

- **Warships** are built at any landed colony's shipyard from orbital goods (50 alloys, 30 minerals, 20 energy, 4 months), one job at a time like every ship. They sit in stacks at systems and fly along FTL lanes, 3 months a hop. Warships ignore blockades.
- **Supply**: each warship pays 1 energy and 0.5 alloys a month from a depot of its side in its system or one lane away, and repairs 5 hull a month at home. Out of supply it loses 3 hull a month (30 hull: about 10 months). A fleet blockading an enemy colony lives off the raid instead.
- **Battle** is monthly, deterministic and simultaneous: each ship deals 10 to the weakest enemy ship in the system, +50% in a system where its side has a colony (defenders win even fights).
- **Holding an orbit**: a fleet alone in a system holds it against the side it is at war with.
  - Their colonies there are **blockaded**: the surface economy keeps running, but launches stop both ways, freighters can't reach the depot (and it no longer counts toward the system's goods), the shipyard waits, and **raiders take 10% of every good in the depot each month** (the goods are lost, not stolen; looting into your own depots can come with trade).
  - Their **civilian ships** in that system (freighters with their cargo and hull, colony ships, survey ships) are destroyed, and their new flights route around it (`laneOpen` now takes the held systems). Routes with no open way show "every lane there is blockaded".
- **War and peace**: you can declare war on any faction you've met (ends a pact, relation drops to hostile and 30 more). Peace needs 12 months of war, and the rival takes it only when its fleet is no stronger than yours, or after 48 months whatever happens. Peace puts relation at least at -30.
- **Rivals use the same rules**: they build warships at their shipyards (lifting the goods for them) once relation is below -30, up to 5. When hostile (below -50) with 3 ships they declare war. At war they defend their own systems first, otherwise strike your least defended, nearest colony system with everything parked at home, and sue for peace once their fleet is gone. Rivals don't fight each other yet.
- **Rival economy fixes** found while testing (they were too poor to ever build a warship): rivals only save minerals for ships once they make 6 a month, ground-scan past their border when out of room, deep-survey for deposits when they need mines, and build industry only with 4+ spare minerals a month. They are still slow; a fuller AI pass is worth its own thread.
- **UI**: galaxy map shows fleets (⚔n, yours gold, theirs in their colour) parked and in flight; the galaxy panel lists your fleets, the faction rows have Declare war / Offer peace, and a picked system shows who has warships there and "Send n from X" buttons. Colony panels show warships in the system, a + Warship button, and a red banner while blockaded.
- **Saves are at version 10.** Nobody has warships and nobody is at war.

## Shared planets and ground war (2026-12-07, Tijmen picked "fronts on the ring" and then: "sharing planets is a USP"; all reversible)

- **A planet can hold several factions' colonies.** Each faction keeps its own colony there (stockpiles, depot, build queue, garrison, fog, orbit slots); the ground is one ring and every block belongs to at most one of them. `src/rules/shared.ts` syncs the views every month and after every action: a block a faction owns in its own view (city reach, a district, or taken in war) shows in every other view with `holder` and a copy of what stands on it. Holder blocks yield nothing to you, aren't yours, can't be built on, and **city borders stop at them, so borders grow until they meet**. Two claims on one free block in the same month: a district beats bare reach, then you win ties.
- **Settling beside someone**: a colony ship can go to any surveyed rocky world with free land, including one a rival holds. From orbit you see their land; you can only land on free ground. Settling their system still costs relation (as before). Rivals do the same, but prefer empty worlds.
- **Living with neighbours** (per border edge, every month): with a trade pact both sides get +0.5 research; without one, relations drop 0.05. At war, the border is the front.
- **Units**: every city raises 0.25 units a month per level for its colony, up to 3 per level ("🪖 Garrison" on the colony panel).
- **Ground war is between colonies on one ring.** Two colonies at war that share a border both lose 20% of the other's units each month, then whoever has more works on the cheapest enemy block next to its own: 1 month, +1 across a cliff, + the city's level for a city. A block taken in war is `taken` (yours without a city in reach), and a taken city raises units for its new holder. **A colony with no city and no units left falls**: its land goes to the strongest side at war with it there, and its freighters, yards and routes are lost. Without a war nothing fights, so a peace simply freezes the border.
- **Invasions**: a troop ship (30 alloys, 40 food, 20 minerals, 3 months) carries 10 units to an enemy colony whose orbit your fleet holds (when ordered and when it lands; troop ships are civilian flights and can be intercepted). If you already have a colony on that planet they reinforce it; otherwise they land a **beachhead**: a new colony of yours holding only the enemy block farthest from their cities. Send one from the enemy planet's panel on the system map ("Invasion").
- **Rivals** land troops by the same rules when their fleet holds one of your colonies' orbits, and a beaten rival now **asks** for peace instead of ending the war itself ("Accept peace" on its faction row).
- **UI**: other factions' blocks are hatched in their colour on your ring; a planet's panel on the system map shows a bar of who holds which block and how much is free; colony panels list each neighbour on the planet with the pact/tension effect, or the ground war.
- **Not yet**: sharing orbital structures across a lane (a shared space elevator), competing for deep layers, joint projects, rivals fighting each other, and a stronger rival economy (rivals still expand slowly, so they rarely reach your planets on their own).

## War graphics (2026-12-07, Tijmen: "we're going to need some graphics for war"; all reversible)
- All procedural SVG plus WebAudio, no asset files, in src/ui/war.ts (static marks) and src/ui/warfx.ts (one-off effects, from a diff of the state before and after each month).
- Fleets: a ship silhouette per faction colour, stacked up to 5 with a count badge, parked beside the star on the galaxy map and beside the planet in the system map. A held system gets a pulsing dashed blockade ring in the holder's colour.
- Effects: warships lost and intercepted flights explode, raids throw sparks and a "-n raided" label off the depot, troop landings drop pods onto the beachhead block.
- Planet ring: enemy blocks get a hatched overlay, active fronts a dashed line with muzzle flashes, the block being taken fills with progress, and garrison pips sit by each side's cities.
- Turning points (war declared, peace, a city or colony taken or lost) get a banner and a horn (they shook the screen too until 2026-12-27). Reduced-motion turns the animations off.

## Two orbit layers (2026-12-10, Tijmen: "lets take out mid-orbit")

- **Low and high only**: a planet of n blocks has 2n slots. Layer ids are 0 low and 1 high; high costs 50% more and takes 4 months longer (the old high-orbit price, now one step up).
- **Low orbit is the hold**: warships there cover drop pods, hold Shield Domes down and now also bombard the ground (mid's old job). A blockade from low orbit also stops the shipyards (mid's old step), launches and raids; high still cuts freight and interdicts the system.
- **Structures**: Space Shipyards fit low or high (low first: cheaper and screened). Depots, foundries and habitats low or high; solar and satellites high or low (a satellite surveys one block further from high); Defence Platforms high or low (low ones shoot drop pods); elevator and cannon low only.
- **Saves v21**: high (2) becomes 1; whatever sat in mid orbit moves to the free slot over its block that fits it (low first, else high), else it is scrapped with everything paid refunded at the old mid price; queued mid orders do the same; warships and fleet waypoints in mid drop to low; a mid siege becomes a low one.
- **Art**: the two rings sit 60 px apart (was 46 for three), so the layers read clearly.

## Orbit in three layers (2026-12-07, Tijmen: "lets not make orbit infinite but give it 3 layers, choosing a layer where you build", plus space elevators, fleets in orbit and space shipyards; all reversible)

- **Three layers, one slot per block each.** Low, mid and high orbit replace the unlimited stack, so a planet of n blocks has 3n slots. Cost rises 25% a layer (it was 50% a level) and build time 2 months a layer. Lane rules stay (a block and its opposite share a lane, synergies work across any layer of the lane). On shared planets you can't build over a block another faction holds, so two factions never claim one slot.
- **Each structure has layers** (soft roles): depots, foundries and habitats low or mid; shipyards mid; defence platforms high or mid; solar and satellites anywhere (satellites survey 1 block further per layer up); the elevator low only. The first layer listed is the default when a tool is used on a block.
- **Space elevator** is tethered: low orbit only, over a block you hold whose building slot is free, and it takes that slot. Its foot is paid from the surface (200 minerals) and the top from orbit (50 alloys). **Launch tiers**: elevators 60 a month at 0.05 energy each, spaceports 20 at 0.2, shuttles 10 at 0.4 (were 0.25 flat, 0.1 with an elevator), cheapest first. So without an elevator lifting is slow and dear.
- **Space Shipyards** (mid orbit, 80 minerals + 10 alloys, no upkeep) build every ship; each works one ship at a time, so more yards build in parallel. Colony ships still need a level 2 city (for colonists). The starting cargo covers one shipyard. Rivals order one before anything else.
- **Fleets sit in a layer over a planet.** They arrive in high orbit over your colony there (else an enemy colony); moving between planets of a system or between layers is instant. Battles are per planet, not per system: fire goes to the enemy's highest layer first, so high orbit screens the layers below.
- **Blockades go as deep as the fleet**: high cuts the depot off from freighters; mid also stops shipyards; low also stops launches and raids 10% a month (and only ships in low orbit live off the raid). Only fleets in high orbit interdict the system (catch civilian flights, force reroutes). So a fleet either holds a system from high orbit or squeezes one colony from low. Troops can only land under a low-orbit blockade. Rival strikes go straight to low orbit; rivals defend from high.
- **Defence Platforms** (high or mid, 60 alloys + 40 minerals): fight like a warship over their planet (60 hull, 10 damage, home bonus, repair 10 a month out of battle). A planet with a live platform can't be blockaded; destroyed platforms leave their slot.
- **Scrap** frees a slot and returns half the structure's orbital cost.
- **Saves are at version 11.** Stacks fit into the layers, most constrained first (the elevator low); what can't fit is refunded at base cost; queued orbitals take the first free slot that fits, else are refunded; every landed colony gets a free Space Shipyard in mid orbit (over its first city if free) so it keeps building ships. Research (PR 2) and trade (PR 3) also claimed version 10, so whichever merges after this renumbers.
- **Not yet**: sharing one elevator between factions, orbital bombardment, per-layer travel time, and a stronger rival orbit plan (rivals build only a shipyard in orbit).

## Research tree (2026-12-07, Tijmen: "a research tree, with a separate window for it"; all reversible)

- **Research is pooled.** Every colony's research (it still lands in each colony's surface stock) is gathered each month and spent on the empire's research queue, head first, overflow to the next. Progress is kept per tech, so dropping or reordering loses nothing. With an empty queue it banks up in the colonies and is spent once you queue something. This replaces buying a tech instantly from one colony's stock.
- **The tree is layers.** Branches stack like the cake: Interstellar, Orbit & logistics, Surface, Deep, then Military and Trade. A tech's column is its longest chain of requirements, so `requires` alone lays the tree out. 26 techs, 5 of them placeholders.
- **Queueing a locked tech queues what it needs**, in dependency order. Shift-click (or ↑ in the queue) researches it next, pulling its requirements forward with it. Removing a tech removes queued techs that need it.
- **New techs**: Prospecting, Geothermal Taps, Crystal Lattices and Core Tap (a mine building) in Deep; Soil Science, Vertical Farms (a city building) and Dense Living on the Surface; Compressed Storage (+50% depots), Bulk Haulers (a 60-hold freighter hull) and Mass Drivers (+20 launches) in Orbit; Stellar Cartography (survey ships half price), Colony Pods (2 months off colony ships) and Tender Fleets (a second freighter for new colonies) in Interstellar. Deep Excavation and Deep Core Sensors now need Prospecting; Land Reclamation needs Ocean Platforms; Elevator Theory needs Orbital Logistics.
- **Placeholders for war and trade**: Orbital Defence, Siege Doctrine, Ground Forces (Military) and Trade Charters, Commodity Exchanges (Trade) show in the tree as "coming with war/trade" and can't be researched. Those features fill them in and keep the ids.
- **Rivals** still buy techs instantly from their own stock, now in tree order.
- **Saves are at version 12** (after war at 10 and orbit layers at 11). Every save gets an empty queue. Known techs stay known even where the tree now puts a requirement before them, and banked research is spent once something is queued.
- **Balance is unchanged for now**: a new colony makes 1 research a month, so the tree is slow without Research Campuses and Observatories. Worth a look once it's been played.

## Trade (2026-12-07, Tijmen: "one thread for trade"; credits chosen by Tijmen, the rest reversible)

- **Credits** (Tijmen's pick over barter). Each faction has a treasury, a ledger rather than cargo: money moves at once, goods only by freighter. Everyone starts with ¢200; selling earns credits, buying spends them. Nothing else costs credits yet.
- **Markets**. Each faction prices each orbital good from supply (what its depots hold) and demand (what they keep back: goods waited on, 6 months of orbital upkeep, and a floor of 40; rivals keep more back for their ships). Price = base × ((want + 100) / (have + 100))^0.8, between ¼ and 4 times base. Bases: ⛏ 1, ⚡ 1.2, 🌾 1.5, ⚙ 4. Only goods in orbit trade, so surface surplus has to be lifted first.
- **Trade routes are lane routes with a side**, from your depot to a depot of a faction you have a pact with, in a system you know. **Sell** carries goods out and is paid on delivery. **Buy** flies out empty, pays on loading, and brings the goods home ("N a trip" or "buy until N here"). A trip only flies if the host can pay (or you can), and it trades at the host's price on arrival, so prices can move while it flies. Fees and freighters are the normal logistics ones.
- **War hooks**: the outbound trip is a Flight of kind `trade` (with its path, and its cargo when selling) and the way home is ordinary freight with the goods bought or not sold, so both legs can be intercepted. A trip that arrives after the pact ended, or at a colony that is gone, is turned away and flies its cargo home.
- **Tariffs and relations**. The host charges a tariff by how it feels about the visitor: 5% friendly (40+), 10% neutral, 20% wary. Buyers pay price + tariff, sellers get price − tariff. Every deal between you and a rival warms relations by 0.5.
- **Rivals trade**. Every 6 months each AI drops trade routes that no longer pay and opens its best new one (at most 2), if the margin is 20% or more after tariffs. They lift surface surpluses (300+) to orbit to sell. They buy from your depots under a pact (only what your depots can spare, at your prices), but never sell into them unasked, since that would spend your credits. Rivals that have met sign a pact of their own and trade with each other. A pact shares charts: a rival with a pact knows where your colonies are.
- **Embargo**: per good, rivals may not buy it from your depots.
- **UI**: credits in the header; on the galaxy panel a Trade section with every market's prices (red scarce, green glut), embargo toggles, your trade routes with live prices, rivals buying from you, and recent deals; the trade route form sits in each colony's Freight panel on the system map.
- **Saves are at version 13** (after war 10, orbit layers 11, research 12). Everyone gets ¢200; rivals get empty routes and partners, and a rival with no freighter gets one at its first colony (new games give every rival one, like yours).
- **Open for later**: other uses for credits (buying ships or tech, upkeep), trade buildings that cut tariffs, price history, rivals offering one-off deals, sanctions as a war lever.

## Features, ground defences and ring art (2026-12-07, Tijmen: "more tile types (blockers like volcanos and jungles), also little buildings" and "increase the graphics, maybe thin districts, and interesting animated buildings"; style B picked by Tijmen, the rest reversible)

- **Six features** (terrain with `blocker` or a narrow use). No district and no landing on a blocker; each is a clear or keep choice:
  - Volcano (h2-3): can't be cleared or dug. Kept, it gives +3 ⚡ with Magma Taps and +2 minerals +1 research with Volcanic Drilling. Ash soil: a farm next to it +1 food.
  - Jungle: kept, it gives +1 food (+1 research with Xenobotany). Cleared (6 months, +30 minerals of timber) it becomes plains.
  - Ice sheet: thaw to plains (5 months, +40 food) or keep it (+1 food, meltwater). Cold snap: ice next to a farm -25% food.
  - Swamp: drain to plains (5 months) or keep it (+1 ⚡, gas). Miasma: a city next to it -1 worker.
  - Crater (not a blocker): mines only, rich in minerals and crystals; can be filled into plains.
  - Ruins: kept, +1 research; excavated once (4 months) for a find fixed by the planet seed (research, alloys, food, minerals or dust). A deep survey shows the find in advance, so fog and scans matter here.
- **Clearing Crews** (Surface) halves clearing times; **Xenobotany** (Surface) and **Magma Taps / Volcanic Drilling** (Deep) are the other new techs.
- **Spread by planet class**: tropical gets jungle and swamp, arctic ice, volcanic volcanoes, barren and desert craters and ruins. Planets generated before this keep their terrain.
- **Small structures were built and then removed** (Tijmen: "the small buildings make clarity suffer so lets remove them, and add more defensive buildings and ground troops"). What they did for features became keep yields; preview saves lose them on load.
- **The greedy AI** clears a held feature when it runs out of room, and when its ring is full without any industry it rebuilds a surplus generator or farm as industry. That second bit makes rivals noticeably stronger (the smoke test went from about 6/8 to 7-8/8 seeds per class making alloys, and rivals expand and meet sooner).
- **Ring art: pixel art bent round the ring** (Tijmen rejected the SVG style B as "ugly as sin" and picked pixel art). src/ui/pixel.ts draws a flat strip, 16 px per block and 48 rows from the deposit band to low orbit: strata (deposit flecks, deep rock, rock, clay, soil, topsoil), features (jungle trees sway, volcano glows and puffs ash, ice glints, swamp bubbles, ruins with a flickering relic), then a district sprite (8 px), a building sprite (5 px) and a small structure (3 px) standing on the ground. Sprites are palette strings in the file; some letters blink, flicker or alternate each frame and some emit smoke or steam. The strip is bent onto a canvas under the SVG with a precomputed nearest-neighbour lookup, so art pixels stay crisp. Frames tick 3 times a second of unpaused play. The sun lights one side; on the dark side city windows come on. 🏙 switches to the classic labelled bands, 🌗 makes the sun move round. Fog shows as dark noise, land you don't hold is dimmed, and the SVG keeps hit areas, outlines, synergies, cliffs and orbit.
- **Performance (Tijmen: "performance is atrocious")**: the bending now runs on the GPU (src/ui/warp.ts, a fragment shader over a tiny strip texture; CPU fallback without WebGL), and the ring redraws only when the blocks, the animation frame (6 a second) or the size change, not on every hover. The mantle glows with slow currents and cracks, the deposit seam shows ore veins with sparkles, crystal clusters or oil pockets, and the rock is banded.
- **Invasions play out on the ring** (Tijmen: "like space invaders, sprites falling down, city defenses firing"; original sprites). Each troop landing shows one drop pod per unit coming down in a swaying formation on the landing block, while every city of the defender fires flak from a turret. **The defender's cities now shoot down part of each landing**: 4% per city level held on the ring, at most half (GROUND.flak, flakLosses). Exactly that many pods are hit; survivors land on the block. Reinforcements come down on the front (a block next to the enemy) instead of anywhere. Monthly ground fighting shows flak traded across each front. The galaxy clock waits while a landing plays (about 5 seconds), and Esc, Space or Skip ends it; toasts and banners about it wait for the ending. Your own beachhead pulls the view to it if you're on a map.
- **Ground defences** (buildings): Flak Battery (city, generator or industry: +8% of every landing shot down, the cap rises from 50% to 75%), Bunker (any district: the enemy needs 2 months more to take the block), Shield Dome (city, Orbital Defence: no landings on it or next to it, +1 month to take those), Barracks (city: +3 infantry, trains an engineer every 3 months, up to 2), War Factory (industry: a tank every 4 months, up to 2), Commando School (city, Ground Forces: a commando every 4 months, up to 2).
- **Troop types** (TROOPS): infantry (power 1, raised by cities, `units`), armor (power 3, a side with armor makes 2 months of progress per won month), engineers (power 1, ignore cliffs and bunkers), commandos (power 2, flak can't hit their pods). Specialists live in `GameState.troops`, ride along on troop ships launched from their colony, and are lost after infantry. Fights compare strength. Rivals at war or arming put up one defence or barracks building at a time. On the pixel ring each side's troops stand along its front (a few figures per type); the invasion shows heavy landers for armor, banded pods for engineers, dark pods for commandos, double turrets and red airburst flak for batteries, and a bubble over shield domes.
- **Saves are at version 14** (features). No version bump for troops: the new fields are optional.
- **Open for later**: events tied to features (eruptions, ruins with a tech), art for orbital structures, choosing which specialists board a troop ship.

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

## Merging war, orbit layers, research and trade (2026-12-07; all reversible)

- **Save versions are chained** in merge order: war 9→10, orbit layers 10→11, research tree 11→12, trade 12→13. A v9 save from the published game walks through all four.
- **The Military branch is real now**: Orbital Defence (120, no prerequisite) unlocks Defence Platforms; Siege Doctrine (200) builds warships a month sooner; Ground Forces (200) puts 15 units on a troop ship instead of 10. Defence Platforms that already exist in a save stay. Rivals don't build platforms, and the two bonuses apply to them too once they know the techs.
- **Trade Charters and Commodity Exchanges stay placeholders.** Their obvious meaning ("trade routes under a pact", "buy and sell at going rates") is what trade already does for free; gating trade behind them would also stop rival trade, since rivals buy techs in tree order. They need their own design (cheaper tariffs, more routes) first.
- Rivals now see your real relation and pact in their own view (from trade), alongside your fleets and war state (from war). Caught traders show up in the war news like freighters.

## Automatic launches (2026-12-07, Tijmen: "sending up resources manually is annoying", picked demand-driven launches; all reversible)

- **Launches follow demand.** Each month launch capacity first lifts what orbit waits for: queued builds' missing goods (oldest first), then shipyards, warship upkeep (6 months for ships parked over the planet), orbital upkeep and outbound routes (a trip's worth, plus the energy for its fee). Goods the system's other depots can supply are left to freighters.
- **Surface goods count** when ordering orbitals and ships: costs check the system's depots plus this surface (less what earlier orders already promised to orbit). `apply()` (instant) lifts the shortfall at once; `order()` waits for launches.
- **Then manual orders, then a buffer.** Manual launch orders stay as overrides (old saves keep theirs) under a collapsed "Manual launch orders". Spare capacity tops up 40 minerals, 20 alloys and 10 energy in the depot, never from the last 50 of a good on the surface and never pushing other goods out.
- **Room for demand**: a demanded lift may send down goods that only a manual order brought up; the buffer and what is waited for stay.
- **The bottleneck shows**: the Logistics panel lists what went up and why, and what waits on launch capacity, pointing at Spaceports and Space Elevators.
- **Rivals** use the same launches (aiLift is gone). Their export lifts now rotate: once 200 of a good sits in orbit, the launch goes to the next surface pile, so their markets differ enough to trade.

## Fleet management (2026-12-08, Tijmen: "we also need to add fleet management"; all reversible)
- **Fleets are named groups of warships** (src/rules/navy.ts). Every warship belongs to one. Your first fleet takes reinforcements, so new ships fly to it on their own; switch that to any fleet, or off (then each new ship is a fleet of its own). Old saves group their ships by where they are (save v16).
- **Fleet list** on the galaxy panel: rename in place, ships and a blocky hull gauge, what it is doing, Split (the most damaged half becomes a new fleet, to send home), Merge into (ships elsewhere fly over), Reinforce, stance.
- **Orders**, carried out at the end of each month after the battles: *hold* (default, and what a manual move sets); *patrol* between two systems, 2 months at each in high orbit (so it catches enemy freight); *guard* a post, answering any enemy fleet at a colony system of yours within 2 lanes, then coming back; *blockade* an enemy colony from low orbit (the deepest blockade, troops can land). Pick a fleet's ◎ Orders, then right-click a system to send it; a picked system shows Move / Guard / Patrol; an enemy colony's Invasion panel shows Blockade. Layer moves on a colony panel are now per fleet.
- **Stance**: *withdraw* (the default, for you and rivals) pulls back to the nearest safe colony system when the enemy over its planet outguns it 1.2 to 1 (defence bonus counted), or when its hull falls below 35% away from home; it repairs and goes back to its orders at 90%. *Fight on* stays to the last ship.
- **Rivals** use the same fleets: their ships regroup into one fleet per system, withdraw when beaten and sit out their war plans while repairing. So their raiders no longer die to a single Defence Platform, and wars last a bit longer.
- Not done (ideas): ship classes (fast raiders, heavy line ships, carriers), escort orders that shadow troop ships, fleet doctrines (focus fire on platforms vs ships), a fleet marker you can drag on the galaxy map.

## Design calls made (2026-12-08, invasions; all reversible)

Tijmen: build up an invasion force in high orbit (outside defence range), send it down onto tiles you choose, with a fleet bombarding from mid or covering the pods from low.

- Troop ships no longer land on arrival: they join one force per planet in high orbit, and more ships add to it. Sending one no longer needs the orbit held first.
- You pick the block (any enemy block that isn't a city, water or under a Shield Dome, or your own foothold's land to reinforce). The force drops whole, next month.
- Pods are shot by the ground's flak plus 10% for every enemy warship or platform in mid or low orbit they fall past (max 90%). Your warships in low orbit cover them: 15% fewer per 10 attack (3 frigates about 45%, max 75%).
- Your warships in mid orbit, with no enemy there, bombard: their troops lose 0.02 strength per point of attack a month (a cruiser 0.5, a frigate 0.2). No news line for it, the Invasion panel says so.
- A waiting force with enemy warships or platforms in high orbit and none of yours loses a third a month. Peace (or no enemy left) brings it down on your own land, or home.
- Rivals use the same forces and drop as soon as they blockade the planet, where they do best.
- No save bump: landers are optional fields; troop ships already in flight join a force when they arrive.

## Fleet and army command, Stellaris-style (2026-12-08, Tijmen: "make fleets & armies movement/management a little bit more like stellaris"; all reversible)
- The feel, not the content: pick in an outliner, right-click to order. The outliner (top right on every view, foldable) lists every fleet (ships, power, hull, status: idle, moving with ETA, in combat, repairing, merging, patrol, guard, blockade, hunting) and every army (waiting, flying, aboard a fleet). Click picks (the camera stays; ⌖ Zoom to in its menu, since 2026-12-16).
- Right-click a system (galaxy map), a planet (system map) or an orbit layer (planet view: the ring under the mouse) to move; Shift queues it as a waypoint (Fleet.route). A move given to a fleet under way waits for its current leg (no mid-lane turns). The picked fleet's path is drawn with an ETA at each stop, and the mouse previews where a move would go and how long it takes (red with the reason when it can't).
- Right-click an enemy fleet glyph: an attack order. The fleet follows it (to where it sits, or to where it is flying) until it is gone, then holds.
- Stances: aggressive (was "fight on": fights to the last, and goes for enemy fleets anywhere in its system), evasive (was "withdraw", the default), passive (pulls back from any armed enemy). Save v19 renames the old values.
- Fleet panel: composition, power (each ship √(attack × hull left)), upkeep, hull, path, army aboard; Merge (every fleet parked beside it), Split, Reinforce, Return (nearest unblockaded home system), Stop.
- Armies are your troop ships waiting in high orbit (still one force per planet). Raise one at any colony with a shipyard (it waits over the colony instead of flying straight to a target). Move it like a fleet: alone (a troop flight; enemy fleets holding a system on the way destroy it) or aboard an escort (default: the strongest fleet of yours parked in its system; pick another or none in the army panel). Aboard, it unloads over the target once the fleet is in that system and dies with the fleet. Over an enemy colony it drops where you pick; over your own it can stand down into the garrison. Your armies no longer come down on their own when a war ends; they wait for orders.
- Rivals are unchanged (their fleets are evasive, their troop ships fly straight to targets and come down when there is no war).

## System navigation (2026-12-09, Tijmen: "introduce system navigation, moving through a system to the next lane"; all reversible)
- Every lane ends at a jump point on a system's rim, toward the system it leads to (drawn on the system map; right-click one with a fleet or army picked to go there, double-click to open that system).
- Warships fly out from their planet to the jump point, along the lane, across every system on the way (jump point to jump point) and in to their planet (src/rules/nav.ts). Distances are the system map's: planets 110-470 out (log of AU), jump points at 490. A frigate crosses a whole system in 1.5 months; lanes are 1.5 months for frigates and 3 for cruisers (were 2 and 4, so trips stay about as long). Long hops inside a system (inner planet to outer) take a month; short ones and layer changes stay instant.
- An enemy fleet holding a system (alone in high orbit) stops warships passing through it: they park there, fight, and fly on to where they were going once they get away (your fleets keep the rest of their trip as a waypoint). Where they left from and where they are going don't count. Rivals' ships are stopped by yours the same way.
- Ships under way glide on both maps between months (redrawn about ten times a second); civilian ships keep their own travel times and are drawn along the same routes.

## Drops on free land (Tijmen 2026-12-10: "allow invasion on non-occupied tiles")
- A waiting force can drop on nobody's land on a planet with an enemy colony (freeSites in ground.ts): not water, not a feature that takes no landing, not under the defender's Shield Dome. Flak works as for any drop.
- It lands as a beachhead (or more land for a foothold) that sits out of the fighting until the fronts meet. Rivals still drop on enemy land (bestDrop unchanged).
- Shield Domes (Tijmen 2026-12-10, "uninvadable planets"): your warships in low orbit with no enemy ship or platform there hold the domes down (breaching in empire.ts), so drops may land under them. The dome's ground defence bonus still counts. So low orbit covers pods and breaks shields, and mid orbit bombards troops.

## Military districts (Tijmen 2026-12-10: "allow military building only in military districts (+ orbital cannons)")
- New Military district (plains, fertile, mountain, ore, crater; 100 minerals): -1 worker, -1 power, +2 garrison, +1 month to take the block; next to a city it costs that city a worker (Drill yard).
- Flak Battery, Bunker, Shield Dome, Barracks, War Factory and Commando School build only there. Ones already standing elsewhere in old saves stay.
- Orbital Cannon (Orbital Defence) and Siege Cannon (Siege Doctrine): low orbit over a military district you hold, guns 90/16 and 150/30. A district with a cannon over it can't be demolished first. Enemy guns in low orbit also stop the low-orbit shield breach.
- Rivals at war lay down up to 3 military districts before fortifying and build one cannon. Taken from the planet-size thread's draft.

## Two-building districts and city foci (Tijmen 2026-12-10: "allow upgrading of districts to 2 buildings per district, maybe city specialisations"; calls below are mine, all reversible)
- Any district can be upgraded to two building slots ("expand" order, 4 months) once Dense Zoning is known (surface branch, 80 research, after Arcology Project). Cities need level 2 first.
- Cost: the district's own cost x 1.5, then sprawl on upgrades the colony already has (first one free of sprawl, then +25% each, steeper than districts' +12%). The second building counts toward its own building sprawl as usual. No extra upkeep: the building brings its own.
- A block can't hold the same building twice. Demolish takes the second building, then the first, then the district (the upgrade and focus go with it). A space elevator's foot still takes the first slot; the second stays free.
- City foci (an upgraded city picks one, 120 minerals, 2 months; changing it costs the same): Forge City (+2 alloys from 1 mineral; industry next door +50% alloys), Academy City (+3 research; +2 next to a mine, which offsets the mine's dust), Market City (+3 credits a month; +2 next to a farm, +1 next to industry), Citadel (+4 infantry, +2 months to take, +4% flak, -1 worker; +2 infantry next to a military district, which also cancels the drill-yard noise).
- Credits from Market Cities are Economy.credits, paid with power sales each month (empire.powerSales). Garrison from synergies is SynergyDef.garrison.
- Art: the second building stands on the first on a steel deck (an empty deck while the slot is free); a focused city flies a pennant in its focus colour. Classic bands show "Frg3+" and "Fnd/Rcy".
- AI (aiDevelop, every 3 months with a short queue and minerals to spare): a focus first (Citadel when armed, else the best by preview), then the best economy building on a free slot, then upgrades a built-up district where the second slot would hold something worth having. Rivals didn't build economy buildings before; they do now, so they're a bit stronger.
- Also: a building's check now says the district mismatch before a missing tech, so the menu stops listing other districts' buildings as "Needs X".
- Save v20 (v19 saves load: every district keeps one slot).

## District levels and the build menu (Tijmen 2026-12-11: "a level system which adds extras instead of a separate unlock for 2 buildings", and a fancier menu with stats; calls below are mine, all reversible)
- Replaces the two-slot "expand" upgrade above. Every district has a level, 1 to 3 (cities 1 to 5: Tijmen, "maybe only 3 for districts, 5 for cities"), raised by the same "upgrade" order cities already used (build time 2 + the new level, months). Cities keep their level as size (reach, housing, garrison, street fighting) and now go to 5.
- What a level adds (LEVELS and LEVEL_PERKS in data.ts): L2 the district's own yield x1.5, jobs and upkeep too (cities: +2 housing as before); L3 the second building slot, plus hub for districts (synergies that land on the block give half again, gains only, and it takes a month longer to take) or a focus for cities. Cities go on: L4 hub, L5 (needs Dense Zoning; its old job, the slot, is now L3) the focus counts double (Market credits, Citadel garrison and flak too).
- Cost: districts pay their own cost x 0.8 / 1.5 minerals for L2 / L3; cities pay 250 / 450 / 700 / 1000 for L2-L5, plus 30 / 60 alloys at L4 / L5. No sprawl ramp: jobs are the brake, since a district's L3 needs 6 pops in the colony and every level adds jobs to fill.
- A Military district's garrison grows with its level like its yield.
- Look: gold pips up the left of the district's column on the pixel ring, one per level above 1, red at the district's top level (L3, cities L5). Classic bands show "In3" (level) and "Fnd/·" for a free slot.
- The build menu opens on the block's card: name and level pips, its two slots (free, filled, or locked to L3), this month's yield as chips (goods, power supply or load, housing or jobs, credits), staffing or a blackout, the focus, the synergies touching it, its defence, and what the next level brings. Every choice shows cost and build time as chips and its colony-wide effect per month; the level-up choice is gold-framed with the next perk. Hovering a choice shows its full stats in the pixel tooltip: its own numbers (makes, uses, power, jobs or housing, boosts), what the colony gains a month, cost, and for a level-up the whole level track.
- AI: grows cities as before; with no free slot worth filling it levels the built-up industry, mine, farm or generator that pays most (at L2 when output is worth it, at L3 when the new slot would hold something worth having). A focus waits for a city of level 3.
- Save v24 (after the Faction merge took v23): a district upgraded to two slots becomes level 3 (cities keep a higher level), every other district at least level 1, and a queued slot upgrade becomes a level-up.

## Design calls made (2026-12-10, moons, asteroid belts, ring habitats; all reversible)
- Tijmen: moons yes; belts aren't settled (yet) but harvested; ring worlds are built structures, O'Neill-style (no sun in the middle), from 6 segments up, that play like inside-out planets with no mining or ores.
- Bodies are entries in StarSystem.planets like planets (kind moon / belt / ring, a moon's `parent`), so logistics, war and travel work unchanged. Moons and belts come from their own random stream and sit after the planets, so existing planets and their ids are what the seed always gave. No save bump: old galaxies just have none.
- What a body does is data: PlanetClassDef.body picks a BODIES entry (size bounds, launch power and capacity, base yield, noMining, why it can't be settled). Moon classes: rocky, ice, tidal (tidal and ice mostly round gas giants). Moons: 6-10 blocks, launches at half power and +10 a month.
- Belts (Tijmen: "only system deep for now, with assignable mining ships"): never entered, only on the system map. Mining ships (BELT in data.ts, src/rules/bodies.ts) are built at a Space Shipyard (50 alloys + 30 minerals, 3 months) and assigned to a belt from its panel; the nearest idle ship flies there (travelTime) and then ships 4 minerals plus the belt's seeded extra (metal-rich +2 alloys, icy +3 food, crystalline +2 research, rocky +3 minerals) to your depot in that system every month. A belt has 4-8 berths shared by every faction; recalled ships wait at the belt, idle. Rivals buy a ship for a belt in a system they hold every 6 months, up to 2 per belt.
- Ring habitats: Habitat Rings tech (orbit branch, after Elevator Theory); a Space Shipyard builds one (260 alloys + 300 minerals, 10 months) round its planet or moon; it joins the system as a body and is lived in at once (3 pops, fully charted). Extend: +2 segments (inserted at n/2 and n so every lane keeps its pair), 120 minerals + 40 alloys, +15% per extension, 4 months, up to 48. No deposits, no mines, no digging or deep surveys; launches draw no power (spin), +10 a month.
- Ring habitats (Tijmen's picks): two orbits like every other world (Tijmen 2026-12-10, replacing the earlier single hull slot), drawn out past the rim with a gap; no elevators (launches are free). Ground is flat (height 1 everywhere, no cliffs). Invaded from the inside (Tijmen 2026-12-11, no docks): see below.
- Look: ring habitats are drawn inside out (util INV/rad, the warp shader's `k`): ground on the rim facing in, a hub with spokes meeting the segment seams, plated hull segments aligned with the tiles, its two orbits circling outside the rim. Moons show their planet in the sky and have a cold core; belts are a dotted band on the system map with each side's mining ships on it. On the system map moons and rings sit beside their planet and go round with it; a belt is a dotted band.

## Design calls made (2026-12-11, invading ring habitats; all reversible)

- Tijmen: "your orbiting on the outside, but should land on the inside (no docks)". The dock-boarding idea is dropped. A ring habitat is invaded like any colony (same troop ships, high-orbit wait, picked block, low-orbit cover, flak, bombardment, domes); rivals do it to your rings by the same rules. Tests in bodies.test.ts.
- Look: the pods leave the transports outside the rim, climb over it off to one side with cold blue exhaust, turn in the open interior, then come down onto the inner face of the picked block with the usual re-entry glow and retro burn. The city flak fires up at them inside, after the turn. The ordered drop shows as a dashed curve from outside the rim, round through the interior, onto the block.
- Pods draw at a finer pixel cut round small rings (arcade subOf), so they stay square on a 6-segment habitat or a small moon instead of smearing into arcs. Big planets are unchanged.
- Ring habitats draw bigger as they grow (Tijmen 2026-12-11: "small ring tiles are very stretched, rings should change size"): the rim sits at screen radius 290 for 6 segments, growing 10 per segment to 490 at 26 and up (util ringInv), instead of every ring being one size and zoomed. A segment stays about as wide on screen, so the art on a small ring is no longer pulled into wide arcs. The hub, spokes, orbits and drop marks follow the size.

## Design calls made (2026-12-11, teaching rivals the new systems; all reversible)

- Measured first with headless rival-only games (scripts/rivals.ts, 600 months, 6 seeds): rivals sat on 3 colonies and 8 alloys a month, left most districts at level 1 with no building, used no orbit but their shipyard, never built ring habitats, and at war never sent a troop ship. Some colonies stalled for centuries on 2 minerals a month (industry ate the rest, so no mine could be paid for).
- The greedy rules are now a value planner (docs/design.md, "Rival planner"), with a few rules kept: grow a city for colony ships first, switch industry off when minerals run dry, clear and expand when out of useful land (a ring full of farm sites counts as full once food piles up).
- Rivals build ring habitats once they hold four colonies (one per four), at a shipyard with the goods on hand. A finished ring now joins the galaxy (rivalTurn returns the galaxy; before, a rival's ring would have been lost).
- At war: one warship and one colony ship at a time instead of waiting for every shipyard to be idle; a held orbit keeps a yard free for troop ships; troop ships gather in high orbit until they are strong enough to go down.
- Not done: rivals don't fight each other, and don't use bombardment or low-orbit cover on purpose; brownouts stay around 5% of colony-months (as before).

## Building on volcanoes and planet tapping (2026-12-11, Tijmen: "tech to build on volcano, let make planet tapping a thing. Mining its red hot core, but it drains the core"; calls below are mine, all reversible)
- **Lava Foundations** (Deep, after Magma Taps): generators (+4 power), mines and industry (+1 alloy) can go on volcanoes. Cities and farms can't, and you still can't land on one.
- **Core Tap** reworked: on a mine or generator, +8 power, +4 minerals, +1 alloy, but only on a volcano until **Mantle Bores** (any mine or generator). Its tech now needs Lava Foundations and Geothermal Taps.
- **The core**: every planet has a finite molten core, 10 heat per block (volcanic x1.6, barren x0.6, arctic x0.9, moons x0.5, tidal moons x1.2 and +0.6 a month back from their giant, ring habitats none). Each lit tap draws 1 a month. Taps run at full output down to 50%, then fall to nothing at 0. Below 50%, quakes now and then knock down a building within 2 blocks of a tap. At 0 the core is dead: volcanoes turn to mountains, vents to plains, taps give nothing.
- **Shared planets share one core**: a rival's taps drain yours, and the core chip says how much. Rivals tap while it is hot and stop building taps below 60%.
- **Core tapping rebalanced (2026-12-12, Tijmen: "core draining isn't worth it")**: taps mostly made power (spare sells for 0.5) and 1 alloy, ate the volcano's own yield, and paid back in ~25 months. Now a burst of alloys: +4 alloys +4 minerals +4 power for 250 (~22 credits a month, pays back in ~12), but each tap draws 2 heat a month, so a core gives about the same in total, twice as fast. New **Heat Exchangers** (Deep, 240, after Core Tap): full output down to 25% instead of 50%; quakes still start at 50%.
- **Core taps hit harder and last (2026-12-16, Tijmen: "too weak, too short, no big impact, they don't go with the planet's core"; "should last 10x as long")**: cores hold 150 heat a block (was 10), a tap draws 3 (was 2), so one tap takes ~1000 months to drain a 20-block planet instead of ~100. A tap gives +8 alloys +6 minerals +8 power (was 4/4/4) for 300, and goes with the core: x1.5 when full, easing to x1 where it starts to fade, times the core's richness (volcanic 1.6, barren 0.6, moons 0.5). The bores now run through the mantle and a little way into the core (Tijmen: "too deep" to the heart), lava pulsing up them into a bright pool; the heart swells while taps draw.
- **Shown in the middle of the planet** (Tijmen: no top bar chip, the middle was hardly used): an arc of the heat left with a notch at 50%, a line "Core 41% · cooling · 2 taps", and hovering the middle gives the tooltip (taps, others' taps, months left, stage); the middle glows less as the core cools; the pixel mantle darkens, and goes dead with the core; taps are a derrick over a lava-lit bore down to the mantle; built-over volcanoes are a cracked lava crust.

## One scan rule with a radius (Tijmen 2026-12-11: "city growing and scanning is a bit awkward how about we make a scan radius, and unify the usage of scanning from a colonyship, on a planet and survey satellites"; calls below are mine, all reversible)

- Every scan is the same thing: a source over a block sees every block within its radius, at the surface (terrain and height) or deep (the deposit too). The colony ship sweeps radius 2 from orbit (3 sweeps, as before). Every city scans all the time, one block past its full reach (level + 2), so its border never stalls on fog and growing a city widens what it sees. A survey satellite deep-scans radius 2 (3 from high orbit) and still deorbits (Tijmen's earlier call).
- Cut: the per-block Ground scan and Deep survey actions (and their S and V keys). City scans cover the first; Deep Core Sensors now makes city scans deep instead of halving the deep survey's price; satellites cover deep scans far from your land.
- Look (changed in Playtest fixes below): each city's scan is a faint blue arc just outside the ring; hovering a sweep, a satellite, a landing, a new city or a city upgrade shows its scan as a brighter dashed arc and outlines the blocks it would reveal, without lifting the fog.
- Survey satellites go up over any block, held or not (Tijmen: "i click block i dont know, why no scan option show up"): clicking unknown ground offers them under Scan, with a line on how cities scan. They never take a slot, so the lane-hold rule doesn't apply; they're refused only when they'd show nothing new.
- Rivals play by the same rules (their cities scan the same way), and now find outpost sites past their borders on their own. No save change: old saves pick up the city scans on the next month.

## Two scan types by orbit (Tijmen 2026-12-11 evening: "2 types of scan - survey and deep based on the orbit, survey is wide but doesnt penetrate, deep does penetrate but is narrow. both their radi can be increased through research"; "give colony ships survey satellites"; "dont offer wide scan on already revealed tiles")

- One device, the survey satellite, in two orbits: high = survey, radius 3, surface only; low = deep scan, radius 1, underground too. Wide-Field Optics (new, orbit branch, 60) adds 1 to surveys; Deep Core Sensors adds 1 to deep scans (no longer makes city scans deep).
- The colony ship's sweeps are now its 3 survey satellites (same action and save field, so no save change).
- A survey is refused over a block already seen, and the block menu only offers it on unknown ground; a deep scan is offered until the block is seen underground. Either is refused when it would show nothing new.
- The faint blue arcs over cities (their standing scans, Tijmen asked what they were) are gone; cities still quietly see one block past their reach so borders grow. Only the hovered scan shows, as a dashed arc: blue for a survey, gold for a deep scan.

## Playtest fixes (Tijmen 2026-12-11, after running main; calls below are mine unless quoted, all reversible)
- The blue lines over developed planets were each city's standing scan arc. Gone (also in the scan rework above): picking a city shows its scan arc faintly and washes the blocks it claims ("clicking a city should highlight (subtly) the range"). Only an aimed scan (a sweep or a satellite) outlines the blocks it would reveal; a city action shows just its dashed arc. Placement outlines are a light wash, the land a city would take a thin gold line.
- "Range upgrade of a city should be instant": an upgraded city claims its new reach at once. A newly founded city still grows out from 1 step, month by month.
- Pop news only when the count passes the whole number last reported, or drops a whole pop below it (GameState.popsShown, optional, no save bump), so a count rocking round 5 is news once. Migration news is one line a month for all colonies.
- The core: "I like the pixel part of the core, so the actual core should match it". In pixel art the middle is now a pixel core of the same molten stuff as the mantle (pixel.ts drawCore, its own small canvas), darker and with more crust as it cools, cold rock when dead or on a moon. "None that is displayed in the middle has to be there": the name, size, synergy count and heat gauge left the middle; hovering it gives all of that in one tooltip.
- "Military district should have base garrisons": a new military district musters 4 infantry at once (drafted from pops above the reserve), holds 4 more, and recruits like a city of its level.
- "You should be able to zoom into any planet regardless": any world with ground in a known system opens (double-click or zoom in), look only. A world nobody you know holds is shown as its own ring, all fog; a rival in a system you haven't surveyed isn't given away. Gas giants and belts have no ring to show; unsurveyed systems stay closed.

## Side panel and ship building (Tijmen 2026-12-12: "Right sidepanel could do a rework, building ships etc isnt intuitive (should also be possible from system view)"; calls below are mine, all reversible)
- Planet tabs are now Colony, Yard, Forces, Freight and Links (✦), keys Q W E R Y. The Research tab went: the bar's research button and the T overlay already show the queue.
- One Yard panel builds every ship: the slipways and what's on them, then a card per ship (frigate, cruiser, army, colony ship, each freighter hull, mining ship, ring habitat), greyed with the reason when it can't start. A colony without a yard gets a "Place a Space Shipyard" button that arms the tool.
- On the system map, picking one of your colonies shows the same panel with Yard / Forces / Freight sub-tabs, and the system section lists every yard in the system (free slipways, what's building); a click opens it. The right-hand planet list went, the left sidebar already has it.
- Raising an army moved to the yard (a troop ship); Forces keeps a "Raise an army ›" link there. Freighters are built at the yard; Freight keeps the count with a "+ Build ›" link.

## Battleships and the siege on screen (Tijmen 2026-12-12: "battle ships? bombardment and defence battles, military district weapons need some life (shield isn't visual as well)"; calls below are mine, all reversible)
- Battleship: a third class above the cruiser, the siege ship. 240 hull, 55 attack (a ship bombs for its attack, so its bombs hit hardest), 4.5 months a lane, 320 alloys + 160 minerals, 12 months, 4.5 alloys upkeep, repairs 12. Needs a Fleet Yard (shipyard level 3, Siege Doctrine). Rivals upgrade to a Fleet Yard at 400 alloys and make every sixth ship a battleship.
- No new rules for the fighting itself: what is drawn is exactly what bombardment and skyFire do each month, so the show never lies. Shield domes don't block bombs (they never did); while a side is bombed its domes are held down for drops (the existing breach rule), drawn flickering.
- Tijmen 12:24: "shields should turn off when the district is turned off". A dark block (switched off, or shed in a brownout) has no dome; its flak, rocket and plasma batteries go quiet too (my call: a dark block does nothing).
- Drawn in pixel squares on the pixel ring's grid, running all the time a siege is on (also while paused), like smoke and beacons.

## Design calls made (2026-12-12, build queues and parallel builds; all reversible)
- "Queueable/parallel builds would be nice": the construction queue already existed (one builder). Now a colony has builders: 1, +1 for each city of level 3 or more (up to +2), +1 from the new Construction Drones tech (surface, after Arcology Project). Each builder works one order; the queue holds 8.
- An order waiting for orbital goods no longer holds up the queue: the builders skip it and work the next one. Orders move up and down (▲▼) and cancel with a full refund, as before. Costs are still paid when ordered (refund on cancel), so queueing far ahead ties up goods.
- Shipyards queue too: with every slipway busy a new ship job waits its turn (up to 4 per colony) instead of being refused. Jobs move up and down and cancel; cancelling gives back the goods taken and the colonists or crew drafted for it.
- Rivals fill their builders (one order more than they have builders) and send ship jobs to the colony with a free slipway first, else the shortest queue.

## Neighbour links (2026-12-12, Tijmen: "more and better adjacency bonuses, with clearer visual/info, instead of a horizontal line a vertical glow"; "adjacency for mining with the resources next to it based on a tech"; calls below are mine, all reversible)
- The arc across two linked blocks is gone: each shared edge with links gets a column of light rising from the ground past the buildings (green good, red bad, split when both; dashed while a hovered order would make it, grey dashed when it would break it). In the pixel ring it is drawn in the strip itself (pixel.ts linkGlow), with sparks climbing it; the classic ring draws stepped SVG columns. The column's top is a hover area listing the links and what lands on which block.
- Block tooltips list the block's links and what each gives it; the build menu shows a chip per link an order makes or breaks, and its tooltip has a "Neighbour links" section (rules: linkChange in actions.ts).
- 15 new pairs, mostly terrain kept next to a building (water/ice cool a Power Plant, vents and ruins next to a Park, ruins/wrecks/jungle next to a Research Campus, a wreck next to industry, a crater next to a mine), a few building chains (Smelter + Foundry, city + Recycler, Purifier or Battery next to a city, Observatory next to a military district for infantry) and one bad one (jungle next to a farm).
- **Lateral Drilling** (Deep, after Prospecting, 90): a mine gets +1 mineral, +1 research or +1 power for each mineral, crystal or oil deposit under a neighbouring block (SynergyDef.tech; `both` so two mines on deposits feed each other).
- Rivals try sites in order of the links a district, building or focus would make there (ai.ts linkGain) instead of the first free block round the ring. scripts/rivals.ts, 300 months, 3 seeds: alloys 6 -> 13 a month, research 12 -> 15.

## Design calls made (2026-12-12, specialised worlds and depot targets; all reversible)
Tijmen: "The automatic transfer of resources is nice, but needs some tweaking, smaller target set able depots could help. We need a way to specialize planets (importing orbital goods)".
- Per good, a colony is an exporter, an importer or neither (one button that cycles ⬆ / ⬇ / · in the Freight tab). Export: spare launch capacity lifts everything above 3 months of what the surface uses (at least 20). Import: the depot asks the system for 6 months of the surface's use (at least 30) and launches bring it down as it lands; an importer never lifts that good. Freighters already carry spare goods to whoever asks, so this needs no new transport.
- Depot targets: per good, what a depot keeps on hand (0 to 500; unset keeps the old buffer of 40 minerals and 20 alloys, and 0 for an imported good). A target you set is also a request, so freighters fill it from the rest of the system.
- No 1-unit hauls: in-system trips wait for 10 units, or all that is asked if less.
- Launch capacity grows: Freight Lines research (after Orbital Logistics, 140) gives every colony half again; manual launch orders go up to 200 a month. Spaceports and Space Elevators stay the main way up.
- Rivals don't use plans yet; between systems, keep-stocked lane routes already serve importers.

### 2026-12-12: buildable ground, empty colonies, wider defences (Tijmen: "lets make buildable and non buildable ground more clear. Colonies with no cities/pop should then be abandoned. defensive buildings get all a +2 wider arc")
- Buildable ground: your empty land that some district can go on (cost aside) looks as before (Tijmen 16:18: "dont like the survey stakes", so they went); land nothing can go on is hatched red-brown across its topsoil and drawn darker. The tooltip says "Open ground: City, Industrial, ..." or, in one line, what would open it up ("Jungle: clear jungle first", "Volcano: research Lava Foundations first"). Classic view: the empty wedges tint green or red.
- Empty colonies: no city (and none on order) and no pops means abandoned, troops or not (they disband; the news says how many). Invasion footholds are exempt: the ground war decides those. A colony with pops but no city stays (it can build one).
- Defences +2: Flak Battery now hits low orbit 2 slots either side (was right above), Rocket Battery 4 (was 2), Plasma Battery 2 either side in low and high orbit (was right above), Shield Dome covers 3 blocks either side (was 1). Orbital Cannons are orbitals, not ground defences, so unchanged.
- City range line (Tijmen 2026-12-12 18:06: "we dont need to show a line for sight radius of a city lets use that line to highlite city build range"): a picked city's arc outside the ring now spans the land it claims at full reach (gold), not its scan radius.

## Design calls made (2026-12-12, launches that explain themselves; all reversible)
Tijmen: "supply depot should work more intuitively, too often nothing shipping to orbit, unclear why", "is up a percentage, or just w/e can be put in the depots", "other planets stocks should be fillable from others (stock sliders)".
- Found in play: the depot already held its small target (40 minerals, 20 alloys, no food), so nothing more went up; launches needed spare power a fresh colony doesn't have (0.2 a unit); shuttles lifted 10 a month.
- Defaults: every depot keeps 100 minerals, alloys and food; shuttles lift 20 a month; launches draw a quarter of the power they did (shuttle 0.05, spaceport 0.03, elevator 0.01 a unit).
- The Freight tab shows each good's launch this month: what went up, or why not (🚀 capacity, ⚡ power, 🏔 surface reserve or empty, 📦 depot full, 🔒 blockade) with the fix in the tooltip, and one line per cause.
- Superseded the same day by depot shares (below).

## Design calls made (2026-12-12, depot shares: feed or drain; all reversible)
Tijmen: "depots grow a total of which we can choose the percentages of each resource.. and whether the planet feeds or drains it".
- A depot's capacity (Orbital Depots and research grow it) is split into a share per good, in 5% steps, together at most 100%. Default 40% minerals, 30% alloys, 30% food.
- Per good the planet feeds its share (default: launches fill it from the surface beyond 50, or 3 months of use if more) or drains it (freighters fill the share from depots that feed that good, and launches bring it down to keep 6 months of use on the surface). This replaces export/import and the per-good targets of the morning (save v27: importers drain, the rest feed).
- A fed share is not a request: feeders are where goods come from. A drain takes the whole stock of feeding depots, but never another drainer's. Builds and yards may still take from any depot beyond its own needs.

## Design calls made (2026-12-12, a slower rival build-up; all reversible)
- Tijmen: rivals "come at you hard and fast, maybe a little more buildup". A war now has a run-up you can see and answer.
- Opening: no rival starts a war in the first 10 years, nor within 3 years of first contact (they may still arm).
- Massing: a hostile rival first gathers its fleet at its system nearest you for 12 months, in the open, and demands tribute (¢100 + ¢25 per colony of yours). Pay it (button on the galaxy faction list) or get relations back above hostile and it stands down; a last call comes 3 months before. It declares only once the year is up and 3 warships are massed.
- Siege first: a war a rival started is blockade only for 6 months: no troop ships, no marches on shared rings.
- Relations: settling in a rival's system costs 20 (was 30) and says so in the news; with no shared border a sour relation mends 0.1 a month; news when a rival starts building up its navy.
- Measure with `node scripts/rivals-pace.ts` (KNOW=1 charts the map, H=month forces hostility).

## Design calls made (2026-12-13, artillery; all reversible)
- Tijmen: "how about artillery, bombing enemy forces in tiles next to it". Artillery is a specialist troop (like armor and engineers), not a building, so it can go with a stack to the front, ride troop ships, and also sit in the garrison and shell troops next to your land: both the mobile unit and the defensive gun in one.
- Artillery Park: military district, 130 minerals, -1 minerals a month, a gun every 4 months (up to 2). No tech (like the War Factory); Ground Forces adds a block of range.
- A gun deals 0.5 strength a month (two guns are about a 10-man stack's worth of fire per month, at no risk while nobody walks in). 0.5 power up close, lost right after the infantry.
- Stacks shell enemy troops first, else the enemy garrison next door (softening it before an assault); the garrison's guns only shell troops, so two colonies side by side don't grind each other down forever.
- Cliffs halve shells fired up them, downhill adds 25%, Shield Domes stop them.

## Zoom to, ship menus (2026-12-16)
- Tijmen: "When you select an army or fleet, there should be a zoom to button not the auto zoom out we have now. Fleets show a fleet option menu when selected, same should be for any ship."
- Picking a fleet or army (outliner, F, a marker) no longer changes the view. Its menu has ⌖ Zoom to (Z): a fleet parked in a known system → that system's map, centred and zoomed on its planet; under way between systems → the galaxy map, zoomed on where it is; an army → its planet on the system map; one warship → the planet view it is drawn on.
- Ship menu: click your warship in orbit on the planet view (again: the next one in that stack), a ship chip in the fleet menu, or one of your civilian ships on the maps. A warship's menu: class, hull, guns, upkeep, where, its fleet, ⇱ Detach (a fleet of one), ⇢ Move to a fleet parked beside, ✖ Scrap (click twice, no refund). A civilian ship's menu: what it carries, from where to where, ETA. Mining ships get theirs with the mining overhaul.

## Design calls made (2026-12-16, wind turbines; all reversible)
- Tijmen: "windmills (higher up the more energy)", then "it should've been a wind turbine, and remove grain mill". A Wind Turbine is a building (80 minerals, no tech) on a Generator or a farm: +1 power, +1 per height level (0 to 3, so 1 to 4). No workers or upkeep of its own. On a peak it beats a Power Plant, low down it doesn't, and Power Plants keep vents, volcanoes and cooling water.
- The blades turn faster the higher the block stands; the build menu tooltip has a ⛰ Height row with what the height adds there.
- Rivals weigh it like any building and try the highest generator or farm first.

## Clear orbits and orbit links (2026-12-16, PR #63)

- Tijmen: "the orbit should just be clear, instead of bands" and "Orbits should have adjacencies". Orbits are thin lines; orbit links join orbitals side by side in a layer or stacked low/high (the opposite-block lane no longer links, it only decides where you may build).
- Tijmen: "bit too many positives, building from the end of a space elevator should be encouraged. solar directly above agriculture, bad. directly above generator, good. also the lines are a bit too much". Four orbit links left (Freight line, Solar field, Microgravity lab, Yard exhaust); orbitals at the end of an elevator cost 30% less; Solar over a Generator +2 power, over a farm -25% food; beams faint unless they touch the focused block.
- Tijmen: "solar over ground should only happen in lower orbit, also lets give chaining bonus from the elevator, into depot, into forges/shipyards". Sky links only from low orbit; Cargo hub (depot by an elevator) feeds Supply chain links: Zero-G Foundry +3 alloys, Shipyard +2 alloys next to that depot.
- Tijmen: "depots next to cargo hubs should also become cargo hubs": a line of depots carries the chain from the elevator (cargoHubs).

## Ring habitats: dearer, grown where you pick, flat (2026-12-16)
- Tijmen: "ringworlds are too cheap currently, and would be neat if you could place its growing tiles. Also there shouldn't be different height levels on it".
- My calls (reversible): a ring costs 900 alloys + 1200 minerals and 18 months (was 260 + 300, 10 months; a battleship is 320 + 160). Growing two segments costs 240 minerals + 120 alloys, 30% of that more each time, 6 months (was 120 + 40, +15%, 4 months): 6 to 48 segments is about 20k minerals + 10k alloys.
- "+2 segments" arms a tool: pick a block, one new segment goes in after it and one after its lane partner (so lanes stay paired); the pick and the queued order show as gold seams on the ring. New segments stay bare plains.
- Flat: uplift tremors and new-vein events skip rings (they were the only way ring ground changed height). Save v29 flattens rings in old saves and gives a queued extension the spot it always had.
- Inner and outer orbit (Tijmen: "prepare rings for stellar constructs, give them an inner and outer orbit"): a ring's low orbit is now its inner orbit, in the hollow between the ground and the hub, and its high orbit the outer one past the rim. Same rules as low and high, so nothing in a save moves: shipyards, depots and foundries sit inside; warships inside bombard, cover drops and blockade; fleets arrive and troop ships wait outside, and pods still come in over the rim. Constructs (the hub) will sit just inside the inner orbit, so construct orbitals and docking go there.

## Fleet cover, formations and Auto pincers (2026-12-17)
- Agreed design: each ship covers its block plus a few either side (wider for bigger hulls, low orbit narrower than high); blockades hold only on covered blocks, gaps let pods and freighters through. Low orbit is the siege. High orbit formations: Stack, Line, Blockade; switching takes about a month.
- Tijmen: "auto behavior: they enter as a stack spread out, and try to pincer an enemy stack, enemy would do the same, so they fight/take losses at the edges. If won they spread out, moving to intercept enemy fleets". That is Auto, the default for everyone.
- My calls (reversible): cover frigate 1 low / 2 high, cruiser 1/3, battleship 2/4, plus the lane partner's blocks; weapon reach = cover (no lane partner). A colony is blockaded once every block it owns is covered (unowned ground doesn't count). Ships move about a fifth of the ring a month. Fleets come in on the side facing the jump point they used. An intercept group is the ships nearest the entry with 1.2x the incoming power. Rivals keep their siege habit (straight to low orbit) unless your fleet is there, and go down once they win high orbit.
- Tijmen (11:28): "its a bit much, auto mode should be the only mode, the blinking red is annoying. can we use the existing orbit lines for the orbit highlight. leave the linked opposing orbits out of this." Stack/Line/Blockade buttons gone (Auto for everyone), cover lights up stretches of the orbit lines (no red, nothing blinks), and cover no longer reaches the opposite block's lane.
- Tijmen (11:48): "give each ship +1 range, always stack in high orbit"; (11:53) "and make blockade a stance". Cover now frigate 2/3, cruiser 2/4, battleship 3/5; a fleet in high orbit is one stack that closes on the enemy stack and goes to meet incoming fleets (no pincer split); a fourth stance, Blockade, spreads it evenly round high orbit and holds (pulls back like Evasive).

## Colony ships land as Landing Sites (2026-12-17)
- Tijmen: "lets make colony ships actually land and be a special starting city that upgrades to a lvl 3 city perhaps?"
- My calls (reversible): the ship comes down on the picked block (a touchdown show) and stands there as a Landing Site: a level 1 city that keeps the ship's kit, +3 power from its reactor, +2 food from hydroponics, +1 month to take (the hull). Its one upgrade unpacks it straight into a level 3 city (second slot, focus) for 500 minerals in 6 months, against 700 and 9 months for levels 2 and 3; the kit goes with it. Colony ships still need a level 2 city, so the first new ship waits on the unpacking. Rivals land and unpack the same way.

## Devastation and auto repair (2026-12-17)
- Tijmen: "before we do the climate thing, lets implement destruction/devastation and (auto) repair".
- My calls (reversible): one damage number per block, 0 to 100, and everything that hurts goes through it: bombs, artillery shells, a block taken by force (45) or in a revolt (25), quakes (50 on the block, 20 next door). A damaged block works that much less (a ruin gives nothing); from 50 nothing new goes up on it. Bombing used to knock a building down at 60 wear; now damage reaching 100 knocks one thing down and stays at 60, so the first loss comes a bit later but the block stays badly hit and loses the next thing every 40.
- Auto repair is on by default: 3 calm months after the last hit, 4 points a month (8 beside a city, double with Construction Drones), 0.5 minerals a point, cities first. A switch on the Colony tab turns it off. Rivals repair the same way. No manual rebuild: a fallen building is built again from the menu.
- Seen on the planet: cracks and soot, smoke and small fires on badly hit blocks, a heap of rubble on a ruin, scaffolding with a blinking work light while it's mended. Hover and the block card say how hard it's hit and how its repair goes.

## Food between systems: convoys (2026-12-18)
- Tijmen: shipping in food was a fun part, but it didn't work across systems; and "if armies use food, we've got logistics going".
- My calls (reversible): no manual routes needed. A depot that drains a good (or needs it for builds, yards, upkeep or troop rations) and finds nothing in its own system pulls it from your nearest other system that feeds it. Loads of 20 or more, the usual lane fee (0.4 a unit, half with Freight Lines). Enemy-held systems on the way are flown around; if none is open, nothing goes. Lane routes stay for fixed hauls.
- Troops eat from their colony's depot (invasions thread); here their colony asks for 6 months of rations, so beachheads get fed from home.
- Rivals switch food to drain on worlds that eat more than they grow, so their convoys run too.

## Invasions run themselves; conquered cities live (2026-12-18)
- Tijmen: "Invading is a bit too tedious, managing armies is a drag, invaded cities drop to pop 0, and make any food", then "if armies use food, we've got logistics going".
- My calls (reversible): one Invade button on an enemy colony. Troop ships are built at your nearest colony until the force is 1.5x their troops after expected flak, two at a time, and keep coming as reinforcements. Idle armies in orbit join in. Fleets stay yours to move.
- First version also dropped and marched on its own; Tijmen: "instead of tedious it's now boring", picked "you decide, the chores run": you're told once when the force is ready, the best block is a one-click Drop button (or pick another), and the stacks are yours (a far order fights its way there). Auto drop and Auto march toggles hand those over per invasion.
- Taken cities: a fifth of their people die or flee (was half), their share of the food store comes along; on victory the troops fill the garrison and the rest board their ships again (so they stop eating the new colony bare). Farms are staffed first and keep working under unrest.
- Armies eat: from the depot first (so freighters supply a front), then the store; out of food, stacks lose a tenth a month. Pods bring 6 months of rations. Food shipping between systems is the other thread's.

## Ships hold orbit zones; bridgeheads (2026-12-18)
- Tijmen: "ships should occupy the orbitals next to them, and you should be able to build inside that area too, to establish army bridgeheads, ships should all be of 1 class in planet view and move through orbits, sometimes to the ground".
- My calls (reversible): a ship holds its slot and one either side, in its own layer; enemy orbitals in slots you hold (and they don't) are switched off. Armed platforms hold their own slot, so you shoot them down first.
- Building in your zone = a Bridgehead (80 alloys, 60 minerals from a depot, 3 months, only while you hold its slot): a forward station that fights like a platform. Once up, troop ships over that planet wait there safe and drops on the 5 blocks under it lose nothing, Shield Domes or not. Rivals build them over the worlds they invade.
- "1 class": read as one size: every ship on the planet view is drawn the same length; the art tells them apart.
- Ships walk along low orbit a few slots a month, come down and climb where they are, and glide on screen. "To the ground": the bridgehead's tether marks where troops come down; ships landing themselves is left for a follow-up.

## The colony ship flies before it lands (2026-12-18)
- Tijmen: "how about a real colony ship fase, it flies around and scans, you can move it", then "scans cost battery energy?".
- My calls (all reversible): the ship flies along its orbit in game months (2 blocks low, 3 high) and the clock runs while it does; high orbit surveys the surface a block either side, low orbit scans deep right under it. Every block a sweep shows for the first time costs battery (1 high, 2 low); survey satellites stay, for 10 battery each. Battery 30, +1 a month in Earth-like sunlight (0.5x to 3x by the world's sunlight). It lands on the block under it; the Land tool elsewhere flies there and comes down on arrival. Rivals still land at once.
- Then: "survey satellites should just be little spaceships, and move between planets. same goes for colony ships, we need to unify how ships are shown across the 3 views". My calls: satellites became survey drones that fly and sweep like the colony ship (battery 20) and fly on to any planet in a known system; what they see of worlds you don't hold goes on a chart that a colony ship arriving starts from. Each colony ship brings one drone; a Survey Drone order in an orbit slot launches another. A colony ship in orbit can fly on to another planet (right-click it on the system map). Every civilian ship now flies as its own pixel sprite on all three views (colony ship, drone, freighter, survey ship, troop transport).

## Military overhaul: recruit at military districts, transports are real ships (2026-12-18)
- Tijmen: "lets give military an overhaul, you recruit armies at military districts, cities have base garisons with flak cannons, maybe we specialize cities at lvl 2 -> milatry => build military buildings too etc.", "and move troops off and onto orbit", "no make troop ships real ships", then "bridge heads were a mistake, remove em".
- Armies are recruited on a military district or Military City (10 infantry x level output, 40 minerals + 20 food, 3 months), drafted when ready, and stand on that block as a stack.
- Troop ships are gone; Transports are a ship class (30 alloys, 40 minerals, 2 months, no guns, 10 seats). Stacks board them from your land, unload onto a block or into the garrison, and drop over enemy worlds. They fly in fleets (escort them with warships), get shot last in battle, and the troops aboard go down with them.
- Cities muster a full garrison when founded and at each level, and every city fires a flak cannon of its own. City foci at L2; Citadel is now the Military City (military buildings, recruiting).
- Invade orders and rivals use the same: recruit, board, sail, drop. Bridgeheads removed (save v34 drops them).

## Streamlined panels (2026-12-18)
- Tijmen: "the UI, its too much info and text especially the right-panel. Too much options for fleets and armies, its gonna need a lot of streamlining the experience across the 3 screens". Layout only (the ship and battle rework is a separate thread): every open Forces row is a line of numbers, a row of three to five main verbs, and ⋯ for the rare ones; sentences went into tooltips (invasion, garrison, shared planets, freight launches, yard locks); the left list is one line per entry, and its ships in flight went (Forces has them).

## Colony ship look and cheap unpacking (2026-12-19)
- Tijmen: "colony ships should look like their old build sprite, everywhere even landed. Colony ships should unpack to a lvl 2 city for cheap".
- The colony ship is the build menu's rocket in every view: laid on its side in orbit and on the maps (white hull, blue porthole, red fins, a band in the side's colour), standing nose up as the Landing Site.
- My call (reversible): unpacking gives a level 2 city for 120 minerals in 2 months (an ordinary level 2 is 250 and 4 months). It still keeps the reactor and hydroponics. Rivals unpack it the same way.
- Tijmen: "make the landing sequence real time, not the anim, dont use the landing sprite. make sure the colony ship only shows landed after the landing sequence is complete". The touchdown cutscene (arcade pod) is gone. Over its block, the colony ship comes down as the clock runs (FLIGHT.descent: 1 month from low orbit, 2 from high), drawn as its own sprite turning tail-down and lowering onto the block. The rules land it only when it gets down, and only then does the block show the Landing Site. Flying elsewhere while it comes down aborts the landing; you can't change height on the way down.
- Tijmen: "why can the colony ship and drone occupy both orbits, but I cant right click them from 1 to the other ... we need a little highlight for orbits when selected and hovering over an reachable orbit". Right-click a spot in either orbit flies the colony ship (or the picked drone) there in that orbit, changing height on the way (util.ts orbitUnder); its own orbit is lit and the orbit spot under the mouse is marked. UI only.
- Tijmen: "merge the survey drone build orders, and remove em from the tile build options". One order: the Yard's Survey drone card (cost of the old survey ship, 1 month) builds a drone that stays round its world; the galaxy map's Survey builds the same drone, which flies to that system, charts it on arrival and stays to scan its first scannable world. The Survey Drone orbital is retired (no Scan section on blocks, not in orbit slots; old queued orders still finish). Rivals keep survey ships (they fly no drones). Needs a Space Shipyard, like every Yard order.

## Invading by hand again (2026-12-19)
- Tijmen: "there some issues with transport management, auto invasion was a mistake, but otherwise good."
- The one-click Invade order (campaigns) is gone: recruit at a military district, board, fly the transports over and pick the drop. Rivals invade with their own AI as before. Save v37 drops running campaigns; troops stay where they are.
- Fewer clicks: the garrison boards the transports overhead in one go (⬆ Board on the garrison row); the army row says how many transports carry it.
- Then Tijmen: "the auto part should be: right click a army into orbit, transports get there, right click transport fleet on land, they land". Right-click orbit with a ground stack picked: transports overhead take it at once, else the nearest all-transport fleet with seats flies over and the stack boards on arrival (Stack.embark). Right-click a block with a fleet carrying troops picked: on your land they unload there (at once if the fleet is overhead, else the month after it arrives); on enemy land it is a drop on that block. The buttons stay as a fallback.
- Then Tijmen: "the transport ships need to move to low orbit above the tile to pick up units". Troops on your own land go up and come down only from transports in low orbit right over their block (within 2 slots): the call brings the fleet down to low orbit over the block and it walks there along the orbit; unloading on a block works the same way. The garrison boards and lands from low orbit anywhere over the planet. Drops on enemy land still come from high orbit.
- Then Tijmen on "they land on your own land" (outside the borders refused): "makes no sense". Troops now land on and go up from any ground no other side holds, borders or not.

## Ships always hold an orbit, jumps, live battles (2026-12-19)
- Tijmen: "we unify the ships, always occupying an orbit (stacks still possible), and from high orbit they can ftl jump to a different high orbit (on a different body). ships can see only half a planet at once from high orbit, ships have an engagement range, battles don't pause for anim., they happen over months, only battle ships are able to reach past their sight line across the planet, with large powerful salvos." Then he picked spool-then-jump, and asked for no orange range drawing and ships capturing the orbitals under them.
- Jumps: a ship spools up in its high-orbit slot for as long as the old trip took (still there, still shot at), then is over the target at once. No interception on the way.
- Sight: half the planet from high orbit, a strip from low; ships fire no further than they see. Battles deal 40% a month, so they last; battleships fire a salvo every 3 months at the heaviest enemy anywhere over the planet. The battle show that stopped the clock is gone: fights are drawn live on the planet view.
- Capture: a warship right in an enemy orbital's slot for 2 months takes it, if its side has a colony on that ring (else it stays switched off).
- Next (Tijmen 2026-12-19): jump points as an orbit point with Jump Gates to reach the next system, then freighters as real ships docking at depots. Warships only so far: miners, colony ships and freighters still fly as before.

## Jump gates (2026-12-19)
- Tijmen: "we have to build jump gate at jump points to allow jumping to the next system. A new orbit point :)".
- A lane can only be flown through a jump gate. Gates are one-way (Tijmen: "you currently cant build gates back"): a gate in a system lets ships jump out toward its neighbour, and the way back needs a gate at the far end. Anyone's gate works for every side and every ship (warships, colony ships, drones, freight). A new galaxy has none.
- A shipyard builds a gate at the jump point toward a neighbour (Yard: "Gate to ...", 60 alloys + 100 minerals, 6 months). The system map draws a pixel ring at a gated jump point and a dashed marker at a shut one; the galaxy map dots shut lanes.
- Rivals build them one at a time, toward the system they want to survey next first. Old saves get gates at both ends of every lane a side already uses.
- Not yet: ships parking at a jump point, or capturing or destroying a gate.

## Haulers are ships at the depots (2026-12-22)
- Tijmen (2026-12-19): "same for haulers onto depots". Every freighter is now over a planet like every other ship: docked at its depot, or spooling up there for its next jump (home to the source empty, source to destination loaded, then home), and then it is over the next planet at once. Freight stays automatic.
- The system map draws each side's freighters beside their planet with a count, and a dotted line to where each one jumps next. The galaxy map shows a count per system, and the planet view shows them at the depot they dock at. The tooltip says what each one carries and when it jumps, and a docked one whose route is stuck says why.
- Not yet: raiding freighters, or freighters taking a slot in battles.

## Rivals invade with troop ships (2026-12-22)
- Found: rivals at war never landed. No jump gate led to you, so their fleets never left home, and where one did, warships struck alone and were shot down before a troop ship was built.
- Now a sour rival builds a gate road toward you before it threatens war. At war its warships and loaded troop ships gather over one of its worlds, jump in together, the warships go down to low orbit and the troops drop. You get news when they gather (and where, if you know the system) and when they jump, with the months left; the Factions row shows the same.
- The slow build-up stays: tribute demand, a year of massing, then at least 6 months of gathering. It rests 3 years after taking a colony.
- My calls (reversible): one more warship allowed per 4 colonies on top of 5; a rival making under 3 alloys a month doesn't wall itself in while arming (it used to stay at one colony forever); a rival that sued for peace and rebuilt its fleet takes the offer back.

## Cliffs are rock, not a marker line (2026-12-24)
- Tijmen: "I dont like the weird orange lines we have for them". The dashed orange line is gone. A cliff is a rock face in the high block's own colour, lit or shaded by the sun, with an overhanging lip and fallen rock at its foot. The hover tip stays.
- Mountains, volcanoes, ice and crystal spires are solid stone above the cliff's foot, and a bare mountain's slope runs straight into its cliff (Tijmen on an earlier try, PR 81: "mountain texture should work with a cliff"). One-level steps look as before.

## Mechs and the unit overhaul (2026-12-24)
- Tijmen: "Mechs!, lets do a small unit overhaul, their sprites and general how you recruit them", then "different drop animations for diffrent units".
- Mechs: the top ground unit (War Factory + Mech Walkers research). As strong as 8 infantry, one at a time, dear, and 4 seats on a transport. On their own they walk over cliffs. Artillery hits them twice as hard.
- Then Tijmen on the first mech: "I dontl ike the mech sprite, redo it". After a few rounds of designs Tijmen picked "A hunter": a low, lunging cockpit with a missile rack on its back, on two long legs whose knees bend backwards. And "recruitment should just be under foreces, not under garrison": Recruit is its own section there.
- Then "lets make it fleets and forces tabs, with recruitment options at the top": Fleets opens with the ships you can build (the Yard tab went into it), Forces with the units you can recruit.
- Recruiting: one card per unit under Forces. Buildings unlock units instead of making one every few months. Up to 3 orders wait per military district, and a cancelled one is paid back.
- Every ground unit is redrawn as one family, with walk and fire frames, and lands its own way.
- Heavy units no longer shrug off small hits: damage stays on them and mends over a few months.

## Level 3 cities specialize (2026-12-24)
- Tijmen: "I want the lvl3 city lvl up to be a specialaztion choise, mining,archiculture,science, citadel, foundry each should unlock their acoisated buildings (ea move science buildings behind it)". On losing Market: "leave it", so it stays as a sixth.
- Growing a city to level 3 is the choice. Behind each: Mining (Ore Refinery, Core Tap), Farm (Hydroponics Bay, Vertical Farm), Science (Research Campus, Observatory, Cryo Lab), Citadel (War Factory, Commando School, Shield Dome, Plasma Battery), Foundry (Foundry, Smelter, Solar Furnace), Market (Spaceport).
- My calls (reversible): one specialized city unlocks its buildings for its whole colony; buildings that stand keep working; changing costs 200 minerals. Barracks, Bunker, Flak, Rockets and Artillery stay open to all. Level 2 cities have a school (+2 research) so research starts before a Science City.

## Calmer build menus and the block's picture (Tijmen 2026-12-24: "it doesn't need to show all the loads, maybe only on hover. We could do rich cards. Also the tile info should be a full width (of menu) sprite of the tile with hoverable buildings"; calls below are mine, all reversible)

- A build card is a picture, a name, a price and one line on what it is for; what you can't pay is red, what you can't build says its one reason instead of the line, and those come last. A small ✦ or ⚠ with a number says the choice makes good or bad links here. All numbers moved to the hover tooltip, which stands beside the menu. Blocks and orbitals share the card.
- The block's picture is 7 screen pixels an art pixel: the ground and the deposit seam (the rock between is cut out), the district, and each building slot on its own plot. Free slots show a plus, locked ones a padlock. Hovering a part dims the rest.
- A specialized city's "Change specialization" cards are folded until clicked.
- Orbit slots: high and low above each other over the skyline; click the other one to switch to it.
- The Tidal Generator had no sprite on the ring; it has one now.

## Feeding an invasion (2026-12-24)
- Tijmen: "it seems almost impossible to sustain feed an invasion force". Food for a landing ran out months before the first freighter could get there.
- Transports now leave 14 months of food in the depot above the landing, on top of the 6 the pods bring. Freighters feed armies before anything else, and keep enough food on the way for the length of the trip.
- A full depot no longer keeps food on the ground: goods over their share go down to make room for what is short.
- Hold low orbit and your army eats. Lose it and the army lives on what is on the ground, then starves. Rivals play by the same rules.
- Troops in the field show their months of food left, and the alerts warn a year ahead with what is stopping the freighters.

## Freighters have an upgrade path (2026-12-24)
- Tijmen: "lets give freighters an upgrade path, each one replacing the next".
- Four classes, each with one change you notice: Freighter, Bulk Hauler, Jump Clipper (lanes in half the time), Ironclad (flies past enemy warships and through a high-orbit blockade). Two new techs, Jump Clippers and Ironclads, follow Bulk Haulers.
- Shipyards build only the newest class. Older freighters refit by themselves, one a month per colony as they dock at home, for a little alloys from that depot. Rivals use the same rules.
- A blockade from low orbit still stops everything, so an Ironclad line can be cut by coming down.
- Freighters no longer vanish through a gate with no gate back. They only fly it for armies' food and for goods a colony waits for, then stay and serve the depot there; the news says so. Routes over such a lane wait for a gate back.
- Look: Tijmen picked the box trains out of three, "with the change that they show freight type colors on their little containers". Then "25 per, 4,6,8,12 haulers?": a container holds 25 goods and the classes carry 4, 6, 8 and 12 of them (holds 100, 150, 200, 300; the first was 25). Containers are orange for minerals, green for food and blue for alloys, one per 25 aboard; empty racks are bare. The depot bar on the Freight tab uses the same colours.

## Building on scorched and frozen land (2026-12-24)
- Tijmen: "we need options to build on scorced and frozen lands". Two early techs, each making its land play its own way instead of lifting the ban with a penalty.
- Scorched (Buried Cities): cities dug in under the heat, which need power for cooling and take half damage from bombs. Sun Mirrors make more power beside bare scorched land you leave open; the Solar Furnace makes alloys in the heat. No fields: a Farm City with a Vertical Farm feeds it.
- Frozen (Cold Works): greenhouses, which need power for heating unless a generator, industry, vent or volcano stands next door. Mines on ice sheets and ice shelves give meltwater (food) and half the ore. The Cryo Lab is the strongest research building, on frozen cities only.
- A buried city or a heated greenhouse left without power takes damage every month (up to 60%), repaired as usual after.
- My calls (reversible): when a world warms, buildings stay; a greenhouse stops needing heat, a city on land that turns scorched digs in and needs cooling, and a Cryo Lab off frozen ground gives half. Cities on frozen land stay as they were, with no heating.

## Colony ships are real ships (2026-12-24)
- Tijmen: "also we need colony ships to be real ships".
- One ship from the yard to the ground: it waits in high orbit over its shipyard in a fleet of its own, you pick it and right-click a world (or pick the world and press Send), it charges and jumps through gates like every ship, then scouts and lands as before. Stop calls off a jump; hold one in reserve for as long as you like.
- It has a hull and no guns. Merge it into a fleet for an escort (enemies shoot the escorts first). Destroyed, the colonists are lost.
- Rivals fly theirs by the same rules: you see them charge in systems you know, the news tells you when you are at war, and you can shoot them down.
- My calls (reversible): hull 60 (a frigate's is 30), no upkeep, survey drones stay as they were. The old ship counter is gone, and with it two bugs: losing a colony gave you a free colony ship, and conquering one used a waiting ship up.
- Saves (v42): ships waiting, in flight or in orbit become real ships, and those in flight arrive in the month they would have.

## Oil Rigs and Crystal Harvesters (2026-12-24)
- Tijmen: "mining building especially for oil/crystals?". Both go on a mine over their own deposit, behind a Mining City; a bare mine still works any deposit a little, so a find is useful to everyone.
- Oil Rig: +6 power, +3 for a Power Plant next door (Fuel line), +1 alloy for industry next door (Petrochemicals). It slowly warms the planet, more than a Power Plant does.
- Crystal Harvester: +3 research and +2 credits, +2 research for a Research Campus next door (Lens works).
- My calls (reversible): no new goods (oil is power, crystals are research and credits), and fields don't run dry. The build menu only shows them on a mine whose deposit fits.

## War rules between any two sides (2026-12-24)
- First step toward playing together. Tijmen on multiplayer: team up and fight each other, "both", "but with the option to start on a shared planet"; picked: a link on our own small site, live with a shared pause, AI rivals from the start, and the war rules first.
- Until now only you could be at war with a rival. Now any two sides can be at war, at peace or in a pact, so a rival can go to war with a second player, and two players can ally or fight.
- Solo games play exactly as before: AI rivals still leave each other alone. Nothing goes online yet.
- My calls (reversible): between two people a pact or a peace needs both, war needs one. A rival at odds with both of you sends its fleet at one of you at a time.

## Slow flight, cheap gate jumps, jump fuel (2026-12-24)
- Tijmen: "were gonna make ship jumping a later game thing, for a special jumpfuel unit, jumping will be a effect aswell. so freight can jump but prefer too move slowly", then "gate allows for lowcost jumps form system to system otherwise they travel very slowly".
- Three ways to travel. Slow flight: anywhere, from the start, no fuel; a lane without a gate takes five times as long. Gate: the lane takes a month. Jump: late (Jump Drive), any charted system, there in a month, for jump fuel by distance and ship size.
- Ships really fly: they leave orbit, cross the maps and can be turned round. Nothing can shoot them on the way.
- Jump effect: Tijmen picked the Streak out of three, after trying the Shockwave in the game ("streak is much better"): the ship stretches into a line of light and snaps back into shape where it arrives, longer for bigger ships.
- Jump fuel is made in Fuel Refineries, twice as much beside an Oil Rig, and sits in a tank of its own in each depot. Freighters bring it to depots under your warships.
- Freighters fly. Only a Jump Clipper or Ironclad jumps, and only with food for troops who would starve before a slow one is there; the fuel button on the Freight tab turns that off.
- Freighters no longer get stranded behind a one-way gate: they fly home the slow way. Troops whose nearest food is years off say so, and to build gates on the way.
- Rivals still open a gate road to you before they threaten war. Late, one that knows the Jump Drive and has the fuel can come without a road: you get the news a month ahead.
- My calls (reversible): gates cost no fuel, a jump can't be intercepted (only shot at while it charges), jumping inside a system isn't a thing, stopping a charging jump loses the fuel.
- Saves (v43): everything on its way arrives in the month it would have.

## No more screen shake, notifications take you there (2026-12-27)
- Tijmen: "lets take out screen-shake, and have notification be clickable to take you to the affected planet/fleet etc".
- Screen shake is gone everywhere, not a setting.
- Click a notification, or a line under Recent in the alerts tray, and you go to what it is about: the block, planet, fleet, ship, drone, system, faction list or research. A small arrow shows which ones do. If the fleet or ship is gone by then, you go where it happened.
- My calls (reversible): going there picks the fleet or ship too.

## Notifications live in the alarm panel, with filters (2026-12-28)
- Tijmen: "lets keep notifications behind the alarm panel, and give that a filter overhaul".
- News no longer pops up over the map. The bell gets a dot when there is news you haven't seen, red if it is bad.
- The panel filters by topic (War, Worlds, Ships, Factions, Research), to problems only, and to the place you are looking at. Pick several topics to see them together. Filters are remembered.
- The same alert on three worlds or more is one row that unfolds into the worlds.
- My calls (reversible): short answers to your own clicks still pop up (why something can't be done), and so do errors that pause the game and the big war banners. The bell's number counts everything urgent, also what you filter out. The panel holds still while the mouse is on it.

## No goal per colony, news is silent (2026-12-31)
- Tijmen: "remove the whole goal reached, and no notification sounds".
- The goal of holding every block with a structure in every orbit lane is gone: the counter in the top bar, "Goal reached!" and its fanfare.
- News makes no sound when it arrives, war banners neither.
- My calls (reversible): sounds stay for your own clicks and for what you see happen on the map (building finished, battles, landings). The end screen for losing your last colony or outlasting every rival stays, with its sound.
