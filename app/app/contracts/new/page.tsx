import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { countryOptions } from "@/lib/domain/countries";
import { today } from "@/lib/domain/dates";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Add contract" };
}

export default async function NewContractPage() {
  const actor = await requireActor();
  if (!actor.roles.some((role) => role === "freelance_model" || role === "represented_model")) redirect("/app/relationships");
  const t = await getTranslations("reviews.relationships");
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/contracts">Contracts</Link>} title="Add contract" intro="Add a local agency you worked with and the contract covering it." />
      <div className="max-w-3xl">
        <Panel>
          <OpForm
            action="/api/v1/contracts" submitLabel="Send contract for checking" redirectTo="/app/contracts"
            fields={[
              { name: "agencyName", label: "Agency name", required: true, maxLength: 120, half: true },
              { name: "agencyCountry", label: "Country", type: "select", required: true, half: true, options: countryOptions() },
              { name: "agencyCity", label: "City", required: true, maxLength: 80, half: true },
              { name: "startedOn", label: t("form.startedOn"), type: "date", required: true, half: true, max: today() },
              { name: "endedOn", label: t("form.endedOn"), help: t("form.endedOnHelp"), type: "date", half: true, max: today() },
              { name: "files", label: "Contract upload", help: "Your signed contract, booking confirmation or placement record. Keep private; only reviewers can open it.", type: "files", purpose: "relationship", required: true },
              { name: "earnings", label: "How much did you earn?", type: "number", help: "Total amount you earned under this contract in euro.", half: true },
              { name: "agencyPercent", label: "Agency percent of earnings", type: "number", min: "0", max: "100", half: true, suffix: "%" },
              { name: "modelPercent", label: "Model percent of earnings", type: "number", min: "0", max: "100", half: true, suffix: "%" },
              { name: "expenseFairness", label: "How fair were the agency expenses?", help: "Flight ticket, model apartment, transport to jobs and castings, comp cards.", type: "select", half: true, options: [1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} / 5` })) },
              { name: "websiteCharged", label: "Were you charged for being on the agency’s website?", type: "radio", half: true, options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
