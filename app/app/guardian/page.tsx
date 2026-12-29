import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ApprovalSubject } from "@/components/site/approval-subject";
import { MembershipCard } from "@/components/site/membership-card";
import { OpButton } from "@/components/form/op-button";
import { Badge, Notice, PageHeader, Panel, Timeline } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { CONSENT_TYPES, REQUIRED_CONSENTS, ROLE_PRODUCT } from "@/lib/domain/constants";
import { wardsOf } from "@/lib/domain/guardians";
import { dateFormat } from "@/lib/i18n/format";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("guardian.home"))("title") };
}

export default async function GuardianHomePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [actor, settings, { checkout, code, for: codeFor }] = await Promise.all([requireActor(), getSettings(), searchParams]);
  const [t, labels, format, wards] = await Promise.all([getTranslations("guardian.home"), getTranslations("labels"), dateFormat(actor), wardsOf(getDb(), actor.userId)]);
  if (wards.length === 0) notFound();
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="max-w-4xl space-y-12">
        {wards.map((ward) => {
          const { relationship } = ward;
          const active = relationship.status === "verified";
          const open = active || relationship.status === "consented";
          const pending = ward.approvals.filter((item) => item.status === "pending");
          return (
            <section key={relationship.id} aria-label={ward.name} className="space-y-6">
              <div className="flex flex-wrap items-baseline justify-between gap-4">
                <h2 className="heading text-[1.75rem]">{ward.name}</h2>
                <Badge tone={toneOf(relationship.status)}>{labels(`guardian.${relationship.status}`)}</Badge>
              </div>
              {relationship.status === "consented" ? <Notice>{t("checkPending")}</Notice> : null}
              {ward.applications.length > 0 ? (
                <Panel title={t("applications")}>
                  <ul className="space-y-2">
                    {ward.applications.map((item) => (
                      <li key={item.id} className="flex flex-wrap justify-between gap-3"><span>{labels(`role.${item.role}`)}</span><Badge tone={toneOf(item.status)}>{labels(`application.${item.status}`)}</Badge></li>
                    ))}
                  </ul>
                </Panel>
              ) : null}
              {active ? (
                <Panel title={t("approvals")}>
                  {pending.length === 0 ? <p className="text-soft">{t("noApprovals")}</p> : (
                    <ul className="divide-y divide-line">
                      {pending.map((item) => (
                        <li key={item.id} className="space-y-4 py-5 first:pt-0 last:pb-0">
                          <ApprovalSubject subject={item.subject} subjectId={item.subjectId} />
                          <div className="flex flex-wrap gap-3">
                            <OpButton action={`/api/v1/guardian/approvals/${item.id}/decide`} body={{ approve: true }} label={t("approve")} variant="primary" />
                            <OpButton action={`/api/v1/guardian/approvals/${item.id}/decide`} body={{ approve: false }} label={t("declineItem")} confirm={{ title: t("declineItemTitle"), confirmLabel: t("declineItem"), fields: [{ name: "note", label: t("note"), type: "textarea", maxLength: 1000 }] }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              ) : null}
              {active ? ward.roles.map((role) => <MembershipCard key={role} actor={actor} role={role} settings={settings} membership={ward.memberships.find((row) => row.product === ROLE_PRODUCT[role])} returned={checkout} code={codeFor === relationship.minorUserId ? code : undefined} forWard={{ userId: relationship.minorUserId, name: ward.name }} />) : null}
              {open ? (
                <Panel title={t("consents")} intro={t("consentsIntro")}>
                  <ul className="divide-y divide-line">
                    {CONSENT_TYPES.map((type) => (
                      <li key={type} className="flex flex-wrap items-center justify-between gap-4 py-3">
                        <span className="max-w-[46ch]">{labels(`consent.${type}`)}</span>
                        {REQUIRED_CONSENTS.includes(type) ? <span className="text-sm text-soft">{t("required")}</span> : (
                          <span className="flex items-center gap-5">
                            <Badge tone={ward.consents[type] ? "positive" : "neutral"}>{ward.consents[type] ? t("allowed") : t("notAllowed")}</Badge>
                            <OpButton action={`/api/v1/guardian/relationships/${relationship.id}/consents`} body={{ type, granted: !ward.consents[type] }} label={ward.consents[type] ? t("stop") : t("allow")} variant="tertiary" />
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </Panel>
              ) : null}
              {active && ward.profile ? (
                <Panel title={t("visibility")}>
                  <p className="mb-4">{ward.profile.visibility === "members" ? t("visible") : t("hidden")}</p>
                  {ward.consents.profile_visibility || ward.profile.visibility === "members" ? (
                    <OpButton action={`/api/v1/guardian/relationships/${relationship.id}/visibility`} body={{ visibility: ward.profile.visibility === "members" ? "private" : "members" }} label={ward.profile.visibility === "members" ? t("hide") : t("show")} />
                  ) : <p className="text-soft">{t("needConsent")}</p>}
                </Panel>
              ) : null}
              <Panel title={t("history")}>
                <Timeline items={ward.history.map((item) => ({ key: item.id, title: item.granted ? t("granted", { consent: labels(`consent.${item.type}`) }) : t("refused", { consent: labels(`consent.${item.type}`) }), at: format.dateTime(item.createdAt), tone: item.granted ? "positive" : "negative" }))} />
              </Panel>
              {open ? <OpButton action={`/api/v1/guardian/relationships/${relationship.id}/withdraw`} label={t("withdraw")} variant="destructive" confirm={{ title: t("withdrawTitle"), body: t("withdrawBody"), confirmLabel: t("withdraw"), fields: [{ name: "reason", label: t("reason"), type: "textarea", maxLength: 1000 }] }} /> : null}
            </section>
          );
        })}
      </div>
    </>
  );
}
