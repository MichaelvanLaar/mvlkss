#!/usr/bin/env node
// Claude Code PreToolUse hook: block edits to protected files.
//
// Claude Code passes hook input as JSON on stdin; the target file's path is in
// `tool_input.file_path` (usually absolute). Exit code 2 blocks the tool call
// and shows the stderr message to Claude.
//
// Protected: .env and .env.* files anywhere, and everything under secrets/.

const path = require("node:path");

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

  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const relative = path
    .relative(projectDir, path.resolve(projectDir, filePath))
    .split(path.sep)
    .join("/");
  const name = path.basename(filePath);

  const isEnvFile = name === ".env" || name.startsWith(".env.");
  const isSecret = relative === "secrets" || relative.startsWith("secrets/");

  if (isEnvFile || isSecret) {
    process.stderr.write(`BLOCK: Protected file (${relative})\n`);
    process.exit(2);
  }
});
