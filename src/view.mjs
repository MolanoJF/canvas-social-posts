import { MarkdownRenderChild } from "obsidian";
import { NETWORKS, X_EMBED_ORIGIN } from "./providers.mjs";
import { resolveEmbed } from "./previews.mjs";
import { TIKTOK_ORIGIN } from "./tiktok.mjs";

export class LivePostPreview extends MarkdownRenderChild {
  constructor(callout, post, tiktok) {
    super(callout);
    this.post = post;
    this.tiktok = tiktok;
  }

  onload() {
    const callout = this.containerEl;
    const win = callout.ownerDocument.defaultView;
    // The Markdown section is still detached when the post processor runs.
    const mount = win.requestAnimationFrame(() => {
      if (!callout.closest(".canvas-node") || callout.querySelector(":scope > .canvas-social-embed")) return;
      if (this.post.provider === "x") this.mountXPreview(callout, win);
      else if (this.post.provider === "tiktok") void this.mountTikTokPreview(callout, win);
      else void this.mountPlatformPreview(callout, win);
    });
    this.register(() => win.cancelAnimationFrame(mount));
  }

  createEmbedContainer(callout) {
    const container = callout.createDiv({ cls: "canvas-social-embed" });
    this.register(() => {
      container.remove();
      callout.classList.remove("canvas-social-rendered", "canvas-x-rendered");
    });
    return container;
  }

  createFrame(container) {
    const { provider } = this.post;
    return container.createEl("iframe", {
      title: NETWORKS[provider].label + " post preview",
      attr: {
        sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation",
        referrerpolicy: provider === "youtube" ? "strict-origin-when-cross-origin" : "no-referrer",
        loading: "lazy",
        allow: "autoplay; encrypted-media; fullscreen; picture-in-picture",
      },
    });
  }

  async mountPlatformPreview(callout, win) {
    const { post } = this;
    const container = this.createEmbedContainer(callout);
    const embedUrl = await resolveEmbed(post, callout.ownerDocument);
    if (!embedUrl || !container.isConnected) return;
    const frame = this.createFrame(container);
    this.registerDomEvent(frame, "load", () => callout.classList.add("canvas-social-rendered"));
    if (post.provider === "substack") {
      const origin = new URL(embedUrl).origin;
      this.registerDomEvent(win, "message", (event) => {
        if (event.origin !== origin || event.source !== frame.contentWindow) return;
        const height = event.data?.iframeHeight;
        if (typeof height !== "number" || !Number.isFinite(height) || height < 80) return;
        frame.style.setProperty("--canvas-social-frame-max-height", Math.min(3000, Math.ceil(height) + 4) + "px");
      });
    }
    frame.src = embedUrl;
  }

  async mountTikTokPreview(callout, win) {
    const container = this.createEmbedContainer(callout);
    const info = await this.tiktok.get(this.post, callout.ownerDocument);
    const content = callout.querySelector(":scope > .callout-content");
    if (!container.isConnected || !content) return;

    const original = content.querySelector(":scope > p:first-child");
    const cover = content.createDiv({ cls: "canvas-social-tiktok-fallback" });
    content.insertBefore(cover, content.firstChild);
    if (info.author) cover.createEl("p", { text: "@" + info.author, cls: "canvas-social-tiktok-author" });
    if (info.thumbnail) {
      const image = cover.createEl("img", {
        attr: { alt: "TikTok video thumbnail", referrerpolicy: "no-referrer", loading: "lazy" },
      });
      this.registerDomEvent(image, "error", () => image.remove(), { once: true });
      image.src = info.thumbnail;
    }
    if (info.caption) cover.createEl("p", { text: info.caption, cls: "canvas-social-tiktok-caption" });
    const status = cover.createEl("p", { cls: "canvas-social-tiktok-status" });
    if (original) original.hidden = true;
    this.register(() => {
      if (original) original.hidden = false;
      cover.remove();
    });

    if (this.tiktok.playbackLimited || !info.embedUrl) {
      status.textContent = this.tiktok.playbackLimited
        ? "TikTok is temporarily limiting embedded playback."
        : "Inline playback is unavailable.";
      return;
    }

    const frame = this.createFrame(container);
    this.registerDomEvent(win, "message", (event) => {
      if (event.origin !== TIKTOK_ORIGIN || event.source !== frame.contentWindow
        || event.data?.["x-tiktok-player"] !== true) return;
      if (event.data.type === "onPlayerReady") {
        callout.classList.add("canvas-social-rendered");
      } else if (event.data.type === "onPlayerError") {
        const limited = event.data.value?.errorCode === 2005;
        if (limited) this.tiktok.limitPlayback();
        status.textContent = limited ? "TikTok is temporarily limiting embedded playback." : "Inline playback is unavailable.";
        callout.classList.remove("canvas-social-rendered");
        frame.remove();
      }
    });
    this.registerDomEvent(frame, "error", () => {
      status.textContent = "Inline playback is unavailable.";
      callout.classList.remove("canvas-social-rendered");
      frame.remove();
    }, { once: true });
    frame.src = info.embedUrl;
  }

  mountXPreview(callout, win) {
    const preview = this.createEmbedContainer(callout);
    const frame = preview.createEl("iframe", {
      title: this.post.handle ? `X post by @${this.post.handle}` : "X post preview",
      attr: {
        sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox",
        referrerpolicy: "no-referrer",
        loading: "lazy",
        allow: "fullscreen",
      },
    });
    const url = new URL("/embed/Tweet.html", X_EMBED_ORIGIN);
    url.search = new URLSearchParams({
      id: this.post.id,
      dnt: "true",
      theme: callout.ownerDocument.body.classList.contains("theme-dark") ? "dark" : "light",
    });

    // The embed reports its content height without handing the app any remote HTML.
    this.registerDomEvent(win, "message", (event) => {
      if (event.origin !== X_EMBED_ORIGIN || event.source !== frame.contentWindow) return;
      const message = event.data?.["twttr.embed"];
      const details = message?.params?.[0];
      if (details?.data?.tweet_id !== this.post.id) return;
      if (message.method === "twttr.private.resize" && Number.isFinite(details.height) && details.height > 0) {
        frame.style.setProperty("--canvas-social-x-height", `${Math.min(4000, Math.ceil(details.height) + 4)}px`);
      }
      if (message.method === "twttr.private.rendered") callout.classList.add("canvas-x-rendered");
      if (message.method === "twttr.private.no_results") callout.classList.remove("canvas-x-rendered");
    });
    frame.src = url.href;

  }
}
