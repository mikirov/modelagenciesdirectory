import { RatingScale } from "./rating";

export function RatingSummary({
  average, count, label, compact = false,
}: {
  average: number | null;
  count: number;
  label: string;
  compact?: boolean;
}) {
  if (count === 0) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <RatingScale value={0} dimmed label={label} />
      </span>
    );
  }
  if (average === null) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <RatingScale value={0} dimmed label={label} />
        <span className="text-sm text-soft">{count} {count === 1 ? "review" : "reviews"}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <RatingScale value={average} label={label} />
      <span className="figures font-medium" aria-hidden>{average.toFixed(1)}</span>
      {!compact ? <span className="figures text-sm text-soft" aria-hidden>({count})</span> : null}
    </span>
  );
}
