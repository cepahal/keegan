import { monthLabel } from "../data/graph";
import { fibSphere, forceSim, ForceSim, hash } from "../render/layout";
import {
  Anchor, Form, FormCtx, Layout, Vec3,
  centroidAnchors, fillDust, gauss, sphereDir,
} from "./types";

const h01 = (s: string) => (hash(s) % 10000) / 10000;

// ---------------------------------------------------------------- Clusters
// The force simulation is the slow part and depends only on notes, areas and links,
// so it is kept across rebuilds (an edit that changes none of those reuses it).
let force: { key: string; sim: ForceSim; done: boolean } | null = null;
function forceKey(c: FormCtx): string {
  let h = 2166136261;
  const mix = (v: number) => (h = Math.imul(h ^ v, 16777619));
  for (const n of c.g.nodes) { mix(hash(n.id)); mix(n.group); }
  for (const l of c.g.links) { mix(l.source); mix(l.target); }
  return `${c.g.nodes.length}|${c.g.links.length}|${h >>> 0}`;
}
function forceFor(c: FormCtx) {
  const key = forceKey(c);
  if (force?.key !== key) force = { key, sim: forceSim(c.g), done: false };
  return force;
}

/**
 * Advance the Clusters simulation for up to `budgetMs`, so it is ready before anyone
 * asks for it. Returns true once it is finished.
 */
export function warmClusters(c: FormCtx, budgetMs: number): boolean {
  const f = forceFor(c);
  const end = performance.now() + budgetMs;
  while (!f.done && performance.now() < end) f.done = f.sim.step();
  return f.done;
}

const clusters: Form = {
  id: "clusters",
  label: "Clusters",
  layout(c) {
    const f = forceFor(c);
    while (!f.done) f.done = f.sim.step();
    const nodes = f.sim.pos;
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      const s = 9 + Math.sqrt(c.g.nodes[o].degree) * 4;
      out[0] = nodes[o * 3] + gauss(u[k], u[k + 1]) * s;
      out[1] = nodes[o * 3 + 1] + gauss(u[k + 2], u[k + 3]) * s;
      out[2] = nodes[o * 3 + 2] + gauss(u[k + 4], u[k + 5]) * s;
    });
    return { nodes, dust, anchors: centroidAnchors(c, nodes, 24) };
  },
};

// ---------------------------------------------------------------- Orbs
const orbs: Form = {
  id: "orbs",
  label: "Orbs",
  layout(c) {
    const rad = Array.from(c.groupSize, (k) => 16 + 10 * Math.sqrt(k));
    const centre: Vec3[] = [];
    for (let gi = 0; gi < c.groups; gi++) {
      if (gi === 0) { centre.push([0, 0, 0]); continue; }
      const ang = gi * 2.39996;
      const zj = (h01(`orb${gi}`) - 0.5) * rad[gi] * 0.8;
      for (let d = 0; ; d += 2) {
        const p: Vec3 = [Math.cos(ang) * d, Math.sin(ang) * d * 0.75, zj];
        const ok = centre.every((q, j) =>
          Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) >= (rad[gi] + rad[j]) * 0.82);
        if (ok) { centre.push(p); break; }
      }
    }
    recentre(centre);
    const nodes = new Float32Array(c.n * 3);
    for (const nd of c.g.nodes) {
      const [x, y, z] = fibSphere(c.idxInGroup[nd.index], Math.max(2, c.groupSize[nd.group]), rad[nd.group]);
      const ce = centre[nd.group];
      nodes.set([ce[0] + x, ce[1] + y, ce[2] + z], nd.index * 3);
    }
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      const gi = c.g.nodes[o].group;
      const d = sphereDir(u[k], u[k + 1]);
      let r = rad[gi] * (1 + gauss(u[k + 2], u[k + 3]) * 0.012);
      if (u[k + 4] < 0.08) r *= Math.cbrt(u[k + 5]); // a faint core
      const ce = centre[gi];
      out[0] = ce[0] + d[0] * r; out[1] = ce[1] + d[1] * r; out[2] = ce[2] + d[2] * r;
    }, 2);
    const anchors: Anchor[] = c.g.stats.areas.map((a, gi) => ({
      key: `g:${a.name}`, text: a.name, sub: String(a.count), group: gi,
      pos: [centre[gi][0] - rad[gi] * 0.45, centre[gi][1] + rad[gi] * 0.95, centre[gi][2]],
    }));
    return { nodes, dust, anchors };
  },
};

// ---------------------------------------------------------------- Radial
function basis(d: Vec3): [Vec3, Vec3] {
  const up: Vec3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const a = norm(cross(d, up));
  return [a, cross(d, a)];
}
const radial: Form = {
  id: "radial",
  label: "Radial",
  layout(c) {
    const dirs: Vec3[] = Array.from({ length: c.groups }, (_, gi) => {
      if (c.groups === 1) return [0, 1, 0];
      const p = fibSphere(gi, c.groups, 1);
      return norm(p);
    });
    const len = Array.from(c.groupSize, (k) => 70 + 22 * Math.sqrt(k));
    const nodes = new Float32Array(c.n * 3);
    for (const nd of c.g.nodes) {
      const d = dirs[nd.group];
      const [a, b] = basis(d);
      const t = 22 + c.rankInGroup[nd.index] * len[nd.group];
      const j1 = (h01(nd.id) - 0.5) * 10 * (t / 120);
      const j2 = (h01(nd.id + "#") - 0.5) * 10 * (t / 120);
      for (let q = 0; q < 3; q++) nodes[nd.index * 3 + q] = d[q] * t + a[q] * j1 + b[q] * j2;
    }
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      if (u[k] < 0.28) { // bright core
        const s = 13;
        out[0] = gauss(u[k + 1], u[k + 2]) * s;
        out[1] = gauss(u[k + 3], u[k + 4]) * s;
        out[2] = gauss(u[k + 5], u[k + 1]) * s;
        return;
      }
      const gi = c.g.nodes[o].group;
      const d = dirs[gi];
      const [a, b] = basis(d);
      const reach = Math.hypot(nodes[o * 3], nodes[o * 3 + 1], nodes[o * 3 + 2]) * 1.08;
      const t = Math.pow(u[k + 1], 0.7) * reach;
      const w = 2 + t * 0.05;
      const j1 = gauss(u[k + 2], u[k + 3]) * w, j2 = gauss(u[k + 4], u[k + 5]) * w;
      for (let q = 0; q < 3; q++) out[q] = d[q] * t + a[q] * j1 + b[q] * j2;
    }, 1.2);
    const anchors: Anchor[] = c.g.stats.areas.map((ar, gi) => {
      const r = 22 + len[gi] + 16;
      return { key: `g:${ar.name}`, text: ar.name, sub: String(ar.count), group: gi,
        pos: [dirs[gi][0] * r, dirs[gi][1] * r, dirs[gi][2] * r] };
    });
    return { nodes, dust, anchors };
  },
};

// ---------------------------------------------------------------- Galaxy
const TILT = 0.32;
function tilt(x: number, y: number, z: number, out: Vec3 | Float32Array, o = 0) {
  const c = Math.cos(TILT), s = Math.sin(TILT);
  out[o] = x; out[o + 1] = y * c - z * s; out[o + 2] = y * s + z * c;
}
const galaxy: Form = {
  id: "galaxy",
  label: "Galaxy",
  layout(c) {
    const arm = (gi: number) => (2 * Math.PI * gi) / c.groups;
    const twist = 0.026;
    const nodes = new Float32Array(c.n * 3);
    for (const nd of c.g.nodes) {
      const f = (c.idxInGroup[nd.index] + 0.5) / c.groupSize[nd.group];
      const r = 22 + f * 160;
      const th = arm(nd.group) + r * twist + (h01(nd.id) - 0.5) * 0.35;
      tilt(Math.cos(th) * r, (h01(nd.id + "y") - 0.5) * 6, Math.sin(th) * r, nodes, nd.index * 3);
    }
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      if (u[k] < 0.22) { // bulge
        tilt(gauss(u[k + 1], u[k + 2]) * 16, gauss(u[k + 3], u[k + 4]) * 7, gauss(u[k + 5], u[k + 1]) * 16, out);
        return;
      }
      const r = Math.min(230, -Math.log(Math.max(u[k + 1], 1e-4)) * 55 + 8);
      const th = arm(c.g.nodes[o].group) + r * twist + gauss(u[k + 2], u[k + 3]) * 0.32;
      const y = gauss(u[k + 4], u[k + 5]) * (0.6 + 3 * (1 - r / 240));
      tilt(Math.cos(th) * r, y, Math.sin(th) * r, out);
    });
    return { nodes, dust, anchors: centroidAnchors(c, nodes, 12), dustGain: 0.85 };
  },
};

// ---------------------------------------------------------------- Brain (+ spine timeline)
const BRAIN_Y = 55, SPINE_TOP = 8, SPINE_LEN = 140;
function cortex(v: number, th: number, wob: number, out: Vec3 | Float32Array, o = 0) {
  // v ∈ [0,1): first half = left hemisphere, second half = right.
  const left = v < 0.5;
  const w = left ? v * 2 : (v - 0.5) * 2;
  // azimuth sweeps the outer face of the hemisphere, back → top → front
  const phi = left ? Math.PI * (0.55 + w * 0.9) : Math.PI * (-0.45 + w * 0.9);
  const wr = 1 + 0.045 * Math.sin(7 * th + 3 * phi) * Math.sin(9 * phi) + wob;
  const sx = Math.sin(th) * Math.cos(phi), sy = Math.cos(th), sz = Math.sin(th) * Math.sin(phi);
  out[o] = (left ? -26 : 26) + sx * 34 * wr;
  out[o + 1] = BRAIN_Y + sy * 44 * wr;
  out[o + 2] = sz * 62 * wr;
}
const brain: Form = {
  id: "brain",
  label: "Brain",
  layout(c) {
    const total = Math.max(1, c.n);
    const start = new Float32Array(c.groups);
    let acc = 0;
    for (let gi = 0; gi < c.groups; gi++) { start[gi] = acc; acc += c.groupSize[gi] / total; }
    const span = (gi: number) => c.groupSize[gi] / total;
    const nodes = new Float32Array(c.n * 3);
    for (const nd of c.g.nodes) {
      const v = start[nd.group] + ((c.idxInGroup[nd.index] + 0.5) / c.groupSize[nd.group]) * span(nd.group);
      const th = Math.PI * (0.18 + h01(nd.id) * 0.5);
      cortex(v, th, 0.02, nodes, nd.index * 3);
    }
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      const gi = c.g.nodes[o].group;
      if (u[k] < 0.3) { // spine: newest at the top
        const t = Math.min(1, Math.max(0, 1 - c.dateNorm[o] + gauss(u[k + 1], u[k + 2]) * 0.04));
        const rr = 12 * (1 - 0.6 * t) * Math.sqrt(u[k + 3]);
        const a = 2 * Math.PI * u[k + 4];
        out[0] = Math.cos(a) * rr;
        out[1] = SPINE_TOP - t * SPINE_LEN;
        out[2] = 6 + Math.sin(a) * rr;
        return;
      }
      const v = start[gi] + u[k + 1] * span(gi);
      const th = Math.PI * (0.1 + u[k + 2] * 0.72);
      cortex(v, th, gauss(u[k + 3], u[k + 4]) * 0.012, out);
    }, 1.2);
    const anchors: Anchor[] = c.g.stats.areas.map((ar, gi) => {
      const p: Vec3 = [0, 0, 0];
      cortex(start[gi] + span(gi) / 2, Math.PI * 0.32, 0.22, p);
      return { key: `g:${ar.name}`, text: ar.name, sub: String(ar.count), group: gi, pos: p };
    });
    anchors.push(
      { key: "t:newest", text: `${monthLabel(c.g.stats.newest)} · newest`, group: -1, pos: [-34, SPINE_TOP - 4, 6] },
      { key: "t:oldest", text: `${monthLabel(c.g.stats.oldest)} · oldest`, group: -1, pos: [16, SPINE_TOP - SPINE_LEN - 6, 6] },
    );
    return { nodes, dust, anchors, dustGain: 0.6 };
  },
};

// ---------------------------------------------------------------- Blocks
const blocks: Form = {
  id: "blocks",
  label: "Blocks",
  layout(c) {
    const side = Array.from(c.groupSize, (k) => 24 + 12 * Math.sqrt(k));
    const gap = 16;
    const area = side.reduce((a, s) => a + (s + gap) ** 2, 0);
    const maxW = Math.max(side[0] ?? 0, Math.sqrt(area) * 1.5);
    const tl: [number, number][] = [];
    let x = 0, y = 0, rowH = 0;
    side.forEach((s) => {
      if (x > 0 && x + s > maxW) { x = 0; y -= rowH + gap; rowH = 0; }
      tl.push([x, y]);
      x += s + gap;
      rowH = Math.max(rowH, s);
    });
    // centre the arrangement
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    tl.forEach(([tx, ty], gi) => {
      minX = Math.min(minX, tx); maxX = Math.max(maxX, tx + side[gi]);
      maxY = Math.max(maxY, ty); minY = Math.min(minY, ty - side[gi]);
    });
    const ox = (minX + maxX) / 2, oy = (minY + maxY) / 2;
    tl.forEach((p) => { p[0] -= ox; p[1] -= oy; });

    const nodes = new Float32Array(c.n * 3);
    for (const nd of c.g.nodes) {
      const s = side[nd.group];
      const k = Math.ceil(Math.sqrt(c.groupSize[nd.group]));
      const i = c.idxInGroup[nd.index];
      const cell = s / k;
      nodes.set([tl[nd.group][0] + ((i % k) + 0.5) * cell, tl[nd.group][1] - (Math.floor(i / k) + 0.5) * cell, 0], nd.index * 3);
    }
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      const gi = c.g.nodes[o].group;
      const s = side[gi], step = 3;
      out[0] = tl[gi][0] + Math.round((u[k] * s) / step) * step + gauss(u[k + 2], u[k + 3]) * 0.25;
      out[1] = tl[gi][1] - Math.round((u[k + 1] * s) / step) * step + gauss(u[k + 4], u[k + 5]) * 0.25;
      out[2] = gauss(u[k + 3], u[k + 5]) * 1.2;
    }, 0.8);
    const anchors: Anchor[] = c.g.stats.areas.map((ar, gi) => ({
      key: `g:${ar.name}`, text: ar.name, sub: String(ar.count), group: gi,
      pos: [tl[gi][0] + side[gi] * 0.3, tl[gi][1] + 8, 0],
    }));
    return { nodes, dust, anchors, planar: true, dustGain: 0.8 };
  },
};

// ---------------------------------------------------------------- Timeline
function timeX(c: FormCtx, i: number): number {
  const flat = c.g.stats.newest - c.g.stats.oldest < 86_400_000;
  const t = flat ? (c.n > 1 ? i / (c.n - 1) : 0.5) : c.dateNorm[i];
  return -180 + t * 360;
}
const timeline: Form = {
  id: "timeline",
  label: "Timeline",
  layout(c) {
    const lane = (gi: number) => ((c.groups - 1) / 2 - gi) * 24;
    const nodes = new Float32Array(c.n * 3);
    for (const nd of c.g.nodes) {
      nodes.set([timeX(c, nd.index), lane(nd.group) + (h01(nd.id) - 0.5) * 6, (h01(nd.id + "z") - 0.5) * 8], nd.index * 3);
    }
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      out[0] = nodes[o * 3] + gauss(u[k], u[k + 1]) * 10;
      out[1] = lane(c.g.nodes[o].group) + gauss(u[k + 2], u[k + 3]) * 2.5;
      out[2] = gauss(u[k + 4], u[k + 5]) * 2.5;
    });
    const anchors: Anchor[] = c.g.stats.areas.map((ar, gi) => ({
      key: `g:${ar.name}`, text: ar.name, sub: String(ar.count), group: gi, pos: [-215, lane(gi), 0],
    }));
    anchors.push(
      { key: "t:oldest", text: monthLabel(c.g.stats.oldest), group: -1, pos: [-180, lane(c.groups - 1) - 22, 0] },
      { key: "t:newest", text: monthLabel(c.g.stats.newest), group: -1, pos: [180, lane(c.groups - 1) - 22, 0] },
    );
    return { nodes, dust, anchors, planar: true };
  },
};

// ---------------------------------------------------------------- Year
const year: Form = {
  id: "year",
  label: "Year",
  layout(c) {
    const minY = new Date(c.g.stats.oldest).getFullYear();
    // angle and radius per note, worked out once (dust asks for them ~150k times)
    const TH = new Float32Array(c.n), R = new Float32Array(c.n);
    for (const nd of c.g.nodes) {
      const d = new Date(nd.created);
      TH[nd.index] = ((d.getMonth() + (d.getDate() - 1) / 31) / 12) * 2 * Math.PI - Math.PI / 2;
      R[nd.index] = 80 + (d.getFullYear() - minY) * 40 + nd.group * 3;
    }
    const place = (i: number) => ({ th: TH[i], r: R[i] });
    const yOf = (gi: number) => (gi - (c.groups - 1) / 2) * 5;
    const nodes = new Float32Array(c.n * 3);
    for (const nd of c.g.nodes) {
      const { th, r } = place(nd.index);
      const j = (h01(nd.id) - 0.5) * 0.12;
      nodes.set([Math.cos(th + j) * r, yOf(nd.group), Math.sin(th + j) * r], nd.index * 3);
    }
    const dust = fillDust(c, nodes, (o, u, k, out) => {
      const th = TH[o], r = R[o];
      const t = th + gauss(u[k], u[k + 1]) * 0.07;
      const rr = r + gauss(u[k + 2], u[k + 3]) * 3;
      out[0] = Math.cos(t) * rr; out[1] = yOf(c.g.nodes[o].group) + gauss(u[k + 4], u[k + 5]) * 2; out[2] = Math.sin(t) * rr;
    });
    return { nodes, dust, anchors: centroidAnchors(c, nodes, 16) };
  },
};

export const FORMS: Form[] = [brain, clusters, timeline, blocks, orbs, year, radial, galaxy];

export function getForm(id: string): Form {
  return FORMS.find((f) => f.id === id) ?? orbs;
}

export function runForm(id: string, c: FormCtx): Layout {
  return getForm(id).layout(c);
}

// ---------------------------------------------------------------- vec helpers
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: Vec3 | number[]): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function recentre(ps: Vec3[]) {
  if (!ps.length) return;
  const m = [0, 0, 0];
  ps.forEach((p) => { m[0] += p[0]; m[1] += p[1]; m[2] += p[2]; });
  ps.forEach((p) => { p[0] -= m[0] / ps.length; p[1] -= m[1] / ps.length; p[2] -= m[2] / ps.length; });
}
