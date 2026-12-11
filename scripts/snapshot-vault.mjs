// Turns a folder of Markdown notes into a compact graph snapshot for the
// plugin's preview mode. Reads only; never writes into the source folder.
//
//   node scripts/snapshot-vault.mjs <vault-dir> <out.json> [label]
import { readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { join, relative, basename, extname } from "path";

const [, , src, out, label = basename(src ?? "")] = process.argv;
if (!src || !out) {
  console.error("usage: node scripts/snapshot-vault.mjs <vault-dir> <out.json> [label]");
  process.exit(1);
}

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".")) continue; // .obsidian, .git, …
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) files.push(...walk(p));
    else if (extname(name).toLowerCase() === ".md") files.push(p);
  }
  return files;
}

function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return m ? m[1] : "";
}

/** Reads a scalar or list property out of simple YAML frontmatter. */
function prop(fm, key) {
  const lines = fm.split(/\r?\n/);
  const i = lines.findIndex((l) => new RegExp(`^${key}:`).test(l));
  if (i < 0) return [];
  const inline = lines[i].slice(key.length + 1).trim();
  if (inline) return [inline.replace(/^["']|["']$/g, "")];
  const vals = [];
  for (let j = i + 1; j < lines.length && /^\s+-/.test(lines[j]); j++) {
    vals.push(lines[j].replace(/^\s+-\s*/, "").replace(/^["']|["']$/g, ""));
  }
  return vals;
}

const unlink = (s) => s.replace(/^\[\[|\]\]$/g, "").split("|")[0].split("#")[0].trim();

const paths = walk(src);
const notes = paths.map((p) => {
  const rel = relative(src, p).split("\\").join("/");
  const text = readFileSync(p, "utf8");
  const fm = frontmatter(text);
  const slash = rel.indexOf("/");
  const folder = slash > 0 ? rel.slice(0, slash) : "Root";
  const cat = prop(fm, "categories")[0];
  const created = Date.parse(prop(fm, "created")[0] ?? "");
  return {
    id: rel,
    title: basename(rel, ".md"),
    folder,
    area: cat ? unlink(cat) : folder,
    created: Number.isFinite(created) ? created : null,
    text,
  };
});

// Resolve [[links]] the way Obsidian does for unique names: by basename, then by path.
const byName = new Map();
for (const [i, n] of notes.entries()) {
  const k = n.title.toLowerCase();
  if (!byName.has(k)) byName.set(k, i);
  byName.set(n.id.toLowerCase().replace(/\.md$/, ""), i);
}
const links = [];
const re = /!?\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|[^\]]*)?\]\]/g;
notes.forEach((n, i) => {
  for (const m of n.text.matchAll(re)) {
    const target = m[1].trim().toLowerCase().replace(/\.md$/, "");
    const j = byName.get(target) ?? byName.get(target.split("/").pop());
    if (j !== undefined && j !== i) links.push([i, j]);
  }
});

// Notes without a usable `created` date get spread over the month before the
// newest dated note, so time-based forms still have some shape.
const dated = notes.map((n) => n.created).filter((t) => t !== null);
const newest = dated.length ? Math.max(...dated) : Date.UTC(2024, 0, 1);
let k = 0;
for (const n of notes) {
  if (n.created === null) n.created = newest - (k++ % 60) * 12 * 3600 * 1000;
}

const snapshot = {
  label,
  notes: notes.map(({ id, title, folder, area, created }) => ({ id, title, folder, area, created })),
  links,
};
writeFileSync(out, JSON.stringify(snapshot));
const uniq = new Set(links.map(([a, b]) => (a < b ? `${a}|${b}` : `${b}|${a}`)));
console.log(`[snapshot] ${label}: ${notes.length} notes, ${links.length} links (${uniq.size} unique) → ${out}`);
