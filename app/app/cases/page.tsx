import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myCases, reviewOf } from "@/lib/domain/cases";
import { wardsOf } from "@/lib/domain/guardians";
import { myReviews, reviewsAbout, targetName } from "@/lib/domain/reviews";
import { dateFormat } from "@/lib/i18n/format";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.cases"))("title") };
}

export default async function CasesPage() {
  const actor = await requireActor();
  const db = getDb();
  const wards = (await wardsOf(db, actor.userId)).filter((ward) => ward.relationship.status === "verified");
  const reviews = [
    ...(await myReviews(db, actor.userId)), ...(await Promise.all(wards.map((ward) => myReviews(db, ward.relationship.minorUserId)))).flat(),
    ...(await reviewsAbout(db, actor, wards.flatMap((ward) => (ward.profile ? [ward.profile.id] : [])))),
  ];
  const ids = (type: "agency" | "model" | "photographer" | "brand") => reviews.filter((review) => review.type === type).map((review) => review.id);
  const [t, labels, format, cases] = await Promise.all([getTranslations("reviews.cases"), getTranslations("labels"), dateFormat(actor), myCases(db, { agency: ids("agency"), model: ids("model"), photographer: ids("photographer"), brand: ids("brand") })]);
  const rows = await Promise.all(cases.map(async (item) => {
    const review = (await reviewOf(db, item))!;
    return { item, review, name: await targetName(db, review) };
  }));
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      {rows.length === 0 ? <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState> : (
        <ul className="max-w-4xl border-t border-ink">
          {rows.map(({ item, review, name }) => (
            <li key={item.id} className="relative flex flex-wrap items-center justify-between gap-4 border-b border-line py-5 hover:bg-surface md:px-3">
              <div><h2 className="heading text-[1.25rem]"><Link className="decoration-gold underline-offset-4 after:absolute after:inset-0 hover:underline" href={`/app/cases/${item.id}`}>{t("caseTitle", { title: review.title })}</Link></h2><p className="mt-1 text-sm text-soft">{name}. {t("opened", { date: format.date(item.createdAt) })}.</p></div>
              <Badge tone={toneOf(item.status)}>{item.outcome ? labels(`disputeOutcome.${item.outcome}`) : labels(`case.${item.status}`)}</Badge>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
