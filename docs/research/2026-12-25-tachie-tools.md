# Moving portraits for CCFOLIA: tools, limits and motion

Research date: 2026-12-25, web only. No tool was bought or run, and nothing was tried in a CCFOLIA room. What a tool does is its seller's claim.

**Labels:** **[V]** read on the page. **[S]** seen only in search results. **[M]** measured here. **[A]** our reading or guess, which no source states.

## 1. Tools on sale

Booth pages are `booth.pm/ja/items/ID`. All [V] unless marked.

| Tool | Takes | Moves | Blinks / talks | Gives | Price |
|---|---|---|---|---|---|
| 動く立ち絵メーカー (9449901, since 2026-12-20) | A picture and 差分, up to 40 | 6 motions, the whole picture stretches | Yes / yes | APNG, WebP, ZIP, fitted to 1, 3, 5 or 10 MB; Chrome and Edge on Windows | ¥500 |
| 立ち絵ゆらゆらメーカー (9495605) | A picture, 差分 optional | Hair and cloth along lines one draws, breathing | Yes / yes | APNG, WebP, room ZIP; WebP and ZIP fitted | ¥0 / ¥980 |
| ぱちくり (9496100) | PSD, PNG sets | None listed | Blinks only | APNG ZIP, up to 200 combinations | ¥0 / ¥500 |
| まばたきAPNGメーカー (9243022) | Open, closed and half eyes | None listed | Blinks only | APNG, size by hand | ¥0 / ¥500 |
| うごく立ち絵メーカー (9099140) | A picture | 8 motions, state presets | Neither listed | APNG fitted to 1, 2 or 4 MB, WebM | ¥0 / ¥500 |
| 表情差分メーカー (9491961) | PSD | None listed | Blinks | PNGs, room ZIP with labels | ¥0 / ¥980 |
| 感情差分メーカー (9449922) | A picture | 16 emotion effects | Eyes and mouth stay | Labelled pieces in a ZIP | ¥0 / ¥600 |
| MotionCraft (8785547) | PSD, PNG, GIF | 10 motions | Yes / yes | PNG, GIF, MP4; Windows | ¥1,500 |
| 立ち絵よろず変換 (8654939, page now gone) [S] | Pictures | None | Neither | Square pieces, 6 color variants | ¥300 |

Made to order: a blink costs ¥1,000 (booth 4538254; skima 300875), an animated APNG from one's own art ¥3,000 and up (coconala 3226684), Live2D for CCFOLIA ¥20,000 (skima 300875).

So breathing, blinking and talking inside the size limit is no longer new. What the pages above leave open **[A]**:

- The face stretches with the body, or the picture gets small. ゆらゆら's own figures: 720 px, 4 s at 12 fps is about 15 MB as APNG and 3 MB as WebP, and fitted to 1 MB it is 431 px tall.
- The mouth moves for the whole loop.
- Half closed eyes and half open mouths have to be drawn.
- 差分 of another size are refused, not explained.
- Windows and Chrome only, or paid for the full size.

## 2. What people run into

- The animation stops or blurs after the upload: note.com/komagoma2525/n/n9a99bea6215d [V]
- 差分 jump when they are switched, since their canvases differ: note.com/chill1720/n/n8e3f161a3f4b [V]
- Heavy rooms: note.com/sayu_no_oyuwari/n/n4dd2241d99f9 suggests about 300 KB a file [V]
- Blinks timed by hand, frame by frame: note.com/zenranran/n/nda24b15339ee [V]
- A full body on the board loses its head in the message window: note.com/calm_auklet254/n/ncebfe65758cf [V]

## 3. CCFOLIA

- **Files over the limit** are made smaller and keep their frames since v1.33.5 (2025-09-16). Free rooms: about 1 MB and HD. PRO: about WQHD. ccfolia.fanbox.cc/posts/10579813 [V, official]. On v1.37.6 a 2.30 MB APNG became 862×485 and still moved, and files under 1 MB came back byte for byte: note.com/modern_thyme5209/n/na9534bb6caed [V]. A seller reports missing patches in files that were rebuilt: booth 9027182 [V]. This corrects our design of 2026-12-24, which said the animation is lost.
- **Either side over the limit** makes it smaller too: 1280 wide or 720 tall, 2560 or 1440 on PRO [S].
- **PRO's 5 MB** is from users' pages, not CCFOLIA's [V].
- **Animated WebP** moves, at about half the size of an APNG (same v1.37.6 test) [V]. The help lists only JPG, PNG, GIF and APNG: docs.ccfolia.com/pl-tutorial/character-edit/basic [V, official].
- **Labels** match the end of a message, the longest one wins, and the text from `@` on is hidden: docs.ccfolia.com/pl-tutorial/character-edit/character-icon [V, official]. A portrait goes on talking until another label is sent [A]. Hence `@通常` and `@発言`.
- **Size on the board:** the longer side is 駒サイズ × 24 px. Sides in multiples of 12 px look sharper, and tall pictures lose their top in the message window: docs.ccfolia.com/information/problems [V, official]
- **Cut-ins** close when their sound ends, or on a click outside: docs.ccfolia.com/gm-only/cutin [V, official]. A file that plays once may not start again: booth 4998077 [V]. Sold ones loop for about 2 s, start and end clear, and come with a sound of the same length. Sizes: 1280×720, 640×360, 500×500.
- **A character in one import.** The clipboard format cannot carry pictures: docs.ccfolia.com/developer-api/clipboard-api [V, official]. A room ZIP can, and other tools sell it, but its format is not documented and has changed before.

Other places: ユドナリウム takes 2 MB a picture, APNG included. A Discord sticker is an APNG of 320×320, 512 KiB and 5 s. OBS shows only the first frame of an APNG in an image source (booth 9027182) [V].

## 4. How a portrait moves

- **Blink.** Live2D's Cubism framework closes in 100 ms, stays 50 ms and opens in 150 ms (github.com/Live2D/CubismWebFramework, `cubismeyeblink.ts`) [V]. Aoike uses one closed frame at 15 fps and finds half, closed, half too slow for a reflex (news.mynavi.jp/techplus/article/kurieita-21) [V]. People blink about 17 times a minute at rest and 26 talking (pubmed 9399231) [V].
- **Mouth.** Aoike's loop is 0.67 s with uneven holds (kurieita-22) [V]. Unhurried Japanese has about 0.15 s to a mora [S].
- **Breath.** 12 to 20 a minute, out more slowly than in [S]. Animators let the head follow a moment later [S]. No source gives an amplitude; ours are guesses **[A]**.
- **Half closed eyes.** Fading between two drawings shows two eyes at once. Moving the closed lid's line up over the open eye looks drawn [M, on one eye].
- **Do not** snap the motion to whole pixels, stretch the face or the legs, or use speeds that do not fit the loop [A].

## 5. File size

An APNG cannot show an earlier pose again without storing it again, so the number of pose changes decides the size, and waiting on a pose costs almost nothing. Measured with our encoder on a flat-colored test character, 720 px tall, 6 s, breathing, leaning, hair, and blinks [M]:

| Poses held until a move of | Colors or quality | Size |
|---|---|---|
| 0.006 | APNG, 128 colors | 1,316 kB |
| 0.012 | APNG, 128 colors | 767 kB |
| 0.012 | APNG, 64 colors | 633 kB |
| 0.012 | APNG, 48 colors | 606 kB |
| 0 | WebP, 0.92 | 2,532 kB |
| 0.006 | WebP, 0.75 | 1,372 kB |
| 0.012 | WebP, 0.6 | 668 kB |

The hold is in the unit of `tachieMotion` (`contract/README.md`): a head, or a quarter of the figure. The browser's own WebP encoder writes whole frames, so WebP is not smaller here than an APNG with a palette, but it keeps soft shading better. The test character was flat cel art; painted portraits will be larger.

## 6. Not known

- How the files behave in a real room, on the free plan and on PRO: size, 差分 in the message window, labels.
- Whether the amplitudes look right in motion to someone who draws.
- What the rivals' files look like. Their free versions could be tried.
