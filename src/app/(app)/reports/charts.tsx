"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { compactINR, formatINR } from "@/lib/money";

export type MoneyMode = "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
export type MoneySeries = { key: MoneyMode; label: string; color: string; total: number };
export type MoneyBucket = { label: string } & Record<MoneyMode, number>;

/** Money in per day or month, stacked by mode (paise), with a legend showing each mode's total. */
export function MoneyBars({ data, series }: { data: MoneyBucket[]; series: MoneySeries[] }) {
  const config = Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }])) satisfies ChartConfig;
  return (
    <>
      <ChartContainer config={config} className="h-56 w-full min-w-0">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
          <YAxis width={64} tickLine={false} axisLine={false} tickFormatter={compactINR} />
          <ChartTooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={
              <ChartTooltipContent
                formatter={(value, name) => {
                  const s = series.find((x) => x.key === name);
                  return (
                    <div className="flex w-full items-center justify-between gap-4">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <span className="size-2.5 rounded-[2px]" style={{ background: s?.color }} />
                        {s?.label ?? String(name)}
                      </span>
                      <span className="font-mono font-medium tabular-nums text-foreground">{formatINR(Number(value))}</span>
                    </div>
                  );
                }}
              />
            }
          />
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} stackId="m" fill={s.color} maxBarSize={48} isAnimationActive={false} />
          ))}
        </BarChart>
      </ChartContainer>
      <div data-testid="chart-legend" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px]" style={{ background: s.color }} aria-hidden />
            {s.label}
            <span className="font-medium tabular-nums">{formatINR(s.total)}</span>
          </span>
        ))}
      </div>
    </>
  );
}

/** Unpaid returned orders by days since the last return (paise), one bar per age band. */
export function AgeingBars({ data, seriesLabel }: { data: { label: string; value: number }[]; seriesLabel: string }) {
  const config = { value: { label: seriesLabel, color: "var(--dash-red)" } } satisfies ChartConfig;
  return (
    <ChartContainer config={config} className="h-56 w-full min-w-0">
      <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" interval={0} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis width={64} tickLine={false} axisLine={false} tickFormatter={compactINR} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={
            <ChartTooltipContent
              formatter={(value) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="size-2.5 rounded-[2px] bg-(--dash-red)" />
                    {seriesLabel}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-foreground">{formatINR(Number(value))}</span>
                </div>
              )}
            />
          }
        />
        <Bar dataKey="value" fill="var(--dash-red)" radius={[6, 6, 0, 0]} maxBarSize={56} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  );
}
