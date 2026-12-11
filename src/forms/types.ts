import type { SBGraph } from "../data/graph";
import { hash, rng } from "../render/layout";

export type Vec3 = [number, number, number];

export interface Anchor {
  key: string; // stable across forms, so labels can glide
  text: string;
  sub?: string;
  group: number; // -1 for neutral tags (e.g. spine dates)
  pos: Vec3;
}

export interface Layout {
  nodes: Float32Array; // n*3
  dust: Float32Array; // D*3
  anchors: Anchor[];
  /** brightness multiplier for dust; dense forms (Brain) need less */
  dustGain?: number;
  /** flat forms (Blocks, Timeline) turn to face the camera and sway instead of spinning */
  planar?: boolean;
  /** camera pitch (radians) this form is best seen from; the camera eases there on switch */
  pitch?: number;
}

/** Precomputed, form-independent facts every form can lean on. */
export interface FormCtx {
  g: SBGraph;
  n: number;
  groups: number; // number of areas
  groupSize: Int32Array; // per group
  idxInGroup: Int32Array; // node → order within its group (by date)
  rankInGroup: Float32Array; // node → 0..1 by date within its group
  dateNorm: Float32Array; // node → 0..1 across the whole vault
  /** Dust: D particles. owner = node; linkB ≥ 0 means it sits on link owner→linkB. */
  D: number;
  dustOwner: Int32Array;
  dustLinkB: Int32Array;
  dustRand: Float32Array; // D*6 uniforms in [0,1)
}

export interface Form {
  id: string;
  label: string;
  layout(c: FormCtx): Layout;
}

const MAX_DUST = 150_000;

export function makeCtx(g: SBGraph): FormCtx {
  const n = g.nodes.length;
  const groups = Math.max(1, g.stats.areas.length);
  const groupSize = new Int32Array(groups);
  for (const node of g.nodes) groupSize[node.group]++;

  const idxInGroup = new Int32Array(n);
  const rankInGroup = new Float32Array(n);
  const byGroup: number[][] = Array.from({ length: groups }, () => []);
  for (const node of g.nodes) byGroup[node.group].push(node.index);
  for (const list of byGroup) {
    list.sort((a, b) => g.nodes[a].created - g.nodes[b].created || a - b);
    list.forEach((ni, k) => {
      idxInGroup[ni] = k;
      rankInGroup[ni] = list.length > 1 ? k / (list.length - 1) : 0.5;
    });
  }
  const span = Math.max(1, g.stats.newest - g.stats.oldest);
  const dateNorm = new Float32Array(n);
  if (span < 86_400_000) {
    // everything made within a day: spread evenly by creation order instead
    const order = [...g.nodes].sort((a, b) => a.created - b.created || a.index - b.index);
    order.forEach((node, k) => (dateNorm[node.index] = n > 1 ? k / (n - 1) : 0.5));
  } else {
    for (const node of g.nodes) dateNorm[node.index] = (node.created - g.stats.oldest) / span;
  }

  // Dust budget: a cloud per note (bigger for hubs) + a sprinkle per link.
  const perNode = g.nodes.map((nd) => 140 + Math.min(nd.degree, 20) * 24);
  const perLink = 24;
  const raw = perNode.reduce((a, b) => a + b, 0) + g.links.length * perLink;
  const scale = raw > MAX_DUST ? MAX_DUST / raw : 1;
  const counts = perNode.map((c) => Math.max(8, Math.round(c * scale)));
  const linkCount = Math.max(4, Math.round(perLink * scale));
  const D = counts.reduce((a, b) => a + b, 0) + g.links.length * linkCount;

  const dustOwner = new Int32Array(D);
  const dustLinkB = new Int32Array(D).fill(-1);
  const dustRand = new Float32Array(D * 6);
  let k = 0;
  g.nodes.forEach((node, i) => {
    const r = rng(hash(node.id) ^ 0x9e3779b9);
    for (let j = 0; j < counts[i]; j++, k++) {
      dustOwner[k] = i;
      for (let q = 0; q < 6; q++) dustRand[k * 6 + q] = r();
    }
  });
  for (const l of g.links) {
    const r = rng((l.source * 73856093) ^ (l.target * 19349663));
    for (let j = 0; j < linkCount; j++, k++) {
      dustOwner[k] = l.source;
      dustLinkB[k] = l.target;
      for (let q = 0; q < 6; q++) dustRand[k * 6 + q] = r();
    }
  }
  return { g, n, groups, groupSize, idxInGroup, rankInGroup, dateNorm, D, dustOwner, dustLinkB, dustRand };
}

// Box–Muller through lookup tables: dust runs this ~450k times per layout, and
// 4,096 steps per uniform is far finer than anything visible.
const LUT = 4096;
const RAD = Float32Array.from({ length: LUT }, (_, i) => Math.sqrt(-2 * Math.log((i + 0.5) / LUT)));
const COS = Float32Array.from({ length: LUT }, (_, i) => Math.cos((2 * Math.PI * (i + 0.5)) / LUT));

/** Standard normal from two uniforms in [0, 1). */
export function gauss(u1: number, u2: number): number {
  return RAD[((u1 * LUT) | 0) & (LUT - 1)] * COS[((u2 * LUT) | 0) & (LUT - 1)];
}

/** Uniform direction on the unit sphere from two uniforms. */
export function sphereDir(u1: number, u2: number): Vec3 {
  const z = 1 - 2 * u1;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  const t = 2 * Math.PI * u2;
  return [r * Math.cos(t), z, r * Math.sin(t)];
}

/**
 * Fills the dust buffer. Link dust always strings between its two notes;
 * note dust is placed by the form's `body` function.
 */
export function fillDust(
  c: FormCtx,
  nodes: Float32Array,
  body: (owner: number, u: Float32Array, o: number, out: Vec3) => void,
  linkJitter = 1.5
): Float32Array {
  const out = new Float32Array(c.D * 3);
  const p: Vec3 = [0, 0, 0];
  for (let i = 0; i < c.D; i++) {
    const a = c.dustOwner[i];
    const b = c.dustLinkB[i];
    const o = i * 6;
    const u = c.dustRand;
    if (b >= 0) {
      const t = u[o];
      for (let q = 0; q < 3; q++) {
        out[i * 3 + q] =
          nodes[a * 3 + q] + (nodes[b * 3 + q] - nodes[a * 3 + q]) * t +
          gauss(u[o + 1 + q], u[o + ((q + 4) % 6)]) * linkJitter;
      }
    } else {
      body(a, u, o, p);
      out[i * 3] = p[0];
      out[i * 3 + 1] = p[1];
      out[i * 3 + 2] = p[2];
    }
  }
  return out;
}

/** Group anchors at the mean of each group's notes, lifted by `lift`. */
export function centroidAnchors(c: FormCtx, nodes: Float32Array, lift = 14): Anchor[] {
  const sum = Array.from({ length: c.groups }, () => [0, 0, 0, 0]);
  for (const node of c.g.nodes) {
    const s = sum[node.group];
    s[0] += nodes[node.index * 3];
    s[1] += nodes[node.index * 3 + 1];
    s[2] += nodes[node.index * 3 + 2];
    s[3]++;
  }
  return c.g.stats.areas.map((a, gi) => {
    const s = sum[gi];
    const k = Math.max(1, s[3]);
    return {
      key: `g:${a.name}`,
      text: a.name,
      sub: String(a.count),
      group: gi,
      pos: [s[0] / k, s[1] / k + lift, s[2] / k] as Vec3,
    };
  });
}
