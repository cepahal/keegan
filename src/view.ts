import { ItemView, WorkspaceLeaf, debounce, Keymap } from "obsidian";
import { buildGraph, SBGraph } from "./data/graph";
import { BrainScene } from "./render/scene";

export const VIEW_TYPE = "second-brain-view";

export class SecondBrainView extends ItemView {
  private scene: BrainScene | null = null;
  private graph: SBGraph | null = null;
  private hoverEl!: HTMLElement;

  constructor(leaf: WorkspaceLeaf) {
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
    this.hoverEl = root.createDiv({ cls: "sb-hover" });

    this.scene = new BrainScene(stage, {
      onHover: (i, x, y) => this.showHover(i, x, y),
      onClick: (i, evt) => this.openNote(i, evt),
    });

    const rebuild = debounce(() => this.rebuild(), 800, true);
    this.registerEvent(this.app.metadataCache.on("resolved", rebuild));
    this.registerEvent(this.app.vault.on("create", rebuild));
    this.registerEvent(this.app.vault.on("delete", rebuild));
    this.registerEvent(this.app.vault.on("rename", rebuild));

    this.rebuild();
  }

  async onClose() {
    this.scene?.dispose();
    this.scene = null;
  }

  onResize() {
    this.scene?.resize();
  }

  private rebuild() {
    if (!this.scene) return;
    this.graph = buildGraph(this.app);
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
    if (!n) return;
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
