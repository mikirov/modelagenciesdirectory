/**
 * Ratings are drawn as a measured scale from 1 to 5, not as stars: MAD. is a
 * professional register, and stars read as a consumer review site.
 */
export function RatingScale({ value, label, wide = false }: { value: number; label: string; wide?: boolean }) {
  const width = 160;
  const x = ((Math.min(5, Math.max(1, value)) - 1) / 4) * width;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`-3 0 ${width + 6} 12`}
      className={wide ? "h-3 w-full max-w-64" : "h-3 w-24 shrink-0 sm:w-28"}
      preserveAspectRatio={wide ? "none" : undefined}
    >
      <line x1="0" x2={width} y1="6" y2="6" className="stroke-line" strokeWidth="1.5" />
      {[0, 1, 2, 3, 4].map((tick) => (
        <line key={tick} x1={(tick * width) / 4} x2={(tick * width) / 4} y1="3" y2="9" className="stroke-control" strokeWidth="1" />
      ))}
      <line x1="0" x2={x} y1="6" y2="6" className="stroke-ink" strokeWidth="3" />
      <rect x={x - 2} y="0.5" width="4" height="11" className="fill-gold" />
    </svg>
  );
}

export interface CategoryScore {
  key: string;
  label: string;
  average: number | null;
}

export function RatingBreakdown({
  categories,
  scoreLabel,
  notShown,
}: {
  categories: CategoryScore[];
  scoreLabel: (label: string, value: string) => string;
  notShown: string;
}) {
  return (
    <ul className="space-y-3">
      {categories.map((category) => (
        <li key={category.key} className="grid grid-cols-[1fr_auto_2.25rem] items-center gap-4">
          <span>{category.label}</span>
          {category.average === null ? (
            <span className="text-sm text-soft">{notShown}</span>
          ) : (
            <RatingScale value={category.average} label={scoreLabel(category.label, category.average.toFixed(1))} />
          )}
          <span aria-hidden className="figures text-right font-medium">
            {category.average === null ? "" : category.average.toFixed(1)}
          </span>
        </li>
      ))}
    </ul>
  );
}
