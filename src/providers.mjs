const HOSTS = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const CARD_SIZE = { width: 500, height: 575 };
export const X_EMBED_ORIGIN = "https://platform.twitter.com";
const LINKEDIN_ORIGIN = "https://www.linkedin.com";
export const NETWORKS = {
  x: { label: "X", size: CARD_SIZE },
  linkedin: { label: "LinkedIn", size: { width: 540, height: 690 } },
  threads: { label: "Threads", size: { width: 500, height: 440 } },
  youtube: { label: "YouTube", size: { width: 560, height: 365 } },
  substack: { label: "Substack", size: { width: 520, height: 490 } },
  instagram: { label: "Instagram", size: { width: 465, height: 760 } },
  tiktok: { label: "TikTok", size: { width: 385, height: 690 } },
};

export function parsePost(input) {
  if (typeof input !== "string" || !/^https?:\/\/\S+$/i.test(input.trim())) return null;
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  if (/^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/i.test(url.hostname)) return parseLinkedInPost(url);
  if (!HOSTS.has(url.hostname)) return parseAdditionalPost(url);
  const match = /^\/(?:i\/web|([a-z0-9_]{1,15}))\/status\/([1-9][0-9]{0,19})(?:\/(?:photo|video)\/[1-9][0-9]*)?\/?$/i.exec(url.pathname);
  if (!match) return null;
  const [, handle, id] = match;
  return { provider: "x", id, handle, url: `https://x.com/${handle || "i/web"}/status/${id}` };
}

export function apiUrl(base, url, params = {}) {
  const endpoint = new URL(base);
  endpoint.search = new URLSearchParams({ url, ...params });
  return endpoint.href;
}

function parseAdditionalPost(url) {
  const host = url.hostname.toLowerCase().replace(/^(?:www|m)\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  if (host === "threads.com" || host === "threads.net") {
    const match = /^\/(?:@[\w.]+\/post|t)\/([\w-]+)(?:\/[\w%-]+)?$/.exec(path);
    if (!match) return null;
    const source = `https://www.threads.com/t/${match[1]}`;
    return { provider: "threads", url: source, embedUrl: source + "/embed/?theme=auto",
      probeUrl: apiUrl("https://graph.threads.com/oembed", source) };
  }
  if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
    const match = /^\/(?:shorts\/|live\/|embed\/)?([\w-]{11})$/.exec(path);
    const id = host === "youtu.be" || path.startsWith("/shorts/") || path.startsWith("/live/") || path.startsWith("/embed/")
      ? match?.[1] : path === "/watch" ? url.searchParams.get("v") : null;
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    const source = new URL(`https://www.youtube.com/watch?v=${id}`);
    const embed = new URL(`https://releases.obsidian.md/youtube?v=${id}`);
    const start = url.searchParams.get("t") || url.searchParams.get("start");
    if (start && /^\d{1,7}s?$/.test(start)) {
      source.searchParams.set("t", start);
      embed.searchParams.set("start", String(parseInt(start, 10)));
    }
    return { provider: "youtube", url: source.href, embedUrl: embed.href,
      probeUrl: apiUrl("https://www.youtube.com/oembed", source.href, { format: "json" }) };
  }
  if (host === "instagram.com") {
    const match = /^\/(?:@[\w.]+\/|[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)(?:\/embed(?:\/captioned)?)?$/.exec(path);
    if (!match) return null;
    const type = match[1] === "reels" ? "reel" : match[1];
    const source = `https://www.instagram.com/${type}/${match[2]}/`;
    return { provider: "instagram", url: source, embedUrl: source + "embed/captioned/",
      probeUrl: apiUrl("https://graph.facebook.com/v25.0/instagram_oembed", source) };
  }
  if (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    const post = /^\/@([\w.]+)\/(video|photo)\/(\d{10,25})$/.exec(path);
    const short = /^(?:\/t)?\/[\w-]+$/.test(path)
      && (host !== "tiktok.com" || path.startsWith("/t/"));
    if (!post && !short) return null;
    const source = `https://${host === "tiktok.com" ? "www.tiktok.com" : host}${path}`;
    return { provider: "tiktok", url: source, id: post?.[3], handle: post?.[1],
      probeUrl: apiUrl("https://www.tiktok.com/oembed", source) };
  }
  if (host === "substack.com" || /^[\w-]+\.substack\.com$/.test(host)) {
    const note = /^\/@[\w.-]+\/note\/c-(\d+)$/.exec(path);
    const article = /^\/p\/([\w-]+)$/.exec(path);
    const sharedArticle = /^\/@[\w.-]+\/note\/p-\d+$/.test(path);
    if (!note && !article && !sharedArticle) return null;
    const source = `https://${host}${path}`;
    const embedUrl = note ? `https://substack.com/embed/c/${note[1]}`
      : article ? `https://${host}/embed/p/${article[1]}` : null;
    return { provider: "substack", url: source, embedUrl };
  }
  // Substack publications can use their own domain. Verify before converting a link.
  const customArticle = /^\/p\/([\w-]+)$/.exec(path);
  if (customArticle && url.protocol === "https:" && /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname)) {
    return { provider: "substack", customDomain: true, inputUrl: url.href, url: url.origin + path,
      embedUrl: `${url.origin}/embed/p/${customArticle[1]}` };
  }
  return null;
}

function parseLinkedInPost(url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  const permalink = /^\/posts\/[^/<>\s]+[_-](activity|share|ugcPost)-([1-9][0-9]{0,19})(?:-[a-z0-9_-]+)?\/?$/i.exec(pathname);
  const feed = /^\/(?:embed\/)?feed\/update\/urn:li:(activity|share|ugcPost):([1-9][0-9]{0,19})\/?$/i.exec(pathname);
  const match = permalink || feed;
  if (!match) return null;
  const type = match[1].toLowerCase() === "ugcpost" ? "ugcPost" : match[1].toLowerCase();
  const urn = `urn:li:${type}:${match[2]}`;
  return {
    provider: "linkedin",
    url: permalink ? LINKEDIN_ORIGIN + url.pathname : `${LINKEDIN_ORIGIN}/feed/update/${urn}/`,
    embedUrl: `${LINKEDIN_ORIGIN}/embed/feed/update/${urn}?collapsed=1`,
  };
}
