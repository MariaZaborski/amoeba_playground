# Watercolor rework: design

Written 2027-01-02, after the research in `docs/research/2027-01-02-competitors.md` and a throwaway prototype that the user tried and approved as the direction. **Status: approved on 2027-01-02.** It changes the first release's design (`2026-12-28-watercolor-design.md`); what is not mentioned here stays as it is there. Items marked **(call)** were decided by Claude while writing and are open to change.

## Why

The user tried [Watercolor Lab by Vizarts](https://www.vizarts.in/s/pages/watercolor-lab) and wants our tool reworked to come as close to it as possible: a sheet of paper by default, painting without opening a lineart, a board that tilts, the brush's shape, paint that runs as it would and follows the tilt, and the paper's texture. Opening a lineart stays. The user also wants projects that can be saved, in every tool; this one goes first.

We keep what the other app does not show: lines that hold the water, the paint alone as a transparent PNG, and a timelapse with nothing to start.

Vizarts states no licence. We take ideas from using it, write our own code, and keep our own look.

## What we know

- **The prototype works in a desktop browser with a software renderer.** It has a lit cream sheet, an oval brush, dry brush, tilt, a few long runs, darker rims, a towel and a dryer. Its speed on a phone has not been measured, and no pen has been tried.
- **Gravity alone does not make runs.** On the grid it gave a comb of many short teeth, as in Vizarts at 80°, and giving the water fixed lanes looked artificial. What worked: a full edge lets a drop go, and the drop runs down, draws water from its puddle and leaves a film behind.
- **The prototype's drops depend on timing.** It looks at the water whenever the graphics card answers, so the same strokes can run differently each time. Our rule is that the same input gives the same picture, so this has to change (see Runs).
- **Four pigments is a limit of the format, not of watercolor.** Each layer has one channel per pigment. Mixing wells and a full palette need another format (see Approaches).
- **Today's page needs a lineart to start,** and its files show paint on pure white.

## Goals

1. **Opens ready to paint**, on a lit cream sheet of medium (cold press) paper. Smooth and rough are one tap away.
2. **Paper that shows**: its tooth is lit from the side on the bare sheet and under the paint, and it is the same tooth that catches the pigment and the dry brush.
3. **Tilt**: a round control sets direction and angle, from flat to 80°, 15° towards the artist at the start. It can change while the paint is wet.
4. **Water runs**: a wash creeps downhill and gathers along its lower edge. When that edge is full, a few long runs leave it, and they can cross and pick up other wet paint, stop, or leave the sheet.
5. **Oval brush** with size, water, pigment, lean and turn. A pen sets lean and turn, and its pressure the size. With little water the brush skips over the tooth.
6. **All 12 pigments in one painting**, and mixing: each tap on a pigment adds a part to the mix. Three wells keep mixes for later **(call)**.
7. **Clear water, paper towel and dryer.** The towel lifts wet paint well and dry paint a little. The dryer works while it is held.
8. **Lineart when wanted**, before or during a painting, with today's walls and leaking slider. Water and runs stop at the lines.
9. **Save and open a painting**, and carry on where it was, still wet if it was wet.

## Non-goals (this rework)

- Humidity, speed of time, salt, splatter, masking fluid, layers.
- More than 12 pigments. The new format allows any number, so adding some later is only a matter of choosing them.
- Tilting by moving the phone. The control works everywhere, and a phone held in the hand would never lie still.
- Pinch zoom. The three zoom steps stay.
- Saving in the other five tools. The file's container is made for all of them, but each needs its own decision on what it holds.

## Anti-goals

- A comb of short drips, or runs that look drawn by rule.
- Paint or runs crossing the lines at the default setting.
- Colors that turn grey or shift against today's pigments.
- Losing a painting because the page was updated: a saved file opens in every later version.

## Approaches

### What the simulation is built on

| | What it means | Trade-off |
|---|---|---|
| **A. Extend ours (chosen)** | Add tilt, runs, the oval brush and faster settling at the rims to the present passes | Keeps walls, blooms, damp paper and the Haskell model with its tests. The values need tuning again |
| B. Grow the prototype into the product | Its water already looks right | It has no walls, no damp spreading through the paper and no tests, and we would write all of that twice |
| C. Runs by gravity on a finer grid | One rule for everything | Many times the work for each step, and the prototype suggests it would still comb |

### How paint is stored

Measured over our 12 pigments and their 298 mixes of up to three, on cream paper, against today's color (ΔE*ab; about 2 is just visible):

| | Pigments at once | State | Color in a thick layer |
|---|---|---|---|
| A. One channel per pigment, as now | 4 | 3 textures | Today's |
| B. Absorption and one number for opacity | Any | 3 textures | Median 2.1 off, up to 24 in cadmium red with phthalo green |
| **C. Absorption and opacity for red, green and blue, and grain (chosen)** | Any | 4 textures | Today's: these are the sums today's formula already takes |
| D. Twelve channels for each layer | 12 | 7 textures | Today's |

C holds 16 numbers a cell: water and damp, then seven for the paint in the water and seven for the paint on the paper. Four textures is also the most that every WebGL2 device must be able to write at once.

**What C gives up:** paints mixed in one place settle as one paint, with their average grain. Today ultramarine can settle apart from burnt sienna. Staining and spread are worked out from the grain. On their scale of 0 to 1 that stays within 0.25 of today's values for 11 pigments, with yellow ochre, cadmium red and burnt umber moving the most; Hansa yellow is the exception, about 0.5 more staining, so it will lift less easily than now.

**If C is too slow on the phone, we use B**, the same size as today, and tell the user which colors shift.

### How a painting is saved

| | Trade-off |
|---|---|
| **A. The painting's state (chosen)** | Opens at once and looks the same on every device, wet paint included. Larger files |
| B. The strokes, painted again on opening | Small files, but a long painting takes minutes, looks a little different on another graphics card, and changes when we tune the values |

## Design

### The sheet

- Without a lineart the sheet is portrait, landscape or square, 3000 × 4000 px, 4000 × 3000 px or 3600 × 3600 px in files. The page picks portrait or landscape to suit the screen **(call)**. Changing it is possible until paint is on the sheet.
- The tooth comes from one function of the place on the sheet and the seed. The simulation reads it per cell and the picture per pixel, so what catches the paint is what is seen, in the preview and in files.
- The sheet's color and light are fixed: cream, lit from the upper left. Wet paper is darker and shines in the preview only, as decided on 2026-12-31.

### Tilt

- The tilt gives a pull with a direction and a strength (the sine of the angle). It is added where water passes between cells and grows with the water's depth, so a thin wash holds and a deep one moves.
- Dry paper still holds the edge, and holds the tip of a thin finger more, which keeps edges round.
- Water that reaches the rim of the sheet on the low side drips off.

### Runs

- At fixed steps the page looks at the coarse water level. Where a lower edge is full enough for the tilt, no run is near and no line is in the way, one may start. The choice uses the seed.
- **What starts is written down**, as an event with its step, place, water and paint. From there a run's path depends only on that event, the tilt and the walls. Painting a recording again reads the events and decides nothing, so the card's timing no longer matters.
- A run is a drop with a round head. It slows and wanders a little, leaves a film that joins the simulation as ordinary wet paint, takes some water from its puddle, and joins another run it meets.
- **At a line it stops** and leaves its water there as a puddle, which the tilt moves along the line. A leaking line lets through the share it lets through now.
- At most 12 runs at once. Undo brings back the ones that were moving.
- The path is a small pure function, written in Haskell for the model and in TypeScript for the page, with the same golden examples for both **(call)**. It runs at every step and has to work before the wasm has loaded, like the rest of the live simulation.

### Brush and tools

- Dabs stay a quarter of the radius apart. A dab becomes an oval and still reaches only what has no wall between.
- The brush brings the water up to a level set by **Water**, and does not add to it without end, so going over a place again does not flood it. Holding still goes on feeding it. This replaces the separate drop for a click.
- Below about 25% water, only the tops of the tooth take paint.
- On a mouse or finger, lean and turn come from sliders.

### Rims

Paint settles faster at the edge of a wet area once the water there is shallow. In the prototype, doing it in deep water too wiped the paint from an edge that was still moving.

### Lineart

- **On a clean sheet**, opening a lineart gives the sheet its shape and size, as now.
- **On a painting**, the page asks: place it on this sheet, fitted and centered, or start a new sheet in its shape **(call)**. Placed lines hold water from then on, and paint already under them stays.
- The lineart can be taken off again. Both are undo steps.
- The Haskell module is needed only to read lines. If it fails to load, painting without a lineart still works.

### Page

The sheet takes the most room and the controls sit below it on a phone, beside it on a computer, in the site's present style. Within reach without scrolling on a phone: pigments, the mix, brush, water, towel, dryer, tilt and undo. Paper, lineart, leaking, saving and export come after. Everything works from the keyboard except painting itself. English and Japanese texts; the Japanese needs a native reader, as on the other pages.

### Files

- **Picture (PNG):** the painting on its paper, with the lineart if there is one. A choice "White paper" gives today's look **(call)**.
- **Paint alone (PNG):** see-through, as now, with no paper and no light.
- **Timelapse (MP4):** as now, on the paper.
- Sizes keep the present limits, 4096 px on a side and 16 million pixels.

### Saving

- **"Save project" downloads one file, `<name>.amoeba`; "Open project" or dropping it on the page brings it back.** It is a ZIP with `project.json` (format version, tool, settings, step), the state as half floats, compressed, the lineart as a PNG, and the timelapse's pictures thinned to at most 30 MB **(call)**. Undo is not kept.
- The state is 11 MB for a phone's grid and 45 MB for a computer's before compression. How small real paintings get is to be measured before we promise a size.
- A painting opens on the grid it was made on, even if the device would have chosen another.
- A file is checked before anything is replaced: version, sizes, and that every number is finite. A damaged or newer file gives a plain message and leaves the present painting alone.
- **The last painting is also kept in the browser** and offered on the next visit, with a button to delete it **(call)**. It is written a few seconds after the last stroke. It stays on the device, like the file. If the browser has no room, the page says so once and goes on.
- The container lives in `web/src/core/`, for the other tools to use later. No new package: the site already writes ZIPs and packs links with what browsers bring.

### Contract

Both sides change in the same PR, each time.

- `parameters.json` gains the tilt, rim, run and brush values.
- **Recordings, version 2:** dabs carry the oval, water and the mix's parts in place of `slot`; new events for tilt, towel, dryer and runs. The Haskell tool goes on reading version 1, and the test paintings stay.
- **Links stay version 1** and gain fields: mix, wells, tilt and brush. An old link still opens; the first pigment of its palette becomes the one in the brush.

### Haskell

`Amoeba.Watercolor.Model` follows every change, with these properties beside the present ones:

- Flat, nothing prefers a direction. Tilted, turning the tilt by 90° turns the picture with it, on a sheet with no tooth.
- More tilt never leaves the water's middle higher up.
- Pigment is kept: what leaves is what dripped off or the towel took.
- No run enters a closed wall, and the same recording gives the same runs.

`watercolor-ref compare`, planned in the first design and never built, comes with the first step. Without it nothing tells us when shader and model part ways, and this rework changes both.

## Order

Each step is a PR that leaves the site better and can ship alone.

1. **Paper and paint.** The new format, all 12 pigments, mixing, the cream sheet, painting without a lineart, the comparison in CI. **It starts with a speed test on the Poco X6 Pro**: on the 512 grid, a frame's steps must stay under 8 ms, the limit the page uses now. If they do not, we take format B before building on it.
2. **Brush and tools.** Oval, water, pigment, dry brush, towel, dryer, pen.
3. **Tilt and runs.**
4. **Saving.** Last, because from then on the format has to stay readable for good.

If saving matters more than tilt, 4 can move before 3: the file then needs a version 2 when runs arrive, and keeps opening the first **(call)**.

## Risks

| Risk | What we do |
|---|---|
| Too slow on phones: a third more to read and write for each step | The speed test opens step 1, with format B ready. Fewer cells before fewer frames |
| It stops looking like watercolor while we tune | Choose the values from the Haskell grid and the real linearts used for the first release, next to the prototype, before each step ships |
| Less undo: a stroke takes a third more memory | On a 3:4 sheet about 14 strokes on a phone and 11 on a computer, from about 19 and 15. The page already says when undo is short |
| Some graphics cards limit how much one pass writes | Half floats there, as some iPhones use now |
| 12 million pixels are too many for a phone's memory | Today's pages already export up to 16 million; on failure, offer half the size and say so |

## Left to the builder

- Shader structure, exact values, how often the page looks for a full edge, file names inside the ZIP.
- Layout details within the site's style and the rules in `CLAUDE.md`.
- Test split. At least: properties and goldens above, unit tests for links, project files (also damaged and newer ones) and undo, and smoke checks that a stroke paints with no lineart, tilt moves paint down, a line stops a run, a saved painting opens the same, and nothing is sent after load.

## Done when

For each step: build, typecheck, web and Haskell tests, wasm build and smoke checks pass. For the whole: the user has painted on a phone for 20 minutes, saved, closed the page, opened the file and gone on.

When this is approved, `docs/decisions.md` records the new paint format (it replaces "up to 4 per painting" of 2026-12-28), runs as recorded events, paper in the PNG, and saving by state. Section 6 of `docs/mvp-scope.md` is updated with step 1.
