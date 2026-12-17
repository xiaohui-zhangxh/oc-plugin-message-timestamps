// Desktop Psychoscript GUI for message-timestamps.
//
// Per-turn clock under each assistant turn (`发 <send time> · 回 <reply time>`, or
// `回 生成中…` while the turn runs), plus a compact running banner in the session header:
// `发 <send time> · 回 生成中… · 问：<prompt preview>`.
//
// The timestamps come from `message.time.created` / `message.time.completed`. The GUI reads
// the same session message endpoint as built-in plugins via `Server.Resource`; the resource is
// keyed on the session's `messagesVersion`, so a finished turn refreshes to its completed time.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const PAGE_LIMIT = 100;
const MAX_PAGES = 10;
const PREVIEW_LIMIT = 160;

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

const formatTime = (value, now) => {
  if (!value) return "";
  const date = new Date(value);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  if (sameDay(value, now)) return time;
  const day = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (date.getFullYear() === new Date(now).getFullYear()) return `${day} ${time}`;
  return `${date.getFullYear()}-${day} ${time}`;
};

module.exports = plugin.defineWindow((ctx) => {
  const I18n = ctx.GetService("I18n");
  const Sessions = ctx.GetService("Sessions");
  const Server = ctx.GetService("Server");
  const Timeline = ctx.GetService("Timeline");
  const System = ctx.GetService("System");

  const preview = (text) => {
    const line = (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim();
    if (!line) return I18n.T("attachment");
    return line.length > PREVIEW_LIMIT ? `${line.slice(0, PREVIEW_LIMIT - 1)}…` : line;
  };

  function sessionOf(sessionId) {
    if (!sessionId) return null;
    const direct = Sessions.Get(sessionId);
    if (direct) return direct;
    const found = Sessions.List({ server: "*" }).find((item) => item.id === sessionId);
    return found || null;
  }

  function readPage(session, path, version) {
    if (session && session.serverId) {
      return Server.Resource(path, version, { server: session.serverId });
    }
    return Server.Resource(path, version);
  }

  // Locate the turn anchored at `messageId` (the turn's first assistant message) in the
  // session's messages. Returns its user prompt send time and its last assistant step's
  // completed time. Pages newest-first until both are known or the history runs out.
  function turnTimes(session, sessionId, messageId) {
    if (!session || !sessionId || !messageId) return null;
    const server = session.serverId;
    let path = `/api/session/${Server.EncodeUri(sessionId)}/message?limit=${PAGE_LIMIT}&order=desc`;
    let pageVersion = session.messagesVersion;
    const newestFirst = [];
    let targetIndex = -1;
    let sendAt;
    let sawLoading = false;
    let pages = 0;

    while (pages < MAX_PAGES) {
      const res = server
        ? Server.Resource(path, pageVersion, { server })
        : Server.Resource(path, pageVersion);
      if (res && res.status === "loading") sawLoading = true;
      const json = res && res.json;
      if (!json || typeof json !== "object" || !Array.isArray(json.data)) break;

      for (const message of json.data) {
        if (!message || typeof message !== "object") continue;
        if (targetIndex < 0 && message.id === messageId) {
          targetIndex = newestFirst.length;
        }
        newestFirst.push(message);
      }

      if (targetIndex >= 0) {
        for (let i = targetIndex + 1; i < newestFirst.length; i++) {
          const item = newestFirst[i];
          if (item && item.type === "user") {
            sendAt = item.time && item.time.created;
            break;
          }
        }
        if (sendAt !== undefined) break;
      }

      const nextCursor =
        json.cursor &&
        typeof json.cursor === "object" &&
        typeof json.cursor.next === "string" &&
        json.cursor.next !== ""
          ? json.cursor.next
          : null;
      if (nextCursor == null) break;

      // Older pages rarely change; the newest page carries the session's version.
      path = `/api/session/${Server.EncodeUri(sessionId)}/message?limit=${PAGE_LIMIT}&cursor=${Server.EncodeUri(nextCursor)}`;
      pageVersion = 0;
      pages += 1;
    }

    if (targetIndex < 0) return sawLoading ? { loading: true } : null;

    // Messages newer than the anchor sit at lower indexes in the descending list. Walk
    // forward in time until the next user prompt to find the turn's last assistant step.
    let lastAssistant = null;
    for (let i = targetIndex - 1; i >= 0; i--) {
      const item = newestFirst[i];
      if (!item) continue;
      if (item.type === "user") break;
      if (item.type === "assistant") lastAssistant = item;
    }
    if (!lastAssistant) lastAssistant = newestFirst[targetIndex];
    const completedAt =
      lastAssistant && lastAssistant.time
        ? lastAssistant.time.completed !== undefined
          ? lastAssistant.time.completed
          : lastAssistant.time.created
        : undefined;

    return { sendAt, completedAt };
  }

  function turnFallback(sessionId, messageId, completed) {
    let turns = [];
    try {
      turns = Timeline.Turns(sessionId) || [];
    } catch {
      return null;
    }
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i];
      if (!turn || turn.role !== "assistant" || turn.messageId !== messageId) continue;
      let sendAt;
      for (let j = i - 1; j >= 0; j--) {
        if (turns[j] && turns[j].role === "user") {
          sendAt = turns[j].timestamp;
          break;
        }
      }
      return { sendAt, completedAt: completed ? turn.timestamp : undefined };
    }
    return null;
  }

  const textStyle = {
    size: 11,
    weight: "regular",
    lineHeight: 16,
    tracking: 0.05,
    tabular: true,
    noWrap: true,
  };

  function clockRow(sendAt, completedAt, running) {
    const now = System.Now();
    const children = [];
    if (sendAt) {
      children.push(
        ui.text(`${I18n.T("send")} ${formatTime(sendAt, now)}`, {
          key: "send",
          ...textStyle,
          color: "text-faint",
        })
      );
    }
    if (sendAt) {
      children.push(ui.text(" · ", { key: "dot", ...textStyle, color: "text-faint" }));
    }
    children.push(
      ui.text(running ? `${I18n.T("reply")} ${I18n.T("replying")}` : `${I18n.T("reply")} ${formatTime(completedAt, now)}`, {
        key: "reply",
        ...textStyle,
        color: running ? "status-warning" : "text-faint",
      })
    );
    return ui.row({ key: "clock", w: "full", justify: "end", align: "center", pr: 2 }, children);
  }

  ctx.AddSlot({
    id: "footer",
    at: "session.message.footer",
    order: 10,
    render(view, props) {
      const sessionId = props.sessionId;
      const messageId = props.messageId;
      if (!sessionId || !messageId) return null;
      const session = sessionOf(sessionId);
      const completed = props.completed === true;
      const locale = I18n.Locale().id;

      let times = null;
      let exact = false;
      if (!completed) {
        times = session ? turnTimes(session, sessionId, messageId) : null;
        if (!times) times = turnFallback(sessionId, messageId, false);
      } else {
        times = session ? turnTimes(session, sessionId, messageId) : null;
        if (times && times.completedAt !== undefined) {
          exact = true;
        } else {
          times = turnFallback(sessionId, messageId, true);
        }
      }
      if (!times) return null;
      if (times.loading) return null;
      if (completed && times.completedAt === undefined && !exact) return null;

      const version = [
        completed ? "done" : "running",
        times.sendAt === undefined ? "" : String(times.sendAt),
        times.completedAt === undefined ? "" : String(times.completedAt),
        locale,
      ].join("|");

      return view.Memo(`message-timestamps-footer-${sessionId}-${messageId}`, version, () => {
        if (!completed) {
          const running = clockRow(times.sendAt, undefined, true);
          return running;
        }
        if (!times.completedAt) return null;
        return clockRow(times.sendAt, times.completedAt, false);
      });
    },
  });

  ctx.AddSlot({
    id: "clock",
    at: "session.header",
    order: 5,
    render(view, props) {
      const sessionId = props.sessionId;
      if (!sessionId) return null;
      const session = sessionOf(sessionId);
      if (!session || !session.busy) return null;

      let turns = [];
      try {
        turns = Timeline.Turns(sessionId) || [];
      } catch {
        return null;
      }
      if (turns.length === 0) return null;

      const last = turns[turns.length - 1];
      let live = false;
      if (last && last.role === "user") live = true;
      else if (last && last.role === "assistant" && !last.completed) live = true;
      if (!live) return null;

      let lastUser = null;
      for (let i = turns.length - 1; i >= 0; i--) {
        if (turns[i] && turns[i].role === "user") {
          lastUser = turns[i];
          break;
        }
      }
      if (!lastUser) return null;

      const compact = props.compact === true;
      const locale = I18n.Locale().id;
      const now = System.Now();
      const sent = lastUser.timestamp ? formatTime(lastUser.timestamp, now) : "—";
      const question = preview(lastUser.text);
      const label = compact
        ? `${I18n.T("send")} ${sent} · ${I18n.T("reply")} ${I18n.T("replying")}`
        : `${I18n.T("send")} ${sent} · ${I18n.T("reply")} ${I18n.T("replying")} · ${I18n.T("ask")}${question}`;
      const version = [
        sessionId,
        compact ? "compact" : "full",
        locale,
        String(session.version),
        String(lastUser.timestamp || 0),
        lastUser.text || "",
      ].join("|");

      return view.Memo(`message-timestamps-header-${sessionId}`, version, () =>
        ui.text(label, {
          key: "clock",
          size: 11,
          weight: "regular",
          lineHeight: 16,
          tracking: 0.05,
          tabular: true,
          color: "text-weaker",
          noWrap: true,
          truncate: true,
          maxW: compact ? 210 : 440,
          help: label,
        })
      );
    },
  });
});
