import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { Badge, Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings } from "@/lib/auth/session";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { countryName, countryOptions } from "@/lib/domain/countries";
import { emailTemplate, isDecisionOpen, SETTING_GROUPS, SETTING_INPUTS, settingsIn, storedSettings, type SettingKey } from "@/lib/domain/setting-forms";
import { dateFormat } from "@/lib/i18n/format";
import { formatPrice } from "@/lib/i18n/money";
import { mailText } from "@/lib/i18n/translate";
import type { Product } from "@/lib/domain/constants";
import { livePrices } from "@/lib/stripe";

/** The messages are nested like the keys, and not every entry has every text. */
type Item = "items.visibility.model_reviews.title";

export default async function SettingsPage() {
  const actor = await requireStaff("settings");
  const db = getDb();
  const [t, common, format, settings, stored, template] = await Promise.all([
    getTranslations("platform.settings"), getTranslations("admin.common"), dateFormat(actor), getSettings(), storedSettings(db), emailTemplate(db),
  ]);
  const prices = await livePrices(settings);
  const text = (key: SettingKey, part: string) => t(`items.${key}.${part}` as Item);
  const rowOf = (key: SettingKey) => stored.find((row) => row.key === key);
  const openCount = SETTING_GROUPS.flatMap((group) => settingsIn(group)).filter((key) => isDecisionOpen(key, rowOf(key))).length;
  const reason: FieldSpec = { name: "reason", label: t("reason"), help: t("reasonHelp"), type: "textarea", rows: 3, required: true, maxLength: 2000 };

  const current = (key: SettingKey): string => {
    const value = settings[key];
    const input = SETTING_INPUTS[key];
    if (value === null) return text(key, "empty");
    if (typeof value === "boolean") return value ? t("on") : t("off");
    if (Array.isArray(value)) return value.map((code) => countryName(code)).join(", ");
    if (key.startsWith("pricing.") && value === "stripe") {
      const amount = prices[key.slice("pricing.".length) as Product];
      return `${text(key, "options.stripe")}: ${amount ? t("perMonth", { price: formatPrice(amount) }) : t("noStripePrice")}`;
    }
    if (input.kind === "integer") return t(`units.${input.unit}`, { count: Number(value) });
    if (input.kind === "text") return String(value);
    return text(key, `options.${value}`);
  };

  const fieldsFor = (key: SettingKey): FieldSpec[] => {
    const value = settings[key];
    const input = SETTING_INPUTS[key];
    if (input.kind === "boolean") {
      const confirm: FieldSpec[] = key === "minors.registration_open" ? [{ name: "legalReviewConfirmed", label: t("legalReview"), help: t("legalReviewHelp"), type: "checkbox", required: true, showWhen: { field: "value", in: ["true"] } }] : [];
      return [{ name: "value", label: t("on"), type: "checkbox", required: true, defaultValue: value }, ...confirm, reason];
    }
    if (input.kind === "countries") return [{ name: "value", label: t("newValue"), help: t("countriesHelp"), type: "multiselect", options: countryOptions(), defaultValue: value ?? [] }, reason];
    if (input.kind === "choice") return [{ name: "value", label: t("newValue"), type: "radio", required: true, defaultValue: value, options: input.values.map((option) => ({ value: option, label: text(key, `options.${option}`) })) }, reason];
    if (input.kind === "text") return [{ name: "value", label: t("newValue"), help: t("textHelp"), maxLength: input.maxLength, defaultValue: value ?? "" }, reason];
    const { min, max, unit, optional } = input;
    return [{ name: "value", label: t("newValue"), help: t(optional ? "rangeEmpty" : "range", { min, max }), type: "number", required: !optional, min: String(min), max: String(max), defaultValue: value === null ? "" : String(value) }, reason].map((field) => (field.name === "value" ? { ...field, label: unit === "records" ? t("newValue") : `${t("newValue")} (${t(`suffix.${unit}`)})` } : field)) as FieldSpec[];
  };

  return (
    <>
      <PageHeader title={t("title")} intro={`${t("intro")} ${t("openCount", { count: openCount })}`} />
      <div className="max-w-4xl space-y-6">
        {SETTING_GROUPS.map((group) => (
          <Panel key={group} title={t(`groups.${group}`)}>
            {group === "pricing" ? <div className="mb-6"><Notice>{t("stripe")}</Notice></div> : null}
            <ul className="divide-y divide-line">
              {settingsIn(group).map((key) => {
                const row = rowOf(key);
                return (
                  <li key={key} id={key} className="py-6 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                      <h3 className="font-semibold">{text(key, "title")}</h3>
                      {isDecisionOpen(key, row) ? <Badge tone="caution">{t("open")}</Badge> : null}
                    </div>
                    <p className="mt-1 max-w-[66ch] text-soft">{text(key, "about")}</p>
                    <p className="mt-3">{t("current")}: <span className="figures font-medium">{current(key)}</span></p>
                    <p className="text-sm text-soft">{row ? t("lastChanged", { date: format.dateTime(row.updatedAt), name: row.updatedBy ?? common("system") }) : t("unchanged")}</p>
                    <details className="mt-1">
                      <summary className="link inline-flex min-h-11 items-center">{t("change")}<span className="sr-only">: {text(key, "title")}</span></summary>
                      <div className="mt-3 border-l border-line pl-5">
                        <OpForm action={`/api/v1/admin/settings/${key}`} submitLabel={t("save")} success={t("saved")} resetOnSuccess={["reason", "legalReviewConfirmed"]} fields={fieldsFor(key)} />
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          </Panel>
        ))}
        <EmailText template={template} />
      </div>
    </>
  );

  async function EmailText({ template }: { template: Awaited<ReturnType<typeof emailTemplate>> }) {
    const m = await getTranslations("platform.template");
    const subject = template?.subject ?? mailText("update.subject");
    const body = template?.body ?? mailText("update.body");
    return (
      <Panel title={m("title")} intro={m("intro")}>
        <div className="space-y-6">
          <Notice tone="caution" title={m("warning")}>{m("warningBody")}</Notice>
          <Details items={[
            { label: m("subject"), value: subject }, { label: m("body"), value: <span className="whitespace-pre-line">{body}</span> },
            { label: t("current"), value: template ? m("own", { date: format.dateTime(template.updatedAt) }) : m("standard") },
          ]} />
          <details>
            <summary className="link inline-flex min-h-11 items-center">{m("change")}</summary>
            <div className="mt-3 border-l border-line pl-5">
              <OpForm action="/api/v1/admin/notification-template" submitLabel={m("save")} success={m("saved")} resetOnSuccess={["reason"]} fields={[
                { name: "subject", label: m("subject"), required: true, maxLength: 120, defaultValue: subject }, { name: "body", label: m("body"), help: m("bodyHelp"), type: "textarea", required: true, maxLength: 1000, defaultValue: body }, reason,
              ]} />
            </div>
          </details>
          {template ? <OpButton action="/api/v1/admin/notification-template" method="DELETE" label={m("reset")} variant="tertiary" confirm={{ title: m("resetTitle"), confirmLabel: m("reset"), fields: [reason] }} /> : null}
        </div>
      </Panel>
    );
  }
}
