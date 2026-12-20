/**
 * Tests for the Claude Code PreToolUse hook scripts/protect-files-hook.js
 *
 * Runs the script as Claude Code does: hook input as JSON on stdin, exit
 * code 2 (with a message on stderr) blocks the edit, exit code 0 allows it.
 */

import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

const HOOK = path.resolve(__dirname, "../../scripts/protect-files-hook.js");
const PROJECT_DIR = "/project";

function runHook(input, env = {}) {
  const result = spawnSync(process.execPath, [HOOK], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: PROJECT_DIR, ...env },
  });
  return { code: result.status, stderr: result.stderr };
}

const edit = (filePath) => ({
  tool_name: "Edit",
  tool_input: { file_path: filePath },
});

describe("protect-files hook", () => {
  describe("blocks protected files", () => {
    it.each([
      ["/project/.env", ".env"],
      ["/project/.env.local", ".env.local"],
      ["/project/.env.production", ".env.production"],
      ["/project/site/config/.env", "site/config/.env"],
      ["/project/secrets/key.pem", "secrets/key.pem"],
      ["/project/secrets/nested/token.txt", "secrets/nested/token.txt"],
      ["secrets/relative.txt", "secrets/relative.txt"],
      ["/project/.ENV", ".ENV"],
      ["/project/.Env.Local", ".Env.Local"],
      ["/project/Secrets/key.pem", "Secrets/key.pem"],
    ])("%s", (filePath, relative) => {
      const { code, stderr } = runHook(edit(filePath));
      expect(code).toBe(2);
      expect(stderr).toContain(`BLOCK: Protected file (${relative})`);
    });
  });

  describe("allows other files", () => {
    it.each([
      "/project/site/config/config.php",
      "/project/src/js/environment.js",
      "/project/.envrc",
      "/project/secrets-notes.md",
      "/project/site/secrets/readme.md",
    ])("%s", (filePath) => {
      const { code, stderr } = runHook(edit(filePath));
      expect(code).toBe(0);
      expect(stderr).toBe("");
    });
  });

  describe("allows unusable input but warns on stderr", () => {
    it.each([
      ["empty input", "", "not valid JSON"],
      ["invalid JSON", "not json", "not valid JSON"],
      ["no tool_input", { tool_name: "Edit" }, "no tool_input.file_path"],
      [
        "no file_path",
        { tool_input: { command: "ls" } },
        "no tool_input.file_path",
      ],
    ])("%s", (_label, input, reason) => {
      const { code, stderr } = runHook(input);
      expect(code).toBe(0);
      expect(stderr).toContain("WARNING: protect-files hook could not check");
      expect(stderr).toContain(reason);
    });
  });
});
