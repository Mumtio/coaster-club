// Game controller: state machine (intro → build → ride → results) and all UI.
import * as THREE from 'three';
import type { InitResponse, LeaderEntry, OfficialResult } from '../../shared/api';
import { DRAW_CHALLENGES as CHALLENGES, challengeLabel } from '../../shared/core/challenges';
import { decodeRoute, encodeRoute } from '../../shared/core/codec';
import { evaluate, scoreRiders, statsOf, cellKind, HAZARDS, isHazard, type HazardKind } from '../../shared/core/engine';
import { BUILD_ORDER, PIECES } from '../../shared/core/pieces';
import type { BuildPiece, Challenge, Dir, Evaluation, Rider, RiderResult, Route, TileTrace, WishResult } from '../../shared/core/types';
import type { Platform } from '../platform/types';
import { Audio } from './audio';
import { Builder } from './builder';
import { ICON, pieceIcon } from './icons';
import { portraitSVG } from './portrait';
import { renderThumbs } from './thumbs';
import { ParkEditor } from './editor';
import { glyphURL } from './hazards';
import { blankPark, decodePark, encodePark } from '../../shared/core/custom';
import { explainWish, moodFor, reactionAt, viewSpots, type Mood } from './reactions';
import { GameScene, detectQuality, type RideOptions } from './scene';
import { LS_INTENT } from '../intent';
import { crashPlan, type CrashPlan, type Failure, type RideEvent } from '../../shared/core/physics';

type Phase = 'intro' | 'build' | 'ride' | 'results' | 'replay' | 'editor';

const LS_SEEN = 'coasterclub:v1:seen';
const LS_RIDERS = 'coasterclub:v1:riders-open';
const LS_RATE = 'coasterclub:v1:ride-rate';
const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, html = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else el.setAttribute(k, v);
  }
  if (html) el.innerHTML = html;
  return el;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function fmtDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  return hh > 0 ? `${hh}h ${mm}m` : `${mm}m`;
}

export class App {
  private root: HTMLElement;
  private ch!: Challenge;
  /** Today's park, kept while the player edits or tests their own. */
  private dayCh!: Challenge;
  private dayRoute: Route = [];
  private editor: ParkEditor | null = null;
  private editDraft: Challenge | null = null;
  private testingPark = false;
  /** Rider wishes panel: open by default on wide screens. */
  private ridersOpen = lsGet(LS_RIDERS) ? lsGet(LS_RIDERS) === '1' : innerWidth > 820;
  private init!: InitResponse;
  private builder!: Builder;
  private scene!: GameScene;
  private audio = new Audio();
  private phase: Phase = 'intro';
  private tool: BuildPiece | null = 'straight';
  private selected: { x: number; y: number } | null = null;
  private hover: { x: number; y: number } | null = null;
  private lastRot: Dir = 1;
  private lastPlaced: { x: number; y: number } | null = null;
  private highlight: { x: number; y: number; good: boolean }[] = [];
  private errorCell: { x: number; y: number } | null = null;
  private official: OfficialResult | null = null;
  private lastEval: Evaluation | null = null;
  private bubbles: { el: HTMLElement; car: number; until: number }[] = [];
  private replayOf: string | null = null;
  private els: Record<string, HTMLElement> = {};

  constructor(private platform: Platform, mount: HTMLElement) {
    this.root = mount;
  }

  async start() {
    this.root.innerHTML = `<div class="boot"><div class="boot-mark">${pieceIcon('loop')}</div><div class="boot-title">Coaster Club</div><div class="boot-sub">Opening today’s park…</div></div>`;
    try {
      this.init = await this.platform.init();
    } catch (e) {
      this.root.innerHTML = `<div class="boot"><div class="boot-title">Couldn’t open the park</div><div class="boot-sub">${esc(e instanceof Error ? e.message : 'Network error')}</div><button class="btn primary" id="retry">Try again</button></div>`;
      this.root.querySelector('#retry')?.addEventListener('click', () => void this.start());
      return;
    }
    this.ch = this.init.challenge;
    this.dayCh = this.ch;
    this.official = this.init.official;
    this.builder = new Builder(this.ch);
    this.buildDOM();
    this.scene = new GameScene(this.els.stage!, this.ch, detectQuality());
    this.scene.onFrame = () => {
      this.positionBubbles();
      if (this.phase === 'ride' || this.phase === 'replay') this.updateTele();
    };
    this.builder.onChange(() => this.onRouteChange());

    const initial = this.official?.route ?? this.init.draft;
    const decoded = initial ? decodeRoute(initial) : null;
    if (decoded) this.builder.load(decoded);
    else this.onRouteChange();
    this.scene.setRoute(this.builder.route, this.builder.ev, false);
    this.bindInput();
    window.addEventListener('resize', () => this.layout());
    if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __cc?: App }).__cc = this;
    this.renderPalette();
    this.renderRiders();
    this.scene.rideRate = [1, 2, 4].includes(Number(lsGet(LS_RATE))) ? Number(lsGet(LS_RATE)) : 1;
    this.updateRateBtn();
    this.showIntro();
    this.runIntent();
  }

  /** Hub post buttons ("Make a park", "How to play") land here. */
  private runIntent() {
    const raw = lsGet(LS_INTENT);
    if (!raw) return;
    lsSet(LS_INTENT, '');
    try {
      const it = JSON.parse(raw) as { k: string; t: number };
      if (Date.now() - it.t > 120_000) return;
      if (it.k === 'create') this.openEditor();
      else if (it.k === 'help') this.showHelp();
    } catch {
      /* ignore */
    }
  }

  // ---------- DOM skeleton ----------
  private buildDOM() {
    const ch = this.ch;
    this.root.innerHTML = `
      <div class="app" data-phase="intro">
        <div class="stage" id="stage"></div>
        <header class="topbar">
          <div class="brand"><span class="brand-mark">${pieceIcon('loop')}</span><span class="brand-name">Coaster Club</span><span class="brand-sep">/</span><span class="brand-ch">${esc(challengeLabel(ch))}</span></div>
          <div class="top-actions">
            <button class="btn ghost small" id="btn-editpark" hidden>${ICON.back} Edit park</button>
            <div class="coins" id="coins" aria-live="polite"></div>
            <div class="icon-group">
              ${this.platform.openPark ? `<button class="icon-btn" id="btn-parks" aria-label="All parks" title="All parks">${ICON.map}</button>` : ''}
              <button class="icon-btn" id="btn-make" aria-label="Build your own park" title="Build your own park">${ICON.build}</button>
              <button class="icon-btn" id="btn-board" aria-label="Leaderboard" title="Leaderboard">${ICON.trophy}</button>
              <button class="icon-btn" id="btn-help" aria-label="How to play" title="How to play">${ICON.help}</button>
            </div>
            <div class="icon-group">
              <button class="icon-btn" id="btn-music" aria-label="${this.audio.musicOn ? 'Turn music off' : 'Turn music on'}">${this.audio.musicOn ? ICON.music : ICON.musicOff}</button>
              <button class="icon-btn" id="btn-mute" aria-label="Mute sound">${this.audio.muted ? ICON.mute : ICON.sound}</button>
            </div>
          </div>
        </header>
        <aside class="riders" id="riders" aria-label="Passengers"></aside>
        <div class="hint" id="hint" role="status" aria-live="polite"></div>
        <div class="editor-host" id="editor" hidden></div>
        <footer class="toolbar" id="toolbar">
          <div class="palette" id="palette" role="toolbar" aria-label="Track pieces"></div>
          <div class="actions">
            <button class="act" id="btn-undo" aria-label="Undo">${ICON.undo}<span>Undo</span></button>
            <button class="act" id="btn-redo" aria-label="Redo">${ICON.redo}<span>Redo</span></button>
            <button class="act" id="btn-rotate" aria-label="Rotate">${ICON.rotate}<span>Rotate</span></button>
            <button class="act" id="btn-remove" aria-label="Remove">${ICON.trash}<span>Remove</span></button>
            <button class="act" id="btn-view" aria-label="Reset view">${ICON.target}<span>View</span></button>
            <button class="btn primary test" id="btn-test">Test ride ${ICON.play}</button>
          </div>
        </footer>
        <div class="ride-hud" id="ridehud" hidden>
          <div class="speedo"><span class="speedo-label">Speed</span><span class="pips" id="pips"></span><span class="speedo-piece" id="ride-piece"></span></div>
          <div class="tele" id="ride-tel" aria-live="off"><span><b id="tel-v">0</b> km/h</span><span title="Vertical G (front car)">↕ <b id="tel-g">1.0</b>G</span><span title="Sideways G">↔ <b id="tel-s">0.0</b>G</span><span class="air" id="tel-air">Airtime</span></div>
          <div class="ride-btns">
            <button class="chip" id="btn-camera">${ICON.eye}<span>Park view</span></button>
            <button class="chip" id="btn-rate" aria-label="Ride speed">${ICON.play}<span>1×</span></button>
            <button class="chip" id="btn-skip">${ICON.skip}<span>Skip</span></button>
          </div>
        </div>
        <div class="bubbles" id="bubbles" aria-hidden="true"></div>
        <div class="toast" id="toast" role="alert"></div>
        <div class="overlay" id="overlay" hidden></div>
      </div>`;
    const q = (id: string) => this.root.querySelector<HTMLElement>(`#${id}`)!;
    for (const id of ['stage', 'coins', 'riders', 'hint', 'toolbar', 'palette', 'ridehud', 'pips', 'ride-piece', 'tel-v', 'tel-g', 'tel-s', 'tel-air', 'bubbles', 'toast', 'overlay', 'btn-undo', 'btn-redo', 'btn-rotate', 'btn-remove', 'btn-view', 'btn-test', 'btn-camera', 'btn-skip', 'btn-rate', 'btn-make', 'btn-board', 'btn-help', 'btn-mute', 'btn-music', 'btn-editpark', 'editor'])
      this.els[id] = q(id);
    const parks = this.root.querySelector<HTMLElement>('#btn-parks');
    if (parks) this.els['btn-parks'] = parks;
  }

  private setPhase(p: Phase) {
    this.phase = p;
    this.root.querySelector('.app')?.setAttribute('data-phase', p);
    this.els.ridehud!.hidden = !(p === 'ride' || p === 'replay');
    this.audio.setMusicLevel(p === 'ride' || p === 'replay' ? 0.4 : 1);
    this.layout();
  }

  /** Tell the 3D view which screen areas the UI covers. */
  private layout() {
    if (!this.scene) return;
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    const narrow = W <= 820 || W / H < 0.8;
    if (this.phase === 'build') {
      const top = 56;
      // On narrow screens the rider panel floats over a corner; the park stays centred.
      const right = narrow ? 0 : this.els.riders!.offsetWidth + 24;
      const bottom = this.els.toolbar!.offsetHeight + (narrow ? 52 : 48);
      this.scene.setInsets({ top, right, bottom, left: 0 });
    } else {
      this.scene.setInsets({ top: 56, right: 0, bottom: this.phase === 'ride' || this.phase === 'replay' ? 70 : 0, left: 0 });
    }
  }

  // ---------- Input ----------
  private bindInput() {
    const canvas = this.scene.renderer.domElement;
    let down: { x: number; y: number; t: number; id: number } | null = null;
    let multi = false;
    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (down && down.id !== e.pointerId) multi = true;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
      if (!multi && moved < 9 && performance.now() - d.t < 600) this.onTap(e.clientX, e.clientY);
      multi = false;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || this.phase !== 'build') return;
      const c = this.scene.pickCell(e.clientX, e.clientY);
      if (c?.x === this.hover?.x && c?.y === this.hover?.y) return;
      this.hover = c;
      this.updateGhost();
      this.updateMarkers();
    });
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.updateGhost();
      this.updateMarkers();
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    const on = (id: string, fn: (e: MouseEvent) => void) => this.els[id]!.addEventListener('click', (e) => {
      this.audio.unlock();
      fn(e);
    });
    on('btn-undo', () => this.builder.undo());
    on('btn-redo', () => this.builder.redo());
    on('btn-rotate', () => this.rotateSelected());
    on('btn-remove', () => this.removeSelected());
    on('btn-view', () => this.scene.resetView());
    on('btn-test', () => this.testRide());
    on('btn-skip', () => this.scene.skipRide());
    on('btn-rate', () => {
      const next = this.scene.rideRate >= 4 ? 1 : this.scene.rideRate * 2;
      this.scene.rideRate = next;
      lsSet(LS_RATE, String(next));
      this.updateRateBtn();
    });
    on('btn-make', () => {
      if (this.phase === 'editor') return;
      this.openEditor();
    });
    if (this.els['btn-parks']) on('btn-parks', () => void this.showGallery());
    on('btn-camera', () => {
      const next = this.scene.rideView === 'train' ? 'park' : 'train';
      this.scene.setRideView(next);
      this.updateCameraBtn();
    });
    on('btn-editpark', () => this.openEditor());
    on('btn-music', () => {
      this.audio.setMusic(!this.audio.musicOn);
      this.els['btn-music']!.innerHTML = this.audio.musicOn ? ICON.music : ICON.musicOff;
      this.els['btn-music']!.setAttribute('aria-label', this.audio.musicOn ? 'Turn music off' : 'Turn music on');
    });
    on('btn-mute', () => {
      this.audio.setMuted(!this.audio.muted);
      this.els['btn-mute']!.innerHTML = this.audio.muted ? ICON.mute : ICON.sound;
      this.els['btn-mute']!.setAttribute('aria-label', this.audio.muted ? 'Unmute sound' : 'Mute sound');
    });
    on('btn-help', () => this.showHelp());
    on('btn-board', () => void this.showLeaderboard());

    window.addEventListener('keydown', (e) => {
      if (this.phase !== 'build' || (e.target instanceof HTMLElement && e.target.closest('input,textarea'))) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.builder.redo();
        else this.builder.undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        this.builder.redo();
      } else if (k === 'r') this.rotateSelected();
      else if (k === 'delete' || k === 'backspace') this.removeSelected();
      else if (k === 'escape') {
        this.selected = null;
        this.updateMarkers();
      } else if (k === 'enter') this.testRide();
      else if (/^[1-7]$/.test(k)) this.selectTool(BUILD_ORDER[Number(k) - 1]!);
    });
  }

  private onTap(cx: number, cy: number) {
    if (this.phase === 'editor') {
      const c = this.scene.pickCell(cx, cy);
      if (c && this.editor?.paint(c.x, c.y)) this.audio.click(0.9);
      return;
    }
    if (this.phase !== 'build') return;
    const c = this.scene.pickCell(cx, cy);
    if (!c) {
      this.selected = null;
      this.updateMarkers();
      return;
    }
    const existing = this.builder.at(c.x, c.y);
    if (existing) {
      if (this.selected && this.selected.x === c.x && this.selected.y === c.y) {
        this.rotateSelected();
      } else {
        this.selected = c;
        this.audio.click(1.3);
        this.toast(`${PIECES[existing.type].name} selected — tap again or Rotate to turn it, Remove to delete.`, 'info', 2600);
      }
      this.updateMarkers();
      return;
    }
    if (c.x === this.ch.station.x && c.y === this.ch.station.y) {
      this.toast('The station is fixed. Trains leave from its front and return into its rear.', 'info');
      return;
    }
    if (!this.tool) {
      this.pulsePalette();
      this.toast('Pick a piece below first.', 'info');
      return;
    }
    const why = this.builder.canPlace(c.x, c.y, this.tool);
    if (why) {
      this.audio.error();
      this.toast(why, 'bad');
      return;
    }
    const before = this.predict(this.builder.route);
    const rot = this.builder.placeAuto(c.x, c.y, this.tool, this.lastRot);
    if (rot === null) return;
    this.lastRot = rot;
    this.lastPlaced = c;
    this.selected = c;
    this.audio.click();
    this.showDelta(c, before, this.predict(this.builder.route));
    if (this.tool === 'scenic' && !viewSpots(this.ch).some((v) => v.x === c.x && v.y === c.y))
      this.toast('No view from here. Scenic only counts right beside an eye marker (glowing cells).', 'bad', 3600);
    const hk = cellKind(this.ch, c.x, c.y);
    if (isHazard(hk)) this.toast(`${HAZARDS[hk].name}: ${HAZARDS[hk].rule}`, 'info', 3800);
    this.markSeen();
  }

  private rotateSelected() {
    const c = this.selected ?? this.lastPlaced;
    if (!c || !this.builder.at(c.x, c.y)) {
      this.toast('Tap a placed piece to select it, then rotate.', 'info');
      return;
    }
    this.builder.rotate(c.x, c.y);
    const p = this.builder.at(c.x, c.y);
    if (p) this.lastRot = p.rot;
    this.audio.click(1.15);
  }

  private removeSelected() {
    const c = this.selected ?? this.lastPlaced;
    if (!c || !this.builder.at(c.x, c.y)) {
      this.toast('Tap a placed piece to select it, then remove.', 'info');
      return;
    }
    this.builder.remove(c.x, c.y);
    this.selected = null;
    this.lastPlaced = null;
    this.audio.thud();
  }

  private selectTool(t: BuildPiece) {
    this.tool = this.tool === t ? null : t;
    this.audio.click(1.6);
    this.renderPalette();
    this.updateGhost();
    this.updateHint();
  }

  // ---------- Reactions to edits ----------
  private onRouteChange() {
    this.errorCell = null;
    this.highlight = [];
    if (this.scene) this.scene.setRoute(this.builder.route, this.builder.ev);
    if (this.ch.id !== 'custom-draft' && this.ch.id !== 'custom-edit') this.platform.saveDraft(this.ch.id, encodeRoute(this.builder.route));
    this.renderCoins();
    this.renderPalette();
    this.renderRiders();
    this.updateGhost();
    this.updateMarkers();
    this.updateHint();
    const u = this.els['btn-undo'] as HTMLButtonElement | undefined;
    if (u) u.disabled = !this.builder.canUndo;
    const r = this.els['btn-redo'] as HTMLButtonElement | undefined;
    if (r) r.disabled = !this.builder.canRedo;
  }

  /** Predicted rider scores from the current (possibly unfinished) route. */
  private predict(route: Route): RiderResult[] {
    const ev = route === this.builder.route ? this.builder.ev : evaluate(this.ch, route);
    return scoreRiders(this.ch, statsOf(ev.trace, route, this.ch));
  }

  private renderCoins() {
    const cost = this.builder.ev.stats.cost;
    const left = this.ch.budget - cost;
    this.els.coins!.innerHTML = `${ICON.coin}<b>${left}</b>`;
    this.els.coins!.classList.toggle('low', left < 15);
    this.els.coins!.setAttribute('aria-label', `${left} of ${this.ch.budget} coins left`);
  }

  private renderPalette() {
    const pal = this.els.palette!;
    const counts: Partial<Record<BuildPiece, number>> = {};
    for (const p of this.builder.route) counts[p.type] = (counts[p.type] ?? 0) + 1;
    const left = this.ch.budget - this.builder.ev.stats.cost;
    pal.innerHTML = '';
    BUILD_ORDER.forEach((t, i) => {
      const info = PIECES[t];
      const lim = this.ch.inventory[t];
      if (lim === 0) return;
      const remaining = lim === undefined ? null : lim - (counts[t] ?? 0);
      const out = remaining !== null && remaining <= 0;
      const broke = info.cost > left;
      const b = h('button', {
        class: `piece${this.tool === t ? ' active' : ''}${out || broke ? ' spent' : ''}`,
        'aria-pressed': String(this.tool === t),
        'aria-label': `${info.name}, ${info.cost} coins${remaining !== null ? `, ${remaining} left` : ''}. ${info.blurb}`,
        title: `${info.name} — ${info.blurb} (key ${i + 1})`,
      });
      b.innerHTML = `${pieceIcon(t)}<span class="piece-name">${info.name}</span><span class="piece-cost">${ICON.coin}${info.cost}</span>${remaining !== null ? `<span class="piece-left">×${Math.max(0, remaining)}</span>` : ''}`;
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.selectTool(t);
        if (out) this.toast(`No ${info.name} pieces left today.`, 'bad');
        else if (broke) this.toast(`Not enough coins for a ${info.name} (${info.cost}).`, 'bad');
        else this.toast(info.blurb, 'info', 2200);
      });
      pal.appendChild(b);
    });
  }

  private pulsePalette() {
    this.els.palette!.classList.remove('pulse');
    void this.els.palette!.offsetWidth;
    this.els.palette!.classList.add('pulse');
  }

  private renderRiders(results?: RiderResult[], final = false) {
    const res = results ?? this.predict(this.builder.route);
    const ev = this.builder.ev;
    const el = this.els.riders!;
    const closed = ev.trace.closed;
    el.classList.toggle('open', this.ridersOpen);
    el.innerHTML = `<button class="panel-head" id="riders-toggle" aria-expanded="${this.ridersOpen}" aria-label="${this.ridersOpen ? 'Hide' : 'Show'} what riders want"><span>Riders want</span>${ICON.chevron}</button>`;
    el.querySelector('#riders-toggle')!.addEventListener('click', () => {
      this.ridersOpen = !this.ridersOpen;
      lsSet(LS_RIDERS, this.ridersOpen ? '1' : '0');
      this.renderRiders(results, final);
      this.layout();
    });
    const list = h('div', { class: 'rider-list' });
    this.ch.riders.forEach((r, i) => {
      const rr = res[i]!;
      const mood = moodFor(rr.score);
      const card = h('button', { class: 'rider', 'aria-label': `${r.name}, ${r.trait}: ${rr.score} percent. Tap to highlight related track.` });
      card.innerHTML = `
        <div class="rider-top">${portraitSVG(r.look, mood, 36)}<div class="rider-id"><b>${esc(r.name)}</b></div><div class="rider-pct">${rr.score}<small>%</small></div></div>
        <div class="bar"><i style="width:${rr.score}%"></i></div>
        <ul class="wishes">${rr.wishes.map((w) => this.wishLi(w, closed || final)).join('')}</ul>`;
      card.addEventListener('click', () => {
        const cells = rr.wishes.flatMap((w) => explainWish(this.builder.ev, w, this.ch).cells.map((c) => ({ ...c, good: w.met })));
        this.highlight = cells;
        this.updateMarkers();
        if (!cells.length) this.toast(`${r.name}: ${rr.wishes.map((w) => `${w.met ? '✓' : '✗'} ${w.wish.label}`).join(' · ')}`, 'info', 3200);
      });
      list.appendChild(card);
    });
    el.appendChild(list);
    const status = h('div', { class: 'route-status' });
    status.innerHTML = this.statusHTML(ev);
    el.appendChild(status);
  }

  private wishLi(w: WishResult, final: boolean) {
    const pending = !final && !w.met;
    const icon = w.met ? ICON.check : pending ? ICON.pending : ICON.cross;
    const cls = w.met ? 'met' : pending ? 'pending' : 'missed';
    return `<li class="${cls}"><span class="wi">${icon}</span><span class="wl">${esc(w.wish.label)}</span><span class="wp">${w.met ? '+' : ''}${w.wish.points}</span></li>`;
  }

  private statusHTML(ev: Evaluation) {
    if (ev.valid) return `<b class="ok">${ICON.check} Route ready</b><span>Connected circuit · ${ev.stats.length} tiles · arrives at speed ${ev.stats.approachSpeed}</span>`;
    if (!this.builder.route.length) return `<b>Start at the station</b><span>Tap a rider to see exact points. Wishes with ○ are still open.</span>`;
    return `<b class="bad">${ICON.cross} Not ready</b><span>${esc(ev.error?.message ?? '')}</span>`;
  }

  private updateHint() {
    const el = this.els.hint!;
    if (this.phase !== 'build') {
      el.textContent = '';
      return;
    }
    const ev = this.builder.ev;
    const tool = this.tool ? PIECES[this.tool].name : null;
    let msg: string;
    let cls = '';
    if (!this.builder.route.length) msg = `Pick a piece, then tap the <b>glowing cell</b> beside the station to start the track.`;
    else if (ev.valid) {
      msg = `<b>Circuit complete!</b> Press <b>Test ride</b> to see how the riders feel.`;
      cls = 'good';
    } else if (ev.error && ev.error.code !== 'open') {
      msg = `${esc(ev.error.message)}`;
      cls = 'bad';
    } else msg = `Keep building${tool ? ` with <b>${tool}</b>` : ''} — the track must loop back into the <b>rear of the station</b>.`;
    el.className = `hint ${cls}`;
    el.innerHTML = msg;
  }

  private updateGhost() {
    if (!this.scene) return;
    const c = this.hover;
    if (this.phase !== 'build' || !c || !this.tool || this.builder.at(c.x, c.y)) {
      this.scene.setGhost(null);
      return;
    }
    const why = this.builder.canPlace(c.x, c.y, this.tool);
    const { route: trial, rot } = this.builder.preview(c.x, c.y, this.tool, this.lastRot);
    const ev = evaluate(this.ch, trial);
    const t = ev.trace.tiles.find((tt) => tt.x === c.x && tt.y === c.y) ?? this.looseTile(c.x, c.y, this.tool, rot);
    const before = this.predict(this.builder.route);
    const after = scoreRiders(this.ch, statsOf(ev.trace, trial, this.ch));
    const worse = after.some((a, i) => a.score < (before[i]?.score ?? 0));
    const expensive = PIECES[this.tool].cost >= 22;
    this.scene.setGhost(t, why ? 'bad' : worse || expensive ? 'warn' : 'ok');
    if (why) this.setHintText(`<b>${PIECES[this.tool].name}:</b> ${esc(why)}`, 'bad');
    else {
      const deltas = this.deltaText(before, after);
      this.setHintText(`<b>${PIECES[this.tool].name}</b> · ${PIECES[this.tool].cost} coins${deltas ? ` · ${deltas}` : ''}`, worse ? 'warn' : '');
    }
  }

  private setHintText(html: string, cls: string) {
    this.els.hint!.className = `hint ${cls}`;
    this.els.hint!.innerHTML = html;
  }

  private looseTile(x: number, y: number, type: BuildPiece, rot: Dir): TileTrace {
    let inDir: Dir = rot;
    let outDir: Dir = rot;
    if (type === 'turn') {
      inDir = ((rot + 2) % 4) as Dir;
      outDir = ((rot + 1) % 4) as Dir;
    }
    return { x, y, type, rot, inDir, outDir, hIn: type === 'drop' ? 1 : 0, hOut: type === 'lift' ? 1 : 0, speedIn: 0, speedOut: 0 };
  }

  private deltaText(before: RiderResult[], after: RiderResult[]) {
    return this.ch.riders
      .map((r, i) => {
        const d = (after[i]?.score ?? 0) - (before[i]?.score ?? 0);
        return d === 0 ? '' : `<span class="${d > 0 ? 'up' : 'down'}">${esc(r.name)} ${d > 0 ? '+' : '−'}${Math.abs(d)}</span>`;
      })
      .filter(Boolean)
      .join(' ');
  }

  private showDelta(c: { x: number; y: number }, before: RiderResult[], after: RiderResult[]) {
    const txt = this.deltaText(before, after);
    if (!txt) return;
    const p = this.scene.toScreen(this.cellWorld(c.x, c.y, 1.2));
    const el = h('div', { class: 'delta' }, txt);
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    this.els.bubbles!.appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }

  private cellWorld(x: number, y: number, lift = 0) {
    const v = new THREE.Vector3((x - (this.ch.terrain.width - 1) / 2) * 2, lift + (cellKind(this.ch, x, y) === 'hill' ? 0.62 : 0), (y - (this.ch.terrain.height - 1) / 2) * 2);
    return v;
  }

  private updateMarkers() {
    if (!this.scene) return;
    const ev = this.builder.ev;
    const hints: { x: number; y: number; strong?: boolean }[] = [];
    if (this.phase === 'build') {
      const o = ev.trace.openEnd;
      if (o && !this.builder.at(o.x, o.y)) hints.push({ x: o.x, y: o.y, strong: true });
      const b = this.builder.backEnd();
      if (b && !(o && o.x === b.x && o.y === b.y) && this.builder.route.length > 2) hints.push({ x: b.x, y: b.y });
      // Holding Scenic: glow the cells beside eye markers, where it counts as a view.
      if (this.tool === 'scenic') for (const c of viewSpots(this.ch)) if (!this.builder.at(c.x, c.y)) hints.push({ ...c, strong: true });
    }
    const err = this.errorCell ?? (ev.error && ev.error.code !== 'open' && ev.error.x !== undefined ? { x: ev.error.x, y: ev.error.y! } : null);
    this.scene.setMarkers({
      hover: this.phase === 'build' ? this.hover : null,
      selected: this.selected,
      error: err,
      hints,
      highlights: this.highlight,
    });
  }

  // ---------- Toast ----------
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private toast(msg: string, kind: 'info' | 'bad' | 'good' = 'info', ms = 2400) {
    const t = this.els.toast!;
    t.className = `toast show ${kind}`;
    t.textContent = msg;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (t.className = 'toast'), ms);
  }

  // ---------- Intro ----------
  private markSeen() {
    try {
      localStorage.setItem(LS_SEEN, '1');
    } catch {
      /* ignore */
    }
  }

  private riderCard(r: Rider, mood: Mood = 'neutral', result?: RiderResult, reveal = false, idx = 0) {
    const wishes = result
      ? result.wishes.map((w, wi) => `<li class="${w.met ? 'met' : 'missed'}" data-w="${wi}" tabindex="0" role="button"><span class="wi">${w.met ? ICON.check : ICON.cross}</span><span class="wl">${esc(w.wish.label)}</span><span class="wp">${w.met ? '+' + w.wish.points : '0'}</span></li>`).join('')
      : r.wishes.map((w) => `<li><span class="wp pts">${w.points}</span><span class="wl">${esc(w.label)}</span></li>`).join('');
    return `<div class="rcard${reveal ? ' reveal' : ''}" style="--d:${idx * 260}ms" data-r="${idx}">
      <div class="rcard-head">${portraitSVG(r.look, mood, 52)}<div><b>${esc(r.name)}</b><span>${esc(r.trait)}</span></div>${result ? `<div class="rcard-score">${result.score}</div>` : ''}</div>
      ${result ? '' : `<p class="quote">“${esc(r.quote)}”</p>`}
      <ul class="rwishes">${wishes}</ul></div>`;
  }

  private showIntro() {
    this.setPhase('intro');
    const ch = this.ch;
    const init = this.init;
    const top = init.leaderboard[0];
    const off = this.official;
    const firstTime = (() => {
      try {
        return !localStorage.getItem(LS_SEEN);
      } catch {
        return true;
      }
    })();
    const stats = [
      init.players ? `<span><b>${init.players}</b> builder${init.players === 1 ? '' : 's'} today</span>` : '',
      top ? `<span>Top score <b>${top.score}</b></span>` : '',
      init.streak ? `<span class="streak">${ICON.flame}<b>${init.streak}</b>-day streak</span>` : '',
    ].filter(Boolean).join('');
    const ov = this.overlay(`
      <div class="card intro">
        <div class="kicker">${ch.number > 0 ? `Daily puzzle · ${fmtDate(init.dateUTC)}` : 'Player-made park'}</div>
        <div class="intro-title"><h1>${esc(challengeLabel(ch))}</h1><span class="coin-chip" aria-label="${ch.budget} coins">${ICON.coin}<b>${ch.budget}</b></span></div>
        <div class="rcards">${ch.riders.map((r, i) => this.riderCard(r, 'neutral', undefined, true, i)).join('')}</div>
        <div class="intro-foot">
          <div class="stats">${stats}</div>
          <div class="intro-btns">
            ${off ? `<button class="btn ghost" id="intro-result">Your ride: <b>${off.score}</b>${off.rank ? ` · #${off.rank}` : ''}</button>` : ''}
            ${this.testingPark || !this.platform.openPark ? '' : `<button class="btn ghost" id="intro-parks">${ICON.map} All parks</button>`}
            ${this.testingPark ? '' : `<button class="btn ghost" id="intro-make">${ICON.build} Build a park</button>`}
            <button class="btn primary" id="intro-go">${off ? 'Keep tinkering' : ch.number === 0 ? 'Play this park' : firstTime ? 'Start building' : 'Build today’s ride'}</button>
          </div>
        </div>
      </div>`);
    ov.querySelector('#intro-go')?.addEventListener('click', () => {
      this.audio.unlock();
      this.closeOverlay();
      this.enterBuild();
    });
    ov.querySelector('#intro-make')?.addEventListener('click', () => {
      this.audio.unlock();
      this.closeOverlay();
      this.openEditor();
    });
    ov.querySelector('#intro-parks')?.addEventListener('click', () => {
      this.audio.unlock();
      void this.showGallery();
    });
    ov.querySelector('#intro-result')?.addEventListener('click', () => {
      this.audio.unlock();
      this.closeOverlay();
      this.enterBuild();
      if (this.official) this.showSubmitted(this.official, this.init.streak, this.init.bestStreak, true);
    });
  }

  // ---------- All parks: each opens its own post ----------
  private async showGallery() {
    if (this.phase === 'ride' || this.phase === 'replay' || this.phase === 'editor' || !this.platform.openPark) return;
    const prev = this.phase;
    const MOOD: Record<Challenge['mood'], string> = { day: 'Day', sunset: 'Sunset', golden: 'Golden hour', festival: 'Festival', night: 'Night' };
    const card = (todayId: string, players: Record<string, number>) =>
      CHALLENGES.map((c) => {
        const today = c.id === todayId;
        const n = players[c.id] ?? 0;
        return `<button class="pk${today ? ' today' : ''}" data-id="${esc(c.id)}">
          <span class="pk-num">#${String(c.number).padStart(3, '0')}${today ? ' · Today' : ''}</span>
          <b>${esc(c.name)}</b>
          <span class="pk-tag">${c.biome === 'canyon' ? 'Canyon' : 'Park'} · ${MOOD[c.mood]}${n ? ` · ${n} played` : ''}</span>
          <span class="pk-riders">${c.riders.map((r) => portraitSVG(r.look, 'neutral', 30)).join('')}</span>
        </button>`;
      }).join('');
    const ov = this.overlay(`
      <div class="card gallery">
        <div class="kicker">All parks</div>
        <h2>Pick a park</h2>
        <div class="pk-grid" id="pk-grid">${card('', {})}</div>
        <div class="result-btns"><button class="btn ghost" id="gal-back" data-x>${ICON.back} Back</button></div>
      </div>`, 'results-ov');
    ov.querySelector('#gal-back')?.addEventListener('click', () => {
      this.closeOverlay();
      if (prev === 'intro') this.showIntro();
      else if (prev === 'results' && this.lastEval) this.showResults(this.lastEval);
      else this.enterBuild();
    });
    const bind = () =>
      ov.querySelectorAll<HTMLButtonElement>('.pk').forEach((el) =>
        el.addEventListener('click', () => {
          ov.querySelectorAll<HTMLButtonElement>('.pk').forEach((b) => (b.disabled = true));
          el.classList.add('busy');
          void this.platform.openPark!(el.dataset.id ?? '').catch((e: unknown) => {
            this.toast(e instanceof Error ? e.message : 'Could not open that park.', 'bad');
            ov.querySelectorAll<HTMLButtonElement>('.pk').forEach((b) => (b.disabled = false));
            el.classList.remove('busy');
          });
        })
      );
    bind();
    try {
      const info = await this.platform.parks!();
      const grid = ov.querySelector('#pk-grid');
      if (!grid) return;
      const players = Object.fromEntries(Object.entries(info.posts).map(([k, v]) => [k, v.players]));
      grid.innerHTML = card(info.todayId, players);
      bind();
    } catch {
      /* the plain grid still works */
    }
  }

  // ---------- Level maker ----------
  /** Swap the park being played (editor, play-test, back to today). */
  private swapChallenge(ch: Challenge) {
    this.ch = ch;
    this.builder = new Builder(ch);
    this.builder.onChange(() => this.onRouteChange());
    this.highlight = [];
    this.selected = null;
    this.errorCell = null;
    this.scene.setChallenge(ch);
    this.onRouteChange();
    this.scene.setRoute(this.builder.route, this.builder.ev, false);
    const label = this.root.querySelector('.brand-ch');
    if (label) label.textContent = ch.id === 'custom-edit' ? 'Park maker' : ch.id === 'custom-draft' ? `${ch.name} (test)` : challengeLabel(ch);
    this.renderPalette();
    this.renderRiders();
  }

  private openEditor() {
    if (this.phase === 'ride' || this.phase === 'replay') return;
    this.closeOverlay();
    if (!this.testingPark) this.dayRoute = this.builder.route.map((p) => ({ ...p }));
    this.testingPark = false;
    this.els['btn-editpark']!.hidden = true;
    const draft = this.editDraft ?? blankPark(this.dayCh);
    this.setPhase('editor');
    this.swapChallenge(draft);
    this.scene.setBuildMode(true);
    const host = this.els.editor!;
    host.hidden = false;
    this.editor = new ParkEditor(host, draft, {
      change: (c) => {
        this.editDraft = c;
        this.swapChallenge(c);
        this.scene.setBuildMode(true);
      },
      test: (c) => this.testPark(c),
      exit: () => this.exitEditor(),
      toast: (m, k) => this.toast(m, k ?? 'info'),
    });
    this.toast('Pick a brush, then tap cells. Tap again to clear.', 'info', 3200);
  }

  private testPark(c: Challenge) {
    this.editDraft = c;
    this.els.editor!.hidden = true;
    this.editor = null;
    this.testingPark = true;
    this.els['btn-editpark']!.hidden = false;
    this.swapChallenge({ ...c, id: 'custom-draft' });
    this.enterBuild();
    this.toast('Prove your park can be done: build a full circuit and test-ride it. Then publish.', 'info', 4200);
  }

  private exitEditor() {
    this.els.editor!.hidden = true;
    this.editor = null;
    this.testingPark = false;
    this.els['btn-editpark']!.hidden = true;
    this.swapChallenge(this.dayCh);
    this.builder.load(this.dayRoute);
    this.scene.setRoute(this.builder.route, this.builder.ev, false);
    this.enterBuild();
  }

  /** Publish the play-tested park: the creator's route proves it's solvable. */
  private async publishPark(btn: HTMLButtonElement) {
    const park = { ...this.ch, witness: this.builder.route.map((p) => ({ ...p })) };
    const code = encodePark(park);
    if (!decodePark(code)) {
      this.toast('This park can’t be published yet: the circuit must be complete and valid.', 'bad', 3600);
      return;
    }
    btn.disabled = true;
    let link: string;
    let msg: string;
    try {
      if (this.platform.publishPark) {
        const r = await this.platform.publishPark(code);
        link = r.url ?? '';
        msg = r.message;
      } else {
        link = `${location.origin}${location.pathname}?park=${code}`;
        msg = 'Share this link. Anyone who opens it plays your park.';
        try {
          await navigator.clipboard.writeText(link);
          msg = 'Link copied! Anyone who opens it plays your park.';
        } catch {
          /* clipboard blocked: the link is shown below */
        }
      }
    } catch (e) {
      btn.disabled = false;
      this.toast(e instanceof Error ? e.message : 'Could not publish.', 'bad', 3600);
      return;
    }
    this.audio.fanfare(1);
    const ov = this.overlay(`
      <div class="card publish">
        <div class="kicker">Park published</div>
        <h2>${esc(park.name)}</h2>
        <p class="lede">${esc(msg)}</p>
        ${link ? `<input class="pub-link" readonly value="${esc(link)}" aria-label="Park link">` : ''}
        <div class="result-btns">
          <button class="btn ghost" id="pub-edit">${ICON.edit} Keep editing</button>
          ${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">Open it</a>` : ''}
        </div>
      </div>`, 'results-ov');
    ov.querySelector<HTMLInputElement>('.pub-link')?.addEventListener('focus', (e) => (e.target as HTMLInputElement).select());
    ov.querySelector('#pub-edit')?.addEventListener('click', () => this.openEditor());
  }

  private enterBuild() {
    this.setPhase('build');
    this.scene.stopRide();
    this.scene.setBuildMode(true);
    this.scene.setRoute(this.builder.route, this.builder.ev, false);
    this.renderRiders();
    this.updateMarkers();
    this.updateHint();
    this.audio.setAmbience(1);
  }

  // ---------- Overlay ----------
  private overlay(html: string, cls = ''): HTMLElement {
    const ov = this.els.overlay!;
    ov.hidden = false;
    ov.className = `overlay ${cls}`;
    ov.innerHTML = html;
    // One close cross, top right, standing in for the card's [data-x] button.
    const x = ov.querySelector<HTMLElement>('[data-x]');
    const cardEl = ov.querySelector<HTMLElement>('.card');
    if (x && cardEl) {
      const btn = h('button', { class: 'card-x', 'aria-label': 'Close' }, ICON.close);
      btn.addEventListener('click', () => x.click());
      cardEl.prepend(btn);
      if (x.dataset.x !== 'keep') x.hidden = true;
    }
    const first = ov.querySelector<HTMLElement>('button.primary') ?? ov.querySelector<HTMLElement>('button');
    first?.focus({ preventScroll: true });
    return ov;
  }

  private closeOverlay() {
    const ov = this.els.overlay!;
    ov.hidden = true;
    ov.innerHTML = '';
  }

  // ---------- Ride ----------
  private testRide() {
    if (this.phase !== 'build') return;
    const ev = this.builder.ev;
    if (!ev.valid) {
      const plan = reducedMotion ? null : crashPlan(this.ch, this.builder.route, ev);
      if (plan) {
        this.crashTest(ev, plan);
        return;
      }
      this.audio.error();
      const e = ev.error;
      if (e && e.x !== undefined && e.y !== undefined) {
        this.errorCell = { x: e.x, y: e.y };
        this.scene.focusCell(e.x, e.y);
      }
      this.updateMarkers();
      this.toast(e?.message ?? 'The route is not ready yet.', 'bad', 3600);
      return;
    }
    this.lastEval = ev;
    this.runRide(ev, false);
  }

  private runRide(ev: Evaluation, replay: boolean) {
    this.selected = null;
    this.hover = null;
    this.scene.setGhost(null);
    this.setPhase(replay ? 'replay' : 'ride');
    if (reducedMotion && !replay) {
      this.showResults(ev);
      return;
    }
    const tiles = ev.trace.tiles;
    const startView: 'park' | 'train' = reducedMotion ? 'park' : 'train';
    this.scene.startRide(
      tiles,
      this.ch.riders,
      {
        onTile: (i) => this.onRideTile(tiles, i),
        onLift: () => this.audio.clack(),
        onEvent: (e) => this.onRideEvent(e),
        onEnd: () => {
          this.audio.setRumble(0);
          this.clearBubbles();
          if (replay) this.endReplay();
          else this.showResults(ev);
        },
      },
      startView
    );
    this.updateCameraBtn();
    this.renderPips(2, 'Station');
  }

  /** Crash test: ride the broken route with physics, then explain what failed. */
  private crashTest(ev: Evaluation, plan: CrashPlan, slowAt?: number) {
    this.selected = null;
    this.hover = null;
    this.scene.setGhost(null);
    this.setPhase('ride');
    const tiles = plan.tiles;
    const opts: RideOptions = { closed: plan.closed };
    if (slowAt !== undefined) opts.slowAt = slowAt;
    if (plan.hazard) opts.hazard = plan.hazard;
    if (slowAt === undefined) this.toast('Crash test — this route breaks a rule. Watch what happens.', 'bad', 2600);
    this.scene.startRide(
      tiles,
      this.ch.riders,
      {
        onTile: (i) => this.onRideTile(tiles, i),
        onLift: () => this.audio.clack(),
        onEvent: (e) => this.onRideEvent(e),
        onEnd: (failure) => {
          this.audio.setRumble(0);
          this.clearBubbles();
          if (failure) this.showFailure(failure, ev, plan);
          else this.enterBuild();
        },
      },
      'train',
      opts
    );
    this.updateCameraBtn();
    this.renderPips(2, 'Station');
  }

  private onRideEvent(e: RideEvent) {
    const say = (text: string) => this.ch.riders.forEach((r, i) => {
      this.scene.train?.setMood(i, 'nervous');
      if (i === 0) this.bubble(i, text, r.name, 'nervous');
    });
    const hz = this.scene.telemetry?.failure?.kind;
    if (e.type === 'impact' && (hz === 'rockfall' || hz === 'gust' || hz === 'worn' || hz === 'chasm')) {
      if (hz === 'rockfall') this.audio.rockfall();
      else if (hz === 'gust') this.audio.gust();
      else if (hz === 'worn') this.audio.snap();
      this.audio.crash();
      say(hz === 'rockfall' ? '😱 Rocks!' : hz === 'gust' ? '😱 The wind!' : hz === 'worn' ? '😱 The rail snapped!' : '😱 There’s no track!');
    } else if (e.type === 'derail') {
      this.audio.crash();
      this.audio.error();
      say('😱 We’re off the rails!');
    } else if (e.type === 'impact') this.audio.thud();
    else if (e.type === 'splash') this.audio.whoosh();
    else if (e.type === 'buffer') {
      this.audio.thud();
      say('😵 Ow — hard stop!');
    } else if (e.type === 'rollback') {
      this.audio.hiss();
      say('😬 We’re going backwards…');
    }
  }

  private showFailure(f: Failure, ev: Evaluation, plan: CrashPlan) {
    this.setPhase('results');
    const title = ({ rollback: 'Rollback', buffer: 'Station overrun', rockfall: 'Hit by falling rocks', gust: 'Blown off the rails', worn: 'Rail snapped', chasm: 'Fell into the gorge' } as Record<string, string>)[f.kind] ?? 'Derailment';
    const ov = this.overlay(`
      <div class="card results failure">
        <div class="kicker">Crash test</div>
        <h2>${title}</h2>
        <p class="rule-line">${esc(ev.error?.message ?? f.cause)}</p>
        <div class="result-btns">
          <button class="btn ghost" id="fail-replay">${ICON.play} Replay in slow motion</button>
          <button class="btn primary" id="fail-fix">${ICON.back} Fix the track</button>
        </div>
      </div>`, 'results-ov');
    ov.querySelector('#fail-replay')?.addEventListener('click', () => {
      this.closeOverlay();
      this.crashTest(ev, plan, f.t);
    });
    ov.querySelector('#fail-fix')?.addEventListener('click', () => {
      this.closeOverlay();
      this.enterBuild();
      const e = ev.error;
      if (e && e.x !== undefined && e.y !== undefined) {
        this.errorCell = { x: e.x, y: e.y };
        this.scene.focusCell(e.x, e.y);
      }
      this.updateMarkers();
      this.toast(e?.message ?? 'Fix the highlighted piece.', 'bad', 3600);
    });
  }

  private updateTele() {
    const t = this.scene.telemetry;
    if (!t) return;
    const front = t.g[0];
    this.els['tel-v']!.textContent = String(Math.round(t.v * 3.6));
    if (front) {
      this.els['tel-g']!.textContent = front.up.toFixed(1);
      this.els['tel-s']!.textContent = Math.abs(front.side).toFixed(1);
    }
    this.els['tel-air']!.classList.toggle('on', t.phase === 'track' && t.g.some((g) => g.up < 0));
  }

  private updateCameraBtn() {
    const b = this.els['btn-camera']!;
    b.innerHTML = this.scene.rideView === 'train' ? `${ICON.eye}<span>Park view</span>` : `${ICON.train}<span>Train view</span>`;
  }

  private updateRateBtn() {
    const r = this.scene.rideRate;
    const b = this.els['btn-rate']!;
    b.innerHTML = `${r > 1 ? ICON.skip : ICON.play}<span>${r}×</span>`;
    b.setAttribute('aria-label', `Ride speed ${r} times. Tap to change.`);
    b.classList.toggle('on', r > 1);
  }

  private renderPips(speed: number, name: string) {
    this.els.pips!.innerHTML = [1, 2, 3, 4, 5].map((n) => `<i class="${n <= speed ? 'on' : ''}${n >= 5 ? ' hot' : ''}"></i>`).join('') + `<b>${speed}</b>`;
    this.els['ride-piece']!.textContent = name;
  }

  private onRideTile(tiles: TileTrace[], i: number) {
    const t = tiles[i];
    if (!t) return;
    this.renderPips(t.speedOut, PIECES[t.type].name);
    if (t.type === 'drop' || t.type === 'loop') this.audio.whoosh();
    if (t.type === 'brake') this.audio.hiss();
    this.audio.setRumble(t.speedOut);
    this.ch.riders.forEach((r, ri) => {
      const re = reactionAt(r, t, i, tiles);
      if (!re) return;
      this.scene.train?.setMood(ri, re.mood);
      this.bubble(ri, `${re.icon} ${re.text}`, r.name, re.mood);
    });
  }

  private bubble(car: number, text: string, name: string, mood: Mood) {
    const el = h('div', { class: `bubble ${mood}` }, `<b>${esc(name)}</b> ${esc(text)}`);
    this.els.bubbles!.appendChild(el);
    this.bubbles = this.bubbles.filter((b) => {
      if (b.car === car) {
        b.el.remove();
        return false;
      }
      return true;
    });
    this.bubbles.push({ el, car, until: performance.now() + 1900 });
  }

  private clearBubbles() {
    for (const b of this.bubbles) b.el.remove();
    this.bubbles = [];
  }

  private positionBubbles() {
    if (!this.bubbles.length || !this.scene.train) return;
    const now = performance.now();
    const v = new THREE.Vector3();
    this.bubbles = this.bubbles.filter((b) => {
      if (now > b.until) {
        b.el.remove();
        return false;
      }
      this.scene.train!.headWorld(b.car, v);
      v.y += 0.25;
      const p = this.scene.toScreen(v);
      b.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%) translateY(${-b.car * 4}px)`;
      b.el.style.opacity = p.visible ? '1' : '0';
      return true;
    });
    if (this.phase === 'ride' || this.phase === 'replay') this.audio.setRumble(Math.max(0.5, this.scene.rideSpeed));
  }

  // ---------- Results ----------
  private showResults(ev: Evaluation) {
    this.setPhase('results');
    this.audio.fanfare(ev.score / 100);
    const ch = this.ch;
    ev.riders.forEach((r, i) => this.scene.train?.setMood(i, moodFor(r.score)));
    const off = this.official;
    const canSubmit = !off && !this.testingPark && !this.init.hub;
    const ov = this.overlay(`
      <div class="card results">
        <div class="kicker">Ride report · ${esc(challengeLabel(ch))}</div>
        <div class="score-row">
          <div class="big-score" aria-label="Score ${ev.score} out of 100"><span id="count">0</span><small>/100</small></div>
          <div class="score-meta">
            <div>${ICON.coin} <b>${ev.stats.cost}</b> / ${ch.budget} coins · ${ev.stats.length} tiles · top speed ${ev.stats.peakSpeed}</div>
          </div>
        </div>
        <div class="rcards">${ch.riders.map((r, i) => this.riderCard(r, moodFor(ev.riders[i]!.score), ev.riders[i], true, i)).join('')}</div>
        <p class="hint-line" id="explain">Tap a wish to see which piece caused it.</p>
        <div class="result-btns">
          <button class="btn ghost" id="res-edit" data-x="keep">${ICON.back} Keep editing</button>
          <button class="btn ghost" id="res-replay">${ICON.play} Watch again</button>
          ${this.testingPark ? `<button class="btn primary" id="res-publish">${ICON.edit} Publish park</button>` : this.init.hub && this.platform.openPark ? `<button class="btn primary" id="res-parks">${ICON.map} Play a ranked park</button>` : canSubmit ? `<button class="btn primary" id="res-submit">${this.platform.kind === 'reddit' ? 'Submit official ride' : 'Save as today’s ride'}</button>` : `<button class="btn primary" id="res-board">${ICON.trophy} Leaderboard</button>`}
        </div>
      </div>`, 'results-ov');
    this.countUp(ov.querySelector('#count')!, ev.score);
    ov.querySelectorAll<HTMLElement>('.rwishes li').forEach((li) => {
      const act = () => {
        const ri = Number(li.closest<HTMLElement>('.rcard')?.dataset.r ?? 0);
        const wi = Number(li.dataset.w ?? 0);
        const wr = ev.riders[ri]?.wishes[wi];
        if (!wr) return;
        const ex = explainWish(ev, wr, ch);
        ov.querySelector('#explain')!.textContent = `${ch.riders[ri]?.name}: ${ex.hint}`;
        this.highlight = ex.cells.map((c) => ({ ...c, good: wr.met }));
        this.scene.setBuildMode(true);
        this.updateMarkers();
        if (ex.cells[0]) this.scene.focusCell(ex.cells[0].x, ex.cells[0].y);
      };
      li.addEventListener('click', act);
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') act();
      });
    });
    ov.querySelector('#res-edit')?.addEventListener('click', () => {
      this.closeOverlay();
      const keep = this.highlight;
      this.enterBuild();
      this.highlight = keep;
      this.updateMarkers();
    });
    ov.querySelector('#res-replay')?.addEventListener('click', () => {
      this.closeOverlay();
      this.runRide(ev, false);
    });
    ov.querySelector('#res-submit')?.addEventListener('click', (e) => void this.submit(e.currentTarget as HTMLButtonElement));
    ov.querySelector('#res-publish')?.addEventListener('click', (e) => void this.publishPark(e.currentTarget as HTMLButtonElement));
    ov.querySelector('#res-board')?.addEventListener('click', () => void this.showLeaderboard());
    ov.querySelector('#res-parks')?.addEventListener('click', () => void this.showGallery());
  }

  private countUp(el: Element, to: number) {
    const t0 = performance.now();
    const dur = reducedMotion ? 0 : 900;
    const step = () => {
      const u = dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - u, 3))));
      if (u < 1) requestAnimationFrame(step);
    };
    step();
  }

  private async submit(btn: HTMLButtonElement) {
    btn.disabled = true;
    btn.textContent = 'Submitting…';
    try {
      const res = await this.platform.submit(this.ch.id, encodeRoute(this.builder.route));
      if (!res.ok) {
        this.toast(res.message, 'bad', 4000);
        btn.disabled = false;
        btn.textContent = 'Try again';
        return;
      }
      this.official = res.result;
      this.audio.chime();
      this.showSubmitted(res.result, res.streak, res.bestStreak, res.alreadySubmitted);
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Submission failed.', 'bad', 4000);
      btn.disabled = false;
      btn.textContent = 'Try again';
    }
  }

  private shareText(r: OfficialResult) {
    const ch = this.ch;
    const riders = ch.riders.map((rd, i) => `${rd.name} ${r.riderScores[i] ?? 0}`).join(' • ');
    return `${challengeLabel(ch)} — ${r.score}/100 | ${riders} | ${r.cost}/${ch.budget} coins`;
  }

  private showSubmitted(r: OfficialResult, streak: number, best: number, already: boolean) {
    this.setPhase('results');
    const nextIn = countdown(this.init.nextAt - Date.now());
    const ov = this.overlay(`
      <div class="card submitted">
        <div class="kicker">${already ? 'Your official ride' : 'Official ride locked in'}</div>
        <div class="score-row">
          <div class="big-score"><span>${r.score}</span><small>/100</small></div>
          <div class="score-meta">
            ${r.rank ? `<div class="rank">Rank <b>#${r.rank}</b> of ${r.players} builder${r.players === 1 ? '' : 's'}</div>` : ''}
            <div>${this.ch.riders.map((rd, i) => `${esc(rd.name)} <b>${r.riderScores[i] ?? 0}</b>`).join(' · ')}</div>
            <div>${ICON.coin} ${r.cost} / ${this.ch.budget} coins</div>
          </div>
        </div>
        <div class="streak-row">${ICON.flame}<span><b>${streak}</b>-day builder streak${best > streak ? ` · best ${best}` : ''}</span><span class="next">Next park in <b>${nextIn}</b> · new riders every day</span></div>
        <div class="share-box"><code>${esc(this.shareText(r))}</code></div>
        <div class="result-btns">
          <button class="btn ghost" id="sub-practice">${ICON.back} Keep tinkering</button>
          <button class="btn ghost" id="sub-share">${ICON.comment} ${esc(this.platform.shareLabel)}</button>
          <button class="btn primary" id="sub-board">${ICON.trophy} Leaderboard & replays</button>
        </div>
        ${this.init.community ? `<p class="fineprint">${this.platform.kind === 'reddit' ? `Join <a href="#" id="sub-join">${esc(this.init.community)}</a> for tomorrow’s riders and to compare designs in the comments.` : `Play the daily ranked version on Reddit: <b>${esc(this.init.community)}</b>.`}</p>` : ''}
      </div>`, 'results-ov');
    ov.querySelector('#sub-practice')?.addEventListener('click', () => {
      this.closeOverlay();
      this.enterBuild();
    });
    ov.querySelector('#sub-board')?.addEventListener('click', () => void this.showLeaderboard());
    ov.querySelector('#sub-share')?.addEventListener('click', async (e) => {
      const msg = await this.platform.share(this.shareText(r), this.ch.id, e).catch((err: unknown) => (err instanceof Error ? err.message : 'Could not share.'));
      this.toast(msg, 'good', 3000);
    });
    ov.querySelector('#sub-join')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.platform.openCommunity?.();
    });
  }

  // ---------- Leaderboard & replays ----------
  private async showLeaderboard() {
    if (this.phase === 'ride' || this.phase === 'replay') return;
    const prevPhase = this.phase;
    const ov = this.overlay(`<div class="card board"><div class="kicker">Leaderboard · ${esc(challengeLabel(this.ch))}</div><h2>Today’s best designs</h2><div class="board-list" id="board-list"><div class="muted">Loading…</div></div><div class="result-btns"><button class="btn ghost" id="board-close" data-x>${ICON.back} Back</button></div></div>`, 'results-ov');
    ov.querySelector('#board-close')?.addEventListener('click', () => {
      this.closeOverlay();
      if (prevPhase === 'intro') this.showIntro();
      else this.enterBuild();
    });
    try {
      const lb = await this.platform.leaderboard(this.ch.id);
      const list = ov.querySelector('#board-list');
      if (!list) return;
      if (!lb.entries.length) {
        list.innerHTML = `<div class="empty">No official rides yet. ${this.official ? '' : 'Submit yours to claim the top spot!'}</div>`;
        return;
      }
      const row = (e: LeaderEntry, me = false) => `
        <div class="brow${me ? ' me' : ''}">
          <span class="brank">${e.rank}</span>
          <span class="buser">${esc(e.user)}</span>
          <span class="bscore"><b>${e.score}</b><small>min ${e.minRider}</small></span>
          <span class="bcost">${ICON.coin}${e.cost}</span>
          <button class="chip" data-route="${esc(e.route)}" data-user="${esc(e.user)}" aria-label="Replay ${esc(e.user)}'s ride">${ICON.play}<span>Replay</span></button>
        </div>`;
      list.innerHTML = lb.entries.map((e) => row(e, e.user === lb.me?.user)).join('') + (lb.me && lb.me.rank > lb.entries.length ? `<div class="bsep">…</div>${row(lb.me, true)}` : '') + `<div class="muted small">${lb.players} builder${lb.players === 1 ? '' : 's'} ranked · ties go to the happier lowest rider, then the cheaper ride.</div>`;
      list.querySelectorAll<HTMLButtonElement>('button[data-route]').forEach((b) =>
        b.addEventListener('click', () => this.replay(b.dataset.route ?? '', b.dataset.user ?? 'a builder'))
      );
    } catch (e) {
      const list = ov.querySelector('#board-list');
      if (list) list.innerHTML = `<div class="empty">${esc(e instanceof Error ? e.message : 'Could not load the leaderboard.')}</div>`;
    }
  }

  private replay(code: string, user: string) {
    const route = decodeRoute(code);
    if (!route) return;
    const ev = evaluate(this.ch, route);
    if (!ev.valid) {
      this.toast('That design can’t be replayed.', 'bad');
      return;
    }
    this.closeOverlay();
    this.replayOf = user;
    this.scene.setRoute(route, ev, false);
    this.toast(`Replaying ${user}’s design — score ${ev.score}.`, 'info', 3000);
    this.runRide(ev, true);
  }

  private endReplay() {
    const user = this.replayOf;
    this.replayOf = null;
    this.scene.stopRide();
    this.scene.setRoute(this.builder.route, this.builder.ev, false);
    this.setPhase('results');
    void this.showLeaderboard();
    if (user) this.toast(`That was ${user}’s ride. Your build is untouched.`, 'info', 2600);
  }

  // ---------- Help ----------
  private showHelp() {
    if (this.phase === 'ride' || this.phase === 'replay') return;
    const prev = this.phase;
    const ch = this.ch;
    const th = renderThumbs(ch, BUILD_ORDER);
    const pic = (t: keyof typeof th, alt: string, fallback: string) =>
      th[t] ? `<img src="${th[t]}" alt="${esc(alt)}" width="168" height="112" decoding="async">` : `<div class="hp-svg">${fallback}</div>`;
    // One short rule per piece, as chips: speed in, speed out, height.
    const RULE: Record<BuildPiece, string[]> = {
      straight: ['Keeps speed'],
      turn: ['In ≤ 4'],
      lift: ['⬆ 1', 'Speed → 2'],
      drop: ['⬇ 1', 'Speed +2'],
      loop: ['In ≥ 3', 'Speed −1'],
      scenic: [`${ICON.eye} by eye`],
      brake: ['Speed → 2'],
    };
    const eyeBadge = `<span class="hp-eye" aria-hidden="true"><svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="7" ry="4.4" fill="#fffaf0"/><circle cx="12" cy="12" r="2.6" fill="#17332d"/></svg></span>`;
    const pieces = BUILD_ORDER.map(
      (t) => `<div class="hp-piece">${t === 'scenic' ? eyeBadge : ''}${pic(t, PIECES[t].name, pieceIcon(t))}
        <div class="hp-name"><b>${PIECES[t].name}</b><span class="hp-cost">${ICON.coin}${PIECES[t].cost}</span></div>
        <div class="hp-chips">${RULE[t].map((c) => `<span>${c}</span>`).join('')}</div></div>`,
    ).join('') + `<div class="hp-piece hp-tip">${eyeBadge}<p><b>Views count only right beside an eye marker.</b> Hold Scenic to see the glowing spots.</p></div>`;
    const loopSvg = `<svg viewBox="0 0 120 80" aria-hidden="true"><rect x="8" y="8" width="104" height="64" rx="18" fill="none" stroke="#c4562f" stroke-width="7" stroke-dasharray="0" opacity=".9"/><rect x="8" y="8" width="104" height="64" rx="18" fill="none" stroke="#fbe3c8" stroke-width="1.4" stroke-dasharray="3 4"/><rect x="38" y="60" width="44" height="18" rx="4" fill="#1d3a33"/><text x="60" y="72.5" text-anchor="middle" font-size="9" font-weight="800" fill="#f5efe3">STATION</text><path d="M92 69 l8 0 -4 -5z" fill="#1d3a33"/><path d="M20 69 l8 0 -4 5z" fill="#1d3a33" transform="rotate(180 24 69)"/><text x="104" y="58" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1d3a33">out</text><text x="16" y="58" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1d3a33">in</text></svg>`;
    const tapSvg = `<svg viewBox="0 0 24 24" class="hp-tap" aria-hidden="true"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.6-2.2L4.5 15.6a1.5 1.5 0 0 1 2.3-1.9L9 16" fill="#fffaf0" stroke="#1d3a33" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    const ov = this.overlay(`
      <div class="card help">
        <div class="kicker">How to play</div>
        <h2>Build a ride. Please all three riders.</h2>
        <div class="hp-steps">
          <div class="hp-step"><div class="hp-vis">${pic('turn', 'A turn piece', pieceIcon('turn'))}${tapSvg}</div><i>1</i><p><b>Pick a piece.</b> Tap a glowing cell.</p></div>
          <div class="hp-step"><div class="hp-vis">${loopSvg}</div><i>2</i><p><b>Close the circuit.</b> Out the front, back in the rear, slowly.</p></div>
          <div class="hp-step"><div class="hp-vis">${pic('car', 'A coaster car with a rider', ICON.train)}</div><i>3</i><p><b>Test free.</b> Submit once a day.</p></div>
        </div>
        <div class="hp-sec">Pieces <span>Speed starts at 2</span></div>
        <div class="hp-pieces">${pieces}</div>
        <div class="hp-sec">Hazards <span>Striped cells. Obey the rule or crash.</span></div>
        <div class="hp-hazards">${(Object.keys(HAZARDS) as HazardKind[]).map((k) => `<div class="hp-hz"><img src="${glyphURL(k)}" alt="" width="36" height="36"><div><b>${HAZARDS[k].name}</b><span>${HAZARDS[k].short}</span></div></div>`).join('')}</div>
        <div class="hp-score">
          <div class="hp-faces">${ch.riders.map((r) => portraitSVG(r.look, 'happy', 40)).join('')}</div>
          <p><b>Score</b> = 60% average rider + 40% <b>least happy</b> rider. Leave no one out.</p>
        </div>
        <div class="hp-keys"><span><kbd>Drag</kbd> move</span><span><kbd>Right-drag</kbd> turn</span><span><kbd>Pinch</kbd>/<kbd>Wheel</kbd> zoom</span><span><kbd>R</kbd> rotate</span><span><kbd>Del</kbd> remove</span><span><kbd>Ctrl Z</kbd> undo</span></div>
        <div class="result-btns"><button class="btn primary" id="help-close" data-x>Got it</button></div>
      </div>`, 'results-ov');
    ov.querySelector('#help-close')?.addEventListener('click', () => {
      this.closeOverlay();
      if (prev === 'intro') this.showIntro();
      else if (prev === 'results' && this.lastEval) this.showResults(this.lastEval);
      else this.enterBuild();
    });
  }
}
