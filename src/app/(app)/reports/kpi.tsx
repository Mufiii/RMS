import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";

/** The KPI row above a tab's charts and tables: 4 across on desktop, 2 × 2 below. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">{children}</div>;
}

/** One figure: a label and a number, nothing else. */
export function Kpi({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <Card className="min-w-0 justify-between gap-2 px-4 py-3.5" data-testid={testId}>
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <span className="text-lg leading-tight font-semibold tracking-tight break-words tabular-nums sm:text-2xl min-[1440px]:text-[1.75rem]">
        {value}
      </span>
    </Card>
  );
}
