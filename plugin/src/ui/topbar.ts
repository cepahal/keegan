import { setIcon } from "obsidian";
import { iconButton } from "./dom";

export interface TopBarActions {
  onSearch(q: string): void;
  onSearchEnter(q: string): void;
  onSearchClear(): void;
  onScreenshot(): void;
  onReset(): void;
  onToggleView(): void;
  onToggleChrome(): void;
  onTimeTravel(): void;
  onOriginFilter(): void;
}

export class TopBar {
  el: HTMLElement;
  input: HTMLInputElement;
  private sub: HTMLElement;
  private viewBtn: HTMLButtonElement;
  private eyeBtn: HTMLButtonElement;
  private ttBtn: HTMLButtonElement;
  private originBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, a: TopBarActions) {
    this.el = parent.createDiv({ cls: "sb-top" });

    const brand = this.el.createDiv({ cls: "sb-brand sb-chrome" });
    const logo = brand.createDiv({ cls: "sb-logo" });
    setIcon(logo, "brain-circuit");
    const txt = brand.createDiv();
    txt.createDiv({ cls: "sb-title", text: "SECOND BRAIN" });
    this.sub = txt.createDiv({ cls: "sb-subtitle" });

    const search = this.el.createDiv({ cls: "sb-search sb-chrome" });
    this.input = search.createEl("input", {
      type: "search",
      attr: { placeholder: "Search your brain…", "aria-label": "Search notes", spellcheck: "false" },
    });
    search.createEl("kbd", { text: "/" });
    this.input.addEventListener("input", () => a.onSearch(this.input.value));
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        a.onSearchEnter(this.input.value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.clear();
        a.onSearchClear();
        this.input.blur();
      }
    });

    this.el.createDiv({ cls: "sb-spacer" });
    const actions = this.el.createDiv({ cls: "sb-actions" });

    this.originBtn = actions.createEl("button", {
      cls: "sb-pill-btn sb-origin-btn sb-chrome",
      attr: { title: "Show your notes only", "aria-label": "Showing all notes; click to show your notes" },
    });
    setIcon(this.originBtn.createSpan({ cls: "sb-pill-icon" }), "filter");
    this.originBtn.createSpan({ cls: "sb-origin-label", text: "All notes" });
    this.originBtn.addEventListener("click", a.onOriginFilter);

    const tt = (this.ttBtn = actions.createEl("button", {
      cls: "sb-pill-btn sb-tt-btn sb-chrome",
      attr: { title: "Watch your brain grow", "aria-label": "Time travel" },
    }));
    setIcon(tt.createSpan({ cls: "sb-pill-icon" }), "history");
    tt.createSpan({ text: "Time travel" });
    tt.addEventListener("click", a.onTimeTravel);

    iconButton(actions, "camera", "Save screenshot to vault", "sb-chrome").addEventListener("click", a.onScreenshot);
    iconButton(actions, "rotate-ccw", "Reset camera", "sb-chrome").addEventListener("click", a.onReset);

    this.viewBtn = actions.createEl("button", { cls: "sb-pill-btn sb-view-btn sb-chrome", attr: { "aria-label": "Toggle View panel" } });
    setIcon(this.viewBtn.createSpan({ cls: "sb-pill-icon" }), "sliders-horizontal");
    this.viewBtn.createSpan({ text: "View" });
    this.viewBtn.addEventListener("click", a.onToggleView);

    this.eyeBtn = iconButton(actions, "eye", "Hide panels");
    this.eyeBtn.addEventListener("click", a.onToggleChrome);
  }

  setCounts(notes: number, links: number) {
    this.sub.setText(`${notes.toLocaleString()} notes · ${links.toLocaleString()} links`);
  }

  setOriginFilter(filter: "all" | "human") {
    const label = filter === "human" ? "Your notes" : "All notes";
    this.originBtn.querySelector<HTMLElement>(".sb-origin-label")?.setText(label);
    this.originBtn.setAttr("aria-label", filter === "human" ? "Showing your notes; click to show all notes" : "Showing all notes; click to show your notes");
    this.originBtn.setAttr("title", filter === "human" ? "Show all notes, including LLM input" : "Show your notes only");
    this.originBtn.toggleClass("is-active", filter !== "all");
  }

  setTimeOpen(open: boolean) {
    this.ttBtn.toggleClass("is-active", open);
  }

  setViewOpen(open: boolean) {
    this.viewBtn.toggleClass("is-active", open);
  }

  setChrome(on: boolean) {
    this.eyeBtn.empty();
    setIcon(this.eyeBtn, on ? "eye" : "eye-off");
    this.eyeBtn.setAttr("aria-label", on ? "Hide panels" : "Show panels");
    this.eyeBtn.setAttr("title", on ? "Hide panels" : "Show panels");
  }

  clear() {
    this.input.value = "";
  }
}
