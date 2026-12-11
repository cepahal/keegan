import { Notice, Plugin, WorkspaceLeaf, debounce } from "obsidian";
import { SecondBrainView, VIEW_TYPE } from "./view";
import { buildGraph } from "./data/graph";
import { FORMS } from "./forms/forms";
import { THEMES } from "./themes";
import { mergeSettings, SBSettings } from "./settings";

export default class SecondBrainPlugin extends Plugin {
  settings: SBSettings = mergeSettings(null);
  preview = false;
  /** dev scale test: number of synthetic notes shown instead of the vault, 0 = off */
  synthetic = 0;
  /** showing something other than this vault (kepano preview or scale test) */
  get offline() {
    return this.preview || this.synthetic > 0;
  }
  private saveSoon = debounce(() => this.saveData(this.settings), 400, true);

  async onload() {
    this.settings = mergeSettings(await this.loadData());

    this.registerView(VIEW_TYPE, (leaf) => new SecondBrainView(leaf, this));

    this.addRibbonIcon("brain-circuit", "Open Second Brain", () => this.openView());
    this.addCommand({ id: "open", name: "Open Second Brain", callback: () => this.openView() });

    for (const f of FORMS) {
      this.addCommand({ id: `form-${f.id}`, name: `Form → ${f.label}`, callback: () => this.update({ form: f.id }) });
    }
    for (const t of THEMES) {
      this.addCommand({ id: `theme-${t.id}`, name: `Theme → ${t.label}`, callback: () => this.update({ theme: t.id }) });
    }
    this.addCommand({
      id: "preview-kepano",
      name: "Preview kepano vault (toggle)",
      callback: () => {
        this.preview = !this.preview;
        this.synthetic = 0;
        this.views().forEach((v) => v.rebuild());
        new Notice(this.preview ? "Second Brain: previewing kepano's vault" : "Second Brain: back to your vault");
      },
    });
    this.addCommand({
      id: "time-travel",
      name: "Time travel (toggle)",
      callback: async () => {
        await this.openView();
        this.views()[0]?.toggleTimeTravel();
      },
    });
    this.addCommand({
      id: "scale-test",
      name: "Scale test: 2,000 made-up notes (toggle, dev)",
      callback: () => {
        this.synthetic = this.synthetic ? 0 : 2000;
        this.preview = false;
        this.views().forEach((v) => v.rebuild());
      },
    });
    this.addCommand({
      id: "log-stats",
      name: "Log graph stats (dev)",
      callback: () => console.log("[second-brain] stats", buildGraph(this.app, this.settings).stats),
    });
  }

  onunload() {
    this.saveSoon.run();
  }

  views(): SecondBrainView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE)
      .map((l) => l.view)
      .filter((v): v is SecondBrainView => v instanceof SecondBrainView);
  }

  /** Change settings, push the change to every open brain, and save shortly after. */
  update(patch: Partial<SBSettings>) {
    Object.assign(this.settings, patch);
    this.views().forEach((v) => v.applySettings(patch));
    this.saveSoon();
  }

  /** Save right away (tests and shutdown). */
  async flush() {
    this.saveSoon.cancel();
    await this.saveData(this.settings);
  }

  async openView() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf: WorkspaceLeaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
}
