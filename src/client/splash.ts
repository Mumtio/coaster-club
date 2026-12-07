import './splash.css';
import { requestExpandedMode } from '@devvit/web/client';
import type { InitResponse } from '../shared/api';
import { challengeLabel } from '../shared/core/challenges';
import { portraitSVG } from './game/portrait';

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

$('start-button').addEventListener('click', (e) => requestExpandedMode(e, 'game'));

async function load() {
  try {
    const res = await fetch('/api/init');
    if (!res.ok) return;
    const d = (await res.json()) as InitResponse;
    const ch = d.challenge;
    const date = new Date(`${d.dateUTC}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    $('kicker').textContent = `Daily coaster puzzle · ${date}`;
    $('title').textContent = challengeLabel(ch);
    $('sub').textContent = `${ch.tagline} Budget ${ch.budget} coins.`;
    $('riders').innerHTML = ch.riders
      .map((r) => `<div class="r">${portraitSVG(r.look, 'neutral', 40)}<div><b>${esc(r.name)}</b><span>${esc(r.trait)}</span></div></div>`)
      .join('');
    const top = d.leaderboard[0];
    const bits = [
      d.players ? `${d.players} builder${d.players === 1 ? '' : 's'} today` : 'Be the first builder today',
      top ? `top score ${top.score}` : '',
      d.official ? `your ride ${d.official.score}${d.official.rank ? ` (#${d.official.rank})` : ''}` : '',
      d.streak ? `🔥 ${d.streak}-day streak` : '',
    ].filter(Boolean);
    $('meta').textContent = bits.join(' · ');
    if (d.official) $('start-button').textContent = 'See your ride & leaderboard';
  } catch {
    /* keep the static splash */
  }
}

void load();
