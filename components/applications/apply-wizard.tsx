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
  features: string[];
  roles: ApplyWizardRole[];
}

export interface ApplyWizardStrings {
  step: string;
  question: string;
  intro: string;
  roleQuestion: string;
  roleIntro: string;
  continue: string;
  continueAs: string;
  back: string;
  selected: string;
}

function TypeIcon({ type, className = "" }: { type: ApplicationType; className?: string }) {
  const common = { "aria-hidden": true, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, className };
  if (type === "model") {
    return (
      <svg {...common}>
        <circle cx="12" cy="8" r="3.25" />
        <path d="M5.5 20c.6-3.4 2.9-5.25 6.5-5.25s5.9 1.85 6.5 5.25" />
      </svg>
    );
  }
  if (type === "agency") {
    return (
      <svg {...common}>
        <path d="M4.5 20V7.5L12 4l7.5 3.5V20" />
        <path d="M9 20v-4.5h6V20M9 9.5h1.5M13.5 9.5H15M9 12.5h1.5M13.5 12.5H15" />
      </svg>
    );
  }
  if (type === "photographer") {
    return (
      <svg {...common}>
        <path d="M4 8.5h3l1.4-2h7.2l1.4 2h3v10H4z" />
        <circle cx="12" cy="13.25" r="3" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M6 8.5h12l1.2 11.5H4.8z" />
      <path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" />
    </svg>
  );
}

export function ApplyWizard({ types, strings }: { types: ApplyWizardType[]; strings: ApplyWizardStrings }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedTypeKey, setSelectedTypeKey] = useState<ApplicationType | null>(null);
  const [selectedRoleKey, setSelectedRoleKey] = useState<MemberRole | null>(null);
  const selectedType = types.find((type) => type.key === selectedTypeKey) ?? null;
  const selectedRole = selectedType?.roles.find((role) => role.key === selectedRoleKey) ?? null;
  const totalSteps = selectedType && selectedType.roles.length > 1 ? 3 : 2;
  const stepLabel = strings.step.replace("{step}", String(step)).replace("{total}", String(totalSteps));
  const continueAs = selectedType ? strings.continueAs.replace("{type}", selectedType.title) : strings.continue;

  function chooseType(type: ApplyWizardType) {
    setSelectedTypeKey(type.key);
    setSelectedRoleKey(type.roles.length === 1 ? type.roles[0]!.key : null);
  }

  function back() {
    if (step === 3) setStep(2);
    else if (step === 2) setStep(1);
  }

  const backButton = step > 1 ? (
    <button
      type="button"
      aria-label={strings.back}
      onClick={back}
      className="grid size-11 place-items-center rounded-full text-ink transition-colors hover:bg-sunken"
    >
      <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.5 5.5 8 12l6.5 6.5" />
      </svg>
    </button>
  ) : <span aria-hidden className="size-11" />;

  return (
    <section aria-labelledby="apply-wizard-heading" className="mx-auto max-w-md pb-2">
      <div className="mb-5 flex items-center justify-between gap-4">
        {backButton}
        <div className="flex items-center gap-2" aria-hidden>
          {Array.from({ length: totalSteps }, (_, index) => (
            <span key={index} className={`size-1.5 rounded-full ${index + 1 === step ? "bg-ink" : "bg-line"}`} />
          ))}
        </div>
        <p className="caps min-w-11 text-right text-[0.6875rem] text-soft" aria-hidden>{step} / {totalSteps}</p>
      </div>
      <p className="sr-only" role="status">{stepLabel}</p>

      {step === 1 ? (
        <>
          <h2 id="apply-wizard-heading" className="heading text-center text-[1.9rem] leading-tight">{strings.question}</h2>
          <p className="mx-auto mt-2 max-w-[34ch] text-center text-sm leading-relaxed text-soft">{strings.intro}</p>
          <div className="mt-6 grid grid-cols-2 gap-3">
            {types.map((type) => {
              const selected = selectedTypeKey === type.key;
              const titleId = `wizard-type-${type.key}`;
              return (
                <button
                  key={type.key}
                  type="button"
                  aria-pressed={selected}
                  aria-labelledby={titleId}
                  onClick={() => chooseType(type)}
                  className={`group relative flex flex-col overflow-hidden rounded-[1.15rem] bg-surface text-left ring-1 transition-shadow ${selected ? "ring-2 ring-ink" : "ring-line"}`}
                >
                  <span className="relative block aspect-[5/4] w-full overflow-hidden bg-sunken">
                    <Image src={type.image} alt="" width={960} height={1050} className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                    <span aria-hidden className={`absolute right-2.5 top-2.5 grid size-7 place-items-center rounded-full ${selected ? "bg-ink text-on-ink" : "border border-ink/20 bg-ground/85 text-transparent"}`}>
                      <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M3 8.5 6.5 12 13 4.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </span>
                  <span className="block px-3 py-3 text-center">
                    <span id={titleId} className="heading block text-[1.15rem] leading-tight">{type.title}</span>
                    <span className="mt-1 block text-xs leading-snug text-soft">{type.intro}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-6">
            <Button type="button" className="w-full" disabled={!selectedType} onClick={() => setStep(2)}>
              {strings.continue}
            </Button>
          </div>
        </>
      ) : null}

      {step === 2 && selectedType ? (
        <div className="text-center">
          <div className="mx-auto aspect-[5/4] w-[62%] overflow-hidden rounded-[1.4rem] bg-sunken ring-1 ring-line">
            <Image src={selectedType.image} alt="" width={960} height={1050} className="size-full object-cover" />
          </div>
          <h2 id="apply-wizard-heading" className="heading mt-5 text-[2rem] leading-tight">{selectedType.title}</h2>
          <div aria-hidden className="mx-auto mt-3 h-px w-14 bg-gold" />
          <ul className="mx-auto mt-6 max-w-sm space-y-3 text-left">
            {selectedType.features.map((feature) => (
              <li key={feature} className="flex items-start gap-3 text-[0.9375rem] leading-snug">
                <svg aria-hidden viewBox="0 0 24 24" className="mt-0.5 size-5 shrink-0 text-ink" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="m8.5 12.25 2.3 2.25 4.7-5" />
                </svg>
                <span>{feature}</span>
              </li>
            ))}
          </ul>
          {selectedType.roles.length > 1 ? (
            <div className="mt-7">
              <Button type="button" className="w-full" onClick={() => setStep(3)}>
                {continueAs}
              </Button>
            </div>
          ) : selectedType.roles[0] ? (
            <>
              <p className="figures mt-6 text-sm text-soft">
                {selectedType.roles[0]!.application
                  ? <Badge tone={selectedType.roles[0]!.application.tone}>{selectedType.roles[0]!.application.label}</Badge>
                  : selectedType.roles[0]!.price}
              </p>
              <div className="mt-5">
                <ButtonLink href={selectedType.roles[0]!.href} aria-label={selectedType.roles[0]!.actionAria} className="w-full">
                  {selectedType.roles[0]!.action}
                </ButtonLink>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {step === 3 && selectedType ? (
        <>
          <h2 id="apply-wizard-heading" className="heading text-center text-[1.9rem] leading-tight">{strings.roleQuestion}</h2>
          <p className="mx-auto mt-2 max-w-[34ch] text-center text-sm leading-relaxed text-soft">{strings.roleIntro}</p>
          <div className="mt-6 space-y-3">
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
                  className={`flex w-full items-center gap-3 rounded-[1.15rem] bg-surface p-4 text-left ring-1 transition-colors ${selected ? "ring-2 ring-ink" : "ring-line"}`}
                >
                  <TypeIcon type={selectedType.key} className="size-6 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span id={titleId} className="block text-[0.98rem] font-semibold leading-tight">{role.title}</span>
                    <span className="mt-1 block text-xs leading-relaxed text-soft">{role.description}</span>
                    <span className="figures mt-2 block text-xs text-soft">
                      {role.application ? <Badge tone={role.application.tone}>{role.application.label}</Badge> : role.price}
                    </span>
                  </span>
                  <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full border ${selected ? "border-ink bg-ink text-on-ink" : "border-control"}`}>
                    {selected ? (
                      <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M3 8.5 6.5 12 13 4.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : null}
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
