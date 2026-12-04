/** @jsxImportSource @opentui/solid */
// Session-level send/reply clock for the TUI.
//
// OpenCode v2 has no transcript-level plugin slot, so a plugin cannot put a time
// next to every message. The closest supported surface is session.composer.top:
// show the last user send time and the last assistant reply time for this session.
// The data already exists in message.time.created / message.time.completed.
import { createSignal, onCleanup } from "solid-js"
import { Plugin } from "@opencode/plugin/tui"

const pad = (value: number) => String(value).padStart(2, "0")

const sameDay = (left: number, right: number) => {
  const a = new Date(left)
  const b = new Date(right)
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

const format = (value: number, now: number) => {
  const date = new Date(value)
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  if (sameDay(value, now)) return time
  const day = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  if (date.getFullYear() === new Date(now).getFullYear()) return `${day} ${time}`
  return `${date.getFullYear()}-${day} ${time}`
}

const created = (message: any): number | undefined => message?.time?.created ?? message?.created
const completed = (message: any): number | undefined => message?.time?.completed ?? message?.completed
const isUser = (message: any) => message?.type === "user"
const isAssistant = (message: any) => message?.type === "assistant"

const EVENTS = [
  "message.updated",
  "message.removed",
  "session.message.content.updated",
  "session.inbox.enqueued",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "session.step.started",
  "session.step.ended",
  "session.step.failed",
  "session.text.ended",
  "session.reasoning.ended",
  "session.compaction.started",
  "session.compaction.ended",
  "session.compaction.failed",
]

export default Plugin.define({
  id: "message-timestamps.tui",
  setup(ctx) {
    const [revision, setRevision] = createSignal(0)
    const stops: Array<() => void> = []
    let alive = true
    let lastBump = 0
    let pendingBump: ReturnType<typeof setTimeout> | undefined

    // The clock only needs second precision. A burst of step/part events must
    // not re-render the footer once per token; trailing update keeps the last
    // event visible even when the burst ends inside the throttle window.
    const bump = () => {
      const now = Date.now()
      if (now - lastBump >= 100) {
        lastBump = now
        setRevision((value) => value + 1)
        return
      }
      if (pendingBump) return
      pendingBump = setTimeout(() => {
        pendingBump = undefined
        lastBump = Date.now()
        setRevision((value) => value + 1)
      }, 100)
    }

    // The host caches only the message window it rendered. In a long finished turn
    // the user prompt can sit outside that window, so fetch one recent page as a
    // fallback for the send time. Results are cached per session.
    const userFallback = new Map<string, number | null>()
    const userLoading = new Map<string, Promise<void>>()

    const loadLastUser = (sessionID: string) => {
      if (userFallback.has(sessionID)) return
      const pending = userLoading.get(sessionID)
      if (pending) return pending
      const task = (async () => {
        try {
          const client = ctx.client as any
          const response = await client.message.list({ sessionID, limit: 200, order: "desc" })
          const list: any[] = response?.data ?? []
          const user = list.findLast((message) => isUser(message) && created(message) !== undefined)
          if (alive) {
            userFallback.set(sessionID, user ? created(user) ?? null : null)
            bump()
          }
        } catch {
          // No client method or a transient failure only drops the fallback send time.
          if (alive) userFallback.set(sessionID, null)
        } finally {
          userLoading.delete(sessionID)
        }
      })()
      userLoading.set(sessionID, task)
      return task
    }

    for (const type of EVENTS) {
      try {
        const stop = ctx.data.on(type as never, bump)
        if (typeof stop === "function") stops.push(stop)
      } catch {
        // Older hosts may not expose every event; one missing event must not disable the clock.
      }
    }

    ctx.ui.slot({
      append: "session.composer.top",
      render: (composer: any) => {
        revision()
        const sessionID = composer?.sessionID
        if (!sessionID) return null

        let messages: any[] = []
        try {
          messages = ctx.data.session.message.list(sessionID) ?? []
        } catch {
          return null
        }
        if (!Array.isArray(messages)) messages = []

        const lastUser = messages.findLast((message) => isUser(message) && created(message) !== undefined)
        const lastAssistant = messages.findLast((message) => isAssistant(message))
        const lastUserIndex = lastUser ? messages.lastIndexOf(lastUser) : -1
        const firstAssistant =
          lastUserIndex >= 0
            ? messages.slice(lastUserIndex + 1).find((message) => isAssistant(message) && created(message) !== undefined)
            : undefined
        const sentAt = lastUser ? created(lastUser) : (userFallback.get(sessionID) ?? undefined)
        const responseRunning = Boolean(lastAssistant && completed(lastAssistant) === undefined)
        const responseAt = responseRunning
          ? (firstAssistant ? created(firstAssistant) : created(lastAssistant))
          : lastAssistant
            ? (completed(lastAssistant) ?? created(lastAssistant))
            : undefined
        if (!sentAt && !userFallback.has(sessionID)) void loadLastUser(sessionID)

        let running = responseRunning
        try {
          running = running || ctx.data.session.status(sessionID) === "running"
        } catch {
          // Status is cosmetic; keep the clock when the host does not expose it.
        }

        const now = Date.now()
        const parts: string[] = []
        if (sentAt) parts.push(`发 ${format(sentAt, now)}`)
        if (responseRunning) parts.push("回 生成中…")
        else if (responseAt) parts.push(`回 ${format(responseAt, now)}`)
        if (running && !responseRunning) parts.push("运行中")
        if (parts.length === 0) return null

        return (
          <box width="100%" flexDirection="row" justifyContent="flex-end">
            <text fg={running ? ctx.theme.text.feedback.warning.base : ctx.theme.text.muted}>
              {parts.join(" · ")}
            </text>
          </box>
        )
      },
    })

    onCleanup(() => {
      alive = false
      if (pendingBump) clearTimeout(pendingBump)
      for (const stop of stops) stop()
    })
  },
})
