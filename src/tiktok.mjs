import { apiUrl } from "./providers.mjs";

export const TIKTOK_ORIGIN = "https://www.tiktok.com";
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_LIMIT = 40;
const RATE_LIMIT_COOLDOWN_MS = 60_000;

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function postId(value) {
  return typeof value === "string" && /^\d{10,25}$/.test(value) ? value : null;
}

export function thumbnailUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const host = /(?:^|\.)(?:tiktokcdn(?:-[a-z0-9]+)?\.com|byteoversea\.com|ibytedtos\.com|tiktokv\.com)$/i;
    return url.protocol === "https:" && !url.port && !url.username && !url.password && host.test(url.hostname)
      ? url.href : null;
  } catch {
    return null;
  }
}

export function readTikTokItem(state, expectedId) {
  const detail = state?.__DEFAULT_SCOPE__?.["webapp.video-detail"];
  const item = detail?.itemInfo?.itemStruct;
  const id = postId(item?.id);
  if (detail?.statusCode !== 0 || !id || (expectedId && id !== expectedId)
    || item.privateItem || item.secret || item.forFriend) return null;

  const author = cleanText(item.author?.uniqueId, 40);
  return {
    id,
    author: /^[\w.]+$/.test(author) ? author : "",
    caption: cleanText(item.desc, 1000),
    thumbnail: thumbnailUrl(item.video?.cover)
      || thumbnailUrl(item.video?.originCover)
      || thumbnailUrl(item.imagePost?.cover?.imageURL?.urlList?.[0]),
  };
}

function readTikTokPage(html, doc, expectedId) {
  if (typeof html !== "string" || html.length > 2_000_000) return null;
  const template = doc.createElement("template");
  template.innerHTML = html;
  const state = template.content.querySelector('script[id="__UNIVERSAL_DATA_FOR_REHYDRATION__"][type="application/json"]');
  if (state) {
    try {
      const item = readTikTokItem(JSON.parse(state.textContent), expectedId);
      return item;
    } catch {
      return null;
    }
  }

  const meta = (key) => template.content.querySelector(`meta[property="${key}"]`)?.content;
  const canonical = meta("og:url") || template.content.querySelector('link[rel="canonical"]')?.getAttribute("href");
  const match = /^https:\/\/(?:www\.)?tiktok\.com\/@([\w.]+)\/(?:video|photo)\/(\d{10,25})(?:[/?#]|$)/i.exec(canonical || "");
  if (!match || (expectedId && match[2] !== expectedId)) return null;
  return { id: match[2], author: match[1], caption: cleanText(meta("og:description"), 1000),
    thumbnail: thumbnailUrl(meta("og:image")) };
}

async function fetchTikTokPreview(post, doc, request) {
  const response = await request(post.probeUrl);
  let oembed;
  if (response?.status === 200) {
    try {
      oembed = response.json;
    } catch {
      oembed = null;
    }
  }
  const oembedId = postId(oembed?.embed_product_id);
  const matchingEmbed = oembed?.type === "video" && (!post.id || !oembedId || oembedId === post.id);
  const expectedId = post.id || oembedId;
  let caption = matchingEmbed ? cleanText(oembed.title, 1000) : "";
  let thumbnail = matchingEmbed ? thumbnailUrl(oembed.thumbnail_url) : null;
  let item;
  if ((!caption || !thumbnail) && response?.status !== 429) {
    const page = await request(post.url);
    if (page?.status === 200) item = readTikTokPage(page.text, doc, expectedId);
    caption ||= item?.caption || "";
    thumbnail ||= item?.thumbnail || null;
  }
  const id = expectedId || item?.id;
  let canEmbed = matchingEmbed;
  if (!post.id && !canEmbed && item?.author && id && response?.status !== 429) {
    const canonical = `${TIKTOK_ORIGIN}/@${item.author}/video/${id}`;
    if (canonical !== post.url) {
      const canonicalResponse = await request(apiUrl(TIKTOK_ORIGIN + "/oembed", canonical));
      if (canonicalResponse?.status === 200) {
        try {
          const data = canonicalResponse.json;
          canEmbed = data?.type === "video" && postId(data.embed_product_id) === id;
        } catch {
          canEmbed = false;
        }
      }
    }
  }
  return {
    caption,
    thumbnail,
    author: item?.author || post.handle,
    embedUrl: canEmbed && id ? `${TIKTOK_ORIGIN}/player/v1/${id}?description=1&music_info=1&rel=0` : null,
  };
}

export class TikTokPreviews {
  constructor(request) {
    this.request = request;
    this.cache = new Map();
    this.retryAfter = 0;
  }

  get(post, doc) {
    const key = post.id || post.url;
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.preview;
    this.cache.delete(key);
    if (this.cache.size >= CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value);
    const preview = fetchTikTokPreview(post, doc, this.request);
    this.cache.set(key, { preview, expires: Date.now() + CACHE_TTL_MS });
    return preview;
  }

  get playbackLimited() {
    return Date.now() < this.retryAfter;
  }

  limitPlayback() {
    this.retryAfter = Date.now() + RATE_LIMIT_COOLDOWN_MS;
  }
}
