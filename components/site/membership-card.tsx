import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { Badge, Notice, Panel } from "@/components/ui/primitives";
import { getDb } from "@/lib/db";
import type { memberships } from "@/lib/db/schema";
import { subscribedPrice } from "@/lib/domain/billing";
import { needsStartRequest, ROLE_PRODUCT, type MemberRole } from "@/lib/domain/constants";
import { codeWorksLater, lookUpCodeForPage } from "@/lib/domain/code-lookup";
import type { Settings } from "@/lib/domain/settings";
import { discounted } from "@/lib/domain/subscribed-price";
import { dateFormat } from "@/lib/i18n/format";
import { formatPrice } from "@/lib/i18n/money";
import type { Actor } from "@/lib/permissions/check";
import { livePrice } from "@/lib/stripe";
import { toneOf } from "@/lib/ui/tones";

export async function MembershipCard({
  actor, role, membership, settings, returned, code, forWard,
}: {
  actor: Actor; role: MemberRole; membership: typeof memberships.$inferSelect | undefined; settings: Settings; returned?: string;
  /** A discount code the person entered, or opened a link with. */
  code?: string;
  /** Set when a guardian manages the membership of a young member. */
  forWard?: { userId: string; name: string };
}) {
  const product = ROLE_PRODUCT[role];
  const [t, labels, format, price] = await Promise.all([getTranslations("membership"), getTranslations("labels"), dateFormat(actor), livePrice(settings, product)]);
  const status = price === 0 ? "active" : (membership?.status ?? "none");
  const confirming = returned === "done" && (status === "pending" || status === "none");
  const invited = price !== 0 && status === "active" && Boolean(membership?.freePassId);
  const open = status === "none" || status === "pending" || ["cancelled", "expired", "refunded"].includes(status);
  const features = t.raw(`features.${role}`) as string[];
  const managedHere = ["active", "past_due"].includes(status) && !invited && !membership?.store && price !== 0 && !(actor.isMinor && !forWard);
  const paid = managedHere ? await subscribedPrice(getDb(), membership!.id) : null;
  const onFreeCode = paid?.now === 0;
  const undoUntil = managedHere && !onFreeCode && status === "active" && membership?.cancelAtPeriodEnd ? membership.currentPeriodEnd : null;
  const shownPrice = paid?.now ?? price;
  const entered = price && open && !confirming ? code : undefined;
  const found = entered ? await lookUpCodeForPage(getDb(), actor.userId, entered) : null;
  const codeForLater = Boolean(code && price && membership && !(actor.isMinor && !forWard) && ["active", "past_due"].includes(status)) && await codeWorksLater(getDb(), actor.userId, membership!.userId, code!);
  const offer = found === "limited" ? null : found?.discount;
  const offerFree = offer?.percent === 100;
  const offerPrice = price && offer ? formatPrice(discounted(price, offer.percent)) : "";
  const full = price ? formatPrice(price) : "";
  const manageUrl = forWard ? "/app/guardian" : "/app/membership";
  const checkoutBody = { product, ...(forWard ? { forUserId: forWard.userId } : {}), ...(offer ? { code: offer.code } : {}) };
  const payLabel = status === "none" || status === "pending" ? t("activate") : t("reactivate");
  return (
    <Panel
      title={forWard ? t("forWard", { name: forWard.name }) : labels(`product.${product}`)}
      actions={<Badge tone={toneOf(status)}>{labels(`membership.${confirming ? "pending" : status === "pending" ? "none" : status}`)}</Badge>}
    >
      <div className="grid gap-x-14 gap-y-8 md:grid-cols-[1fr_1.2fr]">
        <div>
          <p className="figures heading text-[1.75rem]">{invited || onFreeCode ? t("freeInvited")
            : offer ? (offerFree ? (offer.months === null ? t("offer.freeAlways") : t("offer.freeMonths", { months: offer.months })) : t("price", { price: offerPrice }))
            : shownPrice === null ? "" : shownPrice === 0 ? t("free") : t("price", { price: formatPrice(shownPrice) })}</p>
          {offer && !offerFree ? <p className="mt-1 text-soft">{offer.months === null ? t("offer.always", { price: full }) : t("offer.monthsThen", { months: offer.months, price: full })}</p> : null}
          {paid && !onFreeCode && paid.discountEndsAt ? <p className="mt-1 text-soft">{t("thenPrice", { date: format.date(paid.discountEndsAt), price: formatPrice(paid.full) })}</p> : null}
          <p className="mt-5 font-semibold">{t("includes")}</p>
          <ul className="mt-2 space-y-1.5">{features.map((feature) => <li key={feature} className="border-l-2 border-gold pl-3">{feature}</li>)}</ul>
        </div>
        <div className="space-y-5">
          {confirming ? <Notice role="status">{t("confirming")}</Notice> : returned === "cancelled" && open ? <Notice>{t("cancelledCheckout")}</Notice> : null}
          {codeForLater ? <Notice>{forWard ? t("codeForLaterWard", { name: forWard.name }) : t("codeForLater")}</Notice> : null}
          {status === "past_due" ? <Notice tone="negative">{t("pastDue")}</Notice> : null}
          {invited ? <p>{membership?.currentPeriodEnd ? t("freeUntil", { date: format.date(membership.currentPeriodEnd) }) : t("freeNoEnd")}</p> : null}
          {onFreeCode ? <p>{!paid.discountEndsAt ? t("freeNoEnd") : membership?.cancelAtPeriodEnd ? t("freeCodeUntil", { date: format.date(paid.discountEndsAt) }) : t("freeCodeRenews", { date: format.date(paid.discountEndsAt), price: formatPrice(paid.full) })}</p> : null}
          {!invited && !onFreeCode && membership?.currentPeriodEnd && ["active", "past_due"].includes(status) ? <p className="figures">{membership.cancelAtPeriodEnd ? t("ends", { date: format.date(membership.currentPeriodEnd) }) : t("renews", { date: format.date(membership.currentPeriodEnd) })}</p> : null}
          {price && open && !confirming ? (
            actor.isMinor && !forWard ? <Notice>{t("guardianPays")}</Notice> : (
              <>
                {offer ? (
                  <Notice tone="positive" title={t("offer.applied", { code: offer.code })}>
                    {offerFree
                      ? offer.months === null ? t("offer.freeAlwaysTerms") : t("offer.freeMonthsTerms", { months: offer.months })
                      : offer.months === null ? null : t("offer.discountTerms", { price: offerPrice, months: offer.months, full })}{" "}
                    <Link className="link" href={manageUrl}>{t("offer.remove")}</Link>
                  </Notice>
                ) : entered ? <Notice tone="caution">{t(found === "limited" ? "codeLimited" : "codeFailed")}</Notice> : null}
                <div>
                  <h3 className="font-semibold">{t(offerFree ? "offer.freeTitle" : "termsTitle")}</h3>
                  <p className="mt-1.5 text-sm text-soft">{offerFree ? null : t(offer ? "termsWithCode" : "terms")} <Link className="link" href="/legal/subscriptions">{t("termsLink")}</Link></p>
                  <p className="mt-1.5 text-sm text-soft">{t("conformity")}</p>
                  <p className="mt-1.5 text-sm text-soft">
                    {t.rich("acceptance", {
                      terms: (chunks) => <Link className="link" href="/legal/terms">{chunks}</Link>,
                      privacy: (chunks) => <Link className="link" href="/legal/privacy">{chunks}</Link>,
                    })}
                  </p>
                </div>
                {offerFree
                  ? <OpButton action="/api/v1/billing/checkout" body={checkoutBody} label={t("offer.start")} variant="primary" followUrl />
                  : needsStartRequest(product)
                  ? <OpForm action="/api/v1/billing/checkout" key={offer?.code} extra={checkoutBody} submitLabel={payLabel} followUrl fields={[{ name: "startNow", type: "checkbox", label: t("startNow"), required: true }]} />
                  : <OpButton action="/api/v1/billing/checkout" body={checkoutBody} label={payLabel} variant="primary" followUrl />}
              </>
            )
          ) : null}
          {open && !confirming && price !== 0 && !offer && !(actor.isMinor && !forWard) ? (
            <details open={entered !== undefined}>
              <summary className="link inline-flex min-h-11 cursor-pointer items-center">{t("haveCode")}</summary>
              <div className="mt-3">
                <OpForm action="/api/v1/billing/code" extra={forWard ? { forUserId: forWard.userId } : {}} submitLabel={t("useCode")} submitVariant="secondary" followUrl fields={[{ name: "code", label: t("code"), help: t("codeHelp"), required: true, maxLength: 300, autoComplete: "off" }]} />
              </div>
            </details>
          ) : null}
          {undoUntil ? <p className="text-sm text-soft">{t("undo", { date: format.date(undoUntil) })}</p> : null}
          {managedHere ? <OpButton action="/api/v1/billing/portal" body={forWard ? { forUserId: forWard.userId } : {}} label={t(undoUntil ? "keep" : "manage")} followUrl /> : null}
          {membership?.store && ["active", "past_due"].includes(status) ? <p>{t(membership.store === "app_store" ? "appStore" : "playStore")}</p> : null}
          <p className="text-sm text-soft">{t("neutral")}</p>
        </div>
      </div>
    </Panel>
  );
}
