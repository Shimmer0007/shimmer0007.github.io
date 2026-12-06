import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

/** A stable data endpoint for installed apps; bodies stay in post-content/*.json. */
export const GET = (async () => {
  const posts = (await getCollection('posts'))
    .map(post => ({ id: post.id, slug: post.id, data: post.data }))
    .sort((a, b) => Date.parse(b.data.date) - Date.parse(a.data.date));
  return new Response(JSON.stringify({ version: 1, posts }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}) satisfies APIRoute;
