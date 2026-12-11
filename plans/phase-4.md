# Phase 4: Time travel, note cards, scale and the clay shell

**Goal:** finish the features the video shows that are still missing, make the plugin hold up in a big vault, and carry the claymorphism look out of the brain view into the rest of Obsidian (as an opt-in snippet).

**Design rule for the whole phase (new, from Phase 3 approval):** every new piece of UI is **claymorphism**. It uses the clay tokens in `styles.css`:
- `--clay-raised` for things that sit on top;
- `--clay-pressed` for wells and tracks;
- `--clay-accent` for the selected or primary thing.

No hairline borders or glassy blur. Corners are 12–26 px and the controls feel soft and puffy.

## Tasks

### T1: Time travel
Turn on the top-bar button. It opens a raised clay dock along the bottom of the canvas with:
- a play/pause clay button;
- a pressed groove scrubber from the first note's date to today, with a clay ball handle;
- a date readout pill.

Behaviour:
- Notes and their dust grow in by creation date. A note fades in when the scrubber passes its date. Links appear once both ends exist.
- The scan tiles in the left panel count up as you scrub.
- Play runs the whole history in about 12 s; Speed in the View panel scales it.
- It runs on the GPU: an `aBorn` attribute and a `uTime` uniform, with no rebuild while scrubbing.

**Done when:**
- Scrubbing on kepano holds 55+ fps.
- At the start only the oldest notes show, and at today everything shows.
- Esc or the button closes the dock and restores the full brain.
- The dock is clay at all four pane widths.

### T2: Note card on hover and pin
Replace the title-only pill with a clay card:
- title and area dot;
- folder;
- created and modified dates;
- link count;
- the first ~140 characters of the note, with no markdown;
- the tags as small clay chips.

On pin, the card gets **Open** and **Open in new tab** clay buttons. Ctrl/Cmd-click opens a new tab, as the hint says.

**Done when:**
- Hovering shows the card within one frame of the label.
- Text is read from the metadata cache and cached, so hover never reads the file twice.
- The card stays inside the canvas near every edge.
- Ctrl-click opens a new tab in the real app.

### T3: Scale to ~2,000 notes
- Generate a throwaway test vault of 2,000 notes and about 6,000 links (in the scratchpad, never in your vault).
- Profile build time, morph and frame time.
- Fixes, if needed:
  - scale dust per note down with vault size;
  - use a spatial grid for hover picking;
  - debounce vault events;
  - batch label work.

**Done when, at 2,000 notes:**
- The first frame is up in under 1.5 s.
- 50+ fps while turning, and a form morph runs with no frame over 40 ms.
- Editing a note updates the brain within 1 s without a full rebuild hitch.

### T4: Clay shell snippet (opt-in)
`second-brain-clay.css` is installed to `.obsidian/snippets/` by a command. It is **off until you turn it on** in Appearance → CSS snippets.

It restyles the rest of Obsidian in the same clay language, using the active theme's accent:
- tabs and the ribbon;
- the file tree's selected row;
- the search box;
- buttons and toggles;
- modals and the command palette;
- the status bar.

It doesn't touch note text, fonts or editor layout.

**Done when:**
- With it on, Obsidian's chrome matches the brain view.
- Light mode still reads clearly.
- Turning it off restores stock Obsidian exactly.
- There is a before/after screenshot.

### T5: Settings tab and README
- An Obsidian settings tab with folder → area rules, file → area overrides (HackDuke stays its own area), and excluded folders.
- The settings tab also has buttons to reset view settings and to install the snippet.
- The README covers install, controls, commands, area rules and the snippet, with screenshots.

**Done when:**
- Rules edited in the tab regroup the brain live.
- The README renders on GitHub with the images.

### T6: Review against the video
- Make a final contact sheet: every video frame next to the plugin in the same form and theme.
- List anything still different, with a reason.
- Do about 10 minutes of real use in your vault with no console errors.

**Done when:**
- The contact sheet is in `result/phase4/`.
- The results are written below.

## Not in scope
- Publishing to the community plugin list.
- Mobile.
- Editing notes from inside the brain.

## Results (2026-12-11, approved)

All checks ran live in the Obsidian desktop app. I used real clicks and keys through computer use, and read the numbers with `obsidian eval`. Screenshots are in `second-brain-reference/result/phase4/`.

| Task | Check | Result |
|---|---|---|
| T1 | Scrubbing on kepano | Pass: 60 fps, worst frame 19 ms, under 1 ms per step |
| T1 | At the start only the oldest note shows; at today, everything | Pass: 1 note on 15 Aug 2023, then 103 notes and 83 links on 13 Sep 2023 |
| T1 | The Brain scan tiles count along, and area labels appear when their first note does | Pass |
| T1 | Play (real click), Space to pause, dragging the handle, Esc closes and brings everything back | Pass |
| T1 | Clay dock at 1,880, 1,100, 816 and 600 px; it sits between docked panels and goes full width when narrow | Pass |
| T2 | A real hover shows the card | Pass: details right away, excerpt a moment later |
| T2 | Five hovers on one note read the file once | Pass: 1 read |
| T2 | Card stays inside the canvas at all 4 corners and the centre | Pass |
| T2 | Ctrl-click opens a new tab (Welcome); a plain click reveals the open tab | Pass (test tab closed afterwards) |
| T2 | Search, then Enter: pinned card; **Open** reveals your existing Interviews tab | Pass |
| T3 | First frame at 2,000 notes, 5,867 links, 149k dust | Pass: about 0.2 s (target under 1.5 s) |
| T3 | Turning | Pass: 60 fps, worst frame 18 ms |
| T3 | Form morph with no frame over 40 ms | Pass once the forms are pre-computed: 3–6 ms to switch, worst frame 30 ms. They are all ready within about 4 s of a change; during that time there was one 53 ms frame |
| T3 | Editing a note's text | Pass: about 15 ms, nothing laid out again |
| T3 | Adding or removing a link | **Partial:** a full rebuild, 177 ms once, plus one 68 ms frame |
| T4 | Snippet installed, off until you turn it on; `appearance.json` untouched | Pass |
| T4 | On: tabs, tree, search, buttons, dropdowns, toggles, menus, palette, Settings window and status bar are clay. Light mode reads clearly | Pass (`t4-clay-shell-sheet.jpg`) |
| T4 | Off: computed styles identical to stock | Pass: 6 of 6 sampled elements identical |
| T5 | Editing a rule in the settings tab (real UI) regroups the brain live | Pass: a "Featured" override made its own area and label. Removed afterwards; `data.json` unchanged |
| T5 | README image links resolve | Pass: 7 of 7. Not viewed on GitHub because nothing is pushed |
| T6 | Every video frame next to the plugin in the same form and theme | `result/phase4/final-vs-video.jpg` |
| T6 | 10 minutes of real use with no console errors | **Cut short at your request:** about 4 minutes, 677 scripted steps (forms, themes, sliders, time travel, cards, search, fly-to), 0 errors |
| T6+ | Galaxy reworked to match frame 04 (your request) | Done: a flat disk seen from about 20° above, with thin orbital rings shared by each area's notes, a warm core, and labels on each area's best-connected note. The camera eases to that height and back when you leave. Small vaults get fewer rings, a tighter disk and brighter dust. Checked on kepano and on your vault; no errors |

**Still different from the video**
- **Radial:** the video's spokes lie flat, like a 2D star. Ours point in 3D, as approved in Phase 2. With only a few groups (kepano by folder has about 7) it can read as a cross from some angles.
- **Galaxy:** now ringed like the video. The video's rings are a little brighter and more continuous because its vault has 4× the dust, and its links curve along the rings while ours are straight.
- **Brain spine:** the video's spine curves and tapers like vertebrae. Ours is a straight column.
- **Brain slider at about 20% (frame 02):** the video shows a small glowing bloom. Ours is part of the way from the brain shape to the form.
- **Panels:** clay instead of the video's flat glass, as you asked after Phase 3.
- **Data:** the video's vault is denser (138 notes, 418 links, against kepano's 103 and 83), so its clusters look fuller.

**Changed from the plan**
- **T3 test vault:** built in memory (the "Scale test" command) instead of on disk, so no second vault had to be opened and nothing was written anywhere.
- **Bugs found and fixed along the way:**
  - Fly-to used to save its 0.6 close-up as your zoom; it now puts your zoom back.
  - Saved area rules used to be merged with the defaults again on reload, so a removed rule came back.
  - At 2,000 notes the brain washed out to white; brightness now scales with vault size.
  - Year built a new `Date` for every dust particle.

**Not the plugin:** at one spot on screen (about 1048, 546 in screenshot coordinates) the pointer left the Obsidian window entirely during testing. Something invisible is sitting over the screen there, perhaps another app's overlay.

**Your settings** (Galaxy, Ember, Spread 100%, blue tint, 50% speed) were saved before every test and put back afterwards. Your zoom is 1 again, after my search test had saved 0.6.
