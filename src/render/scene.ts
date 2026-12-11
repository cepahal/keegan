import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { SBGraph } from "../data/graph";
import { makeCtx, FormCtx, Layout, Anchor } from "../forms/types";
import { runForm } from "../forms/forms";
import { getTheme, Theme } from "../themes";

export interface SceneCallbacks {
  onHover(index: number | null, x: number, y: number): void;
  onClick(index: number, evt: MouseEvent): void;
}

const MORPH_MS = 1200;
const COLOR_MS = 800;
const MAX_LABELS = 12;

const VERT = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aTo;
  attribute vec3 aCFrom;
  attribute vec3 aCTo;
  attribute float aSize;
  uniform float uMix;
  uniform float uCMix;
  uniform float uPixelRatio;
  uniform float uScale;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(mix(aFrom, aTo, uMix), 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (uScale / -mv.z);
    vColor = mix(aCFrom, aCTo, uCMix);
  }
`;

const FRAG = /* glsl */ `
  uniform float uIntensity;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.0, d);
    float a = core * core * uIntensity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

const LINE_VERT = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aTo;
  attribute vec3 aCFrom;
  attribute vec3 aCTo;
  uniform float uMix;
  uniform float uCMix;
  varying vec3 vColor;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(aFrom, aTo, uMix), 1.0);
    vColor = mix(aCFrom, aCTo, uCMix);
  }
`;

const LINE_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor * uOpacity, uOpacity);
  }
`;

function shared() {
  return {
    uMix: { value: 1 },
    uCMix: { value: 1 },
  };
}

function pointMaterial(u: ReturnType<typeof shared>, intensity: number, pr: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMix: u.uMix,
      uCMix: u.uCMix,
      uPixelRatio: { value: pr },
      uScale: { value: 300 },
      uIntensity: { value: intensity },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function vignette(stops: [string, string, string]): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(256, 230, 10, 256, 256, 380);
  g.addColorStop(0, stops[0]);
  g.addColorStop(0.45, stops[1]);
  g.addColorStop(1, stops[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** One tweened set of xyz + rgb buffers on a Points / LineSegments object. */
class Morph {
  from: THREE.BufferAttribute;
  to: THREE.BufferAttribute;
  cFrom: THREE.BufferAttribute;
  cTo: THREE.BufferAttribute;
  constructor(public geo: THREE.BufferGeometry, count: number) {
    this.from = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.to = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.cFrom = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.cTo = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    geo.setAttribute("aFrom", this.from);
    geo.setAttribute("aTo", this.to);
    geo.setAttribute("aCFrom", this.cFrom);
    geo.setAttribute("aCTo", this.cTo);
    geo.setAttribute("position", this.to); // three needs one; culling is off
  }
  /** Start a move: from = where things are now, to = target. */
  retarget(target: Float32Array, mix: number, snap: boolean) {
    const f = this.from.array as Float32Array, t = this.to.array as Float32Array;
    if (snap) f.set(target);
    else for (let i = 0; i < f.length; i++) f[i] += (t[i] - f[i]) * mix;
    t.set(target);
    this.from.needsUpdate = this.to.needsUpdate = true;
  }
  recolor(target: Float32Array, mix: number, snap: boolean) {
    const f = this.cFrom.array as Float32Array, t = this.cTo.array as Float32Array;
    if (snap) f.set(target);
    else for (let i = 0; i < f.length; i++) f[i] += (t[i] - f[i]) * mix;
    t.set(target);
    this.cFrom.needsUpdate = this.cTo.needsUpdate = true;
  }
}

export class BrainScene {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 1, 6000);
  private group = new THREE.Group();
  private u = shared();
  private nodes: THREE.Points | null = null;
  private dust: THREE.Points | null = null;
  private lines: THREE.LineSegments | null = null;
  private mNodes: Morph | null = null;
  private mDust: Morph | null = null;
  private mLines: Morph | null = null;
  private graph: SBGraph | null = null;
  private ctx: FormCtx | null = null;
  private layout: Layout | null = null;
  private nodeCur = new Float32Array(0);
  private anchorsFrom = new Map<string, THREE.Vector3>();
  private anchorsTo: Anchor[] = [];
  private labelEls = new Map<string, HTMLElement>();
  private raf = 0;
  private last = performance.now();
  private resizeObs: ResizeObserver;
  private disposed = false;
  private morphT = 1;
  private colorT = 1;
  private fit = 360;
  private distNow = 360;

  formId = "orbs";
  theme: Theme = getTheme("synthwave");
  zoom = 1;
  autoRotate = 0.06; // rad/sec

  // orbit
  private yaw = 0.6;
  private pitch = 0.22;
  private dragging = false;
  private dragMoved = 0;
  private lastX = 0;
  private lastY = 0;
  private mouse: { x: number; y: number } | null = null;
  private hovered: number | null = null;

  constructor(
    private host: HTMLElement,
    private labelHost: HTMLElement,
    private cb: SceneCallbacks,
    private onZoom?: (zoom: number) => void
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(this.renderer.domElement);
    this.scene.add(this.group);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.15, 0.55, 0.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.applyThemeStatics();

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerleave", this.onLeave);
    window.addEventListener("pointerup", this.onUp);
    el.addEventListener("wheel", this.onWheel, { passive: false });

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    this.loop();
  }

  // ------------------------------------------------------------ public API

  setGraph(g: SBGraph) {
    this.clearObjects();
    this.graph = g;
    this.ctx = makeCtx(g);
    const pr = this.renderer.getPixelRatio();
    const n = g.nodes.length, D = this.ctx.D, L = g.links.length;

    const nGeo = new THREE.BufferGeometry();
    this.mNodes = new Morph(nGeo, n);
    nGeo.setAttribute("aSize", new THREE.BufferAttribute(
      Float32Array.from(g.nodes, (nd) => 9 + Math.sqrt(nd.degree) * 4), 1));
    this.nodes = new THREE.Points(nGeo, pointMaterial(this.u, 1, pr));

    const dGeo = new THREE.BufferGeometry();
    this.mDust = new Morph(dGeo, D);
    const ds = new Float32Array(D);
    for (let i = 0; i < D; i++) {
      const r = this.ctx.dustRand[i * 6 + 5];
      ds[i] = this.ctx.dustLinkB[i] >= 0 ? 1.5 + r * 1.5 : 1.5 + r * 2.5;
    }
    dGeo.setAttribute("aSize", new THREE.BufferAttribute(ds, 1));
    this.dust = new THREE.Points(dGeo, pointMaterial(this.u, this.theme.dustIntensity, pr));

    const lGeo = new THREE.BufferGeometry();
    this.mLines = new Morph(lGeo, L * 2);
    this.lines = new THREE.LineSegments(lGeo, new THREE.ShaderMaterial({
      uniforms: { uMix: this.u.uMix, uCMix: this.u.uCMix, uOpacity: { value: this.theme.linkOpacity } },
      vertexShader: LINE_VERT,
      fragmentShader: LINE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));

    for (const o of [this.lines, this.dust, this.nodes]) {
      o.frustumCulled = false;
      this.group.add(o);
    }
    this.nodeCur = new Float32Array(n * 3);
    this.anchorsFrom.clear();
    this.applyLayout(true);
    this.applyColors(true);
    this.resize();
  }

  setForm(id: string, animate = true) {
    this.formId = id;
    if (this.ctx) this.applyLayout(!animate);
  }

  setTheme(t: Theme, animate = true) {
    this.theme = t;
    this.applyThemeStatics();
    if (this.ctx) this.applyColors(!animate);
  }

  setZoom(z: number) {
    this.zoom = Math.max(0.15, Math.min(6, z));
  }

  /** Finish any tween and draw one frame, even if the window is hidden. */
  renderNow() {
    this.ensureSize();
    this.morphT = this.colorT = 1;
    this.tick(0);
    this.composer.render(0);
  }

  get canvas() {
    return this.renderer.domElement;
  }

  // ------------------------------------------------------------ layout / colour

  private applyLayout(snap: boolean) {
    if (!this.ctx || !this.graph || !this.mNodes || !this.mDust || !this.mLines) return;
    const t0 = performance.now();
    const mix = ease(this.morphT);
    // remember where labels are now, so they glide
    for (const a of this.anchorsTo) {
      const from = this.anchorsFrom.get(a.key);
      const cur = new THREE.Vector3(...a.pos);
      if (from && !snap) cur.lerpVectors(from, cur, mix);
      this.anchorsFrom.set(a.key, cur);
    }
    const lay = runForm(this.formId, this.ctx);
    this.recentre(lay);
    this.layout = lay;
    this.dustGain = lay.dustGain ?? 1;
    if (this.dust) {
      (this.dust.material as THREE.ShaderMaterial).uniforms.uIntensity.value =
        this.theme.dustIntensity * this.dustGain;
    }
    this.mNodes.retarget(lay.nodes, mix, snap);
    this.mDust.retarget(lay.dust, mix, snap);
    const lp = new Float32Array(this.graph.links.length * 6);
    this.graph.links.forEach((l, i) => {
      lp.set(lay.nodes.subarray(l.source * 3, l.source * 3 + 3), i * 6);
      lp.set(lay.nodes.subarray(l.target * 3, l.target * 3 + 3), i * 6 + 3);
    });
    this.mLines.retarget(lp, mix, snap);
    this.anchorsTo = lay.anchors;
    if (snap) {
      this.anchorsFrom.clear();
      for (const a of lay.anchors) this.anchorsFrom.set(a.key, new THREE.Vector3(...a.pos));
    }
    this.fit = Math.max(60, this.extent(lay));
    if (snap) this.distNow = this.fitDistance() * this.zoom;
    this.morphT = snap ? 1 : 0;
    this.u.uMix.value = snap ? 1 : 0;
    this.lastLayoutMs = performance.now() - t0;
  }

  lastLayoutMs = 0;
  private dustGain = 1;
  private clock = 0;

  /** Camera distance at which a sphere of radius `fit` fills the view with a margin. */
  private fitDistance(): number {
    const half = (this.camera.fov * Math.PI) / 360;
    return (this.fit * 1.12) / Math.sin(half) / Math.min(1, this.camera.aspect);
  }

  /** Moves the layout so the middle of its bounding box sits at the origin. */
  private recentre(lay: Layout) {
    // 2nd–98th percentile box per axis, so stray outer dust can't drag the centre
    const axes: number[][] = [[], [], []];
    const take = (a: Float32Array, step: number) => {
      for (let i = 0; i < a.length; i += 3 * step) for (let q = 0; q < 3; q++) axes[q].push(a[i + q]);
    };
    take(lay.nodes, 1);
    take(lay.dust, Math.max(1, Math.floor(lay.dust.length / 3 / 4000)));
    if (!axes[0].length) return;
    const c = axes.map((v) => {
      v.sort((a, b) => a - b);
      return (v[Math.floor(v.length * 0.02)] + v[Math.floor(v.length * 0.98)]) / 2;
    });
    for (const a of [lay.nodes, lay.dust]) {
      for (let i = 0; i < a.length; i += 3) {
        a[i] -= c[0]; a[i + 1] -= c[1]; a[i + 2] -= c[2];
      }
    }
    for (const an of lay.anchors) {
      an.pos = [an.pos[0] - c[0], an.pos[1] - c[1], an.pos[2] - c[2]];
    }
  }

  /** Radius that holds the notes and ~97% of the dust. */
  private extent(lay: Layout): number {
    let maxR = 1;
    for (let i = 0; i < lay.nodes.length; i += 3) {
      maxR = Math.max(maxR, Math.hypot(lay.nodes[i], lay.nodes[i + 1], lay.nodes[i + 2]));
    }
    const step = Math.max(1, Math.floor(lay.dust.length / 3 / 3000));
    const ds: number[] = [];
    for (let i = 0; i < lay.dust.length; i += 3 * step) {
      ds.push(Math.hypot(lay.dust[i], lay.dust[i + 1], lay.dust[i + 2]));
    }
    ds.sort((a, b) => a - b);
    return Math.max(maxR, ds[Math.floor(ds.length * 0.97)] ?? 0);
  }

  private colorFor(group: number): THREE.Color {
    const p = this.theme.palette;
    return new THREE.Color(p[((group % p.length) + p.length) % p.length]);
  }

  private applyColors(snap: boolean) {
    if (!this.ctx || !this.graph || !this.mNodes || !this.mDust || !this.mLines) return;
    const g = this.graph;
    const white = new THREE.Color("#ffffff");
    const gc = Array.from({ length: this.ctx.groups }, (_, i) => this.colorFor(i));
    const nc = new Float32Array(g.nodes.length * 3);
    g.nodes.forEach((nd, i) => {
      const c = gc[nd.group].clone().lerp(white, this.theme.coreWhite);
      nc.set([c.r, c.g, c.b], i * 3);
    });
    const dc = new Float32Array(this.ctx.D * 3);
    for (let i = 0; i < this.ctx.D; i++) {
      const a = gc[g.nodes[this.ctx.dustOwner[i]].group];
      const b = this.ctx.dustLinkB[i];
      const c = b >= 0 ? a.clone().lerp(gc[g.nodes[b].group], this.ctx.dustRand[i * 6]) : a;
      dc.set([c.r, c.g, c.b], i * 3);
    }
    const lc = new Float32Array(g.links.length * 6);
    g.links.forEach((l, i) => {
      const a = gc[g.nodes[l.source].group], b = gc[g.nodes[l.target].group];
      lc.set([a.r, a.g, a.b, b.r, b.g, b.b], i * 6);
    });
    const mix = ease(this.colorT);
    this.mNodes.recolor(nc, mix, snap);
    this.mDust.recolor(dc, mix, snap);
    this.mLines.recolor(lc, mix, snap);
    this.colorT = snap ? 1 : 0;
    this.u.uCMix.value = snap ? 1 : 0;
    for (const [key, el] of this.labelEls) {
      const a = this.anchorsTo.find((x) => x.key === key);
      if (a && a.group >= 0) el.style.setProperty("--sb-dot", `#${this.colorFor(a.group).getHexString()}`);
    }
  }

  private applyThemeStatics() {
    const t = this.theme;
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.scene.background = vignette(t.bg);
    this.bloom.strength = t.bloom.strength;
    this.bloom.radius = t.bloom.radius;
    this.bloom.threshold = t.bloom.threshold;
    if (this.dust) (this.dust.material as THREE.ShaderMaterial).uniforms.uIntensity.value = t.dustIntensity * this.dustGain;
    if (this.lines) (this.lines.material as THREE.ShaderMaterial).uniforms.uOpacity.value = t.linkOpacity;
    this.host.style.setProperty("--sb-bg", t.bg[2]);
  }

  // ------------------------------------------------------------ frame

  /** Resizes if the host changed size without a ResizeObserver callback (e.g. while hidden). */
  private ensureSize() {
    if (this.host.clientWidth !== this.sizeW || this.host.clientHeight !== this.sizeH) this.resize();
  }
  private sizeW = 0;
  private sizeH = 0;

  resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.sizeW = this.host.clientWidth;
    this.sizeH = this.host.clientHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const scale = h / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / 2.2;
    for (const o of [this.nodes, this.dust]) {
      if (o) (o.material as THREE.ShaderMaterial).uniforms.uScale.value = scale;
    }
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (document.hidden || !this.host.isShown()) return;
    this.ensureSize();
    this.tick(dt);
    this.composer.render(dt);
  };

  private tick(dt: number) {
    if (this.morphT < 1) this.morphT = Math.min(1, this.morphT + (dt * 1000) / MORPH_MS);
    if (this.colorT < 1) this.colorT = Math.min(1, this.colorT + (dt * 1000) / COLOR_MS);
    const mix = ease(this.morphT);
    this.u.uMix.value = mix;
    this.u.uCMix.value = ease(this.colorT);

    if (this.mNodes) {
      const f = this.mNodes.from.array as Float32Array, t = this.mNodes.to.array as Float32Array;
      for (let i = 0; i < f.length; i++) this.nodeCur[i] = f[i] + (t[i] - f[i]) * mix;
    }
    this.clock += dt;
    if (this.layout?.planar) {
      // turn the plane to face the camera, then sway gently
      const face = this.yaw + Math.sin(this.clock * 0.35) * 0.22 * Math.min(1, this.autoRotate / 0.06);
      const cur = this.group.rotation.y;
      const delta = Math.atan2(Math.sin(face - cur), Math.cos(face - cur));
      this.group.rotation.y = dt === 0 ? cur + delta : cur + delta * Math.min(1, dt * 2.5);
    } else if (!this.dragging) {
      this.group.rotation.y += this.autoRotate * dt;
    }
    const target = this.fitDistance() * this.zoom;
    this.distNow += (target - this.distNow) * Math.min(1, dt * 4 || 1);
    this.updateCamera();
    this.updateLabels(mix);
    if (this.mouse && !this.dragging) this.pick();
  }

  private updateCamera() {
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      Math.sin(this.yaw) * cp * this.distNow,
      Math.sin(this.pitch) * this.distNow,
      Math.cos(this.yaw) * cp * this.distNow
    );
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.group.updateMatrixWorld();
  }

  private updateLabels(mix: number) {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const seen = new Set<string>();
    const v = new THREE.Vector3();
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const items: { el: HTMLElement; x: number; y: number; z: number }[] = [];
    for (const a of this.anchorsTo) {
      // areas are sorted by size; label only the biggest ones, plus tags
      if (a.group >= MAX_LABELS) continue;
      seen.add(a.key);
      let el = this.labelEls.get(a.key);
      if (!el) {
        el = this.labelHost.createDiv({ cls: a.group >= 0 ? "sb-label" : "sb-label sb-tag" });
        if (a.group >= 0) el.createSpan({ cls: "sb-label-dot" });
        el.createSpan({ cls: "sb-label-text", text: a.text });
        if (a.sub) el.createSpan({ cls: "sb-label-sub", text: a.sub });
        if (a.group >= 0) el.style.setProperty("--sb-dot", `#${this.colorFor(a.group).getHexString()}`);
        this.labelEls.set(a.key, el);
      } else {
        const tx = el.querySelector(".sb-label-text");
        if (tx && tx.textContent !== a.text) tx.textContent = a.text;
        const sb = el.querySelector(".sb-label-sub");
        if (sb && a.sub && sb.textContent !== a.sub) sb.textContent = a.sub;
      }
      const from = this.anchorsFrom.get(a.key);
      v.set(...a.pos);
      if (from) v.lerpVectors(from, v, mix);
      v.applyMatrix4(this.group.matrixWorld);
      const depth = v.distanceTo(this.camera.position);
      v.project(this.camera);
      items.push({ el, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, z: v.z > 1 ? Infinity : depth });
    }
    items.sort((a, b) => a.z - b.z);
    for (const it of items) {
      if (!Number.isFinite(it.z)) { it.el.style.opacity = "0"; continue; }
      const bw = it.el.offsetWidth || 80, bh = it.el.offsetHeight || 20;
      const box = { x: it.x - bw / 2, y: it.y - bh / 2, w: bw, h: bh };
      const hit = placed.some((p) => box.x < p.x + p.w && box.x + box.w > p.x && box.y < p.y + p.h && box.y + box.h > p.y);
      it.el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) translate(-50%, -50%)`;
      it.el.style.opacity = hit ? "0.2" : "1";
      if (!hit) placed.push(box);
    }
    for (const [key, el] of this.labelEls) {
      if (!seen.has(key)) { el.remove(); this.labelEls.delete(key); }
    }
  }

  private pick() {
    if (!this.mouse || !this.graph) return;
    this.updateCamera();
    const n = this.graph.nodes.length;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const v = new THREE.Vector3();
    let best: number | null = null;
    let bestD = 14 * 14;
    let bx = 0, by = 0;
    for (let i = 0; i < n; i++) {
      v.set(this.nodeCur[i * 3], this.nodeCur[i * 3 + 1], this.nodeCur[i * 3 + 2]);
      v.applyMatrix4(this.group.matrixWorld).project(this.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      const d = (sx - this.mouse.x) ** 2 + (sy - this.mouse.y) ** 2;
      if (d < bestD) { bestD = d; best = i; bx = sx; by = sy; }
    }
    if (best !== this.hovered || best !== null) {
      this.hovered = best;
      this.cb.onHover(best, bx, by);
    }
  }

  // ------------------------------------------------------------ input

  private local(e: MouseEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent) => {
    this.mouse = this.local(e);
    this.pick();
    this.dragging = true;
    this.dragMoved = 0;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private onMove = (e: PointerEvent) => {
    this.mouse = this.local(e);
    if (!this.dragging) { this.pick(); return; }
    const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
    this.dragMoved += Math.abs(dx) + Math.abs(dy);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch + dy * 0.005));
    if (this.dragMoved > 4) this.cb.onHover(null, 0, 0);
  };

  private onUp = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.dragMoved <= 4 && this.hovered !== null && e.target === this.renderer.domElement) {
      this.cb.onClick(this.hovered, e);
    }
  };

  private onLeave = () => {
    this.mouse = null;
    this.hovered = null;
    this.cb.onHover(null, 0, 0);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.setZoom(this.zoom * Math.exp(e.deltaY * 0.001));
    this.onZoom?.(this.zoom);
  };

  // ------------------------------------------------------------ teardown

  private clearObjects() {
    for (const o of [this.nodes, this.dust, this.lines]) {
      if (!o) continue;
      this.group.remove(o);
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.nodes = this.dust = this.lines = null;
    this.mNodes = this.mDust = this.mLines = null;
    for (const el of this.labelEls.values()) el.remove();
    this.labelEls.clear();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.onDown);
    el.removeEventListener("pointermove", this.onMove);
    el.removeEventListener("pointerleave", this.onLeave);
    window.removeEventListener("pointerup", this.onUp);
    el.removeEventListener("wheel", this.onWheel);
    this.clearObjects();
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    el.remove();
  }
}
