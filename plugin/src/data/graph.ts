import { App } from "obsidian";
import type { SBSettings } from "../settings";

export interface SBNode {
  index: number;
  id: string; // vault path
  title: string;
  folder: string; // top-level folder, or "Root"
  area: string;
  group: number; // index into stats.areas
  created: number; // ms epoch
  modified: number;
  degree: number;
  llm: boolean;
  provenance?: string;
  parent?: string;
  hub?: boolean;
}

export interface SBLink {
  source: number;
  target: number;
}

export interface SBGroup {
  name: string;
  count: number;
}

export interface SBStats {
  notes: number;
  links: number;
  avgLinks: number;
  top: { index: number; title: string; degree: number; area: string }[];
  orphans: number;
  busiestMonth: { label: string; count: number } | null;
  thisMonth: number;
  lastMonth: number;
  oldest: number;
  newest: number;
  /** the groups forms lay out by: areas, or folders after regroup() */
  areas: SBGroup[];
  folders: SBGroup[];
  /** always the areas, whatever the grouping */
  byArea: SBGroup[];
  groupedBy: "area" | "folder";
}

export interface SBGraph {
  nodes: SBNode[];
  links: SBLink[];
  stats: SBStats;
  source: "vault" | "preview";
}

export interface RawNote {
  id: string;
  title: string;
  folder: string;
  area: string;
  created: number;
  modified: number;
  llm?: boolean;
  provenance?: string;
  parent?: string;
  hub?: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseDate(v: unknown): number | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function firstString(v: unknown): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  if (typeof s !== "string" || !s.trim()) return null;
  return s.trim().replace(/^\[\[|\]\]$/g, "").split("|")[0];
}

export function topFolder(path: string): string {
  const slash = path.indexOf("/");
  return slash > 0 ? path.slice(0, slash) : "Root";
}

export function buildGraph(app: App, s: SBSettings): SBGraph {
  const files = app.vault.getMarkdownFiles().filter((f) => {
    if (s.exclude.includes(topFolder(f.path))) return false;
    const fm = app.metadataCache.getFileCache(f)?.frontmatter ?? {};
    const llm = fm.keegan_source === "llm";
    return s.originFilter === "all" || !llm;
  });
  const notes: RawNote[] = files.map((f) => {
    const fm = app.metadataCache.getFileCache(f)?.frontmatter ?? {};
    const folder = topFolder(f.path);
    const area =
      firstString(fm.keegan_area) ?? s.fileAreas[f.path] ?? firstString(fm.area) ?? s.folderAreas[folder] ?? folder;
    return {
      id: f.path,
      title: firstString(fm.keegan_title) ?? f.basename,
      parent: firstString(fm.keegan_parent) ?? undefined,
      hub: fm.keegan_hub === true,
      folder,
      area,
      created: parseDate(fm.created) ?? parseDate(fm.date) ?? f.stat.ctime,
      modified: f.stat.mtime,
      llm: fm.keegan_source === "llm",
      provenance: fm.keegan_source === "llm" ? `${fm.llm_agent ?? "Unknown agent"} · ${fm.llm_model ?? "Unknown model"} · ${fm.llm_date ?? "Unknown date"} · ${fm.llm_chat_id ?? "Unknown chat"}` : undefined,
    };
  });
  const index = new Map(notes.map((n, i) => [n.id, i]));
  const pairs: [number, number][] = [];
  for (const n of notes) {
    if (!n.parent) continue;
    const parent = index.get(n.parent + ".md");
    if (parent !== undefined) pairs.push([index.get(n.id)!, parent]);
  }
  const resolved = app.metadataCache.resolvedLinks;
  for (const src in resolved) {
    const a = index.get(src);
    if (a === undefined) continue;
    for (const dst in resolved[src]) {
      const b = index.get(dst);
      if (b !== undefined) pairs.push([a, b]);
    }
  }
  return assembleGraph(notes, pairs, "vault");
}

/** Turns raw notes + directed link pairs into the deduplicated, indexed graph. */
export function assembleGraph(
  notes: RawNote[],
  pairs: [number, number][],
  source: SBGraph["source"]
): SBGraph {
  const areas = countBy(notes, (n) => n.area);
  const areaIdx = new Map(areas.map((a, i) => [a.name, i]));
  const nodes: SBNode[] = notes.map((n, i) => ({
    ...n,
    index: i,
    group: areaIdx.get(n.area) ?? 0,
    degree: 0,
    llm: n.llm ?? false,
  }));
  const seen = new Set<string>();
  const links: SBLink[] = [];
  for (const [s, t] of pairs) {
    if (s === t) continue;
    const key = s < t ? `${s}|${t}` : `${t}|${s}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ source: s, target: t });
    nodes[s].degree++;
    nodes[t].degree++;
  }
  return { nodes, links, stats: computeStats(nodes, links, areas), source };
}

function countBy<T>(items: T[], key: (n: T) => string): SBGroup[] {
  const m = new Map<string, number>();
  for (const n of items) m.set(key(n), (m.get(key(n)) ?? 0) + 1);
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function computeStats(nodes: SBNode[], links: SBLink[], areas: SBGroup[]): SBStats {
  const byMonth = new Map<string, number>();
  let oldest = Infinity, newest = -Infinity;
  for (const n of nodes) {
    const d = new Date(n.created);
    const k = `${d.getFullYear()}-${d.getMonth()}`;
    byMonth.set(k, (byMonth.get(k) ?? 0) + 1);
    oldest = Math.min(oldest, n.created);
    newest = Math.max(newest, n.created);
  }
  let busiest: SBStats["busiestMonth"] = null;
  for (const [k, count] of byMonth) {
    if (!busiest || count > busiest.count) {
      const [y, m] = k.split("-").map(Number);
      busiest = { label: `${MONTHS[m]} ${y}`, count };
    }
  }
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return {
    notes: nodes.length,
    links: links.length,
    avgLinks: nodes.length ? (links.length * 2) / nodes.length : 0,
    top: [...nodes]
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 5)
      .map((n) => ({ index: n.index, title: n.title, degree: n.degree, area: n.area })),
    orphans: nodes.filter((n) => n.degree === 0).length,
    busiestMonth: busiest,
    thisMonth: byMonth.get(`${now.getFullYear()}-${now.getMonth()}`) ?? 0,
    lastMonth: byMonth.get(`${prev.getFullYear()}-${prev.getMonth()}`) ?? 0,
    oldest: Number.isFinite(oldest) ? oldest : Date.now(),
    newest: Number.isFinite(newest) ? newest : Date.now(),
    areas,
    folders: countBy(nodes, (n) => n.folder),
    byArea: areas,
    groupedBy: "area",
  };
}

/** Same graph, with layout groups taken from folders or areas. */
export function regroup(g: SBGraph, by: "area" | "folder"): SBGraph {
  if (g.stats.groupedBy === by) return g;
  const list = by === "folder" ? g.stats.folders : g.stats.byArea;
  const idx = new Map(list.map((x, i) => [x.name, i]));
  const nodes = g.nodes.map((n) => ({ ...n, group: idx.get(by === "folder" ? n.folder : n.area) ?? 0 }));
  return { ...g, nodes, stats: { ...g.stats, areas: list, groupedBy: by } };
}

export function monthLabel(t: number): string {
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
