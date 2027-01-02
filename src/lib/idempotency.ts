import { createHash } from "node:crypto";
import { z } from "zod";
import { DomainError } from "./errors";
import type { Tx } from "./tx";

/** The key the server put in the form (a hidden `requestId` field). */
export function readRequestId(formData: FormData): string {
  const parsed = z.uuid().safeParse(formData.get("requestId"));
  if (!parsed.success) throw new DomainError("request.invalid");
  return parsed.data;
}

/**
 * Runs a write once per request key. The key is claimed in the same transaction
 * as the write: a second submit waits on the primary key until the first
 * commits, then gets that result back. A refused write rolls the claim back, so
 * the same form can be corrected and sent again. The same key with different
 * data is refused rather than silently answered with the old record.
 *
 * `what` identifies the request (action, user, input). `requestId` is only
 * omitted by scripts and tests; every form action passes one.
 */
export async function once<T extends { id: number }>(
  tx: Tx,
  requestId: string | undefined,
  what: unknown,
  load: (id: number) => Promise<T>,
  run: () => Promise<T>,
): Promise<T> {
  if (!requestId) return run();
  const fingerprint = createHash("sha256").update(JSON.stringify(what)).digest("hex");
  const claimed = await tx.$executeRaw`
    INSERT INTO "request_keys" ("id", "fingerprint") VALUES (${requestId}::uuid, ${fingerprint})
    ON CONFLICT ("id") DO NOTHING`;
  if (claimed === 0) {
    const first = await tx.requestKey.findUniqueOrThrow({ where: { id: requestId } });
    if (first.fingerprint !== fingerprint || first.resultId === null) throw new DomainError("request.alreadySaved");
    return load(first.resultId);
  }
  const result = await run();
  await tx.requestKey.update({ where: { id: requestId }, data: { resultId: result.id } });
  return result;
}
