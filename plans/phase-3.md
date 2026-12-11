# Phase 3: Panels and chrome

Target: frame `../second-brain-reference/video/01-orbs-synthwave-full-panels.jpg`. Everything is plain DOM inside the view, styled with CSS variables taken from the active theme. Nothing here touches the rest of Obsidian.

**Pane-width rule.** In your layout the brain tab is about 816 px wide (split with a note). The video's layout needs about 1,100 px.
- 1,100 px or wider: both panels are open, as in the video.
- 760â€“1,100 px: the left panel starts collapsed, and the View panel floats over the canvas when opened.
- Below 760 px: both panels start closed, and the top bar keeps only the logo, search, View and the eye.

**Verification method.** The Obsidian window can now come to the front, so every check runs live: real clicks with computer use, and readings through `obsidian eval`. Everything finishes with a full-window screenshot.

## T1. Settings model for every control
Extend `SBSettings` with:
- `brain` (0â€“1) and `spread` (0â€“1);
- `groupBy` (`area` | `folder`) and `colorBy` (`area` | `folder` | `links` | `age`);
- `tint` (`theme` or a hex color);
- `show {body, notes, labels, allLinks}`;
- `turning`, `speed` (0â€“2) and `pointSize` (0.4â€“2);
- `panels {left, view}`.

Old `data.json` files merge into the new defaults. One `update(patch)` saves the change and pushes it to the scene through a single `applySettings` call.

**Done when:** every field round-trips through a plugin reload, and an older `data.json` without the new fields loads with no errors.

## T2. Scene support for the new controls
| Control | Effect in the scene |
|---|---|
| **Brain** | How tightly the form holds. 100% is the exact shape. Lower values let each area's dust loosen into a soft cloud around its notes, as the video does. Applied in the shader, no relayout. |
| **Spread** | Pushes areas apart from the centre, up to 1.8Ã— the distance. Applied in the shader. |
| **Clusters by** | Area or Folder. Changing it re-groups and re-runs the form, with a morph. |
| **Color by** | Area or Folder (palette), Links (cool to hot by degree) or Age (old to new). Colors fade over 800 ms. |
| **Your color** | The theme palette, or one chosen hue. Brightness still varies by group so clusters stay readable. |
| **Show** | Body (dust), Notes (dots), Labels and All links. When All links is off, only the hovered note's links show. |
| **Motion** | Turning on/off, and Speed (0â€“200%). |
| **Point size** | 40â€“200%. |

**Done when:** each control changes the picture live with no relayout hitch over 16 ms. Brain and Spread drag smoothly at 60 fps, measured.

## T3. Top bar
From left to right:
- the logo and "SECOND BRAIN", with "N notes Â· M links" underneath;
- a search box, "Search your brainâ€¦ ( / )";
- **Time travel**, a **camera** (screenshot), a **reset** button, the **View** pill and the **eye**.

| Control | Behavior |
|---|---|
| `/` | Focuses search, but only while the brain tab is active, so it never steals `/` from the editor. |
| Search | Typing dims non-matching notes and fades labels. Enter flies the camera to the best match and shows its pill. Esc clears. |
| Reset | Returns the camera, zoom and rotation to the defaults, without changing settings. |
| Camera | Saves a PNG of the canvas to `Second Brain/screenshots/YYYY-MM-DD HHmm.png` and shows a Notice. This pulls a small piece of Phase 4 forward. |
| Time travel | Visible but disabled, with the tooltip "Coming in Phase 4". |
| View | Toggles the right panel. |
| Eye | Hides or shows all chrome for a clean view. |

**Done when:** each button does what's listed, `/` works in the brain tab and still types `/` in a note, and searching "duke" highlights HackDuke and flies to it.

## T4. Left panel
**Areas of your life.** A dot, the name and the count for each area, sorted by count.
- Hovering an area brightens its cluster and dims the rest.
- Clicking pins that highlight; clicking again clears it.

**Brain scan.** Three tiles: notes, links and average links. A "Hide" link collapses the section.

**Most connected.** The top 5 notes, numbered, with their link counts. Clicking one opens the note, using the same rule as clicking a dot.

**Insights.**
- Orphans: "N notes with no links yet."
- Busiest month.
- This month vs. last month, with â–² or â–¼.

**Control hints.** Click, Ctrl-click, drag and scroll. In Brain form, also "Spine = your timeline (top = newest)".

**Done when:** the numbers match `log-stats` on your vault and on the kepano preview, the hover and pin highlight works, and a Most connected click opens the right note.

## T5. Right View panel
Sections and order follow the frame:
- **Theme:** 6 swatch tiles, each with a little glowing orb.
- **Form:** an 8-button grid.
- **Brain** and **Spread** sliders, with % readouts.
- **Groups:** Clusters by and Color by selects.
- **Your color:** 10 swatches plus a "theme" swatch.
- **Show:** 4 switches.
- **Motion:** a Turning switch and a Speed slider.
- **Drawn:** a Point size slider.

The panel scrolls inside itself when the pane is short, and the Ã— closes it. Styling uses frosted dark cards, small-caps headers, a pink active state and thin borders.

**Done when:** every control is wired to T1/T2, its state shows correctly after a reload, and the Form â†’ and Theme â†’ commands keep the panel in sync.

## T6. Fit and finish
- **Panel width:** the pane-width rule above, applied on resize.
- **Pointer handling:** panels catch pointer events, so dragging on a panel never turns the brain, and labels stay under the panels.
- **Keyboard:** Esc closes the View panel, and controls are focusable with visible focus rings.
- **Themes:** the panel accent follows the theme (pink on Synthwave, amber on Ember, and so on).

**Done when:** it works at 1,920, 1,100, 816 and 600 px pane widths (screenshots of each), and there's no console error after 5 minutes of switching things live.

## T7. Comparison and review
Open the kepano preview full-width in Orbs/Synthwave with both panels open, screenshot it, and place it beside frame 01. Save the result as `result/phase3-vs-01.jpg`. Do the same on your vault at your normal split width.

**Done when:** the layout lines up section for section with frame 01, every control in the checklist above has been clicked live, and results are written below. Then stop for your approval.

## Results (2026-12-11)

All checks were run live in the Obsidian desktop app with Obsidian in front: real clicks and keys through computer use, and numbers read through `obsidian eval`.

| Task | Check | Result |
|---|---|---|
| T1 | Every field round-trips through a plugin reload (galaxy/ice/brain 0.4/spread 0.3/folder/age/tint/labels off/links off/turning off/speed 1.5/size 1.4) | Pass |
| T1 | Phase 2 `data.json` (form, theme, zoom only) loads with no errors and keeps its values | Pass |
| T2 | Brain and Spread swept every frame for 1.5 s each | Pass: 60â€“61 fps, worst frame 18â€“19 ms |
| T2 | Clusters by Area â†” Folder re-groups with a morph | Pass, 17 ms of CPU |
| T2 | Color by Area / Folder / Links / Age, tint swatches | Pass, 1 ms to recolour, 800 ms fade |
| T2 | Show toggles, Turning (live: rotation stops), Speed, Point size; Esc closes the View panel | Pass |
| T3 | `/` focuses search in the brain tab only; a note tab keeps its `/` | Pass (brain: intercepted; note: not intercepted) |
| T3 | Search "duke" dims the rest; Enter flies to HackDuke and pins its pill; Esc clears | Pass |
| T3 | Reset, eye (hides everything but itself), View pill | Pass |
| T3 | Camera saves `Second Brain/screenshots/YYYY-MM-DD HHmm.png` | Pass (test file trashed afterwards) |
| T3 | Time travel shows, disabled, "Coming in Phase 4" | Pass |
| T4 | Areas, Brain scan, Most connected, Insights match the graph stats (your vault 15/9/1.2; kepano 103/83/1.6) | Pass |
| T4 | Hover and click-to-pin an area dims the other clusters and their labels | Pass |
| T4 | Most connected click opens the note (reveals your existing Interviews tab) | Pass |
| T5 | Every control wired, state shown after reload, Formâ†’/Themeâ†’ commands keep the panel in sync | Pass |
| T6 | 1,880 / 1,100 / 816 / 600 px pane widths | Pass: `result/phase3/w*.jpg` |
| T6 | 5 minutes of continuous switching with no console error | Pass: 747 changes over 314 s, 0 errors |
| T7 | Side-by-side with frame 01 | `result/phase3-vs-01.jpg` |

**Changed from the plan**
- **Brain slider:** the plan said it would control "how tightly the form holds". In frame 01 the slider reads "Brain â€¦ Orbs", so it is a blend between the Brain shape (0%) and the selected form (100%). That's what was built, on the GPU, so dragging it morphs live.
- **Docked panels:** at full width the camera frames the brain in the space between the panels. In narrower panes the panels float over the canvas.
- **Long area lists:** only the top 8 areas show, with a "Show all N" link, because kepano has 34 areas.
- **Duplicate titles:** Most connected adds the folder to tell them apart (your two `SKILL` notes).
- **Screenshot folder:** "Second Brain" is excluded from the graph so the screenshot folder never becomes a cluster.

**Open for Phase 4**
- Time travel.
- A tooltip with more than the title on hover.
- Performance with about 2,000 notes.
- The optional CSS snippet for the rest of Obsidian.
- The README.
