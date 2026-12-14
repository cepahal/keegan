export interface Theme {
  id: string;
  label: string;
  /** vignette stops: centre, middle, edge */
  bg: [string, string, string];
  palette: string[];
  bloom: { strength: number; radius: number; threshold: number };
  linkOpacity: number;
  /** how far note cores are pushed toward white (0–1) */
  coreWhite: number;
  dustIntensity: number;
  /** UI accent for panels and pills */
  accent: string;
}

export const THEMES: Theme[] = [
  {
    id: "aurora",
    accent: "#4fffb0",
    label: "Aurora",
    bg: ["#0f3330", "#071a18", "#020605"],
    palette: ["#4fffb0", "#3de0ff", "#b07bff", "#7dff6b", "#ff7bd9", "#c8fff0", "#5fa8ff", "#e6ff7b"],
    bloom: { strength: 1.1, radius: 0.6, threshold: 0.05 },
    linkOpacity: 0.26,
    coreWhite: 0.35,
    dustIntensity: 0.75,
  },
  {
    id: "ember",
    accent: "#ff8a3d",
    label: "Ember",
    bg: ["#3d1a0b", "#1b0c06", "#060302"],
    palette: ["#ffb347", "#ff7a3d", "#ffd27a", "#ff5f6d", "#ffe0b0", "#e8834a", "#fff1d6", "#ff9a8b"],
    bloom: { strength: 1.35, radius: 0.7, threshold: 0.04 },
    linkOpacity: 0.3,
    coreWhite: 0.45,
    dustIntensity: 0.85,
  },
  {
    id: "ice",
    accent: "#6cc7ff",
    label: "Ice",
    bg: ["#14304d", "#09182b", "#03070d"],
    palette: ["#bfeaff", "#7fd4ff", "#e8f7ff", "#5fb8ff", "#a8c8ff", "#ffffff", "#8ff0ff", "#6fa0ff"],
    bloom: { strength: 1.1, radius: 0.55, threshold: 0.05 },
    linkOpacity: 0.26,
    coreWhite: 0.4,
    dustIntensity: 0.75,
  },
  {
    id: "synthwave",
    accent: "#ff4fd8",
    label: "Synthwave",
    bg: ["#2a0f3a", "#150820", "#050307"],
    palette: ["#ff4fd8", "#4fd8ff", "#a66bff", "#ff6b9a", "#6b8cff", "#f2e9ff", "#ff9f4f", "#4fffb0"],
    bloom: { strength: 1.15, radius: 0.55, threshold: 0.05 },
    linkOpacity: 0.28,
    coreWhite: 0.35,
    dustIntensity: 0.75,
  },
  {
    id: "classic",
    accent: "#8b7bff",
    label: "Classic",
    bg: ["#26262c", "#161619", "#0b0b0d"],
    palette: ["#a882ff", "#6b8cff", "#f2f2f2", "#4fd8ff", "#ff6b9a", "#c9b6ff", "#7ddc8f", "#ffb86b"],
    bloom: { strength: 0.7, radius: 0.45, threshold: 0.1 },
    linkOpacity: 0.35,
    coreWhite: 0.2,
    dustIntensity: 0.55,
  },
  {
    id: "mono",
    accent: "#e8e8e8",
    label: "Mono",
    bg: ["#141416", "#08080a", "#020202"],
    palette: ["#ffffff", "#d9d9d9", "#bfbfbf", "#ececec", "#a9a9a9", "#f6f6f6", "#cfcfcf", "#9b9b9b"],
    bloom: { strength: 0.75, radius: 0.45, threshold: 0.12 },
    linkOpacity: 0.22,
    coreWhite: 0.6,
    dustIntensity: 0.5,
  },
];

export function getTheme(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[3];
}
