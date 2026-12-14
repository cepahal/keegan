export type GroupBy = "area" | "folder";
export type ColorBy = "area" | "folder" | "links" | "age";
export type OriginFilter = "all" | "human";

export interface ShowSettings {
  body: boolean; // dust
  notes: boolean; // note dots
  labels: boolean;
  allLinks: boolean; // off: only the hovered note's links
}

export interface SBSettings {
  form: string;
  theme: string;
  zoom: number; // multiplier on the auto-fit distance
  /** 0 = pure Brain shape, 1 = pure selected form */
  brain: number;
  /** 0–1: pushes groups apart from the centre */
  spread: number;
  groupBy: GroupBy;
  colorBy: ColorBy;
  originFilter: OriginFilter;
  /** "theme" for the theme palette, or a hex colour to tint everything */
  tint: string;
  show: ShowSettings;
  turning: boolean;
  speed: number; // 0–2
  pointSize: number; // 0.4–2
  panels: { left: boolean; view: boolean; chrome: boolean; scanOpen: boolean };
  /** folder (top-level) → area, applied when a note has no `area` property */
  folderAreas: Record<string, string>;
  /** exact note path → area; wins over everything */
  fileAreas: Record<string, string>;
  /** top-level folders left out of the brain */
  exclude: string[];
}

export const DEFAULT_SETTINGS: SBSettings = {
  form: "orbs",
  theme: "synthwave",
  zoom: 1,
  brain: 1,
  spread: 0,
  groupBy: "area",
  colorBy: "area",
  originFilter: "all",
  tint: "theme",
  show: { body: true, notes: true, labels: true, allLinks: true },
  turning: true,
  speed: 1,
  pointSize: 1,
  panels: { left: true, view: true, chrome: true, scanOpen: true },
  folderAreas: {
    "Interviews & Writing": "Interviews & Writing",
    Yogurt: "Interviews & Writing",
    Hackathons: "Hackathons",
    Projects: "Projects & Hardware",
    Hardware: "Projects & Hardware",
  },
  fileAreas: {
    "HackDuke.md": "HackDuke",
  },
  exclude: ["Templates", "Second Brain"],
};

export const TINTS = ["#ff4d6d", "#ff8a3d", "#ffd23f", "#5be37d", "#2ee6c9", "#3db8ff", "#6c7bff", "#b56cff", "#ff5fd2", "#ffffff"];

/** Merge saved data over the defaults, one level deep for nested objects. */
export function mergeSettings(saved: Partial<SBSettings> | null | undefined): SBSettings {
  const s = saved ?? {};
  const d = DEFAULT_SETTINGS;
  const exclude = Array.from(new Set([...(s.exclude ?? d.exclude), "Second Brain"]));
  return {
    ...d,
    ...s,
    show: { ...d.show, ...(s.show ?? {}) },
    panels: { ...d.panels, ...(s.panels ?? {}) },
    originFilter: s.originFilter === "human" ? "human" : "all",
    // saved rules are the whole list (a rule you removed stays removed)
    folderAreas: { ...(s.folderAreas ?? d.folderAreas) },
    fileAreas: { ...(s.fileAreas ?? d.fileAreas) },
    exclude,
  };
}
