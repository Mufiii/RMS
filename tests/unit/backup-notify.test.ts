import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// deploy/backup.sh with pg_dump, pg_restore, rclone and curl replaced by stubs.
// On Windows the Git Bash next to git is used; plain `bash` there may be WSL.
const BASH = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash";
const posix = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const PING = "https://monitor.invalid/abc";

describe.skipIf(process.platform === "win32" && !existsSync(BASH))("backup notification", () => {
  let dir: string;

  const stub = (name: string, body: string) => writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });

  function backup(env: Record<string, string> = {}) {
    const run = spawnSync(BASH, ["-c", 'PATH="$1:$PATH" exec bash deploy/backup.sh', "_", posix(dir)], {
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: "postgresql://u:p@localhost/db?schema=public",
        BACKUP_DIR: posix(path.join(dir, "backups")),
        BACKUP_REMOTE: "remote:bucket",
        BACKUP_LOCAL_ONLY: "",
        BACKUP_PING_URL: PING,
        CALLS: posix(path.join(dir, "calls")),
        ...env,
      },
    });
    const calls = path.join(dir, "calls");
    return { status: run.status, pings: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [] };
  }

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "rms-backup-"));
    stub("pg_dump", 'for a; do case "$a" in --file=*) echo dump >"${a#--file=}";; esac; done');
    stub("pg_restore", "exit 0");
    stub("rclone", "exit 0");
    stub("curl", 'echo "${@: -1}" >>"$CALLS"');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("reports success only after the off-machine copy", () => {
    expect(backup()).toEqual({ status: 0, pings: [PING] });
  });

  it.each(["pg_dump", "pg_restore", "rclone"])("reports a failure when %s fails", (tool) => {
    stub(tool, "exit 3");
    const run = backup();
    expect(run.status).not.toBe(0);
    expect(run.pings).toEqual([`${PING}/fail`]);
  });

  it("reports a failure when there is no off-machine destination", () => {
    expect(backup({ BACKUP_REMOTE: "" })).toEqual({ status: 1, pings: [`${PING}/fail`] });
  });

  it("stays silent on a local-only rehearsal, and without a monitor", () => {
    expect(backup({ BACKUP_REMOTE: "", BACKUP_LOCAL_ONLY: "true" })).toEqual({ status: 0, pings: [] });
    expect(backup({ BACKUP_PING_URL: "" })).toEqual({ status: 0, pings: [] });
  });

  it("does not fail the backup when the monitor is unreachable", () => {
    stub("curl", "exit 7");
    expect(backup().status).toBe(0);
  });
});
