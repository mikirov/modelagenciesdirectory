import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { OpForm } from "@/components/form/op-form";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { SUPPORT_TOPICS } from "@/lib/domain/constants";
import { isSupportTopic, mySupportCases } from "@/lib/domain/support";
import { dateFormat } from "@/lib/i18n/format";
import { one, oneOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member.support"))("title") };
}

export default async function SupportPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [actor, query] = await Promise.all([requireActor(), searchParams]);
  const [t, labels, format, cases] = await Promise.all([getTranslations("member.support"), getTranslations("labels.queue"), dateFormat(actor), mySupportCases(getDb(), actor.userId)]);
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="max-w-4xl space-y-6">
        {cases.length > 0 ? (
          <Panel title={t("cases")}>
            <ul className="-my-3 divide-y divide-line">
              {cases.map((item) => (
                <li key={item.id}>
                  <Link href={`/app/support/${item.id}`} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 py-3.5 hover:underline">
                    <span className="min-w-0"><span className="block break-words font-medium">{item.subject}</span><span className="figures block text-sm text-soft">{isSupportTopic(item.topic) ? `${t(`topics.${item.topic}`)}. ` : ""}{t("updated", { date: format.date(item.updatedAt) })}</span></span>
                    <Badge tone={toneOf(item.status)}>{labels(item.status)}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel title={t("newTitle")} intro={cases.length === 0 ? t("none") : undefined}>
          <OpForm
            action="/api/v1/support" submitLabel={t("send")} redirectTo="/app/support/{id}"
            fields={[
              { name: "topic", label: t("topic"), type: "select", required: true, options: SUPPORT_TOPICS.map((value) => ({ value, label: t(`topics.${value}`) })), defaultValue: oneOf(query, "topic", SUPPORT_TOPICS) },
              { name: "subject", label: t("subject"), help: t("subjectHelp"), required: true, maxLength: 120, defaultValue: one(query, "about") === "email" ? t("emailSubject") : undefined },
              { name: "message", label: t("message"), help: t("messageHelp"), type: "textarea", rows: 6, required: true, maxLength: 4000 },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
