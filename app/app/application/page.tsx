import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AgencyInvitePanel } from "@/components/applications/agency-invite-panel";
import { OpButton } from "@/components/form/op-button";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, Notice, PageHeader, Panel, Timeline } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { AGENCY_INVITE_DAYS, ownerAgencyInviteStatus } from "@/lib/domain/agency-invites";
import { applicationEventsFor, myApplications } from "@/lib/domain/applications";
import { waitingFreePass } from "@/lib/domain/free-passes";
import { dateFormat } from "@/lib/i18n/format";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("apply.status"))("title") };
}

export default async function ApplicationPage() {
  const actor = await requireActor();
  const db = getDb();
  const [t, labels, format, rows, freePass] = await Promise.all([getTranslations("apply"), getTranslations("labels"), dateFormat(actor), myApplications(db, actor.userId), waitingFreePass(db, actor.userId)]);
  const withEvents = await Promise.all(rows.map(async (row) => {
    const snapshot = typeof row.answers.motherAgencyName === "string" ? row.answers.motherAgencyName
      : typeof row.answers.newAgencyName === "string" ? row.answers.newAgencyName : null;
    const selectedId = typeof row.answers.motherAgencyId === "string" && /^[0-9a-f-]{36}$/i.test(row.answers.motherAgencyId) ? row.answers.motherAgencyId : null;
    const selected = row.role === "represented_model" && !snapshot && selectedId
      ? (await db.select({ name: schema.agencyProfiles.name }).from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, selectedId)).limit(1))[0]?.name ?? null
      : null;
    const invite = await ownerAgencyInviteStatus(db, row);
    return {
      ...row,
      events: await applicationEventsFor(db, row.id),
      invite,
      agencyName: row.role === "represented_model" ? invite?.agencyName ?? snapshot ?? selected : null,
    };
  }));

  if (rows.length === 0) {
    return (
      <>
        <PageHeader title={t("status.title")} />
        <EmptyState title={t("status.none")} action={<ButtonLink href="/app/apply">{t("title")}</ButtonLink>}>{t("status.noneBody")}</EmptyState>
      </>
    );
  }
  const canStartAnother = actor.roles.length === 0 && rows.every((row) => ["rejected", "withdrawn"].includes(row.status));
  return (
    <>
      <PageHeader title={t("status.title")} actions={canStartAnother ? <ButtonLink variant="secondary" href="/app/apply">{t("status.applyMore")}</ButtonLink> : undefined} />
      <div className="max-w-4xl space-y-6">
        {withEvents.map((row) => {
          const last = row.events.at(-1);
          const active = row.status === "approved" && (actor.activeRoles as readonly string[]).includes(row.role);
          const agencyName = row.agencyName;
          const inviteCopy = row.invite && row.invite.state !== "eligible" ? ({
            claimed: t("status.invite.claimed"),
            archived: t("status.invite.archived"),
            pending_claim: t("status.invite.pending"),
            unavailable: t("status.invite.unavailable"),
          } as const)[row.invite.state] : null;
          return (
            <Panel key={row.id} title={labels(`role.${row.role}`)} actions={<Badge tone={toneOf(row.status)}>{labels(`application.${row.status}`)}</Badge>}>
              <div className="space-y-6">
                <p>{active ? t("status.approvedActive") : t(`status.messages.${row.status}`)}</p>
                {freePass && ["draft", "awaiting_guardian", "submitted", "under_review", "info_requested"].includes(row.status) ? <Notice tone="positive" title={t("status.freeTitle")}>{t("status.freeBody")}</Notice> : null}
                {agencyName ? <p className="text-soft">{t("status.agency", { name: agencyName })}</p> : null}
                {last?.message && ["info_requested", "rejected"].includes(row.status) ? <Notice tone="caution" title={t("status.from")}>{last.message}</Notice> : null}
                {row.invite ? (
                  row.invite.state === "eligible" ? (
                    <div className="rounded-control bg-sunken p-5">
                      <h3 className="font-semibold">{t("status.invite.title")}</h3>
                      {row.invite.inviteUsed ? <p className="mt-1 text-sm text-soft">{t("status.invite.lastUsed")}</p>
                        : row.invite.inviteExpired ? <p className="mt-1 text-sm text-soft">{t("status.invite.lastExpired")}</p> : null}
                      <div className="mt-4">
                        <AgencyInvitePanel applicationId={row.id} hasLink={row.invite.hasInvite} days={AGENCY_INVITE_DAYS} />
                      </div>
                    </div>
                  ) : (
                    <Notice tone="caution" title={t("status.invite.title")}>{inviteCopy}</Notice>
                  )
                ) : null}
                <div className="flex flex-wrap gap-3">
                  {row.status === "approved" ? <ButtonLink href={active ? "/app" : "/app/membership"}>{active ? t("status.openMembership") : t("status.activate")}</ButtonLink> : null}
                  {["draft", "info_requested"].includes(row.status) ? <ButtonLink href={`/app/apply/${row.role}`}>{row.status === "draft" ? t("continue") : t("status.respond")}</ButtonLink> : null}
                  {actor.roles.length === 0 && ["rejected", "withdrawn"].includes(row.status) ? <ButtonLink variant="secondary" href={`/app/apply/${row.role}`}>{t("status.reapply")}</ButtonLink> : null}
                  {row.status === "awaiting_guardian" ? <OpButton action="/api/v1/guardian/invitations/resend" label={t("status.resend")} /> : null}
                  {row.status === "draft" ? (
                    <OpButton
                      action={`/api/v1/applications/${row.id}/withdraw`}
                      label={t("status.discard")}
                      variant="tertiary"
                      confirm={{ title: t("status.discardTitle"), body: t("status.discardBody"), confirmLabel: t("status.discard") }}
                    />
                  ) : null}
                </div>
                {row.events.length > 0 ? (
                  <div>
                    <h3 className="mb-4 font-semibold">{t("status.history")}</h3>
                    <Timeline items={row.events.map((event) => ({ key: event.id, title: labels(`application.${event.toStatus}`), at: format.dateTime(event.createdAt), detail: event.message, tone: toneOf(event.toStatus) }))} />
                  </div>
                ) : null}
              </div>
            </Panel>
          );
        })}
      </div>
    </>
  );
}
