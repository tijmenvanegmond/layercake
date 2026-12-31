// Planet tapping: every planet has a molten core, a finite store of heat. Core Taps (a building) bore down to it for big
// output and draw it down; as it cools their output falls, quakes shake the buildings around them, and once it is dead
// volcanoes go extinct and vents go quiet. Several factions on one ring draw on the same core (shared.ts syncs it).
// Pure: quakes are seeded from the planet's seed and the month.
import { CORE, DAMAGE } from "./data.ts";
import { wound } from "./damage.ts";
import { BUILDING_BY_ID, buildingsOn, CLASS_BY_ID, logged, ringDist, rng, withoutBuilding } from "./ring.ts";
import type { Block, GameState, LogEntry } from "./types.ts";

/** How rich the core is: the class's factor (a volcanic world 1.6, a barren one 0.6), else its body's (a moon 0.5, rings and
 *  belts none). A richer core holds more heat a block and its taps give more. */
export function coreRichness(s: Pick<GameState, "planetClass">): number {
  return CORE.classMult[s.planetClass] ?? CORE.bodyMult[CLASS_BY_ID[s.planetClass]?.body ?? "planet"] ?? 1;
}
/** Heat a full core holds: blocks x CORE.perBlock x its richness. Ring habitats and belts have none. */
export function coreMax(s: Pick<GameState, "planetClass" | "blocks">): number {
  return Math.round(s.blocks.length * CORE.perBlock * coreRichness(s));
}
/** Heat left (an untouched core is full). */
export const coreLeft = (s: Pick<GameState, "planetClass" | "blocks" | "core">) => {
  const max = coreMax(s);
  return Math.max(0, Math.min(max, s.core ?? max));
};
/** Heat left as a share of a full core (0 with no core at all). */
export const heatOf = (s: Pick<GameState, "planetClass" | "blocks" | "core">) => { const max = coreMax(s); return max ? coreLeft(s) / max : 0; };
/** Heat a tap runs at full output down to (lower with Heat Exchangers). */
export const fadeOf = (techs: readonly string[] = []) => (techs.includes(CORE.exchangers.tech) ? CORE.exchangers.fadeBelow : CORE.fadeBelow);
/** How hard a tap runs: it goes with the core. A full core surges (x CORE.surge), easing to x1 at fadeOf(techs), then
 *  falling to nothing; all of it times the core's richness. */
export const tapFactor = (heat: number, techs: readonly string[] = [], rich = 1) => {
  const f = fadeOf(techs), h = Math.max(0, Math.min(1, heat));
  return Math.round(rich * (h >= f ? 1 + (CORE.surge - 1) * ((h - f) / (1 - f)) : h / f) * 100) / 100;
};
/** Does this block have a Core Tap on it? */
export const isTap = (b: Block) => buildingsOn(b).some((id) => BUILDING_BY_ID[id]?.core);
/** Heat a month kneaded back in (a tidal moon). */
export const coreRegen = (s: Pick<GameState, "planetClass">) => CORE.regen[s.planetClass] ?? 0;
/** Chance of a quake this month with this many lit taps at this heat. */
export const quakeChance = (taps: number, heat: number) =>
  !taps || heat <= 0 || heat >= CORE.quakeBelow ? 0 : Math.min(CORE.quakeMax, CORE.quake * taps * (1 - heat / CORE.quakeBelow));
/** The core's state in a word, for the panel and the AI. */
export const coreStage = (heat: number): "hot" | "cooling" | "cold" => (heat <= 0 ? "cold" : heat < CORE.fadeBelow ? "cooling" : "hot");

/** One month of the core for a colony: its lit taps (not dark, not someone else's) draw heat, a tidal moon gets some back,
 *  a cooling core may quake (a building near a tap collapses), and a dead one turns volcanoes and vents to cold rock.
 *  Returns the colony unchanged when nothing happened. `dark`: blocks with no power this month. */
export function coreMonth(s: GameState, dark: ReadonlySet<number> = new Set()): GameState {
  const max = coreMax(s);
  if (!max || s.phase !== "colony") return s;
  const was = coreLeft(s), n = s.blocks.length;
  const taps = s.blocks.map((_, i) => i).filter((i) => !s.blocks[i].holder && !dark.has(i) && isTap(s.blocks[i]));
  const drain = was > 0 ? Math.min(was, taps.length * CORE.tapDrain) : 0;
  const core = Math.round(Math.min(max, Math.max(0, was - drain + coreRegen(s))) * 100) / 100;
  let blocks = s.blocks;
  const log: LogEntry[] = [], t = s.tick;
  // a cooling core settles under the bores: a building near a tap collapses now and then
  const heat = was / max, chance = quakeChance(taps.length, heat);
  if (chance > 0) {
    const r = rng(s.seed * 4813 + t * 7 + 1);
    if (r() < chance) {
      const near = blocks.map((_, i) => i).filter((i) => {
        const b = blocks[i];
        return b.owned && !b.holder && buildingsOn(b).some((id) => !BUILDING_BY_ID[id]?.core) && taps.some((k) => ringDist(n, i, k) <= CORE.quakeReach);
      });
      if (near.length) {
        const i = near[Math.floor(r() * near.length)], b = blocks[i];
        const lost = [...buildingsOn(b)].reverse().find((id) => !BUILDING_BY_ID[id]?.core)!;
        const next: Block = withoutBuilding(b, lost);
        blocks = blocks.map((x, k) => (k === i ? next : x));
        // the ground shook: the block and the land beside it take damage (damage.ts)
        let shook: GameState = { ...s, blocks };
        for (const k of [i, (i + 1) % n, (i + n - 1) % n]) shook = wound(shook, k, k === i ? DAMAGE.quake : DAMAGE.quakeNear).s;
        blocks = shook.blocks;
        log.push({ tick: t, at: { block: i }, text: `Quake! The cooling core shifted under block ${i + 1}: its ${BUILDING_BY_ID[lost].name} collapsed`, kind: "bad" });
      }
    }
  }
  // a dead core: volcanoes go extinct and vents go cold (also on land that went cold while someone else drew it down)
  const extinct = core <= 0 && blocks.some((b) => CORE.dead[b.terrain]);
  if (extinct) blocks = blocks.map((b) => (CORE.dead[b.terrain] ? { ...b, terrain: CORE.dead[b.terrain] } : b));
  if (was > 0 && core <= 0) log.push({ tick: t, text: `The planet's core went cold: ${extinct ? "its volcanoes are extinct, its vents quiet, and " : ""}the Core Taps have nothing left to draw`, kind: "bad" });
  else if (extinct) log.push({ tick: t, text: "The planet's core is cold: its volcanoes and vents died down", kind: "info" });
  else if (heat >= CORE.quakeBelow && core / max < CORE.quakeBelow)
    log.push({ tick: t, text: `The core is cooling: ${fadeOf(s.techs) < CORE.quakeBelow ? "the Heat Exchangers keep the Core Taps at full for now, but" : "Core Taps give less from now on, and"} the ground grows restless`, kind: "bad" });
  else if (fadeOf(s.techs) < CORE.quakeBelow && heat >= fadeOf(s.techs) && core / max < fadeOf(s.techs))
    log.push({ tick: t, text: "The core is down to its last heat: Core Taps give less from now on", kind: "bad" });
  const coreDrain = drain || undefined;
  if (core === s.core && blocks === s.blocks && coreDrain === s.coreDrain && !log.length) return s;
  return logged({ ...s, blocks, core, coreDrain }, ...log);
}

/** Keep one shared core across every view of a ring: what was there at the start of the month, less what every view's
 *  taps drew. Each view ticked from the same heat (and added the same regen), so core + its own drain is that start. */
export function sharedCore(states: GameState[]): number | undefined {
  if (states.every((s) => s.core === undefined)) return undefined;
  const max = coreMax(states[0]);
  const start = Math.min(...states.map((s) => (s.core ?? max) + (s.coreDrain ?? 0)));
  const drawn = states.reduce((t, s) => t + (s.coreDrain ?? 0), 0);
  return Math.round(Math.max(0, Math.min(max, start - drawn)) * 100) / 100;
}
