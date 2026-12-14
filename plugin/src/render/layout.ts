import type { SBGraph } from "../data/graph";

/** Deterministic PRNG so layouts don't jump between rebuilds. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Points spread evenly on a sphere (Fibonacci). */
export function fibSphere(i: number, n: number, r: number): [number, number, number] {
  if (n <= 1) return [0, 0, 0];
  const y = 1 - (i / (n - 1)) * 2;
  const rad = Math.sqrt(1 - y * y);
  const th = Math.PI * (3 - Math.sqrt(5)) * i;
  return [Math.cos(th) * rad * r, y * r, Math.sin(th) * rad * r];
}

/**
 * Notes start around their area's centre on a sphere, then relax with link springs
 * and local repulsion. `forceSim` runs it a tick at a time so it can be spread over
 * idle frames; `forceLayout` runs it to the end.
 */
export function forceLayout(g: SBGraph, radius = 120): Float32Array<ArrayBuffer> {
  const sim = forceSim(g, radius);
  while (!sim.step()) { /* run to the end */ }
  return sim.pos;
}

export interface ForceSim {
  pos: Float32Array<ArrayBuffer>;
  /** one tick; true once finished (positions then recentred) */
  step(): boolean;
}

export function forceSim(g: SBGraph, radius = 120): ForceSim {
  const n = g.nodes.length;
  const pos = new Float32Array(n * 3);
  if (!n) return { pos, step: () => true };

  const folders = g.stats.areas.map((f) => f.name);
  const centre = new Map<string, [number, number, number]>();
  folders.forEach((f, i) => centre.set(f, fibSphere(i, folders.length, radius)));

  for (const node of g.nodes) {
    const r = rng(hash(node.id));
    const c = centre.get(node.area) ?? [0, 0, 0];
    const spread = radius * 0.35;
    pos[node.index * 3] = c[0] + (r() - 0.5) * spread;
    pos[node.index * 3 + 1] = c[1] + (r() - 0.5) * spread;
    pos[node.index * 3 + 2] = c[2] + (r() - 0.5) * spread;
  }

  const ticks = Math.max(20, Math.min(250, Math.floor(4e7 / (n * n + 1))));
  const vel = new Float32Array(n * 3);
  const ideal = radius * 0.25;
  const cell = ideal * 3, cut2 = cell * cell;
  const key = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  const cx = new Int32Array(n), cy = new Int32Array(n), cz = new Int32Array(n);
  let t = 0;

  const tick = () => {
    const alpha = 1 - t / ticks;
    // repulsion between notes closer than 3 × ideal; a grid of that cell size finds
    // exactly those pairs without testing every pair
    const grid = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      cx[i] = Math.floor(pos[i * 3] / cell); cy[i] = Math.floor(pos[i * 3 + 1] / cell); cz[i] = Math.floor(pos[i * 3 + 2] / cell);
      const k = key(cx[i], cy[i], cz[i]);
      const list = grid.get(k);
      if (list) list.push(i);
      else grid.set(k, [i]);
    }
    for (let i = 0; i < n; i++) {
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
        const list = grid.get(key(cx[i] + ox, cy[i] + oy, cz[i] + oz));
        if (!list) continue;
        for (const j of list) {
          if (j <= i) continue;
          const dx = pos[i * 3] - pos[j * 3];
          const dy = pos[i * 3 + 1] - pos[j * 3 + 1];
          const dz = pos[i * 3 + 2] - pos[j * 3 + 2];
          const d2 = dx * dx + dy * dy + dz * dz + 0.01;
          if (d2 > cut2) continue;
          const f = (ideal * ideal * 0.6) / d2 * alpha;
          vel[i * 3] += dx * f * 0.05; vel[i * 3 + 1] += dy * f * 0.05; vel[i * 3 + 2] += dz * f * 0.05;
          vel[j * 3] -= dx * f * 0.05; vel[j * 3 + 1] -= dy * f * 0.05; vel[j * 3 + 2] -= dz * f * 0.05;
        }
      }
    }
    // link springs
    for (const l of g.links) {
      const a = l.source * 3, b = l.target * 3;
      const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.001;
      const f = ((d - ideal) / d) * 0.04 * alpha;
      vel[a] += dx * f; vel[a + 1] += dy * f; vel[a + 2] += dz * f;
      vel[b] -= dx * f; vel[b + 1] -= dy * f; vel[b + 2] -= dz * f;
    }
    // pull toward the area centre
    for (const node of g.nodes) {
      const c = centre.get(node.area) ?? [0, 0, 0];
      const i = node.index * 3;
      vel[i] += (c[0] - pos[i]) * 0.01 * alpha;
      vel[i + 1] += (c[1] - pos[i + 1]) * 0.01 * alpha;
      vel[i + 2] += (c[2] - pos[i + 2]) * 0.01 * alpha;
    }
    for (let i = 0; i < n * 3; i++) {
      pos[i] += vel[i];
      vel[i] *= 0.6;
    }
  };

  const finish = () => {
    // recentre on the centroid so the camera orbits the middle of the graph
    let mx = 0, my = 0, mz = 0;
    for (let i = 0; i < n; i++) { mx += pos[i * 3]; my += pos[i * 3 + 1]; mz += pos[i * 3 + 2]; }
    mx /= n; my /= n; mz /= n;
    for (let i = 0; i < n; i++) { pos[i * 3] -= mx; pos[i * 3 + 1] -= my; pos[i * 3 + 2] -= mz; }
  };

  return {
    pos,
    step() {
      if (t >= ticks) return true;
      tick();
      t++;
      if (t >= ticks) { finish(); return true; }
      return false;
    },
  };
}
