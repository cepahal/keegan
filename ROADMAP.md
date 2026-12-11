# Second Brain: roadmap

Goal: an Obsidian plugin that renders the vault as a glowing 3D "second brain". It should match the TikTok reference frames in `../second-brain-reference/video/`.

This project is run ProjectArchitect-style:
- You approve this roadmap.
- Each phase gets its own plan, with a **done when** check on every task.
- Work stops at the end of every phase for your review.
- Nothing is pushed anywhere.

**Repo:** `C:\Users\grant\Downloads\obsidian-plugins\second-brain` (a local git repo with one commit per task).
**Install target:** `C:\Users\grant\Downloads\cepahal\.obsidian\plugins\second-brain\`. The build copies `main.js`, `manifest.json` and `styles.css` there.
**Stack:** TypeScript, esbuild and three.js (points, lines, and UnrealBloomPass for the glow). There is no UI framework; the panels are plain DOM with CSS variables.

## Phase 1: Foundation and first light
Scaffold the plugin. Read the vault into a graph model and render it as glowing rotating points in a full-pane view.
**Done when:** the "Open Second Brain" command opens a tab showing your notes as glowing dots and links on a dark purple background, rotating slowly. Clicking a dot opens its note. There are no console errors.

## Phase 2: Forms and themes
- **Eight forms** that tween between each other: Brain with spine timeline, Clusters, Timeline, Blocks, Orbs, Year, Radial and Galaxy.
- **Six themes:** Aurora, Ember, Ice, Synthwave, Classic and Mono.
- **Folder pill labels** with counts.

This phase also covers:
- a read-only preview of kepano's template vault, which replaces the demo data;
- your vault's three sections, with folders, Bases and templates: Interviews & Writing, Hackathons, and Projects & Hardware.

**Done when:** each form and theme can be selected from a temporary command or menu, and each one visually resembles its reference frame.

## Phase 3: Panels and chrome
- **Top bar:** logo, note and link counts, search with `/`, Time travel, screenshot, reset, the View toggle and the eye toggle.
- **Left panel:** Areas of your life, Brain scan stats, Most connected and Insights.
- **Right View panel:**
  - theme swatches and form buttons;
  - Brain and Spread sliders;
  - Group and Color-by selects, and a color palette;
  - Show toggles, Motion settings and Point size.
- **Settings** persist between sessions.

**Done when:** a side-by-side screenshot matches frame `01-orbs-synthwave-full-panels.jpg` in layout, and every control works.

## Phase 4: Time travel, polish and vault shaping
- **Time travel:** scrub by date, with the graph growing in date order.
- **Note actions:** ⌘/Ctrl-click opens a note in a new tab; hover shows a tooltip.
- **Screenshot export:** saves a PNG into the vault.
- **Performance:** checked with about 2,000 notes.
- **Shell styling:** an optional CSS snippet for the rest of Obsidian.
- **Vault setup:** the `area` property convention, documented in the README. The sections themselves are built in Phase 2.

**Done when:** all of the above work, the final comparison screenshots are saved in `../second-brain-reference/result/`, and the README is written.

## Status (2026-12-11)
All four phases are built and approved. The panels were restyled in clay after Phase 3, and Galaxy was reworked to match frame 04 at the end of Phase 4. Each phase's results are in `plans/phase-N.md`, and the final comparison is `../second-brain-reference/result/phase4/final-vs-video.jpg`. Nothing has been pushed.
