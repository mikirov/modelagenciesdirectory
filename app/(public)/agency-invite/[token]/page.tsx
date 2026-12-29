import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OpForm } from "@/components/form/op-form";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { ButtonLink } from "@/components/ui/button";
import { Details, Notice, Panel } from "@/components/ui/primitives";
import { getActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { lookupAgencyInvite, type AgencyInviteState } from "@/lib/domain/agency-invites";
import { countryName } from "@/lib/domain/countries";
import { linkLabel } from "@/lib/ui/links";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.agencyInvite");
  return { title: t("metaTitle"), robots: { index: false }, referrer: "no-referrer" };
}

export default async function AgencyInvitePage({ params }: Props) {
  const { token } = await params;
  const [t, labels, actor, found] = await Promise.all([
    getTranslations("public.agencyInvite"), getTranslations("labels"), getActor(), lookupAgencyInvite(getDb(), token),
  ]);
  const path = `/agency-invite/${token}`;
  if (!found || found.state !== "valid") {
    const state: Exclude<AgencyInviteState, "valid"> | "invalid" = !found || found.state === "valid" ? "invalid" : found.state;
    const copy: Record<typeof state, { title: string; body: string }> = {
      invalid: { title: t("invalidTitle"), body: t("invalidBody") },
      expired: { title: t("expiredTitle"), body: t("expiredBody") },
      used: { title: t("usedTitle"), body: t("usedBody") },
      archived: { title: t("archivedTitle"), body: t("archivedBody") },
      claimed: { title: t("claimedTitle"), body: t("claimedBody") },
      unavailable: { title: t("unavailableTitle"), body: t("unavailableBody") },
    };
    return (
      <div className={`${WRAP} pb-20`}>
        <div className="max-w-3xl">
          <PublicTitle title={copy[state].title} intro={copy[state].body}>
            <div className="mt-8"><ButtonLink variant="secondary" href="/agencies">{t("back")}</ButtonLink></div>
          </PublicTitle>
        </div>
      </div>
    );
  }

  const { agency, application } = found;
  const signedIn = actor;
  const own = signedIn?.userId === application.userId;
  return (
    <div className={`${WRAP} pb-20`}>
      <div className="max-w-3xl">
        <PublicTitle title={t("title", { name: agency.name })} intro={t("lead", { name: agency.name })} />
        <div className="space-y-6">
          <Panel title={t("agency")}>
            <Details columns={2} items={[
              { label: t("name"), value: agency.name },
              { label: t("kind"), value: labels(`agencyKind.${agency.kind}`) },
              { label: t("location"), value: `${agency.city}, ${countryName(agency.country)}` },
              agency.website ? {
                label: t("website"),
                value: <a className="link break-all" href={agency.website} target="_blank" rel="noopener noreferrer nofollow">{agency.website}</a>,
              } : null,
              agency.instagram ? {
                label: t("instagram"),
                value: <a className="link break-all" href={agency.instagram} target="_blank" rel="noopener noreferrer nofollow">{linkLabel(agency.instagram)}</a>,
              } : null,
              agency.description ? { label: t("about"), value: <span className="whitespace-pre-line">{agency.description}</span> } : null,
            ]} />
          </Panel>
          {!signedIn ? (
            <Panel title={t("signInTitle")} intro={t("signInBody")}>
              <div className="flex flex-wrap gap-3">
                <ButtonLink href={`/auth?next=${encodeURIComponent(path)}`}>{t("signIn")}</ButtonLink>
                <ButtonLink variant="secondary" href={`/auth?mode=sign-up&next=${encodeURIComponent(path)}`}>{t("create")}</ButtonLink>
              </div>
            </Panel>
          ) : own ? (
            <Notice title={t("ownInviteTitle")}>{t("ownInviteBody")}</Notice>
          ) : !signedIn.emailVerified ? (
            <Notice tone="caution" title={t("unverifiedTitle")}>{t("unverifiedBody")}</Notice>
          ) : signedIn.suspended ? (
            <Notice tone="caution" title={t("suspendedTitle")}>{t("suspendedBody")}</Notice>
          ) : (
            <Panel title={t("formTitle")} intro={t("formIntro")}>
              <OpForm
                action={`/api/v1/agency-invites/${encodeURIComponent(token)}/claim`}
                submitLabel={t("submit")}
                success={t("sent")}
                redirectTo="/app/claims"
                fields={[
                  { name: "position", label: t("position"), help: t("positionHelp"), required: true, maxLength: 80 },
                  { name: "statement", label: t("statement"), help: t("statementHelp"), type: "textarea", required: true, maxLength: 1500, rows: 6 },
                  { name: "files", label: t("files"), help: t("filesHelp"), type: "files", purpose: "claim", required: true },
                ]}
              />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
