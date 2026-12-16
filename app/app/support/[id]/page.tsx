import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { SupportThread } from "@/components/site/support-thread";
import { Badge, Notice, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { mySupportCase } from "@/lib/domain/support";
import { isUuid } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member.support"))("title") };
}

export default async function SupportCasePage({ params }: { params: Promise<{ id: string }> }) {
  const [actor, { id }] = await Promise.all([requireActor(), params]);
  const item = isUuid(id) ? await mySupportCase(getDb(), actor.userId, id) : null;
  if (!item) notFound();
  const [t, labels] = await Promise.all([getTranslations("member.support"), getTranslations("labels.queue")]);
  return (
    <>
      <PageHeader title={item.subject} back={<Link className="link inline-flex min-h-11 items-center" href="/app/support">{t("back")}</Link>} actions={<Badge tone={toneOf(item.status)}>{labels(item.status)}</Badge>} />
      <div className="max-w-3xl space-y-8">
        <SupportThread actor={actor} messages={item.messages} />
        {item.status === "closed" ? <Notice>{t("closed")}</Notice> : item.messages.at(-1)?.fromStaff ? null : <Notice>{t("waiting")}</Notice>}
        <OpForm action={`/api/v1/support/${item.id}/messages`} submitLabel={t("reply")} success={t("sent")} resetOnSuccess fields={[{ name: "body", label: t("answer"), type: "textarea", rows: 5, required: true, maxLength: 4000 }]} />
      </div>
    </>
  );
}
