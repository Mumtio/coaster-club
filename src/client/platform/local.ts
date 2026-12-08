// Standalone web host: the original Coaster Club release.
// Daily challenge by UTC date, drafts/results/streak in localStorage.
import { decodePark } from '../../shared/core/custom';
import { challengeForDay, dayNumberFor, publicChallenge, utcDateString, challengeById, DRAW_CHALLENGES as CHALLENGES } from '../../shared/core/challenges';
import { decodeDraw } from '../../shared/core/draw';
import { simulateDraw } from '../../shared/core/drawSim';
import type { InitResponse, LeaderEntry, OfficialResult } from '../../shared/api';
import type { Platform } from './types';

const LS = 'coasterclubdraw:v1:';
const get = <T>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(LS + k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const set = (k: string, v: unknown) => {
  try {
    localStorage.setItem(LS + k, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
};

const DAY = 86_400_000;

function toEntry(r: OfficialResult, user: string): LeaderEntry {
  return { rank: 1, user, score: r.score, minRider: r.minRider, cost: r.cost, riderScores: r.riderScores, route: r.route };
}

export function createLocalPlatform(): Platform {
  const now = Date.now();
  // ?day=N replays an earlier puzzle (never a future one).
  const asked = Number(new URLSearchParams(location.search).get('day'));
  const today = dayNumberFor(now);
  const day = Number.isInteger(asked) && asked >= 1 && asked <= Math.max(today, CHALLENGES.length) ? asked : today;
  // ?park=CODE plays a player-made park (validated: it must be solvable).
  const parkCode = new URLSearchParams(location.search).get('park');
  const custom = parkCode ? decodePark(parkCode) : null;
  const byId = (id: string) => challengeById(id) ?? (custom && custom.id === id ? custom : null);
  // ?p=ID plays any park from the list (the web stand-in for a park's own post).
  const pickId = new URLSearchParams(location.search).get('p');
  const picked = pickId ? challengeById(pickId) : null;
  const todayBase = challengeForDay(day).id.replace(/-r\d+$/, '');
  return {
    kind: 'web',
    shareLabel: 'Copy result',
    async init(): Promise<InitResponse> {
      const ch = custom ?? picked ?? challengeForDay(day);
      const official = get<OfficialResult | null>(`result:${ch.id}`, null);
      const streak = get<{ last: string; n: number; best: number }>('streak', { last: '', n: 0, best: 0 });
      const today = utcDateString(now);
      const yesterday = utcDateString(now - DAY);
      const alive = streak.last === today || streak.last === yesterday;
      return {
        type: 'init',
        challenge: publicChallenge(ch),
        dateUTC: today,
        postId: null,
        username: null,
        official,
        draft: get<string | null>(`draft:${ch.id}`, null),
        streak: alive ? streak.n : 0,
        bestStreak: streak.best,
        leaderboard: official ? [toEntry(official, 'You')] : [],
        players: official ? 1 : 0,
        nextAt: Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate()) + DAY,
        community: 'r/Coasterclubdraw',
        daily: !custom && !picked,
      };
    },
    async submit(challengeId, route) {
      const ch = byId(challengeId);
      const pts = decodeDraw(route);
      if (!ch || !pts) return { type: 'submit', ok: false, message: 'Unknown park or track.' };
      const existing = get<OfficialResult | null>(`result:${ch.id}`, null);
      const streak = get<{ last: string; n: number; best: number }>('streak', { last: '', n: 0, best: 0 });
      if (existing) return { type: 'submit', ok: true, result: existing, alreadySubmitted: true, streak: streak.n, bestStreak: streak.best };
      const ev = simulateDraw(ch, pts);
      if (!ev.ok) return { type: 'submit', ok: false, message: ev.message };
      const result: OfficialResult = {
        challengeId: ch.id,
        score: ev.score,
        minRider: ev.minRider,
        riderScores: ev.riders.map((x) => x.score),
        cost: ev.stats.cost,
        route,
        stats: ev.stats,
        submittedAt: Date.now(),
        rank: 1,
        players: 1,
      };
      set(`result:${ch.id}`, result);
      const today = utcDateString(Date.now());
      const yesterday = utcDateString(Date.now() - DAY);
      const n = streak.last === today ? streak.n : streak.last === yesterday ? streak.n + 1 : 1;
      const best = Math.max(streak.best, n);
      set('streak', { last: today, n, best });
      return { type: 'submit', ok: true, result, alreadySubmitted: false, streak: n, bestStreak: best };
    },
    async leaderboard(challengeId) {
      const r = get<OfficialResult | null>(`result:${challengeId}`, null);
      const me = r ? toEntry(r, 'You') : null;
      return { type: 'leaderboard', entries: me ? [me] : [], me, players: me ? 1 : 0 };
    },
    saveDraft(challengeId, route) {
      set(`draft:${challengeId}`, route);
    },
    async share(text) {
      try {
        await navigator.clipboard.writeText(text);
        return 'Result copied to clipboard.';
      } catch {
        return text;
      }
    },
    async parks() {
      const posts: Record<string, { postId: string; players: number }> = {};
      const mine: Record<string, number> = {};
      for (const c of CHALLENGES) {
        posts[c.id] = { postId: '', players: 0 };
        const r = get<OfficialResult | null>(`result:${c.id}`, null);
        if (r) mine[c.id] = r.score;
      }
      return { type: 'parks', todayId: todayBase, todayPostId: null, posts, mine };
    },
    async openPark(challengeId) {
      const u = new URL(location.href);
      u.search = '';
      if (challengeId !== todayBase) u.searchParams.set('p', challengeId);
      location.assign(u.toString());
      return new Promise<void>(() => {});
    },
    async challenge(challengeId, text) {
      const u = new URL(location.origin + location.pathname);
      if (challengeId !== challengeForDay(day).id) u.searchParams.set('p', challengeId.replace(/-r\d+$/, ''));
      const url = u.toString();
      if (navigator.share) {
        await navigator.share({ text, url });
        return { message: '' };
      }
      try {
        await navigator.clipboard.writeText(`${text} ${url}`);
        return { message: 'Challenge copied. Send it to a friend.' };
      } catch {
        return { message: `${text} ${url}` };
      }
    },
  };
}
