// Pinned start-here post: today's park, popular parks, every park, make a park.
import './hub.css';
import { navigateTo, requestExpandedMode } from '@devvit/web/client';
import type { ParksResponse } from '../shared/api';
import { DRAW_CHALLENGES as CHALLENGES, challengeForDay, dayNumberFor } from '../shared/core/challenges';
import type { Challenge } from '../shared/core/types';
import { portraitSVG } from './game/portrait';
import { LS_INTENT } from './intent';
import { openPost } from './platform/reddit';

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const num = (n: number) => `#${String(n).padStart(3, '0')}`;

const today = challengeForDay(dayNumberFor(Date.now()));
const todayBase = today.id.replace(/-r\d+$/, '');
let players: Record<string, number> = {};

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(msg: string) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/** Go to a park's own post; today's park opens the daily post. */
let busy = false;
async function open(body: { challengeId?: string; today?: boolean }, btn?: HTMLElement) {
  if (busy) return;
  busy = true;
  btn?.classList.add('busy');
  try {
    navigateTo(await openPost(body));
  } catch (e) {
    toast(e instanceof Error ? e.message : 'Could not open that park.');
  } finally {
    busy = false;
    btn?.classList.remove('busy');
  }
}

/**
 * Phones can't scroll or do much inside a feed card: every button there opens
 * the full game first, and the game then does what was tapped.
 */
const phone = matchMedia('(pointer: coarse)').matches;

/** Open the full game on this post, then run what was tapped there. */
type Intent = { k: 'create' | 'help' | 'parks' | 'park'; id?: string };
function openGame(e: MouseEvent, it: Intent) {
  try {
    localStorage.setItem(LS_INTENT, JSON.stringify({ ...it, t: Date.now() }));
  } catch {
    /* ignore */
  }
  requestExpandedMode(e, 'game');
}

const faces = (ch: Challenge, size: number) => ch.riders.map((r) => portraitSVG(r.look, 'neutral', size)).join('');
const tone = (ch: Challenge) => (ch.biome === 'canyon' ? 'canyon' : ch.mood);

function renderToday() {
  $('today-num').textContent = num(today.number);
  $('today-name').textContent = today.name;
  $('today-riders').innerHTML = faces(today, 34);
}

function renderPicks() {
  const ranked = [...CHALLENGES]
    .filter((c) => c.id !== todayBase)
    .sort((a, b) => (players[b.id] ?? 0) - (players[a.id] ?? 0) || a.number - b.number)
    .slice(0, 3);
  $('picks').innerHTML = ranked
    .map(
      (c) => `<button class="pick" data-id="${esc(c.id)}">
        <span class="swatch ${tone(c)}"></span>
        <span class="pick-txt"><b>${esc(c.name)}</b><small>${players[c.id] ? `${players[c.id]} played` : num(c.number)}</small></span>
        <span class="faces sm">${faces(c, 24)}</span>
      </button>`,
    )
    .join('');
  $('picks').querySelectorAll<HTMLElement>('.pick').forEach((b) =>
    b.addEventListener('click', (e) => (phone ? openGame(e, { k: 'park', id: b.dataset.id ?? '' }) : void open({ challengeId: b.dataset.id ?? '' }, b))),
  );
}

function renderGrid() {
  $('grid').innerHTML = CHALLENGES.map((c) => {
    const isToday = c.id === todayBase;
    return `<button class="pk${isToday ? ' today' : ''}" data-id="${esc(c.id)}">
      <span class="swatch ${tone(c)}"></span>
      <span class="pk-num">${num(c.number)}${isToday ? ' · Today' : ''}</span>
      <b>${esc(c.name)}</b>
      <span class="faces sm">${faces(c, 24)}</span>
    </button>`;
  }).join('');
  $('grid').querySelectorAll<HTMLElement>('.pk').forEach((b) =>
    b.addEventListener('click', () => void open(b.dataset.id === todayBase ? { today: true } : { challengeId: b.dataset.id ?? '' }, b)),
  );
}

function show(view: 'home' | 'all') {
  $('home').hidden = view !== 'home';
  $('all').hidden = view !== 'all';
}

$('play-today').addEventListener('click', (e) => (phone ? openGame(e, { k: 'park', id: todayBase }) : void open({ today: true }, e.currentTarget as HTMLElement)));
$('go-all').addEventListener('click', (e) => (phone ? openGame(e, { k: 'parks' }) : show('all')));
$('all-close').addEventListener('click', () => show('home'));
$('go-random').addEventListener('click', (e) => {
  const pool = CHALLENGES.filter((c) => c.id !== todayBase);
  const pick = pool[Math.floor(Math.random() * pool.length)]!;
  if (phone) openGame(e, { k: 'park', id: pick.id });
  else void open({ challengeId: pick.id }, e.currentTarget as HTMLElement);
});
$('go-make').addEventListener('click', (e) => openGame(e, { k: 'create' }));
$('go-help').addEventListener('click', (e) => openGame(e, { k: 'help' }));

renderToday();
renderPicks();
renderGrid();

void (async () => {
  try {
    const res = await fetch('/api/parks');
    if (!res.ok) return;
    const d = (await res.json()) as ParksResponse;
    players = Object.fromEntries(Object.entries(d.posts).map(([k, v]) => [k, v.players]));
    renderPicks();
  } catch {
    /* keep the plain list */
  }
})();
