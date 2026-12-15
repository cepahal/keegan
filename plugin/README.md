# Keegan Second Brain (Obsidian plugin)

Part of [Keegan](../README.md). It shows LLM notes that Keegan's capture skill writes, and the top-bar **All notes / Your notes** button hides them; an LLM note is one whose frontmatter has `keegan_source: "llm"`.

See your Obsidian vault as a glowing 3D brain. Your notes are points of light and your links are threads between them. A cloud of dust shapes each area of your life. You can reshape it into eight forms, recolour it with six themes, and replay how it grew.

The panels are built in a soft **claymorphism** style. An optional snippet carries the same look into the rest of Obsidian.

![Second Brain with both panels open](docs/overview.jpg)

## Install

The plugin isn't in the community list yet, so install it by hand:

1. Build it (`npm ci`, then `npm run build` in this folder), or take `main.js`, `manifest.json` and `styles.css` from a release.
2. Copy those three files into `<your vault>/.obsidian/plugins/keegan-second-brain/`.
3. In Obsidian, go to **Settings → Community plugins**, turn on **Keegan Second Brain**, then click the brain icon in the ribbon. You can also run **Open Second Brain** from the command palette.

It needs the desktop app and Obsidian 1.5 or later.

## Using it

| To… | Do this |
|---|---|
| Read a note | Hover a dot to see its card. **Click** opens the note, or switches to it if it's already open. |
| Open in a new tab | **Ctrl/Cmd-click** a dot, or use **Open in new tab** on a pinned card. |
| Turn and zoom | Drag to turn and scroll to zoom. **Reset** (↺) brings back the starting view. |
| Find a note | Press **`/`**, type, then press **Enter** to fly to the best match and pin its card. **Esc** clears the search. |
| Focus an area | Hover an area in **Areas of your life**; click it to keep it highlighted. |
| Watch it grow | Click **Time travel**, then press play (**Space** also plays and pauses) or drag the scrubber. **Esc** closes it. |
| Save a picture | Click the camera. The PNG goes to `Second Brain/screenshots/`. |
| Hide the panels | Click the eye. |

### The View panel

- **Theme:** Aurora, Ember, Ice, Synthwave, Classic or Mono.
- **Form:** Brain, Clusters, Timeline, Blocks, Orbs, Year, Radial or Galaxy.
- **Brain slider:** blends from the brain shape (0%) to the chosen form (100%).
- **Spread:** pushes the areas apart.
- **Clusters by** and **Color by:**
  - Clusters by groups notes by area or folder.
  - Color by colours them by area, folder, link count or age.
- **Your color:** tints everything in one colour.
- **Show:** turns the dust, the dots, the labels and the links on or off. With **All links** off, only the hovered note's links show.
- **Turning, Speed and Point size:** control how fast the brain turns and how big the dots are.

Everything is saved as you change it.

![Forms](docs/forms.jpg)
![Themes](docs/themes.jpg)

### Time travel

Notes appear in the order they were created, using the `created` or `date` property if a note has one, otherwise the file's creation time. A link appears once both of its notes exist. While you scrub, the Brain scan numbers count along.

![Time travel dock](docs/time-travel.jpg)

### Note cards

A card shows:
- the note's area and folder;
- the first lines of the note, without markdown;
- its tags;
- when it was created and last edited;
- how many links it has.

The text is read once per edit and cached.

![A pinned note card](docs/note-card.jpg)

## Areas of your life

Each note joins one area. The first of these rules that applies wins:

1. A **note override** in settings (for example, `HackDuke.md → HackDuke`).
2. The note's own `area` property in its frontmatter.
3. A **folder rule** in settings (for example, `Projects → Projects & Hardware`).
4. Otherwise, the name of its top-level folder.

Set these under **Settings → Keegan Second Brain**. Changes regroup the brain as you type. You can also leave whole folders out; `Templates` is left out by default, and the screenshots folder always is.

![Settings](docs/settings.jpg)

## Clay look for the rest of Obsidian (optional)

Run **Install clay look for the rest of Obsidian**, or use the button in settings. Then turn on **second-brain-clay** in **Settings → Appearance → CSS snippets**.

It restyles:
- tabs and the ribbon;
- the file tree's selected row;
- search boxes, buttons, toggles and dropdowns;
- menus, modals and the command palette;
- the status bar.

Its accent colour follows the brain's theme. It works in dark and light mode, and it never touches your note text, fonts or editor layout. Turn it off to get stock Obsidian back exactly.

![Clay snippet before and after](docs/clay-shell.jpg)

## Commands

| Command | What it does |
|---|---|
| Open Second Brain | Opens the brain, or switches to it if it's already open. |
| Form → … / Theme → … | Switches to a form or theme. |
| Time travel (toggle) | Opens or closes the time travel dock. |
| Install clay look for the rest of Obsidian | Writes the optional CSS snippet. It stays off until you turn it on. |
| Preview kepano vault (toggle) | Shows kepano's public template vault instead of yours, read only. |
| Scale test: 2,000 made-up notes (toggle, dev) | Builds a synthetic vault in memory, for checking performance. |
| Log graph stats (dev) | Prints the graph numbers to the developer console. |

## Performance

Measured with the in-memory scale test: 2,000 notes, 5,867 links and about 149,000 dust particles.

| | |
|---|---|
| First frame | about 0.2 s |
| Turning | 60 fps (worst frame 18 ms) |
| Switching forms | 3–6 ms once the forms are pre-computed |
| Form pre-computation | finishes within about 4 s of a change, done while the app is idle |
| Editing a note's text | about 15 ms to update; nothing is laid out again |
| Adding or removing a link | about 180 ms, once |
| Time travel scrubbing | under 1 ms per step |

Brightness scales with vault size, so large vaults keep their colour instead of washing out to white.

## Development

```sh
npm install
npm run build   # type-checks, bundles, and copies the build into the vault set in esbuild.config.mjs
```

Set `SB_VAULT_PLUGIN_DIR` to copy the build into a different vault. The code is in `src/`:

| Path | What it holds |
|---|---|
| `data/` | Builds the graph from the vault |
| `forms/` | The eight layouts |
| `render/scene.ts` | The three.js scene, with morphing, time travel and dimming done on the GPU |
| `ui/` | The panels, dock, note card and settings |

The optional snippet is `snippets/second-brain-clay.css`.
