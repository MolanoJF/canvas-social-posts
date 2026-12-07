import { requestUrl } from "obsidian";
import { parsePost } from "./providers.mjs";

const PREVIEW_TIMEOUT_MS = 10_000;

function readPreview(data, post, doc) {
  if (typeof data?.html !== "string" || data.html.length > 64_000) return null;
  const template = doc.createElement("template");
  template.innerHTML = data.html;
  const paragraph = template.content.querySelector("blockquote > p");
  if (!paragraph) return null;
  paragraph.querySelectorAll("script, style, iframe, object, template, noscript").forEach((element) => element.remove());
  paragraph.querySelectorAll("br").forEach((element) => element.replaceWith("\n"));
  for (const link of paragraph.querySelectorAll("a")) {
    if (/^pic\.(?:twitter|x)\.com\//i.test(link.textContent.trim())) link.remove();
  }
  const text = paragraph.textContent.replace(/\r\n?/g, "\n").trim();
  if (!text) return null;
  const characters = Array.from(text);
  const excerpt = characters.length > 360 ? characters.slice(0, 357).join("").trimEnd() + "…" : text;
  const author = typeof data.author_name === "string" ? data.author_name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const authorUrl = typeof data.author_url === "string"
    ? /^https:\/\/(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/?$/i.exec(data.author_url)
    : null;
  return { author, excerpt, handle: authorUrl?.[1] || post.handle };
}

export async function fetchXPreview(post, doc) {
  const endpoint = new URL("https://publish.x.com/oembed");
  endpoint.search = new URLSearchParams({ url: post.url, omit_script: "1", dnt: "1", hide_thread: "1" });
  const response = await requestPreview(endpoint.href);
  try {
    return response?.status === 200 ? readPreview(response.json, post, doc) : null;
  } catch {
    return null;
  }
}

export async function requestPreview(url) {
  let timer;
  try {
    return await Promise.race([
      requestUrl({ url, throw: false }),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), PREVIEW_TIMEOUT_MS); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveEmbed(post, doc) {
  if (post.provider === "substack" && !post.embedUrl) {
    const article = await requestPreview(post.url);
    if (article?.status !== 200) return null;
    const page = doc.createElement("template");
    page.innerHTML = article.text;
    const canonical = page.content.querySelector('link[rel="canonical"]')?.getAttribute("href");
    const publication = parsePost(canonical);
    if (publication?.provider !== "substack" || !publication.embedUrl) return null;
    return resolveEmbed(publication, doc);
  }

  const response = await requestPreview(post.probeUrl || post.embedUrl);
  if (response?.status !== 200) return null;
  if (post.provider === "linkedin") return /\bmain-feed-activity-embed-card\b/.test(response.text) ? post.embedUrl : null;
  if (post.provider === "substack") return /"(embeddedPost|embeddedComment)"\s*:\s*\{/.test(response.text) ? post.embedUrl : null;

  let metadata;
  try {
    metadata = response.json;
  } catch {
    return null;
  }
  return metadata?.type === "rich" || metadata?.type === "video" ? post.embedUrl : null;
}
