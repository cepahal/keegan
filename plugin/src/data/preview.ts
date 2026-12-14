import { assembleGraph, SBGraph, RawNote } from "./graph";
import kepano from "./preview-kepano.json";

interface Snapshot {
  label: string;
  notes: { id: string; title: string; folder: string; area: string; created: number }[];
  links: [number, number][];
}

export const PREVIEW_LABEL = (kepano as Snapshot).label;

/** kepano's public template vault (MIT), snapshotted by scripts/snapshot-vault.mjs. */
export function previewGraph(): SBGraph {
  const s = kepano as Snapshot;
  const notes: RawNote[] = s.notes.map((n) => ({ ...n, modified: n.created }));
  return assembleGraph(notes, s.links, "preview");
}
