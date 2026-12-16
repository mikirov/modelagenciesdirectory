import { getTranslations } from "next-intl/server";

/** Invented figures, labelled as such. They add up: 4,200.00 - 1,915.50 = 2,284.50. */
export async function MoneyExample() {
  const [t, labels] = await Promise.all([getTranslations("public.home.money"), getTranslations("labels.deduction")]);
  const gross = 4200;
  const items = [
    { label: labels("agency_commission"), amount: 840, fill: "fill-[#6b6257]", dot: "bg-[#6b6257]" },
    { label: labels("partner_commission"), amount: 420, fill: "fill-[#8d8276]", dot: "bg-[#8d8276]" },
    { label: labels("accommodation"), amount: 610, fill: "fill-[#b69a6a]", dot: "bg-[#b69a6a]" },
    { label: labels("transport"), amount: 45.5, fill: "fill-[#d9c9a8]", dot: "bg-[#d9c9a8]" },
  ];
  const money = (value: number) => `EUR ${value.toLocaleString("en", { minimumFractionDigits: 2 })}`;
  const offsets = items.map((_, index) => 2284.5 + items.slice(0, index).reduce((sum, item) => sum + item.amount, 0));
  return (
    <figure className="rounded-card bg-surface p-6 ring-1 ring-line md:p-10">
      <div className="figures flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <span>{t("gross")}</span><span className="text-[1.5rem] font-medium md:text-[1.75rem]">{money(gross)}</span>
      </div>
      <svg viewBox="0 0 4200 100" preserveAspectRatio="none" aria-hidden className="mt-5 h-5 w-full">
        <rect width="2284.5" height="100" className="fill-ink" />
        {items.map((item, index) => <rect key={item.label} x={offsets[index]! + 12} width={Math.max(8, item.amount - 12)} height="100" className={item.fill} />)}
      </svg>
      <dl className="figures mt-6 space-y-2.5">
        {items.map((item) => (
          <div key={item.label} className="flex items-baseline justify-between gap-6"><dt className="flex items-baseline gap-3"><span aria-hidden className={`size-2.5 shrink-0 ${item.dot}`} />{item.label}</dt><dd className="whitespace-nowrap">{`− ${item.amount.toLocaleString("en", { minimumFractionDigits: 2 })}`}</dd></div>
        ))}
        <div className="flex items-baseline justify-between gap-6 border-t border-ink pt-3 font-semibold"><dt className="flex items-baseline gap-3"><span aria-hidden className="size-2.5 shrink-0 bg-ink" />{t("net")}</dt><dd>{money(2284.5)}</dd></div>
        <div className="flex items-baseline justify-between gap-6 pt-3 text-soft"><dt>{t("received")}</dt><dd>{money(2100)}</dd></div>
        <div className="flex items-baseline justify-between gap-6 text-soft"><dt>{t("outstanding")}</dt><dd>{money(2100)}</dd></div>
      </dl>
      <figcaption className="mt-6 text-sm text-soft">{t("note")}</figcaption>
    </figure>
  );
}
