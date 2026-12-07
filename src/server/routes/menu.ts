import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createDailyPost, createParkPosts } from '../core/post';

export const menu = new Hono();

menu.post('/post-create', async (c) => {
  try {
    // Moderator fallback: post today's challenge (or open the existing one).
    const post = await createDailyPost(Date.now());
    return c.json<UiResponse>(
      { navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}` },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create post' }, 400);
  }
});

menu.post('/post-create-new', async (c) => {
  try {
    // Extra playable post for today's challenge (e.g. a fresh demo post).
    const post = await createDailyPost(Date.now(), true);
    return c.json<UiResponse>(
      { navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}` },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create post' }, 400);
  }
});

menu.post('/post-parks', async (c) => {
  try {
    // One playable post per hand-made park, each with its own leaderboard.
    const r = await createParkPosts(Date.now());
    return c.json<UiResponse>({ showToast: `Park posts: ${r.made} new, ${r.skipped} already up` }, 200);
  } catch (error) {
    console.error(`Error creating park posts: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create park posts — try again to continue' }, 400);
  }
});
