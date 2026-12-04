# message-timestamps

Package and repository: `oc-plugin-message-timestamps` (following the `oc-plugin-*` convention). Plugin id: `message-timestamps`.

Send and reply timestamps for [OpenCode](https://opencode.ai) sessions.

- **Desktop**: `发 HH:MM:SS` under each user prompt, `回 HH:MM:SS` at the end of each reply, and a fixed one-line bar at the top of the transcript while the reply is producing text:
  `发 10:43:29 · 回 生成中… · 问：<first 160 chars of the prompt>`
- **TUI**: a session line above the composer: `发 10:43:29 · 回 10:48:02`, or `回 生成中…` while the session runs.

The timestamps come from `message.time.created` and `message.time.completed`. Nothing is added to the model context and no polling or background network calls are used.

## Install from source

```sh
git clone https://github.com/xiaohui-zhangxh/oc-plugin-message-timestamps.git \
  ~/.config/opencode/plugins/message-timestamps
```

The repository ships the built desktop bundle in `dist/gui-experimental.cjs`. Rebuild it only after changing `src/gui.tsx`:

```sh
cd ~/.config/opencode/plugins/message-timestamps
npm install
npm run build
```

Add the plugin to `~/.config/opencode/opencode.json`:

```jsonc
{
  "plugins": ["./plugins/message-timestamps"]
}
```

Then reload OpenCode. The TUI reloads with `/reload`; the Desktop app reloads plugins from its server. If the Desktop app still shows the old version, restart the app once.

## What it shows

### Desktop

| Where | Message |
| --- | --- |
| Under each user prompt | `发 10:43:29` |
| At the end of each reply | `回 10:48:02` (or `回 生成中…` while the last step runs) |
| Fixed bar at the top of the transcript | `发 10:43:29 · 回 生成中… · 问：…` |

The top bar appears when the assistant has started a text part and is still running. It disappears when the reply completes, leaving the static reply time at the end of the response.

### TUI

A single line above the composer:

```text
发 10:43:29 · 回 生成中…
```

When the session is waiting for the first assistant step it shows `运行中` instead. The built-in `/timeline` (`<leader>g`) still lists every user message and its send time.

## How it works

OpenCode v2 does not expose a transcript-level slot for plugins yet (upstream issue [#49742](https://github.com/anomalyco/opencode/issues/49742), PR [#62156](https://github.com/anomalyco/opencode/pull/62156)). The TUI part therefore renders the session-level clock in `session.composer.top`. The desktop part finds the mounted timeline rows and injects small timestamp nodes; it observes only `data-message-id`, `data-timeline-part-id`, and session-header changes, and it only touches rows mounted by the virtualizer.

This keeps the overhead small:

- No polling, no timers in the desktop part, no model context changes.
- Desktop DOM work is coalesced to one `requestAnimationFrame` and skipped when the timestamp state did not change. A measured run on OpenCode 2.4.4 during streaming was around 0.5 ms per state rebuild and 0.1 ms per decoration.
- TUI updates are throttled to 100 ms with a trailing update.

## Limitations

- Desktop timestamps are DOM injection, not a stable plugin API. An OpenCode UI change can break them; the plugin fails quietly and leaves the timeline untouched. It was tested with OpenCode 2.4.4.
- The TUI part is session-level only. Per-message timestamps require the host to add a transcript slot; use `session.message.footer` when it lands upstream.
- The top bar is a thin strip inside the existing session header. It does not add a row to the transcript.

## Development

```text
src/index.ts             Server part: stable plugin id
src/tui.tsx              TUI plugin part
src/gui.tsx              Desktop plugin part (plain TS, no JSX)
dist/gui-experimental.cjs  Built desktop bundle
vite.config.ts           Desktop bundle build
```

```sh
npm install
npm run build   # writes dist/gui-experimental.cjs
npm run dev     # watch mode
```

## License

MIT
