import { Notice, Plugin, WorkspaceLeaf, debounce, normalizePath } from "obsidian";
import { SecondBrainView, VIEW_TYPE } from "./view";
import { buildGraph } from "./data/graph";
import { FORMS } from "./forms/forms";
import { THEMES, getTheme } from "./themes";
import claySnippet from "../snippets/second-brain-clay.css";
import { SecondBrainSettingTab } from "./ui/settingtab";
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
    this.paintShellAccent();
    this.addSettingTab(new SecondBrainSettingTab(this.app, this));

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
      id: "install-clay-snippet",
      name: "Install clay look for the rest of Obsidian (CSS snippet)",
      callback: () => this.installSnippet(),
    });
    this.addCommand({
      id: "log-stats",
      name: "Log graph stats (dev)",
      callback: () => console.log("[second-brain] stats", buildGraph(this.app, this.settings).stats),
    });
  }

  onunload() {
    this.saveSoon.run();
    document.body.style.removeProperty("--keegan-shell-accent");
    document.body.style.removeProperty("--keegan-shell-ink");
  }

  /** The clay snippet's accent follows the brain's theme. */
  paintShellAccent() {
    document.body.style.setProperty("--keegan-shell-accent", getTheme(this.settings.theme).accent);
    document.body.style.setProperty("--keegan-shell-ink", "#1a0f22");
  }

  static SNIPPET = "keegan-second-brain-clay";

  /** Write the clay snippet to .obsidian/snippets. It stays off until you turn it on. */
  async installSnippet() {
    const adapter = this.app.vault.adapter;
    const dir = normalizePath(`${this.app.vault.configDir}/snippets`);
    const path = `${dir}/${SecondBrainPlugin.SNIPPET}.css`;
    if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
    const had = await adapter.exists(path);
    await adapter.write(path, claySnippet);
    const css = (this.app as unknown as { customCss?: { requestLoadSnippets?: () => void; enabledSnippets?: Set<string> } }).customCss;
    css?.requestLoadSnippets?.();
    const on = css?.enabledSnippets?.has(SecondBrainPlugin.SNIPPET);
    new Notice(
      on
        ? `Second Brain: clay snippet ${had ? "updated" : "installed"} (it is on).`
        : `Second Brain: clay snippet ${had ? "updated" : "installed"}. Turn it on in Settings → Appearance → CSS snippets → ${SecondBrainPlugin.SNIPPET}.`,
      9000
    );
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
    if (patch.theme !== undefined) this.paintShellAccent();
    this.views().forEach((v) => v.applySettings(patch));
    this.saveSoon();
  }

  saveSettingsSoon() {
    this.saveSoon();
  }

  /** Area rules or excluded folders changed: rebuild what the brains show. */
  rulesChanged() {
    if (this.offline) return;
    this.views().forEach((v) => v.rebuild());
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
