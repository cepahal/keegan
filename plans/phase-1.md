# Phase 1: Foundation and first light

## T1. Enable the Obsidian CLI
In Settings → General → Advanced, turn on "Command line interface" (done through the UI).
**Done when:** `Obsidian.com help` lists commands instead of "not enabled".

## T2. Scaffold the plugin repo
- `git init`.
- Add `package.json` (obsidian, typescript, esbuild, three and @types/three) and `tsconfig.json`.
- Add `esbuild.config.mjs`. The build bundles `src/main.ts` into `main.js` and copies the build output into the vault's `.obsidian/plugins/second-brain/`.
- Add `manifest.json` with id `second-brain` and `isDesktopOnly: true`.
- Add `.gitignore`.

**Done when:** `npm run build` exits 0, and the three plugin files appear in the vault's plugin folder.

## T3. Plugin and view shell
- `src/main.ts` registers the `second-brain-view` ItemView.
- The command "Open Second Brain" opens the view in a new main-pane tab.
- A ribbon icon opens it too. The ribbon is hidden in your setup, so the command is the primary way in.
- The view clears its resources when it closes.

**Done when:** after the plugin is enabled, the command opens an empty dark tab, and `dev:errors` is clean.

## T4. Graph data layer
`src/data/graph.ts` builds a model from `app.vault.getMarkdownFiles()` and `metadataCache.resolvedLinks`. Each node has:
- id/path and title
- folder: the top-level folder, or "Root"
- area: the frontmatter `area` value, falling back to the folder
- created/modified dates and degree

Each link has a source and a target.

The model also computes the stats for later phases: total notes, links, average links, top 5 by degree, orphans, busiest month, and this month vs. last month.

It rebuilds, debounced, on vault `create`, `delete`, `rename` and `resolved` events.

**Done when:** a dev command logs the stats, and they match the vault (about 11 notes, with the right link count).

## T5. Three.js renderer: first light
`src/render/scene.ts` sets up the scene:
- WebGLRenderer, a perspective camera and orbit-style drag/zoom controls written by hand. This keeps the bundle small.
- Note points: a `Points` object with a soft round sprite, additive blending, and size scaled by degree.
- Links: a single `LineSegments` object with low-opacity additive blending.
- Each note gets a ring of faint dust "body" particles around it. These give the dense glowing-cloud look the video has even with few notes.
- An EffectComposer with UnrealBloomPass.
- A radial purple-to-black vignette background (CSS behind a transparent canvas).
- Slow auto-rotation.
- A placeholder layout: a force-directed simulation (a small hand-rolled 3D one) run for N ticks and then frozen.

The view resizes with the pane and pauses rendering when the view is hidden.

**Done when:** the view shows the glowing graph, rotating, at 60fps or more on your vault. A screenshot is saved to `../second-brain-reference/result/phase1.png`.

## T6. Picking
Raycasting against the points shows the hovered note's title in a small pill. Clicking opens the note.

**Done when:** hovering a dot shows its name, and clicking it opens that note in Obsidian.

## Phase review
At the end, I show you the screenshot next to video frame 01 (expect a form and panel gap until Phases 2 and 3), the commits, and any open issues.
