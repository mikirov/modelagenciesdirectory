import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Notices, Progress, SECTIONS, Steps } from "@/components/dashboard/sections";
import { ButtonLink } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myApplications } from "@/lib/domain/applications";
import { membershipsOf } from "@/lib/domain/billing";
import { ROLE_PRODUCT } from "@/lib/domain/constants";
import { layoutFor, nextSteps, type Section } from "@/lib/domain/dashboard";
import { wardsOf } from "@/lib/domain/guardians";
import { saleOf, type Settings } from "@/lib/domain/settings";
import type { Actor } from "@/lib/permissions/check";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member.home"))("title") };
}

/** What someone sees first depends on where they are: applying, approved, a guardian, or an active member. */
export default async function MemberHome() {
  const [actor, settings] = await Promise.all([requireActor(), getSettings()]);
  const db = getDb();
  const [t, labels, site, wards, applications] = await Promise.all([getTranslations("member.home"), getTranslations("labels"), getTranslations("site"), wardsOf(db, actor.userId), myApplications(db, actor.userId)]);
  if (actor.roles.length === 0 && applications.length === 0 && wards.length === 0 && actor.staffRoles.length === 0 && !actor.suspended) redirect("/app/apply");
  const verified = wards.filter((ward) => ward.relationship.status === "verified");
  const steps = await nextSteps(db, actor, settings, verified.flatMap((ward) => (ward.profile ? [ward.profile.id] : [])));
  const canStartAnother = actor.roles.length === 0 && applications.every((item) => ["rejected", "withdrawn"].includes(item.status));
  const header = <PageHeader title={t("hello", { name: actor.name })} intro={actor.roles.length ? t("roles", { roles: actor.roles.map((role) => labels(`role.${role}`)).join(", ") }) : undefined} actions={<><ButtonLink variant="secondary" href="/agencies">{site("nav.directory")}</ButtonLink>{canStartAnother ? <ButtonLink variant="secondary" href="/app/apply">{t("applyMore")}</ButtonLink> : null}</>} />;

  if (actor.suspended) return <>{header}<Notice tone="negative" title={t("suspendedTitle")}>{t("suspended")} {process.env.SUPPORT_EMAIL ? t("suspendedContact", { email: process.env.SUPPORT_EMAIL }) : null}</Notice></>;

  const paused = actor.isMinor && !actor.guardianRelationshipId && actor.roles.length > 0;
  const active = actor.activeRoles.length > 0 && !paused;
  const sections: Section[] = active ? layoutFor(actor.activeRoles) : actor.roles.length ? ["notices", "membership", "privacy"] : [];
  return (
    <>
      {header}
      <div className="max-w-6xl space-y-9">
        {wards.length > 0 ? <GuardianPart names={wards.map((ward) => ward.name)} waiting={steps.some((step) => step.key === "approvals")} /> : null}
        {paused ? <Notice tone="caution" title={t("paused.title")}>{t("paused.body")}</Notice> : null}
        {actor.roles.length > 0 && !active && !paused ? <Activate actor={actor} settings={settings} /> : null}
        {actor.roles.length === 0 && applications.length === 0 && wards.length === 0 ? <Start /> : null}
        {/* An active member may have applied for a second account type. */}
        {applications.length > 0 ? <Progress actor={actor} /> : null}
        <Steps actor={actor} steps={steps} quiet={!active && wards.length === 0} />
        {sections.length > 0 ? (
          <div className="grid gap-6 lg:grid-cols-2">
            {sections.filter((name) => name !== "steps").map((name) => {
              const Part = SECTIONS[name];
              return <Part key={name} actor={actor} settings={settings} />;
            })}
          </div>
        ) : applications.length > 0 || wards.length > 0 ? <Notices actor={actor} /> : null}
      </div>
    </>
  );
}

async function Start() {
  const t = await getTranslations("member.home.start");
  return (
    <>
      <Panel title={t("title")}>
        <p className="max-w-[60ch]">{t("body")}</p>
        <div className="mt-6 flex flex-wrap gap-3"><ButtonLink href="/app/apply">{t("action")}</ButtonLink><ButtonLink variant="tertiary" href="/how-it-works">{t("how")}</ButtonLink></div>
      </Panel>
      <Notice title={t("guardianTitle")}>{t("guardian")}</Notice>
    </>
  );
}

async function GuardianPart({ names, waiting }: { names: string[]; waiting: boolean }) {
  const t = await getTranslations("member.home.guardian");
  return (
    <Panel title={t("title")} actions={<Link className="link inline-flex min-h-11 items-center text-sm" href="/app/guardian">{t("open")}</Link>}>
      <p>{t("body", { names: new Intl.ListFormat("en").format([...new Set(names)]) })}</p>
      {waiting ? null : <p className="mt-1 text-soft">{t("nothing")}</p>}
    </Panel>
  );
}

async function Activate({ actor, settings }: { actor: Actor; settings: Settings }) {
  const [t, rows] = await Promise.all([getTranslations("member.home.activate"), membershipsOf(getDb(), actor.userId)]);
  const ended = rows.some((row) => ["cancelled", "expired", "refunded"].includes(row.status));
  const open = actor.roles.some((role) => saleOf(settings, ROLE_PRODUCT[role]) !== "closed");
  const runsAgency = actor.roles.some((role) => role === "mother_agency" || role === "local_agency");
  return (
    <Panel title={t("title")}>
      <p className="max-w-[60ch]">{ended ? t("ended") : t("body")}</p>
      {actor.isMinor ? <p className="mt-4 font-medium">{t("minor")}</p> : open ? <ButtonLink className="mt-5" href="/app/membership">{ended ? t("again") : t("action")}</ButtonLink> : <p className="mt-4 font-medium">{t("unconfirmed")}</p>}
      {runsAgency || actor.modelProfileId ? (
        <div className="mt-6 border-t border-line pt-5"><h3 className="font-semibold">{t("free")}</h3><p className="mt-1 text-soft">{runsAgency ? t("freeAgency") : t("freeReply")}</p></div>
      ) : null}
    </Panel>
  );
}
