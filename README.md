# Canvas Social Posts

Paste a public post URL into Obsidian Canvas to create a movable card with the platform's live preview and a link to the original.

## Use

1. Open a Canvas in Obsidian Desktop.
2. Click empty Canvas space and paste one post or video URL. You can also use **Canvas Social Posts: Insert social post** from the command palette.
3. Drag, resize, and connect the card using Canvas controls. Resize the card to reveal more of a long post.

| Platform | Supported links |
| --- | --- |
| LinkedIn | Public posts, feed updates, and direct embed URLs |
| X / Twitter | Public post links |
| Threads | Public post links and /t/ links, including threads.net |
| YouTube | Watch links, Shorts, livestream links, youtu.be, and embed URLs |
| Substack | Public newsletter articles and Notes, including articles on a publication's custom domain |
| Instagram | Public photo posts, carousels, and Reels |
| TikTok | Public videos and share links that TikTok resolves |

TikTok cards show the available creator caption and thumbnail while the player is loading and when it cannot play. The original link stays on the card if TikTok withholds the media or metadata. Private, deleted, or restricted posts may only show a link. Video playback depends on the provider.

## Install manually

1. Copy `main.js`, `manifest.json`, and `styles.css` from the release into `.obsidian/plugins/canvas-social-posts/` inside your vault.
2. In **Settings > Community plugins**, enable **Canvas Social Posts**.

Requires Obsidian Desktop 1.15.1 or later. Inline insertion relies on Obsidian's internal Canvas API and was tested on 1.15.1. The cards are standard Canvas text nodes, so their original links stay readable when the plugin is disabled. If you installed the earlier test build under `canvas-x-posts`, disable it before enabling this release. Existing cards are compatible.

## Network and storage

- The plugin requests public post previews from LinkedIn, X, Meta (Instagram and Threads), YouTube, Substack, and TikTok. The previews run in sandboxed frames and may make requests to their providers and media CDNs. YouTube uses Obsidian's hosted player wrapper.
- TikTok requests its public embed endpoint and, when that response omits the caption or cover, the linked public TikTok post. The thumbnail is loaded from TikTok's media CDN. The plugin keeps this preview data in memory for up to five minutes.
- The plugin checks the public embed page for a pasted HTTPS article URL in the `/p/article-slug` format to support custom Substack domains. Other article links in that format use the standard Canvas link card.
- The vault stores the source URL and an optional X excerpt. The plugin collects no telemetry and requires no account credentials or API keys.

## Develop and release

Run `npm ci`, then `npm test` and `npm run build`. The build produces `main.js` and copies the three manual-install assets to `dist/`. The release tag must match `manifest.json`. Attach those three individual files to the GitHub release before submitting the repository to the Community directory. [Obsidian submission guide](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin)

The plugin source is licensed under [MIT](LICENSE). Previewed posts and their media belong to their respective owners.
