import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { Notice, Panel } from "@/components/ui/primitives";
import { countryName } from "@/lib/domain/countries";
import type { PaywallTarget, PublicSummary } from "@/lib/domain/public-directory";
import { ClaimCta } from "./claim-cta";

export async function PublicMemberSummary({
  summary, paywall, backHref, claimHref,
}: {
  summary: PublicSummary;
  paywall: PaywallTarget;
  backHref: string;
  claimHref?: string;
}) {
  const t = await getTranslations("directory.public.shared");
  return (
    <>
      <p className="mb-6"><Link className="link" href={backHref}>{t("back")}</Link></p>
      {summary.archived ? <div className="mb-8"><Notice title={t("archivedTitle")}>{t("archivedBody")}</Notice></div> : null}
      <div className="mb-10 flex flex-wrap items-start gap-6">
        {summary.imageFileId ? (
          <img
            src={`/api/media/${summary.imageFileId}`}
            alt={summary.name}
            width={240}
            height={300}
            className="aspect-[4/5] w-40 rounded-control bg-sunken object-cover md:w-56"
          />
        ) : null}
        <div>
          <h1 className="display text-[2.5rem] md:text-[3.5rem]">{summary.name}</h1>
          <p className="mt-3 text-base text-soft">{countryName(summary.country)}</p>
        </div>
      </div>
      {claimHref ? <div className="mb-8"><ClaimCta href={claimHref} namespace="public.profileClaim" /></div> : null}
      <Panel title={t("paywallTitle")}>
        <p className="max-w-[60ch]">{t("paywallBody")}</p>
        <div className="mt-5"><ButtonLink href={paywall.href}>{t(`cta.${paywall.kind}`)}</ButtonLink></div>
      </Panel>
    </>
  );
}
