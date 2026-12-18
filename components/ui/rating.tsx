const STAR = "M12 2.5l2.9 6.4 7 .8-5.2 4.7 1.45 6.9L12 17.8l-6.15 3.5 1.45-6.9L2.1 9.7l7-.8z";

/**
 * Five stars, Champagne on Stone, as on the brand sheet. Part of a star is filled
 * for a part score, so 4.2 and 4.8 look different. The number is always written
 * beside it: gold alone is too pale to carry the meaning.
 */
export function RatingScale({ value, label, wide = false, dimmed = false }: { value: number; label: string; wide?: boolean; dimmed?: boolean }) {
  const score = dimmed ? 0 : Math.min(5, Math.max(0, value));
  return (
    <span role="img" aria-label={label} className={`inline-flex shrink-0 ${wide ? "gap-1.5" : "gap-0.5"} ${dimmed ? "opacity-55" : ""}`}>
      {[0, 1, 2, 3, 4].map((index) => {
        const part = Math.min(1, Math.max(0, score - index));
        return (
          <svg key={index} aria-hidden viewBox="0 0 24 24" className={wide ? "size-7" : "size-[1.125rem]"}>
            <path d={STAR} className="fill-line" />
            {/* Cut from the right, so no id is needed for a clip path. */}
            {part > 0 ? <path d={STAR} className="fill-gold" style={part < 1 ? { clipPath: `inset(0 ${(1 - part) * 100}% 0 0)` } : undefined} /> : null}
          </svg>
        );
      })}
    </span>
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
            <span className="col-span-2 flex items-center justify-end gap-2">
              <span className="text-sm text-soft">{notShown}</span>
              <RatingScale value={0} dimmed label={`${category.label}: ${notShown}`} />
            </span>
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
