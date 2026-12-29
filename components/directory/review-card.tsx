import { getTranslations } from "next-intl/server";
import { Notice } from "@/components/ui/primitives";
import { RatingScale } from "@/components/ui/rating";
import type { AgencyDimension } from "@/lib/domain/constants";
import type { PublishedReview } from "@/lib/domain/published-reviews";
import { dateFormat } from "@/lib/i18n/format";

export async function ReviewCard({ review, subject, actions }: { review: PublishedReview; subject?: React.ReactNode; actions?: React.ReactNode }) {
  const [t, labels, ui, format, yesNo] = await Promise.all([getTranslations("directory.review"), getTranslations("labels"), getTranslations("ui"), dateFormat(), getTranslations("reviews.yesNo")]);
  // Month and year are enough context, and make it harder to work out who wrote it.
  const month = (value: string) => new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
  const period = review.endedOn ? (month(review.startedOn) === month(review.endedOn) ? month(review.startedOn) : t("range", { start: month(review.startedOn), end: month(review.endedOn) })) : t("present", { start: month(review.startedOn) });
  return (
    <article className="grid gap-x-12 gap-y-6 border-b border-line py-9 first:pt-0 last:border-0 lg:grid-cols-[1fr_20rem]">
      <div>
        {subject ? <div className="mb-3">{subject}</div> : null}
        <h3 className="heading text-[1.375rem]">{review.title}</h3>
        <p className="mt-1.5 text-sm text-soft">{t("by", { role: labels(`role.${review.reviewerRole}`), relationship: labels(`relationship.${review.kind}`).toLowerCase() })}. {t("period", { period })}.</p>
        {review.status === "disputed" ? <div className="mt-4"><Notice tone="caution">{t("disputed")}</Notice></div> : null}
        <p className="mt-4 max-w-[68ch] whitespace-pre-line break-words text-base">{review.body}</p>
        {review.response ? (
          <div className="mt-6 border-l-[3px] border-gold pl-5">
            <p className="font-semibold">{t("reply")}</p>
            <p className="mt-1.5 max-w-[66ch] whitespace-pre-line break-words">{review.response}</p>
          </div>
        ) : null}
        {review.answers?.length ? (
          <ul className="mt-5 flex flex-wrap gap-2">
            {review.answers.map((item) => (
              <li key={item.question} className="rounded-control bg-sunken px-3 py-1.5 text-sm">
                {yesNo(item.question as "informed_rate")}: <strong>{item.answer ? "Yes" : "No"}</strong>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center gap-x-5 text-sm text-soft">
          {review.publishedAt ? <span>{t("published", { date: format.date(review.publishedAt) })}</span> : null}
          {review.version > 1 ? <span>{t("amended")}</span> : null}
          {actions}
        </div>
      </div>
      <ul aria-label={t("scores")} className="space-y-2">
        {review.scores.map((item) => {
          const label = labels(`dimension.${item.dimension as AgencyDimension}`);
          return (
            <li key={item.dimension} className="grid grid-cols-[1fr_auto_1rem] items-center gap-3 text-sm">
              <span>{label}</span>
              <RatingScale value={item.score} label={ui("ratingLabel", { category: label, score: item.score })} />
              <span aria-hidden className="figures text-right font-medium">{item.score}</span>
            </li>
          );
        })}
      </ul>
    </article>
  );
}
