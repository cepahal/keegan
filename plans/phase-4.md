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

## Results
_(filled in at the end of the phase)_
