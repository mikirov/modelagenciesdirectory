import { getTranslations } from "next-intl/server";
import { AGENCY_DIMENSIONS, MODEL_DIMENSIONS } from "@/lib/domain/constants";

/** The idea of MAD. in one picture: two lists facing each other across the gold rule. */
export async function TwoWay() {
  const [t, labels] = await Promise.all([getTranslations("public.home.twoWay"), getTranslations("labels.dimension")]);
  return (
    <section aria-labelledby="two-way" className="bg-[#0b0b0b] text-[#f6f3ed]">
      <div className="mx-auto max-w-[84rem] px-5 py-16 md:px-10 md:py-32">
        <div className="mx-auto max-w-[44rem] text-center">
          <h2 id="two-way" className="display text-[clamp(2.5rem,9vw,5rem)]">{t("title")}</h2>
          <p className="mt-6 text-[1.0625rem] leading-relaxed text-[#cfc8bd]">{t("intro")}</p>
        </div>
        <div className="mt-14 grid md:mt-20 md:grid-cols-[1fr_auto_1fr]">
          <div className="text-center md:pr-14 md:text-right">
            <h3 className="text-[#c4ac84]">{t("left")}</h3>
            <ul className="heading mt-5 space-y-2 text-[clamp(1.375rem,2.6vw,1.875rem)]">{AGENCY_DIMENSIONS.map((item) => <li key={item}>{labels(item)}</li>)}</ul>
          </div>
          <div aria-hidden className="my-10 flex items-center justify-center gap-5 md:my-0 md:flex-col md:gap-4">
            <span className="h-px w-16 bg-[#b69a6a] md:h-auto md:w-px md:flex-1" />
            <span className="heading text-xl text-[#c4ac84]">{t("and")}</span>
            <span className="h-px w-16 bg-[#b69a6a] md:h-auto md:w-px md:flex-1" />
          </div>
          <div className="text-center md:self-center md:pl-14 md:text-left">
            <h3 className="text-[#c4ac84]">{t("right")}</h3>
            <ul className="heading mt-5 space-y-2 text-[clamp(1.375rem,2.6vw,1.875rem)]">{MODEL_DIMENSIONS.map((item) => <li key={item}>{labels(item)}</li>)}</ul>
          </div>
        </div>
        <p className="mx-auto mt-14 max-w-[48ch] text-center text-[#cfc8bd] md:mt-20">{t("never")}</p>
      </div>
    </section>
  );
}
