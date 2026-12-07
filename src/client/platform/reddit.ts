// Reddit host: Devvit Web. Identity, ranking and persistence live on the server.
import { canRunAsUser, navigateTo, showToast, context } from '@devvit/web/client';
import type {
  InitResponse,
  LeaderboardResponse,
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

let draftTimer: ReturnType<typeof setTimeout> | undefined;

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
      return json<LeaderboardResponse>(await fetch('/api/leaderboard'));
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
      showToast(out.message);
      return out.message;
    },
    openCommunity() {
      if (context.subredditName) navigateTo(`https://www.reddit.com/r/${context.subredditName}`);
    },
  };
}
