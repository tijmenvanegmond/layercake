# Layercake (web; formerly Radial Planets)

The project is called Layercake since 2026-12-07. Keep the localStorage keys (radial-planets-save etc.) unchanged so saves survive.

Standalone browser game: a planet as a ring of blocks (terrain / district / building) with neighbour synergies. Successor to the Stellaris mod in ../stellaris-radial-planets, which was dropped because the game used too much RAM on Tijmen's PC.

## Rules for working here

- Keep the machine light: the only dev dependencies are vite, typescript and @types/node. Tests use `node --test`, not vitest/jest. Ask before adding packages.
- All content and balance lives in `src/rules/data.ts`. The rules in `src/rules/` are pure: no DOM, no Date, no Math.random (use `rng(seed)`). The UI never computes rules itself; it calls `economy`, `check`, `apply`, `preview`.
- `npm test` and `npm run typecheck` must pass before handing anything over. When you change a mechanic on purpose, update `engine.test.ts`; the last test is a smoke test that a simple greedy bot makes alloys on at least half of 8 seeds per planet class (it can't dig or replan, so cliffs box it in sometimes).
- Imports use explicit `.ts` extensions (needed for `node --test` type stripping). Only erasable TypeScript syntax: no enums, no namespaces, no parameter properties.
- Don't install node_modules from a Linux shell into this Windows folder (native binaries differ); Tijmen runs `npm install` on Windows.
- `noUnusedLocals` is on: delete what a change leaves unused rather than keeping it around.

## Where things live

- `src/rules/` (pure, tested): `data.ts` (content and balance), `types.ts`. A ring: `engine.ts` (newGame, tick; re-exports `ring.ts` lookups and block helpers, `economy.ts` yields/power/launches/food, `actions.ts` costs/check/order/apply/preview). The empire: `empire.ts` (newEmpire, tickEmpire; re-exports `factions.ts` shapes, sides and shared-planet sync, `ties.ts` how any two sides stand (war, pact, relation), `ships.ts` flights/yards/surveys/miners, `settlers.ts` colony ships (warships that scout a world and land), `armies.ts`, `rivals.ts` rival turns and diplomacy, `offensives.ts` rivals' gate road to you and their invasions, `invasions.ts` drops and the ground war, `bodies.ts`/`probes.ts` the work of mining ships and drones (each a warship of the same id), `berths.ts` warships in orbit slots, bombing orders and ground guns firing up; `formations.ts` cover, high-orbit stacks and the Blockade stance spread). Also `galaxy.ts`, `nav.ts`, `system.ts`, `bodies.ts`, `logistics.ts` (all freight), `raids.ts` (raids on it), `core.ts` (planet tapping), `flight.ts` (the colony ship flying round before it lands), `jump.ts` (jumping on fuel without a gate), `trade.ts`, `war.ts`, `navy.ts`, `ground.ts`, `pops.ts`, `research.ts`, `shared.ts`, `ai.ts`; `testkit.ts` for tests.
- `src/ui/`: one store `ui` in `state.ts` (also saves and MIGRATIONS); `main.ts`, `render.ts`, `input.ts`; planet `planet.ts`/`pixel.ts`/`warp.ts`/`menu.ts`; maps `galaxy.ts`/`system.ts`/`movers.ts`; command `command.ts`/`navy.ts`/`war.ts`/`ground.ts`; shows `arcade.ts`/`battle.ts` (share `overlay.ts`); ground unit sprites and recruit cards `units.ts`; save files `savefile.ts` (pure)/`saveio.ts`; look `icons.ts`/`sprites.ts`/`fx.ts`/`tip.ts`; jumps `jumpfx.ts` (what jumped)/`jumplook.ts` (how it looks).
- A save someone sends (.lcsave, a pasted `LC1:` code, or JSON): `node scripts/save.ts <file> [months]` summarises it and replays months timed.
- How each system works and why: `docs/design.md`. The vision and the log of design calls: `ROADMAP.md`.

## Rules the code relies on

- Never change a GameState (or an Economy) in place: `economy()` is memoised per state object. Always return a new one.
- Saves are versioned: bump `SAVE_VERSION` and add a `MIGRATIONS` step in `src/ui/state.ts`, with a test in `state.test.ts`; never change the save key.
- All freight goes through `logistics.ts`; trade and war build on it, no parallel transport.
- You and every rival share one shape, `Faction` (factions.ts): every field is always present (save v23), so read them directly, no `?? []`. `factionOf(e, id)` and `patchFaction(e, id, fn)` work on any side by id ("player" is you); put a new per-side field on `Faction`, give it a default in `newFaction()` and a migration step.
- Shared planets (several factions on one ring, `block.holder`) are synced by `syncPlanets` at the top level only, never inside a rival's `asEmpire` view.
- Use `buildingsOn`/`hasBuilding`/`defenceOf`/`structure` rather than reading `b.building` alone (districts can hold two buildings).
- The only tooltip is `src/ui/tip.ts`; write emoji in panel strings and `px()` turns them into pixel icons.

## Tijmen's standing calls

- Pixel style everywhere, no monthly yield popups, keep help text to a line or a tooltip: the game should be intuitive.
- Small structures stay removed (clarity). Mid orbit stays removed: orbit is low and high. Block i and i + n/2 keep sharing an orbit lane (only the highlight went).
- Districts level 1 to 3, cities 1 to 5 (2026-12-11); a level adds extras, there is no separate slot unlock. A city's level 3 is a choice of specialization that unlocks its buildings (`BuildingDef.spec`, 2026-12-24).
- Shared planets are the game's USP. Energy is one power pool per colony, not a good. Pops are one number per colony.
