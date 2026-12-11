import { Notice, Plugin, WorkspaceLeaf } from "obsidian";
import { SecondBrainView, VIEW_TYPE } from "./view";
import { buildGraph } from "./data/graph";
import { FORMS } from "./forms/forms";
import { THEMES, getTheme } from "./themes";
import { DEFAULT_SETTINGS, SBSettings } from "./settings";

export default class SecondBrainPlugin extends Plugin {
  settings: SBSettings = { ...DEFAULT_SETTINGS };
  preview = false;

  async onload() {
    const saved = (await this.loadData()) ?? {};
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...saved,
      folderAreas: { ...DEFAULT_SETTINGS.folderAreas, ...(saved.folderAreas ?? {}) },
      fileAreas: { ...DEFAULT_SETTINGS.fileAreas, ...(saved.fileAreas ?? {}) },
    };

    this.registerView(VIEW_TYPE, (leaf) => new SecondBrainView(leaf, this));

    this.addRibbonIcon("brain-circuit", "Open Second Brain", () => this.openView());
    this.addCommand({ id: "open", name: "Open Second Brain", callback: () => this.openView() });

    for (const f of FORMS) {
      this.addCommand({
        id: `form-${f.id}`,
        name: `Form → ${f.label}`,
        callback: () => this.setForm(f.id),
      });
    }
    for (const t of THEMES) {
      this.addCommand({
        id: `theme-${t.id}`,
        name: `Theme → ${t.label}`,
        callback: () => this.setTheme(t.id),
      });
    }
    this.addCommand({
      id: "preview-kepano",
      name: "Preview kepano vault (toggle)",
      callback: () => {
        this.preview = !this.preview;
        this.views().forEach((v) => v.rebuild());
        new Notice(this.preview ? "Second Brain: previewing kepano's vault" : "Second Brain: back to your vault");
      },
    });
    this.addCommand({
      id: "log-stats",
      name: "Log graph stats (dev)",
      callback: () => console.log("[second-brain] stats", buildGraph(this.app, this.settings).stats),
    });
  }

  views(): SecondBrainView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE)
      .map((l) => l.view)
      .filter((v): v is SecondBrainView => v instanceof SecondBrainView);
  }

  async update(patch: Partial<SBSettings>) {
    Object.assign(this.settings, patch);
    await this.saveData(this.settings);
  }

  async setForm(id: string) {
    this.views().forEach((v) => v.scene?.setForm(id));
    await this.update({ form: id });
  }

  async setTheme(id: string) {
    this.views().forEach((v) => v.scene?.setTheme(getTheme(id)));
    await this.update({ theme: id });
  }

  async openView() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf: WorkspaceLeaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
}
