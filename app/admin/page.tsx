import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ADMIN_QUEUES, visibleAreas } from "@/components/site/admin-shell";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { waitingWork } from "@/lib/domain/waiting";
import { dateFormat } from "@/lib/i18n/format";

export default async function AdminHome() {
  const actor = await requireStaff();
  const [t, p, format, work] = await Promise.all([getTranslations("admin"), getTranslations("platform.waiting"), dateFormat(actor), waitingWork(getDb(), visibleAreas(actor, ADMIN_QUEUES))]);
  const total = work.reduce((sum, item) => sum + item.count, 0);
  return (
    <>
      <PageHeader title={t("nav.home")} intro={t("home.intro")} />
      {total === 0 ? <div className="mb-8"><EmptyState title={t("home.empty")} /></div> : null}
      <ul className="max-w-3xl divide-y divide-line border-y border-line">
        {work.map(({ queue, count, oldest }) => (
          <li key={queue}>
            <Link href={`/admin/${queue}`} className="group flex min-h-16 flex-col justify-center gap-x-6 gap-y-1 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <span className="heading text-[1.25rem] group-hover:underline group-hover:decoration-gold group-hover:underline-offset-4">{t(`nav.${queue}`)}</span>
              <span className="figures sm:text-right">
                {count > 0 ? <span className="font-medium">{t("home.waiting", { count })}</span> : <span className="text-soft">{p("nothing")}</span>}
                {oldest ? <span className="block text-sm text-soft">{p("oldest", { date: format.date(oldest) })}</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
