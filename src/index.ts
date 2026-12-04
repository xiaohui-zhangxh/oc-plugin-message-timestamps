import { Plugin } from "@opencode/plugin"

// The TUI and GUI parts carry the behavior. The server part only gives the
// package the stable plugin id "message-timestamps"; the GUI part takes its id
// from this server part when the package is loaded.
export default Plugin.define({
  id: "message-timestamps",
  setup() {},
})
