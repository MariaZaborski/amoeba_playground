<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { TachieClient, TachieFrame } from '../../core/contract';
  import DemoStrip from '../../core/DemoStrip.svelte';
  import { demoFile, wantsDemo } from '../../core/demo';
  import demoBase from '../../core/demo/tachie.png';
  import demoClosed from '../../core/demo/tachie-eyes-closed.png';
  import demoHalfClosed from '../../core/demo/tachie-eyes-half.png';
  import demoHalfOpen from '../../core/demo/tachie-mouth-half.png';
  import demoOpen from '../../core/demo/tachie-mouth-open.png';
  import demoSway from '../../core/demo/tachie-sway.png';
  import { hash32 } from '../../core/hash';
  import { createHistory, undoKey } from '../../core/history';
  import { t } from '../../core/i18n';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from '../../core/link';
  import { acceptStill } from '../../core/still';
  import { createTachieClient } from '../../core/tachie';
  import { takeSharedFile } from '../../pwa/shared';
  import Controls from './Controls.svelte';
  import Drawings from './Drawings.svelte';
  import { alphaOf, drawingsOf, limitVariant, openVariant, pixelsOf, type Expression, type VariantSlot } from './drawings';
  import { castPose, createMotions, viewOf, type Cast, type Motions } from './export';
  import { linkJson, projectFromLink } from './link';
  import { frameAt } from './motion';
  import type { Slot } from './names';
  import { openExpressions, placeOf, problem } from './open';
  import PaintDialog from './PaintDialog.svelte';
  import { defaultProject, type TachieProject, type Target } from './project';
  import { createRenderer, type TachieRenderer } from './renderer';
  import TachieExport from './TachieExport.svelte';

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** The preview's `hold`: about what a file for a CCFOLIA room gets. */
  const HOLD = 0.006;
  const BACKDROPS = ['grey', 'white', 'dark', 'squares'] as const;

  const initial = defaultProject();
  let project = $state.raw<TachieProject>(initial);
  let committed = initial; // the project as of the last undo step
  const history = createHistory<TachieProject>();
  let canUndo = $state(false);
  let canRedo = $state(false);

  let canvas: HTMLCanvasElement;
  let line: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let renderer = $state.raw<TachieRenderer | null>(null);
  let client: TachieClient | null = null;
  let clientReady: Promise<TachieClient | null>;
  let motions = $state.raw<Motions | null>(null);

  let expressions = $state.raw<Expression[]>([]);
  let current = $state(0);
  let isDemo = $state(false);
  let painted = $state.raw<OffscreenCanvas | null>(null); // the hair and cloth that sway, as alpha
  let weights = $state.raw<{ data: Uint8Array; width: number; height: number } | null>(null);
  let frames = $state.raw<TachieFrame[] | null>(null);
  let failed = $state(false);

  let talking = $state(false);
  let playing = $state(!reducedMotion);
  let backdrop = $state<(typeof BACKDROPS)[number]>('grey');
  let showLine = $state(false);
  let gpuBack = $state(0); // the GPU came back, so everything is drawn again
  let gpuLost = $state(false);
  let noWebgl = $state(false);
  let noCore = $state(false);
  let dragging = $state(0);
  let opening = $state(false);
  let notes = $state.raw<string[]>([]);
  let picking: Slot | 'expression' | 'character' = 'character'; // what the next picked file is for
  let several = $state(true);
  let exportOpen = $state(false);
  let exporting = $state(false);
  let painting = $state<'sway' | VariantSlot | null>(null);
  let paintOpen = $state(false);
  let pendingLink: string | null = null; // a link's JSON, waiting for a drawing
  let linkNote = $state('');
  let otherTool = $state<string | null>(null); // where another tool's link opened here belongs
  let linkToCopy = $state<string | null>(null); // shown for copying by hand when the clipboard refused

  const shown = $derived<Expression | undefined>(expressions[current]);
  const cast = $derived<Cast | null>(expressions.length ? { project, expressions, sway: weights !== null, talking: t('tachie.talking') } : null);
  const view = $derived(cast && viewOf(cast, null));
  const shoulders = $derived(cast ? castPose(cast).shoulders : 0.2);
  const speaks = $derived(!!(shown?.variants.open ?? shown?.variants.halfOpen));
  const busy = $derived(opening || exporting);

  // ---------- project changes and undo ----------

  const preview = (next: TachieProject) => void (project = next);

  function commit(next: TachieProject) {
    project = next;
    if (JSON.stringify(next) === JSON.stringify(committed)) return;
    history.push({ kind: 'project', before: committed, after: next });
    committed = next;
    syncHistory();
  }

  function syncHistory() {
    canUndo = history.canUndo;
    canRedo = history.canRedo;
  }

  function undo() {
    if (exporting) return;
    const step = history.undo();
    if (step?.kind === 'project') project = committed = step.before;
    syncHistory();
  }

  function redo() {
    if (exporting) return;
    const step = history.redo();
    if (step?.kind === 'project') project = committed = step.after;
    syncHistory();
  }

  const reroll = () => commit({ ...project, seed: hash32(project.seed, 0x5eed, 2, 0) }); // from the old seed, so it stays reproducible

  // ---------- preset links ----------

  async function readHashLink() {
    if (!location.hash.startsWith(LINK_PREFIX)) return;
    const text = await decodeLink(location.hash);
    const tool = text && linkTool(text);
    const other = tool && tool !== 'tachie' ? tool : null;
    otherTool = other && `/${other}/${location.hash}`;
    if (!text || other || !projectFromLink(text, project)) {
      clearHash();
      linkNote = other ? t('link.forTool').replace('{tool}', t(`${other}.title`)) : t('tachie.link.broken');
      return;
    }
    pendingLink = text;
    if (expressions.length) applyPendingLink();
    else linkNote = t('tachie.link.waiting');
  }

  const clearHash = () => window.history.replaceState(null, '', location.pathname + location.search);

  function applyPendingLink() {
    if (!pendingLink || !expressions.length || exporting) return; // files being written: applied when they are done
    const next = projectFromLink(pendingLink, project);
    pendingLink = null;
    clearHash();
    if (!next) return;
    commit(next);
    linkNote = t('tachie.link.applied');
  }

  async function copyLink() {
    const url = `${location.origin}${location.pathname}${LINK_PREFIX}${await encodeLink(linkJson(project))}`;
    try {
      await navigator.clipboard.writeText(url);
      linkToCopy = null;
      linkNote = t('tachie.link.copied');
    } catch {
      linkToCopy = url;
      linkNote = t('tachie.link.copyFailed');
    }
  }

  // ---------- drawings ----------

  /** Frees what is no longer on the page. The pictures are the drawings' own, so no other expression uses them. */
  function release(old: Expression) {
    renderer?.forget(drawingsOf(old));
    old.base.close();
    for (const v of Object.values(old.variants)) v.picture.close();
  }

  function setCharacter(next: Expression[], demo: boolean) {
    const old = expressions;
    expressions = next;
    current = 0;
    painted = null;
    weights = null;
    isDemo = demo;
    if (!demo && project.shoulders !== null) commit({ ...project, shoulders: null }); // the line belonged to another figure
    old.forEach(release);
    applyPendingLink();
  }

  /** Runs one change to the drawings at a time, and says what went wrong. */
  async function change(run: (client: TachieClient) => Promise<string[]>) {
    if (busy) return;
    opening = true;
    notes = [];
    try {
      const c = await clientReady;
      notes = c ? await run(c) : [];
    } catch (e) {
      console.warn('The drawing could not be opened.', e);
      notes = [t('riso.decodeFailed')];
    }
    opening = false;
  }

  function openFiles(files: File[], as: typeof picking | 'anywhere') {
    if (!files.length || exportOpen || paintOpen) return;
    const stills = files.filter((f) => acceptStill(f.type));
    if (!stills.length) return void (notes = [t('riso.unsupported')]);
    void change(async (c) => {
      let where = as;
      if (where === 'anywhere') where = isDemo || !shown || !cast || stills.length > 1 ? 'character' : await placeOf(c, cast, shown, stills[0]);
      if (where === 'character' || !shown) {
        const { expressions: next, notes: said } = await openExpressions(c, stills, null, []);
        if (next.length) setCharacter(next, false);
        return said;
      }
      if (where === 'expression') {
        const { expressions: next, notes: said } = await openExpressions(c, stills, expressions[0], [expressions[0].file.name]);
        if (next.length) {
          expressions = [...expressions, ...next];
          current = expressions.length - next.length;
        }
        return said;
      }
      return setDrawing(c, where, stills[0]);
    });
  }

  async function setDrawing(c: TachieClient, slot: Slot, file: File): Promise<string[]> {
    const old = shown!;
    try {
      if (slot !== 'base') {
        replaceVariant(slot, await openVariant(c, old, file));
        return [t('tachie.placed').replace('{name}', file.name).replace('{slot}', t(`tachie.slot.${slot}`))];
      }
      const alone = expressions.length === 1 && !Object.keys(old.variants).length;
      const { expressions: [next], notes: said } = await openExpressions(c, [file], alone ? null : expressions[0], []);
      if (!next) return said;
      next.name = old.name;
      for (const [key, v] of Object.entries(old.variants)) next.variants[key as VariantSlot] = await openVariant(c, next, v.file);
      expressions = expressions.map((e) => (e === old ? next : e));
      release(old);
      return said;
    } catch (e) {
      return [problem(e, file, old)];
    }
  }

  function replaceVariant(slot: VariantSlot, next: Expression['variants'][VariantSlot]) {
    const old = shown!;
    const { [slot]: before, ...others } = old.variants;
    renderer?.forget(drawingsOf(old));
    expressions = expressions.map((e) => (e === old ? { ...old, variants: next ? { ...others, [slot]: next } : others } : e));
    if (before && before.picture !== next?.picture) before.picture.close();
  }

  function pick(what: typeof picking) {
    picking = what;
    several = what === 'character' || what === 'expression';
    // The attribute has to be there before the picker opens.
    requestAnimationFrame(() => fileInput.click());
  }

  function remove(what: VariantSlot | 'expression') {
    if (busy || !shown) return;
    if (what !== 'expression') return replaceVariant(what, undefined);
    const old = shown;
    expressions = expressions.filter((e) => e !== old);
    current = Math.min(current, expressions.length - 1);
    release(old);
  }

  async function openDemo() {
    await change(async (c) => {
      const files = await Promise.all(
        ([[demoBase, 'demo.png'], [demoClosed, 'demo_目閉じ.png'], [demoHalfClosed, 'demo_半目.png'], [demoOpen, 'demo_口開け.png'], [demoHalfOpen, 'demo_口半開き.png']] as const).map(([url, name]) => demoFile(url, name)),
      );
      const sway = await createImageBitmap(await demoFile(demoSway, 'sway.png'));
      const { expressions: next, notes: said } = await openExpressions(c, files, null, []);
      if (expressions.length) return []; // someone was faster with a drawing of their own
      setCharacter(next, true);
      painted = paintFrom(sway);
      sway.close();
      return said;
    });
  }

  /** White on black as paint. */
  function paintFrom(picture: ImageBitmap): OffscreenCanvas {
    const data = new ImageData(pixelsOf(picture) as Uint8ClampedArray<ArrayBuffer>, picture.width, picture.height);
    for (let i = 0; i < data.data.length; i += 4) data.data[i + 3] = data.data[i];
    return onCanvas(data);
  }

  function onCanvas(data: ImageData): OffscreenCanvas {
    const made = new OffscreenCanvas(data.width, data.height);
    made.getContext('2d')!.putImageData(data, 0, 0);
    return made;
  }

  // ---------- painting ----------

  function openPaint(what: 'sway' | VariantSlot) {
    if (busy) return;
    painting = what;
    paintOpen = true;
  }

  const figure = (e: Expression) => ({ x: e.bounds.x0, y: e.bounds.y0, width: e.bounds.x1 - e.bounds.x0, height: e.bounds.y1 - e.bounds.y0 });

  /** What the paint dialog works on. */
  const paintJob = $derived.by(() => {
    if (!shown || !painting) return null;
    if (painting === 'sway') return { art: shown.base, paint: painted, box: figure(shown), title: t('tachie.sway.paint'), intro: t('tachie.sway.intro') };
    const v = shown.variants[painting];
    if (!v) return null;
    return { art: v.picture, paint: v.allowed ?? maskPaint(v.mask, v.picture.width, v.picture.height), box: figure(shown), title: t(`tachie.slot.${painting}`), intro: t('tachie.limit.intro') };
  });

  function maskPaint(mask: Uint8Array, width: number, height: number): OffscreenCanvas {
    const data = new ImageData(width, height);
    mask.forEach((m, i) => (data.data[4 * i + 3] = m ? 255 : 0));
    return onCanvas(data);
  }

  function onPaint(paint: OffscreenCanvas | null) {
    if (painting === 'sway') return void (painted = paint);
    const slot = painting;
    const v = slot && shown?.variants[slot];
    if (!v) return;
    void change(async (c) => {
      replaceVariant(slot, await limitVariant(c, shown!, v, paint ?? onCanvas(new ImageData(2, 2))));
      return [];
    });
  }

  // How freely each place sways follows the paint and the drawing's outline.
  $effect(() => {
    const paint = painted;
    const first = expressions[0];
    if (!paint || !first || !client) return void (weights = null);
    let stale = false;
    const { width, height } = first.size;
    client
      .swayWeights(first.size, alphaOf(pixelsOf(paint, width, height)), alphaOf(pixelsOf(first.base)))
      .then((data) => !stale && (weights = { data, width, height }))
      .catch((e) => console.warn('The sway could not be worked out.', e));
    return () => (stale = true);
  });

  // ---------- motion and drawing ----------

  $effect(() => {
    if (!motions || !cast || !shown) return;
    let stale = false;
    motions(cast, shown, talking && speaks, HOLD)
      .then((next) => !stale && ((frames = next), (failed = false)))
      .catch((e) => {
        console.warn('The motion could not be made.', e);
        if (!stale) failed = true;
      });
    return () => (stale = true);
  });

  $effect(() => {
    void gpuBack;
    renderer?.setWeights(weights);
    drawn = -1;
  });

  let drawn = -1; // the frame on the canvas; -1 asks for a new drawing
  let began = 0;
  let at = 0; // microseconds into the loop
  $effect(() => {
    void [view, shown, frames, gpuBack];
    drawn = -1;
  });

  function tick(now: number) {
    const f = frames;
    if (f && view && shown && renderer && !gpuLost && !exporting) {
      const length = project.length * 1e6;
      if (playing) at = ((now - began) * 1000) % length;
      else began = now - at / 1000;
      const i = frameAt(f, at);
      if (i !== drawn) {
        renderer.draw(drawingsOf(shown), f[i], view.view, view.width, view.height);
        drawn = i;
      }
    } else began = now - at / 1000;
  }

  // The shoulder line lies over the preview in a canvas of the same size.
  $effect(() => {
    if (!view || !line) return;
    const { frame, pose } = view.view;
    Object.assign(line, { width: view.width, height: view.height });
    if (!showLine) return;
    const g = line.getContext('2d')!;
    g.fillStyle = '#ff2f92';
    g.fillRect(0, ((pose.shoulders - frame.y) / frame.height) * view.height - 2, view.width, 4);
  });

  function setExporting(now: boolean) {
    exporting = now;
    if (!now) applyPendingLink();
  }

  // ---------- input ----------

  const filesOf = (e: DragEvent | ClipboardEvent) => [...(('dataTransfer' in e ? e.dataTransfer : (e as ClipboardEvent).clipboardData)?.files ?? [])];

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = 0;
    openFiles(filesOf(e), 'anywhere');
  }

  function onPaste(e: ClipboardEvent) {
    const files = filesOf(e);
    if (!files.length) return;
    e.preventDefault();
    openFiles(files, 'anywhere');
  }

  function onKey(e: KeyboardEvent) {
    const action = exportOpen || paintOpen ? null : undoKey(e);
    if (!action) return;
    e.preventDefault();
    if (action === 'undo') undo();
    else redo();
  }

  onMount(() => {
    renderer = createRenderer(canvas);
    if (!renderer) noWebgl = true;
    else {
      renderer.onLost(() => (gpuLost = true));
      renderer.onRestored(() => {
        gpuLost = false;
        gpuBack++;
      });
    }
    clientReady = createTachieClient().then((c) => {
      client = c;
      noCore = !c;
      motions = c && createMotions(c);
      return c;
    });
    takeSharedFile().then((file) => {
      if (file) openFiles([file], 'character');
      else if (wantsDemo() && !expressions.length) void openDemo();
    });
    readHashLink();
    window.addEventListener('hashchange', readHashLink);
    let raf = requestAnimationFrame(function loop(now) {
      untrack(() => tick(now));
      raf = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('hashchange', readHashLink);
      renderer?.dispose();
    };
  });
</script>

<svelte:window
  ondragover={(e) => e.preventDefault()}
  ondragenter={() => dragging++}
  ondragleave={() => (dragging = Math.max(0, dragging - 1))}
  ondrop={onDrop}
  onpaste={onPaste}
  onkeydown={onKey}
/>

<main class="tachie">
  <header class="topbar">
    <h1>{t('tachie.title')}</h1>
    <div class="tools">
      <button type="button" onclick={undo} disabled={!canUndo || exporting} title={t('riso.undoKeys')}>{t('tachie.undo')}</button>
      <button type="button" onclick={redo} disabled={!canRedo || exporting} title={t('riso.redoKeys')}>{t('riso.redo')}</button>
      <button type="button" class="primary export" onclick={() => (exportOpen = true)} disabled={!cast || busy || noWebgl || gpuLost}>{t('tachie.export')}</button>
    </div>
    {#if !shown || isDemo}<LanguageSwitch />{/if}
  </header>

  <section class="stage" aria-label={t('riso.preview')}>
    {#if isDemo}<DemoStrip open={() => pick('character')} formats={t('tachie.formats')} button={t('tachie.demo.open')} disabled={busy} />{/if}
    <div class="view {backdrop}">
      {#if noWebgl}<p class="message">{t('tachie.noWebgl')}</p>{:else if noCore}<p class="message">{t('tachie.noCore')}</p>{:else if gpuLost}<p class="message">{t('tachie.lost')}</p>{/if}
      <canvas bind:this={canvas} hidden={!shown || noWebgl || gpuLost} aria-label={t('riso.preview')}></canvas>
      <canvas bind:this={line} class="line" hidden={!shown || !showLine} aria-hidden="true"></canvas>
      {#if !shown && !noWebgl && !noCore && !(opening && !notes.length)}
        <div class="drop">
          <p class="drop-title">{t('tachie.drop')}</p>
          <button type="button" class="primary" disabled={busy} onclick={() => pick('character')}>{t('tachie.chooseFiles')}</button>
          <p class="formats">{t('tachie.formats')}</p>
          <p class="privacy">{t('riso.privacy')}</p>
        </div>
      {/if}
    </div>
    {#if dragging > 0}<div class="dropping" aria-hidden="true">{t('tachie.dropHere')}</div>{/if}
    <div class="bar">
      <button type="button" disabled={!shown} onclick={() => (playing = !playing)}>{t(playing ? 'tachie.pause' : 'tachie.play')}</button>
      <div class="pair" role="group" aria-label={t('tachie.state')}>
        <button type="button" aria-pressed={!talking || !speaks} disabled={!shown} onclick={() => (talking = false)}>{t('tachie.resting')}</button>
        <button type="button" aria-pressed={talking && speaks} disabled={!speaks} title={speaks ? '' : t('tachie.needsMouth')} onclick={() => (talking = true)}>{t('tachie.speaking')}</button>
      </div>
      <label class="backdrop"><span>{t('tachie.backdrop')}</span>
        <select bind:value={backdrop}>{#each BACKDROPS as b (b)}<option value={b}>{t(`tachie.backdrop.${b}`)}</option>{/each}</select>
      </label>
      {#if shown && !isDemo}<button type="button" class="open" disabled={busy} onclick={() => pick('character')}>{t('tachie.openAnother')}</button>{/if}
      <div class="status" role="status">
        {#if opening}<p>{t('riso.opening')}</p>{/if}
        {#if failed}<p>{t('tachie.failed')}</p>{/if}
        {#each notes as note (note)}<p>{note}</p>{/each}
      </div>
    </div>
  </section>

  <aside class="controls">
    {#if shown}
      <!-- Frozen while files are written, so they show the settings they started with. -->
      <fieldset class="frozen" disabled={busy}>
        <Drawings
          {expressions}
          {current}
          oncurrent={(i) => (current = i)}
          onname={(name) => (expressions = expressions.map((e, i) => (i === current ? { ...e, name: name.trim() || t('tachie.usual') } : e)))}
          onpick={pick}
          onremove={remove}
          onlimit={openPaint}
        />
        <Controls {project} {shoulders} painted={painted !== null} onpreview={preview} oncommit={commit} onpaint={() => openPaint('sway')} onreroll={reroll} online={(on) => (showLine = on)} />
      </fieldset>
    {/if}
    <fieldset class="group">
      <legend>{t('riso.share')}</legend>
      <div class="row"><button type="button" onclick={copyLink}>{t('riso.link.copy')}</button></div>
      <p class="note">{t('tachie.link.hint')}</p>
      {#if linkToCopy}
        <input class="link" type="text" readonly value={linkToCopy} aria-label={t('riso.link.copy')} onfocus={(e) => e.currentTarget.select()} />
      {/if}
    </fieldset>
    {#if linkNote}<p class="link-note" role="status">{linkNote}</p>{/if}
    {#if otherTool}<a href={otherTool}>{t('link.openTool')}</a>{/if}
    <p class="privacy">{t('riso.privacy')}</p>
  </aside>

  {#if cast && motions}
    <TachieExport bind:open={exportOpen} {cast} {weights} {motions} ontarget={(target: Target) => commit({ ...project, target })} onbusy={setExporting} />
  {/if}
  {#if paintJob}<PaintDialog bind:open={paintOpen} {...paintJob} onchange={onPaint} />{/if}

  <input
    bind:this={fileInput}
    type="file"
    accept="image/png,image/jpeg,image/webp"
    multiple={several}
    hidden
    onchange={() => {
      openFiles([...(fileInput.files ?? [])], picking);
      fileInput.value = '';
    }}
  />
</main>

<style>
  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 22rem;
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas: 'top top' 'stage side';
    height: 100dvh;
  }

  .topbar { grid-area: top; display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem 1rem; padding: 0.8rem clamp(0.75rem, 2vw, 1.5rem); border-bottom: 3px solid var(--ink); }

  /* The title and the trace of where it swayed from. */
  h1 { margin: 0; font-size: clamp(1.6rem, 3vw, 2.2rem); font-weight: 900; letter-spacing: -0.02em; line-height: 1; color: #d8452a; text-shadow: 4px -1px 0 #ffc9b0; }

  .tools { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-left: auto; }

  .stage { grid-area: stage; position: relative; display: flex; flex-direction: column; min-height: 0; }

  .view { flex: 1; min-height: 0; overflow: hidden; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; padding: clamp(0.75rem, 2.5vw, 1.75rem); }
  .view.grey { background: #dfe4e2; }
  .view.white { background: #fff; }
  .view.dark { background: #23262b; }
  .view.squares { background: repeating-conic-gradient(#d4d4d4 0 25%, #fff 0 50%) 0 0 / 24px 24px; }

  canvas { grid-area: 1 / 1; display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; }
  canvas[hidden] { display: none; }
  .line { pointer-events: none; }

  .drop { grid-area: 1 / 1; background: var(--paper); border: 3px solid var(--ink); padding: 1.5rem 1.75rem; max-width: 28rem; display: grid; gap: 0.75rem; justify-items: start; }
  .drop-title { margin: 0; font-size: 1.25rem; font-weight: 700; line-height: 1.25; }
  .formats { margin: 0; color: var(--muted); font-size: 0.875rem; }
  .dropping { position: absolute; inset: 0; display: grid; place-items: center; background: color-mix(in srgb, #d8452a 30%, transparent); font-size: 1.6rem; font-weight: 900; pointer-events: none; }

  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; padding: 0.6rem clamp(0.75rem, 2vw, 1.5rem); border-top: 2px solid var(--ink); background: var(--paper); }
  .pair { display: flex; }
  .pair button + button { border-left: 0; }
  .backdrop { display: flex; align-items: center; gap: 0.4rem; font-size: 0.92rem; font-weight: 700; }
  .status { margin-left: auto; color: var(--muted); font-size: 0.9rem; }
  .status p { margin: 0; }
  .message { grid-area: 1 / 1; margin: 0; max-width: 30rem; padding: 0.75rem; border: 3px solid var(--ink); background: var(--paper); font-weight: 700; }

  .controls { grid-area: side; display: grid; align-content: start; gap: 1rem; min-height: 0; overflow-y: auto; padding: 1rem clamp(0.75rem, 2vw, 1.25rem) 2rem; border-left: 3px solid var(--ink); }
  .frozen { display: grid; gap: 1rem; margin: 0; padding: 0; border: 0; min-width: 0; }
  .privacy { margin: 0; font-size: 0.9rem; font-weight: 700; }
  .controls .privacy { border-top: 3px solid var(--ink); padding-top: 0.75rem; }
  .link { width: 100%; font: inherit; font-size: 0.8rem; }
  .link-note { margin: 0; font-weight: 700; border-left: 4px solid var(--ink); padding-left: 0.5rem; }

  :global(.tachie .group) { display: grid; gap: 0.8rem; margin: 0; padding: 0.75rem 0.9rem 0.9rem; border: 3px solid var(--ink); min-width: 0; }
  :global(.tachie legend) { font-weight: 900; padding: 0 0.35rem; }
  :global(.tachie .group label) { display: grid; gap: 0.3rem; min-width: 0; }
  :global(.tachie .name) { display: flex; justify-content: space-between; gap: 0.5rem; font-weight: 700; font-size: 0.92rem; }
  :global(.tachie label .value) { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  :global(.tachie select) { font: inherit; padding: 0.3rem; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
  :global(.tachie .row) { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  :global(.tachie .note) { margin: 0; color: var(--muted); font-size: 0.85rem; }

  /* Buttons: flat, outlined in ink, filled in ink when pressed (the 2026-12-11 look). */
  :global(.tachie button) { font: inherit; font-weight: 700; padding: 0.45rem 0.9rem; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); cursor: pointer; line-height: 1.2; }
  :global(.tachie button:hover:not(:disabled)), :global(.tachie button:active:not(:disabled)), :global(.tachie button.primary), :global(.tachie button[aria-pressed='true']) { background: var(--ink); color: var(--paper); }
  :global(.tachie button.primary:hover:not(:disabled)) { background: var(--paper); color: var(--ink); }
  :global(.tachie button:disabled) { opacity: 0.4; cursor: default; }
  .tools .export { font-size: 1.05rem; padding: 0.55rem 1.3rem; }

  /* Sliders: a hatched track in a thin ink outline, filled solid ink up to the value, with a square ink thumb. */
  :global(.tachie input[type='range']) { appearance: none; width: 100%; height: 1rem; margin: 0; background: transparent; overflow: hidden; cursor: pointer; }
  :global(.tachie input[type='range']:disabled) { opacity: 0.35; cursor: default; }
  :global(.tachie input[type='range']::-webkit-slider-runnable-track) { height: 1rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.tachie input[type='range']::-moz-range-track) { height: 0.75rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.tachie input[type='range']::-webkit-slider-thumb) { appearance: none; width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }
  :global(.tachie input[type='range']::-moz-range-thumb) { width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; border-radius: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }

  @media (max-width: 52rem) {
    main { height: auto; grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: 'top' 'stage' 'side'; }
    .view { height: 62dvh; flex: none; }
    .controls { overflow: visible; border-left: 0; border-top: 3px solid var(--ink); }
  }
</style>
