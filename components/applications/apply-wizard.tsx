"use client";

import Image from "next/image";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Badge, type Tone } from "@/components/ui/primitives";
import type { ApplicationType, MemberRole } from "@/lib/domain/constants";

export interface ApplyWizardRole {
  key: MemberRole;
  title: string;
  description: string;
  price: string;
  application?: { label: string; tone: Tone };
  href: string;
  action: string;
  actionAria: string;
}

export interface ApplyWizardType {
  key: ApplicationType;
  title: string;
  intro: string;
  image: string;
  roles: ApplyWizardRole[];
}

export interface ApplyWizardStrings {
  step1: string;
  step2: string;
  question: string;
  intro: string;
  roleQuestion: string;
  roleIntro: string;
  continue: string;
  back: string;
  selected: string;
}

export function ApplyWizard({ types, strings }: { types: ApplyWizardType[]; strings: ApplyWizardStrings }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedTypeKey, setSelectedTypeKey] = useState<ApplicationType | null>(null);
  const [selectedRoleKey, setSelectedRoleKey] = useState<MemberRole | null>(null);
  const selectedType = types.find((type) => type.key === selectedTypeKey) ?? null;
  const selectedRole = selectedType?.roles.find((role) => role.key === selectedRoleKey) ?? null;

  function chooseType(type: ApplyWizardType) {
    setSelectedTypeKey(type.key);
    setSelectedRoleKey(type.roles.length === 1 ? type.roles[0]!.key : null);
  }

  function continueToRoles() {
    if (!selectedType) return;
    setStep(2);
  }

  function backToTypes() {
    setStep(1);
  }

  return (
    <section aria-labelledby="apply-wizard-heading" className="pb-2">
      <div className="mb-3 flex items-center justify-between gap-4">
        <p className="caps text-[0.75rem] text-soft">{step === 1 ? strings.step1 : strings.step2}</p>
        {step === 2 ? (
          <button type="button" className="link inline-flex min-h-11 items-center text-sm" onClick={backToTypes}>
            {strings.back}
          </button>
        ) : null}
      </div>
      <div aria-hidden className="mb-7 h-[3px] w-full overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-gold transition-[width] duration-300" style={{ width: step === 1 ? "50%" : "100%" }} />
      </div>

      {step === 1 ? (
        <>
          <h2 id="apply-wizard-heading" className="heading text-[1.6rem] leading-tight">{strings.question}</h2>
          <p className="mt-2 max-w-[46ch] text-soft">{strings.intro}</p>
          <ul className="mt-5 space-y-4">
            {types.map((type) => {
              const selected = selectedTypeKey === type.key;
              const titleId = `wizard-type-${type.key}`;
              return (
                <li key={type.key}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    aria-labelledby={titleId}
                    onClick={() => chooseType(type)}
                    className={`group relative block w-full overflow-hidden rounded-card bg-surface text-left ring-1 transition-shadow ${selected ? "ring-2 ring-gold" : "ring-line"}`}
                  >
                    <span className="relative block aspect-[16/9] w-full overflow-hidden bg-sunken">
                      <Image src={type.image} alt="" width={640} height={400} className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                      {selected ? (
                        <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-xs font-medium text-on-ink">
                          <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M3 8.5 6.5 12 13 4.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          {strings.selected}
                        </span>
                      ) : null}
                    </span>
                    <span className="block p-4">
                      <span id={titleId} className="heading block text-[1.35rem] leading-tight">{type.title}</span>
                      <span className="mt-1.5 block text-sm leading-relaxed text-soft">{type.intro}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-6">
            <Button type="button" className="w-full" disabled={!selectedType} onClick={continueToRoles}>
              {strings.continue}
            </Button>
          </div>
        </>
      ) : null}

      {step === 2 && selectedType ? (
        <>
          <div className="overflow-hidden rounded-card ring-1 ring-line">
            <div className="relative aspect-[16/7] w-full bg-sunken">
              <Image src={selectedType.image} alt="" width={640} height={400} className="size-full object-cover" />
              <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/15 to-transparent" />
              <span className="heading absolute bottom-3 left-4 text-[1.5rem] text-on-ink">{selectedType.title}</span>
            </div>
          </div>
          <h2 id="apply-wizard-heading" className="heading mt-5 text-[1.6rem] leading-tight">{strings.roleQuestion}</h2>
          <p className="mt-2 max-w-[46ch] text-soft">{strings.roleIntro}</p>
          <div className="mt-4 space-y-3">
            {selectedType.roles.map((role) => {
              const selected = selectedRoleKey === role.key;
              const titleId = `wizard-role-${role.key}`;
              return (
                <button
                  key={role.key}
                  type="button"
                  aria-pressed={selected}
                  aria-labelledby={titleId}
                  onClick={() => setSelectedRoleKey(role.key)}
                  className={`flex w-full items-start gap-3 rounded-card bg-surface p-4 text-left ring-1 transition-colors ${selected ? "ring-2 ring-gold" : "ring-line"}`}
                >
                  <span aria-hidden className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border ${selected ? "border-ink bg-ink" : "border-control bg-transparent"}`}>
                    {selected ? <span className="size-2 rounded-full bg-on-ink" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span id={titleId} className="heading block text-[1.2rem] leading-tight">{role.title}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-soft">{role.description}</span>
                    <span className="figures mt-3 flex flex-wrap items-center gap-2 text-sm">
                      {role.application ? <Badge tone={role.application.tone}>{role.application.label}</Badge> : role.price}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-6">
            {selectedRole ? (
              <ButtonLink href={selectedRole.href} aria-label={selectedRole.actionAria} className="w-full">
                {selectedRole.action}
              </ButtonLink>
            ) : (
              <Button type="button" className="w-full" disabled>{strings.continue}</Button>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
