import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { ConflictNotice, EvidenceList, RelationshipDetails } from "@/components/admin/relationship-details";
import { RelationshipArchiveButton } from "@/components/admin/relationship-form";
import { OpButton } from "@/components/form/op-button";
import type { FieldSpec } from "@/components/form/types";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Details, EmptyState, Notice, PageHeader, Panel, Tabs } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { RELATIONSHIP_KINDS } from "@/lib/domain/constants";
import { campaignQueue, isInvolvedInCampaign } from "@/lib/domain/models";
import { isInvolvedInRelationship, RELATIONSHIP_ARCHIVED_FILTERS, RELATIONSHIP_QUEUE, relationshipQueue, RELATIONSHIPS_PER_PAGE } from "@/lib/domain/relationships";
import { dateFormat } from "@/lib/i18n/format";
import type { Actor } from "@/lib/permissions/check";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function AdminRelationshipsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("relationships");
  const query = await searchParams;
  const view = one(query, "view") === "campaigns" ? "campaigns" : "relationships";
  const [t, p] = await Promise.all([getTranslations("admin.relationships"), getTranslations("platform.relationships")]);
  return (
    <>
      <PageHeader
        title={t("title")} intro={`${t("intro")} ${p("evidenceLogged")}`}
        actions={view === "relationships" ? <ButtonLink href="/admin/relationships/new">{t("new")}</ButtonLink> : null}
      />
      <Tabs label={p("tabs")} current={view} items={[{ key: "relationships", href: "/admin/relationships", label: p("relationships") }, { key: "campaigns", href: "/admin/relationships?view=campaigns", label: p("campaigns") }]} />
      {view === "campaigns" ? <Campaigns actor={actor} /> : <Relationships actor={actor} query={query} />}
    </>
  );
}

async function Relationships({ actor, query }: { actor: Actor; query: Query }) {
  const db = getDb();
  const page = pageOf(query);
  const archived = oneOf(query, "archived", RELATIONSHIP_ARCHIVED_FILTERS) ?? "active";
  const statusParam = one(query, "status");
  const status = statusParam === "all"
    ? undefined
    : (oneOf(query, "status", RELATIONSHIP_QUEUE) ?? (archived === "active" ? "pending" : undefined));
  const kind = oneOf(query, "kind", RELATIONSHIP_KINDS);
  const search = one(query, "q");
  const [t, p, common, labels, { rows, total, evidence }] = await Promise.all([
    getTranslations("admin.relationships"), getTranslations("platform.relationships"), getTranslations("admin.common"), getTranslations("labels"),
    relationshipQueue(db, { status, kind, search, archived, page }),
  ]);
  const involved = await Promise.all(rows.map((row) => isInvolvedInRelationship(db, actor, row.relationship)));
  const reason: FieldSpec = { name: "reason", label: common("message"), help: common("messageHelp"), type: "textarea", required: true, maxLength: 2000 };
  return (
    <>
      <QueueFilters
        query={query}
        searchLabel={common("search")}
        selects={[
          { name: "status", label: common("status"), fallback: archived === "active" ? "pending" : "all", options: RELATIONSHIP_QUEUE.map((value) => ({ value, label: labels(`decision.${value}`) })) },
          { name: "kind", label: t("kind"), options: RELATIONSHIP_KINDS.map((value) => ({ value, label: labels(`relationship.${value}`) })) },
          { name: "archived", label: t("archivedFilter"), fallback: "active", options: [{ value: "active", label: t("active") }, { value: "archived", label: t("archived") }] },
        ]}
      />
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <div className="space-y-6">
          {rows.map(({ relationship, agencyName, modelName, submitter }, index) => {
            const target = agencyName ?? modelName ?? "";
            const archivedRow = relationship.archivedAt !== null;
            const path = `/api/v1/admin/relationships/${relationship.id}/decide`;
            const badges = (
              <span className="flex flex-wrap items-center gap-3">
                {archivedRow ? <Badge tone="caution">{t("archived")}</Badge> : null}
                <Badge tone={toneOf(relationship.status)}>{labels(`decision.${relationship.status}`)}</Badge>
              </span>
            );
            if (involved[index]) {
              return (
                <Panel key={relationship.id} title={p("aboutOnly", { target })} actions={badges}>
                  <div className="space-y-4">
                    <Link className="link" href={`/admin/relationships/${relationship.id}`}>{t("edit")}<span className="sr-only">: {target}</span></Link>
                    <ConflictNotice />
                  </div>
                </Panel>
              );
            }
            return (
              <Panel
                key={relationship.id}
                title={p("about", { submitter, target })}
                actions={(
                  <div className="flex flex-wrap items-center gap-3">
                    {badges}
                    <Link className="link py-2" href={`/admin/relationships/${relationship.id}`}>{t("edit")}<span className="sr-only">: {target}</span></Link>
                    <RelationshipArchiveButton id={relationship.id} archived={archivedRow} />
                  </div>
                )}
              >
                <div className="space-y-6">
                  <RelationshipDetails actor={actor} relationship={relationship} submitter={submitter} target={target} evidence={evidence.filter((file) => file.relationshipId === relationship.id)} />
                  {relationship.reason ? <Notice title={p("decision")}>{relationship.reason}</Notice> : null}
                  {!archivedRow && relationship.status === "pending" ? (
                    <div className="flex flex-wrap gap-3">
                      <OpButton action={path} body={{ status: "verified" }} label={t("verify")} variant="primary" />
                      <OpButton action={path} body={{ status: "info_requested" }} label={t("ask")} confirm={{ title: t("askTitle"), confirmLabel: t("ask"), fields: [reason] }} />
                      <OpButton action={path} body={{ status: "rejected" }} label={t("reject")} variant="destructive" confirm={{ title: t("rejectTitle"), confirmLabel: t("reject"), fields: [reason] }} />
                    </div>
                  ) : null}
                </div>
              </Panel>
            );
          })}
        </div>
      )}
      <QueuePages path="/admin/relationships" query={query} page={page} total={total} size={RELATIONSHIPS_PER_PAGE} />
    </>
  );
}

async function Campaigns({ actor }: { actor: Actor }) {
  const db = getDb();
  const [t, p, common, labels, format, rows] = await Promise.all([
    getTranslations("admin.relationships"), getTranslations("platform.relationships"), getTranslations("admin.common"), getTranslations("labels.job"), dateFormat(actor), campaignQueue(db),
  ]);
  const involved = await Promise.all(rows.map((row) => isInvolvedInCampaign(db, actor, row.modelUserId)));
  if (rows.length === 0) return <EmptyState title={t("noCampaigns")} />;
  return (
    <div className="space-y-6">
      {rows.map(({ campaign, brand, model, fileName, claimsPermission }, index) => {
        const path = `/api/v1/admin/campaigns/${campaign.id}/decide`;
        if (involved[index]) return <Panel key={campaign.id} title={campaign.title}><ConflictNotice /></Panel>;
        return (
          <Panel key={campaign.id} title={campaign.title}>
            <div className="space-y-6">
              <Details columns={2} items={[
                { label: t("model"), value: model }, { label: t("brand"), value: brand }, { label: p("category"), value: labels(campaign.category) }, { label: p("year"), value: String(campaign.year) },
                { label: p("says"), value: claimsPermission ? p("saysYes") : p("saysNo") }, { label: common("submitted"), value: format.dateTime(campaign.createdAt) },
                { label: p("evidence"), value: <EvidenceList files={campaign.evidenceFileId && fileName ? [{ id: campaign.evidenceFileId, name: fileName }] : []} empty={p("noEvidence")} /> },
              ]} />
              <div className="flex flex-wrap gap-3">
                <OpButton action={path} body={{ approve: true }} label={t("verifyCampaign")} variant="primary" confirm={{ title: p("verifyTitle"), confirmLabel: t("verifyCampaign"), fields: [{ name: "permissionConfirmed", label: t("permission"), help: p("permissionHelp"), type: "checkbox", required: true }] }} />
                <OpButton action={path} body={{ approve: false }} label={t("rejectCampaign")} variant="destructive" confirm={{ title: p("rejectTitle"), confirmLabel: t("rejectCampaign"), fields: [{ name: "reason", label: common("message"), help: common("messageHelp"), type: "textarea", required: true, maxLength: 2000 }] }} />
              </div>
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
