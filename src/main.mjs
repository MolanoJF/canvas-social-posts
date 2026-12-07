import { ItemView, Modal, Notice, Plugin, Setting } from "obsidian";
import { NETWORKS, parsePost } from "./providers.mjs";
import { fetchXPreview, requestPreview, resolveEmbed } from "./previews.mjs";
import { editableCanvas, insertionPosition } from "./canvas.mjs";
import { LivePostPreview } from "./view.mjs";
import { TikTokPreviews } from "./tiktok.mjs";

function markdownLiteral(text) {
  return text.replace(/[\\`*_{}\[\]()<>#+.!|~$]/g, "\\$&");
}

function cardText(post, preview) {
  if (post.provider !== "x") {
    const { label } = NETWORKS[post.provider];
    return `> [!canvas-${post.provider}-post] ${label} post\n>\n> Live previews are available for public posts that ${label} allows you to embed.\n>\n> [Open on ${label}](<${post.url}>)`;
  }
  const handle = preview?.handle || post.handle;
  const title = preview?.author
    ? `${markdownLiteral(preview.author)}${handle ? ` (@${handle})` : ""}`
    : handle ? `@${handle} on X` : "X post";
  const body = preview?.excerpt || "Preview unavailable. Open the original post or edit this card to add context.";
  const quoted = body.split("\n").map((line) => `> ${markdownLiteral(line)}`).join("\n");
  return `> [!canvas-x-post] ${title}\n>\n${quoted}\n>\n> [Open on X](<${post.url}>)`;
}

class InsertPostModal extends Modal {
  constructor(app, onInsert) {
    super(app);
    this.onInsert = onInsert;
  }

  onOpen() {
    this.setTitle("Insert social post");
    let input;
    const submit = () => {
      const post = parsePost(input.value);
      if (!post) {
        error.setText("Enter a public post or video URL from a supported platform.");
        input.focus();
        return;
      }
      this.close();
      this.onInsert(post);
    };
    new Setting(this.contentEl).setName("Post URL").addText((field) => {
      field.setPlaceholder("Paste a post URL").inputEl.setAttribute("aria-label", "Post URL");
      input = field.inputEl;
      input.type = "url";
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          submit();
        }
      });
    });
    const error = this.contentEl.createDiv({ attr: { role: "status" } });
    new Setting(this.contentEl).addButton((button) => button.setButtonText("Insert").setCta().onClick(submit));
    input.focus();
  }

  onClose() {
    this.contentEl.empty();
  }
}

export default class CanvasSocialPosts extends Plugin {
  onload() {
    this.enabled = true;
    this.previews = new Set();
    this.tiktok = new TikTokPreviews(requestPreview);
    const selector = Object.keys(NETWORKS).map((provider) => `.callout[data-callout="canvas-${provider}-post"]`).join(",");
    this.registerMarkdownPostProcessor((section, context) => {

      const callouts = section.matches(selector) ? [section] : section.querySelectorAll(selector);
      for (const callout of callouts) {
        if (callout.querySelector(":scope > .canvas-social-embed")) continue;
        const link = callout.querySelector(":scope > .callout-content > p:last-child > a:only-child");
        const post = parsePost(link?.getAttribute("href"));
        if (!post) continue;
        const label = "Open on " + NETWORKS[post.provider].label;
        if (link.textContent !== label || callout.dataset.callout !== `canvas-${post.provider}-post`) continue;
        const preview = new LivePostPreview(callout, post, this.tiktok);
        this.previews.add(preview);
        preview.register(() => this.previews.delete(preview));
        context.addChild(preview);
      }
    });
    this.addCommand({
      id: "insert",
      name: "Insert social post",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(ItemView);
        if (!editableCanvas(view)) return false;
        if (!checking) {
          const file = view.file;
          new InsertPostModal(this.app, (post) => {
            if (view.file === file) void this.insert(view, post);
          }).open();
        }
        return true;
      },
    });
    this.registerDomEvent(this.app.workspace.containerEl.ownerDocument, "paste", (event) => {
      const view = this.app.workspace.getActiveViewOfType(ItemView);
      const canvas = editableCanvas(view);
      const clipboard = event.clipboardData;
      if (event.defaultPrevented || !clipboard || event.target !== canvas?.wrapperEl
        || canvas.wrapperEl.ownerDocument.activeElement !== canvas.wrapperEl
        || clipboard.files.length || clipboard.types.includes("obsidian/canvas")) return;
      const post = parsePost(clipboard.getData("text/plain"));
      if (post) {
        event.preventDefault();
        event.stopPropagation();
        void this.insert(view, post);
      }
    }, true);
  }

  onunload() {
    this.enabled = false;
    for (const preview of this.previews) preview.unload();
    this.previews.clear();
  }

  async insert(view, post) {
    const canvas = editableCanvas(view);
    if (!canvas) return;
    const file = view.file;
    const doc = canvas.wrapperEl.ownerDocument;
    if (post.customDomain) {
      const verified = await resolveEmbed(post, doc);
      if (!this.enabled || view.file !== file || editableCanvas(view) !== canvas) return;
      if (!verified) {
        if (typeof canvas.createLinkNode === "function") {
          canvas.createLinkNode({ pos: canvas.posCenter(), position: "center", url: post.inputUrl });
        }
        return;
      }
    }
    const initial = cardText(post);
    const size = NETWORKS[post.provider].size;
    let node;
    try {
      node = canvas.createTextNode({
        pos: insertionPosition(canvas, size),
        position: "center",
        size,
        text: initial,
        focus: false,
      });
    } catch {
      new Notice("Could not insert the post into this Canvas.");
      return;
    }
    if (typeof canvas.getViewportBBox === "function" && typeof canvas.zoomToBbox === "function" && typeof node.getBBox === "function") {
      const bounds = node.getBBox();
      const visible = canvas.getViewportBBox();
      const needsFocus = bounds.minX < visible.minX || bounds.maxX > visible.maxX
        || bounds.minY < visible.minY || bounds.maxY > visible.maxY;
      if (needsFocus) canvas.zoomToBbox(bounds);
    }
    if (post.provider !== "x") return;
    const loading = new Notice("Fetching X post preview…", 0);
    const preview = await fetchXPreview(post, doc);
    loading.hide();
    if (!this.enabled || view.file !== file || editableCanvas(view) !== canvas
      || canvas.nodes.get(node.id) !== node || node.text !== initial || node.child?.editMode) return;
    if (preview && typeof node.setText === "function") {
      node.setText(cardText(post, preview));
      canvas.requestSave();
    } else {
      new Notice("Saved the X post link. The preview is unavailable.");
    }
  }
}
