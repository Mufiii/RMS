import { Check } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type ProgressStep = { key: "issued" | "returned" | "invoiced" | "paid"; done: boolean; detail: string };

/**
 * Where the order is in its life: issued → all returned → invoiced → paid.
 * Done steps get a green tick, the first open step is the current one (blue),
 * later steps stay muted. Each step carries a one-line detail in plain words.
 */
export async function OrderProgress({ steps }: { steps: ProgressStep[] }) {
  const t = await getTranslations("orders");
  const current = steps.findIndex((s) => !s.done);
  return (
    <Card className="mb-5 px-5 py-4" data-testid="order-progress">
      <ol aria-label={t("progressLabel")} className="grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-4 md:gap-0">
        {steps.map((s, i) => {
          const state = s.done ? "done" : i === current ? "current" : "todo";
          return (
            <li key={s.key} aria-current={state === "current" ? "step" : undefined} className="relative flex items-start gap-3 md:pr-4">
              {/* Connector to the next step (desktop only). */}
              {i < steps.length - 1 && (
                <span
                  aria-hidden
                  className={cn("absolute top-4 right-0 left-11 hidden h-0.5 rounded-full md:block", s.done ? "bg-(--dash-green)/40" : "bg-border")}
                />
              )}
              <span
                className={cn(
                  "relative z-10 grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ring-4 ring-card",
                  state === "done" && "bg-(--dash-green) text-white",
                  state === "current" && "bg-primary text-primary-foreground shadow-[0_2px_8px_-2px_oklch(0.5_0.2_262/0.5)]",
                  state === "todo" && "border border-input bg-card text-muted-foreground",
                )}
              >
                {state === "done" ? <Check className="size-4" strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <span className="relative z-10 grid min-w-0 gap-0.5 bg-card pr-2">
                <span className={cn("text-sm leading-snug font-semibold", state === "todo" && "text-muted-foreground")}>
                  {t(`progress.${s.key}`)}
                  <span className="sr-only"> ({t(`progressState.${state}`)})</span>
                </span>
                <span className="text-[13px] leading-snug text-muted-foreground tabular-nums">{s.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
