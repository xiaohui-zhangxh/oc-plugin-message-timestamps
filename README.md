# message-timestamps

Package and repository: `oc-plugin-message-timestamps` (following the `oc-plugin-*` convention). Plugin id: `message-timestamps`.

Send and reply timestamps for [OpenCode](https://opencode.ai) sessions.

- **Desktop** (OpenCode Desktop 2.6.0+, Psychoscript GUI): under each assistant turn it shows `发 HH:MM:SS · 回 HH:MM:SS`, or `发 HH:MM:SS · 回 生成中…` while that turn runs. While a session is running, the session header shows the live clock `发 HH:MM:SS · 回 生成中… · 问：<first 160 chars of the prompt>`.
- **TUI**: a session line above the composer: `发 10:43:29 · 回 10:48:02`, or `回 生成中…` while the session runs.

The timestamps come from `message.time.created` and `message.time.completed`. Nothing is added to the model context and no polling or background network calls are used.

## Install from source

```sh
git clone https://github.com/xiaohui-zhangxh/oc-plugin-message-timestamps.git \
  ~/Codes/oc-plugin-message-timestamps
ln -sfn ~/Codes/oc-plugin-message-timestamps ~/.config/opencode/plugins/message-timestamps
```

Add the plugin to `~/.config/opencode/opencode.json`:

```jsonc
{
  "plugins": ["./plugins/message-timestamps"]
}
```

Then reload OpenCode. The TUI reloads with `/reload`; the Desktop app reloads plugins from its server. The first time the Desktop app loads or trusts this plugin, confirm the plugin trust dialog with "启用" (the plugin requests no privileged capabilities).

## What it shows

### Desktop

| Where | Message |
| --- | --- |
| At the end of each assistant turn | `发 10:43:29 · 回 10:48:02` (or `发 10:43:29 · 回 生成中…` while the turn runs) |
| Session header while running | `发 10:43:29 · 回 生成中… · 问：…` |

The per-turn line is rendered in the `session.message.footer` slot. The running banner is rendered in the `session.header` slot and shrinks to `发 … · 回 生成中…` when the header is compact. Once a reply finishes, the banner disappears and the turn footer keeps the final send/reply times.

### TUI

A single line above the composer:

```text
发 10:43:29 · 回 生成中…
```

When the session is waiting for the first assistant step it shows `运行中` instead. The built-in `/timeline` (`<leader>g`) still lists every user message and its send time.

## How it works

The desktop GUI is a Psychoscript plugin: `plugin.toml` + `gui/init.js` + `locales/*.json`. It uses the supported `session.message.footer` and `session.header` slots. For each assistant turn it reads the session message endpoint through `Server.Resource`, keyed on the session's `messagesVersion`, so a completed turn refreshes to its exact `time.completed`. It pages newest-first up to 10 pages of 100 messages to find older visible turns, and falls back to `Timeline.Turns` when a turn is beyond that window.

The legacy Electron GUI source (`src/gui.tsx`, `dist/gui-experimental.cjs`, `vite.config.ts`) is kept for reference but is no longer loaded by current OpenCode Desktop.

The TUI part renders the session-level clock in `session.composer.top`. TUI updates are throttled to 100 ms with a trailing update.

## Limitations

- Psychoscript GUI has no footer slot for user messages, so the old `发 …` line under each user prompt is now grouped with the reply line at the end of the assistant turn (`发 … · 回 …`). Older user prompts beyond the turn footer are not individually labelled.
- The header running banner shows the prompt preview truncated to the header's available width (and drops the preview in compact headers).
- Turns older than the fetched 1000-message window fall back to the turn start timestamp from `Timeline.Turns` instead of the exact completed time.
- The TUI part is session-level only. Per-message timestamps require the host to add a transcript slot; use `session.message.footer` when it lands upstream.

## Development

```text
plugin.toml                Psychoscript GUI manifest (entry: gui/init.js)
gui/init.js                Desktop GUI slots (session.message.footer, session.header)
locales/{en,zh}.json       GUI strings
index.ts                   Local plugin server entry (re-exports src/index.ts)
tui.tsx                    Local plugin TUI entry (re-exports src/tui.tsx)
src/index.ts               Server part: stable plugin id
src/tui.tsx                TUI plugin part
src/gui.tsx                Legacy Desktop GUI source (not loaded)
dist/gui-experimental.cjs  Legacy Desktop bundle (not loaded)
vite.config.ts             Legacy Desktop bundle build
```

The Psychoscript GUI loads directly from `plugin.toml` and needs no build step. `npm run build` only rebuilds the legacy bundle.

## License

MIT
