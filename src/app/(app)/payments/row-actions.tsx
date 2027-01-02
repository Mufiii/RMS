"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { MoreVertical, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** Print button plus the ⋮ menu on a transaction row. */
export function PaymentRowActions({ id, receiptNo, orderId, customerId }: { id: number; receiptNo: string; orderId: number; customerId: number }) {
  const t = useTranslations("payments");
  return (
    <span className="inline-flex items-center gap-1">
      <a
        href={`/print/receipt/${id}`}
        target="_blank"
        rel="noopener"
        aria-label={t("printRow", { no: receiptNo })}
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
      >
        <Printer />
      </a>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t("rowActions", { no: receiptNo })} />}>
          <MoreVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem render={<Link href={`/orders/${orderId}`} />}>{t("viewOrder")}</DropdownMenuItem>
          <DropdownMenuItem render={<Link href={`/customers/${customerId}`} />}>{t("viewCustomer")}</DropdownMenuItem>
          <DropdownMenuItem render={<a href={`/api/pdf/receipt/${id}`} />}>{t("downloadPdf")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
