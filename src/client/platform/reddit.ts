// Reddit host: Devvit Web. Identity, ranking and persistence live on the server.
import { canRunAsUser, navigateTo, context } from '@devvit/web/client';
import type {
  InitResponse,
  LeaderboardResponse,
  OpenResponse,
  DareResponse,
  ParksResponse,
  ShareResponse,
  SubmitResponse,
} from '../../shared/api';
import { RULES_VERSION } from '../../shared/core/types';
import type { Platform } from './types';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) msg = body.message;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

/** Ask the server for a park's post (made on first use) and return its link. */
export async function openPost(body: { challengeId?: string; today?: boolean }): Promise<string> {
  const res = await fetch('/api/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = (await res.json()) as OpenResponse;
  if (!out.ok) throw new Error(out.message);
  return out.url;
}

let draftTimer: ReturnType<typeof setTimeout> | undefined;

/** GET that gives up after `ms`, so a stalled request never leaves a spinner up forever. */
async function getT(url: string, ms = 9000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { cache: 'no-store', signal: ctl.signal });
  } catch (e) {
    throw new Error(ctl.signal.aborted ? 'The server is slow right now. Try again.' : e instanceof Error ? e.message : 'Network error', { cause: e });
  } finally {
    clearTimeout(t);
  }
}

export function createRedditPlatform(): Platform {
  return {
    kind: 'reddit',
    shareLabel: 'Comment my ride',
    async init() {
      return json<InitResponse>(await fetch('/api/init'));
    },
    async submit(challengeId, route) {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, route, rulesVersion: RULES_VERSION }),
      });
      return json<SubmitResponse>(res);
    },
    async leaderboard() {
      return json<LeaderboardResponse>(await getT('/api/leaderboard'));
    },
    saveDraft(challengeId, route) {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => {
        void fetch('/api/draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeId, route }),
        }).catch(() => undefined);
      }, 1200);
    },
    async publishPark(code) {
      const res = await fetch('/api/park', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      const data = (await res.json()) as { ok: boolean; message: string; url?: string };
      if (!data.ok) throw new Error(data.message);
      return data;
    },
    async share(_text, challengeId, ev) {
      // Commenting as the player needs an explicit user gesture.
      let asUser: boolean;
      try {
        asUser = ev ? await canRunAsUser(ev) : false;
      } catch {
        asUser = false;
      }
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, asUser }),
      });
      const out = await json<ShareResponse>(res);
      if (!out.ok) throw new Error(out.message);
      return out.message;
    },
    async parks() {
      return json<ParksResponse>(await getT('/api/parks'));
    },
    async openPark(challengeId) {
      const out = await openPost({ challengeId });
      navigateTo(out);
    },
    async challenge(challengeId) {
      const res = await fetch('/api/dare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeId }) });
      const out = (await res.json().catch(() => ({ ok: false, message: `Request failed (${res.status})` }))) as DareResponse;
      if (!out.ok) throw new Error(out.message);
      return out.url ? { message: out.message, url: out.url } : { message: out.message };
    },
    openUrl(url) {
      navigateTo(url);
    },
    openCommunity() {
      if (context.subredditName) navigateTo(`https://www.reddit.com/r/${context.subredditName}`);
    },
  };
}
