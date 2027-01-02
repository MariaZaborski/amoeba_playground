# Contract v1

The boundary between the Haskell core (`hs/`) and the web app (`web/`). Both implementations follow it. Where it is silent, Haskell decides and this text is updated in the same PR.

## Call

```
evaluate(presets, request) -> result
```

`presets` is a JSON array of presets. `request` and `result` are JSON objects.

## Request

```json
{
  "version": 1,
  "frameTimes": [0, 41667, 83333],
  "duration": 2000000,
  "loops": true,
  "seed": 20261203,
  "intense": false,
  "impacts": [
    { "at": 0, "preset": "punch", "sliders": { "intensity": 0.8, "length": 0.5 }, "center": [0.5, 0.5] }
  ]
}
```

Validation, checked in this order; the first failure is reported:

| Field | Rule | Error code | Path |
|---|---|---|---|
| whole text | parses as JSON with the right types | `badJson` | `""` |
| `version` | equals 1 | `badVersion` | `version` |
| `frameTimes` | 1 to 4000 integers, first is 0, strictly increasing | `badValue` | `frameTimes` or `frameTimes[i]` |
| `duration` | integer, greater than the last frame time, at most 61000000 | `badValue` | `duration` |
| `seed` | integer, 0 to 4294967295 | `badValue` | `seed` |
| `impacts` | at most 64 | `badValue` | `impacts` |
| `impacts[k].at` | integer, 0 to the last frame time | `badValue` | `impacts[k].at` |
| `impacts[k].preset` | id of a given preset | `unknownPreset` | `impacts[k].preset` |
| `impacts[k].sliders.intensity`, `.length` | number, 0 to 1 | `badValue` | `impacts[k].sliders.intensity` |
| `impacts[k].center` | two numbers, each 0 to 1 | `badValue` | `impacts[k].center` |
| `impacts[k].path` (optional) | at most 16 keys | `badValue` | `impacts[k].path` |
| `impacts[k].path[j].afterUs` | integer, greater than 0 and than the key before, at most 61000000 | `badValue` | `impacts[k].path[j].afterUs` |
| `impacts[k].path[j].center` | two numbers, each 0 to 1 | `badValue` | `impacts[k].path[j].center` |
| `impacts[k].shake.strength` (optional object) | number, 0 to 2 | `badValue` | `impacts[k].shake.strength` |
| `impacts[k].shake.length` | number, 0 to 1 | `badValue` | `impacts[k].shake.length` |
| `impacts[k].shake.axis` | `"both"`, `"x"` or `"y"` | `badValue` | `impacts[k].shake.axis` |
| `impacts[k].shake.rate` | integer, 1 to 4 | `badValue` | `impacts[k].shake.rate` |
| `holds` (optional) | none when `loops`; at most 3 | `badValue` | `holds` |
| `holds[h].at` | a frame time, greater than the previous hold's | `badValue` | `holds[h].at` |
| `holds[h].durationUs` | integer, 1 to 1000000 | `badValue` | `holds[h].durationUs` |

Unknown extra fields are ignored. An impact without `shake` behaves as `{ "strength": 1, "length": 1, "axis": "both", "rate": 1 }`: the preset's shake as it is. A request without `holds` has none. An impact without `path` keeps its point on `center`; without `smooth` (a boolean; anything else is a `badJson`) it is `false`.

```json
"shake": { "strength": 1.5, "length": 0.6, "axis": "x", "rate": 2 },
"path": [ { "afterUs": 41667, "center": [0.48, 0.5] }, { "afterUs": 125000, "center": [0.62, 0.42] } ],
"smooth": true,
"holds": [ { "at": 333333, "durationUs": 500000 } ]
```

`path` moves the impact's point over time. `afterUs` counts from the impact's `at`, so moving an impact moves its path with it.

## Preset

```json
{
  "id": "punch",
  "spanUs": { "min": 400000, "max": 1600000 },
  "flashes": [ { "frame": 0, "style": "invert" }, { "frame": 2, "style": "highContrast" } ],
  "lines": { "kind": "focus", "amount": { "keys": [[0, 1], [0.7, 1], [1, 0]], "ease": "linear" }, "spinTurns": 0.05, "travel": 1.5 },
  "shake": { "amount": { "keys": [[0, 1], [0.5, 0]], "ease": "outCubic" }, "amplitude": 0.03 },
  "zoom":  { "amount": { "keys": [[0, 1], [1, 0]], "ease": "outCubic" }, "max": 0.15 },
  "smear": { "amount": { "keys": [[0, 1], [1, 0]], "ease": "outQuad" }, "max": 0.6 }
}
```

Flash styles: `invert`, `highContrast`, and the two monochrome frames lit from the impact point: `light` (light on black: only what faces the point is white) and `shadow` (shadow on white: what faces away is black). `smear` is optional; a preset without it has no smear (as if its curve were `[[0, 0]]` and `max` 0). `lines.travel` is optional: how many picture heights speed lines move over the impact's span, 0 to 4; absent means 0.

A **curve** has one or more keys `[u, v]` with `u` strictly increasing in 0..1 and `v` in 0..1. Its value at `u`:

- before the first key: the first `v`; at or after the last key: the last `v`;
- between keys `(u0, v0)` and `(u1, v1)`: `p = (u - u0) / (u1 - u0)`, value `v0 + (v1 - v0) * ease(p)`.

Eases: `linear` is `p`; `outQuad` is `1 - (1-p)*(1-p)`; `outCubic` is `1 - (1-p)*(1-p)*(1-p)`. Only `+ - * /` are used, so both runtimes produce the same doubles.

Presets are checked when read. A wrong JSON shape (including a flash style other than `invert`, `highContrast`, `light` or `shadow`, or a lines kind other than `focus`) is a `badJson` at `""`. These are a `badValue`, with paths such as `presets[0].lines.amount`: `spanUs` not `0 <= min <= max`; a flash `frame` below 0; a curve with no keys, a `u` that does not strictly increase, or a `u` or `v` outside 0..1; a `smear.max` outside 0..1; a `lines.travel` outside 0..4.

## Output frames (holds)

A hold shows one source frame for longer, so the output has more frames than `frameTimes`. Let `len[i] = t[i+1] - t[i]` (the duration for the last frame). For a hold on frame `h`, `r = max(1, round(durationUs / len[h]))` with halves rounded up, and the hold adds `r * len[h]`.

- The output lists every source frame once, in order; right after a held frame `h` come `r` repeats of it. Repeat `j` (1..r) starts `j * len[h]` after it.
- Every output frame starts at its source time plus the time added by holds on earlier source frames. The output duration is `D` plus all the time added.
- Each impact's `at` moves the same way: plus the time added by holds on frames before `at` (a hold on the impact's own frame does not move it).
- Each path key moves with its own source time `at + afterUs`, measured from the moved `at`: a hold between the impact and a key makes the key come later.

Evaluation and the flash limit below then run on the output frames, as if the request had their times, the output duration and the moved impacts. Effects therefore keep running while a held picture stays on screen. Without holds the output frames are the request's frames.

## Evaluation

Let `n` be the number of frames, `t[i]` the frame times, `D` the duration (all of the output, see above).

For impact `k` with preset `p`, intensity `I`, length `L`:

- Span `S = p.spanUs.min + (p.spanUs.max - p.spanUs.min) * L`.
- For frame `i`: `dt = (t[i] - at) mod D` (never negative) when `loops`, else `t[i] - at`. The impact is **active** on frame `i` when `0 <= dt < S`. Then `u = dt / S`.
- The impact's **point** at `dt`: take the keys `(0, center)` followed by the `path` keys `(afterUs, center)`. With `dt` at or before the first key, the first key's point; at or after the last key, the last key's point. Otherwise, with `dt` between keys `(t1, P1)` and `(t2, P2)`, `s = (dt - t1) / (t2 - t1)` and, for each of x and y:
  - when not `smooth`: `P1 + (P2 - P1) * s`;
  - when `smooth`, with `P0` the key before `P1` (or `P1` itself) and `P3` the key after `P2` (or `P2` itself): `0.5 * (2 * P1 + (P2 - P0) * s + (2 * P0 - 5 * P1 + 4 * P2 - P3) * s * s + (3 * P1 - P0 - 3 * P2 + P3) * s * s * s)`, clamped to 0..1 (this curve passes through every key and can overshoot between them).
- When active:
  - lines candidate: kind `p.lines.kind`, center the impact's point, amount `curve(p.lines.amount, u) * I`, phase `p.lines.spinTurns * u`, seed `hash32(seed, k, i div 2, 0)` (new every 2 frames), travel `p.lines.travel * u`, steadySeed `hash32(seed, k, 0, 3)` (the same on every frame of the impact, for speed lines that keep their shape while they move);
  - shake contribution, with the impact's `shake` (strength `G`, length `Λ`, axis, rate `R`): none when `Λ = 0` or `u / Λ >= 1`; otherwise `x = p.shake.amplitude * G * curve(p.shake.amount, u / Λ) * I * signed(hash32(seed, k, i div R, 1))`, and `y` the same with channel 2; axis `"x"` makes `y` 0, axis `"y"` makes `x` 0;
  - zoom factor: `1 + p.zoom.max * curve(p.zoom.amount, u) * I`;
  - smear candidate: center the impact's point, amount `p.smear.max * curve(p.smear.amount, u) * I`.
- Flashes, only when `I > 0`: the anchor frame `A` is the smallest `i` with `t[i] >= at`. For each flash entry in order, `j = A + frame`; when `loops`, `j = j mod n`; otherwise skip it if `j >= n`. Frame `j` takes that style and owner `k`, unless a flash already claimed it.

Combining impacts, processed in list order:

- **lines:** the candidate with the greatest amount; on a tie, the lowest `k`. With no candidate, or amount 0: `{ "kind": "none", "center": [0.5, 0.5], "amount": 0, "phase": 0, "seed": 0, "travel": 0, "steadySeed": 0 }`.
- **shake:** the sum of contributions; `[0, 0]` with none.
- **zoom:** the product of factors; `1` with none.
- **smear:** like the lines: the greatest amount; on a tie, the lowest `k`. With no candidate, or amount 0: `{ "center": [0.5, 0.5], "amount": 0 }`.
- **flash:** first claim wins; `none` otherwise. `impact` is the `k` of the claim, or `-1` with no flash.
- **point** (where light and shadow frames are lit from), taken after the flash limit: the point of impact `impact` when it is not `-1`; otherwise of the impact with the greatest `at` at or before `t[i]` (the higher `k` on a tie); with none, of impact 0; with no impacts, `[0.5, 0.5]`. That impact need not be active.

## Flash limit

Skipped entirely when `intense` is true.

- A **run** is a maximal stretch of consecutive frames with the same style other than `none`, taken around the loop (the last frame is followed by frame 0). Its **onset** is the time of its first frame. A run that covers every frame has no onset and is always kept.
- `violates(onsets)`: for every onset `o` take `o`, `o + D`, `o + 2D` and `o + 3D`, sort all of them, and report true if any four consecutive values `o[j] .. o[j+3]` satisfy `o[j+3] - o[j] < 1000000`.
- Visit runs in order of onset time. Keep a run if `violates(kept onsets + this onset)` is false. Otherwise set every frame of the run to `none` with `impact` `-1`, and add the owners of those frames to `limited`.
- `light` and `shadow` are different styles, so alternating them makes a new run (and a new flash) at every change.

## Result

```json
{ "ok": true, "version": 1,
  "frames": [ { "flash": "light", "impact": 0,
                "lines": { "kind": "focus", "center": [0.5, 0.5], "amount": 0.8, "phase": 0, "seed": 2274029318, "travel": 0, "steadySeed": 1583779482 },
                "smear": { "center": [0.5, 0.5], "amount": 0.48 },
                "shake": [0.0014, -0.0022], "zoom": 1.12, "point": [0.5, 0.5], "source": 0, "timeUs": 0 } ],
  "limited": [ { "impact": 2, "reason": "flashLimit" } ] }
```

or

```json
{ "ok": false, "error": { "code": "badVersion", "path": "version", "message": "expected version 1" } }
```

`frames` has exactly one entry per output frame (one per frame time when there are no holds). `source` is the index in `frameTimes` of the picture to show; `timeUs` is when the frame starts in the output. `limited` is sorted by impact with no repeats. `message` is for people; tests compare `code` and `path` only.

## hash32

All arithmetic is on unsigned 32-bit integers and wraps.

```
mix(h, x):   h = (h XOR x) * 0x9E3779B1;   return h XOR (h >> 15)
hash32(seed, a, b, c):
  h = 0x811C9DC5
  h = mix(h, seed); h = mix(h, a); h = mix(h, b); h = mix(h, c)
  h = h XOR (h >> 16);  h = h * 0x85EBCA6B
  h = h XOR (h >> 13);  h = h * 0xC2B2AE35
  h = h XOR (h >> 16)
  return h
unit(h)   = h / 4294967296          (0 <= unit < 1)
signed(h) = unit(h) * 2 - 1         (-1 <= signed < 1)
```

Test vectors (`contract/hash-vectors.json`):

| seed | a | b | c | hash32 |
|---|---|---|---|---|
| 0 | 0 | 0 | 0 | 3599524521 |
| 1 | 2 | 3 | 4 | 707525087 |
| 20261203 | 0 | 0 | 0 | 2274029318 |
| 20261203 | 0 | 5 | 1 | 1944284211 |
| 20261203 | 0 | 5 | 2 | 3444227619 |
| 4294967295 | 63 | 1199 | 2 | 1896982189 |

## Preset links

```
readLink(presets, timing, link) -> linkResult
```

A preset link carries a project's settings in the page's URL hash, never the picture. The page writes it; this call reads its timeline part and fits it to the frames open now. `timing` is `{frameTimes, duration, loops}`, checked like the same fields of a request; its error paths start with `timing.`. `link` is the link's JSON text:

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | integer | `1`. Read first: any other value is `badVersion`, whatever the rest holds. |
| `intense` | boolean | What the link was made with. The page asks before turning intense mode on; a link never turns it on by itself. |
| `impacts` | array | Impacts as in a request (at most 64), but `at` may be anywhere in 0 to 61 000 000 us. |
| `holds` | array, optional | At most 3 holds as in a request, `at` in 0 to 61 000 000 us and increasing. |
| `web` | any | The page's own part (looks, mask, background). Not read here. |

Fitting never fails: impacts after the last frame time are dropped; on loops every hold is dropped; on clips each hold moves to the first frame time at or after its `at`, and is dropped when there is none or when it lands at or before the hold kept before it. The result is

```
{ "ok": true, "version": 1, "intense": bool, "impacts": [...], "keptImpacts": [int], "holds": [...], "droppedHolds": [int] }
```

with every kept impact written in full (`shake`, `path` and `smooth` included; a path is kept as it is), `keptImpacts[j]` the link index of `impacts[j]`, and `droppedHolds` link indices. Errors have the same shape as in `evaluate`. The page encodes the link text with raw deflate and base64url after `#p=` and refuses links that inflate past 64 KiB.

## Riso frames

```
risoFrames(request) -> result
```

The Manga / Riso tool draws the print in shaders. Its random and geometric values come from here, so the same project always gives the same frames: each ink's drift for every frame of the boil, the seeds of its grain, the fold lines and the torn corner. No presets are involved.

```json
{ "version": 1, "seed": 7, "wearSeed": 3, "frames": 4, "misregistration": 5, "folds": 0.3, "tears": 0, "inks": 2, "linePlate": 1 }
```

Validation, checked in this order; the first failure is reported. As in `evaluate`, text that does not parse as a JSON object with these fields and types is `badJson` at `""`; a value out of range is `badValue` at the field's name. Unknown extra fields are ignored.

| Field | Rule | Error code |
|---|---|---|
| `version` | equals 1 | `badVersion` |
| `seed`, `wearSeed` | integer, 0 to 4294967295 | `badValue` |
| `frames` | integer, 1 to 8: the frames of the boil loop, 1 when it is off | `badValue` |
| `misregistration` | number, 0 to 16, in reference pixels | `badValue` |
| `folds`, `tears` | number, 0 to 1 | `badValue` |
| `inks` | integer, 1 to 4 | `badValue` |
| `linePlate` | integer, -1 to `inks - 1`: the ink that carries line art, -1 for none | `badValue` |

**Reference pixels** are pixels of a picture whose long side is 1200 px; the page scales them by `longSide / 1200`. Offsets are y-down, like the picture. Crease points are fractions of the page, y-down.

With `h(s, a, b, c) = hash32(s, a, b, c)`, `unit` and `signed` as in "hash32", and `m = misregistration`:

```
anchor = linePlate if linePlate >= 0 else 0
drift  = 2π · unit(h(seed, 1, 0, 0))
for ink i in 0 .. inks-1, frame f in 0 .. frames-1:
  if i == anchor: offset = [0, 0], rotation = 0, stretch = 1
  else:
    a      = drift + 0.55 · signed(h(seed, 2, i, 0))
    mag    = m · (0.6 + 0.4 · unit(h(seed, 3, i, 0)))
    jx, jy = if frames == 1 then 0, 0 else m · 0.09 · signed(h(seed, 6, i, f)), m · 0.09 · signed(h(seed, 7, i, f))
    offset   = [cos a · mag + jx, sin a · mag + jy]
    rotation = 0.0004 · m · signed(h(seed, 4, i, 0))          (radians)
    stretch  = 1 + 0.00025 · m · signed(h(seed, 5, i, 0))
  grainSeed = h(seed, 8, i, f)
creases: for k in 0..3 with th = [0, 0.35, 0.6, 0.8], kept only when folds > th[k]:
  k = 0: point [0.5 + 0.03·signed(h(wearSeed,10,0,0)), 0.5],   angle 0.015·signed(h(wearSeed,11,0,0))
  k = 1: point [0.5, 0.5 + 0.04·signed(h(wearSeed,10,1,0))],   angle π/2 + 0.02·signed(h(wearSeed,11,1,0))
  k ≥ 2: point [0.15 + 0.7·unit(h(wearSeed,10,k,0)), 0.15 + 0.7·unit(h(wearSeed,12,k,0))], angle π·unit(h(wearSeed,11,k,0))
  normal = [cos angle, sin angle];  weight = min(1, (folds − th[k])·3 + 0.25) · sqrt(folds)
tornCorner = if tears > 0.45 then { corner: h(wearSeed,13,0,0) mod 4, size: (tears − 0.45) · 0.22 } else null
```

Corners are 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left; `size` is a fraction of the page's short side. Ink indices are the order of the inks in use.

A plate is placed on the page by turning and stretching it about the page centre `c`, then moving it by its offset. In page pixels, y-down, a point `p` of the plate lands at

```
c + stretch · R(rotation) · (p − c) + offset · longSide / 1200,    R(a) = [[cos a, −sin a], [sin a, cos a]]
```

With y down, a positive `rotation` turns the plate clockwise as seen on the page, and a `stretch` above 1 makes it larger. A positive offset moves the ink right and down. Print files made from these values must place each plate the same way.

```
{ "ok": true, "version": 1,
  "frames": [ { "plates": [ { "offset": [x, y], "rotation": r, "stretch": s, "grainSeed": n } ] } ],
  "creases": [ { "point": [x, y], "normal": [x, y], "weight": w } ],
  "tornCorner": { "corner": c, "size": s } }
```

`frames` has `frames` entries, each with `inks` plates in ink order; `creases` is in `k` order; `tornCorner` is `null` when there is none. Errors have the same shape as in `evaluate`.

## Plate

```
cutPlate(request, alpha) -> result, field
```

Acsta studio cuts an acrylic plate from a drawing: the outline of the cut, the foot of a standee or the hole of a keychain, and the distance field the renderer follows light with. `alpha` is the drawing's alpha, one byte per cell, top row first. All lengths are millimetres, x to the right and **y up**.

```json
{ "version": 1, "piece": "keychain", "width": 440, "height": 380, "mmPerCell": 0.22727, "margin": 2.8, "hole": { "at": 0, "diameter": 3 } }
```

Validation, checked in this order; the first failure is reported. As in `evaluate`, text that does not parse as a JSON object with these fields and types is `badJson` at `""`. Unknown extra fields are ignored.

| Field | Rule | Error code |
|---|---|---|
| `version` | equals 1 | `badVersion` |
| `piece` | `"standee"` or `"keychain"` | `badValue` |
| `width`, `height` | integer, 1 to 440 | `badValue` |
| `mmPerCell` | number, 0.05 to 0.5 (a coarser grid would smooth small dots away) | `badValue` |
| `margin` | number, 1 to 6: clear acrylic between the drawing and the cut | `badValue` |
| `hole` | an object for a keychain, `null` for a standee | `badValue` |
| `hole.at` | number, 0 to 1: where along the outline | `badValue` |
| `hole.diameter` | number, 2 to 6 | `badValue` |
| `tab` (optional) | number, 5 to 40: how wide the tab under a standee's foot is | `badValue` |
| `base` (optional) | `{ "width", "depth" }`, numbers from 20 to 200: the size of the standee's base | `badValue` |
| the alpha bytes | exactly `width × height` of them | `badValue` at `alpha` |
| the alpha bytes | at least one is 26 or more | `emptyDrawing` at `alpha` |

With `close = 4.5`. "Grow by d" keeps the cells within `d` of the set, "shrink by d" removes the cells within `d` of its outside; distances are Euclidean, between cell centres.

```
1. ink    = cells with alpha >= 26, on a grid padded on every side by ceil((margin + close + 12) / mmPerCell) cells
2. plate  = grow(ink, margin + close), then shrink(close)
3. joints = the minimum spanning tree over the plate's connected parts (4-connected), by the distance between their
            nearest cells; each joint adds every cell within 2.5 of the segment between those two cells.
            bridges = number of joints. If there are any: plate = grow(plate, close), then shrink(close)
4. standee:  the lower edge of the drawing's lowest inked row lies margin + 1 above y = 0. Over the ink in the lowest 8% of the
             inked rows (at least one), span = [leftmost, rightmost cell edge]. footWidth = max(25, span length, tab + 6); x = 0 is
             the span's middle. Add the rectangle footWidth wide from y = 0 to margin + 5
   keychain: x = 0, y = 0 is the middle of the alpha grid. Walk the plate's outline (made as in 6 and 7) clockwise from its highest
             point (the leftmost on a tie; then on to the middle of the points that follow it at the same height,
             to a millionth of a cell) to the fraction `at` of its length. The hole's centre is that point moved
             outward by diameter / 2. Add the disc of radius diameter / 2 + 2.5 around it
5. plate  = grow(plate, close), then shrink(close); then fill every inner gap
6. field  = signed distance, negative inside (to the nearest cell centre on the other side, less half a cell), then a box blur
            of radius 2 cells, twice
7. outline = the zero line of the field by marching squares: one closed loop, counterclockwise, first point not repeated,
             rounded to 0.0001
8. keychain: field = max(field, diameter / 2 - distance to the hole's centre). `outline` does not include the hole
```

```
{ "ok": true, "version": 1, "grid": [w, h], "box": [x, y, width, height], "drawing": [x, y, width, height],
  "outline": [[x, y], ...], "bridges": n, "footWidth": mm or null,
  "hole": { "center": [x, y], "diameter": mm } or null,
  "stand": { "tab": mm, "base": { "width": mm, "depth": mm, "corner": 8 } } or null }
```

`stand` belongs to a standee. Without a `tab` in the request, it is 10 for a drawing at most 70 on its longer side, 18 up to 100 and 25 above, but at most footWidth - 6 (the pairs that shops publish for 3 mm sheets). Without a `base`, its size follows the piece. `corner` is the radius of a rounded base's corners.

`field` is `w × h` little-endian 32-bit floats, **bottom row first**, one per cell, covering `box`. `drawing` is where the alpha grid lies. Boxes give their lower left corner. Errors have the same shape as in `evaluate`, with an empty field.

In the wasm module, the page writes the alpha into memory from `coreAlloc(n)`, calls `cutPlate(requestJson, pointer, n)`, which returns the result as JSON, and copies the field out with `coreTake(pointer)`, `4 · w · h` bytes. `coreFree(pointer)` frees what `coreAlloc` gave.

## Tachie

Living Tachie moves a character's portrait. Three calls give it the motion of a loop, the place of the eyes and the mouth, and how far painted hair sways. No presets are involved. Errors have the same shape as in `evaluate`; as there, text that does not parse as a JSON object with these fields and types is `badJson` at `""`, and unknown extra fields are ignored. Validation follows the order of each table.

### Motion

```
tachieMotion(request) -> result
```

```json
{ "version": 1, "duration": 6000000, "poses": 12, "hold": 0.006, "seed": 7, "breath": 0.5, "lean": 0.3, "wave": 0.5, "blinks": true, "talks": false }
```

| Field | Rule | Error code |
|---|---|---|
| `version` | equals 1 | `badVersion` |
| `duration` | integer, 3 000 000 to 12 000 000: the loop, in microseconds | `badValue` |
| `poses` | integer, 2 to 30: body poses a second, at most | `badValue` |
| `hold` | number, 0 to 0.1: a pose stays until something has moved this far | `badValue` |
| `seed` | integer, 0 to 4294967295 | `badValue` |
| `breath`, `lean`, `wave` | number, 0 to 1 | `badValue` |
| `blinks`, `talks` | boolean | `badJson` |

```
{ "ok": true, "version": 1, "frames": [{ "timeUs", "breath", "head", "lean", "wave", "eyes", "mouth" }, ...] }
```

A frame lasts until the next one's `timeUs`, the last until `duration`; no two in a row are the same. The first is the drawing at rest: every amount 0, both lids `"rest"`. The loop closes.

- `breath` and `head` are how full the chest is, 0 to the request's `breath`; the head follows a moment later. `lean` goes from side to side, within ± the request's. `wave` is a place in the sway's cycle, 0 to 1. All are rounded to six decimals.
- `eyes` and `mouth` are `"rest"` (the base drawing), `"half"` or `"full"` (the variant: closed eyes, open mouth). They change at their own times, between poses if need be, and the body waits meanwhile.
- `hold` is in units of a head's height, or a quarter of the figure's if that is less. It leaves out the poses that hardly differ, which is most of an animated file's size. What a full amount moves is known to both sides: `travel` in `hs/src/Amoeba/Tachie/Motion.hs`, and `RISE`, `TILT` and `SWAY` in `web/src/tools/tachie/motion.ts`.
- Blinks start 2 to 5.2 s apart, also across the loop's end; one of them may be a double blink. Speech comes in phrases with pauses, and a mouth shape is never followed by itself.

### Comparing two drawings

```
diffMask(request, base, variant) -> result, mask
```

`request` is `{ "version": 1, "width": w, "height": h }`, sides from 1 to 1920 (`badVersion`, `badValue`). `base` and `variant` are straight RGBA, top row first, `4 · w · h` bytes each, or `badValue` at `base` or `variant`.

```
{ "ok": true, "version": 1, "changed": 0.013, "parts": [{ "box": [x, y, width, height], "line": 311.4 }, ...] }
```

- A pixel changed when a channel differs by more than 10 of 255, colors taken times alpha. Changes at most about 1/150 of the longer side apart form one part; a part with fewer than `longer side² / 90000` changed pixels is dropped as noise.
- `changed` is the share of the pixels visible in either drawing that changed. `line` is the row the lids or the lips close on: the darkest line of the variant's part.
- `mask` is one byte per pixel, how much of the variant shows: 255 on every changed pixel, soft at the edge, and 0 everywhere when no part is left.

### What sways

```
swayWeights(request, painted, alpha) -> { "ok": true, "version": 1 }, weights
```

The same `request`. `painted` (128 and more is painted) and the drawing's `alpha` have one byte per pixel, or `badValue` at the field. `weights` has one byte per pixel: 0 at the top of each painted piece and next to anything drawn that was not painted, 255 at the most at its lower end.

In the wasm module, `diffMask` and `swayWeights` work as `cutPlate` does: the page writes the two pictures one after the other into memory from `coreAlloc`, and takes the mask or the weights with `coreTake`, `w · h` bytes.

## Cel

```
celFrames(request) -> result
```

Anime Cel draws a cel on a painted background, filmed. This call says what happens in every frame at 24 frames a second: which drawing is under the camera, how the film weaves, and where every speck, hair and scratch is. A mark belongs to what it sits on, so it stays as long as that does: the background's for the whole loop, a cel's while its drawing is held and again when it comes back, the film's for one frame. No presets are involved.

```json
{ "version": 1, "seed": 7, "drawings": 8, "hold": 3, "length": 72, "weave": 0.6, "shift": 0.5, "celDust": 0.3, "backgroundDust": 0.3, "filmDirt": 0.4 }
```

Validation, checked in this order; the first failure is reported. As in `evaluate`, text that does not parse as a JSON object with these fields and types is `badJson` at `""`. Unknown extra fields are ignored.

| Field | Rule | Error code |
|---|---|---|
| `version` | equals 1 | `badVersion` |
| `seed` | integer, 0 to 4294967295 | `badValue` |
| `drawings` | integer, 1 to 24 | `badValue` |
| `hold` | integer, 1 to 4: frames each drawing is held | `badValue` |
| `length` | integer, 24 to 288: the least number of frames in the loop | `badValue` |
| `weave` | number, 0 to 8: root mean square of the weave, across and down each | `badValue` |
| `shift` | number, 0 to 8: the most a cel lands off its place | `badValue` |
| `celDust`, `backgroundDust`, `filmDirt` | number, 0 to 1 | `badValue` |
| `lit` | optional; empty, or a number from 0 to 1 for each drawing: the share of the picture its transmitted light covers | `badValue` |

**Reference pixels** here are pixels of a picture whose long side is 1440 px. `weave`, `shift` and every size are in them. Positions `at` are fractions of the picture; y points down, and a positive angle turns clockwise as seen.

```
{ "ok": true, "version": 1, "duration": us,
  "background": [mark, ...],
  "cels": [{ "offset": [x, y], "rotation": r, "marks": [mark, ...] }, ...],
  "frames": [{ "timeUs", "drawing", "weave": [x, y], "grainSeed": n, "marks": [mark, ...], "scratches": [{ "x", "light", "strength" }, ...] }, ...],
  "light": { "flashes": n, "allowed": bool } }

mark = { "kind": "speck" | "hair" | "scratch", "at": [x, y], "size": px, "angle": r, "bend": -1 to 1, "light": bool, "strength": 0 to 1, "seed": n }
```

- The loop is one drawing alone for `length` frames, or as many whole rounds of `drawings × hold` frames as reach `length`. Frame `i` starts at `round(i · 1000000 / 24)`.
- `cels` has one entry per drawing. A cel's rotation is about the picture's center and moves its edge by at most half of `shift`. A single drawing is never swapped, so it has no offset and no rotation.
- `weave` moves everything under the camera, and not the film's own marks. It is a sum of whole cycles of the loop: 80% of its power is below 2 Hz and the rest from there to 6 Hz. Each axis has a mean of 0 and the asked root mean square.
- A mark on a cel or on the background appears once the amount passes a value of its own, so raising an amount adds marks and never moves or drops one. Of the film's frames, a share of `1 - filmDirt` has none; most others have 1 to 3 marks, and about one in sixteen a burst of 8 to 21.
- `size` is the length of a hair or a scratch, and the width of a speck. `angle` is the direction of its length. Scratches on a cel are mostly upright: the lamps stand left and right and hardly show the others.
- A frame's `scratches` are lines down the whole film at `x`, which stay for many frames.
- `light.flashes` is the most flashes of the transmitted light in any second of the repeating loop. A flash is the lit share growing and shrinking again, or the other way around; changes under 0.01 are too small to count. `allowed` is false above 3 (WCAG 2.3.1), and the page then keeps the light off.
- Offsets, sizes and angles are rounded to six decimals.

## Watercolor

Watercolor simulates water and pigment on a grid of cells, in shaders, with the lineart as walls. A Haskell model runs the same steps on the CPU, to check the shaders and to choose the numbers. This section is what the two share: the pigments, the simulation's parameters, the walls, the runs, the recording of a painting, the project and the saved file. The model began as Curtis et al., "Computer-Generated Watercolor" (1997), simplified. The order of the passes and the equations not given here are in the header of `hs/src/Amoeba/Watercolor/Model.hs`.

Every length is in cells and every rate is per step. Cell `(i, j)` covers `i` to `i + 1` across and `j` to `j + 1` down, from the top left corner; its middle is at `(i + 0.5, j + 0.5)`. Amounts of water and paint have no unit: 1 is a well-wet cell, and a normal layer of paint.

### Pigments

`contract/watercolor/pigments.json` lists the pigments in the order the page shows them.

| Field | Meaning |
|---|---|
| `key` | The pigment's name in projects and recordings. Never renamed, since links carry it |
| `name` | `{ "en", "ja" }`. The Japanese names are drafts nobody has checked |
| `absorption`, `scattering` | Kubelka-Munk K and S of a layer of amount 1, for linear red, green and blue; every number is above 0 |
| `granulation` | 0 to 1: how much more settles in the paper's hollows than on its heights |

**Paint.** A mix is a number of parts of each pigment, `{ "ultramarine": 2, "burntSienna": 1 }`: whole numbers from 1, at most 8 parts together. The simulation does not know pigments, only what a mix adds up to: K and S for red, green and blue, and the grain, which is the mean of K times the granulation. So any number of pigments can meet on a sheet. The seven sums of an amount `q` of a mix are `q` times the mean of its parts.

**Color.** The paint in a cell, carried by the water and settled together, is one layer. For each linear channel:

```
a = 1 + K / S              b = sqrt(a * a - 1)
d = a * sinh(b * S) + b * cosh(b * S)
R = sinh(b * S) / d        T = b / d
color = R + T * T * under / (1 - R * under)
```

`under` is the sheet: cream paper lit from the upper left, its tooth giving the light and shade, or 1 for plain white paper. With no paint the color is `under`. The result is encoded as sRGB for the screen. The coefficients were computed, as in section 5.1 of the paper, from the color a layer of amount 1 should have over white and over black.

**Settling and lifting.** In each step, in a wet cell of paper height `h`, all seven sums move alike between the water (`g`) and the paper (`d`). `n` is the grain of the paint over its mean K, 0 to 1, in the water and on the paper:

```
down = g * settle * rim * (1 + n * (0.5 - h)) * (1 - (spread[0] + spread[1] * n))      at most half of g
up   = d * lift * (1 + n * (h - 0.5)) * (1 - (staining[0] + staining[1] * n))
rim  = 1 + pigment.rim * edge^3 * (1 - smoothstep(0.04, 0.16, water))
```

`edge` is 1 at the edge of a wet area and 0 deep inside it. Where a cell dries, what is still in the water settles at once.

### Parameters

`contract/watercolor/parameters.json` (version 2) holds the numbers both sides step with. They were chosen by eye, next to the prototype the team approved.

| Field | Meaning |
|---|---|
| `stepsPerSecond` | Steps the page runs in a second of painting |
| `flow.cell` | Cells along one side of a level and velocity cell, a whole number |
| `flow.pressure` | How strongly a slope of the water's level speeds it up |
| `flow.tension` | How strongly thick water draws in the thin water beside it |
| `flow.viscosity`, `flow.drag` | How much neighbouring water moves together, and how fast it stops |
| `flow.level` | How fast two neighbouring cells even out their water |
| `flow.film` | The depth up to which a wet cell still holds water back and passes on less paint |
| `flow.gravity` | How hard a board stood upright pulls the water down; a tilt pulls by its sine |
| `flow.drip` | How much of a cell's water drips off over the low rim of the sheet |
| `edge.hold`, `edge.tip`, `edge.notch` | The depth of water that dry paper keeps out, and how many times that at a tip and in a notch of the wet area |
| `water.evaporation` | Water lost everywhere |
| `water.edgeEvaporation`, `water.edgeReach` | Water lost on top at the edge of a wet area, fading out over about `edgeReach` cells |
| `water.dryer` | How many times as much is lost under the dryer |
| `capillary.absorption`, `capillary.swell` | Water the paper takes from the cell above it, up to its capacity, and how much damp a unit of it makes |
| `capillary.spread`, `capillary.minimum` | How fast damp passes on to a drier neighbour, and the least damp from which it does |
| `capillary.threshold` | The damp at which paper no longer keeps water out |
| `pigment.settle`, `pigment.lift`, `pigment.rim`, `pigment.staining`, `pigment.spread` | The numbers in the formulas above |
| `pigment.slope` | How far grainy paint slides into the paper's hollows |
| `pigment.mixing` | How fast paint evens out between neighbouring wet cells |
| `brush.*` | What a tool does: see Recordings |
| `runs.*` | See Runs |
| `papers.*.grain` | The size of the largest bumps |
| `papers.*.depth`, `papers.*.fibre` | How far heights are from flat, and how much of that is fibres |
| `papers.*.relief` | How strongly the tooth is lit; only for the picture |
| `papers.*.capacityMin`, `papers.*.capacityMax` | The water a cell of paper holds: `capacityMin + h * (capacityMax - capacityMin)` |

**Scale.** The parameters are for a grid of 512 cells on its shorter side. A painting's `scale` is `shorter side / 512`, and on another grid the same painting comes out alike when

- `stepsPerSecond`, `edgeReach`, `viscosity`, `level`, `slope`, `mixing` and `capillary.spread` are multiplied by `scale`, with `viscosity` and `spread` at most 0.2, `level` at most 0.12 and `mixing` at most 0.05, past which a step is not stable;
- `drag`, `drip`, `evaporation`, `edgeEvaporation`, `absorption`, `settle` and `lift` are divided by it;
- the paper is read, and the runs move, in cells of a grid of scale 1;
- the others stay as they are.

**Paper.** The height `h` of the sheet at `(x, y)`, in cells of a grid of scale 1, comes from the seed alone. `noise(o, x, y)` mixes the corners `unit(hash32(seed, o, m, n))` around it with weights `s(t) = t * t * (3 - 2 * t)`, and `a = (x, y) / grain`:

```
q     = a + 0.55 * (noise(3, 0.9 a) - 0.5, noise(4, 0.9 a) - 0.5)
bumps = 0.46 * noise(0, q) + 0.34 * noise(1, 1.9 * (0.8 qx - 0.6 qy, 0.6 qx + 0.8 qy)) + 0.2 * noise(2, 4.1 q)
fibre = noise(5, 0.18 x + 3 * noise(6, 0.1 x, 0.1 y), y)
h     = 0.5 + 1.7 * papers.depth * (bumps - 0.5) + papers.fibre * (fibre - 0.5)      kept within 0 to 1
broad = 0.65 * noise(7, x / 48, y / 48) + 0.35 * noise(8, x / 19, y / 19)
```

`broad` makes the sheet hold water unevenly, so that the front of a wash breaks into fingers.

### Walls

```
waterBarrier(request, lineart) -> result, mask
```

```json
{ "version": 1, "width": 1600, "height": 1200, "cells": [682, 512], "leak": 0, "reading": "alpha" }
```

Validation, checked in this order; the first failure is reported. As in `evaluate`, text that does not parse as a JSON object with these fields and types is `badJson` at `""`. Unknown extra fields are ignored.

| Field | Rule | Error code |
|---|---|---|
| `version` | equals 1 | `badVersion` |
| `reading` | `"alpha"` or `"luminance"` | `badValue` |
| `width`, `height` | integer, 1 to 8192; at most 40 000 000 pixels together. Both are reported at `width` | `badValue` |
| `cells` | two integers, 1 to 2048: the grid, across and down | `badValue` |
| `leak` | number, 0 to 1: 0 is a full barrier, 1 is realistic. The page starts at 0 | `badValue` |
| `lineart` | straight RGBA, top row first, `4 * width * height` bytes | `badValue` |

```
{ "ok": true, "version": 1, "walls": 5120 }
```

- `mask` is one byte per cell, top row first: 0 lets water through, 255 stops it, and what is between lets some through. `walls` is how many are 255.
- With `"alpha"` a pixel is as much line as it is opaque; with `"luminance"`, as it is dark, for an opaque picture on a light background. The page picks `"alpha"` when at least 1% of the picture's pixels are transparent.
- A cell is as much line as the strongest pixel it covers, however thin the line. Of two neighbouring pixels below 64 of 255, side by side or one above the other, the stronger counts as 64 when what each has beyond the paper adds up to 56: that is how a thin, light line looks once a drawing app has smoothed it. A pixel beside one that is line on its own is only that line's edge. The paper is read two pixels away from the pair on both sides, and the darker one counts, so that shadows are no lines.
- A cell's line is measured against the paper around it, as a share of the light that paper gives back: `255 * (line - paper) / (255 - paper)`. The paper is the median strength of blocks about 1/64 of the shorter side (at least 16 pixels), the lightest of a block and those around it, blended between blocks, and never more than 128. A share of 64 is a wall. On paper that is grey itself, as in a photo of a sketchbook, less is enough: 64 less twice the picture's median paper, down to 24, if a neighbouring cell has it too. On an opaque picture whose background is darker than about 115 of 255, every cell is a wall: the page tells the artist when hardly any cell is left to paint.
- Gaps of up to two cells are closed only where water would pass from one area to another, by a seam one cell wide. The narrow spaces between close lines, as in hair or hatching, stay open to paint.
- A higher `leak` only weakens walls: seams are gone at 0.5, and a line's cells weaken by how little of them it fills.

In the wasm module, `waterBarrier` works as `diffMask` does: the page writes the lineart into memory from `coreAlloc`, and takes the mask with `coreTake`.

### Runs

On a tilted board a drop can break away from deep water at the edge of a wash and run down, leaving a film of paint. At most `runs.most` are on their way at once. Where one starts depends on the painting on the graphics card, so the page decides it and writes it down as an event; from there on its way is the same everywhere. Lengths and volumes are in cells of a grid of scale 1.

- The page looks for the deepest water at the low edge of what is wet, from a tilt whose sine is `gentlest`. It starts a run there when that water is at least `full / (0.45 + sine)` deep and no run on its way has its spring within `apart` cells to the side, with the chance `chance` at each look. The chance comes from the project's seed and the step.
- A run begins with a volume in `volume`, a spring whose half width is in `feed`, a pace of 0.7 to 1.3 and a sway, from `unit(hash32(seed, k, 0, 0))` with `k` 1, 0, 2 and 3.
- Its half width is `sqrt(volume / round)`, at most `widest`. Each step it goes down by up to `fastest`, by `speed`, the sine of the tilt and its width, and a little sideways, in waves.
- While it is within `farthest` of its spring, lighter than `fullest` and the spring deeper than `shallow`, it draws the share `draw` of the water there, with its paint; `yield` is how much volume that gives.
- It lays down a film `film` deep, and ends when its volume is below `end`, where it leaves up to `leaves` more, or off the sheet, or when the board is laid flat.
- A wall stops it. Runs that touch become one.

`contract/watercolor/runs/NAME.run.json` holds the start of a run on a board with walls, and `NAME.result.json` how many steps it lasts and, every ten steps, where it is and its half width.

### Recordings

A painting as what was done to it, for the Haskell model and for reporting problems. The page keeps it in memory and never sends it. `contract/watercolor/strokes/NAME.recording.json` are the test paintings; `NAME.result.json` holds the means of the finished painting over blocks of `block` cells, for water, damp, the seven sums, in that order.

```json
{ "version": 2, "cells": [160, 120], "scale": 1, "seed": 7, "paper": "medium", "walls": [[120, 0, 2, 59]], "steps": 900,
  "events": [
    { "step": 0, "kind": "tilt", "tilt": [0, 15] },
    { "step": 0, "kind": "brush", "at": [40, 60], "radius": 14, "lean": 0.35, "turn": 0.6, "water": 0.6, "pigment": 0.5, "mix": { "ultramarine": 1 } }] }
```

| Field | Rule |
|---|---|
| `version` | equals 2. Version 1, of the first release, is still read by the model: round dabs, one pigment each from a `palette`, and 60 steps a second |
| `cells` | two integers, 1 to 2048: the grid |
| `scale` | number, 0.25 to 4: see Scale above. A test painting that stands for a piece of a larger one has 1 |
| `seed` | integer, 0 to 4294967295 |
| `paper` | `"smooth"`, `"medium"` or `"rough"` |
| `walls` | boxes `[x, y, width, height]` of full walls, whole cells inside the grid. For test paintings: the page leaves it empty, since the lineart is the artist's |
| `steps` | integer, 1 to 1 000 000: how many steps to run |
| `events` | at most 100 000, in the order of their `step` |

An event happens before step `step` (from 0, below `steps`) runs, and those of the same step in their order.

| `kind` | Fields |
|---|---|
| `"brush"` | `at`, `radius`, `lean`, `turn`, `water`, `pigment`, `mix` |
| `"water"` | `at`, `radius`, `lean`, `turn`, `water`: a brush without paint |
| `"towel"` | `at`, `radius`, `lean`, `turn` |
| `"tilt"` | `tilt`: `[right, down]` in degrees, together at most 80. A board starts flat |
| `"dryer"` | `on` |
| `"run"` | `at`, `depth` of the water it breaks from, `ink` (the seven sums for water of depth 1), `seed` |

- `at` is in cells and may lie outside the grid; `radius` is 0.5 to 1024 cells; `lean`, `water` and `pigment` are 0 to 1; `turn` is in radians, clockwise from the right.
- A touch is an oval, `1 + brush.lean[0] * lean` times the radius along `turn` and `1 - brush.lean[1] * lean` times across, with an edge that follows the paper's tooth. It does not reach behind a wall: a cell gets as much of it as the straight way there from its middle is open.
- **Brush and water.** The brush wants the water `depth[0] + depth[1] * water + depth[2] * water^2` deep. A touch gives `fill` of what is missing to that, and `feed` of what is missing to `most` times that, which only tells when the brush is held. The paint it leaves is `ink[0] * pigment^ink[1]` for water of depth 1, and a little is rubbed off even where nothing is missing (`leave`). Below `dry[1]` of water the brush is dry and touches only the tops of the paper. `lift` is how much settled paint it loosens, without paint last.
- **Towel.** Takes the share `towel` of the water and its paint, some of the damp, and a little of what has settled, more where it is wet.
- Dragging a brush leaves a touch every quarter of its radius; holding it still leaves one every 8 steps.
- Undo takes the undone stroke's events out and sets the step back to where the stroke began.

### Project

```json
{ "version": 1, "tool": "watercolor", "mix": { "ultramarine": 2, "burntSienna": 1 }, "wells": [{ "quinacridoneRose": 1 }, null, null],
  "brush": 0.05, "water": 0.7, "pigment": 0.5, "lean": 0.4, "turn": 0.6, "tilt": [10, 25], "paper": "medium", "leak": 0, "seed": 1 }
```

A link's JSON, packed like the other tools' links. `mix` is what the brush holds and `wells` the three mixes kept beside it, null for an empty one. `brush` is the brush's radius as a share of the sheet's shorter side, 0.002 to 0.25; `turn` is 0 to pi; the others are as above. A field that is missing or out of range keeps the value already in use. A link of the first release has a `palette` instead of a `mix`: its first pigment goes into the brush. The lineart and the painting are never in a link.

### Saved paintings

A project file (see Project files) with the tool `"watercolor"`. It holds the painting as it stands, and not how it came about, so it opens at once, still wet if it was. Its `project.json` has, beside the fields of every project:

| Field | Rule |
|---|---|
| `project` | the project above; fields out of range fall back to the defaults |
| `size` | `[width, height]` of the sheet in pixels: at most 4096 on a side and 16 000 000 together |
| `cells`, `scale` | the grid, as in a recording. A painting keeps its grid on every device |
| `step`, `wet` | how many steps it has run, and whether there is still water on it |
| `board` | `{ "tilt", "runs" }`: the runs on their way, each `{ "at", "spring", "depth", "feed", "volume", "ink", "pace", "sway" }` |
| `reading` | `"alpha"` or `"luminance"` for a painting with a lineart, else null |
| `film` | the step of each picture of the timelapse, in order |

Its parts:

- `sheet.gz`: gzip of the cells, as little-endian half floats: four planes one after the other, each with four numbers a cell, top row first. They are water, damp, the grain in the water and on the paper; K for red, green and blue and S for blue, in the water; the same on the paper; and S for red and green in the water, then on the paper.
- `lineart.png` and `walls.gz` (gzip of one byte a cell), with a lineart only.
- `timelapse/00000.jpg` and so on, one for each number in `film`. Together they are at most 30 MB: past that, every other one is left out.

A file with anything missing, out of range, of the wrong length or not a finite number is refused as a whole, and the painting on the page stays.

The page also keeps the last painting in the browser's own storage (IndexedDB, database `amoeba-projects`) as the same file. It never leaves the device.

## Project files

A saved project of any tool is a `.amoeba` file: a ZIP whose entries are stored without compression. `project.json` comes first:

```json
{ "app": "amoeba_playground", "version": 1, "tool": "watercolor" }
```

and the tool's own fields; the other entries are the tool's parts. So far only Watercolor saves projects. Opening one checks the ZIP's directory and every part's CRC-32 before anything on the page changes. A higher `version` is refused with a note to reload the page, and a file of another tool with that tool's name.

## Golden files

`contract/examples/NAME.request.json` is written by hand. `contract/examples/NAME.result.json` is written by the Haskell `golden` command and never by hand. Both test suites load every pair. Integers and strings must match exactly; other numbers within `1e-9`. `contract/links/NAME.input.json` (`{timing, link}`) and `NAME.result.json` work the same way for `readLink`. `contract/riso/NAME.request.json` and `NAME.result.json` work the same way for `risoFrames`. `contract/plate/NAME.input.json` (`{request, alpha}`, where `alpha` is rows of `#` for 255, `+` for 60 and `.` for 0) and `NAME.result.json` work the same way for `cutPlate`; their result also has `fieldCrc`, the CRC-32 of the field's bytes, 0 on an error. `contract/print/NAME.input.json` (`{job, colors, rows}`, a picture as rows of letters with an RGBA color for each; `more` holds the rows of the job's other pictures, `mask` the white mask as rows of `#` for 255 and `.` for 0) and `NAME.result.json` work the same way for print kits, with that picture also as the small copy; their result also has `crcs`, the CRC-32 of every file. `contract/cel/NAME.request.json` and `NAME.result.json` work the same way for `celFrames`. `contract/tachie/NAME.request.json` and `NAME.result.json` work the same way for `tachieMotion`; `NAME.input.json` holds `{request, colors, base, variant}` for `diffMask`, pictures as rows of letters again, or `{request, painted, drawing}` for `swayWeights`, rows of `#` and `.`; their results also have `maskCrc` or `weightsCrc`, the CRC-32 of the bytes. `contract/watercolor/NAME.input.json` (`{request, colors, lineart}`, the picture as rows of letters) and `NAME.result.json` work the same way for `waterBarrier`, with `maskCrc`. `contract/watercolor/runs/NAME.run.json` and `NAME.result.json` work the same way for the runs, and `contract/watercolor/strokes/NAME.recording.json` and `NAME.result.json` for whole paintings: the shaders are compared with those by `pnpm -C web compare:watercolor`, where all of one kind may be off by 0.5% and a block by 6%. The folder's other files are written by hand.

## GIF and APNG export

A second module, `amoeba-export` (`hs/wasm/Export.hs`), writes GIF and APNG files. The page loads it only when someone exports one of those formats. One export runs at a time:

```
exportBegin(options) -> ok
exportSample(rgba) -> ok          -- any number of times, before the first frame
exportFrame(rgba, durationUs) -> length
exportFinish() -> length
```

Pixels are `width × height × 4` bytes of straight (not premultiplied) RGBA, written into the module's memory from `exportAlloc(n)` and freed with `exportFree`. A call that returns a length leaves that many bytes ready for `exportTake(pointer)`; the file is the concatenation of every frame's bytes and the finish bytes. A negative length or `false` is a failure, with the reason in `exportError()`.

`options`:

| Field | Type | Meaning |
|---|---|---|
| `format` | `"gif"` or `"apng"` | |
| `width`, `height` | int, 1 to 8192 | Output size in pixels |
| `frames` | int, 1 to 4000 | Exactly how many frames follow (APNG writes the count first) |
| `colors` | int, 0 or 2 to 256 | Palette size; 0 is lossless RGBA and is only allowed for APNG. Default 0 |
| `dither` | bool | Floyd–Steinberg dithering when there is a palette. Default false |
| `small` | bool | APNG: look for a smaller file, about a sixth less, in several times the time. Default false |

What the module does with them:

- The palette comes from the sampled pixels (8192 per sample frame), or from the first frame when nothing was sampled: a median cut for GIF, and for APNG the colors with the smallest squared error. With as many distinct colors as the palette holds or fewer, it is those colors exactly.
- GIF: pixels under half opacity become one transparent index. With transparency every frame is a full image cleared before the next; without, every frame after the first carries only the rectangle that changed. Delays are in centiseconds, carried over so their sum stays on the real length, and never below 2 (browsers slow faster frames down to 10).
- APNG: frames after the first carry only the changed rectangle, drawn over the frame before (dispose none, blend source). Delays are in 1/10000 s, carried over the same way. Lossless rows take the filter with the smallest sum of absolute values; palette rows are not filtered.
- A frame identical to the one before is written as one unchanged pixel, so held frames stay small.
- Same options and pixels, same bytes.

## Print kits

A third module, `amoeba-print` (`hs/wasm/Print.hs`), makes the files a print shop needs. The page loads it, in a worker, only when someone opens the print kit. One kit at a time:

```
printSides(bookJson) -> { "ok": true, "sides": [[page or null, ...], ...] } or an error as in evaluate
printPlan(jobJson, pointer, n) -> { "ok": true, "version": 1, "files": [names], "checks": [{ "code", "value", "ink" }] } or an error as in evaluate
printBegin(pointer, n) -> ok      -- the pictures' own pixels, one after the other, for the last plan
printNext() -> length             -- the next piece of the current file; -1 at the end of each file, -2 on a failure
printTake(pointer)                -- copies that piece out
printError() -> reason
```

Bytes go through `printAlloc(n)` and `printFree(pointer)`. The plan needs only a small copy of the picture: for Acsta the plate's alpha grid, for riso RGBA. `printBegin` takes straight RGBA of the sizes the job names, in the order the job lists them; a white mask has one byte per pixel. The same job and pixels give the same bytes, natively and in wasm.

A job has `version` 1, `tool`, `name` (the start of every file's name, cut to 20 plain letters, digits and dashes) and `options`. Lengths are millimetres. Every field is required. `options.files` lists the wanted files; codes it does not know are ignored. `language` is `"en"`, `"ja"` or `"pt"`: the info sheet's words and the layers' names. Nobody has checked a Japanese sheet, so `"ja"` gives Japanese layer names and an English sheet.

### `tool: "acsta"`

`plate` is a plate request, whose alpha the plan gets. `thickness` (1 to 15), `white` (0 to 1), `base` (`"oval"`, `"rectangle"`, `"rounded"`). `art` is the drawing's size in pixels, each side 1 to 30000. `back`, `baseArt` and `whiteMask` are the sizes of three more pictures, or null:

- `back` is the back's drawing as someone behind the piece sees it. It is turned over and fitted in the middle of the front's place, as large as it goes. The plate's alpha must cover both. White lies under what either side covers.
- `baseArt` covers the base, seen from above with the front of the piece at the bottom, and leaves 1 mm clear along the edge and around the slot. It has white of its own.
- `whiteMask` lies over the front's place: white stays where a byte is 128 or more.

| Option | Values | Meaning |
|---|---|---|
| `inks` | `"cmyk"`, `"rgb"` | What the PSD and the layered PDF are in. At most 300% ink. `pages` is always CMYK |
| `press` | `"fogra39"`, `"gracol"` | The coated paper CMYK is computed for: FOGRA39, or GRACoL 2006 (CGATS TR 006) |
| `blackOnly` | bool | Greys and black print with black ink alone |
| `dpi` | int, 150 to 1200 | |
| `whiteShades` | bool | The white follows the drawing's alpha. Otherwise it is solid wherever alpha is 77 or more |
| `whiteShrink` | 0 to 1 | How far the white stays inside the drawing's edge |
| `spots` | bool | Spot inks named `CutContour` and `White` in the PDFs |
| `redCut` | bool | The cut line is red instead of magenta |
| `cutWidth` | 0.01 to 2 | The cut line's width |
| `joined` | bool | The tab and the hole are part of the cut line. Otherwise they are layers of their own |
| `mirrored` | bool | Everything but the preview is mirrored |
| `baseApart` | bool | The base in files of its own |
| `play` | 0 to 1 | How much larger than the tab the slot is: `tab + play` by `thickness + play` |
| `notes` | bool | A layer with the sizes |
| `inches` | bool | Sizes in inches, with millimetres beside them on the info sheet |

Files: `art` (`_artwork.png`, and `_artwork-back.png` and `_artwork-base.png` if the job has those drawings), `white` (`_white.png`, `_white-base.png`), `cutline` (`_cutline.png`, always a 0.35 mm red line), `svg` and `dxf` (`_cut`), `psd` and `pdf` (`_layers`), `pages` (`_pages.pdf`, one page each for the drawing, the white and the cut, by the rules of PDF/X-1a:2001), `preview` (`_preview.png`, `_preview-back.png`), `info` (`_info.txt`). The tab goes as deep below y = 0 as the sheet is thick. The cut line is the plate's outline as Bézier curves, without the tremble the grid leaves in it and within 0.15 mm of it.

Checks: `twoSides` (there is a drawing on the back), `lowResolution` (dpi, under 250), `margin` (under 2), `bridges` (count), `narrow` (a part under about 4 mm wide), `small` (shorter side, under 30), `hole` (outside 2.5 to 4), `leaning` (how far the weight is from the base's middle), `seeThrough` (percent of the drawing), `noWhite`, `partWhite` (percent).

### `tool: "riso"`

`pages` has the picture of the side the job is about, or two side by side for a folded sheet: each `{ "width", "height", "small": { "width", "height" } }` (sides 1 to 30000, the small copy's 1 to 1024) or null for a blank page. `inks` has 1 to 4 of `{ "file", "name", "rgb": [r, g, b], "density" }`, `linePlate` is the index of the ink that prints line art or -1, `paper` is the proof's paper in RGB. With `linesOnly` the last of several inks is `linePlate`, prints line art alone and takes no part in the colour separation; a fourth ink must be one.

`book` is null for a single picture, else `{ "kind", "pages", "rightToLeft", "side" }`: `"sides"` puts one page on each side of a sheet, `"booklet"` two, in the order that folding the sheets into each other needs; 2 to 64 pages, `side` from 0. `printSides` takes a book and answers with every side that has something on it, its page indices from left to right and null for blanks; the page then plans and makes one job per side. In a booklet `trim` is the size of one page, and there is no bleed at the fold. Files of a book carry the side in their names, such as `_1front`; those for the whole book (`steps`, `info`) come with the first side.

| Option | Values | Meaning |
|---|---|---|
| `sheet`, `printable` | `{ "width", "height" }`, 50 to 500 | Turned on their side for a print that is wider than high |
| `trim` | the same, 20 to 500 | The finished size, in the middle of the page |
| `fill` | bool | The picture covers the finished size and its bleed, and what is over is cut off. Otherwise all of it fits inside, without bleed |
| `bleed` | 0 to 10 | |
| `page` | `"sheet"`, `"printable"`, `"bleed"` | What a page of the files is: the sheet, its printable area, or the finished size with its bleed (which leaves no room for marks) |
| `marks` | `"none"`, `"crop"`, `"registration"` | Registration includes crop marks |
| `dpi` | int, 150 to 600 | |
| `solidLimit` | 0.5 to 1 | The darkest tone of a large solid, one that a 10 mm disc fits in. Lines and small shapes stay at 1 |
| `dots` | bool | Round dots of pure black and white, at `lpi` (20 to 200) lines per inch, the darkest ink at 45°, then 75° and 15°; an ink for lines only takes 0° |
| `gain` | 0 to 0.25 | How much darker a 50% tone prints. The files are lightened so that tones print as meant; lines and solids stay |
| `listed` | bool | Print in the listed order. Otherwise the lightest ink first and the line art last |

Files: per ink, in printing order `n`: `pdf`, `psd`, `png` (`_n_<file>`), grey pages of one size where black is ink; `together` (`_all-inks.pdf`, a page per ink); `proof` (`_proof.png`, the inks multiplied on the paper at 150 dpi, without the machine's flaws); `steps` (`_steps.pdf`, tone steps from 0 to 100% for a test print); `info`.

The separation is the preview's (`web/src/tools/riso/separate.frag`), from a table with 33 steps a side, with the project's densities and without its flaws or its solid coverage: the machine adds those. Line art is solid where its mask is over one half. Tones under 1.5% are left out.

Checks: `lowResolution` (dpi, under 240), `outside` (mm past the printable area), `marksOutside`, `noBleed` (under 3 mm), and for each ink `empty`, `dense` (percent covered, over 60), `faint` (percent of the print with tones under 10%, over 10), `centre` (percent covered in the middle 30 mm of the sheet, over 50, for all but the last ink), `lead` (the same in the 50 mm at both short ends).
