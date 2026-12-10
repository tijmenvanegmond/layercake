// Seeded star-system generator: a star, then 4-7 bodies outward. Temperature (distance vs the star's
// luminosity) decides each rocky planet's zone and so its class; past the frost line most bodies are gas giants.
// Pure like the engine: same seed, same system.
import { PLANET_CLASSES, STARS, SYSTEM } from "./data.ts";
import { evenSize, pickWeighted, rng } from "./engine.ts";
import type { StarSystem, SystemPlanet, Zone } from "./types.ts";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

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
    const classes = PLANET_CLASSES.filter((c) => c.zone === zone);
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
    const temperate = PLANET_CLASSES.filter((c) => c.zone === "temperate");
    Object.assign(pick, { kind: "rocky", zone: "temperate", planetClass: temperate[Math.floor(r() * temperate.length)].id, size: evenSize(SYSTEM.homeSize.min + Math.floor(r() * (SYSTEM.homeSize.max - SYSTEM.homeSize.min + 1))), orbit: Math.round(mid * 100) / 100 });
    planets.sort((a, b) => a.orbit - b.orbit);
    planets.forEach((p, k) => { p.name = `${name} ${ROMAN[k]}`; });
  }
  return { seed, name, star: star.id, planets };
}
