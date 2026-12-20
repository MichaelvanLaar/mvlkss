#!/usr/bin/env node
// Claude Code PreToolUse hook: block edits to protected files.
//
// Claude Code passes hook input as JSON on stdin; the target file's path is in
// `tool_input.file_path` (usually absolute). Exit code 2 blocks the tool call
// and shows the stderr message to Claude.
//
// Protected: .env and .env.* files anywhere, and everything under secrets/.
// Matching is case-insensitive, because macOS and Windows file systems treat
// `.ENV` and `.env` as the same file.
//
// If the input can't be read, the hook warns on stderr but allows the edit
// (fail-open): the `permissions.deny` rules in .claude/settings.json are the
// primary protection, and a crashing hook must not block every edit.

const path = require("node:path");

function warn(reason) {
  process.stderr.write(
    `WARNING: protect-files hook could not check this edit (${reason})\n`,
  );
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  let filePath;
  try {
    filePath = JSON.parse(input).tool_input?.file_path;
  } catch {
    warn("hook input is not valid JSON");
    return;
  }
  if (!filePath) {
    warn("no tool_input.file_path in hook input");
    return;
  }

  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const relative = path
    .relative(projectDir, path.resolve(projectDir, filePath))
    .split(path.sep)
    .join("/");
  const name = path.basename(filePath).toLowerCase();
  const relativeLower = relative.toLowerCase();

  const isEnvFile = name === ".env" || name.startsWith(".env.");
  const isSecret =
    relativeLower === "secrets" || relativeLower.startsWith("secrets/");

  if (isEnvFile || isSecret) {
    process.stderr.write(`BLOCK: Protected file (${relative})\n`);
    process.exit(2);
  }
});
