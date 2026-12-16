import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { SupportThread } from "@/components/site/support-thread";
import { Badge, Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { isSupportTopic, supportCaseForStaff } from "@/lib/domain/support";
import { isUuid } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function AdminSupportCasePage({ params }: { params: Promise<{ id: string }> }) {
  const [actor, { id }] = await Promise.all([requireStaff("support"), params]);
  const item = isUuid(id) ? await supportCaseForStaff(getDb(), id) : null;
  if (!item) notFound();
  const [t, topics, labels] = await Promise.all([getTranslations("member.adminSupport"), getTranslations("member.support.topics"), getTranslations("labels.queue")]);
  const path = `/api/v1/admin/support/${id}`;
  const own = item.case.userId === actor.userId;
  return (
    <>
      <PageHeader title={item.case.subject} back={<Link className="link inline-flex min-h-11 items-center" href="/admin/support">{t("back")}</Link>} actions={<Badge tone={toneOf(item.case.status)}>{labels(item.case.status)}</Badge>} />
      <div className="max-w-3xl space-y-8">
        <Panel><Details columns={2} items={[{ label: t("member"), value: <>{item.name}<span className="block break-all text-soft">{item.email}</span></> }, { label: t("topic"), value: isSupportTopic(item.case.topic) ? topics(item.case.topic) : item.case.topic }]} /></Panel>
        <SupportThread actor={actor} messages={item.messages} memberName={item.name} />
        {own ? <Notice tone="caution">{t("own")}</Notice> : item.case.status === "closed" ? <Notice>{t("closed")}</Notice> : (
          <>
            <OpForm action={`${path}/reply`} submitLabel={t("reply")} success={t("sent")} resetOnSuccess fields={[{ name: "body", label: t("replyText"), help: t("replyHelp"), type: "textarea", rows: 6, required: true, maxLength: 4000 }]} />
            <OpButton action={`${path}/close`} label={t("close")} confirm={{ title: t("closeTitle"), body: t("closeBody"), confirmLabel: t("close"), fields: [{ name: "message", label: t("closeText"), type: "textarea", required: true, maxLength: 2000 }] }} />
          </>
        )}
      </div>
    </>
  );
}
