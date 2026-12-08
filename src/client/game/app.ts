// Game controller: state machine (intro → build → ride → results) and all UI.
import * as THREE from 'three';
import type { DareInfo, InitResponse, LeaderEntry, LeaderboardResponse, OfficialResult } from '../../shared/api';
import { DRAW_CHALLENGES as CHALLENGES, challengeLabel } from '../../shared/core/challenges';
import { HAZARDS, type HazardKind } from '../../shared/core/engine';
import type { Challenge, Rider, RiderResult, WishResult } from '../../shared/core/types';
import { decodeDraw, encodeDraw, isClosed, clampPoint, clampTilt, stationExit, stationEntry, buildDrawPath, pieceTrack, toWorld, drawCost, orbWorld, CLOSE_R, MAX_POINTS, MAX_H, ORB_R, TILT_STEP, type DrawPoint, type DrawPath } from '../../shared/core/draw';
import { simulateDraw, rideSetup, drawWish, type DrawResult } from '../../shared/core/drawSim';
import type { Platform } from '../platform/types';
import { Audio } from './audio';
import { ICON, pieceIcon } from './icons';
import { portraitSVG } from './portrait';
import { ParkEditor } from './editor';
import { blankPark, decodePark, encodePark } from '../../shared/core/custom';
import { moodFor, type Mood } from './reactions';
import { GameScene, detectQuality } from './scene';
import { LS_INTENT } from '../intent';
import type { RideEvent } from '../../shared/core/physics';

type Phase = 'intro' | 'build' | 'ride' | 'results' | 'replay' | 'editor';
type Tool = 'draw' | 'lift' | 'tilt' | 'erase' | 'move';
/** Undo snapshot: the track from the station, plus pieces the eraser cut off. */
type Snap = { pts: DrawPoint[]; loose: DrawPoint[][] };

const LS_SEEN = 'coasterclub:v1:seen';
const LS_RIDERS = 'coasterclub:v1:riders-open';
const LS_RATE = 'coasterclub:v1:ride-rate';
const LS_GUIDE = 'coasterclub:v1:guide-done';
/** First-game guide: one glowing step at a time. */
const GUIDE_TIPS = ['Drag from the glowing dot', 'Draw through the orb', 'Back into the station', 'Press Run'];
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

export class App {
  private root: HTMLElement;
  private ch!: Challenge;
  /** Today's park, kept while the player edits or tests their own. */
  private dayCh!: Challenge;
  private dayPts: DrawPoint[] = [];
  private editor: ParkEditor | null = null;
  private editDraft: Challenge | null = null;
  private testingPark = false;
  /** Rider wishes panel: open by default on wide screens. */
  private ridersOpen = lsGet(LS_RIDERS) ? lsGet(LS_RIDERS) === '1' : innerWidth > 820;
  private init!: InitResponse;
  private scene!: GameScene;
  private audio = new Audio();
  private phase: Phase = 'intro';
  /** The drawn track: control points after the station exit. */
  private pts: DrawPoint[] = [];
  /** Pieces cut off by the eraser, in track order. Drawing into a piece's first dot joins it again. */
  private loose: DrawPoint[][] = [];
  private undoStack: Snap[] = [];
  private redoStack: Snap[] = [];
  /** Active tool: draw track, change dot heights, tilt the track, erase, or move the camera. */
  private tool: Tool = 'draw';
  /** Selected handle (index into pts), -1 for none. */
  private sel = -1;
  private closed = false;
  private path: DrawPath | null = null;
  /** The part of the track on screen (all of it once closed). */
  private shown: DrawPath | null = null;
  /** Orbs the drawn track passes through (live, before any ride). */
  private orbsOn: boolean[] = [];
  private highlight: { x: number; y: number; good: boolean }[] = [];
  private official: OfficialResult | null = null;
  private lastRes: DrawResult | null = null;
  private bubbles: { el: HTMLElement; car: number; until: number }[] = [];
  private replayOf: string | null = null;
  /** First-game guide step (index into GUIDE_TIPS), -1 when finished or skipped. */
  private guideStep = lsGet(LS_GUIDE) ? -1 : 0;
  /** True while a finger or mouse is drawing. */
  private stroking = false;
  /** Last known leaderboard: shown at once, refreshed in the background. */
  private board: LeaderboardResponse | null = null;
  /** On a challenge post: who dared, and the score to beat. */
  private dare: DareInfo | null = null;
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
    this.board = { type: 'leaderboard', entries: this.init.leaderboard, me: null, players: this.init.players };
    const dare = this.init.dare ?? null;
    this.dare = dare && dare.by !== this.init.username ? dare : null;
    this.buildDOM();
    this.scene = new GameScene(this.els.stage!, this.ch, detectQuality());
    this.scene.onFrame = () => {
      this.positionBubbles();
      this.positionGuide();
      if (this.phase === 'ride' || this.phase === 'replay') this.updateTele();
    };
    const initial = this.official?.route ?? this.init.draft;
    this.pts = (initial ? decodeDraw(initial) : null) ?? [];
    this.loose = [];
    this.scene.setOrbs(this.ch.orbs ?? []);
    this.onDrawChange(false);
    this.bindInput();
    window.addEventListener('resize', () => this.layout());
    // The park maker panel grows and shrinks (settings fold away on phones): keep the park above it.
    if (typeof ResizeObserver !== 'undefined' && this.els.editor) new ResizeObserver(() => this.layout()).observe(this.els.editor);
    if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __cc?: App }).__cc = this;
    this.renderRiders();
    this.scene.rideRate = [1, 2, 4].includes(Number(lsGet(LS_RATE))) ? Number(lsGet(LS_RATE)) : 1;
    this.updateRateBtn();
    this.showIntro();
    this.runIntent();
  }

  /** Pinned-post buttons land here: make a park, how to play, all parks, or a park to open. */
  private runIntent() {
    const raw = lsGet(LS_INTENT);
    if (!raw) return;
    lsSet(LS_INTENT, '');
    try {
      const it = JSON.parse(raw) as { k: string; t: number; id?: string };
      if (Date.now() - it.t > 120_000) return;
      if (it.k === 'create') this.openEditor();
      else if (it.k === 'help') this.showHelp();
      else if (it.k === 'parks') void this.showGallery();
      else if (it.k === 'park' && it.id && this.platform.openPark) {
        this.toast('Opening the park…', 'info', 4000);
        void this.platform.openPark(it.id).catch((e: unknown) => this.toast(e instanceof Error ? e.message : 'Could not open that park.', 'bad'));
      }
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
              <button class="icon-btn" id="btn-mute" aria-label="${this.audio.muted ? 'Unmute sound' : 'Mute sound'}">${this.audio.muted ? ICON.mute : ICON.sound}</button>
            </div>
          </div>
        </header>
        <aside class="riders" id="riders" aria-label="Passengers"></aside>
        <div class="hint" id="hint" role="status" aria-live="polite"></div>
        <div class="guide" id="guide" hidden>
          <i class="g-ring"></i><i class="g-dot t3"></i><i class="g-dot t2"></i><i class="g-dot t1"></i><i class="g-dot"></i>
          <div class="g-tip" role="status" aria-live="polite"><span id="g-text"></span><button id="g-skip" aria-label="Hide tips">${ICON.close}</button></div>
        </div>
        <div class="editor-host" id="editor" hidden></div>
        <footer class="toolbar" id="toolbar">
          <div class="palette draw-info" id="palette">
            <div class="counts" id="counts" aria-live="polite"></div>
            <div class="mini">
              <button class="icon-btn" id="btn-undo" aria-label="Undo" title="Undo">${ICON.undo}</button>
              <button class="icon-btn" id="btn-redo" aria-label="Redo" title="Redo">${ICON.redo}</button>
              <button class="icon-btn" id="btn-remove" aria-label="Clear track" title="Clear track">${ICON.trash}</button>
              <button class="icon-btn" id="btn-view" aria-label="Reset view" title="Reset view">${ICON.target}</button>
            </div>
          </div>
          <div class="actions">
            <div class="tools" id="tools" role="radiogroup" aria-label="Tool">
              <button class="tool" data-tool="draw" role="radio">${ICON.pencil}<span>Draw</span></button>
              <button class="tool" data-tool="lift" role="radio">${ICON.height}<span>Height</span></button>
              <button class="tool" data-tool="tilt" role="radio">${ICON.tilt}<span>Tilt</span></button>
              <button class="tool" data-tool="erase" role="radio">${ICON.eraser}<span>Erase</span></button>
              <button class="tool" data-tool="move" role="radio">${ICON.hand}<span>Move</span></button>
            </div>
            <button class="btn primary test" id="btn-test">Run ${ICON.play}</button>
          </div>
        </footer>
        <div class="ride-hud" id="ridehud" hidden>
          <div class="speedo"><span class="speedo-label">Speed</span><span class="pips" id="pips"></span><span class="speedo-piece" id="ride-piece"></span></div>
          <div class="tele" id="ride-tel" aria-live="off"><span class="orbs" id="tel-orbs"></span></div>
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
    for (const id of ['stage', 'coins', 'riders', 'hint', 'guide', 'g-text', 'g-skip', 'toolbar', 'palette', 'ridehud', 'pips', 'ride-piece', 'bubbles', 'toast', 'overlay', 'tel-orbs', 'counts', 'tools', 'btn-undo', 'btn-redo', 'btn-remove', 'btn-view', 'btn-test', 'btn-camera', 'btn-skip', 'btn-rate', 'btn-make', 'btn-board', 'btn-help', 'btn-mute', 'btn-music', 'btn-editpark', 'editor'])
      this.els[id] = q(id);
    const parks = this.root.querySelector<HTMLElement>('#btn-parks');
    if (parks) this.els['btn-parks'] = parks;
  }

  private setPhase(p: Phase) {
    this.phase = p;
    this.root.querySelector('.app')?.setAttribute('data-phase', p);
    this.els.ridehud!.hidden = !(p === 'ride' || p === 'replay');
    this.audio.setMusicLevel(p === 'ride' || p === 'replay' ? 0.4 : 1);
    this.scene?.setDragPan(p !== 'build' || this.tool === 'move');
    this.layout();
    this.updateGuide();
  }

  // ---------- First-game guide ----------
  private guideActive() {
    return this.guideStep >= 0 && this.phase === 'build' && !this.official && !this.testingPark && !this.demoOn && !!this.els.guide;
  }

  /** Advance past every step already done, then show the current one. */
  private updateGuide() {
    if (!this.els.guide) return;
    if (this.guideStep >= 0 && this.phase === 'build' && !this.demoOn) {
      const done = [
        () => this.pts.length >= 2 || this.closed,
        () => this.closed || this.orbsOn.some(Boolean) || !(this.ch.orbs ?? []).length,
        () => this.closed,
      ];
      let moved = false;
      while (this.guideStep < done.length && done[this.guideStep]!()) {
        this.guideStep++;
        moved = true;
      }
      if (moved) this.audio.click(1.8);
    }
    const on = this.guideActive();
    this.els.guide.hidden = !on;
    this.els.hint!.hidden = on;
    if (!on) this.setGuideButton(null);
    this.positionGuide();
  }

  private endGuide() {
    this.guideStep = -1;
    lsSet(LS_GUIDE, '1');
    this.updateGuide();
  }

  private guideBtn: HTMLElement | null = null;
  private setGuideButton(b: HTMLElement | null) {
    if (b === this.guideBtn) return;
    this.guideBtn?.classList.remove('guide-pulse');
    b?.classList.add('guide-pulse');
    this.guideBtn = b;
  }

  /**
   * What the guide points at now: a button to press, or a spot in the park with a light
   * sliding from `from` to `to`. A track running under (or over) an orb gets a height step.
   */
  private guidePlan(): { text: string; btn?: HTMLElement | null; at?: DrawPoint; from?: DrawPoint; to?: DrawPoint; short?: boolean } {
    const step = this.guideStep;
    const toolBtn = (t: Tool) => this.els.tools!.querySelector<HTMLElement>(`[data-tool="${t}"]`);
    const orbs = this.ch.orbs ?? [];
    // Closed but an orb is still dark: lift the track into it before Run.
    if ((step === 1 || step >= 3) && this.shown) {
      // The steel passes right under (or over) an orb: change the height of the dot nearest it.
      let bestOrb = -1;
      let bd = ORB_R;
      for (let k = 0; k < orbs.length; k++) {
        if (this.orbsOn[k]) continue;
        const w = orbWorld(this.ch, orbs[k]!);
        for (let i = 10; i < this.shown.pts.length; i++) {
          const d = Math.hypot(this.shown.pts[i]!.x - w.x, this.shown.pts[i]!.z - w.z);
          if (d <= bd) {
            bd = d;
            bestOrb = k;
          }
        }
      }
      let best = -1;
      if (bestOrb >= 0) {
        let pd = Infinity;
        this.pts.forEach((p, i) => {
          const d = Math.hypot(p.x - orbs[bestOrb]!.x, p.z - orbs[bestOrb]!.z);
          if (d < pd) {
            pd = d;
            best = i;
          }
        });
      }
      if (best >= 0) {
        const p = this.pts[best]!;
        const o = orbs[bestOrb]!;
        if (this.tool !== 'lift') return { text: 'Tap Height', btn: toolBtn('lift') };
        return { text: p.h < o.h ? 'Drag this dot up' : 'Drag this dot down', at: p, from: p, to: { ...p, h: o.h } };
      }
    }
    if (step >= 3) return { text: GUIDE_TIPS[3]!, btn: this.els['btn-test'] ?? null };
    if (this.tool !== 'draw') return { text: 'Tap Draw', btn: toolBtn('draw') };
    const end = this.endPoint();
    if (step === 2) {
      const e = stationEntry(this.ch);
      return { text: GUIDE_TIPS[2]!, at: e, from: end, to: e };
    }
    let target: DrawPoint = stationEntry(this.ch);
    let td = Infinity;
    orbs.forEach((o, k) => {
      if (this.orbsOn[k]) return;
      const d = Math.hypot(o.x - end.x, o.z - end.z);
      if (d < td) {
        td = d;
        target = { x: o.x, z: o.z, h: o.h };
      }
    });
    if (step === 0) return { text: GUIDE_TIPS[0]!, at: end, from: end, to: target, short: true };
    return { text: GUIDE_TIPS[1]!, at: target, from: end, to: target };
  }

  /** Keep the glow on its target as the camera moves; a light slides along the way to go. */
  private positionGuide() {
    if (!this.guideActive()) return;
    const el = this.els.guide!;
    const plan = this.guidePlan();
    const txt = this.els['g-text']!;
    if (txt.textContent !== plan.text) txt.textContent = plan.text;
    this.setGuideButton(plan.btn ?? null);
    const root = this.root.getBoundingClientRect();
    const st = this.els.stage!.getBoundingClientRect();
    const ring = el.querySelector<HTMLElement>('.g-ring')!;
    const dots = Array.from(el.querySelectorAll<HTMLElement>('.g-dot'));
    const tip = el.querySelector<HTMLElement>('.g-tip')!;
    // left/top, not transform: the pulsing `scale` would multiply a translate and drift.
    const put = (n: HTMLElement, x: number, y: number) => {
      n.style.left = `${x}px`;
      n.style.top = `${y}px`;
    };
    const toS = (p: DrawPoint) => {
      const s = this.scene.drawToScreen(p);
      return { x: s.x + st.left - root.left, y: s.y + st.top - root.top };
    };
    if (plan.btn || !plan.at || !plan.from || !plan.to) {
      // Point at a button: the tip sits just above it.
      ring.hidden = true;
      dots.forEach((d) => (d.hidden = true));
      // Toolbar buttons: the tip floats above the whole toolbar, clear of undo and redo.
      const b = plan.btn?.getBoundingClientRect();
      const bar = this.els.toolbar!.getBoundingClientRect();
      if (b) put(tip, Math.min(root.width - 90, Math.max(90, b.left + b.width / 2 - root.left)), Math.min(b.top, bar.top) - root.top - 50);
      return;
    }
    const at = toS(plan.at);
    const from = toS(plan.from);
    let to = toS(plan.to);
    if (plan.short) {
      const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const k = Math.min(1, 150 / len);
      to = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
    }
    ring.hidden = false;
    put(ring, at.x, at.y);
    const showDots = !this.stroking && !reducedMotion;
    const u0 = (performance.now() % 1900) / 1500;
    dots.forEach((d, i) => {
      const u = Math.min(1, Math.max(0, u0 - i * 0.05));
      d.hidden = !showDots || u0 - i * 0.05 < 0;
      const e = 1 - Math.pow(1 - u, 2);
      put(d, from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
    });
    const below = at.y + 40 < root.height - 170;
    put(tip, Math.min(root.width - 100, Math.max(100, at.x)), below ? at.y + 38 : at.y - 80);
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
    } else if (this.phase === 'editor') {
      this.scene.setInsets({ top: 56, right: 0, bottom: (this.els.editor?.offsetHeight ?? 0) + 16, left: 0 });
    } else {
      this.scene.setInsets({ top: 56, right: 0, bottom: this.phase === 'ride' || this.phase === 'replay' ? 70 : 0, left: 0 });
    }
  }

  // ---------- Input ----------
  private setTool(t: Tool) {
    this.tool = t;
    this.sel = -1;
    this.els.tools!.querySelectorAll<HTMLButtonElement>('.tool').forEach((b) => {
      const on = b.dataset.tool === t;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    this.scene.setDragPan(this.phase !== 'build' || t === 'move');
    this.els.stage!.dataset.tool = t;
    this.refreshHandles();
    this.updateHint();
    this.updateGuide();
  }

  private bindInput() {
    type Gesture = { mode: 'draw' | 'lift' | 'tilt' | 'erase' | 'tap'; id: number; x: number; y: number; t: number; idx: number; h0: number; moved: boolean; changed: boolean; was: boolean; rx: number; ry: number };
    let g: Gesture | null = null;
    // Pointers currently down. Cleared on window so a release anywhere is never missed.
    const down = new Set<number>();
    const release = (e: PointerEvent) => down.delete(e.pointerId);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    // Capture phase on the stage: read the press before the camera controls do.
    this.els.stage!.addEventListener(
      'pointerdown',
      (e) => {
        this.audio.unlock();
        down.add(e.pointerId);
        if (down.size > 1) {
          // Second finger: pinch / turn the camera; drop the stroke in progress.
          if (g && g.mode !== 'tap') this.finishStroke();
          g = null;
          return;
        }
        if (e.button === 2) return;
        const base = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), idx: -1, h0: 0, moved: false, changed: false, was: false, rx: 1, ry: 0 };
        g = { ...base, mode: 'tap' };
        if (this.phase !== 'build' || this.tool === 'move') return;
        if (this.tool === 'draw') {
          if (this.closed) {
            this.toast('The circuit is closed. Shape it with Height or Tilt, or Erase a block to redraw it.', 'info', 3000);
            return;
          }
          g = { ...base, mode: 'draw' };
          this.stroking = true;
          this.pushUndo();
        } else if (this.tool === 'lift') {
          const hi = this.handleAt(e.clientX, e.clientY);
          if (hi < 0) return;
          g = { ...base, mode: 'lift', idx: hi, h0: this.pts[hi]!.h };
          this.pushUndo();
          this.sel = hi;
          this.refreshHandles();
          this.updateHint();
        } else if (this.tool === 'tilt') {
          const hi = this.handleAt(e.clientX, e.clientY);
          if (hi < 0) return;
          // Drag toward the side of the track that should go down: right of travel tilts right.
          const a = this.scene.drawToScreen(this.pts[hi - 1] ?? stationExit(this.ch));
          const b = this.scene.drawToScreen(this.pts[hi + 1] ?? stationEntry(this.ch));
          const tx = b.x - a.x;
          const ty = b.y - a.y;
          const tl = Math.hypot(tx, ty) || 1;
          g = { ...base, mode: 'tilt', idx: hi, h0: this.pts[hi]!.b ?? clampTilt(this.tiltNow(hi)), was: this.sel === hi, rx: -ty / tl, ry: tx / tl };
          this.pushUndo();
          this.sel = hi;
          this.refreshHandles();
          this.updateHint();
        } else if (this.tool === 'erase') {
          g = { ...base, mode: 'erase' };
          this.pushUndo();
          g.changed = this.eraseAt(e.clientX, e.clientY);
        }
      },
      { capture: true },
    );
    const canvas = this.scene.renderer.domElement;
    canvas.addEventListener('pointermove', (e) => {
      if (!g || g.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6) g.moved = true;
      if (g.mode === 'draw') {
        if (this.extendDraw(e.clientX, e.clientY)) {
          this.finishStroke();
          g = { ...g, mode: 'tap', moved: true };
        }
      } else if (g.mode === 'erase') {
        if (this.eraseAt(e.clientX, e.clientY)) g.changed = true;
      } else if (g.mode === 'tilt' && g.moved) {
        const p = this.pts[g.idx];
        if (!p) return;
        const along = (e.clientX - g.x) * g.rx + (e.clientY - g.y) * g.ry;
        const b = clampTilt(g.h0 + Math.round(along / 26) * TILT_STEP);
        if (b !== p.b) {
          this.pts[g.idx] = { ...p, b };
          this.audio.click(1 + Math.abs(b) / 120);
          this.onDrawChange();
        }
      } else if (g.mode === 'lift' && g.moved) {
        const p = this.pts[g.idx];
        if (!p) return;
        const h = Math.min(MAX_H, Math.max(0, Math.round((g.h0 + (g.y - e.clientY) / 40) * 4) / 4));
        if (h !== p.h) {
          this.pts[g.idx] = { ...p, h };
          this.audio.click(1 + h * 0.15);
          this.onDrawChange();
        }
      }
    });
    const end = (e: PointerEvent) => {
      down.delete(e.pointerId);
      this.stroking = false;
      if (!g || g.id !== e.pointerId) return;
      const tap = !g.moved && performance.now() - g.t < 600;
      if (g.mode === 'tap' && tap) this.onTap(e.clientX, e.clientY);
      if (g.mode === 'tilt' && !g.moved && g.was) {
        // Tap a selected dot again: back to the automatic tilt.
        const p = this.pts[g.idx];
        if (p && p.b !== undefined) {
          const rest = { ...p };
          delete rest.b;
          this.pts[g.idx] = rest;
          this.audio.click(0.9);
        }
      }
      if (g.mode === 'draw' && g.moved) this.extendDraw(e.clientX, e.clientY, true);
      if (g.mode === 'draw' || g.mode === 'lift' || g.mode === 'tilt') this.finishStroke();
      if (g.mode === 'erase') {
        if (!g.changed) this.undoStack.pop();
        this.onDrawChange();
      }
      g = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.els.tools!.querySelectorAll<HTMLButtonElement>('.tool').forEach((b) =>
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.click(1.5);
        this.setTool(b.dataset.tool as Tool);
      }),
    );
    this.setTool('draw');

    const on = (id: string, fn: (e: MouseEvent) => void) => this.els[id]!.addEventListener('click', (e) => {
      this.audio.unlock();
      fn(e);
    });
    on('btn-undo', () => this.undo());
    on('btn-redo', () => this.redo());
    on('btn-remove', () => this.erase());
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
    on('g-skip', () => this.endGuide());
    on('btn-board', () => void this.showLeaderboard());

    window.addEventListener('keydown', (e) => {
      if (this.phase !== 'build' || this.demoOn || (e.target instanceof HTMLElement && e.target.closest('input,textarea'))) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        this.redo();
      } else if (k === '1' || k === 'd') this.setTool('draw');
      else if (k === '2' || k === 'h') this.setTool('lift');
      else if (k === '3' || k === 't') this.setTool('tilt');
      else if (k === '4' || k === 'e') this.setTool('erase');
      else if (k === '5' || k === 'm') this.setTool('move');
      else if (k === 'delete' || k === 'backspace') this.erase();
      else if (k === 'escape') {
        this.sel = -1;
        this.refreshHandles();
      } else if (k === 'enter') this.testRide();
      else if ((k === 'arrowup' || k === 'arrowdown') && this.sel >= 0) {
        e.preventDefault();
        const p = this.pts[this.sel]!;
        const h = Math.min(MAX_H, Math.max(0, p.h + (k === 'arrowup' ? 0.25 : -0.25)));
        if (h === p.h) return;
        this.pushUndo();
        this.pts[this.sel] = { ...p, h };
        this.onDrawChange();
      } else if ((k === 'arrowleft' || k === 'arrowright') && this.sel >= 0 && this.tool === 'tilt') {
        e.preventDefault();
        const p = this.pts[this.sel]!;
        const b = clampTilt((p.b ?? this.tiltNow(this.sel)) + (k === 'arrowright' ? TILT_STEP : -TILT_STEP));
        if (b === p.b) return;
        this.pushUndo();
        this.pts[this.sel] = { ...p, b };
        this.onDrawChange();
      }
    });
  }


  private onTap(cx: number, cy: number) {
    if (this.phase === 'editor') {
      const c = this.scene.pickCell(cx, cy);
      if (c && this.editor?.paint(c.x, c.y)) this.audio.click(0.9);
      return;
    }
    if (this.phase !== 'build') return;
    if (this.sel >= 0) {
      this.sel = -1;
      this.refreshHandles();
      this.updateHint();
    }
  }

  // ---------- Drawing ----------
  private endPoint(): DrawPoint {
    return this.pts[this.pts.length - 1] ?? stationExit(this.ch);
  }

  /** The park block under the pointer that holds track (a dot or the steel itself). */
  private blockUnder(cx: number, cy: number): { x: number; z: number; near: DrawPoint } | null {
    const rect = this.els.stage!.getBoundingClientRect();
    let bd = matchMedia('(pointer: coarse)').matches ? 34 : 22;
    let best: { x: number; z: number; near: DrawPoint } | null = null;
    const consider = (p: DrawPoint) => {
      const s = this.scene.drawToScreen(p);
      const d = Math.hypot(s.x + rect.left - cx, s.y + rect.top - cy);
      if (d < bd) {
        bd = d;
        best = { x: Math.round(p.x), z: Math.round(p.z), near: p };
      }
    };
    for (const pc of [this.pts, ...this.loose]) pc.forEach(consider);
    const cells = this.shown?.cells ?? [];
    for (let i = 10; i < cells.length; i += 2) consider(cells[i]!);
    return best;
  }

  /**
   * Erase the track in one park block: every dot in it goes, and the track splits there.
   * The part after the gap stays as a loose piece; draw into its green dot to join it again.
   */
  private eraseAt(cx: number, cy: number): boolean {
    const hit = this.blockUnder(cx, cy);
    if (!hit) return false;
    const pieces = [this.pts, ...this.loose];
    let inBlock = (p: DrawPoint) => Math.round(p.x) === hit.x && Math.round(p.z) === hit.z;
    if (!pieces.some((pc) => pc.some(inBlock))) {
      // Steel crossing a block corner with no dot inside: take the nearest dot instead.
      let near: DrawPoint | null = null;
      let nd = 0.95;
      for (const pc of pieces)
        for (const p of pc) {
          const d = Math.hypot(p.x - hit.near.x, p.z - hit.near.z);
          if (d < nd) {
            nd = d;
            near = p;
          }
        }
      if (!near) return false;
      const only = near;
      inBlock = (p) => p === only;
    }
    const out: DrawPoint[][] = [];
    pieces.forEach((pc, k) => {
      let run: DrawPoint[] = [];
      const runs: DrawPoint[][] = [];
      for (const p of pc) {
        if (inBlock(p)) {
          runs.push(run);
          run = [];
        } else run.push(p);
      }
      runs.push(run);
      runs.forEach((r, j) => {
        if ((k === 0 && j === 0) || r.length) out.push(r);
      });
    });
    const e = stationEntry(this.ch);
    this.pts = out[0] ?? [];
    // A piece that is only the station entry adds nothing: drawing home closes the circuit anyway.
    this.loose = out.slice(1).filter((r) => !(r.length === 1 && Math.hypot(r[0]!.x - e.x, r[0]!.z - e.z) < 0.01));
    this.sel = -1;
    this.audio.thud();
    this.onDrawChange(false);
    return true;
  }

  /** The tilt the track has at a dot right now, in degrees (+ leans right). */
  private tiltNow(i: number): number {
    const p = this.pts[i];
    const path = this.path;
    if (!p || !path) return 0;
    const w = toWorld(this.ch, p);
    let bi = 0;
    let bd = Infinity;
    path.pts.forEach((q, j) => {
      const d = Math.hypot(q.x - w.x, q.y - w.y, q.z - w.z);
      if (d < bd) {
        bd = d;
        bi = j;
      }
    });
    const a = path.pts[Math.max(0, bi - 1)]!;
    const c = path.pts[Math.min(path.pts.length - 1, bi + 1)]!;
    const tx = c.x - a.x;
    const tz = c.z - a.z;
    const tl = Math.hypot(tx, tz) || 1;
    const u = path.ups[bi]!;
    return Math.round((Math.atan2((u.x * -tz + u.z * tx) / tl, u.y) * 180) / Math.PI);
  }

  private tiltLabel(b: number) {
    return b === 0 ? 'flat' : `${Math.abs(b)}° ${b > 0 ? 'right' : 'left'}`;
  }

  private handleAt(cx: number, cy: number, includeLast = false): number {
    const rect = this.els.stage!.getBoundingClientRect();
    let best = -1;
    let bd = matchMedia('(pointer: coarse)').matches ? 40 : 26;
    this.pts.forEach((p, i) => {
      if (this.closed && i === this.pts.length - 1 && !includeLast) return;
      const s = this.scene.drawToScreen(p);
      const dd = Math.hypot(s.x + rect.left - cx, s.y + rect.top - cy);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    return best;
  }


  /** Grow the stroke toward the pointer, a point every 0.8 cells. True when it closed the circuit. */
  private extendDraw(cx: number, cy: number, final = false): boolean {
    const last = this.endPoint();
    const p = this.scene.pickDraw(cx, cy, last.h);
    if (!p) return false;
    const e = stationEntry(this.ch);
    // Targets at another height: also accept the pointer landing on them on screen.
    const rect = this.els.stage!.getBoundingClientRect();
    const reach = matchMedia('(pointer: coarse)').matches ? 34 : 24;
    const near = (t: DrawPoint) => {
      const s = this.scene.drawToScreen(t);
      return Math.hypot(p.x - t.x, p.z - t.z) < CLOSE_R + 0.25 || Math.hypot(s.x + rect.left - cx, s.y + rect.top - cy) < reach;
    };
    // Reconnect: reaching a loose piece's first dot joins it (pieces before it are left out).
    const k = this.loose.findIndex((pc) => pc[0] && near(pc[0]));
    if (k >= 0) {
      const piece = this.loose[k]!;
      const to = piece[0]!;
      const gap = Math.hypot(to.x - last.x, to.z - last.z);
      const fill: DrawPoint[] = [];
      for (let j = 1; j < Math.floor(gap / 0.8); j++) {
        const t = (0.8 * j) / gap;
        fill.push(clampPoint(this.ch, { x: last.x + (to.x - last.x) * t, z: last.z + (to.z - last.z) * t, h: last.h + (to.h - last.h) * t }));
      }
      if (this.pts.length + fill.length + piece.length > MAX_POINTS) {
        this.toast('Too many dots to join that piece. Erase some of it first.', 'bad');
        return false;
      }
      this.pts.push(...fill, ...piece);
      this.loose = this.loose.slice(k + 1);
      this.audio.chime();
      this.onDrawChange();
      return true;
    }
    if (this.pts.length >= 4 && near(e)) {
      this.pts.push({ ...e });
      this.audio.chime();
      this.onDrawChange();
      return true;
    }
    const dist = Math.hypot(p.x - last.x, p.z - last.z);
    // Lifting the finger keeps a last dot where it lifted, so a stroke ends where it was aimed.
    if (dist < (final ? 0.35 : 0.8)) return false;
    const n = Math.max(1, Math.floor(dist / 0.8));
    let added = false;
    for (let k = 1; k <= n && this.pts.length < MAX_POINTS - 1; k++) {
      const t = final && k === n ? 1 : (0.8 * k) / dist;
      const q = clampPoint(this.ch, { x: last.x + (p.x - last.x) * t, z: last.z + (p.z - last.z) * t, h: last.h });
      const prev = this.endPoint();
      if (q.x === prev.x && q.z === prev.z) continue;
      this.pts.push(q);
      added = true;
    }
    if (!added) {
      if (this.pts.length >= MAX_POINTS - 1) this.toast('That’s the longest track allowed. Close it into the station.', 'bad');
      return false;
    }
    this.audio.click(1.4);
    this.markSeen();
    this.onDrawChange();
    return false;
  }

  private snap(): Snap {
    return { pts: this.pts.map((p) => ({ ...p })), loose: this.loose.map((pc) => pc.map((p) => ({ ...p }))) };
  }

  private restore(s: Snap) {
    this.pts = s.pts;
    this.loose = s.loose;
  }

  private finishStroke() {
    const top = this.undoStack[this.undoStack.length - 1];
    if (top && JSON.stringify(top) === JSON.stringify(this.snap())) this.undoStack.pop();
    this.onDrawChange();
  }

  private pushUndo() {
    this.undoStack.push(this.snap());
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }

  private undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.snap());
    this.restore(prev);
    this.sel = -1;
    this.audio.click(0.8);
    this.onDrawChange();
  }

  private redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.snap());
    this.restore(next);
    this.sel = -1;
    this.onDrawChange();
  }

  /** Erase the selected dot, or the whole track when none is selected. */
  private erase() {
    if (!this.pts.length && !this.loose.length) return;
    this.pushUndo();
    if (this.sel >= 0) this.pts.splice(this.sel, 1);
    else {
      this.pts = [];
      this.loose = [];
    }
    this.sel = -1;
    this.audio.thud();
    this.onDrawChange();
  }

  private refreshHandles() {
    if (!this.scene) return;
    const show = this.pts.length ? this.pts.filter((_, i) => !(this.closed && i === this.pts.length - 1)) : [stationExit(this.ch)];
    this.scene.setHandles(show, this.pts.length ? this.sel : 0, this.phase === 'build' ? this.loose : []);
  }

  /** The drawn part only, while the circuit is open. */
  private openSlice(path: DrawPath): DrawPath {
    let cut = 10;
    const last = this.pts[this.pts.length - 1];
    if (last) {
      const wx = (last.x - (this.ch.terrain.width - 1) / 2) * 2;
      const wz = (last.z - (this.ch.terrain.height - 1) / 2) * 2;
      let bd = Infinity;
      for (let i = 10; i < path.pts.length - 8; i++) {
        const dd = Math.hypot(path.pts[i]!.x - wx, path.pts[i]!.z - wz);
        if (dd < bd) {
          bd = dd;
          cut = i;
        }
      }
    }
    const n = cut + 1;
    return { ...path, pts: path.pts.slice(0, n), ups: path.ups.slice(0, n), cum: path.cum.slice(0, n), tileAtSample: path.tileAtSample.slice(0, n), cells: path.cells.slice(0, n), length: path.cum[cut] ?? 0 };
  }

  private onDrawChange(save = true) {
    this.closed = isClosed(this.ch, this.pts);
    // Closing the circuit another way leaves any cut-off pieces behind.
    if (this.closed) this.loose = [];
    this.path = buildDrawPath(this.ch, this.pts);
    const shown = this.closed ? this.path : this.openSlice(this.path);
    this.shown = shown;
    this.orbsOn = (this.ch.orbs ?? []).map((o) => {
      const w = orbWorld(this.ch, o);
      return shown.pts.some((p) => Math.hypot(p.x - w.x, p.y - w.y, p.z - w.z) <= ORB_R);
    });
    if (this.scene) {
      this.scene.setDrawTrack(shown);
      this.scene.setLoose(this.loose.filter((pc) => pc.length > 1).map((pc) => pieceTrack(this.ch, pc)));
      this.scene.setOrbsHit(this.orbsOn);
      this.refreshHandles();
    }
    if (save && !this.demoOn && this.ch.id !== 'custom-draft' && this.ch.id !== 'custom-edit' && this.pts.length) this.platform.saveDraft(this.ch.id, encodeDraw(this.pts));
    this.renderCoins();
    this.renderPalette();
    this.renderRiders();
    this.updateHint();
    const u = this.els['btn-undo'] as HTMLButtonElement | undefined;
    if (u) u.disabled = !this.undoStack.length;
    const r = this.els['btn-redo'] as HTMLButtonElement | undefined;
    if (r) r.disabled = !this.redoStack.length;
    this.els['btn-test']?.classList.toggle('ready', this.closed);
    this.updateGuide();
  }

  // ---------- Reactions to edits ----------

  private renderCoins() {
    const cost = this.path ? drawCost(this.path) : 0;
    this.els.coins!.innerHTML = `${ICON.coin}<b>${cost}</b>`;
    this.els.coins!.setAttribute('aria-label', `Track cost ${cost} coins`);
  }

  private renderPalette() {
    const orbs = this.ch.orbs ?? [];
    const on = this.orbsOn.filter(Boolean).length;
    this.els.counts!.innerHTML = `<span class="orb-count${on === orbs.length && orbs.length ? ' all' : ''}" title="Checkpoints passed"><i></i><b>${on}</b>/${orbs.length}</span><span class="draw-state${this.closed ? ' ok' : ''}">${this.closed ? `${ICON.check} Circuit` : `${this.pts.length}/${MAX_POINTS - 1}`}</span>`;
  }

  private renderRiders(results?: RiderResult[], final = false) {
    const el = this.els.riders!;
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
      const rr = results?.[i];
      const wishes: WishResult[] = rr ? rr.wishes : r.wishes.map((w) => ({ wish: drawWish(w), met: false, actual: 0 }));
      const score = rr?.score ?? 0;
      const card = h('div', { class: 'rider', 'aria-label': `${r.name}, ${r.trait}` });
      card.innerHTML = `
        <div class="rider-top">${portraitSVG(r.look, rr ? moodFor(score) : 'neutral', 36)}<div class="rider-id"><b>${esc(r.name)}</b></div>${rr ? `<div class="rider-pct">${score}<small>%</small></div>` : ''}</div>
        <ul class="wishes">${wishes.map((w) => this.wishLi(w, final)).join('')}</ul>`;
      list.appendChild(card);
    });
    el.appendChild(list);
  }

  private wishLi(w: WishResult, final: boolean) {
    const pending = !final && !w.met;
    const icon = w.met ? ICON.check : pending ? ICON.pending : ICON.cross;
    const cls = w.met ? 'met' : pending ? 'pending' : 'missed';
    return `<li class="${cls}"><span class="wi">${icon}</span><span class="wl">${esc(w.wish.label)}</span><span class="wp">${w.met ? '+' : ''}${w.wish.points}</span></li>`;
  }

  private updateHint() {
    const el = this.els.hint!;
    if (this.phase !== 'build') {
      el.textContent = '';
      return;
    }
    const missing = (this.ch.orbs ?? []).length - this.orbsOn.filter(Boolean).length;
    let msg: string;
    let cls = '';
    if (this.tool === 'move') msg = `Drag to <b>move the camera</b>. Pinch or scroll to zoom.`;
    else if (this.tool === 'erase') msg = `Tap or swipe over the track to <b>erase</b> a block. Then draw into the green dot to join it up.`;
    else if (this.tool === 'lift') msg = this.pts.length ? `Drag a dot <b>up or down</b> to change its height.` : `Draw a track first.`;
    else if (this.tool === 'tilt') {
      const p = this.pts[this.sel];
      if (!this.pts.length) msg = `Draw a track first.`;
      else if (!p) msg = `Drag a dot <b>sideways</b> to tilt the track. Tilts change how hard the curves push.`;
      else msg = p.b === undefined ? `Tilt: <b>auto</b> (${this.tiltLabel(clampTilt(this.tiltNow(this.sel)))}). Drag sideways to set it.` : `Tilt: <b>${this.tiltLabel(p.b)}</b>. Drag sideways, or tap again for auto.`;
    } else if (this.loose.length) msg = `Draw into the <b>green dot</b> to join the cut-off track.`;
    else if (!this.pts.length) msg = `<b>Drag</b> to draw. The track starts at the station.`;
    else if (!this.closed) msg = missing ? `Pass every <b>orb</b>, then come back into the station.` : `Bring the track back into the <b>station</b>.`;
    else if (missing) {
      msg = `${missing} orb${missing === 1 ? '' : 's'} missed. Tap a dot and raise or lower it.`;
      cls = 'bad';
    } else {
      msg = `<b>Ready!</b> Press <b>Run</b>.`;
      cls = 'good';
    }
    el.className = `hint ${cls}`;
    el.innerHTML = msg;
  }



  private updateMarkers() {
    if (!this.scene) return;
    this.scene.setMarkers({ highlights: this.highlight });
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
      : r.wishes.map((w) => `<li><span class="wp pts">${w.points}</span><span class="wl">${esc(drawWish(w).label)}</span></li>`).join('');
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
      this.dare && !off ? `<span class="pill warm">u/${esc(this.dare.by)} dares you: beat <b>${this.dare.score}</b></span>` : '',
      init.players ? `<span><b>${init.players}</b> builder${init.players === 1 ? '' : 's'} today</span>` : '',
      top ? `<span>Top score <b>${top.score}</b></span>` : '',
      init.streak ? `<span class="streak">${ICON.flame}<b>${init.streak}</b>-day streak</span>` : '',
      off ? `<span>${this.untilNext()}</span>` : '',
    ].filter(Boolean).join('');
    const ov = this.overlay(`
      <div class="card intro">
        <div class="kicker">${ch.number > 0 ? (init.daily === false ? `Park #${String(ch.number).padStart(3, '0')}` : `Daily puzzle · ${fmtDate(init.dateUTC)}`) : 'Player-made park'}</div>
        <div class="intro-title"><h1>${esc(challengeLabel(ch))}</h1><span class="coin-chip orb-chip" aria-label="${(ch.orbs ?? []).length} checkpoints"><i></i><b>${(ch.orbs ?? []).length}</b></span></div>
        <div class="rcards">${ch.riders.map((r, i) => this.riderCard(r, 'neutral', undefined, true, i)).join('')}</div>
        <div class="intro-foot">
          <div class="stats">${stats}</div>
          <div class="intro-btns">
            ${off ? `<button class="btn ghost" id="intro-result">Your ride: <b>${off.score}</b>${off.rank ? ` · #${off.rank}` : ''}</button>` : ''}
            ${this.testingPark || !this.platform.openPark ? '' : `<button class="btn ghost" id="intro-parks">${ICON.map} All parks</button>`}
            ${this.testingPark ? '' : `<button class="btn ghost" id="intro-make">${ICON.build} Build a park</button>`}
            <button class="btn primary" id="intro-go">${off ? 'Keep tinkering' : ch.number === 0 || init.daily === false ? 'Play this park' : firstTime ? 'Start drawing' : 'Draw today’s ride'}</button>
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
      if (this.official) this.showSubmitted(this.official, this.init.streak);
    });
  }

  // ---------- All parks: each opens its own post ----------
  private async showGallery() {
    if (this.phase === 'ride' || this.phase === 'replay' || this.phase === 'editor' || !this.platform.openPark) return;
    const prev = this.phase;
    const MOOD: Record<Challenge['mood'], string> = { day: 'Day', sunset: 'Sunset', golden: 'Golden hour', festival: 'Festival', night: 'Night' };
    const card = (todayId: string, players: Record<string, number>, mine: Record<string, number> = {}) =>
      CHALLENGES.map((c) => {
        const today = c.id === todayId;
        const n = players[c.id] ?? 0;
        const my = mine[c.id];
        return `<button class="pk${today ? ' today' : ''}" data-id="${esc(c.id)}">
          <span class="pk-num">#${String(c.number).padStart(3, '0')}${today ? ' · Today' : ''}</span>
          <b>${esc(c.name)}</b>
          <span class="pk-tag">${c.biome === 'canyon' ? 'Canyon' : 'Park'} · ${MOOD[c.mood]}${n ? ` · ${n} played` : ''}${my !== undefined ? ` · you ${my}` : ''}</span>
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
      else if (prev === 'results' && this.lastRes?.ok) this.showResults(this.lastRes);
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
      grid.innerHTML = card(info.todayId, players, info.mine);
      bind();
    } catch {
      /* the plain grid still works */
    }
  }

  // ---------- Level maker ----------
  /** Swap the park being played (editor, play-test, back to today). */
  private swapChallenge(ch: Challenge, pts: DrawPoint[] = []) {
    this.ch = ch;
    this.pts = pts.map((p) => ({ ...p }));
    this.loose = [];
    this.undoStack = [];
    this.redoStack = [];
    this.sel = -1;
    this.highlight = [];
    this.scene.setChallenge(ch);
    this.scene.setOrbs(ch.orbs ?? []);
    this.onDrawChange(false);
    const label = this.root.querySelector('.brand-ch');
    if (label) label.textContent = ch.id === 'custom-edit' ? 'Park maker' : ch.id === 'custom-draft' ? `${ch.name} (test)` : challengeLabel(ch);
  }

  private openEditor() {
    if (this.phase === 'ride' || this.phase === 'replay') return;
    this.closeOverlay();
    if (!this.testingPark) this.dayPts = this.pts.map((p) => ({ ...p }));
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
    this.toast('Prove your park can be done: draw a clean ride through every orb. Then publish.', 'info', 4200);
  }

  private exitEditor() {
    this.els.editor!.hidden = true;
    this.editor = null;
    this.testingPark = false;
    this.els['btn-editpark']!.hidden = true;
    this.swapChallenge(this.dayCh, this.dayPts);
    this.enterBuild();
  }

  /** Publish the play-tested park: the creator's route proves it's solvable. */
  private async publishPark(btn: HTMLButtonElement) {
    const park = { ...this.ch, drawWitness: encodeDraw(this.pts) };
    const code = encodePark(park);
    if (!decodePark(code)) {
      this.toast('This park can’t be published yet: your ride must finish cleanly through every orb.', 'bad', 3600);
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
    this.scene.showHandles(true);
    this.onDrawChange(false);
    this.updateMarkers();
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
    const first = ov.querySelector<HTMLElement>('button.primary') ?? ov.querySelector<HTMLElement>('button:not(.card-x):not([hidden])');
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
    if (!this.closed) {
      this.audio.error();
      this.toast(this.pts.length ? 'Close the circuit first: draw back into the station.' : 'Draw a track first: drag from the glowing dot.', 'bad', 3200);
      return;
    }
    this.sel = -1;
    if (this.guideStep >= 0) this.endGuide();
    this.runDrawRide(this.pts, false);
  }

  /** Ride a drawn track. The result comes from the same deterministic simulation the server runs. */
  private runDrawRide(pts: DrawPoint[], replay: boolean, slowAt?: number) {
    this.setPhase(replay ? 'replay' : 'ride');
    const finish = () => {
      if (this.demoEnd) {
        const done = this.demoEnd;
        this.demoEnd = null;
        done();
        return;
      }
      if (replay) {
        this.endReplay();
        return;
      }
      const res = simulateDraw(this.ch, pts);
      this.lastRes = res;
      if (res.ok) this.showResults(res);
      else this.showFailure(res);
    };
    if (reducedMotion && !replay) {
      finish();
      return;
    }
    const { path, opts } = rideSetup(this.ch, pts);
    this.scene.setDrawTrack(path);
    this.scene.setOrbsHit([]);
    this.els['tel-orbs']!.innerHTML = `<i></i>0/${(this.ch.orbs ?? []).length}`;
    // Rides open in park view; the Train view button switches to the front car.
    const startView: 'park' | 'train' = 'park';
    this.scene.startDrawRide(
      path,
      opts,
      this.ch.riders,
      {
        onTile: (i) => this.onRideSeg(path.types[i]),
        onLift: () => this.audio.clack(),
        onEvent: (e) => this.onRideEvent(e),
        onEnd: () => {
          this.audio.setRumble(0);
          this.clearBubbles();
          finish();
        },
      },
      startView,
      slowAt,
    );
    this.updateCameraBtn();
    this.renderPips(1, 'Station');
  }

  private onRideEvent(e: RideEvent) {
    const say = (text: string) => this.ch.riders.forEach((r, i) => {
      this.scene.train?.setMood(i, 'nervous');
      if (i === 0) this.bubble(i, text, r.name, 'nervous');
    });
    const hz = this.scene.telemetry?.failure?.kind;
    if (e.type === 'impact' && hz === 'crash') {
      this.audio.crash();
      say('😱 Look out!');
    } else if (e.type === 'impact' && (hz === 'rockfall' || hz === 'gust' || hz === 'worn' || hz === 'chasm')) {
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
    } else if (e.type === 'orb') {
      const hit = this.scene.rideOrbs;
      this.scene.setOrbsHit(hit);
      this.audio.chime();
      this.els['tel-orbs']!.innerHTML = `<i></i>${hit.filter(Boolean).length}/${hit.length}`;
      const r = this.ch.riders[0];
      if (r) this.bubble(0, '✨ Checkpoint!', r.name, 'happy');
    }
  }

  private showFailure(res: DrawResult) {
    this.setPhase('results');
    const f = res.failure;
    const TITLE: Record<string, string> = { rollback: 'Rollback', buffer: 'Station overrun', rockfall: 'Hit by falling rocks', gust: 'Blown off the rails', worn: 'Rail snapped', chasm: 'Fell into the gorge', crash: 'Crashed', 'derail-side': 'Flew off a curve', 'derail-up': 'Thrown off a hill', 'derail-down': 'Slammed in a dip' };
    const title = f ? (TITLE[f.kind] ?? 'Derailment') : 'Missed a checkpoint';
    const ov = this.overlay(`
      <div class="card results failure">
        <div class="kicker">${f ? 'Crash' : 'Almost'}</div>
        <h2>${title}</h2>
        <p class="rule-line">${esc(res.message)}</p>
        <div class="result-btns">
          ${f ? `<button class="btn ghost" id="fail-replay">${ICON.play} Slow motion</button>` : ''}
          <button class="btn primary" id="fail-fix">${ICON.back} Fix the track</button>
        </div>
      </div>`, 'results-ov');
    ov.querySelector('#fail-replay')?.addEventListener('click', () => {
      this.closeOverlay();
      this.runDrawRide(this.pts, false, f?.t);
    });
    ov.querySelector('#fail-fix')?.addEventListener('click', () => {
      this.closeOverlay();
      this.enterBuild();
    });
  }

  private updateTele() {
    const t = this.scene.telemetry;
    if (!t) return;
    this.renderPips(Math.min(5, Math.max(1, Math.round(t.v / 5))), this.els['ride-piece']!.textContent ?? '');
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

  private onRideSeg(type: string | undefined) {
    this.els['ride-piece']!.textContent = type === 'lift' ? 'Lift hill' : type === 'brake' ? 'Brakes' : type === 'station' ? 'Station' : 'Track';
    if (type === 'brake') this.audio.hiss();
    if (type === 'straight') {
      this.audio.whoosh();
      this.ch.riders.forEach((r, ri) => {
        this.scene.train?.setMood(ri, 'happy');
        if (ri === 1) this.bubble(ri, '🤩 Here we go!', r.name, 'happy');
      });
    }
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
  private showResults(res: DrawResult) {
    this.setPhase('results');
    this.audio.fanfare(res.score / 100);
    const ch = this.ch;
    const st = res.stats;
    res.riders.forEach((r, i) => this.scene.train?.setMood(i, moodFor(r.score)));
    this.renderRiders(res.riders, true);
    const off = this.official;
    const canSubmit = !off && !this.testingPark && !this.init.hub;
    const ov = this.overlay(`
      <div class="card results">
        <div class="kicker">Ride report · ${esc(challengeLabel(ch))}</div>
        <div class="score-row">
          <div class="big-score" aria-label="Score ${res.score} out of 100"><span id="count">0</span><small>/100</small></div>
          <div class="score-meta">
            <div>${ICON.coin} <b>${st.cost}</b></div>
          </div>
        </div>
        <div class="rcards">${ch.riders.map((r, i) => this.riderCard(r, moodFor(res.riders[i]!.score), res.riders[i], true, i)).join('')}</div>
        <div class="result-btns">
          <button class="btn ghost" id="res-edit" data-x="keep">${ICON.back} Keep editing</button>
          <button class="btn ghost" id="res-replay">${ICON.play} Watch again</button>
          ${this.testingPark ? `<button class="btn primary" id="res-publish">${ICON.edit} Publish park</button>` : this.init.hub && this.platform.openPark ? `<button class="btn primary" id="res-parks">${ICON.map} Play a ranked park</button>` : canSubmit ? `<button class="btn primary" id="res-submit">${this.platform.kind === 'reddit' ? 'Submit official ride' : this.init.daily === false ? 'Save my score' : 'Save as today’s ride'}</button>` : `<button class="btn primary" id="res-board">${ICON.trophy} Leaderboard</button>`}
        </div>
      </div>`, 'results-ov');
    this.countUp(ov.querySelector('#count')!, res.score);
    ov.querySelector('#res-edit')?.addEventListener('click', () => {
      this.closeOverlay();
      this.enterBuild();
    });
    ov.querySelector('#res-replay')?.addEventListener('click', () => {
      this.closeOverlay();
      this.runDrawRide(this.pts, false);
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
      const res = await this.platform.submit(this.ch.id, encodeDraw(this.pts));
      if (!res.ok) {
        this.toast(res.message, 'bad', 4000);
        btn.disabled = false;
        btn.textContent = 'Try again';
        return;
      }
      this.official = res.result;
      this.board = this.withMe(this.board, res.result);
      this.audio.chime();
      this.init.streak = res.streak;
      this.init.bestStreak = res.bestStreak;
      this.showSubmitted(res.result, res.streak);
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Submission failed.', 'bad', 4000);
      btn.disabled = false;
      btn.textContent = 'Try again';
    }
  }

  private shareText(r: OfficialResult) {
    const ch = this.ch;
    const riders = ch.riders.map((rd, i) => `${rd.name} ${r.riderScores[i] ?? 0}`).join(' • ');
    return `${challengeLabel(ch)} — ${r.score}/100 | ${riders} | ${r.cost} coins`;
  }

  /** The player's own row merged into a board, for an instant view before the server answers. */
  private withMe(lb: LeaderboardResponse | null, r: OfficialResult): LeaderboardResponse {
    const user = this.init.username ?? 'You';
    const rank = r.rank ?? 1;
    const me: LeaderEntry = { rank, user, score: r.score, minRider: r.minRider, cost: r.cost, riderScores: r.riderScores, route: r.route };
    const others = (lb?.entries ?? []).filter((e) => e.user !== user);
    const entries = rank <= 10 ? [...others.slice(0, rank - 1), me, ...others.slice(rank - 1)].slice(0, 10).map((e, i) => ({ ...e, rank: i + 1 })) : others;
    return { type: 'leaderboard', entries, me, players: Math.max(r.players, entries.length) };
  }

  private async refreshBoard(): Promise<LeaderboardResponse> {
    const lb = await this.platform.leaderboard(this.ch.id);
    this.board = lb;
    return lb;
  }

  /** Leaderboard rows: tap one to ride that route. Shows the player's row even below the cut. */
  private boardRows(lb: LeaderboardResponse | null, limit: number): string {
    if (!lb) return `<div class="mrow skel"><span></span><span></span><span></span></div>`.repeat(3);
    const mine = this.init.username ?? 'You';
    const row = (e: LeaderEntry) => `
      <button class="mrow${e.user === mine ? ' me' : ''}" data-route="${esc(e.route)}" data-user="${esc(e.user)}" aria-label="Ride ${esc(e.user)}’s route">
        <span class="mr">${e.rank}</span><span class="mu">${esc(e.user)}</span><span class="ms">${e.score}</span><span class="mc">${ICON.coin}${e.cost}</span><span class="mp">${ICON.play}</span>
      </button>`;
    const top = lb.entries.slice(0, limit);
    if (!top.length) return `<div class="mempty">No rides yet. Be the first.</div>`;
    const me = lb.me ?? null;
    const extra = me && !top.some((e) => e.user === me.user) ? `<div class="mgap">···</div>${row(me)}` : '';
    return top.map(row).join('') + extra;
  }

  private bindRows(root: Element) {
    root.querySelectorAll<HTMLButtonElement>('.mrow[data-route]').forEach((b) =>
      b.addEventListener('click', () => this.replay(b.dataset.route ?? '', b.dataset.user ?? 'a builder'))
    );
  }

  /** Small tags under the score: rank, who you beat or who to chase, a friend's dare, streak. */
  private doneChips(r: OfficialResult, lb: LeaderboardResponse | null, streak: number): string {
    const out: string[] = [];
    const rank = lb?.me?.rank ?? r.rank;
    const players = Math.max(lb?.players ?? 0, r.players, rank ?? 0);
    if (rank) out.push(`<span class="pill">#${rank} of ${players}</span>`);
    const mine = this.init.username ?? 'You';
    const list = lb?.entries ?? [];
    if (rank === 1) {
      const next = list.find((e) => e.user !== mine);
      out.push(next ? `<span class="pill good">beat u/${esc(next.user)}${r.score > next.score ? ` by ${r.score - next.score}` : ''}</span>` : `<span class="pill good">first on the board</span>`);
    } else if (rank && list[0] && list[0].user !== mine) {
      const gap = list[0].score - r.score;
      out.push(`<span class="pill warm">${gap > 0 ? `${gap} to catch u/${esc(list[0].user)}` : `tied with u/${esc(list[0].user)}`}</span>`);
    }
    if (this.dare) {
      out.push(r.score > this.dare.score ? `<span class="pill good">beat u/${esc(this.dare.by)}’s dare</span>` : `<span class="pill warm">u/${esc(this.dare.by)}’s dare: ${this.dare.score}</span>`);
    }
    if (streak > 1) out.push(`<span class="pill">${ICON.flame}${streak}-day streak</span>`);
    return out.join('');
  }

  private showSubmitted(r: OfficialResult, streak: number) {
    this.setPhase('results');
    const ch = this.ch;
    const i = CHALLENGES.findIndex((c) => c.id === ch.id);
    const next = CHALLENGES[(i + 1) % CHALLENGES.length];
    const canNext = !!this.platform.openPark && !!next && next.id !== ch.id;
    const ov = this.overlay(`
      <div class="card done">
        <button id="sub-close" data-x hidden>Close</button>
        <div class="dk"><span>${esc(challengeLabel(ch))}</span><i></i></div>
        <div class="done-head" aria-label="Score ${r.score} out of 100, ${r.cost} coins"><span class="sc"><b>${r.score}</b><small>/100</small></span><i class="sep"></i><span class="cost">${ICON.coin}${r.cost}</span></div>
        <div class="done-chips" id="done-chips">${this.doneChips(r, this.board, streak)}</div>
        <div class="mini-board" id="done-board">${this.boardRows(this.board, 3)}</div>
        <button class="btn primary big" id="sub-next">${canNext ? 'Play next park' : 'Keep tinkering'}</button>
        <div class="done-pair">
          <button class="btn soft" id="sub-share">Share my route</button>
          ${this.platform.challenge ? `<button class="btn soft" id="sub-dare">Challenge others</button>` : ''}
        </div>
        ${this.testingPark ? '' : `<button class="done-link" id="sub-make">Build your own park →</button>`}
        <p class="done-next" id="done-next">${this.untilNext()}</p>
      </div>`, 'results-ov');
    const nextEl = ov.querySelector<HTMLElement>('#done-next')!;
    const clock = window.setInterval(() => {
      if (!ov.contains(nextEl) || ov.hidden) window.clearInterval(clock);
      else nextEl.textContent = this.untilNext();
    }, 30_000);
    const tinker = () => {
      this.closeOverlay();
      this.enterBuild();
    };
    ov.querySelector('#sub-close')?.addEventListener('click', tinker);
    ov.querySelector('#sub-next')?.addEventListener('click', (e) => {
      if (!canNext || !next) return tinker();
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      b.textContent = 'Opening…';
      void this.platform.openPark!(next.id).catch((err: unknown) => {
        this.toast(err instanceof Error ? err.message : 'Could not open that park.', 'bad');
        b.disabled = false;
        b.textContent = 'Play next park';
      });
    });
    ov.querySelector('#sub-share')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      try {
        this.toast(await this.platform.share(this.shareText(r), ch.id, e), 'good', 3200);
      } catch (err) {
        this.toast(err instanceof Error ? err.message : 'Could not share.', 'bad', 3500);
      } finally {
        b.disabled = false;
      }
    });
    let dareUrl = '';
    ov.querySelector('#sub-dare')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      if (dareUrl) {
        this.platform.openUrl?.(dareUrl);
        return;
      }
      b.disabled = true;
      try {
        const out = await this.platform.challenge!(ch.id, `Beat my ${r.score}/100 on ${challengeLabel(ch)} in Coaster Club: Draw.`);
        if (out.message) this.toast(out.message, 'good', 3200);
        if (out.url && this.platform.openUrl) {
          dareUrl = out.url;
          b.textContent = 'Open my challenge';
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        this.toast(err instanceof Error ? err.message : 'Could not post the challenge.', 'bad', 3500);
      } finally {
        b.disabled = false;
      }
    });
    ov.querySelector('#sub-make')?.addEventListener('click', () => this.openEditor());
    const boardEl = ov.querySelector('#done-board')!;
    this.bindRows(boardEl);
    void this.refreshBoard()
      .then((lb) => {
        if (!ov.contains(boardEl)) return;
        ov.querySelector('#done-chips')!.innerHTML = this.doneChips(r, lb, streak);
        boardEl.innerHTML = this.boardRows(lb, 3);
        this.bindRows(boardEl);
      })
      .catch(() => undefined);
  }


  // ---------- Leaderboard & replays ----------
  private async showLeaderboard() {
    if (this.phase === 'ride' || this.phase === 'replay') return;
    const prevPhase = this.phase;
    const ov = this.overlay(`
      <div class="card board">
        <button id="board-close" data-x hidden>Back</button>
        <div class="dk"><span>${esc(challengeLabel(this.ch))}</span><i></i></div>
        <h2>Today’s best rides</h2>
        <div class="mini-board" id="board-list">${this.boardRows(this.board, 10)}</div>
        <p class="board-foot" id="board-foot"></p>
      </div>`, 'results-ov');
    ov.querySelector('#board-close')?.addEventListener('click', () => {
      this.closeOverlay();
      if (prevPhase === 'intro') this.showIntro();
      else if (prevPhase === 'results' && this.official) this.showSubmitted(this.official, this.init.streak);
      else this.enterBuild();
    });
    const list = ov.querySelector('#board-list')!;
    const foot = ov.querySelector('#board-foot')!;
    this.bindRows(list);
    const load = async () => {
      try {
        const lb = await this.refreshBoard();
        if (!ov.contains(list)) return;
        list.innerHTML = this.boardRows(lb, 10);
        foot.textContent = '';
        this.bindRows(list);
      } catch (e) {
        if (!ov.contains(list)) return;
        foot.innerHTML = `${esc(e instanceof Error ? e.message : 'Could not refresh.')} <button class="link-btn" id="board-retry">Retry</button>`;
        foot.querySelector('#board-retry')?.addEventListener('click', () => {
          foot.textContent = 'Refreshing…';
          void load();
        });
      }
    };
    await load();
  }

  private replay(code: string, user: string) {
    const pts = decodeDraw(code);
    if (!pts || !simulateDraw(this.ch, pts).ok) {
      this.toast('That design can’t be replayed.', 'bad');
      return;
    }
    this.closeOverlay();
    this.replayOf = user;
    this.scene.showHandles(false);
    this.toast(`Replaying ${this.whose(user)} ride.`, 'info', 3000);
    this.runDrawRide(pts, true);
  }

  private endReplay() {
    const user = this.replayOf;
    this.replayOf = null;
    this.scene.stopRide();
    this.onDrawChange(false);
    this.setPhase('results');
    void this.showLeaderboard();
    if (user) this.toast(`That was ${this.whose(user)} ride. Your build is untouched.`, 'info', 2600);
  }

  /** Time left until the next daily park, for a reason to come back. */
  private untilNext() {
    const ms = this.init.nextAt - Date.now();
    if (ms <= 0) return 'A new park is out';
    const h = Math.floor(ms / 3_600_000);
    const m = Math.max(1, Math.floor((ms % 3_600_000) / 60_000));
    return `New park in ${h ? `${h}h ` : ''}${m}m`;
  }

  /** “your” for the player’s own ride, “name’s” for anyone else’s. */
  private whose(user: string) {
    return user === (this.init.username ?? 'You') ? 'your' : `${user}’s`;
  }

  // ---------- Help ----------
  private showHelp() {
    if (this.phase === 'ride' || this.phase === 'replay') return;
    const prev = this.phase;
    const pic = (n: string) => `<div class="hp-img"><img src="help/${n}.webp" alt="" width="480" height="300" decoding="async"></div>`;
    const card = (img: string, title: string, text: string, n = 0) =>
      `<figure class="hp-card">${img}${n ? `<i class="hp-n">${n}</i>` : ''}<figcaption><b>${title}</b><span>${text}</span></figcaption></figure>`;
    const STEPS: [string, string, string][] = [
      ['draw', 'Draw', 'Drag from the glowing dot and come back into the station.'],
      ['height', 'Raise', 'Pick Height, then drag a dot up or down.'],
      ['orb', 'Hit every orb', 'Run the track through each orb, then press Run.'],
    ];
    const RULES: [string, string, string][] = [
      ['flyoff', 'Too tight, too fast', 'The train flies off.'],
      ['rollback', 'Higher than the lift', 'The train rolls back.'],
      ['crash', 'Low over trees or hills', 'The train crashes.'],
    ];
    const HZ: Record<HazardKind, string> = { rockfall: 'Pass it fast.', gust: 'Keep the track on the ground.', worn: 'Pass it slowly.', chasm: 'Raise the track over it.' };
    const canDemo = (prev === 'intro' || prev === 'build' || prev === 'results') && !this.testingPark;
    const ov = this.overlay(`
      <div class="card help">
        <div class="kicker">How to play</div>
        <h2>Draw a coaster. Hit every orb.</h2>
        <div class="hp-grid hp-3">${STEPS.map(([k, t, d], i) => card(pic(k), t, d, i + 1)).join('')}</div>
        <h3 class="hp-sec">Real physics <span>Break a rule and the train crashes</span></h3>
        <div class="hp-grid hp-3">${RULES.map(([k, t, d]) => card(pic(k), t, d)).join('')}</div>
        <h3 class="hp-sec">Hazards</h3>
        <div class="hp-grid hp-4">${(Object.keys(HAZARDS) as HazardKind[]).map((k) => card(pic(k), HAZARDS[k].name, HZ[k])).join('')}</div>
        <div class="hp-btns">
          ${canDemo ? `<button class="btn ghost" id="help-demo">${ICON.play} Play demo</button>` : ''}
          <button class="btn primary" id="help-close" data-x="keep">Got it</button>
        </div>
      </div>`, 'results-ov');
    ov.querySelector('#help-close')?.addEventListener('click', () => {
      this.closeOverlay();
      if (prev === 'intro') this.showIntro();
      else if (prev === 'results' && this.lastRes?.ok) this.showResults(this.lastRes);
      else this.enterBuild();
    });
    ov.querySelector('#help-demo')?.addEventListener('click', () => void this.playDemo(prev));
  }

  // ---------- Demo: a glowing finger plays every tool on another park ----------
  private demoOn = false;
  private demoEnd: (() => void) | null = null;

  private async playDemo(prev: Phase) {
    if (this.demoOn) return;
    // Another park than today's, so the demo never shows today's answer.
    const pref = ['hilltop-picnic', 'willow-bend', 'river-run', 'bridge-festival'];
    const park = pref.map((id) => CHALLENGES.find((c) => c.id === id)).find((c) => c && c.id !== this.dayCh.id && c.drawWitness);
    const W = park?.drawWitness ? decodeDraw(park.drawWitness) : null;
    if (!park || !W || W.length < 4) return;
    const saved = { ch: this.ch, pts: this.pts, loose: this.loose, undo: this.undoStack, redo: this.redoStack, tool: this.tool };
    this.demoOn = true;
    this.closeOverlay();
    const app = this.root.querySelector<HTMLElement>('.app')!;
    app.classList.add('demo-on');
    const layer = h(
      'div',
      { class: 'demo' },
      `<div class="demo-cap" role="status" aria-live="polite"><b class="demo-n"></b><span class="demo-t"></span><button class="demo-x" type="button">${ICON.close}<span>Exit</span></button></div><i class="demo-finger"></i>`,
    );
    app.appendChild(layer);
    const STEPS = 7;
    const capN = layer.querySelector<HTMLElement>('.demo-n')!;
    const capT = layer.querySelector<HTMLElement>('.demo-t')!;
    const cap = (n: number, t: string) => {
      capN.textContent = `${n}/${STEPS}`;
      capT.innerHTML = t;
    };
    const finger = layer.querySelector<HTMLElement>('.demo-finger')!;
    let fx = app.clientWidth / 2;
    let fy = app.clientHeight * 0.6;
    const place = () => {
      finger.style.left = `${fx}px`;
      finger.style.top = `${fy}px`;
    };
    place();
    layer.querySelector('.demo-x')!.addEventListener('click', () => {
      this.demoOn = false;
      const f = this.demoEnd;
      this.demoEnd = null;
      f?.();
    });
    const alive = () => {
      if (!this.demoOn) throw new Error('demo stopped');
    };
    const wait = (ms: number) => new Promise<void>((res) => setTimeout(res, ms)).then(alive);
    const frame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
    /** Client position of a track point. */
    const scr = (p: DrawPoint) => {
      const s = this.scene.drawToScreen(p);
      const st = this.els.stage!.getBoundingClientRect();
      return { x: s.x + st.left, y: s.y + st.top };
    };
    /** Glide the finger to a client position; `each` sees every client position on the way. */
    const move = async (to: { x: number; y: number }, ms: number, each?: (cx: number, cy: number) => void) => {
      const r = app.getBoundingClientRect();
      const x0 = fx;
      const y0 = fy;
      const x1 = to.x - r.left;
      const y1 = to.y - r.top;
      const t0 = performance.now();
      for (;;) {
        alive();
        const u = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        fx = x0 + (x1 - x0) * e;
        fy = y0 + (y1 - y0) * e;
        place();
        each?.(fx + r.left, fy + r.top);
        if (u >= 1) break;
        await frame();
      }
    };
    const press = (on: boolean) => finger.classList.toggle('down', on);
    const tap = async () => {
      press(true);
      await wait(170);
      press(false);
    };
    const pick = async (t: Tool) => {
      const b = this.els.tools!.querySelector<HTMLElement>(`[data-tool="${t}"]`)!.getBoundingClientRect();
      await move({ x: b.left + b.width / 2, y: b.top + b.height / 2 }, 650);
      await tap();
      this.setTool(t);
      this.audio.click(1.5);
      await wait(300);
    };
    const body = W.slice(0, -1);
    const entry = stationEntry(park);
    try {
      this.setPhase('build');
      this.swapChallenge(park, []);
      this.scene.stopRide();
      this.scene.setBuildMode(true);
      this.scene.showHandles(true);
      this.scene.resetView(true);
      cap(1, 'Watch the glowing finger. It shows every tool.');
      await wait(1400);

      // 1. Draw
      cap(1, '<b>Draw</b>: drag from the glowing dot, around the park, back into the station.');
      await pick('draw');
      await move(scr(stationExit(park)), 700);
      press(true);
      for (const p of body) {
        const g = { x: p.x, z: p.z, h: 0 };
        await move(scr(g), 480);
        this.pts.push(g);
        this.audio.click(1.4);
        this.onDrawChange();
      }
      await move(scr(entry), 520);
      this.pts.push({ ...entry });
      this.audio.chime();
      this.onDrawChange();
      press(false);
      await wait(900);

      // 2. Height
      cap(2, '<b>Height</b>: drag a dot up or down. Lift the track into the orbs.');
      await pick('lift');
      const order = body.map((_, i) => i).filter((i) => W[i]!.h > 0).sort((a, b) => W[b]!.h - W[a]!.h);
      for (const [j, i] of order.entries()) {
        await move(scr(this.pts[i]!), j ? 380 : 650);
        press(true);
        this.sel = i;
        const steps = Math.round(W[i]!.h / 0.25);
        for (let k = 1; k <= steps; k++) {
          this.pts[i] = { ...this.pts[i]!, h: k * 0.25 };
          this.onDrawChange();
          this.audio.click(1 + k * 0.04);
          await move(scr(this.pts[i]!), j ? 60 : 120);
        }
        press(false);
        await wait(120);
      }
      this.sel = -1;
      this.onDrawChange();
      await wait(800);

      // 3. Tilt
      cap(3, '<b>Tilt</b>: drag a dot sideways to lean the track into a turn. Tap it again for auto.');
      await pick('tilt');
      const ti = Math.min(body.length - 1, Math.max(1, Math.floor(body.length / 2)));
      const tp = scr(this.pts[ti]!);
      await move(tp, 650);
      press(true);
      this.sel = ti;
      for (const b of [15, 30, 45]) {
        this.pts[ti] = { ...this.pts[ti]!, b };
        this.onDrawChange();
        this.audio.click(1.2);
        await move({ x: tp.x + b * 1.3, y: tp.y }, 320);
      }
      press(false);
      await wait(800);
      await move(tp, 380);
      await tap();
      const flat = { ...this.pts[ti]! };
      delete flat.b;
      this.pts[ti] = flat;
      this.sel = -1;
      this.onDrawChange();
      await wait(800);

      // 4. Erase
      const shaped = this.pts.map((p) => ({ ...p }));
      cap(4, '<b>Erase</b>: tap the track to cut out one block.');
      await pick('erase');
      const ep = scr(this.pts[ti]!);
      await move(ep, 650);
      press(true);
      this.eraseAt(ep.x, ep.y);
      await wait(220);
      press(false);
      await wait(1100);

      // 5. Join it again
      const target = this.loose[0]?.[0];
      if (target) {
        cap(5, 'Then <b>draw</b> from the cut end into the <b>green dot</b>. The track joins up.');
        await pick('draw');
        await move(scr(this.endPoint()), 650);
        press(true);
        let joined = false;
        await move(scr(target), 1100, (cx, cy) => {
          if (!joined && this.extendDraw(cx, cy)) joined = true;
        });
        press(false);
        await wait(800);
      }
      this.pts = shaped;
      this.loose = [];
      this.onDrawChange();
      await wait(400);

      // 6. Move the map
      cap(6, '<b>Move</b>: drag to slide the map. Pinch or scroll to zoom.');
      await pick('move');
      const st = this.els.stage!.getBoundingClientRect();
      const c0 = { x: st.left + st.width * 0.5, y: st.top + st.height * 0.45 };
      await move(c0, 550);
      press(true);
      let fx0 = c0.x;
      let fy0 = c0.y;
      const pan = (cx: number, cy: number) => {
        const a = this.scene.pickDraw(fx0, fy0, 0);
        const b = this.scene.pickDraw(cx, cy, 0);
        fx0 = cx;
        fy0 = cy;
        if (!a || !b) return;
        const wa = toWorld(this.ch, { x: a.x, z: a.z, h: 0 });
        const wb = toWorld(this.ch, { x: b.x, z: b.z, h: 0 });
        const off = new THREE.Vector3(wa.x - wb.x, 0, wa.z - wb.z);
        this.scene.ortho.position.add(off);
        this.scene.controls.target.add(off);
        this.scene.controls.update();
      };
      await move({ x: c0.x - Math.min(120, st.width * 0.25), y: c0.y + 50 }, 1000, pan);
      await move({ x: c0.x + 40, y: c0.y - 20 }, 900, pan);
      press(false);
      await wait(500);
      this.scene.resetView();
      await wait(900);

      // 7. Run
      cap(7, '<b>Run</b>: real physics rides your track. Hit every orb and keep the riders happy.');
      const rb = this.els['btn-test']!.getBoundingClientRect();
      await move({ x: rb.left + rb.width / 2, y: rb.top + rb.height / 2 }, 700);
      await tap();
      finger.hidden = true;
      await new Promise<void>((res) => {
        this.demoEnd = res;
        this.runDrawRide(this.pts, false);
      });
      alive();
      this.scene.stopRide();
      cap(7, '<b>Your turn!</b> Draw today’s ride.');
      await wait(1600);
    } catch {
      /* Exit pressed: fall through and restore. */
    } finally {
      this.demoOn = false;
      this.demoEnd = null;
      layer.remove();
      app.classList.remove('demo-on');
      this.scene.stopRide();
      this.setPhase('build');
      this.swapChallenge(saved.ch, saved.pts);
      this.loose = saved.loose;
      this.undoStack = saved.undo;
      this.redoStack = saved.redo;
      this.setTool(saved.tool);
      this.scene.resetView(true);
      if (prev === 'intro') {
        this.onDrawChange(false);
        this.showIntro();
      } else this.enterBuild();
    }
  }
}
