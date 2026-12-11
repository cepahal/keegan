import { setIcon } from "obsidian";
import { iconButton } from "./dom";

export interface TimeDockActions {
  onTime(t: number): void;
  onClose(): void;
}

const PLAY_MS = 12000; // the whole history at Speed 100%

/** Bottom clay dock: play/pause, a scrubber over the vault's history, and a date pill. */
export class TimeDock {
  el: HTMLElement;
  private playBtn: HTMLButtonElement;
  private range: HTMLInputElement;
  private datePill: HTMLElement;
  private countPill: HTMLElement;
  private raf = 0;
  private last = 0;
  t = 0;
  playing = false;
  speed = 1;

  constructor(parent: HTMLElement, private a: TimeDockActions) {
    this.el = parent.createDiv({ cls: "sb-dock", attr: { role: "group", "aria-label": "Time travel" } });
    this.playBtn = this.el.createEl("button", { cls: "sb-dock-play", attr: { "aria-label": "Play" } });
    this.playBtn.addEventListener("click", () => (this.playing ? this.pause() : this.play()));

    const mid = this.el.createDiv({ cls: "sb-dock-mid" });
    const pills = mid.createDiv({ cls: "sb-dock-pills" });
    this.datePill = pills.createDiv({ cls: "sb-dock-date" });
    this.countPill = pills.createDiv({ cls: "sb-dock-count" });
    this.range = mid.createEl("input", {
      cls: "sb-dock-range",
      type: "range",
      attr: { min: 0, max: 1000, step: 1, "aria-label": "Point in time" },
    });
    this.range.addEventListener("input", () => {
      this.pause();
      this.set(Number(this.range.value) / 1000);
    });

    iconButton(this.el, "x", "Close time travel", "sb-dock-close").addEventListener("click", () => a.onClose());
    this.paintPlay();
  }

  get open() {
    return this.el.hasClass("is-open");
  }

  show(on: boolean) {
    this.el.toggleClass("is-open", on);
    if (!on) this.pause();
  }

  set(t: number) {
    this.t = Math.max(0, Math.min(1, t));
    this.range.value = String(Math.round(this.t * 1000));
    this.range.style.setProperty("--sb-fill", `${this.t * 100}%`);
    this.a.onTime(this.t);
  }

  setReadout(date: string, count: string) {
    if (this.datePill.textContent !== date) this.datePill.setText(date);
    if (this.countPill.textContent !== count) this.countPill.setText(count);
  }

  play() {
    if (this.t >= 1) this.set(0);
    this.playing = true;
    this.last = performance.now();
    this.paintPlay();
    cancelAnimationFrame(this.raf);
    const step = (now: number) => {
      if (!this.playing) return;
      const dt = Math.min(100, now - this.last);
      this.last = now;
      this.set(this.t + (dt / PLAY_MS) * Math.max(0.1, this.speed));
      if (this.t >= 1) { this.pause(); return; }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.paintPlay();
  }

  private paintPlay() {
    this.playBtn.empty();
    setIcon(this.playBtn, this.playing ? "pause" : "play");
    this.playBtn.setAttr("aria-label", this.playing ? "Pause" : "Play");
    this.playBtn.setAttr("title", this.playing ? "Pause" : "Play");
  }

  destroy() {
    this.pause();
  }
}
