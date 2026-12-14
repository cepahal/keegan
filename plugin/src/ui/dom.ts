import { setIcon } from "obsidian";

/** Small DOM helpers shared by the panels. */

export function iconButton(parent: HTMLElement, icon: string, label: string, cls = ""): HTMLButtonElement {
  const b = parent.createEl("button", { cls: `sb-icon-btn ${cls}`.trim(), attr: { "aria-label": label, title: label } });
  setIcon(b, icon);
  return b;
}

export function section(parent: HTMLElement, title: string, extra?: (head: HTMLElement) => void): HTMLElement {
  const sec = parent.createDiv({ cls: "sb-sec" });
  const head = sec.createDiv({ cls: "sb-sec-head" });
  head.createSpan({ cls: "sb-sec-title", text: title });
  extra?.(head);
  return sec;
}

export interface SliderHandle {
  el: HTMLElement;
  set(v: number): void;
}

/** A labelled range slider with a right-hand readout. `fmt` turns the value into the readout. */
export function slider(
  parent: HTMLElement,
  label: string,
  min: number,
  max: number,
  step: number,
  fmt: (v: number) => string,
  onInput: (v: number) => void
): SliderHandle {
  const row = parent.createDiv({ cls: "sb-slider" });
  const top = row.createDiv({ cls: "sb-slider-top" });
  top.createSpan({ text: label });
  const out = top.createSpan({ cls: "sb-slider-val" });
  const input = row.createEl("input", { type: "range", attr: { min, max, step, "aria-label": label } });
  const paint = () => {
    const v = Number(input.value);
    out.setText(fmt(v));
    input.style.setProperty("--sb-fill", `${((v - min) / (max - min)) * 100}%`);
  };
  input.addEventListener("input", () => {
    paint();
    onInput(Number(input.value));
  });
  return {
    el: row,
    set(v: number) {
      input.value = String(v);
      paint();
    },
  };
}

export interface SwitchHandle {
  el: HTMLElement;
  set(on: boolean): void;
}

export function toggle(parent: HTMLElement, label: string, onChange: (on: boolean) => void): SwitchHandle {
  const row = parent.createDiv({ cls: "sb-toggle-row" });
  row.createSpan({ text: label });
  const sw = row.createEl("button", { cls: "sb-switch", attr: { role: "switch", "aria-label": label } });
  let on = false;
  const paint = () => {
    sw.toggleClass("is-on", on);
    sw.setAttr("aria-checked", String(on));
  };
  sw.addEventListener("click", () => {
    on = !on;
    paint();
    onChange(on);
  });
  return {
    el: row,
    set(v: boolean) {
      on = v;
      paint();
    },
  };
}

export interface SelectHandle {
  el: HTMLElement;
  set(v: string): void;
}

export function select(
  parent: HTMLElement,
  label: string,
  options: [string, string][],
  onChange: (v: string) => void
): SelectHandle {
  const row = parent.createDiv({ cls: "sb-select-row" });
  row.createSpan({ text: label });
  const sel = row.createEl("select", { cls: "dropdown sb-select", attr: { "aria-label": label } });
  for (const [value, text] of options) sel.createEl("option", { value, text });
  sel.addEventListener("change", () => onChange(sel.value));
  return { el: row, set: (v) => (sel.value = v) };
}
