# Telegram Message Exporter

A local-first Manifest V3 extension for Chrome, Edge, and Brave. It exports accessible message history from Telegram Web A (`/a/`) and Telegram Web K (`/k/`) to TXT, JSON, CSV, or HTML.

The extension reads the existing Telegram Web DOM. It does not use Telegram's API, a bot token, an API key, a remote service, or a second login. It cannot see messages that your account cannot access, and it does not download protected media or bypass server-side restrictions.

## Install

No build step is required for the extension itself.

1. Open `chrome://extensions`, `edge://extensions`, or `brave://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select this `telegram-message-exporter` directory (the directory containing `manifest.json`).
4. Open [Telegram Web](https://web.telegram.org), sign in, and open a channel, group, or private chat.
5. Click the extension toolbar icon. The full-page exporter opens; select the Telegram tab and choose **Start export**.

Web A and Web K have separate sessions. Sign in to the client you intend to export. If the tab was open before installation, the dashboard injects the content script automatically; refreshing the Telegram tab is a useful fallback.

## Export behavior

- Automatically scrolls toward older history and scans the rendered messages after each load.
- Uses a `MutationObserver` plus added/removed-node capture so virtualized messages are collected before Telegram discards their DOM nodes.
- Supports dynamic Web A/Web K root and message selector candidates, collapsed-post expansion, hidden-chat exclusion, and chat-change detection.
- Deduplicates by chat and normalized message ID. Web K's channel ID offset is removed while the raw DOM ID is retained. Messages without a usable ID receive a documented fallback fingerprint.
- Captures message ID, raw DOM ID, ISO timestamp when available, displayed date/time, sender, text, links, media metadata, source URL when identifiable, client, and message kind.
- Saves every acknowledged batch in IndexedDB before asking the content script for more data. A bounded acknowledgement cache prevents repeated DOM scans from flooding the export stream.
- Supports pause, resume, cancel, automatic reconnect, checkpoint recovery, and idempotent retries. Changing chats during a run stops the run rather than mixing histories.
- Uses a File System Access API save handle for streamed output in supported Chromium browsers. The fallback creates a local Blob download. No export data is transmitted.

The collector stops at Telegram's beginning marker or after a bounded number of unchanged boundary passes. `complete: true` means the beginning marker was observed. A `boundary` result means the oldest accessible rendered boundary was reached after retries; it is not a guarantee that deleted, unavailable, or server-restricted messages exist in the export.

## Formats

| Format | Contents |
| --- | --- |
| TXT | Human-readable metadata and message blocks |
| JSON | Streaming, valid JSON with chat metadata and a `messages` array |
| CSV | UTF-8 BOM, quoted fields, message IDs, timestamps, sender, text, links, media, and source URLs |
| HTML | Self-contained readable archive with escaped content and no remote assets |

CSV text fields are protected against spreadsheet formula execution. HTML escapes message content and link attributes. JSON IDs are strings so large Telegram IDs do not lose precision.

## Privacy and permissions

| Permission | Purpose |
| --- | --- |
| `activeTab`, `scripting` | Open the dashboard and recover the content script in an existing Telegram tab |
| `tabs` | Find and activate Telegram Web tabs and reuse the dashboard tab |
| `storage`, `unlimitedStorage` | Keep settings and large local IndexedDB checkpoints |
| `https://web.telegram.org/*` | Read only the Telegram Web A/K page DOM |

There are no runtime dependencies, analytics, remote scripts, external fonts, API credentials, or network requests in the extension source. Checkpoints remain in the extension's local IndexedDB storage. Use **Clear saved checkpoint** to delete a chat's saved messages and run metadata.

## Development and verification

The runtime is plain JavaScript. Development dependencies are used only for tests.

```bash
npm install
npx playwright install chromium
npm run check
```

The test suite covers:

- Web A and Web K DOM extraction in Chromium fixtures.
- Hidden-chat exclusion, collapsed posts, links, sender names, timestamps, and packed IDs.
- Virtualized removal capture, older-history scrolling, duplicate suppression, zero-message errors, bounded retries, and pause/resume.
- IndexedDB idempotency, richer-capture merges, checkpoint isolation, and cursor pagination.
- TXT, JSON, CSV, and HTML generation.
- Packaged MV3 loading, dashboard connection, extraction, checkpointing, and JSON download for both clients.

See [TESTING.md](TESTING.md) for the authenticated live-test procedure and the exact verification boundary. Automated fixtures are not represented as a substitute for an authenticated Telegram session.

## Source map

```text
manifest.json             MV3 installation manifest
index.html                Full-page Material 3 dashboard
styles.css                Responsive themes, dynamic color roles, spring motion
src/background.js         Toolbar action and content-script recovery
src/content.js            Telegram port wiring
src/extractor.js          Web A/K DOM adapters and message normalization
src/collector.js          Observer, backpressure, scrolling, retries, controls
src/db.js                 IndexedDB messages and checkpoint runs
src/formats.js            Streaming TXT/JSON/CSV/HTML writers
src/app.js                    Dashboard, recovery, progress, and file output
tests/                    Unit, Chromium DOM, and packaged-extension tests
tests/live.mjs            Optional authenticated live extraction harness
```
