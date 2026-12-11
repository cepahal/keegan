# Phase 2: Forms and themes

Reference frames are in `../second-brain-reference/video/`. Phase 3 builds the real View panel. Until then, forms and themes are picked with commands such as "Second Brain: Form → Orbs" and "Second Brain: Theme → Ember". Those commands stay afterwards as hotkey-able shortcuts.

## T1. Morphing pipeline
Move point and link positions into GPU tweening:
- Each object carries `aFrom` and `aTo` attributes, and the shader blends them with a `uMix` value.
- Switching form fills `aTo`, then animates `uMix` from 0 to 1 over about 1.2 s with ease-in-out.
- Links get the same treatment, through a small custom line shader.
- Dust is no longer a fixed cloud. Each form places it through its own "body" function, so the dust itself draws the shape: spheres, tiles, discs, a brain.

Dust is capped at about 150k particles, scaled by note count.

**Done when:** switching between two forms animates smoothly with no pop, and a switch costs under 50 ms of CPU on your vault (measured).

## T2. Form interface and the eight forms
`src/forms/*.ts` each export `{ id, label, nodes(g) → xyz[], body(g, nodePos, rng) → dust xyz[] }`. Forms read folders, dates and degrees from the graph model.

| Form | Nodes | Body / dust | Reference |
|---|---|---|---|
| **Orbs** | One sphere per folder. Radius grows with the square root of the folder's note count. Spheres are packed loosely; notes sit on the shell. | Dust on each sphere's surface, so each folder reads as a translucent shell. Links arc between spheres. | 01 |
| **Clusters** | The Phase 1 force layout. | A gaussian cloud around each note. | — |
| **Radial** | Folders are rays out from a bright core, with notes along each ray by date (older nearer the centre). | A dense bloom at the core, with dust streaking out along the rays. | 02, 03 |
| **Galaxy** | A tilted elliptical disc, with notes placed on log-spiral arms (one arm per folder). | A thin disc of dust, densest near the centre. | 04 |
| **Brain** | A brain shape: two ellipsoid hemispheres with a groove down the middle. Each folder gets a region of the cortex in proportion to its note count. A **spine** hangs below as a timeline, newest at the top and oldest at the bottom, with "newest" and "oldest" date tags. | Dust fills the brain surface, and the spine is a tapering column of dust. | 05 |
| **Blocks** | One flat square tile per folder, sized by note count and laid out in a grid. Notes sit on a lattice inside each tile. | A fine dust grid within each tile. | 06 |
| **Timeline** | A horizontal axis of time, with one lane per folder. Notes are placed by creation date. | Thin dust along each lane. | — |
| **Year** | A ring of 12 months, with the radius stepping out by year. Notes sit at their creation month. | Dust along the month ring. | — |

**Done when:** each form renders on your vault and also on the kepano preview (T3), and its silhouette clearly resembles its reference frame. A screenshot of each form on the kepano preview is saved to `result/phase2-forms/`.

## T3. Preview with kepano's vault
This replaces the synthetic demo data. kepano's public template vault (github.com/kepano/kepano-obsidian, MIT) is already cloned read-only into `../preview-vaults/kepano-obsidian`. It has 103 notes:

| Folder | Notes |
|---|---|
| Templates | 52 |
| Categories | 21 |
| References | 19 |
| Notes | 5 |
| Clippings | 3 |
| Daily | 2 |
| Root | 1 |

- **Snapshot script.** `scripts/snapshot-vault.mjs` reads any folder of `.md` files and writes `src/data/preview-kepano.json`, a compact graph. For each note it records:
  - the path and folder
  - the `created` date, falling back to the file date
  - the area, taken from the first `categories` value (e.g. `[[Books]]` → "Books")
  - its wikilinks, resolved by note name the way Obsidian does
- **Preview command.** "Second Brain: Preview kepano vault" toggles the view between that snapshot and your real vault. A "PREVIEW · kepano" badge shows while it's on.
- **Nothing is copied into `cepahal`.**

**Done when:** the preview shows 103 notes with their link count matching a manual check, and turning it off returns to your vault.

## T4. Themes
`src/themes.ts` defines six presets. Each one sets:
- the background vignette stops
- an 8-colour data palette
- the bloom strength, radius and threshold
- the link opacity
- a label tint

| Theme | Look |
|---|---|
| **Synthwave** (default) | Magenta, pink and cyan on deep purple (frames 01–03) |
| **Ember** | Amber, peach and rose on a warm brown-black (frame 04) |
| **Mono** | White and grey on black (frames 05, 06) |
| **Ice** | Pale cyan and white on navy (frame 07) |
| **Aurora** | Teal, green and violet on dark teal |
| **Classic** | Obsidian-like violet and blue on neutral dark |

Switching theme cross-fades the colours (also via the tween) and swaps the background.

**Done when:** each theme can be selected, and the Ember, Mono and Ice screenshots read like frames 04, 05/06 and 07.

## T5. Folder pill labels
An HTML overlay of pills, one per folder: a coloured dot, the folder name and the count, e.g. "● Chats 57". Each pill is placed every frame at its folder's anchor point in the current form (the sphere top for Orbs, the tile corner for Blocks, the ray end for Radial, and so on). Labels hide when their anchor is behind the camera, and they fade when they overlap.

**Done when:** the labels track their clusters while the view rotates and changes form, and match the pill style in frame 01.

## T6. Remember choices
The last chosen form and theme are saved with `saveData`, along with the camera distance.

**Done when:** after a plugin reload, the view reopens in the same form and theme.

## T7. Your vault's sections
This is moved up from Phase 4 because you asked for it now. It changes your `cepahal` vault. Each area gets a folder, an `area` property on its notes, a hub note, a template and a Base (a database-style table view):

| Area | Folder | Base | Template properties |
|---|---|---|---|
| **Interviews & Writing** | `Interviews & Writing/` | `Interviews & Writing.base`: interviews and pieces, newest first, filterable by type | `type` (interview / essay / application / sample), `company`, `date`, `status`, `stories` (links) |
| **Hackathons** | `Hackathons/` | `Hackathons.base`: event, date, team, project, result | `event`, `date`, `location`, `team`, `project` (link), `result`, `links` |
| **Projects & Hardware** | `Projects/` and `Hardware/` | `Projects.base`: project, status and start date. `Hardware Inventory.base`: a table with summary rows of item, category, qty, location, condition, and the project the item is used in | Projects: `status`, `started`, `repo`, `hardware` (links). Hardware item: `category`, `qty`, `location`, `condition`, `project` (link), `purchased`, `price` |

**Changes to your existing notes:**
- **`HackDuke.md` stays separate** (your call). It isn't moved or edited, and it isn't part of Hackathons. The brain shows it as its own area, "HackDuke", through a per-note area rule in the plugin settings.
- `Interviews.md` moves to `Interviews & Writing/` and gets `area: Interviews & Writing`. Its link to the Youphoria note keeps working.
- Moves use `obsidian move`, so links update.

**`Yogurt/` stays where it is**, because the Yogurt plugin keeps those meeting notes up to date and could rewrite them. Instead, the brain counts `Yogurt/` as **Interviews & Writing** through a folder-to-area rule in the plugin's settings.

`copilot/` (the skill reference files) is left alone and shows as its own small area.

**The brain's areas** become those three sections, plus Root and copilot. Each section gets its own colour.

**Done when:**
- The folders, hub notes, templates and Bases exist.
- The Bases open as tables in Obsidian without errors.
- `Interviews.md` has moved, with its links intact, and `HackDuke.md` is untouched.
- The brain shows Interviews & Writing (including Yogurt), Hackathons, and Projects & Hardware as separate labelled clusters.

## Phase review
I show you the form and theme screenshots next to their reference frames, the commits, and any open issues.

## Results (2026-12-11)

| Check | Result |
|---|---|
| Build + reload, `dev:errors` | Pass, none |
| Layout cost per form (103-note preview) | Pass, 12–32 ms; Clusters 91 ms first time, then cached (~10 ms) |
| Eight forms on kepano preview | Pass, `result/phase2-forms/forms-sheet.jpg` |
| Themes (Ice, Ember, Mono, Aurora, Classic) | Pass, `result/phase2-forms/themes-sheet.jpg`; Mono retuned to near-black |
| Labels follow clusters, overlaps fade | Pass, top 12 areas labelled |
| Form/theme/zoom remembered across reload | Pass (galaxy/ember/1.4 survived); preview is session-only |
| Preview toggle | Pass, 103 notes / 83 links, badge shown, clicks ignored |
| T7 sections | Pass: 4 folders, 4 hub notes, 4 Bases open with no errors, 4 templates, Templates core plugin pointed at `Templates/` |
| Interviews.md moved with links intact | Pass, still resolves to the Youphoria note |
| HackDuke.md untouched, own area | Pass, file hash unchanged; shows as "HackDuke" cluster |
| Yogurt/ not moved | Pass, mapped to Interviews & Writing by rule |

Open issues for later phases
- Year form is a streak on kepano (all notes Aug–Sep 2023); fine with spread-out dates.
- Auto-rotation and live morph animation not watched on screen: the Obsidian window stays behind Chrome by request.
- Small areas (kepano has 34) only get a label in the top 12; Phase 3's left panel lists them all.

### Live check in the desktop app (after the Chrome restriction lifted)
Obsidian brought to the front: 61 fps, auto-rotation 0.06 rad/s, real drag and wheel zoom respond, real hover shows the HackDuke pill, real click focuses the existing HackDuke tab (no duplicate), and the Orbs → Brain morph eases 0 → 1 over ~1.2 s (89 frames). `result/live-morph.jpg`. No errors.
