import { setIcon } from "obsidian";

export interface CardData {
  title: string;
  dot: string;
  place: string; // area · folder path
  excerpt: string | null; // null while loading, "" when the note is empty
  tags: string[];
  created: number;
  modified: number;
  links: number;
  provenance?: string;
}

export interface CardActions {
  onOpen(newTab: boolean): void;
  onClose(): void;
}

const MARGIN = 10;

function fmtDate(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function ago(ms: number) {
  const d = (Date.now() - ms) / 86_400_000;
  if (d < 1) return "today";
  if (d < 2) return "yesterday";
  if (d < 30) return `${Math.floor(d)}d ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

/** A clay card for one note: shown on hover, or pinned (with Open buttons). */
export class NoteCard {
  el: HTMLElement;
  private key = "";
  private excerptEl!: HTMLElement;
  private w = 0;
  private h = 0;

  constructor(parent: HTMLElement, private pinned: boolean, private a?: CardActions) {
    this.el = parent.createDiv({ cls: `sb-card${pinned ? " sb-card-pinned" : ""}` });
    if (!pinned) this.el.setAttr("aria-hidden", "true");
  }

  get visible() {
    return this.el.hasClass("is-visible");
  }

  /** Fill (only when the note changed) and place next to the dot at x, y. */
  show(key: string, data: () => CardData, x: number, y: number) {
    if (key !== this.key) {
      this.key = key;
      this.fill(data());
    }
    this.el.addClass("is-visible");
    this.place(x, y);
  }

  /** Late excerpt for the note on show (file read finished). */
  setExcerpt(key: string, text: string) {
    if (key !== this.key || !this.excerptEl) return;
    this.paintExcerpt(text);
    this.measure();
  }

  hide() {
    this.el.removeClass("is-visible");
  }

  reset() {
    this.key = "";
    this.hide();
  }

  private fill(d: CardData) {
    const el = this.el;
    el.empty();
    const head = el.createDiv({ cls: "sb-card-head" });
    head.createSpan({ cls: "sb-dot" }).style.setProperty("--sb-dot", d.dot);
    head.createDiv({ cls: "sb-card-title", text: d.title });
    if (this.pinned) {
      const x = head.createEl("button", { cls: "sb-icon-btn sb-mini sb-card-x", attr: { "aria-label": "Unpin", title: "Unpin" } });
      setIcon(x, "x");
      x.addEventListener("click", () => this.a?.onClose());
    }
    el.createDiv({ cls: "sb-card-place", text: d.place });
    if (d.provenance) el.createDiv({ cls: "sb-card-place", text: `LLM input · ${d.provenance}` });
    this.excerptEl = el.createDiv({ cls: "sb-card-excerpt" });
    this.paintExcerpt(d.excerpt);
    if (d.tags.length) {
      const tags = el.createDiv({ cls: "sb-card-tags" });
      for (const t of d.tags.slice(0, 5)) tags.createSpan({ cls: "sb-card-tag", text: t });
      if (d.tags.length > 5) tags.createSpan({ cls: "sb-card-tag sb-muted", text: `+${d.tags.length - 5}` });
    }
    const facts = el.createDiv({ cls: "sb-card-facts" });
    const fact = (label: string, value: string, title?: string) => {
      const f = facts.createDiv({ cls: "sb-card-fact", attr: title ? { title } : {} });
      f.createDiv({ cls: "sb-card-fact-val", text: value });
      f.createDiv({ cls: "sb-card-fact-label", text: label });
    };
    fact("created", fmtDate(d.created));
    fact("edited", ago(d.modified), fmtDate(d.modified));
    fact(d.links === 1 ? "link" : "links", String(d.links));
    if (this.pinned && this.a) {
      const row = el.createDiv({ cls: "sb-card-actions" });
      const open = row.createEl("button", { cls: "sb-card-btn is-primary", text: "Open" });
      const tab = row.createEl("button", { cls: "sb-card-btn", text: "Open in new tab" });
      open.addEventListener("click", (e) => this.a!.onOpen(e.ctrlKey || e.metaKey));
      tab.addEventListener("click", () => this.a!.onOpen(true));
    }
    this.measure();
  }

  private paintExcerpt(text: string | null) {
    this.excerptEl.toggleClass("is-loading", text === null);
    this.excerptEl.toggleClass("is-hidden", text === "");
    this.excerptEl.setText(text ?? "Reading…");
  }

  private measure() {
    const wasHidden = !this.visible;
    if (wasHidden) this.el.style.visibility = "hidden";
    this.el.addClass("is-visible");
    this.w = this.el.offsetWidth;
    this.h = this.el.offsetHeight;
    if (wasHidden) {
      this.el.removeClass("is-visible");
      this.el.style.visibility = "";
    }
  }

  /** Right of the dot if it fits, else left; always inside the canvas. */
  private place(x: number, y: number) {
    const host = this.el.parentElement!;
    const W = host.clientWidth, H = host.clientHeight;
    const top = 58, bottom = host.hasClass("sb-timetravel") ? 96 : MARGIN;
    let left = x + 16;
    if (left + this.w > W - MARGIN) left = x - 16 - this.w;
    left = Math.max(MARGIN, Math.min(W - MARGIN - this.w, left));
    let ty = y - 26;
    ty = Math.max(top, Math.min(H - bottom - this.h, ty));
    this.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(ty)}px)`;
  }
}
