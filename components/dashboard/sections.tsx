import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { NotificationLink } from "@/components/site/notification-link";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Panel } from "@/components/ui/primitives";
import { getDb, schema } from "@/lib/db";
import { isNotificationType, notificationsOf } from "@/lib/domain/account";
import { agenciesByIds, recentlyViewed, savedAgencyIds, type PublicAgency } from "@/lib/domain/agencies";
import { membershipsOf } from "@/lib/domain/billing";
import { ROLE_PRODUCT } from "@/lib/domain/constants";
import { countryName } from "@/lib/domain/countries";
import { reportTotals, type Section, type Step } from "@/lib/domain/dashboard";
import { myRelationships } from "@/lib/domain/relationships";
import { myReviews, targetName } from "@/lib/domain/reviews";
import { isFree, type Settings } from "@/lib/domain/settings";
import { dateFormat } from "@/lib/i18n/format";
import { can, type Actor } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

interface Props { actor: Actor; settings: Settings }

/** The amount stays text all the way, so nothing is rounded on the way to the page. */
const exactMoney = (amount: string, currency: string) => new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "code" }).format(amount as Intl.StringNumericLiteral);

function Part({ title, more, children }: { title: string; more?: { href: string; label: string }; children: ReactNode }) {
  return (
    <Panel title={title} className="h-full" actions={more ? <Link href={more.href} className="link inline-flex min-h-11 items-center text-sm">{more.label}</Link> : null}>
      {children}
    </Panel>
  );
}

function Nothing({ title, children, action }: { title?: string; children: ReactNode; action?: { href: string; label: string } }) {
  return (
    <div>
      {title ? <p className="font-medium">{title}</p> : null}
      <p className="max-w-[52ch] text-soft">{children}</p>
      {action ? <ButtonLink variant="secondary" className="mt-4" href={action.href}>{action.label}</ButtonLink> : null}
    </div>
  );
}

/** One whole row to press, with the status in words on the right. */
function Row({ href, title, note, aside }: { href: string; title: ReactNode; note?: ReactNode; aside?: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex min-h-14 flex-wrap items-center justify-between gap-x-5 gap-y-1 py-3 hover:underline">
        <span className="min-w-0"><span className="block break-words font-medium">{title}</span>{note ? <span className="block text-sm text-soft">{note}</span> : null}</span>
        {aside}
      </Link>
    </li>
  );
}
const LIST = "-my-3 divide-y divide-line";

export async function Steps({ actor, steps, quiet = false }: { actor: Actor; steps: Step[]; quiet?: boolean }) {
  const [t, format] = await Promise.all([getTranslations("member.home"), dateFormat(actor)]);
  if (steps.length === 0) return quiet ? null : <p className="text-soft">{t("noSteps")}</p>;
  return (
    <section aria-labelledby="next-steps">
      <h2 id="next-steps" className="caps mb-4 text-[1.0625rem]">{t("steps")}</h2>
      <ul className="divide-y divide-line rounded-card bg-surface ring-1 ring-line">
        {steps.map((step, index) => (
          <li key={index}>
            <Link href={step.href} className="group flex items-center justify-between gap-5 px-5 py-4 md:px-7">
              <span className="min-w-0">
                <span className="block break-words font-semibold decoration-gold underline-offset-4 group-hover:underline">
                  {"name" in step ? t(`step.${step.key}`, { name: step.name }) : "count" in step ? t(`step.${step.key}`, { count: step.count }) : t(`step.${step.key}`)}
                </span>
                <span className="mt-0.5 block text-soft">{step.key === "replies" ? t("step.repliesBody", { date: format.date(step.until) }) : t(`step.${step.key}Body`)}</span>
              </span>
              <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0 fill-none stroke-soft stroke-[1.5]"><path d="m9 5 7 7-7 7" /></svg>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Totals({ actor }: Props) {
  const [t, totals] = await Promise.all([getTranslations("member.home.totals"), reportTotals(getDb(), actor.userId)]);
  if (totals.length === 0) return <Part title={t("title")}><Nothing title={t("empty")} action={{ href: "/app/reports", label: t("add") }}>{t("emptyBody")}</Nothing></Part>;
  return (
    <Part title={t("title")} more={{ href: "/app/reports", label: t("all") }}>
      <ul className="divide-y divide-line">
        {totals.map((total) => (
          <li key={total.currency} className="py-4 first:pt-0">
            <dl className="grid grid-cols-2 gap-4">
              <div className="min-w-0"><dt className="text-sm text-soft">{t("received")}</dt><dd className="figures mt-0.5 break-words text-[1.1875rem] font-medium">{exactMoney(total.received, total.currency)}</dd></div>
              <div className="min-w-0"><dt className="text-sm text-soft">{t("outstanding")}</dt><dd className="figures mt-0.5 break-words text-[1.1875rem] font-medium">{exactMoney(total.outstanding, total.currency)}</dd></div>
            </dl>
            <p className="mt-1 text-sm text-soft">{t("count", { count: total.reports })}</p>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-soft">{t("note")}</p>
    </Part>
  );
}

async function Reviews({ actor }: Props) {
  const db = getDb();
  const [t, labels, format, all] = await Promise.all([getTranslations("member.home.reviews"), getTranslations("labels.review"), dateFormat(actor), myReviews(db, actor.userId)]);
  if (all.length === 0) return <Part title={t("title")}><Nothing title={t("empty")} action={{ href: "/app/relationships", label: t("action") }}>{t("emptyBody")}</Nothing></Part>;
  const rows = await Promise.all(all.slice(0, 4).map(async (review) => ({ review, name: await targetName(db, review) })));
  return (
    <Part title={t("title")} more={{ href: "/app/reviews", label: t("all") }}>
      <ul className={LIST}>{rows.map(({ review, name }) => <Row key={review.id} href="/app/reviews" title={t("about", { name })} note={format.date(review.submittedAt)} aside={<Badge tone={toneOf(review.status)}>{labels(review.status)}</Badge>} />)}</ul>
    </Part>
  );
}

async function Relationships({ actor, settings }: Props) {
  const [t, labels, rows] = await Promise.all([getTranslations("member.home.relationships"), getTranslations("labels"), myRelationships(getDb(), actor.userId)]);
  if (rows.length === 0) {
    return <Part title={t("title")}>{can(actor, "browse_models", settings) ? <Nothing title={t("empty")} action={{ href: "/app/models", label: t("action") }}>{t("emptyBody")}</Nothing> : <Nothing title={t("empty")}>{t("closed")}</Nothing>}</Part>;
  }
  return (
    <Part title={t("title")} more={{ href: "/app/relationships", label: t("all") }}>
      <ul className={LIST}>{rows.slice(0, 4).map((row) => <Row key={row.id} href="/app/relationships" title={row.targetName} note={labels(`relationship.${row.kind}`)} aside={<Badge tone={toneOf(row.status)}>{labels(`decision.${row.status}`)}</Badge>} />)}</ul>
    </Part>
  );
}

async function Agency({ actor, settings }: Props) {
  const [t, agencies] = await Promise.all([getTranslations("member.home.agency"), agenciesByIds(getDb(), actor.agencyIds, settings)]);
  if (agencies.length === 0) return <Part title={t("title")}><Nothing title={t("none")} action={{ href: "/app/organisation", label: t("claim") }}>{t("noneBody")}</Nothing></Part>;
  return (
    <Part title={t("title")} more={{ href: "/app/organisation", label: t("open") }}>
      <ul className={LIST}>{agencies.map((agency) => <Row key={agency.id} href={`/agencies/${agency.slug}`} title={agency.name} note={t("reviews", { count: agency.reputation.count })} aside={<Badge tone={agency.businessVerified ? "positive" : "neutral"}>{agency.businessVerified ? t("verified") : t("unverified")}</Badge>} />)}</ul>
    </Part>
  );
}

const AgencyRows = ({ agencies }: { agencies: PublicAgency[] }) => (
  <ul className={LIST}>{agencies.map((agency) => <Row key={agency.id} href={`/app/agencies/${agency.slug}`} title={agency.name} note={`${agency.city}, ${countryName(agency.country)}`} />)}</ul>
);
/** The query sorts by name. Here the newest comes first. */
const inOrder = (ids: string[], agencies: PublicAgency[]) => ids.flatMap((id) => agencies.filter((agency) => agency.id === id)).slice(0, 4);

async function Saved({ actor, settings }: Props) {
  const db = getDb();
  const [t, ids] = await Promise.all([getTranslations("member.home.saved"), savedAgencyIds(db, actor.userId)]);
  const agencies = inOrder(ids, await agenciesByIds(db, ids.slice(0, 8), settings));
  if (agencies.length === 0) return <Part title={t("title")}><Nothing title={t("empty")} action={{ href: "/app/agencies", label: t("action") }}>{t("emptyBody")}</Nothing></Part>;
  return <Part title={t("title")} more={{ href: "/app/saved", label: t("all") }}><AgencyRows agencies={agencies} /></Part>;
}

async function Recent({ actor, settings }: Props) {
  const db = getDb();
  const [t, ids] = await Promise.all([getTranslations("member.home.recent"), recentlyViewed(db, actor.userId, 8)]);
  const agencies = inOrder(ids, await agenciesByIds(db, ids, settings));
  return <Part title={t("title")}>{agencies.length === 0 ? <Nothing>{t("empty")}</Nothing> : <AgencyRows agencies={agencies} />}</Part>;
}

export async function Notices({ actor }: Pick<Props, "actor">) {
  const [t, text, m, format, { rows }] = await Promise.all([getTranslations("member.home.notices"), getTranslations("notifications"), getTranslations("member.notifications"), dateFormat(actor), notificationsOf(getDb(), actor.userId, 1, 3)]);
  return (
    <Part title={t("title")} more={rows.length ? { href: "/app/notifications", label: t("all") } : undefined}>
      {rows.length === 0 ? <Nothing>{t("empty")}</Nothing> : (
        <ul className={LIST}>
          {rows.map((row) => (
            <li key={row.id}>
              <NotificationLink id={row.id} href={row.href} unread={!row.readAt} className="block py-3 hover:underline">
                <span className={`block ${row.readAt ? "" : "font-semibold"}`}>{isNotificationType(row.type) ? text(row.type) : m("unknown")}</span>
                <span className="figures mt-0.5 flex flex-wrap items-center gap-x-4 text-sm text-soft">{format.date(row.createdAt)}{row.readAt ? null : <Badge tone="caution">{m("unread")}</Badge>}</span>
              </NotificationLink>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

async function Membership({ actor, settings }: Props) {
  const [t, labels, format, rows] = await Promise.all([getTranslations("member.home.membership"), getTranslations("labels"), dateFormat(actor), membershipsOf(getDb(), actor.userId)]);
  return (
    <Part title={t("title")}>
      <ul className={LIST}>
        {actor.roles.map((role) => {
          const product = ROLE_PRODUCT[role];
          const row = rows.find((item) => item.product === product);
          const free = isFree(settings, product);
          const status = free ? "active" : row && row.status !== "pending" ? row.status : "none";
          const until = !free && row?.currentPeriodEnd && ["active", "past_due"].includes(row.status) ? t(row.cancelAtPeriodEnd ? "ends" : "renews", { date: format.date(row.currentPeriodEnd) }) : free ? t("free") : null;
          return <Row key={role} href="/app/membership" title={labels(`product.${product}`)} note={until} aside={<Badge tone={toneOf(status)}>{labels(`membership.${status}`)}</Badge>} />;
        })}
      </ul>
    </Part>
  );
}

async function Privacy({ actor }: Props) {
  const t = await getTranslations("member.home.privacy");
  return (
    <Part title={t("title")}>
      <p className="text-soft">{t("body")}</p>
      <p className="mt-2 flex flex-wrap gap-x-6"><Link className="link inline-flex min-h-11 items-center" href="/app/settings/privacy">{t("open")}</Link>{actor.hasIndividualProfile ? <Link className="link inline-flex min-h-11 items-center" href="/app/profile">{t("profile")}</Link> : null}</p>
    </Part>
  );
}

export const SECTIONS: Record<Exclude<Section, "steps">, (props: Props) => Promise<ReactNode>> = {
  totals: Totals, reviews: Reviews, relationships: Relationships, agency: Agency, saved: Saved, recent: Recent, notices: Notices, membership: Membership, privacy: Privacy,
};

/** Status and next step for each application that is still going on. */
export async function Progress({ actor }: { actor: Actor }) {
  const rows = await getDb().select().from(schema.applications).where(eq(schema.applications.userId, actor.userId)).orderBy(desc(schema.applications.updatedAt));
  const [t, labels, format] = await Promise.all([getTranslations("member.home.progress"), getTranslations("labels"), dateFormat(actor)]);
  return rows.filter((row) => !(actor.roles as readonly string[]).includes(row.role)).map((row) => {
    const edit = row.status === "draft" ? t("continue") : row.status === "info_requested" ? t("respond") : ["rejected", "withdrawn"].includes(row.status) ? t("reapply") : null;
    return (
      <Panel key={row.id} title={labels(`role.${row.role}`)} actions={<Badge tone={toneOf(row.status)}>{labels(`application.${row.status}`)}</Badge>}>
        {row.submittedAt && row.status !== "draft" ? <p className="figures text-sm text-soft">{t("sent", { date: format.date(row.submittedAt) })}</p> : null}
        <h3 className="mt-3 font-semibold">{t("next")}</h3>
        <p className="mt-1 max-w-[60ch]">{t(row.status)}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          {edit ? <ButtonLink variant={["rejected", "withdrawn"].includes(row.status) ? "secondary" : "primary"} href={`/app/apply/${row.role}`}>{edit}</ButtonLink> : null}
          {row.status === "draft" ? null : <ButtonLink variant={edit ? "tertiary" : "secondary"} href="/app/application">{t("open")}</ButtonLink>}
        </div>
      </Panel>
    );
  });
}
