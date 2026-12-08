// Level maker: paint terrain and hazards, place viewpoints and the station,
// pick riders, budget and mood. The App owns the scene and the play-test.
import type { Challenge, Rider } from '../../shared/core/types';
import { RIDER_POOL } from '../../shared/core/riders';
import { CUSTOM_LIMITS, cleanName } from '../../shared/core/custom';
import { HAZARDS, type HazardKind } from '../../shared/core/engine';
import { glyphURL } from './hazards';
import { portraitSVG } from './portrait';
import { ICON } from './icons';
import { renderBlocks, type BlockKind } from './thumbs';

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Brush = '.' | '~' | '=' | '^' | '#' | 't' | '!' | 'g' | 'w' | 'v' | 'eye' | 'station' | 'orb' | 'erase';

const TERRAIN: { b: Brush; name: string; color: string }[] = [
  { b: '.', name: 'Grass', color: '#7fa65a' },
  { b: '~', name: 'Water', color: '#2f7f8c' },
  { b: '=', name: 'Bridge', color: '#c9a36a' },
  { b: '^', name: 'Hill', color: '#5f8a45' },
  { b: '#', name: 'Rocks', color: '#8c8478' },
  { b: 't', name: 'Tree', color: '#2f6a3a' },
];
const HAZARD_BRUSH: { b: Brush; kind: HazardKind }[] = [
  { b: '!', kind: 'rockfall' },
  { b: 'g', kind: 'gust' },
  { b: 'w', kind: 'worn' },
  { b: 'v', kind: 'chasm' },
];
const MOODS: Challenge['mood'][] = ['day', 'golden', 'sunset', 'festival', 'night'];
const MOOD_NAME: Record<Challenge['mood'], string> = { day: 'Day', golden: 'Golden hour', sunset: 'Sunset', festival: 'Festival', night: 'Night' };

export type EditorCallbacks = {
  change(ch: Challenge): void;
  test(ch: Challenge): void;
  exit(): void;
  toast(msg: string, kind?: 'info' | 'bad' | 'good'): void;
};

export class ParkEditor {
  brush: Brush = 'orb';
  /** Height for new orbs, in levels (0 = at the ground). */
  orbH = 1.5;
  /** Phones: park settings fold away so the panel leaves room for the map. */
  more = false;

  constructor(
    private host: HTMLElement,
    public ch: Challenge,
    private cb: EditorCallbacks,
  ) {
    this.render();
  }

  private set(next: Partial<Challenge>) {
    this.ch = { ...this.ch, ...next };
    this.cb.change(this.ch);
    this.render();
  }

  /** Apply the current brush to a cell. Returns true if anything changed. */
  paint(x: number, y: number): boolean {
    const ch = this.ch;
    const { width, height } = ch.terrain;
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const isStation = ch.station.x === x && ch.station.y === y;
    if (this.brush === 'station') {
      if (x < 1 || x > width - 2) {
        this.cb.toast('The station needs a free cell on each side.', 'bad');
        return false;
      }
      const rows = ch.terrain.rows.map((r, j) => (j === y ? r.slice(0, x) + '.' + r.slice(x + 1) : r));
      this.set({ station: { x, y }, terrain: { ...ch.terrain, rows } });
      return true;
    }
    if (this.brush === 'erase') {
      const orbs = (ch.orbs ?? []).filter((o) => !(Math.round(o.x) === x && Math.round(o.z) === y));
      const vistas = ch.vistas.filter((v) => !(v.x === x && v.y === y));
      const row = ch.terrain.rows[y]!;
      if (orbs.length === (ch.orbs ?? []).length && vistas.length === ch.vistas.length && row[x] === '.') return false;
      const rows = ch.terrain.rows.map((r, j) => (j === y ? r.slice(0, x) + '.' + r.slice(x + 1) : r));
      this.set({ orbs, vistas, terrain: { ...ch.terrain, rows } });
      return true;
    }
    if (this.brush === 'orb') {
      const orbs = ch.orbs ?? [];
      const has = orbs.some((o) => o.x === x && o.z === y);
      if (!has && orbs.length >= 6) {
        this.cb.toast('Up to 6 orbs.', 'bad');
        return false;
      }
      if (!has && isStation) {
        this.cb.toast('Orbs can’t sit in the station.', 'bad');
        return false;
      }
      this.set({ orbs: has ? orbs.filter((o) => !(o.x === x && o.z === y)) : [...orbs, { x, z: y, h: this.orbH }] });
      return true;
    }
    if (this.brush === 'eye') {
      const has = ch.vistas.some((v) => v.x === x && v.y === y);
      if (!has && ch.vistas.length >= 4) {
        this.cb.toast('Up to 4 viewpoints.', 'bad');
        return false;
      }
      this.set({ vistas: has ? ch.vistas.filter((v) => !(v.x === x && v.y === y)) : [...ch.vistas, { x, y }] });
      return true;
    }
    if (isStation) {
      this.cb.toast('That is the station. Use the Station tool to move it.', 'bad');
      return false;
    }
    const row = ch.terrain.rows[y]!;
    const b = row[x] === this.brush ? '.' : this.brush; // tap again to clear
    const rows = ch.terrain.rows.map((r, j) => (j === y ? r.slice(0, x) + b + r.slice(x + 1) : r));
    this.set({ terrain: { ...ch.terrain, rows } });
    return true;
  }

  private resize(dw: number, dh: number) {
    const ch = this.ch;
    const L = CUSTOM_LIMITS;
    const w = Math.max(L.minW, Math.min(L.maxW, ch.terrain.width + dw));
    const h = Math.max(L.minH, Math.min(L.maxH, ch.terrain.height + dh));
    if (w === ch.terrain.width && h === ch.terrain.height) return;
    const rows: string[] = [];
    for (let y = 0; y < h; y++) {
      const src = ch.terrain.rows[y] ?? '';
      rows.push((src + '.'.repeat(w)).slice(0, w));
    }
    const station = { x: Math.min(ch.station.x, w - 2), y: Math.min(ch.station.y, h - 1) };
    const r = rows[station.y]!;
    rows[station.y] = r.slice(0, station.x) + '.' + r.slice(station.x + 1);
    this.set({ terrain: { width: w, height: h, rows }, station, vistas: ch.vistas.filter((v) => v.x < w && v.y < h) });
  }

  private cycleRider(slot: number) {
    const used = new Set(this.ch.riders.map((r) => r.id));
    const cur = this.ch.riders[slot]!;
    const pool = RIDER_POOL;
    let i = pool.findIndex((r) => r.id === cur.id);
    let next: Rider = cur;
    for (let k = 0; k < pool.length; k++) {
      i = (i + 1) % pool.length;
      if (!used.has(pool[i]!.id)) {
        next = pool[i]!;
        break;
      }
    }
    const riders = this.ch.riders.slice();
    riders[slot] = next;
    this.set({ riders });
  }

  render() {
    const ch = this.ch;
    const chip = (b: Brush, inner: string, label: string, title: string) =>
      `<button class="ed-brush${this.brush === b ? ' on' : ''}" data-b="${b}" title="${title}" aria-pressed="${this.brush === b}">${inner}<span>${label}</span></button>`;
    const blocks = renderBlocks(ch.biome === 'canyon' ? 'canyon' : 'park');
    const terrain = TERRAIN.map((t) => {
      const src = blocks[t.b as BlockKind];
      return chip(t.b, src ? `<img class="ed-block" src="${src}" alt="">` : `<i style="background:${t.color}"></i>`, t.name, t.name);
    }).join('');
    const hazards = HAZARD_BRUSH.map((h) => chip(h.b, `<img src="${glyphURL(h.kind)}" alt="">`, HAZARDS[h.kind].name, HAZARDS[h.kind].rule)).join('');
    const tools =
      chip('orb', `<i class="ed-orb"></i>`, 'Orb', 'Tap to add or remove a checkpoint orb') +
      chip('eye', `<i class="ed-eye">${ICON.eye}</i>`, 'Viewpoint', 'Tap to add or remove a viewpoint') +
      chip('station', `<i class="ed-st"></i>`, 'Station', 'Tap to move the station');
    const eraser = chip('erase', `<i class="ed-erase">${ICON.eraser}</i>`, 'Erase', 'Tap a cell to clear it back to grass');
    this.host.innerHTML = `
      <div class="ed">
        <div class="ed-row ed-head">
          <input class="ed-name" maxlength="24" value="${attr(ch.name)}" aria-label="Park name">
          <div class="ed-actions">
            <button class="btn ghost" data-act="exit">Exit</button>
            <button class="btn primary" data-act="test">Test &amp; publish</button>
          </div>
        </div>
        <div class="ed-row ed-brushes" role="toolbar" aria-label="Brushes">
          <div class="ed-group"><span class="ed-label">Tools</span><div class="ed-tiles">${eraser}${tools}</div></div>
          <div class="ed-group"><span class="ed-label">Ground</span><div class="ed-tiles">${terrain}</div></div>
          <div class="ed-group"><span class="ed-label">Hazards</span><div class="ed-tiles">${hazards}</div></div>
        </div>
        <button class="ed-more" data-act="more" aria-expanded="${this.more}">${this.more ? 'Hide park settings' : 'Park settings: size, orb height, light, riders'}</button>
        <div class="ed-row ed-settings${this.more ? ' open' : ''}">
          <div class="ed-set"><span>Width</span><button data-act="w-" aria-label="Narrower">−</button><b>${ch.terrain.width}</b><button data-act="w+" aria-label="Wider">+</button></div>
          <div class="ed-set"><span>Depth</span><button data-act="h-" aria-label="Shallower">−</button><b>${ch.terrain.height}</b><button data-act="h+" aria-label="Deeper">+</button></div>
          <div class="ed-set"><span>Orb height</span><button data-act="o-" aria-label="Lower">−</button><b>${this.orbH}</b><button data-act="o+" aria-label="Higher">+</button></div>
          <div class="ed-set"><span>Light</span><button data-act="mood">${MOOD_NAME[ch.mood]}</button></div>
          <div class="ed-set"><span>Land</span><button data-act="biome">${ch.biome === 'canyon' ? 'Canyon' : 'Park'}</button></div>
          <div class="ed-set ed-riders"><span>Riders</span>${ch.riders.map((r, i) => `<button class="ed-rider" data-rider="${i}" title="${r.name}, ${r.trait}: tap to change">${portraitSVG(r.look, 'happy', 30)}<small>${r.name}</small></button>`).join('')}</div>
        </div>
      </div>`;
    this.host.querySelectorAll<HTMLButtonElement>('.ed-brush').forEach((b) =>
      b.addEventListener('click', () => {
        this.brush = b.dataset.b as Brush;
        this.render();
      }),
    );
    this.host.querySelectorAll<HTMLButtonElement>('.ed-rider').forEach((b) => b.addEventListener('click', () => this.cycleRider(Number(b.dataset.rider))));
    const name = this.host.querySelector<HTMLInputElement>('.ed-name')!;
    name.addEventListener('change', () => {
      this.ch = { ...this.ch, name: cleanName(name.value) };
      name.value = this.ch.name;
    });
    this.host.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = b.dataset.act;
        if (a === 'more') {
          this.more = !this.more;
          this.render();
        } else if (a === 'exit') this.cb.exit();
        else if (a === 'test') {
          if (!(this.ch.orbs ?? []).length) this.cb.toast('Add at least one orb first.', 'bad');
          else this.cb.test({ ...this.ch, name: cleanName(name.value) });
        } else if (a === 'o-' || a === 'o+') {
          this.orbH = Math.max(0, Math.min(4, this.orbH + (a === 'o+' ? 0.5 : -0.5)));
          this.render();
        }
        else if (a === 'w-') this.resize(-1, 0);
        else if (a === 'w+') this.resize(1, 0);
        else if (a === 'h-') this.resize(0, -1);
        else if (a === 'h+') this.resize(0, 1);
        else if (a === 'mood') this.set({ mood: MOODS[(MOODS.indexOf(ch.mood) + 1) % MOODS.length]! });
        else if (a === 'biome') this.set({ biome: ch.biome === 'canyon' ? 'park' : 'canyon' });
      }),
    );
  }
}
