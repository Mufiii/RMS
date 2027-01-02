import { cn } from "@/lib/utils";
import type { OrderStage } from "@/modules/orders/stage";

const STAGE_STYLE: Record<OrderStage, string> = {
  active: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  partiallyReturned: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  paymentDue: "bg-destructive/10 text-destructive",
  completed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  cancelled: "bg-muted text-muted-foreground line-through",
};

/** The order's derived status, in words, so it never relies on colour alone. */
export function OrderStageBadge({ stage, label, className }: { stage: OrderStage; label: string; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap", STAGE_STYLE[stage], className)}>
      {label}
    </span>
  );
}
