import './splash.css';
import { requestExpandedMode } from '@devvit/web/client';
import type { InitResponse } from '../shared/api';
import { challengeLabel } from '../shared/core/challenges';
import { portraitSVG } from './game/portrait';

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

$('start-button').addEventListener('click', (e) => requestExpandedMode(e, 'game'));

// Background ride clip: plays muted on loop; the poster frame stays for reduced motion.
const ride = $('ride') as HTMLVideoElement;
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  ride.addEventListener('playing', () => ride.classList.add('on'), { once: true });
  void ride.play().catch(() => {});
}

async function load() {
  try {
    const res = await fetch('/api/init');
    if (!res.ok) return;
    const d = (await res.json()) as InitResponse;
    const ch = d.challenge;
    const date = new Date(`${d.dateUTC}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    $('kicker').textContent = `Daily puzzle · ${date}`;
    $('title').textContent = challengeLabel(ch);
    $('riders').innerHTML = ch.riders
      .map((r) => `<div class="r">${portraitSVG(r.look, 'neutral', 44)}<span>${esc(r.name)}</span></div>`)
      .join('');
    if (d.official) $('start-button').textContent = 'See your ride';
  } catch {
    /* keep the static splash */
  }
}

void load();
