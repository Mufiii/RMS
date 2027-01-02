/** Horizontal bars as HTML rather than SVG, so long Malayalam labels wrap instead of clipping. */
export type BarItem = { key: string; label: string; value: number; text: string; color: string };

export function BarList({ items }: { items: BarItem[] }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ul className="grid gap-3" data-testid="bar-list">
      {items.map((i) => (
        <li key={i.key} data-testid={`bar-${i.key}`}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">{i.label}</span>
            <span className="shrink-0 font-medium tabular-nums">{i.text}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-muted">
            <div
              className="h-2 rounded-full"
              style={{ width: `${i.value > 0 && max > 0 ? Math.max(2, (i.value / max) * 100) : 0}%`, background: i.color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
