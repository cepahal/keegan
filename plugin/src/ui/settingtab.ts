import { App, PluginSettingTab, Setting, TFolder, debounce } from "obsidian";
import type SecondBrainPlugin from "../main";
import { DEFAULT_SETTINGS, SBSettings } from "../settings";
import { topFolder } from "../data/graph";

/** Settings → Second Brain: where notes land in the brain, plus a few one-click actions. */
export class SecondBrainSettingTab extends PluginSettingTab {
  private regroup: () => void;

  constructor(app: App, private plugin: SecondBrainPlugin) {
    super(app, plugin);
    // rules change the graph: rebuild open brains shortly after typing stops
    this.regroup = debounce(() => this.plugin.rulesChanged(), 500, true);
  }

  private get s(): SBSettings {
    return this.plugin.settings;
  }

  private folders(): string[] {
    return this.app.vault.getRoot().children.filter((c): c is TFolder => c instanceof TFolder).map((f) => f.name).sort();
  }

  private areaOf(path: string): string {
    const f = this.app.vault.getFileByPath(path);
    const fm = f ? this.app.metadataCache.getFileCache(f)?.frontmatter : null;
    return this.s.fileAreas[path] ?? (typeof fm?.area === "string" ? fm.area : null) ?? this.s.folderAreas[topFolder(path)] ?? topFolder(path);
  }

  display() {
    const el = this.containerEl;
    el.empty();
    el.addClass("sb-settings");

    el.createEl("p", {
      cls: "sb-settings-lead",
      text: "Each note joins an area. The first rule that applies wins: a note override, then the note's own `area` property, then its folder's rule, then the folder name.",
    });

    // ---- folder rules
    new Setting(el).setName("Folder → area").setHeading();
    el.createEl("p", { cls: "setting-item-description", text: "Notes in a top-level folder join this area (unless they set their own)." });
    const fBox = el.createDiv({ cls: "sb-rules" });
    const folderList = el.createEl("datalist", { attr: { id: "sb-folders" } });
    for (const f of this.folders()) folderList.createEl("option", { attr: { value: f } });
    const paintFolders = () => {
      fBox.empty();
      for (const [folder, area] of Object.entries(this.s.folderAreas)) {
        this.ruleRow(fBox, folder, area, "Folder", "sb-folders", (k, v) => {
          const next = { ...this.s.folderAreas };
          if (k === folder) next[k] = v; // same key: keep its place in the list
          else {
            delete next[folder];
            if (k !== null) next[k] = v;
          }
          this.save({ folderAreas: next });
          if (k === null || k !== folder) paintFolders();
        });
      }
      this.addButton(fBox, "Add folder rule", () => {
        const free = this.folders().find((f) => !(f in this.s.folderAreas)) ?? "Folder";
        this.save({ folderAreas: { ...this.s.folderAreas, [free]: free } });
        paintFolders();
      });
    };
    paintFolders();

    // ---- note overrides
    new Setting(el).setName("Note → area").setHeading();
    el.createEl("p", { cls: "setting-item-description", text: "One note in its own area, whatever its folder says (for example HackDuke)." });
    const nBox = el.createDiv({ cls: "sb-rules" });
    const noteList = el.createEl("datalist", { attr: { id: "sb-notes" } });
    for (const f of this.app.vault.getMarkdownFiles().slice(0, 2000)) noteList.createEl("option", { attr: { value: f.path } });
    const paintNotes = () => {
      nBox.empty();
      for (const [path, area] of Object.entries(this.s.fileAreas)) {
        this.ruleRow(nBox, path, area, "Note path", "sb-notes", (k, v) => {
          const next = { ...this.s.fileAreas };
          if (k === path) next[k] = v; // same key: keep its place in the list
          else {
            delete next[path];
            if (k !== null) next[k] = v;
          }
          this.save({ fileAreas: next });
          if (k === null || k !== path) paintNotes();
        });
      }
      this.addButton(nBox, "Add note override", () => {
        const active = this.app.workspace.getActiveFile();
        const path = active && !(active.path in this.s.fileAreas) ? active.path : "Note.md";
        this.save({ fileAreas: { ...this.s.fileAreas, [path]: this.areaOf(path) } });
        paintNotes();
      });
    };
    paintNotes();

    // ---- excluded folders
    new Setting(el).setName("Left out").setHeading();
    el.createEl("p", { cls: "setting-item-description", text: "Top-level folders that never appear in the brain. \"Second Brain\" (screenshots) is always left out." });
    const xBox = el.createDiv({ cls: "sb-chips" });
    const paintExclude = () => {
      xBox.empty();
      for (const f of this.s.exclude) {
        const chip = xBox.createDiv({ cls: "sb-chip-x" });
        chip.createSpan({ text: f });
        if (f === "Second Brain") continue;
        const x = chip.createEl("button", { text: "×", attr: { "aria-label": `Stop leaving out ${f}` } });
        x.addEventListener("click", () => {
          this.save({ exclude: this.s.exclude.filter((e) => e !== f) });
          paintExclude();
        });
      }
      const add = xBox.createEl("select", { cls: "dropdown sb-select" });
      add.createEl("option", { text: "Leave out a folder…", attr: { value: "" } });
      for (const f of this.folders()) if (!this.s.exclude.includes(f)) add.createEl("option", { text: f, attr: { value: f } });
      add.addEventListener("change", () => {
        if (!add.value) return;
        this.save({ exclude: [...this.s.exclude, add.value] });
        paintExclude();
      });
    };
    paintExclude();

    // ---- actions
    new Setting(el).setName("Look").setHeading();
    new Setting(el)
      .setName("Clay look for the rest of Obsidian")
      .setDesc("Installs a CSS snippet in the same style as the brain. It stays off until you turn it on in Appearance → CSS snippets.")
      .addButton((b) => b.setButtonText("Install snippet").onClick(() => this.plugin.installSnippet()));
    new Setting(el)
      .setName("Reset the view")
      .setDesc("Form, theme, sliders, colours, show and motion back to the defaults. Your area rules stay.")
      .addButton((b) =>
        b.setButtonText("Reset view").onClick(() => {
          const d = DEFAULT_SETTINGS;
          this.plugin.update({
            form: d.form, theme: d.theme, zoom: d.zoom, brain: d.brain, spread: d.spread,
            groupBy: d.groupBy, colorBy: d.colorBy, originFilter: d.originFilter, tint: d.tint, show: { ...d.show },
            turning: d.turning, speed: d.speed, pointSize: d.pointSize, panels: { ...d.panels },
          });
        })
      );
  }

  private ruleRow(
    parent: HTMLElement,
    key: string,
    area: string,
    keyLabel: string,
    list: string,
    change: (key: string | null, area: string) => void
  ) {
    const row = parent.createDiv({ cls: "sb-rule" });
    const k = row.createEl("input", { type: "text", value: key, attr: { "aria-label": keyLabel, list, spellcheck: "false" } });
    row.createSpan({ cls: "sb-rule-arrow", text: "→" });
    const v = row.createEl("input", { type: "text", value: area, attr: { "aria-label": "Area", spellcheck: "false" } });
    const del = row.createEl("button", { cls: "sb-rule-del", text: "×", attr: { "aria-label": "Remove rule" } });
    let current = key;
    const commit = () => {
      const nk = k.value.trim(), nv = v.value.trim();
      if (!nk || !nv) return;
      change(nk, nv);
      current = nk;
    };
    k.addEventListener("change", commit);
    v.addEventListener("input", () => {
      const nk = k.value.trim(), nv = v.value.trim();
      if (nk === current && nv) change(nk, nv);
    });
    del.addEventListener("click", () => change(null, ""));
  }

  private addButton(parent: HTMLElement, text: string, onClick: () => void) {
    parent.createEl("button", { cls: "sb-rule-add", text: `+ ${text}` }).addEventListener("click", onClick);
  }

  private save(patch: Partial<SBSettings>) {
    Object.assign(this.plugin.settings, patch);
    this.plugin.saveSettingsSoon();
    this.regroup();
  }
}
