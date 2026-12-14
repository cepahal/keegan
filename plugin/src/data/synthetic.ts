import { assembleGraph, SBGraph, RawNote } from "./graph";

/**
 * A made-up vault for scale testing, built in memory (nothing is written to disk).
 * Areas have long-tail sizes, notes span three years, and most links stay inside an area
 * with a few hubs, like a real vault.
 */
export function syntheticGraph(n = 2000, linkTarget = n * 3): SBGraph {
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const AREAS = 30;
  const weights = Array.from({ length: AREAS }, (_, i) => 1 / (i + 1) ** 0.9);
  const wsum = weights.reduce((a, b) => a + b, 0);
  const pickArea = () => {
    let r = rnd() * wsum;
    for (let i = 0; i < AREAS; i++) if ((r -= weights[i]) <= 0) return i;
    return AREAS - 1;
  };
  const start = Date.UTC(2023, 0, 1), span = 3 * 365 * 86_400_000;
  const notes: RawNote[] = [];
  const areaOf: number[] = [];
  const byArea: number[][] = Array.from({ length: AREAS }, () => []);
  for (let i = 0; i < n; i++) {
    const a = pickArea();
    const created = start + Math.pow(rnd(), 0.8) * span;
    notes.push({
      id: `Area ${a + 1}/Note ${i + 1}.md`,
      title: `Note ${i + 1}`,
      folder: `Area ${a + 1}`,
      area: `Area ${a + 1}`,
      created,
      modified: created + rnd() * 30 * 86_400_000,
    });
    areaOf.push(a);
    byArea[a].push(i);
  }
  const pairs: [number, number][] = [];
  const hubs = Array.from({ length: 40 }, () => Math.floor(rnd() * n));
  while (pairs.length < linkTarget) {
    const s = Math.floor(rnd() * n);
    const r = rnd();
    let t: number;
    if (r < 0.7) {
      const same = byArea[areaOf[s]];
      t = same[Math.floor(rnd() * same.length)];
    } else if (r < 0.85) t = hubs[Math.floor(rnd() * hubs.length)];
    else t = Math.floor(rnd() * n);
    if (t !== s) pairs.push([s, t]);
  }
  return assembleGraph(notes, pairs, "preview");
}
