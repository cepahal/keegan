export interface SBSettings {
  form: string;
  theme: string;
  zoom: number; // multiplier on the auto-fit distance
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
  exclude: ["Templates"],
};
