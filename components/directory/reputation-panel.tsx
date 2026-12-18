import { getTranslations } from "next-intl/server";
import { RatingBreakdown, RatingScale } from "@/components/ui/rating";
import type { AgencyDimension } from "@/lib/domain/constants";
import type { Reputation } from "@/lib/domain/reputation";

/** The average never stands alone: the number of reviews and every category are always beside it. */
export async function ReputationPanel({ reputation, minimum }: { reputation: Reputation; minimum: number }) {
  const [t, labels, ui] = await Promise.all([getTranslations("directory"), getTranslations("labels.dimension"), getTranslations("ui")]);
  return (
    <div className="grid gap-x-16 gap-y-8 md:grid-cols-[15rem_1fr]">
      <div>
        {reputation.average !== null ? (
          <>
            <p className="figures text-[3rem] font-medium leading-none">{reputation.average.toFixed(1)}</p>
            <div className="mt-4"><RatingScale wide value={reputation.average} label={t("average", { score: reputation.average.toFixed(1), count: reputation.count })} /></div>
            <p className="mt-3 text-soft">{t("reviews", { count: reputation.count })}</p>
          </>
        ) : (
          <>
            <p className="text-base font-medium">{t("reviews", { count: reputation.count })}</p>
            <div className="mt-3"><RatingScale wide value={0} dimmed label={t("reviews", { count: reputation.count })} /></div>
            <p className="mt-3 text-sm text-soft">{t("averageFrom", { minimum })}</p>
          </>
        )}
      </div>
      <div>
        <h3 className="mb-4 font-semibold">{t("profile.categories")}</h3>
        <RatingBreakdown
          notShown={ui("ratingNotShown")} scoreLabel={(category, score) => ui("ratingLabel", { category, score })}
          categories={reputation.categories.map((item) => ({ key: item.dimension, label: labels(item.dimension as AgencyDimension), average: item.average }))}
        />
      </div>
    </div>
  );
}
