import { ItemView, WorkspaceLeaf, debounce, getAllTags, Keymap, Notice, normalizePath, setIcon, TFile } from "obsidian";
import { buildGraph, regroup, SBGraph } from "./data/graph";
import { previewGraph, PREVIEW_LABEL } from "./data/preview";
import { syntheticGraph } from "./data/synthetic";
import { BrainScene } from "./render/scene";
import { getTheme } from "./themes";
import type { SBSettings } from "./settings";
import { TopBar } from "./ui/topbar";
import { LeftPanel } from "./ui/left";
import { ViewPanel } from "./ui/viewpanel";
import { TimeDock } from "./ui/timedock";
import { NoteCard, CardData } from "./ui/notecard";
import type SecondBrainPlugin from "./main";

export const VIEW_TYPE = "keegan-second-brain-view";

type Width = "wide" | "mid" | "narrow";
const WIDE = 1100;
const NARROW = 760;

export class SecondBrainView extends ItemView {
  scene: BrainScene | null = null;
  graph: SBGraph | null = null;
  private base: SBGraph | null = null;
  private hoverCard!: NoteCard;
  private pinCard!: NoteCard;
  private pinnedIndex: number | null = null;
  /** note path → excerpt, read once per modification */
  private excerpts = new Map<string, { mtime: number; text: string }>();
  private badgeEl!: HTMLElement;
  private top!: TopBar;
  private left!: LeftPanel;
  private right!: ViewPanel;
  private leftTab!: HTMLElement;
  private width: Width | null = null;
  /** what is open right now; persisted only at full width */
  private shown = { left: true, view: true };
  private hovering = false;
  private dock!: TimeDock;
  /** time-travel lookups: notes and links sorted by when they appear */
  private tl = { noteT: new Float32Array(0), linkT: new Float32Array(0), order: [] as number[] };

  constructor(leaf: WorkspaceLeaf, private plugin: SecondBrainPlugin) {
    super(leaf);
  }

  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Second Brain";
  }
  getIcon() {
    return "brain-circuit";
  }

  private get s(): SBSettings {
    return this.plugin.settings;
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("sb-root");
    const stage = root.createDiv({ cls: "sb-stage" });
    const labels = root.createDiv({ cls: "sb-labels" });
    this.hoverCard = new NoteCard(root, false);
    this.pinCard = new NoteCard(root, true, {
      onOpen: (newTab) => this.pinnedIndex !== null && this.openNote(this.pinnedIndex, newTab),
      onClose: () => this.scene?.flyTo(null),
    });
    this.pinCard.el.addEventListener("wheel", (e) => e.stopPropagation());
    this.badgeEl = root.createDiv({ cls: "sb-badge", text: `Preview · ${PREVIEW_LABEL}` });

    this.scene = new BrainScene(
      stage,
      labels,
      {
        onHover: (i, x, y) => this.showHover(i, x, y),
        onClick: (i, evt) => (this.graph?.source === "preview" ? this.scene?.flyTo(i) : this.openNote(i, Keymap.isModEvent(evt) !== false)),
        onPinned: (i, x, y) => this.showPin(i, x, y),
      },
      (zoom) => this.plugin.update({ zoom })
    );

    this.top = new TopBar(root, {
      onSearch: (q) => this.search(q),
      onSearchEnter: (q) => this.searchGo(q),
      onSearchClear: () => this.search(""),
      onScreenshot: () => this.screenshot(),
      onReset: () => this.scene?.resetCamera(),
      onToggleView: () => this.setOpen({ view: !this.shown.view }),
      onToggleChrome: () => this.plugin.update({ panels: { ...this.s.panels, chrome: !this.s.panels.chrome } }),
      onTimeTravel: () => this.timeTravel(!this.dock.open),
      onOriginFilter: () => {
        const next = this.s.originFilter === "all" ? "human" : "all";
        this.plugin.update({ originFilter: next });
      },
    });
    this.dock = new TimeDock(root, {
      onTime: (t) => this.atTime(t),
      onClose: () => this.timeTravel(false),
    });
    this.register(() => this.dock.destroy());
    this.left = new LeftPanel(root, {
      onFocusArea: (i) => this.scene?.setFocusArea(i),
      onOpenTop: (i, e) => (this.graph?.source === "preview" ? this.scene?.flyTo(i) : this.openNote(i, Keymap.isModEvent(e) !== false)),
      onToggleScan: (open) => this.plugin.update({ panels: { ...this.s.panels, scanOpen: open } }),
      onCollapse: () => this.setOpen({ left: false }),
    });
    this.leftTab = root.createEl("button", { cls: "sb-left-tab sb-chrome", attr: { "aria-label": "Show areas panel" } });
    setIcon(this.leftTab.createSpan({ cls: "sb-pill-icon" }), "panel-left-open");
    this.leftTab.createSpan({ text: "Areas" });
    this.leftTab.addEventListener("click", () => this.setOpen({ left: true }));
    this.right = new ViewPanel(root, this.s, {
      update: (patch) => this.plugin.update(patch),
      onClose: () => this.setOpen({ view: false }),
    });
    // panels catch their own pointer events, so dragging on them never turns the brain
    for (const el of [this.top.el, this.left.el, this.right.el, this.leftTab, this.dock.el]) {
      el.addEventListener("wheel", (e) => e.stopPropagation());
    }

    this.applySettings(this.s, false);

    const rebuild = debounce(() => this.rebuild(), 800, true);
    this.registerEvent(this.app.metadataCache.on("resolved", () => !this.plugin.offline && rebuild()));
    this.registerEvent(this.app.vault.on("create", () => !this.plugin.offline && rebuild()));
    this.registerEvent(this.app.vault.on("delete", () => !this.plugin.offline && rebuild()));
    this.registerEvent(this.app.vault.on("rename", () => !this.plugin.offline && rebuild()));
    this.registerDomEvent(document, "keydown", (e) => this.onKey(e));
    const ro = new ResizeObserver(() => this.applyWidth());
    ro.observe(root);
    this.register(() => ro.disconnect());

    this.rebuild();
    this.applyWidth();
  }

  async onClose() {
    this.scene?.dispose();
    this.scene = null;
  }

  onResize() {
    this.scene?.resize();
    this.applyWidth();
  }

  // ------------------------------------------------------------ settings → scene + UI

  /** Push (part of) the settings into the scene and the panels. */
  applySettings(p: Partial<SBSettings>, animate = true) {
    const sc = this.scene;
    if (!sc) return;
    const s = this.s;
    let refreshLeft = false;
    if (p.theme !== undefined) {
      const t = getTheme(s.theme);
      sc.setTheme(t, animate);
      this.contentEl.style.setProperty("--sb-accent", t.accent);
      this.contentEl.style.setProperty("--sb-accent-soft", `${t.accent}33`);
      refreshLeft = true;
    }
    if (p.form !== undefined) {
      if (animate) sc.setForm(s.form, true);
      else sc.formId = s.form;
      refreshLeft = true;
    }
    if (p.zoom !== undefined && !animate) sc.setZoom(s.zoom);
    if (p.brain !== undefined) sc.setBlend(s.brain);
    if (p.spread !== undefined) sc.setSpread(s.spread);
    if (p.colorBy !== undefined) { sc.setColorBy(s.colorBy, animate); refreshLeft = true; }
    if (p.tint !== undefined) { sc.setTint(s.tint, animate); refreshLeft = true; }
    if (p.show !== undefined) sc.setShow(s.show);
    if (p.turning !== undefined || p.speed !== undefined) sc.setMotion(s.turning, s.speed);
    if (p.speed !== undefined && this.dock) this.dock.speed = s.speed;
    if (p.pointSize !== undefined) sc.setPointSize(s.pointSize);
    if (p.originFilter !== undefined) {
      this.top?.setOriginFilter(s.originFilter);
      if (animate) this.rebuild();
    }
    if (p.groupBy !== undefined && animate && this.base) this.useGraph(regroup(this.base, s.groupBy));
    if (p.panels !== undefined) {
      this.contentEl.toggleClass("sb-no-chrome", !s.panels.chrome);
      this.top?.setChrome(s.panels.chrome);
      if (this.width) this.paintOpen();
    }
    this.right?.sync(s);
    if (refreshLeft && animate) this.renderLeft();
  }

  // ------------------------------------------------------------ data

  rebuild() {
    if (!this.scene) return;
    const p = this.plugin;
    this.base = p.synthetic ? syntheticGraph(p.synthetic) : p.preview ? previewGraph() : buildGraph(this.app, this.s);
    this.badgeEl.setText(p.synthetic ? `Scale test · ${p.synthetic.toLocaleString()} made-up notes` : `Preview · ${PREVIEW_LABEL}`);
    this.badgeEl.toggleClass("is-visible", p.offline);
    this.useGraph(regroup(this.base, this.s.groupBy));
  }

  private useGraph(g: SBGraph) {
    if (!this.scene) return;
    if (this.graph && (this.graph.nodes.length !== g.nodes.length || this.graph.nodes.some((n, i) => n.id !== g.nodes[i].id))) {
      this.scene.flyTo(null);
      this.hoverCard.hide();
    }
    this.graph = g;
    this.scene.setGraph(g);
    this.top.setCounts(g.stats.notes, g.stats.links);
    const q = this.top.input.value;
    if (q) this.search(q);
    this.renderLeft();
    this.indexTimeline();
    if (this.dock.open) this.atTime(this.dock.t);
  }

  // ------------------------------------------------------------ time travel

  private indexTimeline() {
    const g = this.graph, sc = this.scene;
    if (!g || !sc) return;
    const dn = sc.bornTimes;
    const order = g.nodes.map((_, i) => i).sort((a, b) => dn[a] - dn[b] || a - b);
    const linkT = Float32Array.from(g.links, (l) => Math.max(dn[l.source], dn[l.target])).sort();
    this.tl = { noteT: Float32Array.from(order, (i) => dn[i]), linkT, order };
  }

  /** How many values in a sorted array are <= t. */
  private countUpTo(a: Float32Array, t: number) {
    let lo = 0, hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m] <= t + 1e-6) lo = m + 1;
      else hi = m;
    }
    return lo;
  }

  toggleTimeTravel() {
    this.timeTravel(!this.dock.open);
  }

  private timeTravel(on: boolean) {
    if (!this.scene || !this.graph) return;
    this.dock.speed = this.s.speed;
    this.dock.show(on);
    this.top.setTimeOpen(on);
    this.contentEl.toggleClass("sb-timetravel", on);
    if (on) {
      this.dock.set(0);
      this.dock.play();
    } else {
      this.scene.setTime(null);
      const s = this.graph.stats;
      this.left.setScan(s.notes, s.links);
    }
  }

  private atTime(t: number) {
    const g = this.graph;
    if (!g || !this.scene) return;
    this.scene.setTime(t);
    const notes = this.countUpTo(this.tl.noteT, t);
    const links = this.countUpTo(this.tl.linkT, t);
    this.left.setScan(notes, links);
    const newest = notes > 0 ? g.nodes[this.tl.order[notes - 1]].created : g.stats.oldest;
    const d = new Date(newest);
    const date = d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    this.dock.setReadout(date, `${notes.toLocaleString()} of ${g.stats.notes.toLocaleString()} notes`);
  }

  private renderLeft() {
    if (!this.graph || !this.scene) return;
    this.left.render(this.graph, this.scene.areaCss, this.s.form, this.s.panels.scanOpen);
    if (this.dock?.open) this.atTime(this.dock.t);
  }

  // ------------------------------------------------------------ panels and width

  private applyWidth() {
    const w = this.contentEl.clientWidth;
    if (!w) return;
    const next: Width = w >= WIDE ? "wide" : w >= NARROW ? "mid" : "narrow";
    if (next === this.width) return;
    this.width = next;
    this.contentEl.removeClass("sb-w-wide", "sb-w-mid", "sb-w-narrow");
    this.contentEl.addClass(`sb-w-${next}`);
    // each width starts from its own rule; full width restores what you chose there
    this.shown = {
      left: next === "wide" ? this.s.panels.left : false,
      view: next === "narrow" ? false : next === "mid" ? false : this.s.panels.view,
    };
    this.paintOpen();
  }

  private setOpen(p: Partial<{ left: boolean; view: boolean }>) {
    this.shown = { ...this.shown, ...p };
    this.paintOpen();
    if (this.width === "wide") this.plugin.update({ panels: { ...this.s.panels, ...this.shown } });
  }

  private paintOpen() {
    this.contentEl.toggleClass("sb-left-open", this.shown.left);
    this.contentEl.toggleClass("sb-view-open", this.shown.view);
    this.top?.setViewOpen(this.shown.view);
    // at full width the panels sit beside the brain; narrower, they float over it
    const docked = this.width === "wide" && this.s.panels.chrome;
    const il = docked && this.shown.left ? 256 : 0, ir = docked && this.shown.view ? 260 : 0;
    this.scene?.setInsets(il, ir);
    this.contentEl.style.setProperty("--sb-inset-l", `${il}px`);
    this.contentEl.style.setProperty("--sb-inset-r", `${ir}px`);
  }

  private onKey(e: KeyboardEvent) {
    if (this.app.workspace.getActiveViewOfType(SecondBrainView) !== this) return;
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!this.s.panels.chrome) this.plugin.update({ panels: { ...this.s.panels, chrome: true } });
      this.top.input.focus();
      this.top.input.select();
    } else if (e.key === "Escape" && !typing && this.dock.open) {
      this.timeTravel(false);
    } else if (e.key === "Escape" && !typing && this.shown.view) {
      this.setOpen({ view: false });
    } else if (e.key === " " && !typing && this.dock.open) {
      e.preventDefault();
      if (this.dock.playing) this.dock.pause();
      else this.dock.play();
    }
  }

  // ------------------------------------------------------------ search

  private matches(q: string): number[] {
    const g = this.graph;
    const needle = q.trim().toLowerCase();
    if (!g || !needle) return [];
    const scored: [number, number][] = [];
    g.nodes.forEach((n, i) => {
      const t = n.title.toLowerCase();
      let score = -1;
      if (t === needle) score = 4;
      else if (t.startsWith(needle)) score = 3;
      else if (t.includes(needle)) score = 2;
      else if (n.area.toLowerCase().includes(needle) || n.folder.toLowerCase().includes(needle)) score = 1;
      if (score >= 0) scored.push([i, score * 1000 + n.degree]);
    });
    return scored.sort((a, b) => b[1] - a[1]).map(([i]) => i);
  }

  private search(q: string) {
    const hits = this.matches(q);
    const on = !!q.trim();
    this.scene?.setSearch(on ? new Set(hits) : null);
    this.contentEl.toggleClass("sb-searching", on);
    if (!on) this.scene?.flyTo(null);
  }

  private searchGo(q: string) {
    const hits = this.matches(q);
    if (!hits.length) {
      new Notice(`No notes match "${q}"`);
      return;
    }
    this.scene?.flyTo(hits[0]);
  }

  // ------------------------------------------------------------ screenshot

  private async screenshot() {
    if (!this.scene) return;
    const canvas = this.scene.snapshot();
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/png"));
    if (!blob) return;
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`;
    const dir = "Second Brain/screenshots";
    if (!this.app.vault.getFolderByPath(dir)) await this.app.vault.createFolder(dir).catch(() => undefined);
    let path = normalizePath(`${dir}/${stamp}.png`);
    for (let k = 2; this.app.vault.getAbstractFileByPath(path); k++) path = normalizePath(`${dir}/${stamp} (${k}).png`);
    await this.app.vault.createBinary(path, await blob.arrayBuffer());
    new Notice(`Saved ${path}`);
  }

  // ------------------------------------------------------------ hover / open

  /** Everything the card shows, from the graph and the metadata cache (no file read). */
  private cardData(i: number): CardData {
    const g = this.graph!, n = g.nodes[i];
    const areaIdx = g.stats.byArea.findIndex((a) => a.name === n.area);
    const dir = n.id.includes("/") ? n.id.slice(0, n.id.lastIndexOf("/")) : "";
    const place = dir && dir !== n.area ? `${n.area} · ${dir}` : n.area;
    let tags: string[] = [];
    let excerpt: string | null = "";
    if (g.source === "vault") {
      const file = this.app.vault.getFileByPath(n.id);
      const cache = file ? this.app.metadataCache.getFileCache(file) : null;
      tags = cache ? [...new Set(getAllTags(cache) ?? [])] : [];
      const hit = file ? this.excerpts.get(file.path) : undefined;
      excerpt = file && hit && hit.mtime === file.stat.mtime ? hit.text : file ? null : "";
    }
    return {
      title: n.title,
      dot: this.scene?.areaCss[areaIdx] ?? "#fff",
      place,
      excerpt,
      tags,
      created: n.created,
      modified: n.modified,
      links: n.degree,
      provenance: n.provenance,
    };
  }

  /** Read the note once per change, strip markdown, keep ~140 characters. */
  private async loadExcerpt(i: number, card: NoteCard) {
    const n = this.graph?.nodes[i];
    if (!n || this.graph?.source !== "vault") return;
    const file = this.app.vault.getFileByPath(n.id);
    if (!(file instanceof TFile)) return;
    const hit = this.excerpts.get(file.path);
    if (hit && hit.mtime === file.stat.mtime) return;
    const raw = await this.app.vault.cachedRead(file);
    const text = plainExcerpt(raw, this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0);
    this.excerpts.set(file.path, { mtime: file.stat.mtime, text });
    card.setExcerpt(n.id, text);
  }

  private showHover(i: number | null, x: number, y: number) {
    this.hovering = i !== null;
    if (this.pinnedIndex !== null) {
      this.hoverCard.hide();
      return;
    }
    if (i === null || !this.graph) {
      this.hoverCard.hide();
      return;
    }
    const key = this.graph.nodes[i].id;
    const fresh = !this.hoverCard.visible || this.hoverCard.el.dataset.key !== key;
    this.hoverCard.el.dataset.key = key;
    this.hoverCard.show(key, () => this.cardData(i), x, y);
    if (fresh) void this.loadExcerpt(i, this.hoverCard);
  }

  private showPin(i: number | null, x: number, y: number) {
    const was = this.pinnedIndex;
    this.pinnedIndex = i;
    if (i === null || !this.graph) {
      this.pinCard.reset();
      return;
    }
    const key = this.graph.nodes[i].id;
    this.pinCard.show(key, () => this.cardData(i), x, y);
    if (was !== i) void this.loadExcerpt(i, this.pinCard);
  }

  /** Reveal the note if it is open already, else open it in a new tab; never replaces the brain. */
  openNote(i: number, newTab = false) {
    const n = this.graph?.nodes[i];
    if (!n || this.graph?.source === "preview") return;
    const file = this.app.vault.getFileByPath(n.id);
    if (!file) return;
    if (!newTab) {
      let found: WorkspaceLeaf | null = null;
      this.app.workspace.iterateAllLeaves((l) => {
        if (!found && (l.view as { file?: { path: string } }).file?.path === n.id) found = l;
      });
      if (found) {
        this.app.workspace.setActiveLeaf(found, { focus: true });
        this.app.workspace.revealLeaf(found);
        return;
      }
    }
    this.app.workspace.getLeaf("tab").openFile(file);
  }
}

/** Markdown → a short plain-text preview. */
export function plainExcerpt(raw: string, bodyStart: number, max = 140): string {
  let t = raw.slice(bodyStart);
  t = t
    .replace(/^---[\s\S]*?\n---\n?/, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/%%[\s\S]*?%%/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[\[[^\]]*\]\]/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, (_, a: string) => a.split("#")[0].split("/").pop() ?? a)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]\s+\[.\]|[-*+]|\d+\.)\s*/gm, "")
    .replace(/[*_~=`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, "") + "…";
  return t;
}
