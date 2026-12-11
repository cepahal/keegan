import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { SBGraph } from "../data/graph";
import { forceLayout, rng, hash } from "./layout";

export interface SceneCallbacks {
  onHover(index: number | null, x: number, y: number): void;
  onClick(index: number, evt: MouseEvent): void;
}

const PALETTE = ["#ff4fd8", "#4fd8ff", "#a66bff", "#ff6b9a", "#6b8cff", "#f2e9ff", "#ff9f4f", "#4fffb0"];

const POINT_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  uniform float uScale;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (uScale / -mv.z);
    vColor = aColor;
  }
`;

const POINT_FRAG = /* glsl */ `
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

function pointMaterial(intensity: number, pixelRatio: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: pixelRatio },
      uScale: { value: 320 },
      uIntensity: { value: intensity },
    },
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function vignetteTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(256, 230, 10, 256, 256, 380);
  g.addColorStop(0, "#2a0f3a");
  g.addColorStop(0.45, "#150820");
  g.addColorStop(1, "#050307");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function gauss(r: () => number) {
  // Box–Muller
  const u = Math.max(r(), 1e-6);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

export class BrainScene {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 1, 5000);
  private group = new THREE.Group();
  private nodes: THREE.Points | null = null;
  private dust: THREE.Points | null = null;
  private lines: THREE.LineSegments | null = null;
  private positions: Float32Array<ArrayBuffer> = new Float32Array(0);
  private raf = 0;
  private last = performance.now();
  private resizeObs: ResizeObserver;
  private disposed = false;

  // orbit
  private yaw = 0.6;
  private pitch = 0.25;
  private dist = 360;
  private dragging = false;
  private dragMoved = 0;
  private lastX = 0;
  private lastY = 0;
  private mouse: { x: number; y: number } | null = null;
  private hovered: number | null = null;

  autoRotate = 0.06; // rad/sec

  constructor(private host: HTMLElement, private cb: SceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(this.renderer.domElement);

    this.scene.background = vignetteTexture();
    this.scene.add(this.group);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.15, 0.55, 0.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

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

  setGraph(g: SBGraph) {
    this.clearObjects();
    const n = g.nodes.length;
    this.positions = forceLayout(g);
    const pr = this.renderer.getPixelRatio();

    const folderColor = new Map<string, THREE.Color>();
    g.stats.folders.forEach((f, i) =>
      folderColor.set(f.name, new THREE.Color(PALETTE[i % PALETTE.length]))
    );
    const colorOf = (i: number) => folderColor.get(g.nodes[i].folder) ?? new THREE.Color("#ffffff");

    // Notes
    const nGeo = new THREE.BufferGeometry();
    const nCol = new Float32Array(n * 3);
    const nSize = new Float32Array(n);
    for (const node of g.nodes) {
      const c = colorOf(node.index).clone().lerp(new THREE.Color("#ffffff"), 0.35);
      nCol.set([c.r, c.g, c.b], node.index * 3);
      nSize[node.index] = 9 + Math.sqrt(node.degree) * 4;
    }
    nGeo.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    nGeo.setAttribute("aColor", new THREE.BufferAttribute(nCol, 3));
    nGeo.setAttribute("aSize", new THREE.BufferAttribute(nSize, 1));
    this.nodes = new THREE.Points(nGeo, pointMaterial(1.0, pr));
    this.group.add(this.nodes);

    // Dust: a cloud around each note plus a sprinkle along each link.
    const dustPos: number[] = [];
    const dustCol: number[] = [];
    const dustSize: number[] = [];
    for (const node of g.nodes) {
      const r = rng(hash(node.id) ^ 0x9e3779b9);
      const count = 140 + Math.min(node.degree, 20) * 24;
      const sigma = 9 + Math.sqrt(node.degree) * 4;
      const c = colorOf(node.index);
      const p = node.index * 3;
      for (let k = 0; k < count; k++) {
        dustPos.push(
          this.positions[p] + gauss(r) * sigma,
          this.positions[p + 1] + gauss(r) * sigma,
          this.positions[p + 2] + gauss(r) * sigma
        );
        dustCol.push(c.r, c.g, c.b);
        dustSize.push(1.5 + r() * 2.5);
      }
    }
    for (const l of g.links) {
      const r = rng((l.source * 73856093) ^ (l.target * 19349663));
      const a = l.source * 3, b = l.target * 3;
      const c = colorOf(l.source).clone().lerp(colorOf(l.target), 0.5);
      for (let k = 0; k < 24; k++) {
        const t = r();
        dustPos.push(
          this.positions[a] + (this.positions[b] - this.positions[a]) * t + gauss(r) * 1.5,
          this.positions[a + 1] + (this.positions[b + 1] - this.positions[a + 1]) * t + gauss(r) * 1.5,
          this.positions[a + 2] + (this.positions[b + 2] - this.positions[a + 2]) * t + gauss(r) * 1.5
        );
        dustCol.push(c.r, c.g, c.b);
        dustSize.push(1.5 + r() * 1.5);
      }
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute("position", new THREE.Float32BufferAttribute(dustPos, 3));
    dGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(dustCol, 3));
    dGeo.setAttribute("aSize", new THREE.Float32BufferAttribute(dustSize, 1));
    this.dust = new THREE.Points(dGeo, pointMaterial(0.75, pr));
    this.group.add(this.dust);

    // Links
    const lPos = new Float32Array(g.links.length * 6);
    const lCol = new Float32Array(g.links.length * 6);
    g.links.forEach((l, i) => {
      lPos.set(this.positions.subarray(l.source * 3, l.source * 3 + 3), i * 6);
      lPos.set(this.positions.subarray(l.target * 3, l.target * 3 + 3), i * 6 + 3);
      const a = colorOf(l.source), b = colorOf(l.target);
      lCol.set([a.r, a.g, a.b, b.r, b.g, b.b], i * 6);
    });
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute("position", new THREE.BufferAttribute(lPos, 3));
    lGeo.setAttribute("color", new THREE.BufferAttribute(lCol, 3));
    this.lines = new THREE.LineSegments(
      lGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.group.add(this.lines);

    // Frame the camera on the graph.
    let maxR = 1;
    for (let i = 0; i < n; i++) {
      const x = this.positions[i * 3], y = this.positions[i * 3 + 1], z = this.positions[i * 3 + 2];
      maxR = Math.max(maxR, Math.sqrt(x * x + y * y + z * z));
    }
    this.dist = Math.max(120, maxR * 2.3);
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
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

    if (!this.dragging) this.group.rotation.y += this.autoRotate * dt;
    this.updateCamera();

    // keep uScale right after first graph load
    const s = this.nodes && (this.nodes.material as THREE.ShaderMaterial).uniforms.uScale;
    if (s && s.value === 320) this.resize();

    if (this.mouse && !this.dragging) this.pick();
    this.composer.render(dt);
  };

  private updateCamera() {
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      Math.sin(this.yaw) * cp * this.dist,
      Math.sin(this.pitch) * this.dist,
      Math.cos(this.yaw) * cp * this.dist
    );
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.group.updateMatrixWorld();
  }

  private pick() {
    if (!this.mouse) return;
    this.updateCamera();
    const n = this.positions.length / 3;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const v = new THREE.Vector3();
    let best: number | null = null;
    let bestD = 14 * 14;
    let bx = 0, by = 0;
    for (let i = 0; i < n; i++) {
      v.set(this.positions[i * 3], this.positions[i * 3 + 1], this.positions[i * 3 + 2]);
      v.applyMatrix4(this.group.matrixWorld).project(this.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      const d = (sx - this.mouse.x) ** 2 + (sy - this.mouse.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
        bx = sx;
        by = sy;
      }
    }
    if (best !== this.hovered || best !== null) {
      this.hovered = best;
      this.cb.onHover(best, bx, by);
    }
  }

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
    if (!this.dragging) {
      this.pick();
      return;
    }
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
    this.dist = Math.max(30, Math.min(3000, this.dist * Math.exp(e.deltaY * 0.001)));
  };

  private clearObjects() {
    for (const o of [this.nodes, this.dust, this.lines]) {
      if (!o) continue;
      this.group.remove(o);
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.nodes = this.dust = this.lines = null;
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
