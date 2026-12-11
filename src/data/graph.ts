import { App, TFile } from "obsidian";

export interface SBNode {
  index: number;
  id: string; // vault path
  title: string;
  folder: string; // top-level folder, or "Root"
  area: string; // frontmatter `area`, falling back to folder
  created: number; // ms epoch
  modified: number;
  degree: number;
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
  top: { title: string; degree: number; area: string }[];
  orphans: number;
  busiestMonth: { label: string; count: number } | null;
  thisMonth: number;
  lastMonth: number;
  areas: SBGroup[];
  folders: SBGroup[];
}

export interface SBGraph {
  nodes: SBNode[];
  links: SBLink[];
  stats: SBStats;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseDate(v: unknown): number | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function firstString(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (Array.isArray(v) && typeof v[0] === "string" && v[0].trim()) return v[0].trim();
  return null;
}

export function buildGraph(app: App): SBGraph {
  const files = app.vault.getMarkdownFiles();
  const index = new Map<string, number>();
  const nodes: SBNode[] = files.map((f: TFile, i) => {
    index.set(f.path, i);
    const fm = app.metadataCache.getFileCache(f)?.frontmatter ?? {};
    const slash = f.path.indexOf("/");
    const folder = slash > 0 ? f.path.slice(0, slash) : "Root";
    const created = parseDate(fm.created) ?? parseDate(fm.date) ?? f.stat.ctime;
    return {
      index: i,
      id: f.path,
      title: f.basename,
      folder,
      area: firstString(fm.area) ?? folder,
      created,
      modified: f.stat.mtime,
      degree: 0,
    };
  });

  // Undirected, de-duplicated links between existing notes.
  const seen = new Set<string>();
  const links: SBLink[] = [];
  const resolved = app.metadataCache.resolvedLinks;
  for (const src in resolved) {
    const s = index.get(src);
    if (s === undefined) continue;
    for (const dst in resolved[src]) {
      const t = index.get(dst);
      if (t === undefined || t === s) continue;
      const key = s < t ? `${s}|${t}` : `${t}|${s}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ source: s, target: t });
      nodes[s].degree++;
      nodes[t].degree++;
    }
  }

  return { nodes, links, stats: computeStats(nodes, links) };
}

function countBy(nodes: SBNode[], key: (n: SBNode) => string): SBGroup[] {
  const m = new Map<string, number>();
  for (const n of nodes) m.set(key(n), (m.get(key(n)) ?? 0) + 1);
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

function computeStats(nodes: SBNode[], links: SBLink[]): SBStats {
  const byMonth = new Map<string, number>();
  for (const n of nodes) {
    const d = new Date(n.created);
    const k = `${d.getFullYear()}-${d.getMonth()}`;
    byMonth.set(k, (byMonth.get(k) ?? 0) + 1);
  }
  let busiest: SBStats["busiestMonth"] = null;
  for (const [k, count] of byMonth) {
    if (!busiest || count > busiest.count) {
      const [y, m] = k.split("-").map(Number);
      busiest = { label: `${MONTHS[m]} ${y}`, count };
    }
  }
  const now = new Date();
  const thisKey = `${now.getFullYear()}-${now.getMonth()}`;
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastKey = `${prev.getFullYear()}-${prev.getMonth()}`;

  return {
    notes: nodes.length,
    links: links.length,
    avgLinks: nodes.length ? (links.length * 2) / nodes.length : 0,
    top: [...nodes]
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 5)
      .map((n) => ({ title: n.title, degree: n.degree, area: n.area })),
    orphans: nodes.filter((n) => n.degree === 0).length,
    busiestMonth: busiest,
    thisMonth: byMonth.get(thisKey) ?? 0,
    lastMonth: byMonth.get(lastKey) ?? 0,
    areas: countBy(nodes, (n) => n.area),
    folders: countBy(nodes, (n) => n.folder),
  };
}
