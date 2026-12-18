// Seeded star-system generator: a star, then 4-7 bodies outward. Temperature (distance vs the star's
// luminosity) decides each rocky planet's zone and so its class; past the frost line most bodies are gas giants.
// Pure like the engine: same seed, same system.
import { withSun } from "./climate.ts";
import { BODIES, PLANET_CLASSES, STARS, SYSTEM } from "./data.ts";
import { evenSize, pickWeighted, rng } from "./engine.ts";
import type { StarSystem, SystemPlanet, Zone } from "./types.ts";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
/** Planet classes only (not moons, belts or ringworlds). */
const PLANETS = PLANET_CLASSES.filter((c) => !c.body);
const bodySize = (r: () => number, body: "moon" | "belt" | "ring") => { const { min, max } = BODIES[body].size; return evenSize(min + Math.floor(r() * (max - min + 1)), min, max); };

export function starName(r: () => number): string {
  const n = 2 + Math.floor(r() * 2);
  let s = "";
  for (let k = 0; k < n; k++) s += SYSTEM.syllables[Math.floor(r() * SYSTEM.syllables.length)];
  return s[0].toUpperCase() + s.slice(1);
}

export function zoneAt(orbit: number, luminosity: number): Zone {
  const d = orbit / Math.sqrt(luminosity);
  return d < SYSTEM.temperate[0] ? "hot" : d <= SYSTEM.temperate[1] ? "temperate" : "cold";
}

export function generateSystem(seed: number): StarSystem {
  const r = rng(seed * 31 + 17);
  const starId = pickWeighted(Object.fromEntries(STARS.map((s) => [s.id, s.weight])), r());
  const star = STARS.find((s) => s.id === starId)!;
  const name = starName(r);
  const scale = Math.sqrt(star.luminosity);
  const count = SYSTEM.planets.min + Math.floor(r() * (SYSTEM.planets.max - SYSTEM.planets.min + 1));
  const planets: SystemPlanet[] = [];
  // orbits roughly follow a doubling law, starting inside the temperate band
  let orbit = scale * (0.3 + r() * 0.25);
  for (let k = 0; k < count; k++) {
    const zone = zoneAt(orbit, star.luminosity);
    const gas = orbit / scale > SYSTEM.frostLine && r() < SYSTEM.gasChance;
    const classes = PLANETS.filter((c) => c.zone === zone);
    const planetClass = gas ? "gas" : classes[Math.floor(r() * classes.length)].id;
    const { min, max } = gas ? SYSTEM.gasSize : SYSTEM.rockySize;
    const size = evenSize(min + Math.floor(r() * (max - min + 1)));
    planets.push({ name: `${name} ${ROMAN[k]}`, orbit: Math.round(orbit * 100) / 100, zone, kind: gas ? "gas" : "rocky", planetClass, size, seed: Math.floor(r() * 1e9) });
    orbit *= 1.45 + r() * 0.6;
  }
  // every system has somewhere decent to land: make the rocky planet nearest the band's middle temperate
  if (!planets.some((p) => p.kind === "rocky" && p.zone === "temperate")) {
    const mid = scale * (SYSTEM.temperate[0] + SYSTEM.temperate[1]) / 2;
    const rocky = planets.filter((p) => p.kind === "rocky");
    const pick = (rocky.length ? rocky : planets).reduce((a, b) => (Math.abs(a.orbit - mid) <= Math.abs(b.orbit - mid) ? a : b));
    const temperate = PLANETS.filter((c) => c.zone === "temperate");
    Object.assign(pick, { kind: "rocky", zone: "temperate", planetClass: temperate[Math.floor(r() * temperate.length)].id, size: evenSize(SYSTEM.homeSize.min + Math.floor(r() * (SYSTEM.homeSize.max - SYSTEM.homeSize.min + 1))), orbit: Math.round(mid * 100) / 100 });
    planets.sort((a, b) => a.orbit - b.orbit);
    planets.forEach((p, k) => { p.name = `${name} ${ROMAN[k]}`; });
  }
  // each body's sunlight sets its temperature (climate.ts)
  return withSun({ seed, name, star: star.id, planets: [...planets, ...extraBodies(seed, name, planets)] });
}

/** Moons and an asteroid belt, from their own random stream and listed after the planets, so the planets (and their
 *  indices, which colonies and saves use) stay exactly what the seed always gave. */
export function extraBodies(seed: number, name: string, planets: SystemPlanet[]): SystemPlanet[] {
  const r = rng(seed * 53 + 29), out: SystemPlanet[] = [];
  planets.forEach((p, k) => {
    const odds = p.kind === "gas" ? SYSTEM.moons.gas : p.size >= SYSTEM.moons.rockyMin ? [SYSTEM.moons.rocky] : [];
    let m = 0;
    for (const chance of odds) {
      if (r() >= chance) break;
      // giants knead their moons: tidal moons round gas giants, ice further out, bare rock elsewhere
      const x = r(), planetClass = p.kind === "gas" ? (x < 0.4 ? "lava_moon" : x < 0.75 ? "ice_moon" : "rock_moon") : p.zone === "cold" && x < 0.5 ? "ice_moon" : "rock_moon";
      out.push({ name: `${p.name} ${"abc"[m++]}`, orbit: p.orbit, zone: p.zone, kind: "moon", planetClass, size: bodySize(r, "moon"), seed: Math.floor(r() * 1e9), parent: k });
    }
  });
  if (planets.length > 1 && r() < SYSTEM.beltChance) {
    // the belt fills the widest gap between neighbouring planets (by ratio of their orbits)
    let at = 0;
    for (let k = 1; k < planets.length - 1; k++) if (planets[k + 1].orbit / planets[k].orbit > planets[at + 1].orbit / planets[at].orbit) at = k;
    const orbit = Math.round(Math.sqrt(planets[at].orbit * planets[at + 1].orbit) * 100) / 100;
    out.push({ name: `${name} Belt`, orbit, zone: planets[at].zone, kind: "belt", planetClass: "asteroid", size: bodySize(r, "belt"), seed: Math.floor(r() * 1e9) });
  }
  return out;
}
