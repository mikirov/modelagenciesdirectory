import type { Metadata } from "next";
import Link from "next/link";
import { countryName } from "@/lib/domain/countries";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myRelationships } from "@/lib/domain/relationships";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Contracts" };
}

export default async function ContractsPage() {
  const actor = await requireActor();
  if (!actor.roles.some((role) => role === "freelance_model" || role === "represented_model")) redirect("/app/relationships");
  const rows = (await myRelationships(getDb(), actor.userId)).filter((row) => row.targetType === "agency");
  const labels = await getTranslations("labels");
  return (
    <>
      <PageHeader title="Contracts" intro="Local agencies you worked with, with the contract you added." />
      {rows.length === 0 ? (
        <EmptyState title="No contracts yet" action={<ButtonLink href="/app/contracts/new">Add contract</ButtonLink>}>Add a local agency contract after you sign or complete a placement.</EmptyState>
      ) : (
        <>
          <div className="mb-6"><ButtonLink href="/app/contracts/new" className="w-full sm:w-auto">Add contract</ButtonLink></div>
          <ul className="border-t border-ink">
            {rows.map((row) => (
              <li key={row.id} className="relative grid grid-cols-[1fr_auto] items-center gap-4 border-b border-line py-5 hover:bg-surface md:px-3">
                <div>
                  <h2 className="heading text-[1.375rem]">{row.targetSlug ? <Link className="after:absolute after:inset-0" href={`/app/agencies/${row.targetSlug}`}>{row.targetName}</Link> : row.targetName}</h2>
                  <p className="mt-1 text-soft">{[row.targetCity, row.targetCountry ? countryName(row.targetCountry) : null].filter(Boolean).join(", ")}</p>
                  <p className="mt-1 text-sm text-soft">{[row.startedOn, row.endedOn].filter(Boolean).join(" – ")}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={toneOf(row.status)}>{labels(`decision.${row.status}`)}</Badge>
                  {row.status === "verified" && !row.hasReview && !row.targetArchived ? <Link href={`/app/reviews/new?relationship=${row.id}`} className="relative z-10 link">Write review</Link> : null}
                  <span aria-hidden className="text-soft">→</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
