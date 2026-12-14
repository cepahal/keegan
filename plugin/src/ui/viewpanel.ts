import { THEMES } from "../themes";
import { FORMS } from "../forms/forms";
import { SBSettings, TINTS, ShowSettings } from "../settings";
import { section, slider, toggle, select, iconButton, SliderHandle, SwitchHandle, SelectHandle } from "./dom";

export interface ViewActions {
  update(patch: Partial<SBSettings>): void;
  onClose(): void;
}

/** The right-hand "View" panel. `sync(settings)` repaints every control from settings. */
export class ViewPanel {
  el: HTMLElement;
  private themeBtns = new Map<string, HTMLElement>();
  private formBtns = new Map<string, HTMLElement>();
  private tintBtns = new Map<string, HTMLElement>();
  private brain: SliderHandle;
  private spread: SliderHandle;
  private speed: SliderHandle;
  private size: SliderHandle;
  private groupBy: SelectHandle;
  private colorBy: SelectHandle;
  private show: Record<keyof ShowSettings, SwitchHandle>;
  private turning: SwitchHandle;
  private s: SBSettings;

  constructor(parent: HTMLElement, settings: SBSettings, private a: ViewActions) {
    this.s = settings;
    this.el = parent.createDiv({ cls: "sb-panel sb-right sb-chrome" });
    const head = this.el.createDiv({ cls: "sb-panel-head" });
    head.createSpan({ cls: "sb-panel-title", text: "View" });
    iconButton(head, "x", "Close View panel", "sb-mini").addEventListener("click", () => a.onClose());

    // ---- theme
    const th = section(this.el, "Theme").createDiv({ cls: "sb-theme-grid" });
    for (const t of THEMES) {
      const b = th.createEl("button", { cls: "sb-theme", attr: { "aria-label": `Theme ${t.label}` } });
      const orb = b.createDiv({ cls: "sb-theme-orb" });
      orb.style.background = `radial-gradient(circle at 35% 30%, #fff 0%, ${t.palette[0]} 28%, ${t.palette[2]} 62%, ${t.bg[1]} 100%)`;
      orb.style.boxShadow = `0 0 14px ${t.accent}88`;
      b.createSpan({ text: t.label });
      b.addEventListener("click", () => a.update({ theme: t.id }));
      this.themeBtns.set(t.id, b);
    }

    // ---- form
    const fs = section(this.el, "Form");
    const fg = fs.createDiv({ cls: "sb-form-grid" });
    for (const f of FORMS) {
      const b = fg.createEl("button", { cls: "sb-chip", text: f.label });
      b.addEventListener("click", () => a.update({ form: f.id }));
      this.formBtns.set(f.id, b);
    }
    const formLabel = () => FORMS.find((f) => f.id === this.s.form)?.label ?? "Form";
    this.brain = slider(fs, "Brain", 0, 100, 1,
      (v) => (v >= 100 ? formLabel() : v <= 0 ? "Brain" : `${v}%`),
      (v) => a.update({ brain: v / 100 }));
    this.spread = slider(fs, "Spread", 0, 100, 1, (v) => `${v}%`, (v) => a.update({ spread: v / 100 }));

    // ---- groups
    const gs = section(this.el, "Groups");
    this.groupBy = select(gs, "Clusters by", [["area", "Area"], ["folder", "Folder"]],
      (v) => a.update({ groupBy: v as SBSettings["groupBy"] }));
    this.colorBy = select(gs, "Color by", [["area", "Area"], ["folder", "Folder"], ["links", "Links"], ["age", "Age"]],
      (v) => a.update({ colorBy: v as SBSettings["colorBy"] }));
    const tintHead = gs.createDiv({ cls: "sb-tint-head" });
    tintHead.createSpan({ text: "Your color" });
    tintHead.createSpan({ cls: "sb-muted", text: "theme" });
    const sw = gs.createDiv({ cls: "sb-tints" });
    for (const c of TINTS) {
      const b = sw.createEl("button", { cls: "sb-tint", attr: { "aria-label": `Tint ${c}` } });
      b.style.setProperty("--sb-dot", c);
      b.addEventListener("click", () => a.update({ tint: c }));
      this.tintBtns.set(c, b);
    }
    const tb = sw.createEl("button", { cls: "sb-tint sb-tint-theme", attr: { "aria-label": "Use theme colours" } });
    tb.addEventListener("click", () => a.update({ tint: "theme" }));
    this.tintBtns.set("theme", tb);

    // ---- show
    const ss = section(this.el, "Show");
    const mk = (k: keyof ShowSettings, label: string) =>
      toggle(ss, label, (on) => a.update({ show: { ...this.s.show, [k]: on } }));
    this.show = { body: mk("body", "Body"), notes: mk("notes", "Notes"), labels: mk("labels", "Labels"), allLinks: mk("allLinks", "All links") };

    // ---- motion
    const ms = section(this.el, "Motion");
    this.turning = toggle(ms, "Turning", (on) => a.update({ turning: on }));
    this.speed = slider(ms, "Speed", 0, 200, 5, (v) => `${v}%`, (v) => a.update({ speed: v / 100 }));

    // ---- drawn
    const ds = section(this.el, "Drawn");
    this.size = slider(ds, "Point size", 40, 200, 5, (v) => `${v}%`, (v) => a.update({ pointSize: v / 100 }));

    this.sync(settings);
  }

  sync(s: SBSettings) {
    this.s = s;
    for (const [id, b] of this.themeBtns) b.toggleClass("is-active", id === s.theme);
    for (const [id, b] of this.formBtns) b.toggleClass("is-active", id === s.form);
    for (const [id, b] of this.tintBtns) b.toggleClass("is-active", id === s.tint);
    this.brain.set(Math.round(s.brain * 100));
    this.spread.set(Math.round(s.spread * 100));
    this.groupBy.set(s.groupBy);
    this.colorBy.set(s.colorBy);
    (Object.keys(this.show) as (keyof ShowSettings)[]).forEach((k) => this.show[k].set(s.show[k]));
    this.turning.set(s.turning);
    this.speed.set(Math.round(s.speed * 100));
    this.size.set(Math.round(s.pointSize * 100));
  }
}
