import { Hono } from 'hono';
import { createDailyPost } from '../core/post';

export const scheduler = new Hono();

// Runs at 00:00 UTC: one new post per day, idempotent per date.
scheduler.post('/daily-post', async (c) => {
  try {
    const post = await createDailyPost(Date.now());
    console.log(`daily post ${post.id} (new: ${post.created})`);
    return c.json({ status: 'ok' }, 200);
  } catch (error) {
    console.error('daily post failed', error);
    return c.json({ status: 'error' }, 500);
  }
});
