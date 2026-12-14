import type { SBGraph } from "../data/graph";
import { section, iconButton } from "./dom";

export interface LeftActions {
  onFocusArea(i: number | null): void;
  onOpenTop(index: number, evt: MouseEvent): void;
  onToggleScan(open: boolean): void;
  onCollapse(): void;
}

/** "Areas of your life", Brain scan, Most connected, Insights and hints. */
export class LeftPanel {
  el: HTMLElement;
  private pinned: number | null = null;
  private scanOpen = true;
  private allAreas = false;
  private static AREA_CAP = 8;
  private tileVals: HTMLElement[] = [];

  constructor(parent: HTMLElement, private a: LeftActions) {
    this.el = parent.createDiv({ cls: "sb-panel sb-left sb-chrome" });
  }

  render(g: SBGraph, areaCss: string[], formId: string, scanOpen: boolean) {
    this.scanOpen = scanOpen;
    const el = this.el;
    el.empty();
    const s = g.stats;

    // ---- areas
    const areas = section(el, "Areas of your life", (head) => {
      iconButton(head, "panel-left-close", "Collapse panel", "sb-mini").addEventListener("click", () => this.a.onCollapse());
    });
    const list = areas.createDiv({ cls: "sb-areas" });
    if (this.pinned !== null && this.pinned >= s.byArea.length) this.pinned = null;
    s.byArea.forEach((ar, i) => {
      const row = list.createEl("button", { cls: "sb-area" });
      if (!this.allAreas && i >= LeftPanel.AREA_CAP && this.pinned !== i) row.addClass("is-hidden");
      row.toggleClass("is-pinned", this.pinned === i);
      row.createSpan({ cls: "sb-dot" }).style.setProperty("--sb-dot", areaCss[i] ?? "#fff");
      row.createSpan({ cls: "sb-area-name", text: ar.name });
      row.createSpan({ cls: "sb-count", text: String(ar.count) });
      row.addEventListener("mouseenter", () => this.a.onFocusArea(i));
      row.addEventListener("mouseleave", () => this.a.onFocusArea(this.pinned));
      row.addEventListener("click", () => {
        this.pinned = this.pinned === i ? null : i;
        list.querySelectorAll(".sb-area").forEach((r, k) => r.toggleClass("is-pinned", this.pinned === k));
        this.a.onFocusArea(this.pinned);
      });
    });

    const extra = s.byArea.length - LeftPanel.AREA_CAP;
    if (extra > 0) {
      const more = areas.createEl("button", { cls: "sb-link sb-more", text: this.allAreas ? "Show fewer" : `Show all ${s.byArea.length}` });
      more.addEventListener("click", () => {
        this.allAreas = !this.allAreas;
        list.querySelectorAll(".sb-area").forEach((r, k) => r.toggleClass("is-hidden", !this.allAreas && k >= LeftPanel.AREA_CAP && this.pinned !== k));
        more.setText(this.allAreas ? "Show fewer" : `Show all ${s.byArea.length}`);
      });
    }

    // ---- brain scan
    const scan = section(el, "Brain scan", (head) => {
      const t = head.createEl("button", { cls: "sb-link", text: this.scanOpen ? "Hide" : "Show" });
      t.addEventListener("click", () => {
        this.scanOpen = !this.scanOpen;
        t.setText(this.scanOpen ? "Hide" : "Show");
        tiles.toggleClass("is-hidden", !this.scanOpen);
        this.a.onToggleScan(this.scanOpen);
      });
    });
    const tiles = scan.createDiv({ cls: "sb-tiles" });
    tiles.toggleClass("is-hidden", !this.scanOpen);
    this.tileVals = [];
    const tile = (v: string, l: string) => {
      const t = tiles.createDiv({ cls: "sb-tile" });
      this.tileVals.push(t.createDiv({ cls: "sb-tile-val", text: v }));
      t.createDiv({ cls: "sb-tile-label", text: l });
    };
    tile(s.notes.toLocaleString(), "notes");
    tile(s.links.toLocaleString(), "links");
    tile(s.avgLinks.toFixed(1), "avg links");

    // ---- most connected
    const top = section(el, "Most connected");
    const ol = top.createDiv({ cls: "sb-top5" });
    const dup = new Set(s.top.filter((t, k) => s.top.findIndex((u) => u.title === t.title) !== k).map((t) => t.title));
    s.top.forEach((t, k) => {
      const node = g.nodes[t.index];
      const row = ol.createEl("button", { cls: "sb-top-row", attr: { title: `${node?.id ?? t.title} · ${t.degree} links` } });
      row.createSpan({ cls: "sb-rank", text: String(k + 1) });
      const name = row.createSpan({ cls: "sb-top-name", text: t.title });
      if (dup.has(t.title) && node) {
        const parent = node.id.split("/").slice(-2, -1)[0] ?? node.folder;
        name.createSpan({ cls: "sb-muted", text: ` · ${parent}` });
      }
      row.createSpan({ cls: "sb-count", text: String(t.degree) });
      row.addEventListener("click", (e) => this.a.onOpenTop(t.index, e));
    });

    // ---- insights
    const ins = section(el, "Insights");
    const p = (html: (e: HTMLElement) => void) => html(ins.createDiv({ cls: "sb-insight" }));
    p((e) => {
      e.createEl("b", { text: String(s.orphans) });
      e.appendText(s.orphans === 1 ? " note with no links yet." : " notes with no links yet.");
    });
    if (s.busiestMonth) {
      p((e) => {
        e.appendText("Busiest month: ");
        e.createEl("b", { text: s.busiestMonth!.label });
        e.appendText(` · ${s.busiestMonth!.count} notes`);
      });
    }
    p((e) => {
      e.appendText("This month: ");
      e.createEl("b", { text: String(s.thisMonth) });
      e.appendText(" new notes ");
      const diff = s.thisMonth - s.lastMonth;
      const cls = diff > 0 ? "sb-up" : diff < 0 ? "sb-down" : "sb-flat";
      e.createSpan({ cls, text: `${diff > 0 ? "▲" : diff < 0 ? "▼" : "="} vs ${s.lastMonth} last month` });
    });

    // ---- hints
    const hints = el.createDiv({ cls: "sb-hints" });
    hints.createEl("b", { text: "Click" });
    hints.appendText(" a dot to read it · ");
    hints.createEl("b", { text: "Ctrl-click" });
    hints.appendText(" opens a tab · ");
    hints.createEl("b", { text: "Drag" });
    hints.appendText(" to turn · Scroll to zoom");
    if (formId === "brain") {
      hints.createEl("br");
      hints.createEl("b", { text: "Spine" });
      hints.appendText(" = your timeline (top = newest)");
    }
  }

  /** Brain scan numbers for a moment in time travel. */
  setScan(notes: number, links: number) {
    const v = [notes.toLocaleString(), links.toLocaleString(), (notes ? (links * 2) / notes : 0).toFixed(1)];
    this.tileVals.forEach((el, i) => el.textContent !== v[i] && el.setText(v[i]));
  }

  clearPin() {
    this.pinned = null;
  }
}
