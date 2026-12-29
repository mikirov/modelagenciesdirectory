import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MembershipCard } from "@/components/site/membership-card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { invoicesOf, membershipsOf } from "@/lib/domain/billing";
import { documentsOf } from "@/lib/domain/sales";
import { ROLE_PRODUCT } from "@/lib/domain/constants";
import { dateFormat } from "@/lib/i18n/format";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("membership"))("title") };
}

export default async function MembershipPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [actor, settings, { checkout, code }] = await Promise.all([requireActor(), getSettings(), searchParams]);
  const db = getDb();
  const [t, format, rows] = await Promise.all([getTranslations("membership"), dateFormat(actor), membershipsOf(db, actor.userId)]);
  if (actor.roles.length === 0) {
    return (
      <>
        <PageHeader title={t("title")} />
        <EmptyState title={t("none")} action={<ButtonLink href="/app/application">{t("apply")}</ButtonLink>}>{t("noneBody")}{code ? ` ${t("noneCode", { code: code.slice(0, 40) })}` : null}</EmptyState>
      </>
    );
  }
  const withdraw = await getTranslations("public.withdraw");
  const invoices = rows.length > 0 && !actor.isMinor ? await invoicesOf(db, actor.userId) : [];
  const documents = invoices?.length ? await documentsOf(db, actor.userId) : new Map<string, string>();
  return (
    <>
      <PageHeader title={t("title")} />
      <div className="max-w-5xl space-y-6">
        {actor.roles.map((role) => <MembershipCard key={role} actor={actor} role={role} settings={settings} membership={rows.find((row) => row.product === ROLE_PRODUCT[role])} returned={checkout} code={code} />)}
        {rows.length > 0 && !actor.isMinor ? (
          <Panel title={t("invoices")}>
            {invoices === null ? <p className="text-soft">{t("invoicesUnavailable")}</p> : invoices.length === 0 ? <p className="text-soft">{t("noInvoices")}</p> : (
              <ul className="figures divide-y divide-line">
                {invoices.map((invoice) => (
                  <li key={invoice.id} className="flex flex-wrap justify-between gap-4 py-3">
                    <span>{format.date(invoice.date)}</span>
                    <span>{new Intl.NumberFormat("en", { style: "currency", currency: invoice.currency }).format(invoice.amount / 100)}</span>
                    {documents.has(invoice.id) ? <a className="link" href={`/api/sales/${documents.get(invoice.id)}`} target="_blank" rel="noopener noreferrer">{t("document")}<span className="sr-only"> {format.date(invoice.date)}</span></a> : null}
                    {invoice.url ? <a className="link" href={invoice.url} target="_blank" rel="noopener noreferrer">{t("receipt")}<span className="sr-only"> {format.date(invoice.date)}</span></a> : <span />}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}
        {/* The online withdrawal function, reachable from the membership itself (Article 11a). */}
        {!actor.isMinor ? <p><Link className="link" href="/withdraw">{withdraw("link")}</Link></p> : null}
      </div>
    </>
  );
}
