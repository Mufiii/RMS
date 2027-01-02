import Link from "next/link";
import { cn } from "@/lib/utils";

/** Segmented link tabs for a list filter (All / Active / Inactive …). Works without JavaScript. */
export function FilterTabs({
  label,
  tabs,
  className,
  variant = "segmented",
}: {
  label: string;
  tabs: { key: string; label: string; href: string; active: boolean; count?: number }[];
  className?: string;
  /** "underline" sits flat inside a card, above a table. */
  variant?: "segmented" | "underline";
}) {
  const underline = variant === "underline";
  return (
    <nav
      aria-label={label}
      className={cn("inline-flex w-fit max-w-full flex-wrap text-sm", underline ? "gap-5" : "gap-1 rounded-lg bg-muted p-1", className)}
    >
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "inline-flex min-h-8 items-center gap-1.5 font-medium transition-colors duration-150",
            underline ? "border-b-2 py-2" : "rounded-md px-3 py-1",
            t.active
              ? underline
                ? "border-primary text-primary"
                : "bg-card text-primary shadow-[0_1px_2px_oklch(0.2_0.02_262/0.12)]"
              : cn("text-muted-foreground hover:text-foreground", underline && "border-transparent"),
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cn("rounded-full px-1.5 text-xs tabular-nums", t.active ? "bg-accent" : "bg-background")}>{t.count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
