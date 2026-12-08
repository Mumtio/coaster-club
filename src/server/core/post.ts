import { context, reddit, redis } from '@devvit/web/server';
import {
  DRAW_CHALLENGES as CHALLENGES,
  challengeById,
  challengeForDay,
  challengeLabel,
  dayNumberFor,
  utcDateString,
} from '../../shared/core/challenges';
import type { Challenge } from '../../shared/core/types';
import { decodePark } from '../../shared/core/custom';

export type PostInfo = { challenge: Challenge; date: string; created: number };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Create the daily post for a UTC date. Idempotent per date unless forced. */
export async function createDailyPost(nowMs = Date.now(), force = false) {
  const date = utcDateString(nowMs);
  const dailyKey = `daily:${date}`;
  if (!force) {
    const existing = await redis.get(dailyKey);
    if (existing) return { id: existing, created: false };
    // Claim the date first so concurrent cron/menu calls can't double-post.
    const claimed = await redis.set(`${dailyKey}:lock`, '1', {
      nx: true,
      expiration: new Date(nowMs + 120_000),
    });
    if (!claimed) return { id: (await redis.get(dailyKey)) ?? '', created: false };
  }
  const ch = challengeForDay(dayNumberFor(nowMs));
  const d = new Date(nowMs);
  const nice = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  const post = await reddit.submitCustomPost({
    subredditName: context.subredditName,
    title: `Coaster Club · ${challengeLabel(ch)} — ${nice}`,
    entry: 'default',
    postData: { challengeId: ch.id, date },
    textFallback: {
      text: `Today's Coaster Club puzzle: ${challengeLabel(ch)}. Draw one coaster through every orb that makes ${ch.riders
        .map((r) => r.name)
        .join(', ')} happy. Open on new Reddit or the app to play.`,
    },
  });
  await redis.hSet(`post:${post.id}`, {
    challengeId: ch.id,
    date,
    created: String(nowMs),
  });
  if (!force) await redis.set(dailyKey, post.id);
  return { id: post.id, created: true };
}

/** Full link to a post in this community. */
export function postUrl(postId: string): string {
  return `https://www.reddit.com/r/${context.subredditName}/comments/${postId.replace(/^t3_/, '')}/`;
}

/** The post id for a hand-made park, creating its post on first use. */
export async function ensureParkPost(ch: Challenge, nowMs = Date.now()): Promise<{ id: string; created: boolean }> {
  const key = `parkpost:${ch.id}`;
  const existing = await redis.get(key);
  if (existing) return { id: existing, created: false };
  // Claim the park first so two players opening it at once can't double-post.
  const claimed = await redis.set(`${key}:lock`, '1', { nx: true, expiration: new Date(nowMs + 60_000) });
  if (!claimed) return { id: (await redis.get(key)) ?? '', created: false };
  const post = await reddit.submitCustomPost({
    subredditName: context.subredditName,
    title: `Coaster Club · ${challengeLabel(ch)}`,
    entry: 'default',
    postData: { challengeId: ch.id, date: utcDateString(nowMs) },
    textFallback: {
      text: `Coaster Club park: ${challengeLabel(ch)}. Draw one coaster through every orb that makes ${ch.riders
        .map((r) => r.name)
        .join(', ')} happy. Open on new Reddit or the app to play.`,
    },
  });
  await redis.hSet(`post:${post.id}`, { challengeId: ch.id, date: utcDateString(nowMs), created: String(nowMs) });
  await redis.set(key, post.id);
  return { id: post.id, created: true };
}

/**
 * Post every hand-made park as its own playable post (each gets its own
 * leaderboard). Idempotent per park: parks already posted are skipped, so a
 * partial run can simply be repeated.
 */
export async function createParkPosts(nowMs = Date.now()) {
  let made = 0;
  let skipped = 0;
  for (const ch of CHALLENGES) {
    const r = await ensureParkPost(ch, nowMs);
    if (r.created) made++;
    else skipped++;
  }
  return { made, skipped };
}

export const HUB_KEY = 'hub:post';

/** The community's pinned start-here post: one per community, pinned on top. */
export async function ensureHubPost(nowMs = Date.now()): Promise<{ id: string; created: boolean }> {
  const existing = await redis.get(HUB_KEY);
  if (existing) return { id: existing, created: false };
  const claimed = await redis.set(`${HUB_KEY}:lock`, '1', { nx: true, expiration: new Date(nowMs + 60_000) });
  if (!claimed) return { id: (await redis.get(HUB_KEY)) ?? '', created: false };
  const post = await reddit.submitCustomPost({
    subredditName: context.subredditName,
    title: 'Coaster Club — start here',
    entry: 'hub',
    postData: { hub: true },
    textFallback: { text: 'Coaster Club: a new coaster puzzle every day. Open on new Reddit or the app to play.' },
  });
  await redis.hSet(`post:${post.id}`, { hub: '1', challengeId: challengeForDay(dayNumberFor(nowMs)).id, date: utcDateString(nowMs), created: String(nowMs) });
  await redis.set(HUB_KEY, post.id);
  try {
    await post.sticky(1);
  } catch (error) {
    console.error(`Could not pin the hub post: ${error}`);
  }
  return { id: post.id, created: true };
}

/** Resolve which challenge a post is running. Falls back to today's. */
export async function postInfo(postId: string | undefined): Promise<PostInfo> {
  const now = Date.now();
  if (postId) {
    const h = await redis.hGetAll(`post:${postId}`);
    // Player-made parks carry their own validated code.
    const parkCode = h.park ?? (typeof context.postData?.park === 'string' ? context.postData.park : null);
    const custom = parkCode ? decodePark(parkCode) : null;
    if (custom) return { challenge: custom, date: h.date ?? utcDateString(now), created: Number(h.created ?? now) };
    const fromHash = h.challengeId ? challengeById(h.challengeId) : null;
    if (fromHash) {
      return { challenge: fromHash, date: h.date ?? utcDateString(now), created: Number(h.created ?? now) };
    }
    const pd = context.postData;
    const pdId = pd && typeof pd.challengeId === 'string' ? pd.challengeId : null;
    const fromData = pdId ? challengeById(pdId) : null;
    const ch = fromData ?? challengeForDay(dayNumberFor(now));
    const date = pd && typeof pd.date === 'string' ? pd.date : utcDateString(now);
    await redis.hSet(`post:${postId}`, { challengeId: ch.id, date, created: String(now) });
    return { challenge: ch, date, created: now };
  }
  return { challenge: challengeForDay(dayNumberFor(now)), date: utcDateString(now), created: now };
}
