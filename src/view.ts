import { ItemView, WorkspaceLeaf, debounce, Keymap } from "obsidian";
import { buildGraph, SBGraph } from "./data/graph";
import { previewGraph, PREVIEW_LABEL } from "./data/preview";
import { BrainScene } from "./render/scene";
import { getTheme } from "./themes";
import type SecondBrainPlugin from "./main";

export const VIEW_TYPE = "second-brain-view";

export class SecondBrainView extends ItemView {
  scene: BrainScene | null = null;
  graph: SBGraph | null = null;
  private hoverEl!: HTMLElement;
  private badgeEl!: HTMLElement;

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

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("sb-root");
    const stage = root.createDiv({ cls: "sb-stage" });
    const labels = root.createDiv({ cls: "sb-labels" });
    this.hoverEl = root.createDiv({ cls: "sb-hover" });
    this.badgeEl = root.createDiv({ cls: "sb-badge", text: `Preview · ${PREVIEW_LABEL}` });

    const s = this.plugin.settings;
    this.scene = new BrainScene(
      stage,
      labels,
      {
        onHover: (i, x, y) => this.showHover(i, x, y),
        onClick: (i, evt) => this.openNote(i, evt),
      },
      (zoom) => this.plugin.update({ zoom })
    );
    this.scene.formId = s.form;
    this.scene.setTheme(getTheme(s.theme), false);
    this.scene.setZoom(s.zoom);

    const rebuild = debounce(() => this.rebuild(), 800, true);
    this.registerEvent(this.app.metadataCache.on("resolved", () => !this.plugin.preview && rebuild()));
    this.registerEvent(this.app.vault.on("create", () => !this.plugin.preview && rebuild()));
    this.registerEvent(this.app.vault.on("delete", () => !this.plugin.preview && rebuild()));
    this.registerEvent(this.app.vault.on("rename", () => !this.plugin.preview && rebuild()));

    this.rebuild();
  }

  async onClose() {
    this.scene?.dispose();
    this.scene = null;
  }

  onResize() {
    this.scene?.resize();
  }

  rebuild() {
    if (!this.scene) return;
    this.graph = this.plugin.preview ? previewGraph() : buildGraph(this.app, this.plugin.settings);
    this.badgeEl.toggleClass("is-visible", this.plugin.preview);
    this.scene.setGraph(this.graph);
  }

  private showHover(i: number | null, x: number, y: number) {
    if (i === null || !this.graph) {
      this.hoverEl.removeClass("is-visible");
      return;
    }
    const n = this.graph.nodes[i];
    this.hoverEl.setText(n.title);
    this.hoverEl.style.left = `${x}px`;
    this.hoverEl.style.top = `${y}px`;
    this.hoverEl.addClass("is-visible");
  }

  private openNote(i: number, evt: MouseEvent) {
    const n = this.graph?.nodes[i];
    if (!n || this.graph?.source === "preview") return;
    const file = this.app.vault.getFileByPath(n.id);
    if (!file) return;
    // Never replace the brain view itself. Plain click: reveal the note if it
    // is already open, otherwise open it in a new tab. Mod-click: always a new tab.
    if (!Keymap.isModEvent(evt)) {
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
