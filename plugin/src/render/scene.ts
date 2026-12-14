import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { SBGraph } from "../data/graph";
import { makeCtx, FormCtx, Layout, Anchor } from "../forms/types";
import { FORMS, runForm, warmClusters } from "../forms/forms";
import { getTheme, Theme } from "../themes";
import type { ColorBy, ShowSettings } from "../settings";

export interface SceneCallbacks {
  onHover(index: number | null, x: number, y: number): void;
  onClick(index: number, evt: MouseEvent): void;
  /** a pinned note (search result) moved on screen; null when unpinned or off screen */
  onPinned?(index: number | null, x: number, y: number): void;
}

const MORPH_MS = 1200;
const COLOR_MS = 800;
const MAX_LABELS = 12;
const MAX_G = 64; // group slots for Spread; later groups share the last slot, which stays put
const SPREAD = 0.9;
const BORN_FADE = 0.025; // time-travel fade-in, as a share of the whole history
const ALL_TIME = 2; // uTime when time travel is off: everything is born

const GROUP_GLSL = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aTo;
  attribute vec3 aBrain;
  attribute vec3 aCFrom;
  attribute vec3 aCTo;
  attribute float aGroup;
  attribute float aArea;
  attribute float aHi;
  attribute float aBorn;
  uniform float uTime;
  uniform float uMix;
  uniform float uCMix;
  uniform float uForm;
  uniform float uSpread;
  uniform float uFocus;
  uniform float uSearch;
  uniform vec3 uGFrom[${MAX_G}];
  uniform vec3 uGTo[${MAX_G}];
  uniform vec3 uGBrain[${MAX_G}];
  varying vec3 vColor;
  varying float vDim;
  vec3 placed() {
    int gi = int(min(aGroup, ${MAX_G - 1}.0));
    vec3 formPos = mix(aFrom, aTo, uMix);
    vec3 gc = mix(uGBrain[gi], mix(uGFrom[gi], uGTo[gi], uMix), uForm);
    return mix(aBrain, formPos, uForm) + gc * uSpread * ${SPREAD.toFixed(2)};
  }
  // time travel: 0 before a note exists, 1 once it does (fades in just before its date)
  float born() {
    return clamp((uTime - aBorn) / ${BORN_FADE.toFixed(3)} + 1.0, 0.0, 1.0);
  }
  float dimming(float searchFloor) {
    float f = (uFocus >= 0.0 && abs(aArea - uFocus) > 0.5) ? 0.12 : 1.0;
    float s = uSearch > 0.5 ? mix(searchFloor, 1.0, aHi) : 1.0;
    return min(f, s) * born();
  }
`;

const VERT = /* glsl */ `
  ${GROUP_GLSL}
  attribute float aSize;
  uniform float uPixelRatio;
  uniform float uScale;
  uniform float uSize;
  void main() {
    vec4 mv = modelViewMatrix * vec4(placed(), 1.0);
    gl_Position = projectionMatrix * mv;
    float b = born();
    // a new note pops slightly larger, then settles
    gl_PointSize = aSize * uSize * uPixelRatio * (uScale / -mv.z) * b * (1.0 + 1.5 * (1.0 - b));
    vColor = mix(aCFrom, aCTo, uCMix);
    vDim = dimming(0.12);
  }
`;

const FRAG = /* glsl */ `
  uniform float uIntensity;
  varying vec3 vColor;
  varying float vDim;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.0, d);
    float a = core * core * uIntensity * vDim;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

const LINE_VERT = /* glsl */ `
  ${GROUP_GLSL}
  attribute float aLinkHi;
  uniform float uAll;
  varying float vShow;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(placed(), 1.0);
    vColor = mix(aCFrom, aCTo, uCMix);
    vDim = dimming(0.08);
    vShow = max(uAll, aLinkHi);
  }
`;

const LINE_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vDim;
  varying float vShow;
  void main() {
    float a = uOpacity * vDim * vShow;
    if (a < 0.002) discard;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

const vecs = () => Array.from({ length: MAX_G }, () => new THREE.Vector3());

function shared() {
  return {
    uMix: { value: 1 },
    uCMix: { value: 1 },
    uForm: { value: 1 },
    uSpread: { value: 0 },
    uFocus: { value: -1 },
    uSearch: { value: 0 },
    uTime: { value: ALL_TIME },
    uGFrom: { value: vecs() },
    uGTo: { value: vecs() },
    uGBrain: { value: vecs() },
    uSize: { value: 1 },
  };
}
type Shared = ReturnType<typeof shared>;

function pointMaterial(u: Shared, intensity: number, pr: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uPixelRatio: { value: pr }, uScale: { value: 300 }, uIntensity: { value: intensity } },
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
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** One tweened set of xyz + rgb buffers, plus the Brain-shape positions and group ids. */
class Morph {
  from: THREE.BufferAttribute;
  to: THREE.BufferAttribute;
  brain: THREE.BufferAttribute;
  cFrom: THREE.BufferAttribute;
  cTo: THREE.BufferAttribute;
  group: THREE.BufferAttribute;
  area: THREE.BufferAttribute;
  hi: THREE.BufferAttribute;
  born: THREE.BufferAttribute;
  constructor(public geo: THREE.BufferGeometry, public count: number) {
    const v3 = () => new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const v1 = () => new THREE.BufferAttribute(new Float32Array(count), 1);
    this.from = v3(); this.to = v3(); this.brain = v3(); this.cFrom = v3(); this.cTo = v3();
    this.group = v1(); this.area = v1(); this.hi = v1(); this.born = v1();
    geo.setAttribute("aFrom", this.from);
    geo.setAttribute("aTo", this.to);
    geo.setAttribute("aBrain", this.brain);
    geo.setAttribute("aCFrom", this.cFrom);
    geo.setAttribute("aCTo", this.cTo);
    geo.setAttribute("aGroup", this.group);
    geo.setAttribute("aArea", this.area);
    geo.setAttribute("aHi", this.hi);
    geo.setAttribute("aBorn", this.born);
    geo.setAttribute("position", this.to); // three needs one; culling is off
  }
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
  set(attr: THREE.BufferAttribute, values: ArrayLike<number>) {
    (attr.array as Float32Array).set(values);
    attr.needsUpdate = true;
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
  private brainLay: Layout | null = null;
  private brainAnchors = new Map<string, THREE.Vector3>();
  private brainFit = 200;
  private nodeCur = new Float32Array(0);
  private gCur: THREE.Vector3[] = vecs();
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
  private dustGain = 1;
  private clock = 0;
  private sizeW = 0;
  private sizeH = 0;

  formId = "orbs";
  theme: Theme = getTheme("synthwave");
  zoom = 1;
  autoRotate = 0.06; // rad/sec
  colorBy: ColorBy = "area";
  tint = "theme";
  show: ShowSettings = { body: true, notes: true, labels: true, allLinks: true };
  lastLayoutMs = 0;
  /** group colours as css hex, by layout group; for labels and panels */
  groupCss: string[] = [];
  /** area colours as css hex, by stats.byArea index */
  areaCss: string[] = [];

  // orbit
  private yaw = 0.6;
  private pitch = 0.22;
  private camGoal: { yaw: number; pitch: number } | null = null;
  private dragging = false;
  private dragMoved = 0;
  private lastX = 0;
  private lastY = 0;
  private mouse: { x: number; y: number } | null = null;
  private hovered: number | null = null;
  private pinned: number | null = null;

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

  /** Notes, groups, dates and links: everything the layout and colours depend on. */
  private static fingerprint(g: SBGraph): string {
    let h = 2166136261;
    const mix = (v: number) => (h = Math.imul(h ^ (v | 0), 16777619));
    for (const n of g.nodes) {
      for (let i = 0; i < n.id.length; i++) mix(n.id.charCodeAt(i));
      mix(n.group); mix(n.created / 1000); mix(n.area.length); mix(n.folder.length);
    }
    for (const l of g.links) { mix(l.source); mix(l.target); }
    return `${g.nodes.length}|${g.links.length}|${g.stats.groupedBy}|${h >>> 0}`;
  }
  private print = "";
  private dens = { node: 1, dust: 1, line: 1 };
  private layoutCache = new Map<string, Layout>();
  private warmId = 0;

  /** Run the Clusters simulation a few ms per idle frame until done. */
  private warm() {
    cancelAnimationFrame(this.warmId);
    const ctx = this.ctx;
    if (!ctx) return;
    const go = () => {
      if (this.disposed || ctx !== this.ctx || !ctx) return;
      if (!warmClusters(ctx, 6)) this.warmId = requestAnimationFrame(go);
      else this.warmForms(ctx);
    };
    this.warmId = requestAnimationFrame(go);
  }

  /** Then lay out the other forms one per idle moment, so switching never stalls. */
  private warmForms(ctx: FormCtx) {
    const next = FORMS.map((f) => f.id).find((id) => !this.layoutCache.has(id));
    if (!next || this.disposed || ctx !== this.ctx) return;
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const run = () => {
      if (this.disposed || ctx !== this.ctx || this.morphT < 1 || this.dragging) {
        // busy (morphing or being dragged): try again later
        window.setTimeout(() => this.warmForms(ctx), 500);
        return;
      }
      this.formLayout(next);
      this.warmForms(ctx);
    };
    if (idle) idle(run, { timeout: 3000 });
    else window.setTimeout(run, 200);
  }

  setGraph(g: SBGraph) {
    const print = BrainScene.fingerprint(g);
    if (this.graph && print === this.print) {
      // only things the scene doesn't draw changed (e.g. a note's text): keep everything
      this.graph = g;
      return;
    }
    this.hovered = null;
    this.cb.onHover(null, 0, 0);
    this.print = print;
    this.layoutCache.clear();
    const ctx = makeCtx(g);
    const old = this.graph;
    const reuse =
      !!old && !!this.mNodes && old.nodes.length === g.nodes.length &&
      old.links.length === g.links.length && this.ctx?.D === ctx.D &&
      old.links.every((l, i) => l.source === g.links[i].source && l.target === g.links[i].target);
    this.graph = g;
    this.ctx = ctx;
    if (reuse) {
      // same shape of data (e.g. re-grouped): keep buffers and morph to the new layout
      this.applyGroups();
      this.applyBorn();
      this.computeBrain();
      this.applyLayout(false);
      this.applyColors(false);
      this.warm();
      return;
    }
    this.clearObjects();
    // additive light piles up in big vaults: dim notes, dust and links as they grow,
    // relative to a ~100-note vault (which keeps full brightness)
    const n0 = g.nodes.length, L0 = g.links.length;
    this.dens = {
      node: Math.min(1, Math.pow(120 / Math.max(1, n0), 0.35)),
      dust: Math.min(1, Math.sqrt(25_000 / Math.max(1, ctx.D))),
      line: Math.min(1, Math.sqrt(100 / Math.max(1, L0))),
    };
    const pr = this.renderer.getPixelRatio();
    const n = g.nodes.length, D = ctx.D, L = g.links.length;

    const nGeo = new THREE.BufferGeometry();
    this.mNodes = new Morph(nGeo, n);
    nGeo.setAttribute("aSize", new THREE.BufferAttribute(Float32Array.from(g.nodes, (nd) => Math.max(nd.hub ? 36 : 0, 9 + Math.sqrt(nd.degree) * 4)), 1));
    this.nodes = new THREE.Points(nGeo, pointMaterial(this.u, this.dens.node, pr));

    const dGeo = new THREE.BufferGeometry();
    this.mDust = new Morph(dGeo, D);
    const ds = new Float32Array(D);
    for (let i = 0; i < D; i++) {
      const r = ctx.dustRand[i * 6 + 5];
      ds[i] = ctx.dustLinkB[i] >= 0 ? 1.5 + r * 1.5 : 1.5 + r * 2.5;
    }
    dGeo.setAttribute("aSize", new THREE.BufferAttribute(ds, 1));
    this.dust = new THREE.Points(dGeo, pointMaterial(this.u, this.theme.dustIntensity * this.dens.dust, pr));

    const lGeo = new THREE.BufferGeometry();
    this.mLines = new Morph(lGeo, L * 2);
    lGeo.setAttribute("aLinkHi", new THREE.BufferAttribute(new Float32Array(L * 2), 1));
    this.lines = new THREE.LineSegments(lGeo, new THREE.ShaderMaterial({
      uniforms: { ...this.u, uOpacity: { value: this.theme.linkOpacity * this.dens.line }, uAll: { value: this.show.allLinks ? 1 : 0 } },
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
    this.applyGroups();
    this.applyBorn();
    this.computeBrain();
    this.applyLayout(true);
    this.applyColors(true);
    this.applyShow();
    this.resize();
    this.warm();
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

  setColorBy(c: ColorBy, animate = true) {
    this.colorBy = c;
    if (this.ctx) this.applyColors(!animate);
  }

  setTint(t: string, animate = true) {
    this.tint = t;
    if (this.ctx) this.applyColors(!animate);
  }

  setZoom(z: number) {
    this.zoom = Math.max(0.15, Math.min(6, z));
  }

  /** 0 = Brain shape, 1 = the selected form. */
  setBlend(v: number) {
    this.u.uForm.value = Math.max(0, Math.min(1, v));
  }
  get blend() {
    return this.u.uForm.value;
  }

  setSpread(v: number) {
    this.u.uSpread.value = Math.max(0, Math.min(1, v));
  }

  setPointSize(v: number) {
    this.u.uSize.value = v;
  }

  setMotion(turning: boolean, speed: number) {
    this.autoRotate = turning ? 0.06 * speed : 0;
  }

  setShow(s: ShowSettings) {
    this.show = { ...s };
    this.applyShow();
  }

  /** Highlight one area (index into stats.byArea), or null for none. */
  setFocusArea(i: number | null) {
    this.u.uFocus.value = i ?? -1;
  }

  /** Brighten these notes and dim the rest, or null to clear. */
  setSearch(hits: Set<number> | null) {
    this.u.uSearch.value = hits ? 1 : 0;
    if (!hits || !this.mNodes || !this.mDust || !this.mLines || !this.ctx || !this.graph) return;
    const nh = new Float32Array(this.mNodes.count);
    hits.forEach((i) => (nh[i] = 1));
    this.mNodes.set(this.mNodes.hi, nh);
    const dh = new Float32Array(this.ctx.D);
    for (let i = 0; i < this.ctx.D; i++) dh[i] = nh[this.ctx.dustOwner[i]];
    this.mDust.set(this.mDust.hi, dh);
    const lh = new Float32Array(this.graph.links.length * 2);
    this.graph.links.forEach((l, i) => (lh[i * 2] = lh[i * 2 + 1] = nh[l.source] && nh[l.target] ? 1 : 0));
    this.mLines.set(this.mLines.hi, lh);
  }

  /**
   * Time travel: show only notes created up to t (0 = the first note, 1 = the newest),
   * or null for everything. Runs on the GPU; nothing is rebuilt.
   */
  setTime(t: number | null) {
    this.time = t;
    this.u.uTime.value = t ?? ALL_TIME;
  }
  private time: number | null = null;

  /** Each note's place on the time-travel scale, 0..1 (creation order when all are the same day). */
  get bornTimes(): Float32Array {
    return this.ctx?.dateNorm ?? new Float32Array(0);
  }

  private isBorn(i: number): boolean {
    return this.time === null || (this.ctx?.dateNorm[i] ?? 0) <= this.time + 1e-6;
  }

  /** Turn the camera toward a note, zoom in, and keep it pinned. */
  flyTo(i: number | null) {
    const was = this.pinned;
    this.pinned = i;
    if (i === null) {
      this.cb.onPinned?.(null, 0, 0);
      // back to the zoom from before the fly-in
      if (was !== null && this.zoomBeforePin !== null) this.setZoom(this.zoomBeforePin);
      this.zoomBeforePin = null;
      return;
    }
    if (was === null) this.zoomBeforePin = this.zoom;
    const p = new THREE.Vector3(this.nodeCur[i * 3], this.nodeCur[i * 3 + 1], this.nodeCur[i * 3 + 2]);
    p.applyMatrix4(this.group.matrixWorld);
    const len = p.length();
    if (len > 1) {
      this.camGoal = { yaw: Math.atan2(p.x, p.z), pitch: Math.max(-0.6, Math.min(0.6, Math.asin(p.y / len))) };
    }
    // a temporary close-up: not saved as your zoom
    this.setZoom(Math.min(0.6, this.zoomBeforePin ?? 0.6));
  }
  private zoomBeforePin: number | null = null;

  resetCamera() {
    this.pinned = null;
    this.zoomBeforePin = null;
    this.cb.onPinned?.(null, 0, 0);
    this.camGoal = { yaw: 0.6 + this.group.rotation.y, pitch: 0.22 };
    this.setZoom(1);
    this.onZoom?.(1);
  }

  /** Screen space covered by panels on each side; the brain is framed in what's left. */
  setInsets(left: number, right: number) {
    this.insets = { left, right };
    this.applyViewOffset();
  }
  private insets = { left: 0, right: 0 };

  private applyViewOffset() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    const shift = (this.insets.left - this.insets.right) / 2;
    if (Math.abs(shift) < 0.5) this.camera.clearViewOffset();
    else this.camera.setViewOffset(w, h, -shift, 0, w, h);
    this.camera.updateProjectionMatrix();
  }

  /** Finish any tween and draw one frame, even if the window is hidden. */
  renderNow() {
    this.ensureSize();
    this.morphT = this.colorT = 1;
    this.tick(0);
    this.composer.render(0);
  }

  /** The current frame with the visible labels drawn on. */
  snapshot(): HTMLCanvasElement {
    this.composer.render(0);
    const src = this.renderer.domElement;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    const g = c.getContext("2d")!;
    g.drawImage(src, 0, 0);
    if (!this.show.labels) return c;
    const pr = src.width / Math.max(1, src.clientWidth);
    g.font = `600 ${11 * pr}px sans-serif`;
    g.textBaseline = "middle";
    for (const el of this.labelEls.values()) {
      if (el.style.opacity === "0") continue;
      const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(el.style.transform);
      if (!m) continue;
      const x = +m[1] * pr, y = +m[2] * pr;
      const tag = el.classList.contains("sb-tag");
      const text = Array.from(el.querySelectorAll(".sb-label-text,.sb-label-sub"), (e) => e.textContent).join("  ");
      const w = g.measureText(text).width + 22 * pr, h = 20 * pr;
      g.globalAlpha = el.style.opacity === "0.2" ? 0.25 : 1;
      if (!tag) {
        g.fillStyle = getComputedStyle(el).backgroundColor || "rgba(26,20,36,0.95)";
        g.beginPath();
        g.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
        g.fill();
        g.fillStyle = el.style.getPropertyValue("--sb-dot") || "#ff4fd8";
        g.beginPath();
        g.arc(x - w / 2 + 9 * pr, y, 3 * pr, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = tag ? "rgba(244,234,255,0.6)" : "#f4eaff";
      g.fillText(text, x - w / 2 + (tag ? 4 : 16) * pr, y);
    }
    g.globalAlpha = 1;
    return c;
  }

  get canvas() {
    return this.renderer.domElement;
  }

  // ------------------------------------------------------------ layout / colour

  private applyGroups() {
    if (!this.graph || !this.ctx || !this.mNodes || !this.mDust || !this.mLines) return;
    const g = this.graph, ctx = this.ctx;
    const areaIdx = new Map(g.stats.byArea.map((a, i) => [a.name, i]));
    const ng = Float32Array.from(g.nodes, (n) => n.group);
    const na = Float32Array.from(g.nodes, (n) => areaIdx.get(n.area) ?? 0);
    this.mNodes.set(this.mNodes.group, ng);
    this.mNodes.set(this.mNodes.area, na);
    const dg = new Float32Array(ctx.D), da = new Float32Array(ctx.D);
    for (let i = 0; i < ctx.D; i++) { dg[i] = ng[ctx.dustOwner[i]]; da[i] = na[ctx.dustOwner[i]]; }
    this.mDust.set(this.mDust.group, dg);
    this.mDust.set(this.mDust.area, da);
    const lg = new Float32Array(g.links.length * 2), la = new Float32Array(g.links.length * 2);
    g.links.forEach((l, i) => {
      lg[i * 2] = ng[l.source]; lg[i * 2 + 1] = ng[l.target];
      la[i * 2] = na[l.source]; la[i * 2 + 1] = na[l.target];
    });
    this.mLines.set(this.mLines.group, lg);
    this.mLines.set(this.mLines.area, la);
  }

  /** Birth time per vertex: a note's date; dust and links appear once all their notes exist. */
  private groupBorn = new Float32Array(0);
  private applyBorn() {
    if (!this.graph || !this.ctx || !this.mNodes || !this.mDust || !this.mLines) return;
    const g = this.graph, ctx = this.ctx, dn = ctx.dateNorm;
    this.mNodes.set(this.mNodes.born, dn);
    const db = new Float32Array(ctx.D);
    for (let i = 0; i < ctx.D; i++) {
      const b = ctx.dustLinkB[i];
      db[i] = b >= 0 ? Math.max(dn[ctx.dustOwner[i]], dn[b]) : dn[ctx.dustOwner[i]];
    }
    this.mDust.set(this.mDust.born, db);
    const lb = new Float32Array(g.links.length * 2);
    g.links.forEach((l, i) => (lb[i * 2] = lb[i * 2 + 1] = Math.max(dn[l.source], dn[l.target])));
    this.mLines.set(this.mLines.born, lb);
    this.groupBorn = new Float32Array(ctx.groups).fill(1);
    g.nodes.forEach((n, i) => (this.groupBorn[n.group] = Math.min(this.groupBorn[n.group], dn[i])));
  }

  /** The Brain layout every form can blend back toward. */
  private computeBrain() {
    if (!this.ctx || !this.graph || !this.mNodes || !this.mDust || !this.mLines) return;
    const lay = this.formLayout("brain");
    this.brainLay = lay;
    this.brainFit = Math.max(60, this.extent(lay));
    this.brainAnchors.clear();
    for (const a of lay.anchors) this.brainAnchors.set(a.key, new THREE.Vector3(...a.pos));
    this.mNodes.set(this.mNodes.brain, lay.nodes);
    this.mDust.set(this.mDust.brain, lay.dust);
    this.mLines.set(this.mLines.brain, this.linkPositions(lay.nodes));
    const c = this.centroids(lay.nodes);
    this.u.uGBrain.value.forEach((v, i) => v.set(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]));
  }

  private linkPositions(nodes: Float32Array): Float32Array {
    const g = this.graph!;
    const lp = new Float32Array(g.links.length * 6);
    g.links.forEach((l, i) => {
      lp.set(nodes.subarray(l.source * 3, l.source * 3 + 3), i * 6);
      lp.set(nodes.subarray(l.target * 3, l.target * 3 + 3), i * 6 + 3);
    });
    return lp;
  }

  /** Mean note position per layout group (MAX_G slots; overflow slot stays at 0). */
  private centroids(nodes: Float32Array): Float32Array {
    const out = new Float32Array(MAX_G * 3);
    const cnt = new Float32Array(MAX_G);
    const groups = this.ctx?.groups ?? 0;
    this.graph!.nodes.forEach((n, i) => {
      if (groups > MAX_G && n.group >= MAX_G - 1) return;
      const k = Math.min(n.group, MAX_G - 1);
      out[k * 3] += nodes[i * 3]; out[k * 3 + 1] += nodes[i * 3 + 1]; out[k * 3 + 2] += nodes[i * 3 + 2];
      cnt[k]++;
    });
    for (let k = 0; k < MAX_G; k++) if (cnt[k]) for (let q = 0; q < 3; q++) out[k * 3 + q] /= cnt[k];
    return out;
  }

  private applyLayout(snap: boolean) {
    if (!this.ctx || !this.graph || !this.mNodes || !this.mDust || !this.mLines) return;
    const t0 = performance.now();
    const mix = ease(this.morphT);
    for (const a of this.anchorsTo) {
      const from = this.anchorsFrom.get(a.key);
      const cur = new THREE.Vector3(...a.pos);
      if (from && !snap) cur.lerpVectors(from, cur, mix);
      this.anchorsFrom.set(a.key, cur);
    }
    const lay = this.formLayout(this.formId);
    // some forms read best from a particular height (Galaxy from above): ease there,
    // and back to the usual height when leaving them
    const prevPitch = this.layout?.pitch;
    if (!this.dragging && (lay.pitch !== undefined || prevPitch !== undefined)) {
      this.camGoal = { yaw: this.yaw, pitch: lay.pitch ?? 0.22 };
    }
    this.layout = lay;
    this.dustGain = lay.dustGain ?? 1;
    if (this.dust) (this.dust.material as THREE.ShaderMaterial).uniforms.uIntensity.value = this.theme.dustIntensity * this.dustGain * this.dens.dust;
    // group centroids glide with the morph
    const c = this.centroids(lay.nodes);
    this.u.uGFrom.value.forEach((v, i) => {
      if (snap) v.set(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
      else v.lerp(this.u.uGTo.value[i], mix);
    });
    this.u.uGTo.value.forEach((v, i) => v.set(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]));
    this.mNodes.retarget(lay.nodes, mix, snap);
    this.mDust.retarget(lay.dust, mix, snap);
    this.mLines.retarget(this.linkPositions(lay.nodes), mix, snap);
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

  /** A form's layout for the current graph, computed once. */
  private formLayout(id: string): Layout {
    let lay = this.layoutCache.get(id);
    if (!lay) {
      lay = runForm(id, this.ctx!);
      this.recentre(lay);
      this.layoutCache.set(id, lay);
    }
    return lay;
  }

  /** Camera distance at which everything fills the view with a margin. */
  private fitDistance(): number {
    const half = (this.camera.fov * Math.PI) / 360;
    const r = lerp(this.brainFit, this.fit, this.u.uForm.value) * (1 + this.u.uSpread.value * SPREAD);
    const w = Math.max(1, this.host.clientWidth - this.insets.left - this.insets.right);
    const aspect = w / Math.max(1, this.host.clientHeight);
    return (r * 1.12) / Math.sin(half) / Math.min(1, aspect);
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
    for (const an of lay.anchors) an.pos = [an.pos[0] - c[0], an.pos[1] - c[1], an.pos[2] - c[2]];
  }

  /** Radius that holds the notes and ~97% of the dust. */
  private extent(lay: Layout): number {
    let maxR = 1;
    for (let i = 0; i < lay.nodes.length; i += 3) {
      maxR = Math.max(maxR, Math.hypot(lay.nodes[i], lay.nodes[i + 1], lay.nodes[i + 2]));
    }
    const step = Math.max(1, Math.floor(lay.dust.length / 3 / 3000));
    const ds: number[] = [];
    for (let i = 0; i < lay.dust.length; i += 3 * step) ds.push(Math.hypot(lay.dust[i], lay.dust[i + 1], lay.dust[i + 2]));
    ds.sort((a, b) => a - b);
    return Math.max(maxR, ds[Math.floor(ds.length * 0.97)] ?? 0);
  }

  /** Palette slot i: the theme's colours, or shades of the chosen tint. */
  private paletteColor(i: number): THREE.Color {
    if (this.tint === "theme") {
      const p = this.theme.palette;
      return new THREE.Color(p[((i % p.length) + p.length) % p.length]);
    }
    const c = new THREE.Color(this.tint);
    const k = ((i % 7) + 7) % 7;
    return c.offsetHSL(((k % 3) - 1) * 0.03, 0, (k - 3) * 0.055);
  }

  private ramp(t: number): THREE.Color {
    const lo = this.paletteColor(this.tint === "theme" ? 6 : 0).multiplyScalar(0.55);
    const hi = this.paletteColor(0);
    const c = lo.lerp(hi, Math.min(1, t * 1.25));
    return t > 0.8 ? c.lerp(new THREE.Color("#ffffff"), (t - 0.8) * 2) : c;
  }

  private nodeColors(): THREE.Color[] {
    const g = this.graph!, ctx = this.ctx!;
    const areaIdx = new Map(g.stats.byArea.map((a, i) => [a.name, i]));
    const folderIdx = new Map(g.stats.folders.map((f, i) => [f.name, i]));
    const maxDeg = Math.max(1, ...g.nodes.map((n) => n.degree));
    return g.nodes.map((n, i) => {
      switch (this.colorBy) {
        case "folder": return this.paletteColor(folderIdx.get(n.folder) ?? 0);
        case "links": return this.ramp(Math.sqrt(n.degree / maxDeg));
        case "age": return this.ramp(ctx.dateNorm[i]);
        default: return this.paletteColor(areaIdx.get(n.area) ?? 0);
      }
    });
  }

  private applyColors(snap: boolean) {
    if (!this.ctx || !this.graph || !this.mNodes || !this.mDust || !this.mLines) return;
    const g = this.graph;
    const white = new THREE.Color("#ffffff");
    const cols = this.nodeColors();
    const nc = new Float32Array(g.nodes.length * 3);
    cols.forEach((c0, i) => {
      const c = c0.clone().lerp(white, this.theme.coreWhite);
      nc.set([c.r, c.g, c.b], i * 3);
    });
    const dc = new Float32Array(this.ctx.D * 3);
    for (let i = 0; i < this.ctx.D; i++) {
      const a = cols[this.ctx.dustOwner[i]];
      const b = this.ctx.dustLinkB[i];
      const c = b >= 0 ? a.clone().lerp(cols[b], this.ctx.dustRand[i * 6]) : a;
      dc.set([c.r, c.g, c.b], i * 3);
    }
    const lc = new Float32Array(g.links.length * 6);
    g.links.forEach((l, i) => {
      const a = cols[l.source], b = cols[l.target];
      lc.set([a.r, a.g, a.b, b.r, b.g, b.b], i * 6);
    });
    const mix = ease(this.colorT);
    this.mNodes.recolor(nc, mix, snap);
    this.mDust.recolor(dc, mix, snap);
    this.mLines.recolor(lc, mix, snap);
    this.colorT = snap ? 1 : 0;
    this.u.uCMix.value = snap ? 1 : 0;

    // representative colour per layout group (its first note) and per area
    const groups = this.ctx.groups;
    this.groupCss = Array.from({ length: groups }, () => "#ffffff");
    const seen = new Set<number>();
    g.nodes.forEach((n, i) => {
      if (seen.has(n.group)) return;
      seen.add(n.group);
      this.groupCss[n.group] = `#${cols[i].getHexString()}`;
    });
    this.areaCss = g.stats.byArea.map((_, i) =>
      this.colorBy === "area" ? `#${this.paletteColor(i).getHexString()}` : this.firstColorOfArea(i, cols));
    for (const [key, el] of this.labelEls) {
      const a = this.anchorsTo.find((x) => x.key === key);
      if (a && a.group >= 0) el.style.setProperty("--sb-dot", this.groupCss[a.group] ?? "#fff");
    }
  }

  private firstColorOfArea(ai: number, cols: THREE.Color[]): string {
    const name = this.graph!.stats.byArea[ai].name;
    const i = this.graph!.nodes.findIndex((n) => n.area === name);
    return i >= 0 ? `#${cols[i].getHexString()}` : "#ffffff";
  }

  private applyThemeStatics() {
    const t = this.theme;
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.scene.background = vignette(t.bg);
    this.bloom.strength = t.bloom.strength;
    this.bloom.radius = t.bloom.radius;
    this.bloom.threshold = t.bloom.threshold;
    if (this.dust) (this.dust.material as THREE.ShaderMaterial).uniforms.uIntensity.value = t.dustIntensity * this.dustGain * this.dens.dust;
    if (this.lines) (this.lines.material as THREE.ShaderMaterial).uniforms.uOpacity.value = t.linkOpacity * this.dens.line;
    this.host.style.setProperty("--sb-bg", t.bg[2]);
  }

  private applyShow() {
    if (this.nodes) this.nodes.visible = this.show.notes;
    if (this.dust) this.dust.visible = this.show.body;
    if (this.lines) (this.lines.material as THREE.ShaderMaterial).uniforms.uAll.value = this.show.allLinks ? 1 : 0;
    this.labelHost.toggleClass("is-hidden", !this.show.labels);
    this.markHoverLinks();
  }

  /** With "All links" off, only the hovered (or pinned) note's links show. */
  private markHoverLinks() {
    if (!this.lines || !this.graph) return;
    const attr = this.lines.geometry.getAttribute("aLinkHi") as THREE.BufferAttribute;
    const a = attr.array as Float32Array;
    const focus = this.hovered ?? this.pinned;
    this.graph.links.forEach((l, i) => (a[i * 2] = a[i * 2 + 1] = focus !== null && (l.source === focus || l.target === focus) ? 1 : 0));
    attr.needsUpdate = true;
  }

  // ------------------------------------------------------------ frame

  /** Resizes if the host changed size without a ResizeObserver callback (e.g. while hidden). */
  private ensureSize() {
    if (this.host.clientWidth !== this.sizeW || this.host.clientHeight !== this.sizeH) this.resize();
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.sizeW = this.host.clientWidth;
    this.sizeH = this.host.clientHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.camera.aspect = w / h;
    this.applyViewOffset();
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
    const form = this.u.uForm.value, spread = this.u.uSpread.value * SPREAD;

    // group centres right now, then note positions (for picking and labels)
    const gf = this.u.uGFrom.value, gt = this.u.uGTo.value, gb = this.u.uGBrain.value;
    for (let k = 0; k < MAX_G; k++) {
      this.gCur[k].lerpVectors(gf[k], gt[k], mix);
      this.gCur[k].lerpVectors(gb[k], this.gCur[k], form);
    }
    if (this.mNodes && this.graph) {
      const f = this.mNodes.from.array as Float32Array, t = this.mNodes.to.array as Float32Array;
      const b = this.mNodes.brain.array as Float32Array;
      const groups = this.ctx?.groups ?? 0;
      this.graph.nodes.forEach((n, i) => {
        const gi = Math.min(n.group, MAX_G - 1);
        const gc = groups > MAX_G && n.group >= MAX_G - 1 ? null : this.gCur[gi];
        for (let q = 0; q < 3; q++) {
          const k = i * 3 + q;
          const p = lerp(b[k], f[k] + (t[k] - f[k]) * mix, form);
          this.nodeCur[k] = p + (gc ? (q === 0 ? gc.x : q === 1 ? gc.y : gc.z) * spread : 0);
        }
      });
    }

    this.clock += dt;
    if (this.camGoal && !this.dragging) {
      const k = dt === 0 ? 1 : Math.min(1, dt * 3);
      const dy = Math.atan2(Math.sin(this.camGoal.yaw - this.yaw), Math.cos(this.camGoal.yaw - this.yaw));
      this.yaw += dy * k;
      this.pitch += (this.camGoal.pitch - this.pitch) * k;
      if (Math.abs(dy) < 0.002 && Math.abs(this.camGoal.pitch - this.pitch) < 0.002) this.camGoal = null;
    }
    if (this.layout?.planar && form > 0.5) {
      // turn the plane to face the camera, then sway gently
      const face = this.yaw + Math.sin(this.clock * 0.35) * 0.22 * Math.min(1, this.autoRotate / 0.06);
      const cur = this.group.rotation.y;
      const delta = Math.atan2(Math.sin(face - cur), Math.cos(face - cur));
      this.group.rotation.y = dt === 0 ? cur + delta : cur + delta * Math.min(1, dt * 2.5);
    } else if (!this.dragging && this.pinned === null) {
      this.group.rotation.y += this.autoRotate * dt;
    }
    const target = this.fitDistance() * this.zoom;
    this.distNow += (target - this.distNow) * Math.min(1, dt * 4 || 1);
    this.updateCamera();
    if (this.show.labels) this.updateLabels(mix, form, spread);
    if (this.mouse && !this.dragging) this.pick();
    if (this.pinned !== null) {
      const s = this.toScreen(this.pinned);
      this.cb.onPinned?.(s ? this.pinned : null, s?.x ?? 0, s?.y ?? 0);
    }
  }

  private toScreen(i: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(this.nodeCur[i * 3], this.nodeCur[i * 3 + 1], this.nodeCur[i * 3 + 2]);
    v.applyMatrix4(this.group.matrixWorld).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.host.clientWidth, y: (-v.y * 0.5 + 0.5) * this.host.clientHeight };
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

  private updateLabels(mix: number, form: number, spread: number) {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const seen = new Set<string>();
    const v = new THREE.Vector3();
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const items: { el: HTMLElement; x: number; y: number; z: number; dim: boolean; branch: boolean }[] = [];
    const focus = this.u.uFocus.value;
    const byArea = this.graph?.stats.groupedBy === "area";
    // form anchors, plus Brain-only tags (spine dates) while mostly Brain
    const list: Anchor[] = [...this.anchorsTo];
    if (form < 0.5 && this.brainLay) {
      for (const a of this.brainLay.anchors) if (a.group < 0 && !list.some((x) => x.key === a.key)) list.push(a);
    }
    for (const a of list) {
      if (a.group >= MAX_LABELS) continue;
      seen.add(a.key);
      let el = this.labelEls.get(a.key);
      if (!el) {
        el = this.labelHost.createDiv({ cls: a.group >= 0 ? "sb-label" : "sb-label sb-tag" });
        if (a.group >= 0) el.createSpan({ cls: "sb-label-dot" });
        el.createSpan({ cls: "sb-label-text", text: a.text });
        if (a.sub) el.createSpan({ cls: "sb-label-sub", text: a.sub });
        if (a.group >= 0) el.style.setProperty("--sb-dot", this.groupCss[a.group] ?? "#fff");
        this.labelEls.set(a.key, el);
      } else {
        const tx = el.querySelector(".sb-label-text");
        if (tx && tx.textContent !== a.text) tx.textContent = a.text;
        const sb = el.querySelector(".sb-label-sub");
        if (sb && a.sub && sb.textContent !== a.sub) sb.textContent = a.sub;
      }
      const isForm = this.anchorsTo.includes(a);
      v.set(...a.pos);
      if (isForm) {
        const from = this.anchorsFrom.get(a.key);
        if (from) v.lerpVectors(from, v, mix);
        const br = this.brainAnchors.get(a.key);
        if (br && form < 1) v.lerpVectors(br, v, form);
      }
      if (a.group >= 0 && spread > 0) {
        const gc = this.gCur[Math.min(a.group, MAX_G - 1)];
        v.addScaledVector(gc, spread);
      }
      v.applyMatrix4(this.group.matrixWorld);
      const depth = v.distanceTo(this.camera.position);
      v.project(this.camera);
      const dim = focus >= 0 && a.group >= 0 && byArea && a.group !== focus;
      const unborn = this.time !== null && (a.group < 0 || (this.groupBorn[a.group] ?? 0) > this.time + 1e-6);
      items.push({ el, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, z: v.z > 1 || unborn ? Infinity : depth, dim, branch: a.key.startsWith("branch:") });
    }
    items.sort((a, b) => Number(a.branch) - Number(b.branch) || a.z - b.z);
    for (const it of items) {
      if (!Number.isFinite(it.z)) { it.el.style.opacity = "0"; continue; }
      const bw = it.el.offsetWidth || 80, bh = it.el.offsetHeight || 20;
      const box = { x: it.x - bw / 2, y: it.y - bh / 2, w: bw, h: bh };
      const hit = placed.some((p) => box.x < p.x + p.w && box.x + box.w > p.x && box.y < p.y + p.h && box.y + box.h > p.y);
      it.el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) translate(-50%, -50%)`;
      it.el.style.opacity = hit ? (it.branch ? "0" : "0.2") : it.dim ? "0.25" : "1";
      if (!hit) placed.push(box);
    }
    for (const [key, el] of this.labelEls) {
      if (!seen.has(key)) { el.remove(); this.labelEls.delete(key); }
    }
  }

  private pick() {
    if (!this.mouse || !this.graph || !this.show.notes) return;
    this.updateCamera();
    const n = this.graph.nodes.length;
    let best: number | null = null;
    let bestD = 24 * 24;
    let bx = 0, by = 0;
    for (let i = 0; i < n; i++) {
      if (!this.isBorn(i)) continue;
      const s = this.toScreen(i);
      if (!s) continue;
      const d = (s.x - this.mouse.x) ** 2 + (s.y - this.mouse.y) ** 2;
      if (d < bestD) { bestD = d; best = i; bx = s.x; by = s.y; }
    }
    const changed = best !== this.hovered;
    this.hovered = best;
    if (changed && !this.show.allLinks) this.markHoverLinks();
    if (changed || best !== null) this.cb.onHover(best, bx, by);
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
    this.camGoal = null;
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
    if (this.dragMoved <= 4) {
      this.mouse = this.local(e);
      this.pick();
    }
    if (this.dragMoved <= 4 && this.hovered !== null) {
      this.cb.onClick(this.hovered, e);
    }
  };

  private onLeave = () => {
    this.mouse = null;
    const had = this.hovered !== null;
    this.hovered = null;
    if (had && !this.show.allLinks) this.markHoverLinks();
    this.cb.onHover(null, 0, 0);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoomBeforePin = null; // you chose a zoom: keep it after unpinning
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
    cancelAnimationFrame(this.warmId);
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
