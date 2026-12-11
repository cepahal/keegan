import { Plugin, WorkspaceLeaf } from "obsidian";
import { SecondBrainView, VIEW_TYPE } from "./view";
import { buildGraph } from "./data/graph";

export default class SecondBrainPlugin extends Plugin {
  async onload() {
    this.registerView(VIEW_TYPE, (leaf) => new SecondBrainView(leaf));

    this.addRibbonIcon("brain-circuit", "Open Second Brain", () => this.openView());
    this.addCommand({
      id: "open",
      name: "Open Second Brain",
      callback: () => this.openView(),
    });
    this.addCommand({
      id: "log-stats",
      name: "Log graph stats (dev)",
      callback: () => {
        const g = buildGraph(this.app);
        console.log("[second-brain] stats", g.stats);
      },
    });
  }

  async openView() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf: WorkspaceLeaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
}
