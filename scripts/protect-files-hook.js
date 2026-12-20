#!/usr/bin/env node
// Claude Code PreToolUse hook: block edits to protected files.
//
// Claude Code passes hook input as JSON on stdin; the target file's path is in
// `tool_input.file_path` (usually absolute). Exit code 2 blocks the tool call
// and shows the stderr message to Claude.
//
// Protected: .env and .env.* files anywhere, and everything under secrets/.
// Matching is case-insensitive, because macOS and Windows file systems treat
// `.ENV` and `.env` as the same file. Symlinks are resolved too, so a link
// pointing at a protected file (or a linked folder pointing into secrets/)
// is blocked as well: both the path as given and its real target are checked.
//
// If the input can't be read, the hook warns on stderr but allows the edit
// (fail-open): the `permissions.deny` rules in .claude/settings.json are the
// primary protection, and a crashing hook must not block every edit.

const fs = require("node:fs");
const path = require("node:path");

function warn(reason) {
  process.stderr.write(
    `WARNING: protect-files hook could not check this edit (${reason})\n`,
  );
}

// Resolve symlinks. A file that doesn't exist yet (a Write creating it) is
// resolved through its closest existing parent folder.
function realPath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    const parent = path.dirname(p);
    if (parent === p) return p;
    return path.join(realPath(parent), path.basename(p));
  }
}

function check(baseDir, absolute) {
  const relative = path.relative(baseDir, absolute).split(path.sep).join("/");
  const name = path.basename(absolute).toLowerCase();
  const relativeLower = relative.toLowerCase();
  const isEnvFile = name === ".env" || name.startsWith(".env.");
  const isSecret =
    relativeLower === "secrets" || relativeLower.startsWith("secrets/");
  return { relative, protected: isEnvFile || isSecret };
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
  const absolute = path.resolve(projectDir, filePath);

  const given = check(projectDir, absolute);
  const resolved = check(realPath(projectDir), realPath(absolute));

  if (given.protected || resolved.protected) {
    const target =
      resolved.relative !== given.relative ? ` -> ${resolved.relative}` : "";
    process.stderr.write(
      `BLOCK: Protected file (${given.relative}${target})\n`,
    );
    process.exit(2);
  }
});
