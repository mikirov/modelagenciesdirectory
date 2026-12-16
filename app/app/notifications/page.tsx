import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";
import { NotificationLink } from "@/components/site/notification-link";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader, Pagination } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isNotificationType, NOTIFICATIONS_PER_PAGE, notificationsOf } from "@/lib/domain/account";
import { dateFormat } from "@/lib/i18n/format";
import { pageOf, type Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member.notifications"))("title") };
}

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireActor();
  const page = pageOf(await searchParams);
  const [t, text, format, { rows, total, unread }] = await Promise.all([getTranslations("member.notifications"), getTranslations("notifications"), dateFormat(actor), notificationsOf(getDb(), actor.userId, page)]);
  const pageCount = Math.max(1, Math.ceil(total / NOTIFICATIONS_PER_PAGE));
  return (
    <>
      <PageHeader title={t("title")} intro={total > 0 ? t("intro", { count: unread }) : undefined} actions={unread > 0 ? <OpButton action="/api/v1/notifications/read-all" label={t("readAll")} /> : null} />
      {rows.length === 0 ? <EmptyState title={t("empty")} action={<ButtonLink href="/app">{t("back")}</ButtonLink>}>{t("emptyBody")}</EmptyState> : (
        <ul className="max-w-4xl divide-y divide-line border-y border-line">
          {rows.map((row) => {
            const words = isNotificationType(row.type) ? text(row.type) : t("unknown");
            return (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-6 py-1.5">
                <NotificationLink id={row.id} href={row.href} unread={!row.readAt} className="min-w-0 flex-1 basis-72 py-3 hover:underline">
                  <span className={`block ${row.readAt ? "" : "font-semibold"}`}>{words}</span>
                  <span className="figures mt-1 flex flex-wrap items-center gap-x-4 text-sm text-soft">
                    {row.readAt ? null : <Badge tone="caution">{t("unread")}</Badge>}
                    <time dateTime={row.createdAt.toISOString()}>{format.dateTime(row.createdAt)}</time>
                  </span>
                </NotificationLink>
                {row.readAt ? null : <OpButton action={`/api/v1/notifications/${row.id}/read`} label={t("read")} ariaLabel={t("readThis", { text: words })} variant="tertiary" className="!text-sm" />}
              </li>
            );
          })}
        </ul>
      )}
      <div className="max-w-4xl">
        <Pagination page={page} pageCount={pageCount} hrefFor={(next) => `/app/notifications?page=${next}`} labels={{ nav: t("pages"), previous: t("previous"), next: t("next"), position: t("position", { page, total: pageCount }) }} />
      </div>
    </>
  );
}
