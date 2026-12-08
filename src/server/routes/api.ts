import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type {
  DraftRequest,
  ErrorResponse,
  InitResponse,
  LeaderEntry,
  LeaderboardResponse,
  OfficialResult,
  DareResponse,
  OpenRequest,
  OpenResponse,
  ParksResponse,
  ShareResponse,
  SubmitRequest,
  SubmitResponse,
} from '../../shared/api';
import { DRAW_CHALLENGES as CHALLENGES, challengeById, challengeForDay, challengeLabel, dayNumberFor, publicChallenge, utcDateString } from '../../shared/core/challenges';
import { decodeDraw, encodeDraw } from '../../shared/core/draw';
import { simulateDraw } from '../../shared/core/drawSim';
import { RULES_VERSION } from '../../shared/core/types';
import { createDailyPost, ensureParkPost, postInfo, postUrl } from '../core/post';
import { decodePark } from '../../shared/core/custom';

export const api = new Hono();

const DAY = 86_400_000;
const keys = {
  result: (post: string, user: string) => `result:${post}:${user}`,
  rank: (post: string) => `rank:${post}`,
  draft: (post: string, user: string) => `draft:${post}:${user}`,
  streak: (user: string) => `streak:${user}`,
  shared: (post: string, user: string) => `shared:${post}:${user}`,
  dare: (post: string, user: string) => `dare:${post}:${user}`,
};

/**
 * Sorted-set score that encodes the full tie-break order in one exact double:
 * score (desc) → min rider (desc) → cost (asc) → earlier submission.
 * Layout SSS MMM CCC TTTTTT, max ≈ 1.0e14 < 2^53.
 */
export function rankValue(score: number, minRider: number, cost: number, elapsedSec: number): number {
  const t = 999_999 - Math.min(999_999, Math.max(0, Math.floor(elapsedSec)));
  return score * 1e12 + minRider * 1e9 + (999 - Math.min(999, cost)) * 1e6 + t;
}

async function currentUser(): Promise<string | null> {
  if (context.username) return context.username;
  try {
    return (await reddit.getCurrentUsername()) ?? null;
  } catch {
    return null;
  }
}

async function readResult(post: string, user: string): Promise<OfficialResult | null> {
  const raw = await redis.get(keys.result(post, user));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as OfficialResult;
  } catch {
    return null;
  }
}

async function topEntries(post: string, n = 10): Promise<LeaderEntry[]> {
  const rows = await redis.zRange(keys.rank(post), 0, n - 1, { by: 'rank', reverse: true });
  const results = await Promise.all(rows.map((r) => readResult(post, r.member)));
  const out: LeaderEntry[] = [];
  results.forEach((r, i) => {
    const row = rows[i];
    if (!r || !row) return;
    out.push({
      rank: i + 1,
      user: row.member,
      score: r.score,
      minRider: r.minRider,
      cost: r.cost,
      riderScores: r.riderScores,
      route: r.route,
    });
  });
  return out;
}

async function rankOf(post: string, user: string): Promise<number | null> {
  const [rank, card] = await Promise.all([redis.zRank(keys.rank(post), user), redis.zCard(keys.rank(post))]);
  if (rank === undefined || rank === null) return null;
  return card - rank;
}

async function readStreak(user: string, today: string) {
  const h = await redis.hGetAll(keys.streak(user));
  const n = Number(h.n ?? 0);
  const best = Number(h.best ?? 0);
  const last = h.last ?? '';
  const yesterday = utcDateString(Date.parse(today) - DAY);
  return { n: last === today || last === yesterday ? n : 0, best, last };
}

api.get('/init', async (c) => {
  const postId = context.postId ?? null;
  try {
    const info = await postInfo(postId ?? undefined);
    const user = await currentUser();
    const today = utcDateString(Date.now());
    const [official, draft, streak, leaderboard, players] = await Promise.all([
      postId && user ? readResult(postId, user) : Promise.resolve(null),
      postId && user ? redis.get(keys.draft(postId, user)) : Promise.resolve(undefined),
      user ? readStreak(user, today) : Promise.resolve({ n: 0, best: 0, last: '' }),
      postId ? topEntries(postId) : Promise.resolve([]),
      postId ? redis.zCard(keys.rank(postId)) : Promise.resolve(0),
    ]);
    if (official && postId && user) {
      official.rank = await rankOf(postId, user);
      official.players = players;
    }
    const d = new Date();
    const nextAt = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + DAY;
    return c.json<InitResponse>({
      type: 'init',
      challenge: publicChallenge(info.challenge),
      dateUTC: info.date,
      postId,
      username: user,
      official,
      draft: draft ?? null,
      streak: streak.n,
      bestStreak: streak.best,
      leaderboard,
      players,
      nextAt,
      community: context.subredditName ? `r/${context.subredditName}` : null,
      hub: postId ? (await redis.hGet(`post:${postId}`, 'hub')) === '1' : false,
      dare: postId ? await readDare(postId) : null,
    });
  } catch (error) {
    console.error('init failed', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not load today’s park.' }, 500);
  }
});

api.post('/draft', async (c) => {
  const postId = context.postId;
  const user = await currentUser();
  if (!postId || !user) return c.json({ ok: false }, 200);
  const body = await c.req.json<DraftRequest>().catch(() => null);
  const pts = body ? decodeDraw(body.route) : null;
  if (!pts) return c.json({ ok: false }, 400);
  await redis.set(keys.draft(postId, user), encodeDraw(pts), { expiration: new Date(Date.now() + 14 * DAY) });
  return c.json({ ok: true });
});

api.post('/submit', async (c) => {
  const postId = context.postId;
  if (!postId) return c.json<SubmitResponse>({ type: 'submit', ok: false, message: 'Open this from a Coaster Club post.' }, 400);
  const user = await currentUser();
  if (!user) return c.json<SubmitResponse>({ type: 'submit', ok: false, message: 'Log in to submit an official ride.' }, 401);
  const body = await c.req.json<SubmitRequest>().catch(() => null);
  if (!body) return c.json<SubmitResponse>({ type: 'submit', ok: false, message: 'Bad request.' }, 400);

  if ((await redis.hGet(`post:${postId}`, 'hub')) === '1') {
    return c.json<SubmitResponse>({ type: 'submit', ok: false, message: 'Open a park’s own post to submit a ranked ride.' }, 400);
  }
  const info = await postInfo(postId);
  const ch = info.challenge;
  if (body.challengeId !== ch.id) {
    return c.json<SubmitResponse>({ type: 'submit', ok: false, message: 'This post runs a different challenge — reload.' }, 409);
  }
  if (body.rulesVersion !== RULES_VERSION) {
    return c.json<SubmitResponse>({ type: 'submit', ok: false, message: 'The game was updated — reload to submit.' }, 409);
  }
  const today = utcDateString(Date.now());

  // Repeated requests return the saved result.
  const existing = await readResult(postId, user);
  if (existing) {
    const s = await readStreak(user, today);
    existing.rank = await rankOf(postId, user);
    existing.players = await redis.zCard(keys.rank(postId));
    return c.json<SubmitResponse>({ type: 'submit', ok: true, result: existing, alreadySubmitted: true, streak: s.n, bestStreak: s.best });
  }

  const pts = decodeDraw(body.route);
  if (!pts) return c.json<SubmitResponse>({ type: 'submit', ok: false, message: 'Track could not be read.' }, 400);
  // Never trust the client: re-run the ride on the server.
  const ev = simulateDraw(ch, pts);
  if (!ev.ok) return c.json<SubmitResponse>({ type: 'submit', ok: false, message: ev.message }, 400);

  const now = Date.now();
  const result: OfficialResult = {
    challengeId: ch.id,
    score: ev.score,
    minRider: ev.minRider,
    riderScores: ev.riders.map((r) => r.score),
    cost: ev.stats.cost,
    route: encodeDraw(pts),
    stats: ev.stats,
    submittedAt: now,
    rank: null,
    players: 0,
  };
  // Atomic first-result claim: only the first official submission counts.
  const claimed = await redis.set(keys.result(postId, user), JSON.stringify(result), { nx: true });
  if (!claimed) {
    const saved = await readResult(postId, user);
    const s = await readStreak(user, today);
    if (saved) return c.json<SubmitResponse>({ type: 'submit', ok: true, result: saved, alreadySubmitted: true, streak: s.n, bestStreak: s.best });
  }
  await redis.zAdd(keys.rank(postId), {
    member: user,
    score: rankValue(ev.score, ev.minRider, ev.stats.cost, (now - info.created) / 1000),
  });

  // Streak: one per UTC day of the challenge played.
  const st = await redis.hGetAll(keys.streak(user));
  const last = st.last ?? '';
  const yesterday = utcDateString(Date.parse(today) - DAY);
  let n = Number(st.n ?? 0);
  if (last !== today) n = last === yesterday ? n + 1 : 1;
  const best = Math.max(Number(st.best ?? 0), n);
  await redis.hSet(keys.streak(user), { n: String(n), best: String(best), last: today });

  // Community flair: show the builder's streak in the game subreddit.
  try {
    await reddit.setUserFlair({
      subredditName: context.subredditName,
      username: user,
      text: `🎢 ${n}-day builder streak`,
    });
  } catch {
    /* app may lack flair permission — never block a submission on it */
  }

  result.rank = await rankOf(postId, user);
  result.players = await redis.zCard(keys.rank(postId));
  return c.json<SubmitResponse>({ type: 'submit', ok: true, result, alreadySubmitted: false, streak: n, bestStreak: best });
});

api.get('/leaderboard', async (c) => {
  const postId = context.postId;
  if (!postId) return c.json<LeaderboardResponse>({ type: 'leaderboard', entries: [], me: null, players: 0 });
  try {
    const user = await currentUser();
    const [entries, players, r, rank] = await Promise.all([
      topEntries(postId),
      redis.zCard(keys.rank(postId)),
      user ? readResult(postId, user) : Promise.resolve(null),
      user ? rankOf(postId, user) : Promise.resolve(null),
    ]);
    const me: LeaderEntry | null =
      user && r && rank ? { rank, user, score: r.score, minRider: r.minRider, cost: r.cost, riderScores: r.riderScores, route: r.route } : null;
    return c.json<LeaderboardResponse>({ type: 'leaderboard', entries, me, players });
  } catch (error) {
    console.error('leaderboard failed', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not load the leaderboard.' }, 500);
  }
});

api.post('/share', async (c) => {
  const postId = context.postId;
  const user = await currentUser();
  if (!postId || !user) return c.json<ShareResponse>({ ok: false, message: 'Log in to share your ride.' }, 401);
  const body = await c.req.json<{ asUser?: boolean }>().catch(() => ({ asUser: false }));
  const r = await readResult(postId, user);
  if (!r) return c.json<ShareResponse>({ ok: false, message: 'Submit an official ride first.' }, 400);
  const first = await redis.set(keys.shared(postId, user), '1', { nx: true });
  if (!first) return c.json<ShareResponse>({ ok: false, message: 'You already shared this ride.' });
  const info = await postInfo(postId);
  const ch = info.challenge;
  const riders = ch.riders.map((rd, i) => `${rd.name} ${r.riderScores[i] ?? 0}`).join(' • ');
  const rank = await rankOf(postId, user);
  const text =
    `🎢 **${challengeLabel(ch)} — ${r.score}/100** · ${riders} · ${r.cost} coins` +
    `${rank ? ` · rank #${rank}` : ''}\n\n` +
    `Open the leaderboard and tap my name to ride my route.`;
  try {
    let done = false;
    if (body.asUser) {
      try {
        await reddit.submitComment({ id: postId, text, runAs: 'USER' });
        done = true;
      } catch (error) {
        console.error('share as user failed, posting as the app', error);
      }
    }
    if (!done) await reddit.submitComment({ id: postId, text: `u/${user}’s route: ${text}` });
    return c.json<ShareResponse>({ ok: true, message: 'Your route is in the comments.' });
  } catch (error) {
    console.error('share failed', error);
    await redis.del(keys.shared(postId, user));
    return c.json<ShareResponse>({ ok: false, message: 'Could not post the comment right now.' }, 500);
  }
});

async function readDare(postId: string) {
  const [by, score] = await Promise.all([redis.hGet(`post:${postId}`, 'dareBy'), redis.hGet(`post:${postId}`, 'dareScore')]);
  return by && score ? { by, score: Number(score) } : null;
}

/**
 * Challenge others: a new post on the subreddit with the same park, where anyone can play
 * to beat the player's official score. The challenger's ride is seeded on its leaderboard.
 * One dare per player per park, and one every 10 minutes, keeps the feed tidy.
 */
api.post('/dare', async (c) => {
  const postId = context.postId;
  const user = await currentUser();
  if (!postId || !user) return c.json<DareResponse>({ ok: false, message: 'Log in to challenge others.' }, 401);
  const r = await readResult(postId, user);
  if (!r) return c.json<DareResponse>({ ok: false, message: 'Submit an official ride first.' }, 400);
  const mine = keys.dare(postId, user);
  const existing = await redis.get(mine);
  if (existing && existing !== 'pending') return c.json<DareResponse>({ ok: true, message: 'Your challenge is already posted.', url: existing });
  if (!(await redis.set(mine, 'pending', { nx: true, expiration: new Date(Date.now() + 120_000) }))) {
    return c.json<DareResponse>({ ok: false, message: 'Posting your challenge…' }, 429);
  }
  const gate = await redis.set(`daregate:${user}`, '1', { nx: true, expiration: new Date(Date.now() + 10 * 60_000) });
  if (!gate) {
    await redis.del(mine);
    return c.json<DareResponse>({ ok: false, message: 'You just posted a challenge. Try again in a few minutes.' }, 429);
  }
  try {
    const src = await redis.hGetAll(`post:${postId}`);
    const info = await postInfo(postId);
    const ch = info.challenge;
    const now = Date.now();
    const date = utcDateString(now);
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title: `u/${user} dares you: beat ${r.score}/100 on ${challengeLabel(ch)}`,
      entry: 'default',
      postData: src.park ? { park: src.park, date } : { challengeId: ch.id, date },
      textFallback: { text: `u/${user} scored ${r.score}/100 on Coaster Club: ${challengeLabel(ch)}. Open on new Reddit or the app to beat it.` },
    });
    const hash: Record<string, string> = { challengeId: ch.id, date, created: String(now), dareBy: user, dareScore: String(r.score) };
    if (src.park) hash.park = src.park;
    await redis.hSet(`post:${post.id}`, hash);
    // The score to beat sits on the new post's leaderboard from the start.
    await redis.set(keys.result(post.id, user), JSON.stringify({ ...r, rank: null, players: 0 }));
    await redis.zAdd(keys.rank(post.id), { member: user, score: rankValue(r.score, r.minRider, r.cost, 0) });
    const url = `https://www.reddit.com${post.permalink}`;
    await redis.set(mine, url);
    return c.json<DareResponse>({ ok: true, message: 'Challenge posted! Anyone can play it to beat you.', url });
  } catch (error) {
    console.error('dare post failed', error);
    await redis.del(mine);
    await redis.del(`daregate:${user}`);
    return c.json<DareResponse>({ ok: false, message: 'Could not post the challenge right now.' }, 500);
  }
});

/** Publish a player-made park as its own post. The code must be solvable. */
api.post('/park', async (c) => {
  const user = await currentUser();
  if (!user) return c.json({ ok: false, message: 'Log in to publish a park.' }, 401);
  const body = await c.req.json<{ code?: string }>().catch(() => ({ code: '' }));
  const code = typeof body.code === 'string' ? body.code : '';
  const ch = decodePark(code);
  if (!ch) return c.json({ ok: false, message: 'That park is not valid or not solvable yet.' }, 400);
  // One park per user every 10 minutes keeps the feed tidy.
  const gate = await redis.set(`parkgate:${user}`, '1', { nx: true, expiration: new Date(Date.now() + 10 * 60_000) });
  if (!gate) return c.json({ ok: false, message: 'You just published a park. Try again in a few minutes.' }, 429);
  try {
    const now = Date.now();
    const date = utcDateString(now);
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title: `Coaster Club · ${ch.name} — a park by u/${user}`,
      entry: 'default',
      postData: { park: code, date },
      textFallback: { text: `A player-made Coaster Club park by u/${user}: ${ch.name}. Open on new Reddit or the app to play.` },
    });
    await redis.hSet(`post:${post.id}`, { challengeId: ch.id, park: code, date, created: String(now) });
    return c.json({ ok: true, message: 'Your park is live as a new post.', url: `https://www.reddit.com${post.permalink}` });
  } catch (error) {
    console.error('park publish failed', error);
    await redis.del(`parkgate:${user}`);
    return c.json({ ok: false, message: 'Could not create the post right now.' }, 500);
  }
});

/** Base id of today's park: remixes share their park's post. */
function todayBaseId(now = Date.now()): string {
  return challengeForDay(dayNumberFor(now)).id.replace(/-r\d+$/, '');
}

api.get('/parks', async (c) => {
  try {
    const today = utcDateString(Date.now());
    const ids = await Promise.all(CHALLENGES.map((ch) => redis.get(`parkpost:${ch.id}`)));
    const todayPostId = (await redis.get(`daily:${today}`)) ?? null;
    const counts = await Promise.all(ids.map((id) => (id ? redis.zCard(keys.rank(id)) : Promise.resolve(0))));
    const posts: ParksResponse['posts'] = {};
    CHALLENGES.forEach((ch, i) => {
      const id = ids[i];
      if (id) posts[ch.id] = { postId: id, players: counts[i] ?? 0 };
    });
    return c.json<ParksResponse>({ type: 'parks', todayId: todayBaseId(), todayPostId, posts });
  } catch (error) {
    console.error('parks failed', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not load the parks.' }, 500);
  }
});

api.post('/open', async (c) => {
  const body = await c.req.json<OpenRequest>().catch(() => null);
  try {
    const ch = body?.challengeId ? challengeById(body.challengeId) : null;
    // Today's park always opens the daily post, so everyone ranks together.
    if (body?.today || (ch && ch.id === todayBaseId())) {
      const post = await createDailyPost(Date.now());
      if (!post.id) return c.json<OpenResponse>({ ok: false, message: 'Today’s post is being made. Try again in a moment.' }, 409);
      return c.json<OpenResponse>({ ok: true, url: postUrl(post.id), postId: post.id });
    }
    if (!ch || !CHALLENGES.includes(ch)) return c.json<OpenResponse>({ ok: false, message: 'Unknown park.' }, 404);
    const post = await ensureParkPost(ch);
    if (!post.id) return c.json<OpenResponse>({ ok: false, message: 'That park’s post is being made. Try again in a moment.' }, 409);
    return c.json<OpenResponse>({ ok: true, url: postUrl(post.id), postId: post.id });
  } catch (error) {
    console.error('open failed', error);
    return c.json<OpenResponse>({ ok: false, message: 'Could not open that park.' }, 500);
  }
});
