// @ts-nocheck
// Desktop message clock. OpenCode v2's GUI plugin API has no transcript-level
// slot yet (upstream PR for session.message.footer is still open), so this
// annotates the mounted timeline rows directly:
//   - under each user prompt: 发 <send time>
//   - at the end of each reply: 回 <final step completed time> (回 生成中… while running)
//   - a fixed one-line bar at the top of the transcript while text is streaming:
//     发 <send time> · 回 生成中… · 问：<first 160 chars of the prompt>
// It is deliberately fail-safe: if the host DOM changes in a future app version,
// the plugin simply stops adding timestamps instead of affecting the timeline.
import { Plugin, Style } from "@opencode/plugin/gui"
import { createEffect, createMemo, onCleanup } from "solid-js"

const MARK = "data-plugin-message-time";
const BANNER = "data-plugin-message-banner";
const HEADER = "[data-session-title]";
const USER_FRAME = '[data-timeline-row="UserMessage"][data-message-id]';
const USER_CONTENT = '[data-slot="session-turn-message-content"]';
const TEXT_PART = '[data-component="text-part"][data-timeline-part-id]';

const CSS = `
[${MARK}] {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  width: 100%;
  max-width: min(82%, 64ch);
  margin-inline-start: auto;
  margin-top: 4px;
  padding-inline-end: 2px;
  font-family: var(--v2-font-family-sans);
  font-size: 11px;
  font-weight: 440;
  line-height: 16px;
  letter-spacing: 0.05px;
  color: var(--v2-text-text-faint);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  user-select: none;
  pointer-events: none;
}
[${MARK}][data-running] {
  color: var(--v2-state-fg-warning, #d19a66);
}
[${BANNER}] {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  display: block;
  height: 16px;
  box-sizing: border-box;
  padding: 0 14px;
  font-family: var(--v2-font-family-sans);
  font-size: 11px;
  font-weight: 440;
  line-height: 16px;
  letter-spacing: 0.05px;
  color: var(--v2-text-text-muted);
  background: var(--v2-background-bg-base);
  border-top: 1px solid var(--v2-border-border-base);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  user-select: none;
  pointer-events: none;
}
`;

const pad = (value) => String(value).padStart(2, "0");

const sameDay = (left, right) => {
  const a = new Date(left);
  const b = new Date(right);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
};

const format = (value) => {
  const date = new Date(value);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  if (sameDay(value, Date.now())) return time;
  const day = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (date.getFullYear() === new Date().getFullYear()) return `${day} ${time}`;
  return `${date.getFullYear()}-${day} ${time}`;
};

const preview = (text) => {
  const line = (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim();
  if (!line) return "（附件消息）";
  return line.length > 160 ? `${line.slice(0, 159)}…` : line;
};

// One user prompt owns the assistant steps until the next user prompt. The last
// step's completed time is when the reply returned; an unfinished last step is
// still running, even if an earlier step in the same turn completed. Every
// turn remembers its last rendered text part, which is where the reply clock
// is placed.
const buildTurns = (messages, running) => {
  const turns = new Map();
  let current;

  for (const message of messages) {
    if (!message || typeof message !== "object") continue;

    if (message.type === "user") {
      current = {
        sent: message.time && message.time.created,
        reply: undefined,
        pending: false,
        lastText: undefined,
        question: preview(message.text),
      };
      if (message.id) turns.set(message.id, current);
      continue;
    }

    if (message.type === "assistant" && current) {
      let ordinal = 0;
      for (const part of message.content || []) {
        if (part && part.type === "text") {
          current.lastText = `${message.id}:text:${ordinal++}`;
        }
      }
      const completed = message.time && message.time.completed;
      current.reply = completed;
      current.pending = completed === undefined;
    }
  }

  if (current && !current.reply && !current.pending && running) current.pending = true;

  const parts = new Map();
  for (const turn of turns.values()) {
    if (turn.lastText) parts.set(turn.lastText, turn);
  }

  // Only the last turn changes while a reply streams; earlier turns are fixed.
  // This small key lets the effect skip DOM work on token-level content updates.
  const signature = [
    turns.size,
    running ? 1 : 0,
    current ? current.sent || "" : "",
    current ? current.reply || "" : "",
    current && current.pending ? 1 : 0,
    current ? current.lastText || "" : "",
    current ? current.question || "" : "",
  ].join("|");

  const banner =
    running && current && current.pending && current.lastText
      ? { sent: current.sent, question: current.question }
      : null;

  return { turns, parts, signature, banner };
};

const sentLabel = (turn) => (turn && turn.sent ? `发 ${format(turn.sent)}` : "");

const replyLabel = (turn) => {
  if (!turn) return "";
  if (turn.reply) return `回 ${format(turn.reply)}`;
  if (turn.pending) return "回 生成中…";
  return "";
};

export default Plugin.define({
  setup(ctx) {
    ctx.add(Style, CSS);

    // A hot reload in the desktop app can leave the previous setup's observer
    // attached; disconnect it before this instance starts observing.
    if (globalThis.__messageTimestampsObserver) {
      try {
        globalThis.__messageTimestampsObserver.disconnect();
      } catch {}
      globalThis.__messageTimestampsObserver = undefined;
    }

    const clock = createMemo(() => {
      const session = ctx.sessions.current();
      if (!session || !session.id) {
        return { turns: new Map(), parts: new Map(), signature: "", banner: null };
      }
      const data = session.server.data;
      return buildTurns(
        data.session.message.list(session.id) || [],
        data.session.status(session.id) === "running",
      );
    });

    let latest = { turns: new Map(), parts: new Map(), signature: "", banner: null };
    let frameRequest = 0;
    let observer;

    const update = (node, text, running) => {
      if (node.textContent !== text) node.textContent = text;
      if (running) node.setAttribute("data-running", "");
      else node.removeAttribute("data-running");
    };

    const decorateUser = (frame, turns) => {
      const content = frame.querySelector(USER_CONTENT);
      if (!content) return;

      const id = frame.getAttribute("data-message-id");
      const text = sentLabel(id ? turns.get(id) : undefined);
      let node = content.querySelector(`:scope > [${MARK}="user"]`);

      if (!text) {
        if (node) node.remove();
        return;
      }

      if (!node) {
        node = document.createElement("div");
        node.setAttribute(MARK, "user");
        content.appendChild(node);
      }
      update(node, text, false);
    };

    const decorateAssistant = (part, turn) => {
      const text = replyLabel(turn);
      let node = part.querySelector(`:scope > [${MARK}="assistant"]`);

      if (!text) {
        if (node) node.remove();
        return;
      }

      if (!node) {
        node = document.createElement("div");
        node.setAttribute(MARK, "assistant");
        part.appendChild(node);
      }
      update(node, text, !!turn.pending);
    };

    const decorateBanner = (banner) => {
      for (const header of document.querySelectorAll(HEADER)) {
        const node = header.querySelector(`:scope > [${BANNER}]`);
        const visible = header.getClientRects().length > 0;

        if (!banner || !visible) {
          if (node) node.remove();
          continue;
        }

        if (!node) {
          const element = document.createElement("div");
          element.setAttribute(BANNER, "");
          const first = header.firstElementChild;
          header.insertBefore(element, first ? first.nextElementSibling : null);
        }

        const target = header.querySelector(`:scope > [${BANNER}]`);
        const text = `${banner.sent ? `发 ${format(banner.sent)}` : "发 —"} · 回 生成中… · 问：${banner.question}`;
        if (target && target.textContent !== text) target.textContent = text;
      }
    };

    const decorateAll = () => {
      const { turns, parts, banner } = latest;

      // Drop nodes written by an earlier version of this plugin during a hot reload.
      for (const node of document.querySelectorAll(`[${MARK}]`)) {
        const kind = node.getAttribute(MARK);
        if (kind !== "user" && kind !== "assistant") node.remove();
      }

      decorateBanner(banner);

      for (const frame of document.querySelectorAll(USER_FRAME)) decorateUser(frame, turns);

      const mounted = new Map();
      for (const part of document.querySelectorAll(TEXT_PART)) {
        mounted.set(part.getAttribute("data-timeline-part-id"), part);
      }
      for (const [id, turn] of parts) {
        const part = mounted.get(id);
        if (part) decorateAssistant(part, turn);
      }
      for (const node of document.querySelectorAll(`[${MARK}="assistant"]`)) {
        const part = node.closest(TEXT_PART);
        const id = part && part.getAttribute("data-timeline-part-id");
        if (!id || !parts.has(id)) node.remove();
      }
    };

    const schedule = () => {
      if (frameRequest) return;
      frameRequest = requestAnimationFrame(() => {
        frameRequest = 0;
        decorateAll();
      });
    };

    const relevant = (node) => {
      if (node.nodeType !== 1) return false;
      const element = node;
      // Streaming text produces many small nodes; only timeline rows and text
      // parts carry these attributes, so skip the subtree query for the rest.
      if (
        !element.hasAttribute?.("data-timeline-row") &&
        !element.hasAttribute?.("data-timeline-part-id") &&
        !element.hasAttribute?.("data-component") &&
        !element.hasAttribute?.("data-session-title")
      ) {
        return false;
      }
      if (element.matches(USER_FRAME) || element.matches(TEXT_PART) || element.matches(HEADER)) {
        return true;
      }
      return !!(
        element.querySelector(USER_FRAME) ||
        element.querySelector(TEXT_PART) ||
        element.querySelector(HEADER)
      );
    };

    observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") {
          if (
            record.target instanceof Element &&
            (record.target.matches(USER_FRAME) || record.target.matches(TEXT_PART))
          ) {
            schedule();
            return;
          }
          continue;
        }

        for (const node of record.addedNodes) {
          if (relevant(node)) {
            schedule();
            return;
          }
        }

        for (const node of record.removedNodes) {
          if (relevant(node)) {
            schedule();
            return;
          }
        }

        // A re-rendered user message content can appear without a new frame.
        if (
          record.target instanceof Element &&
          record.target.closest &&
          record.target.closest(USER_FRAME) &&
          !record.target.closest(`[${MARK}]`)
        ) {
          schedule();
          return;
        }

        // The host may rebuild the session header's children; re-insert the bar.
        if (
          record.target instanceof Element &&
          record.target.closest &&
          record.target.closest(HEADER) &&
          !record.target.closest(`[${BANNER}]`)
        ) {
          schedule();
          return;
        }
      }
    });

    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-message-id", "data-timeline-part-id"],
    });
    globalThis.__messageTimestampsObserver = observer;

    createEffect(() => {
      const next = clock();
      const changed = next.signature !== latest.signature;
      latest = next;
      if (changed) schedule();
    });

    // A virtualized row can already be mounted before the first effect runs.
    schedule();

    onCleanup(() => {
      if (observer) observer.disconnect();
      if (globalThis.__messageTimestampsObserver === observer) {
        globalThis.__messageTimestampsObserver = undefined;
      }
      if (frameRequest) cancelAnimationFrame(frameRequest);
      for (const node of document.querySelectorAll(`[${MARK}]`)) node.remove();
    });
  },
});
