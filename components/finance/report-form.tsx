"use client";

import type { PublicAgencyDto } from "@/lib/api/dto";
import type { ApiResponse } from "@/lib/api/types";
import Decimal from "decimal.js";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { callApi } from "@/components/form/api";
import { Field } from "@/components/form/field";
import type { ApiError, FieldSpec, Option, UploadedFile } from "@/components/form/types";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { countryName } from "@/lib/domain/countries";
import { amountProblem, formatMoney, isCurrency, readTyped, reportTotals } from "@/lib/domain/money";

export interface ReportFormValues {
  reference: string; category: string; country: string; city: string; startsOn: string; endsOn: string; currency: string;
  grossAmount: string; invoiceStatus: string; invoicedAmount: string; invoicedOn: string; dueOn: string; receivedAmount: string; receivedOn: string;
  agency: { id: string; name: string } | null;
  deductions: Array<{ category: string; amount: string; responsibleParty: string; note: string }>;
  files: UploadedFile[];
}
type TextKey = Exclude<keyof ReportFormValues, "agency" | "deductions" | "files">;
type Row = ReportFormValues["deductions"][number] & { key: number };

const MAX_ROWS = 30;

/**
 * The report form. Outstanding and net are calculated while typing, with the
 * same code the server uses, and sent along. The server calculates them again
 * and refuses the report if its result differs.
 */
export function ReportForm({
  id, mode, initial, options, locale, today, needsReason, guardian, alreadySent,
}: {
  id: string | null;
  /** edit: a draft. amend: a new version of a decided report. */
  mode: "edit" | "amend";
  initial: ReportFormValues;
  options: { categories: Option[]; countries: Option[]; currencies: Option[]; invoice: Option[]; deductions: Option[] };
  locale: string;
  today: string;
  needsReason: boolean;
  /** The member is under 18, so the report goes to the guardian first. */
  guardian: boolean;
  /** Evidence that can no longer be taken off. */
  alreadySent: UploadedFile[];
}) {
  const t = useTranslations("finance.form");
  const ui = useTranslations("ui");
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [rows, setRows] = useState<Row[]>(() => initial.deductions.map((item, key) => ({ ...item, key })));
  const [reason, setReason] = useState("");
  const [reportId, setReportId] = useState(id);
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<"submit" | "draft" | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const nextKey = useRef(initial.deductions.length);
  const top = useRef<HTMLDivElement>(null);
  const rowList = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLDivElement>(null);

  const set = (key: keyof ReportFormValues, value: unknown) => setValues((current) => ({ ...current, [key]: value }));
  const billed = values.invoiceStatus !== "" && values.invoiceStatus !== "not_invoiced";
  const received = values.invoiceStatus === "partly_paid" || values.invoiceStatus === "paid";
  const currency = isCurrency(values.currency) ? values.currency : "";

  const field = (name: TextKey, spec: Omit<FieldSpec, "name">, wide = false) => (
    <div className={wide ? "sm:col-span-2" : ""}>
      <Field spec={{ name, ...spec }} value={values[name]} error={error?.fields?.[name]} onChange={(value) => set(name, value)} />
    </div>
  );
  const money = (name: TextKey, spec: Omit<FieldSpec, "name" | "type">, wide = false) => field(name, { ...spec, type: "money", suffix: currency || undefined }, wide);

  // --- Calculation. null means a typed amount cannot be read yet.
  const read = (value: string) => {
    const text = readTyped(value);
    if (text === "") return new Decimal(0);
    return currency && !amountProblem(text, currency) ? new Decimal(text) : null;
  };
  const gross = read(values.grossAmount);
  const invoiced = billed ? read(values.invoicedAmount) : new Decimal(0);
  const paid = received ? read(values.receivedAmount) : new Decimal(0);
  const taken = rows.map((item) => read(item.amount));
  const ready = currency !== "" && gross !== null && invoiced !== null && paid !== null && taken.every((item) => item !== null);
  const totals = ready ? reportTotals({ gross, invoiced, received: paid, deductions: taken as Decimal[] }) : null;
  const show = (value: Decimal | null | undefined) => (value && currency ? formatMoney(value, currency, locale) : t("unfinished"));

  const rowErrors = (index: number, name: string) => error?.fields?.[`deductions.${index}.${name}`];
  const changeRow = (key: number, change: Partial<Row>) => setRows((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)));
  function addRow() {
    nextKey.current += 1;
    setRows((current) => [...current, { key: nextKey.current, category: "", amount: "", responsibleParty: "", note: "" }]);
    setAnnouncement(t("added", { number: rows.length + 1 }));
    requestAnimationFrame(() => rowList.current?.querySelector<HTMLElement>("fieldset:last-of-type select")?.focus());
  }
  function removeRow(key: number, number: number) {
    setRows((current) => current.filter((item) => item.key !== key));
    // Errors are tied to row numbers, which have just changed.
    setError((current) => (current?.fields ? { ...current, fields: Object.fromEntries(Object.entries(current.fields).filter(([name]) => !name.startsWith("deductions"))) } : current));
    setAnnouncement(t("removed", { number }));
    addButton.current?.querySelector("button")?.focus();
  }

  async function send(intent: "submit" | "draft") {
    setBusy(intent);
    setError(null);
    setSaved(false);
    const text = (value: string) => value.trim() || undefined;
    const sent = (value: string) => readTyped(value) || undefined;
    const body = {
      reference: text(values.reference), category: text(values.category), country: text(values.country), city: text(values.city), startsOn: text(values.startsOn), endsOn: text(values.endsOn), currency: text(values.currency),
      agencyId: values.agency?.id ?? null, grossAmount: sent(values.grossAmount), invoiceStatus: text(values.invoiceStatus),
      ...(billed ? { invoicedAmount: sent(values.invoicedAmount), invoicedOn: text(values.invoicedOn), dueOn: text(values.dueOn) } : {}),
      ...(received ? { receivedAmount: sent(values.receivedAmount), receivedOn: text(values.receivedOn) } : {}),
      deductions: rows.map((item) => ({ category: text(item.category), amount: sent(item.amount), responsibleParty: text(item.responsibleParty), note: text(item.note) })),
      files: values.files.map((file) => file.id),
      // What the member saw on screen. Zero when a sum would be negative: the server names the amount that is wrong.
      outstandingAmount: totals ? Decimal.max(0, totals.outstanding).toFixed() : "0", netAmount: totals ? Decimal.max(0, totals.net).toFixed() : "0",
      ...(needsReason ? { reason: text(reason) } : {}), ...(mode === "edit" ? { intent } : {}),
    };
    const url = mode === "amend" ? `/api/v1/reports/${reportId}/amend` : reportId ? `/api/v1/reports/${reportId}` : "/api/v1/reports";
    const result = await callApi<ApiResponse<"POST /reports">>(url, { method: mode === "edit" && reportId ? "PATCH" : "POST", body, offline: ui("offline"), unexpected: ui("unexpected") });
    if (result.ok && intent === "submit") {
      router.push(`/app/reports/${result.data.id}`);
      router.refresh();
      return;
    }
    setBusy(null);
    if (result.ok) {
      // The next save has to change this draft, not create a second one.
      if (!reportId) window.history.replaceState(null, "", `/app/reports/${result.data.id}/edit`);
      setReportId(result.data.id);
      setSaved(true);
    } else setError(result.error);
    requestAnimationFrame(() => top.current?.focus());
  }

  const names: Record<string, string> = {
    reference: t("reference"), category: t("category"), country: t("country"), city: t("city"), startsOn: t("startsOn"), endsOn: t("endsOn"), currency: t("currency"), agencyId: t("agency"), grossAmount: t("gross"), invoiceStatus: t("invoiceStatus"),
    invoicedAmount: t("invoicedAmount"), invoicedOn: t("invoicedOn"), dueOn: t("dueOn"), receivedAmount: t("receivedAmount"), receivedOn: t("receivedOn"), deductions: t("deductions"), outstandingAmount: t("outstandingSum"), netAmount: t("netSum"), files: t("files"), reason: t("reason"),
  };
  const part: Record<string, string> = { category: t("deductionCategory"), amount: t("deductionAmount"), responsibleParty: t("deductionParty"), note: t("deductionNote") };
  const nameOf = (key: string) => {
    const [, index, name] = key.split(".");
    return index && name ? `${t("deduction", { number: Number(index) + 1 })}, ${part[name] ?? name}` : (names[key] ?? key);
  };

  return (
    <form noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); void send("submit"); }} className="grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-8">
        <div ref={top} tabIndex={-1} className="outline-none empty:hidden">
          {error ? (
            <Notice tone="negative" role="alert" title={error.message}>
              {error.fields ? <ul className="list-disc pl-5">{Object.entries(error.fields).map(([key, message]) => <li key={key}>{nameOf(key)}: {message}</li>)}</ul> : null}
            </Notice>
          ) : saved ? <Notice tone="positive" role="status" title={t("draftSaved")} /> : null}
        </div>

        {needsReason ? (
          <Field spec={{ name: "reason", label: t("reason"), help: t("reasonHelp"), type: "textarea", rows: 3, required: true, maxLength: 1000 }} value={reason} error={error?.fields?.reason} onChange={(value) => setReason(value as string)} />
        ) : null}

        <Section title={t("job")} intro={mode === "edit" ? t("jobIntro") : undefined}>
          {field("reference", { label: t("reference"), help: t("referenceHelp"), required: true, maxLength: 80 }, true)}
          {field("category", { label: t("category"), type: "select", options: options.categories, required: true })}
          {field("currency", { label: t("currency"), help: t("currencyHelp"), type: "select", options: options.currencies, required: true })}
          {field("country", { label: t("country"), type: "select", options: options.countries, required: true })}
          {field("city", { label: t("city"), required: true, maxLength: 80 })}
          {field("startsOn", { label: t("startsOn"), type: "date", required: true })}
          {field("endsOn", { label: t("endsOn"), type: "date", required: true })}
          <div className="sm:col-span-2"><AgencyPicker value={values.agency} error={error?.fields?.agencyId} onChange={(agency) => set("agency", agency)} /></div>
        </Section>

        <Section title={t("booking")}>
          {money("grossAmount", { label: t("gross"), help: t("grossHelp"), required: true }, true)}
        </Section>

        <section>
          <SectionTitle title={t("deductions")} intro={t("deductionsIntro")} />
          {error?.fields?.deductions ? <p className="mb-4 text-sm font-medium text-negative">{error.fields.deductions}</p> : null}
          {rows.length === 0 ? <p className="mb-4 text-soft">{t("noDeductions")}</p> : null}
          <div ref={rowList} className="space-y-5">
            {rows.map((item, index) => {
              const cell = (name: "category" | "amount" | "responsibleParty" | "note", spec: Omit<FieldSpec, "name">) => (
                <Field spec={{ name: `deductions.${index}.${name}`, ...spec }} value={item[name]} error={rowErrors(index, name)} onChange={(value) => changeRow(item.key, { [name]: value })} />
              );
              return (
                <fieldset key={item.key} className="rounded-card bg-sunken p-4 sm:p-5">
                  <legend className="float-left pt-2 font-semibold">{t("deduction", { number: index + 1 })}</legend>
                  <div className="flex justify-end">
                    <Button type="button" variant="tertiary" onClick={() => removeRow(item.key, index + 1)}>{t("removeDeduction")}<span className="sr-only"> {t("deduction", { number: index + 1 })}</span></Button>
                  </div>
                  <div className="clear-both grid grid-cols-1 gap-x-6 gap-y-5 pt-2 sm:grid-cols-2">
                    {cell("category", { label: t("deductionCategory"), type: "select", options: options.deductions, required: true })}
                    {cell("amount", { label: t("deductionAmount"), type: "money", suffix: currency || undefined, required: true })}
                    {cell("responsibleParty", { label: t("deductionParty"), help: t("deductionPartyHelp"), required: true, maxLength: 120 })}
                    {cell("note", { label: t("deductionNote"), maxLength: 500 })}
                  </div>
                </fieldset>
              );
            })}
          </div>
          <div ref={addButton} className="mt-4">{rows.length < MAX_ROWS ? <Button type="button" variant="secondary" onClick={addRow}>{t("addDeduction")}</Button> : null}</div>
          <p aria-live="polite" className="sr-only">{announcement}</p>
        </section>

        <Section title={t("payment")} intro={t("paymentIntro")}>
          {field("invoiceStatus", { label: t("invoiceStatus"), type: "radio", options: options.invoice, required: true }, true)}
          {billed ? (
            <>
              {money("invoicedAmount", { label: t("invoicedAmount"), required: true }, true)}
              {field("invoicedOn", { label: t("invoicedOn"), type: "date", required: true, max: today })}
              {field("dueOn", { label: t("dueOn"), type: "date" })}
            </>
          ) : null}
          {received ? (
            <>
              {money("receivedAmount", { label: t("receivedAmount"), help: t("receivedHelp"), required: true })}
              {field("receivedOn", { label: t("receivedOn"), help: t("receivedOnHelp"), type: "date", required: true, max: today })}
            </>
          ) : null}
        </Section>

        <section>
          <SectionTitle title={t("evidence")} />
          {alreadySent.length > 0 ? (
            <div className="mb-5">
              <p className="font-medium">{t("alreadySent")}</p>
              <p className="text-sm text-soft">{t("alreadySentHelp")}</p>
              <ul className="mt-2 divide-y divide-line border-y border-line">{alreadySent.map((file) => <li key={file.id} className="truncate py-2">{file.name}</li>)}</ul>
            </div>
          ) : null}
          <Field spec={{ name: "files", label: t("files"), help: t("evidenceHelp"), type: "files", purpose: "financial", maxFiles: 10 }} value={values.files} error={error?.fields?.files} onChange={(value) => set("files", value)} />
        </section>
      </div>

      <div className="space-y-6 xl:sticky xl:top-8">
        <section className="rounded-card bg-surface p-5 ring-1 ring-ink">
          <h2 className="caps text-[1.0625rem]">{t("summary")}</h2>
          <p className="mt-1.5 text-sm text-soft">{t("summaryIntro")}</p>
          <Sum lines={[[t("gross"), show(gross)], [t("minusDeductions"), show(totals?.deductions)]]} result={[t("netSum"), show(totals?.net)]} problem={error?.fields?.netAmount} negative={totals?.net.isNegative() ?? false} />
          <Sum lines={[[t("invoicedAmount"), show(invoiced)], [t("minusReceived"), show(paid)]]} result={[t("outstandingSum"), show(totals?.outstanding)]} problem={error?.fields?.outstandingAmount} negative={totals?.outstanding.isNegative() ?? false} />
          {!ready && currency ? <p className="mt-4 text-sm text-soft">{t("unfinishedHelp")}</p> : null}
          <Spoken text={totals ? t("spoken", { net: show(totals.net), gross: show(gross), deductions: show(totals.deductions), outstanding: show(totals.outstanding), invoiced: show(invoiced), received: show(paid) }) : ""} />
        </section>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={busy === "submit"} disabled={busy !== null} loadingLabel={ui("working")}>{guardian ? t("submitGuardian") : needsReason ? t("amend") : t("submit")}</Button>
          {mode === "edit" ? <Button type="button" variant="secondary" loading={busy === "draft"} disabled={busy !== null} loadingLabel={ui("working")} onClick={() => void send("draft")}>{t("draft")}</Button> : null}
        </div>
      </div>
    </form>
  );
}

function SectionTitle({ title, intro }: { title: string; intro?: string }) {
  return (
    <div className="mb-5 border-t border-line pt-6">
      <h2 className="caps text-[1.0625rem]">{title}</h2>
      {intro ? <p className="mt-1 max-w-[66ch] text-sm text-soft">{intro}</p> : null}
    </div>
  );
}

function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return <section><SectionTitle title={title} intro={intro} /><div className="grid grid-cols-1 gap-6 sm:grid-cols-2">{children}</div></section>;
}

function Sum({ lines, result, problem, negative }: { lines: Array<[string, string]>; result: [string, string]; problem?: string; negative: boolean }) {
  return (
    <div className="figures mt-5">
      <dl>
        {lines.map(([label, value]) => <div key={label} className="flex items-baseline justify-between gap-4 py-1"><dt>{label}</dt><dd className="text-right">{value}</dd></div>)}
        <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-ink pt-2 font-semibold"><dt>{result[0]}</dt><dd className={`text-right ${negative ? "text-negative" : ""}`}>{result[1]}</dd></div>
      </dl>
      {problem ? <p className="pt-1 text-sm font-medium text-negative">{problem}</p> : null}
    </div>
  );
}

/** Reads the whole calculation out once typing has paused, not after every key. */
function Spoken({ text }: { text: string }) {
  const [spoken, setSpoken] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSpoken(text), 1200);
    return () => clearTimeout(timer);
  }, [text]);
  return <p role="status" className="sr-only">{spoken}</p>;
}

type Agency = Pick<PublicAgencyDto, "id" | "name" | "country">;

/** Searches the public directory. A plain list of everything would be too long to use on a phone. */
function AgencyPicker({ value, error, onChange }: { value: ReportFormValues["agency"]; error?: string; onChange: (agency: ReportFormValues["agency"]) => void }) {
  const t = useTranslations("finance.form");
  const ui = useTranslations("ui");
  const id = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Agency[] | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) return;
    let current = true;
    const timer = setTimeout(async () => {
      const result = await callApi<ApiResponse<"GET /agencies">>(`/api/v1/agencies?q=${encodeURIComponent(text)}`, { method: "GET", offline: "", unexpected: "" });
      if (current && result.ok) setResults(result.data.rows.slice(0, 8));
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);

  function choose(agency: ReportFormValues["agency"]) {
    onChange(agency);
    setQuery("");
    setResults(null);
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(agency ? "button" : "input")?.focus());
  }

  const problem = error ? <p id={`${id}-error`} className="text-sm font-medium text-negative">{error}</p> : null;
  if (value) {
    return (
      <div ref={box} className="space-y-1.5">
        <p className="font-medium">{t("agency")} <span className="font-normal text-soft">{ui("optional")}</span></p>
        <p className="flex flex-wrap items-center justify-between gap-x-4 border-y border-line py-1">
          <span>{value.name}</span>
          {/* Takes the focus after a choice, so its full name confirms what was chosen. */}
          <Button type="button" variant="tertiary" onClick={() => choose(null)}>{t("agencyRemove")}<span className="sr-only"> {value.name}</span></Button>
        </p>
        {problem}
      </div>
    );
  }
  const shown = query.trim().length >= 2 ? results : null;
  return (
    <div ref={box} className="space-y-1.5">
      <label htmlFor={id} className="block"><span className="font-medium">{t("agency")} <span className="font-normal text-soft">{ui("optional")}</span></span></label>
      <p id={`${id}-help`} className="text-sm text-soft">{t("agencyHelp")}</p>
      <input
        id={id} type="search" autoComplete="off" maxLength={100} value={query} className="control" aria-describedby={[`${id}-help`, error ? `${id}-error` : null].filter(Boolean).join(" ")} aria-invalid={error ? true : undefined}
        onChange={(event) => setQuery(event.target.value)}
        // Enter looks for agencies here. It must not send the report.
        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
      />
      <p role="status" className="text-sm text-soft">{shown ? t("agencyResults", { count: shown.length }) : ""}</p>
      {shown && shown.length > 0 ? (
        <ul className="divide-y divide-line border-y border-line">
          {shown.map((agency) => (
            <li key={agency.id}><button type="button" className="min-h-11 w-full py-2 text-left hover:bg-sunken" onClick={() => choose({ id: agency.id, name: agency.name })}>{agency.name}<span className="text-soft">, {countryName(agency.country)}</span></button></li>
          ))}
        </ul>
      ) : null}
      {problem}
    </div>
  );
}
