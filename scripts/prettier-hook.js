#!/usr/bin/env node
// Claude Code PostToolUse hook: format the file that was just edited.
//
// Claude Code passes hook input as JSON on stdin; the edited file's path is in
// `tool_input.file_path`. Formatting only that file (instead of the whole
// project) keeps unrelated files untouched. Files listed in .prettierignore
// are skipped by Prettier, and --ignore-unknown skips unsupported file types.
// The hook never fails the tool call: formatting is best-effort.

const { spawnSync } = require("node:child_process");

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  let filePath;
  try {
    filePath = JSON.parse(input || "{}").tool_input?.file_path;
  } catch {
    return;
  }
  if (!filePath) return;

  // --no-install: use the project's Prettier only, never download one.
  // cwd: resolve .prettierignore and config from the project root.
  spawnSync(
    "npx",
    ["--no-install", "prettier", "--write", "--ignore-unknown", filePath],
    { cwd: process.env.CLAUDE_PROJECT_DIR || process.cwd(), stdio: "ignore" },
  );
});
