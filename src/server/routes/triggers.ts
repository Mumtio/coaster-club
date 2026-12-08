import { Hono } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createDailyPost, ensureHubPost } from '../core/post';

export const triggers = new Hono();

triggers.post('/on-app-install', async (c) => {
  try {
    const post = await createDailyPost(Date.now());
    await ensureHubPost(Date.now()).catch((e) => console.error(`Hub post failed: ${e}`));
    return c.json<TriggerResponse>(
      { status: 'success', message: `Daily post ${post.id} ready in r/${context.subredditName}` },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create post' }, 400);
  }
});

/** Test community only: on upgrade, post the pinned hub and any hand-made park not yet posted. */
const TEST_SUBREDDIT = 'coasterclubdraw';

triggers.post('/on-app-upgrade', async (c) => {
  if (context.subredditName?.toLowerCase() !== TEST_SUBREDDIT) {
    return c.json<TriggerResponse>({ status: 'success', message: 'No park posts outside the test community' }, 200);
  }
  try {
    // No mass posting (spam risk): only the hub and today's post. Park posts are made on first open.
    await ensureHubPost(Date.now());
    await createDailyPost(Date.now());
    return c.json<TriggerResponse>({ status: 'success', message: 'Hub and daily post ready' }, 200);
  } catch (error) {
    console.error(`Error creating park posts: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to create park posts' }, 400);
  }
});
