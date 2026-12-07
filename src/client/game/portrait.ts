// Original rider portraits drawn as inline SVG from each rider's look.
import type { RiderLook } from '../../shared/core/types';
import type { Mood } from './reactions';

export function portraitSVG(look: RiderLook, mood: Mood = 'neutral', size = 56): string {
  const eyes =
    mood === 'happy'
      ? `<path d="M22 31 q4 -5 8 0 M34 31 q4 -5 8 0" stroke="#1d1410" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
      : mood === 'nervous'
        ? `<circle cx="26" cy="30" r="2.8" fill="#1d1410"/><circle cx="38" cy="30" r="2.8" fill="#1d1410"/><path d="M21 24 l7 2 M43 24 l-7 2" stroke="#1d1410" stroke-width="2" stroke-linecap="round"/>`
        : `<circle cx="26" cy="30" r="2.4" fill="#1d1410"/><circle cx="38" cy="30" r="2.4" fill="#1d1410"/>`;
  const mouth =
    mood === 'happy'
      ? `<path d="M25 38 q7 8 14 0 z" fill="#5a1f17"/>`
      : mood === 'nervous'
        ? `<ellipse cx="32" cy="41" rx="3.2" ry="4" fill="#5a1f17"/>`
        : `<path d="M27 40 h10" stroke="#3a1712" stroke-width="2.4" stroke-linecap="round"/>`;
  const glasses = look.glasses
    ? `<g fill="none" stroke="#1d1d1d" stroke-width="1.8"><circle cx="26" cy="30" r="5.4"/><circle cx="38" cy="30" r="5.4"/><path d="M31.4 30 h1.2"/></g>`
    : '';
  const h = look.hair;
  const hair: Record<RiderLook['hairStyle'], string> = {
    curly: `<g fill="${h}">${[14, 20, 27, 34, 41, 48, 50, 14]
      .map((x, i) => `<circle cx="${x}" cy="${i < 6 ? 16 + (i % 2) * 3 : 26}" r="7.5"/>`)
      .join('')}</g>`,
    bun: `<g fill="${h}"><circle cx="32" cy="9" r="7"/><path d="M14 28 q0 -16 18 -16 q18 0 18 16 q-4 -9 -18 -9 q-14 0 -18 9z"/></g>`,
    short: `<path fill="${h}" d="M14 27 q0 -15 18 -15 q18 0 18 15 q-3 -7 -9 -8 q-8 4 -18 0 q-6 2 -9 8z"/>`,
    long: `<path fill="${h}" d="M12 52 q-2 -24 4 -32 q6 -9 16 -9 q10 0 16 9 q6 8 4 32 l-6 0 q2 -14 -2 -24 q-12 2 -24 0 q-4 10 -2 24z"/>`,
    cap: `<g><path fill="${h}" d="M15 28 q2 -6 6 -8 h22 q4 2 6 8z"/><path fill="currentColor" d="M14 22 q0 -12 18 -12 q18 0 18 12z"/><rect x="30" y="19" width="24" height="4" rx="2" fill="currentColor"/></g>`,
    bob: `<path fill="${h}" d="M12 40 q-2 -28 20 -28 q22 0 20 28 l-5 0 q1 -12 -3 -18 q-12 4 -24 0 q-4 6 -3 18z"/>`,
    afro: `<path fill="${h}" d="M16 26 q2 -12 16 -12 q14 0 16 12 q-6 -6 -16 -6 q-10 0 -16 6z"/>`,
    beanie: `<g><path fill="currentColor" d="M15 25 q0 -17 17 -17 q17 0 17 17z"/><rect x="14" y="21" width="36" height="7" rx="3" fill="currentColor" opacity=".8"/><circle cx="32" cy="7" r="4.5" fill="#f5efe3"/></g>`,
    mohawk: `<g fill="${h}"><path d="M27 20 q5 -18 10 0 z"/><path d="M17 25 q2 -8 10 -10 l0 4 q-6 1 -10 6z" opacity=".55"/><path d="M47 25 q-2 -8 -10 -10 l0 4 q6 1 10 6z" opacity=".55"/></g>`,
    braids: `<path fill="${h}" d="M14 27 q0 -15 18 -15 q18 0 18 15 q-3 -8 -18 -8 q-15 0 -18 8z"/>`,
    bald: `<path d="M22 18 q6 -4 12 -3" stroke="rgba(255,255,255,.45)" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
  };
  // Hair that sits behind the head.
  const back: Partial<Record<RiderLook['hairStyle'], string>> = {
    afro: `<g fill="${h}"><circle cx="32" cy="24" r="19"/><circle cx="15" cy="32" r="8"/><circle cx="49" cy="32" r="8"/></g>`,
    braids: `<g fill="${h}"><rect x="11" y="26" width="7" height="26" rx="3.5"/><rect x="46" y="26" width="7" height="26" rx="3.5"/></g>`,
  };
  const beard = look.beard ? `<path fill="${h}" d="M17 34 q1 16 15 17 q14 -1 15 -17 q-3 7 -8 8 q-7 -3 -14 0 q-5 -1 -8 -8z"/>` : '';
  return `<svg viewBox="0 0 64 64" width="${size}" height="${size}" style="color:${look.shirt}" aria-hidden="true">
    <circle cx="32" cy="32" r="31" fill="#efe6d4"/>
    <path d="M10 64 q2 -14 22 -14 q20 0 22 14z" fill="${look.shirt}"/>
    <rect x="28" y="42" width="8" height="8" fill="${look.skin}"/>
    ${back[look.hairStyle] ?? ''}
    <ellipse cx="32" cy="31" rx="15" ry="16" fill="${look.skin}"/>
    ${hair[look.hairStyle]}
    ${beard}${eyes}${glasses}${mouth}
    <circle cx="21" cy="37" r="3" fill="rgba(220,90,80,0.22)"/><circle cx="43" cy="37" r="3" fill="rgba(220,90,80,0.22)"/>
  </svg>`;
}
