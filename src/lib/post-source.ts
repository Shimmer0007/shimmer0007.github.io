import { Capacitor } from '@capacitor/core';
import type { PostItem } from '../store/content';
import { getHomeUrl, getPostContentUrl, getPostUrl } from './post-url';

const site = import.meta.env.SITE ?? 'https://shimmer0007.github.io';
const catalogKey = 'shimmeros-post-catalog-v1';
const bodyCacheName = 'shimmeros-post-bodies-v1';
const requestTimeout = 8000;

export const usesOnlinePosts = () => Capacitor.isNativePlatform();
export const getPublishedUrl = (path: string) => new URL(path, site).href;
export const getReadingUrl = (slug: string) => usesOnlinePosts()
  ? getPublishedUrl(getPostUrl(slug))
  : getPostUrl(slug);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Validate remote/cache data before it becomes application state. */
function parsePosts(value: unknown): PostItem[] {
  if (!Array.isArray(value)) throw new Error('Invalid article catalog');
  const ids = new Set<string>();
  for (const post of value) {
    if (!isRecord(post) || typeof post.id !== 'string' || !post.id
      || typeof post.slug !== 'string' || !post.slug
      || post.slug.split('/').some(segment => !segment || segment === '.' || segment === '..')
      || !isRecord(post.data)) throw new Error('Invalid article metadata');
    const data = post.data;
    if (typeof data.title !== 'string' || typeof data.date !== 'string'
      || !Number.isFinite(Date.parse(data.date))
      || !['tech', 'life', 'project', 'note'].includes(String(data.category))
      || !Array.isArray(data.tags) || !data.tags.every(tag => typeof tag === 'string')
      || (data.summary !== undefined && typeof data.summary !== 'string')
      || (data.link !== undefined && (typeof data.link !== 'string' || !/^https?:\/\//i.test(data.link)))
      || (data.status !== undefined && !['IN-PROGRESS', 'COMPLETED', 'STANDBY'].includes(String(data.status)))
      || ids.has(post.id)) throw new Error('Invalid article metadata');
    ids.add(post.id);
  }
  return (value as PostItem[]).sort((a, b) => Date.parse(b.data.date) - Date.parse(a.data.date));
}

export function getInitialPosts(bundled: PostItem[]): PostItem[] {
  if (usesOnlinePosts()) {
    try {
      const cached = localStorage.getItem(catalogKey);
      if (cached) return parsePosts(JSON.parse(cached));
    } catch { /* Corrupt/unavailable storage falls back to the bundled catalog. */ }
  }
  return bundled;
}

async function requestText(url: string, signal?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, requestTimeout);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-cache', credentials: 'omit' });
    return { ok: response.ok, status: response.status, text: await response.text() };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

// Compatibility with the already-published Astro homepage, until post-index.json
// is deployed. Decode data only; never execute scripts from the downloaded HTML.
function decodeAstroValue(value: unknown): unknown {
  if (!Array.isArray(value) || value.length !== 2) throw new Error('Invalid Astro data');
  const [type, data] = value;
  if (type === 1 && Array.isArray(data)) return data.map(decodeAstroValue);
  if (type === 0) {
    if (isRecord(data)) return Object.fromEntries(Object.entries(data).map(([key, item]) => [key, decodeAstroValue(item)]));
    if (data === null || ['string', 'number', 'boolean'].includes(typeof data)) return data;
  }
  throw new Error('Unsupported Astro data');
}

export async function fetchPublishedPosts(): Promise<PostItem[]> {
  if (!navigator.onLine) throw new Error('Offline');
  const result = await requestText(getPublishedUrl(`${getHomeUrl()}post-index.json`));
  let posts: PostItem[];
  if (result.status === 404) {
    const home = await requestText(getPublishedUrl(getHomeUrl()));
    if (!home.ok) throw new Error(`Catalog unavailable (${home.status})`);
    const document = new DOMParser().parseFromString(home.text, 'text/html');
    const island = document.querySelector('astro-island[component-url*="ShimmerOS."][props]');
    const props: unknown = JSON.parse(island?.getAttribute('props') ?? 'null');
    if (!isRecord(props)) throw new Error('No article catalog on published homepage');
    posts = parsePosts(decodeAstroValue(props.posts));
  } else {
    if (!result.ok) throw new Error(`Catalog unavailable (${result.status})`);
    const payload: unknown = JSON.parse(result.text);
    if (!isRecord(payload) || payload.version !== 1) throw new Error('Unsupported catalog version');
    posts = parsePosts(payload.posts);
  }
  try { localStorage.setItem(catalogKey, JSON.stringify(posts)); } catch { /* Storage can be full/disabled. */ }
  return posts;
}

export type LoadedPostBody = { body: string; source: 'online' | 'cached' | 'bundled' };

function parseBody(text: string): string {
  const payload: unknown = JSON.parse(text);
  if (!isRecord(payload) || typeof payload.body !== 'string') throw new Error('Invalid article body');
  return payload.body;
}

/** Network first, then persistent downloaded content, then the APK's snapshot. */
export async function loadPostBody(slug: string, signal: AbortSignal): Promise<LoadedPostBody> {
  const localUrl = getPostContentUrl(slug);
  if (usesOnlinePosts()) {
    const remoteUrl = getPublishedUrl(localUrl);
    if (navigator.onLine) {
      try {
        const response = await requestText(remoteUrl, signal);
        if (!response.ok) throw new Error(`Article unavailable (${response.status})`);
        const body = parseBody(response.text);
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          const cache = await caches.open(bodyCacheName);
          await cache.put(remoteUrl, new Response(JSON.stringify({ body }), { headers: { 'Content-Type': 'application/json' } }));
        } catch { /* Reading still works if persistent storage is unavailable. */ }
        return { body, source: 'online' };
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    try {
      const cached = await (await caches.open(bodyCacheName)).match(remoteUrl);
      if (cached) return { body: parseBody(await cached.text()), source: 'cached' };
    } catch { /* Missing/corrupt cache falls through to packaged content. */ }
  }
  const response = await requestText(localUrl, signal);
  if (!response.ok) throw new Error(`No offline copy (${response.status})`);
  return { body: parseBody(response.text), source: 'bundled' };
}

/** Resolve relative media/links against the published article, including new assets. */
export function resolvePublishedArticleUrls(html: string, slug: string): string {
  if (!usesOnlinePosts()) return html;
  const document = new DOMParser().parseFromString(html, 'text/html');
  const base = getPublishedUrl(getPostUrl(slug));
  for (const attribute of ['href', 'src', 'poster']) {
    for (const element of document.querySelectorAll(`[${attribute}]`)) {
      const value = element.getAttribute(attribute);
      if (value && !value.startsWith('#')) {
        try { element.setAttribute(attribute, new URL(value, base).href); } catch { /* Keep non-URL content. */ }
      }
    }
  }
  return document.body.innerHTML;
}
