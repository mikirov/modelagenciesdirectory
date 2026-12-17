import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Details, Notice, PageHeader, Panel, Timeline } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { STAFF_ROLES, type MemberRole, type StaffRole } from "@/lib/domain/constants";
import { personDetail } from "@/lib/domain/people";
import { dateFormat } from "@/lib/i18n/format";
import { canStaff } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("users");
  const detail = await personDetail(getDb(), (await params).id);
  if (!detail) notFound();
  const [t, common, labels, format, relationships] = await Promise.all([getTranslations("platform.people"), getTranslations("admin.common"), getTranslations("labels"), dateFormat(actor), getTranslations("admin.relationships")]);
  const { person, photoFileId, roles, staff, applications, memberships, agencies, history, passkeyCount } = detail;
  const own = person.id === actor.userId;
  const manageStaff = canStaff(actor, "staff");
  const maySuspend = !own && (manageStaff || staff.length === 0);
  const mayAddRelationship = person.emailVerified && canStaff(actor, "relationships");
  const path = `/api/v1/admin/users/${person.id}`;
  const reason: FieldSpec = { name: "reason", label: common("reason"), help: t("reasonHelp"), type: "textarea", required: true, maxLength: 2000 };
  const given = staff.map((item) => item.role);
  const event = (action: string, details: Record<string, unknown>): string => {
    if (action === "role.revoke") return t("event.revoke", { role: labels(`role.${details.role as MemberRole}`) });
    if (action === "staff.grant") return t("event.grant", { role: labels(`staffRole.${details.role as StaffRole}`) });
    if (action === "staff.revoke") return t("event.unstaff", { role: labels(`staffRole.${details.role as StaffRole}`) });
    return action === "account.suspend" ? t("event.suspend") : t("event.restore");
  };

  return (
    <>
      <PageHeader
        back={<Link className="link" href="/admin/users">{t("back")}</Link>}
        title={(
          <span className="inline-flex items-center gap-3">
            {photoFileId ? <img src={`/api/media/${photoFileId}`} alt={person.name} width={56} height={56} loading="lazy" className="size-14 shrink-0 rounded-control bg-sunken object-cover ring-1 ring-line" /> : null}
            {person.name}
          </span>
        )}
        intro={<Badge tone={person.suspendedAt ? "negative" : person.emailVerified ? "positive" : "caution"}>{person.suspendedAt ? t("statuses.suspended") : person.emailVerified ? t("active") : t("statuses.unconfirmed")}</Badge>}
        actions={!maySuspend && !mayAddRelationship ? null : (
          <>
            {mayAddRelationship ? <ButtonLink variant="secondary" href={`/admin/relationships/new?subjectId=${person.id}`}>{relationships("addForPerson")}</ButtonLink> : null}
            {!maySuspend ? null : person.suspendedAt
              ? <OpButton action={`${path}/restore`} label={t("restore")} variant="primary" confirm={{ title: t("restoreTitle"), body: t("restoreBody"), confirmLabel: t("restore"), fields: [reason] }} />
              : <OpButton action={`${path}/suspend`} label={t("suspend")} variant="destructive" confirm={{ title: t("suspendTitle"), body: t("suspendBody"), confirmLabel: t("suspend"), fields: [reason] }} />}
          </>
        )}
      />
      <div className="space-y-6">
        {own ? <Notice tone="caution">{t("ownAccount")}</Notice> : maySuspend ? null : <Notice>{t("staffAccount")}</Notice>}
        {person.suspendedAt ? <Notice tone="negative" title={t("suspendedSince", { date: format.dateTime(person.suspendedAt) })}>{t("suspendedBody")}</Notice> : null}
        <div className="grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <Panel title={t("access")}>
              <Details columns={2} items={[
                { label: t("email"), value: <>{person.email}<span className="block text-sm text-soft">{person.emailVerified ? t("emailConfirmed") : t("emailOpen")}</span></> },
                { label: t("joined"), value: format.date(person.createdAt) },
                { label: t("twoFactor"), value: person.twoFactorEnabled ? t("on") : t("off") },
                { label: t("passkeys"), value: t("passkeyCount", { count: passkeyCount }) },
                agencies.length > 0 && { label: t("agencies"), value: <ul>{agencies.map((agency) => <li key={agency.id}>{canStaff(actor, "claims") ? <Link className="link" href={`/admin/agencies/${agency.id}`}>{agency.name}</Link> : agency.name}</li>)}</ul> },
              ]} />
            </Panel>
            <Panel title={t("roles")}>
              {roles.length === 0 ? <p className="text-soft">{t("none")}</p> : (
                <ul className="divide-y divide-line">
                  {roles.map((item) => {
                    const role = labels(`role.${item.role}`);
                    return (
                      <li key={item.role} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                        <div><p className="font-medium">{role}</p><p className="text-sm text-soft">{item.revokedAt ? t("revoked", { date: format.date(item.revokedAt) }) : t("granted", { date: format.date(item.grantedAt) })}</p></div>
                        {item.revokedAt || own ? null : <OpButton action={`${path}/roles/${item.role}/revoke`} label={t("revokeLabel", { role })} variant="tertiary" confirm={{ title: t("revokeTitle", { role }), body: t("revokeBody"), confirmLabel: t("revoke"), fields: [{ ...reason, label: common("message"), help: t("revokeReasonHelp") }] }} />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
            <Panel title={t("applications")}>
              {applications.length === 0 ? <p className="text-soft">{t("noApplications")}</p> : (
                <ul className="divide-y divide-line">
                  {applications.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="space-y-1"><p className="font-medium">{labels(`role.${item.role}`)}</p><Badge tone={toneOf(item.status)}>{labels(`application.${item.status}`)}</Badge></div>
                      {canStaff(actor, "applications") ? <Link className="link py-2.5" href={`/admin/applications/${item.id}`}>{t("openApplication")}<span className="sr-only">: {labels(`role.${item.role}`)}</span></Link> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title={t("memberships")} intro={t("membershipNote")}>
              {memberships.length === 0 ? <p className="text-soft">{t("noMemberships")}</p> : (
                <ul className="space-y-3">{memberships.map((item) => <li key={item.product} className="flex flex-wrap items-center justify-between gap-3"><span>{labels(`product.${item.product}`)}</span><Badge tone={toneOf(item.status)}>{labels(`membership.${item.status}`)}</Badge></li>)}</ul>
              )}
            </Panel>
          </div>
          <div className="space-y-6">
            {manageStaff || staff.length > 0 ? (
              <Panel title={t("staffTitle")} intro={t("staffIntro")}>
                <div className="space-y-6">
                  {staff.length === 0 ? <p className="text-soft">{t("noStaff")}</p> : (
                    <ul className="divide-y divide-line">
                      {staff.map((item) => {
                        const role = labels(`staffRole.${item.role}`);
                        return (
                          <li key={item.role} className="space-y-2 py-3 first:pt-0 last:pb-0">
                            <p className="font-medium">{role}</p>
                            <p className="text-sm text-soft">{t(`staffHelp.${item.role}`)} {t("granted", { date: format.date(item.grantedAt) })}.</p>
                            {manageStaff && !own ? <OpButton action={`${path}/staff-roles/${item.role}/revoke`} label={t("revokeLabel", { role })} variant="tertiary" confirm={{ title: t("staffRevokeTitle", { role }), body: t("staffRevokeBody"), confirmLabel: t("revoke"), fields: [reason] }} /> : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {staff.length > 0 && !person.twoFactorEnabled && passkeyCount === 0 ? <Notice tone="caution">{t("staffWaiting")}</Notice> : null}
                  {manageStaff && !own && given.length < STAFF_ROLES.length ? (
                    <div className="space-y-4 border-t border-line pt-6">
                      <h3 className="heading text-[1.1875rem]">{t("grant")}</h3>
                      <OpForm
                        key={given.join()} action={`${path}/staff-roles`} submitLabel={t("grantSubmit")} success={t("grantSuccess")} note={t("grantNote")}
                        fields={[{ name: "role", label: t("staffRole"), type: "radio", required: true, options: STAFF_ROLES.filter((role) => !given.includes(role)).map((value) => ({ value, label: labels(`staffRole.${value}`), help: t(`staffHelp.${value}`) })) }, reason]}
                      />
                    </div>
                  ) : null}
                </div>
              </Panel>
            ) : null}
            <Panel title={t("history")}>
              {history.length === 0 ? <p className="text-soft">{t("noHistory")}</p> : (
                <Timeline items={history.map((item) => ({
                  key: String(item.id), title: event(item.action, item.details), at: `${format.dateTime(item.createdAt)}, ${t("by", { name: item.actor ?? common("system") })}`, detail: item.reason ? <p className="whitespace-pre-line break-words">{item.reason}</p> : null,
                  tone: item.action === "account.restore" || item.action === "staff.grant" ? "positive" : "negative",
                }))} />
              )}
            </Panel>
          </div>
        </div>
      </div>
    </>
  );
}
