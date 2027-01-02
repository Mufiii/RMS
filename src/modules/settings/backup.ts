import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

const STALE_AFTER_MS = 36 * 60 * 60 * 1000;

/** What deploy/backup.sh last recorded. `stale` also covers "never" and "not set up". */
export async function backupStatus(now = Date.now()): Promise<{ lastSuccess: Date | null; stale: boolean }> {
  const dir = process.env.BACKUP_DIR;
  const text = dir ? await readFile(path.join(/* turbopackIgnore: true */ dir, "last-success"), "utf8").catch(() => "") : "";
  const at = new Date(text.trim());
  const lastSuccess = Number.isNaN(at.getTime()) ? null : at;
  return { lastSuccess, stale: !lastSuccess || now - lastSuccess.getTime() > STALE_AFTER_MS };
}
