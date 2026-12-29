import { headers } from "next/headers";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueuePages } from "@/components/admin/filters";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { CopyButton } from "@/components/ui/copy-button";
import { Badge, DataTable, EmptyState, Notice, PageHeader, Panel, type Tone } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { withVercelShare } from "@/lib/auth/vercel-share";
import { getDb } from "@/lib/db";
import { today } from "@/lib/domain/dates";
import { CODE_KINDS, DEFAULT_DISCOUNT_MONTHS, DISCOUNT_MONTHS, discountCodeList, discountCodeUrl, MAX_BATCH, type DiscountCodeState } from "@/lib/domain/discount-codes";
import { FREE_PASS_PAGE_SIZE, freePassList, freePassUrl, type FreePassState } from "@/lib/domain/free-passes";
import { dateFormat } from "@/lib/i18n/format";
import { one, pageOf, type Query } from "@/lib/ui/query";

const PATH = "/admin/discount-codes";
const CODE_TONES: Record<DiscountCodeState, Tone> = { ready: "neutral", used: "positive", expired: "neutral", off: "negative" };
const PASS_TONES: Record<FreePassState, Tone> = { open: "neutral", accepted: "caution", active: "positive", ended: "neutral", expired: "neutral", withdrawn: "negative" };

export default async function DiscountCodesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("billing");
  const query = await searchParams;
  const after = one(query, "after");
  const page = pageOf(query);
  const [t, common, format, codes, passes, requestHeaders] = await Promise.all([
    getTranslations("admin.discountCodes"), getTranslations("admin.common"), dateFormat(actor), discountCodeList(getDb(), after), freePassList(getDb(), page), headers(),
  ]);
  const shareable = (url: string) => withVercelShare(url, { headers: requestHeaders });
  const lengthOf = (months: number | null) => (months === null ? t("noEnd") : t("months", { months }));
  const unused = codes?.rows.filter((row) => row.state === "ready" && row.maxUses === 1) ?? [];
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="space-y-10">
        <Panel title={t("new")} intro={t("newIntro")} className="max-w-3xl">
          <OpForm
            action="/api/v1/admin/discount-codes" submitLabel={t("create")} success={t("created")} resetOnSuccess
            fields={[
              { name: "percent", label: t("percent"), help: t("percentHelp"), type: "number", required: true, half: true, defaultValue: "100", min: "1", max: "100", suffix: "%" },
              {
                name: "months", label: t("length"), help: t("lengthHelp"), type: "select", required: true, half: true, defaultValue: DEFAULT_DISCOUNT_MONTHS,
                options: DISCOUNT_MONTHS.map((value) => ({ value, label: lengthOf(value === "none" ? null : Number(value)) })),
              },
              { name: "kind", label: t("kind"), type: "radio", required: true, defaultValue: "single", options: CODE_KINDS.map((value) => ({ value, label: t(`kinds.${value}`), help: t(`kindsHelp.${value}`) })) },
              { name: "count", label: t("count"), help: t("countHelp", { max: MAX_BATCH }), type: "number", required: true, half: true, defaultValue: "10", min: "1", max: String(MAX_BATCH), showWhen: { field: "kind", in: ["single"] } },
              { name: "code", label: t("code"), help: t("codeHelp"), maxLength: 40, half: true, autoComplete: "off", showWhen: { field: "kind", in: ["shared"] } },
              { name: "maxUses", label: t("maxUses"), help: t("maxUsesHelp"), type: "number", half: true, min: "1", showWhen: { field: "kind", in: ["shared"] } },
              { name: "lastDay", label: t("lastDay"), help: t("lastDayHelp"), type: "date", half: true, min: today() },
              { name: "note", label: t("note"), help: t("noteHelp"), maxLength: 80, half: true },
            ]}
          />
        </Panel>
        {codes === null ? <Notice tone="caution">{t("unavailable")}</Notice> : codes.rows.length === 0 && !after ? <EmptyState title={t("none")}>{t("noneBody")}</EmptyState> : (
          <div className="space-y-4">
            {unused.length > 1 ? (
              <CopyButton value={unused.map((row) => row.code).join("\n")} label={t("copyAll", { count: unused.length })} copiedLabel={t("copied")} failedLabel={t("copyFailed")} />
            ) : null}
            <DataTable caption={t("title")} rows={codes.rows} rowKey={(row) => row.id} columns={[
              { key: "code", header: t("code"), cell: (row) => <><span className="figures">{row.code}</span>{row.note ? <span className="block text-sm text-soft">{row.note}</span> : null}</> },
              { key: "discount", header: t("discount"), cell: (row) => <>{row.percent === 100 ? t("free") : t("off", { percent: row.percent })}<span className="block text-sm text-soft">{lengthOf(row.months)}</span></> },
              {
                key: "status", header: common("status"), cell: (row) => (
                  <>
                    <Badge tone={CODE_TONES[row.state]}>{t(`states.${row.state}`)}</Badge>
                    {row.state === "ready" && row.lastDay ? <span className="block text-sm text-soft">{t("until", { date: format.date(row.lastDay) })}</span> : null}
                  </>
                ),
              },
              {
                key: "used", header: t("used"), cell: (row) => (row.usedBy
                  ? <>{row.usedBy.name}<span className="block break-all text-sm text-soft">{row.usedBy.email}</span></>
                  : row.maxUses === 1 && row.uses === 0 ? "" : row.maxUses === null ? t("usesOpen", { uses: row.uses }) : t("uses", { uses: row.uses, max: row.maxUses })),
              },
              {
                key: "actions", header: t("actions"), align: "right", cell: (row) => (row.state === "ready" ? (
                  <span className="inline-flex flex-wrap justify-end gap-x-4">
                    <CopyButton value={shareable(discountCodeUrl(row.code))} label={t("copy")} copiedLabel={t("copied")} failedLabel={t("copyFailed")} ariaLabel={`${t("copy")}: ${row.code}`} variant="tertiary" />
                    <OpButton action={`/api/v1/admin/discount-codes/${row.id}/switch-off`} label={t("switchOff")} variant="tertiary" confirm={{ title: t("switchOffTitle"), body: t("switchOffBody"), confirmLabel: t("switchOff") }} />
                  </span>
                ) : null),
              },
            ]} />
            <p className="flex gap-6">
              {after ? <Link className="link" href={PATH}>{t("newest")}</Link> : null}
              {codes.next ? <Link className="link" href={`${PATH}?after=${codes.next}`}>{t("older")}</Link> : null}
            </p>
          </div>
        )}
        {passes.total > 0 ? <EarlierInvitations rows={passes.rows} total={passes.total} page={page} query={query} format={format} linkFor={(code) => shareable(freePassUrl(code))} /> : null}
      </div>
    </>
  );
}

async function EarlierInvitations({ rows, total, page, query, format, linkFor }: {
  rows: Awaited<ReturnType<typeof freePassList>>["rows"]; total: number; page: number; query: Query; format: Awaited<ReturnType<typeof dateFormat>>; linkFor: (code: string) => string;
}) {
  const [t, common] = await Promise.all([getTranslations("admin.freeAccess"), getTranslations("admin.common")]);
  return (
    <section aria-labelledby="earlier" className="space-y-4">
      <h2 id="earlier" className="heading text-[1.5rem]">{t("title")}</h2>
      <p className="max-w-[66ch] text-soft">{t("intro")}</p>
      <DataTable caption={t("title")} rows={rows} rowKey={(row) => row.pass.id} columns={[
        { key: "recipient", header: t("for"), cell: ({ pass }) => <>{pass.recipient ?? t("anyone")}<span className="block text-sm text-soft">{pass.code}</span></> },
        { key: "length", header: t("length"), cell: ({ pass }) => (pass.months === null ? t("noEnd") : t("months", { months: pass.months })) },
        {
          key: "status", header: common("status"), cell: ({ pass, state, endsAt }) => (
            <>
              <Badge tone={PASS_TONES[state]}>{t(`states.${state}`)}</Badge>
              {state === "open" ? <span className="block text-sm text-soft">{t("until", { date: format.date(pass.expiresAt) })}</span>
                : state === "active" && endsAt ? <span className="block text-sm text-soft">{t("until", { date: format.date(endsAt) })}</span> : null}
            </>
          ),
        },
        { key: "member", header: t("member"), cell: (row) => (row.memberName ? <>{row.memberName}<span className="block break-all text-sm text-soft">{row.memberEmail}</span></> : "") },
        {
          key: "actions", header: t("actions"), align: "right", cell: ({ pass, state }) => (
            <span className="inline-flex flex-wrap justify-end gap-x-4">
              {state === "open" ? <CopyButton value={linkFor(pass.code)} label={t("copy")} copiedLabel={t("copied")} failedLabel={t("copyFailed")} ariaLabel={`${t("copy")}: ${pass.recipient ?? pass.code}`} variant="tertiary" /> : null}
              {["open", "accepted", "active"].includes(state) ? (
                <OpButton
                  action={`/api/v1/admin/free-passes/${pass.id}/withdraw`} label={state === "active" ? t("end") : t("withdraw")} variant="tertiary"
                  confirm={state === "active"
                    ? { title: t("endTitle"), body: t("endBody"), confirmLabel: t("end") }
                    : { title: t("withdrawTitle"), body: t("withdrawBody"), confirmLabel: t("withdraw") }}
                />
              ) : null}
            </span>
          ),
        },
      ]} />
      <QueuePages path={PATH} query={query} page={page} total={total} size={FREE_PASS_PAGE_SIZE} />
    </section>
  );
}
