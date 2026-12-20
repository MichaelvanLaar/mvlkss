/**
 * Tests for the Claude Code PreToolUse hook scripts/protect-files-hook.js
 *
 * Runs the script as Claude Code does: hook input as JSON on stdin, exit
 * code 2 (with a message on stderr) blocks the edit, exit code 0 allows it.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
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

  describe("resolves symlinks", () => {
    let root;
    let project;

    beforeAll(() => {
      root = fs.realpathSync(
        fs.mkdtempSync(path.join(os.tmpdir(), "protect-hook-")),
      );
      project = path.join(root, "project");
      fs.mkdirSync(path.join(project, "secrets"), { recursive: true });
      fs.mkdirSync(path.join(project, "src"));
      fs.writeFileSync(path.join(project, ".env"), "SECRET=1\n");
      fs.writeFileSync(path.join(project, "secrets", "key.pem"), "key\n");
      fs.writeFileSync(path.join(project, "src", "app.js"), "\n");
      fs.writeFileSync(path.join(root, ".env.production"), "SECRET=2\n");

      fs.symlinkSync(".env", path.join(project, "config-link"));
      fs.symlinkSync("secrets", path.join(project, "notes"));
      fs.symlinkSync("src/app.js", path.join(project, "app-link.js"));
      fs.symlinkSync(
        path.join(root, ".env.production"),
        path.join(project, "outside-link"),
      );
      fs.symlinkSync(project, path.join(root, "project-link"));
    });

    afterAll(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    const runIn = (filePath, projectDir = project) =>
      runHook(edit(filePath), { CLAUDE_PROJECT_DIR: projectDir });

    it("blocks a link to a .env file", () => {
      const { code, stderr } = runIn(path.join(project, "config-link"));
      expect(code).toBe(2);
      expect(stderr).toContain("BLOCK: Protected file (config-link -> .env)");
    });

    it("blocks a link to a .env file outside the project", () => {
      expect(runIn(path.join(project, "outside-link")).code).toBe(2);
    });

    it("blocks an existing file in a folder linked to secrets/", () => {
      const { code, stderr } = runIn(path.join(project, "notes", "key.pem"));
      expect(code).toBe(2);
      expect(stderr).toContain("(notes/key.pem -> secrets/key.pem)");
    });

    it("blocks a new file in a folder linked to secrets/", () => {
      expect(runIn(path.join(project, "notes", "new.txt")).code).toBe(2);
    });

    it("blocks secrets/ when the project dir itself is a symlink", () => {
      const { code } = runIn(
        path.join(project, "secrets", "key.pem"),
        path.join(root, "project-link"),
      );
      expect(code).toBe(2);
    });

    it("allows a link to an ordinary file", () => {
      const { code, stderr } = runIn(path.join(project, "app-link.js"));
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
