import assert from "node:assert/strict";
import test from "node:test";
import { parsePost } from "../src/providers.mjs";
import { readTikTokItem, thumbnailUrl, TikTokPreviews } from "../src/tiktok.mjs";

const id = "6718335390845095173";
const cover = "https://p19-common-sign.tiktokcdn.com/cover.jpg?signature=example";
const post = parsePost(`https://www.tiktok.com/@scout2015/video/${id}?lang=en`);

function state(item, statusCode = 0) {
  return { __DEFAULT_SCOPE__: { "webapp.video-detail": { statusCode, itemInfo: { itemStruct: item } } } };
}

test("finds the exact public TikTok caption and cover", () => {
  const item = { id, desc: "A caption\n#tag", author: { uniqueId: "example" }, video: { cover } };
  assert.deepEqual(readTikTokItem(state(item), id), {
    id, author: "example", caption: "A caption\n#tag", thumbnail: cover,
  });
  assert.equal(readTikTokItem(state(item), "9999999999999999999"), null);
  assert.equal(readTikTokItem(state({ ...item, privateItem: true }), id), null);
  assert.equal(readTikTokItem(state(item, 10204), id), null);
});

test("allows secure TikTok image addresses and rejects lookalike domains", () => {
  assert.equal(thumbnailUrl(cover), cover);
  assert.equal(thumbnailUrl("https://tiktokcdn.com.example.com/cover.jpg"), null);
  assert.equal(thumbnailUrl("https://someone@p19-common-sign.tiktokcdn.com/cover.jpg"), null);
  assert.equal(thumbnailUrl("data:image/png;base64,whatever"), null);
});

test("uses the public post when TikTok oEmbed returns only the player", async () => {
  const requests = [];
  const item = { id, desc: "Caption from the public post", video: { cover } };
  const doc = { createElement: () => ({ content: {
    querySelector: () => ({ textContent: JSON.stringify(state(item)) }),
  } }) };
  const source = new TikTokPreviews(async (url) => {
    requests.push(url);
    return url.includes("/oembed?")
      ? { status: 200, json: { type: "video", embed_product_id: id } }
      : { status: 200, text: "public post" };
  });
  const first = source.get(post, doc);
  assert.equal(first, source.get(post, doc));
  assert.deepEqual(await first, {
    author: post.handle,
    caption: "Caption from the public post",
    thumbnail: cover,
    embedUrl: `https://www.tiktok.com/player/v1/${id}?description=1&music_info=1&rel=0`,
  });
  assert.equal(requests.length, 2);
  source.limitPlayback();
  assert.equal(source.playbackLimited, true);
});

test("keeps the link when TikTok rate limits metadata", async () => {
  let count = 0;
  const source = new TikTokPreviews(async () => {
    count++;
    return { status: 429 };
  });
  const info = await source.get(post);
  assert.equal(info.embedUrl, null);
  assert.equal(info.thumbnail, null);
  assert.equal(info.caption, "");
  assert.equal(count, 1);
});
