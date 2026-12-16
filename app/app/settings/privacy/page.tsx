import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { ExportButton } from "@/components/site/export-button";
import { SettingsTabs } from "@/components/site/settings-tabs";
import { Badge, Notice, PageHeader, Panel, Tabs, Timeline } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { DATA_REQUEST_KINDS, POLICY_SLUGS, type PolicySlug } from "@/lib/domain/constants";
import { dataSubjects, guardianConsentsOf, policyConsents, requestsOf } from "@/lib/domain/privacy";
import { dateFormat } from "@/lib/i18n/format";
import { one, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member.privacy"))("title") };
}

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [actor, settings, query] = await Promise.all([requireActor(), getSettings(), searchParams]);
  const db = getDb();
  const subjects = await dataSubjects(db, actor, settings);
  const subject = subjects.find((item) => item.userId === one(query, "for")) ?? subjects[0]!;
  const forUserId = subject.forWard ? subject.userId : undefined;
  const [s, t, labels, guardian, legal, format, requests, policies, consents] = await Promise.all([
    getTranslations("app.settings"), getTranslations("member.privacy"), getTranslations("labels"), getTranslations("guardian.home"), getTranslations("legal.titles"), dateFormat(actor),
    subject.mayRead ? requestsOf(db, subject.userId) : requestsOf(db, subject.userId).then((rows) => rows.filter((row) => row.kind === "deletion" || row.kind === "restriction")),
    subject.mayRead ? policyConsents(db, subject.userId) : [], guardianConsentsOf(db, subject.userId, subject.mayRead ? undefined : actor.userId),
  ]);
  const ownLimits = subject.isMinor && !subject.forWard;
  const kinds = DATA_REQUEST_KINDS.filter((kind) => (kind === "correction" ? subject.mayRead : !ownLimits));
  const isPolicy = (slug: string): slug is PolicySlug => (POLICY_SLUGS as readonly string[]).includes(slug);
  return (
    <>
      <PageHeader title={s("title")} />
      <SettingsTabs current="privacy" />
      {subjects.length > 1 ? (
        <Tabs label={t("who")} current={subject.userId} items={subjects.map((item) => ({ key: item.userId, href: item.forWard ? `/app/settings/privacy?for=${item.userId}` : "/app/settings/privacy", label: item.forWard ? item.name : t("me") }))} />
      ) : null}
      <div className="max-w-4xl space-y-6">
        {subject.forWard ? <Notice title={t("forWard", { name: subject.name })}>{subject.mayRead ? null : t("withdrawnGuardian")}</Notice> : null}
        {subject.mayRead ? (
          <Panel title={t("exportTitle")}>
            <p className="max-w-[62ch]">{t("exportBody")}</p>
            <p className="mb-5 mt-2 max-w-[62ch] text-sm text-soft">{t("exportNote")}</p>
            <ExportButton key={subject.userId} forUserId={forUserId} label={t("export")} done={t("exported")} />
          </Panel>
        ) : null}
        <Panel title={t("requestTitle")} intro={t("requestBody")}>
          {ownLimits ? <div className="mb-6"><Notice>{t("minor")} {t("minorSupport")} <Link className="link" href="/app/support?topic=privacy">{t("minorSupportLink")}</Link></Notice></div> : null}
          <OpForm
            key={subject.userId} action="/api/v1/data-requests" submitLabel={t("send")} success={t("sent")} resetOnSuccess extra={forUserId ? { forUserId } : undefined} note={ownLimits ? undefined : t("before")}
            fields={[
              { name: "kind", label: t("kind"), type: "radio", required: true, options: kinds.map((kind) => ({ value: kind, label: t(kind), help: t(`${kind}Help`) })), defaultValue: kinds.length === 1 ? kinds[0] : undefined },
              { name: "details", label: t("details"), help: t("detailsHelp"), type: "textarea", rows: 4, maxLength: 2000, required: kinds.length === 1 },
            ]}
          />
        </Panel>
        <Panel title={t("historyTitle")}>
          {requests.length === 0 ? <p className="text-soft">{t("noHistory")}</p> : (
            <ul className="divide-y divide-line">
              {requests.map((request) => (
                <li key={request.id} className="space-y-2 py-5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <p className="font-medium">{labels(`dataRequest.${request.kind}`)}</p>
                    <Badge tone={toneOf(request.status)}>{request.kind === "export" ? t("downloaded") : labels(`queue.${request.status}`)}</Badge>
                  </div>
                  <p className="figures text-sm text-soft">{t("sentOn", { date: format.dateTime(request.createdAt) })}{request.closedAt && request.kind !== "export" ? `. ${t("closedOn", { date: format.dateTime(request.closedAt) })}` : ""}</p>
                  {request.details ? <p className="max-w-[66ch] whitespace-pre-line break-words text-soft">{request.details}</p> : null}
                  {request.resolution ? <Notice title={t("answer")}><p className="whitespace-pre-line break-words">{request.resolution}</p></Notice> : null}
                  {request.status !== "closed" && !(ownLimits && request.kind !== "correction") ? <OpButton action={`/api/v1/data-requests/${request.id}/withdraw`} label={t("takeBack")} variant="tertiary" confirm={{ title: t("takeBackTitle"), confirmLabel: t("takeBack") }} /> : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t("consentsTitle")} intro={t("consentsBody")}>
          {policies.length + consents.length === 0 ? <p className="text-soft">{t("noConsents")}</p> : (
            <div className="space-y-8">
              {consents.length ? (
                <div>
                  <h3 className="mb-4 font-semibold">{t("guardianConsents")}</h3>
                  <Timeline items={consents.map((item) => ({ key: item.id, title: guardian(item.granted ? "granted" : "refused", { consent: labels(`consent.${item.type}`) }), at: format.dateTime(item.createdAt), tone: item.granted ? "positive" : "negative" }))} />
                </div>
              ) : null}
              {policies.length ? <Timeline items={policies.map((item) => ({ key: item.id, title: t(item.granted ? "accepted" : "declined", { policy: isPolicy(item.policySlug) ? legal(item.policySlug) : item.policySlug }), at: format.dateTime(item.createdAt), detail: item.policyVersion > 0 ? t("version", { version: item.policyVersion }) : t("draftVersion"), tone: item.granted ? "positive" : "negative" }))} /> : null}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
