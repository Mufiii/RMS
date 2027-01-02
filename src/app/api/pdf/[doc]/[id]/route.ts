import type { NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import type { Permission } from "@/lib/permissions";
import { requireActionPermission } from "@/modules/auth/session";
import { renderPdf } from "@/modules/print/pdf";

const DOCS: Record<string, { permission: Permission; name: (id: number) => Promise<string | null> }> = {
  statement: {
    permission: "statement.print",
    name: async (id) => {
      const o = await db.rentalOrder.findUnique({ where: { id }, select: { orderNo: true } });
      return o ? `Statement ${o.orderNo}` : null;
    },
  },
  receipt: {
    permission: "receipt.print",
    name: async (id) => (await db.payment.findUnique({ where: { id }, select: { receiptNo: true } }))?.receiptNo ?? null,
  },
};

/** The link opens in the same tab, so a failure needs a page with a way on, not a bare 500. */
async function pdfFailed(printPath: string) {
  const t = await getTranslations("print");
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t("pdfFailed")}</title><body style="font-family: sans-serif; padding: 24px">
<p>${t("pdfFailed")}</p><p><a href="${printPath}">${t("openPrintView")}</a></p>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

/** GET /api/pdf/{statement|receipt}/{id} → the print page as a PDF, e.g. for sharing on WhatsApp. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/pdf/[doc]/[id]">) {
  const { doc, id: rawId } = await ctx.params;
  const spec = DOCS[doc];
  const id = Number(rawId);
  if (!spec || !Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  try {
    await requireActionPermission(spec.permission);
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    throw e;
  }
  const docName = await spec.name(id);
  if (!docName) return new Response("Not found", { status: 404 });

  const settings = await db.settings.findUnique({ where: { id: 1 }, select: { printPaperWidthMm: true } });
  // The server renders its own page over loopback. Never derive this from the
  // request's Host header (client-controlled → SSRF). INTERNAL_BASE_URL overrides it.
  const base = process.env.INTERNAL_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
  let pdf: Uint8Array;
  try {
    pdf = await renderPdf(`${base}/print/${doc}/${id}`, req.headers.get("cookie") ?? "", settings?.printPaperWidthMm ?? 80);
  } catch (e) {
    console.error(new Date().toISOString(), "PDF rendering failed", doc, id, e);
    return pdfFailed(`/print/${doc}/${id}`);
  }
  const file = `${docName.replace(/[^\w.-]+/g, "-")}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
