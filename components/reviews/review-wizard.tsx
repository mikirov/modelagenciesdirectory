"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/components/form/api";
import type { ApiError } from "@/components/form/types";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import type { AgencyYesNoQuestion, ReviewTargetType } from "@/lib/domain/constants";
import { reviewStepsFor } from "@/lib/domain/review-questions";

const STAR = "M12 2.5l2.9 6.4 7 .8-5.2 4.7 1.45 6.9L12 17.8l-6.15 3.5 1.45-6.9L2.1 9.7l7-.8z";

export interface ReviewWizardStrings {
  step: string; back: string; next: string; yes: string; no: string; starLabel: string; leaveReview: string;
  commentHelp: string; publish: string; truthful: string; working: string; error: string;
}

export function ReviewWizard({
  action, relationshipId, targetType, targetName, mode = "create", initial, prompts, strings,
}: {
  action: string;
  relationshipId: string;
  targetType: ReviewTargetType;
  targetName: string;
  mode?: "create" | "amend";
  initial?: { scores?: Record<string, number>; answers?: Record<string, boolean>; body?: string; title?: string };
  prompts: Record<string, string>;
  strings: ReviewWizardStrings;
}) {
  const questions = reviewStepsFor(targetType);
  const total = questions.length + 1;
  const [index, setIndex] = useState(0);
  const [scores, setScores] = useState<Record<string, number>>(initial?.scores ?? {});
  const [answers, setAnswers] = useState<Record<string, boolean>>(initial?.answers ?? {});
  const [body, setBody] = useState(initial?.body ?? "");
  const [truthful, setTruthful] = useState(mode === "amend");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const question = index < questions.length ? questions[index]! : null;
  const canContinue = !question
    ? body.trim().length >= 20 && truthful && !busy
    : question.kind === "stars"
      ? typeof scores[question.key] === "number"
      : answers[question.key] !== undefined;

  async function publish() {
    if (busy || !canContinue) return;
    setBusy(true);
    setError(null);
    const result = await callApi<{ id: string; type: string }>(action, {
      method: "POST",
      body: mode === "create" ? { relationshipId, scores, answers, body, truthful } : { scores, answers, body, truthful },
      offline: strings.error,
      unexpected: strings.error,
    });
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.push("/app/reviews");
    router.refresh();
  }

  return (
    <section aria-labelledby="review-question" className="mx-auto max-w-xl">
      <div className="mb-6 flex items-center justify-between gap-4">
        {index > 0 ? (
          <button type="button" onClick={() => setIndex(index - 1)} className="rounded-full px-2 py-1 text-sm underline decoration-gold underline-offset-4" aria-label={strings.back}>
            ← {strings.back}
          </button>
        ) : <span />}
        <p className="figures text-sm text-soft" aria-live="polite">{strings.step.replace("{current}", String(index + 1)).replace("{total}", String(total))}</p>
      </div>

      {question ? (
        <div>
          <p className="caps text-sm text-soft">{targetName}</p>
          <h2 id="review-question" className="heading mt-2 text-[1.7rem] leading-tight">{prompts[question.promptKey] ?? question.key}</h2>
          {question.kind === "stars" ? (
            <div className="mt-8 flex flex-wrap justify-center gap-2" role="radiogroup" aria-labelledby="review-question">
              {[1, 2, 3, 4, 5].map((value) => {
                const selected = (scores[question.key] ?? 0) >= value;
                return (
                  <button
                    key={value} type="button" role="radio" aria-checked={(scores[question.key] ?? 0) === value} aria-label={strings.starLabel.replace("{value}", String(value))}
                    onClick={() => setScores((current) => ({ ...current, [question.key]: value }))}
                    className="grid size-14 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
                  >
                    <svg aria-hidden viewBox="0 0 24 24" className="size-11"><path d={STAR} className={selected ? "fill-gold" : "fill-line"} /></svg>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-2 gap-3" role="radiogroup" aria-labelledby="review-question">
              {[{ value: true, label: strings.yes }, { value: false, label: strings.no }].map((option) => (
                <button
                  key={option.label} type="button" role="radio" aria-checked={answers[question.key] === option.value}
                  onClick={() => setAnswers((current) => ({ ...current, [question.key as AgencyYesNoQuestion]: option.value }))}
                  className={`min-h-14 rounded-control px-5 py-3 text-base font-medium ring-1 transition-colors ${answers[question.key] === option.value ? "bg-ink text-on-ink ring-ink" : "bg-surface ring-line hover:ring-ink"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          <div className="mt-8">
            <Button type="button" className="w-full" disabled={!canContinue} onClick={() => setIndex(index + 1)}>{strings.next}</Button>
          </div>
        </div>
      ) : (
        <div>
          <h2 id="review-question" className="heading text-[1.7rem] leading-tight">{strings.leaveReview}</h2>
          <label className="mt-5 block space-y-1.5">
            <span className="sr-only">{strings.leaveReview}</span>
            <textarea className="control min-h-44" maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)} aria-describedby="comment-help" required />
          </label>
          <p id="comment-help" className="mt-2 text-sm text-soft">{strings.commentHelp} {body.trim().length}/4000</p>
          <label className="mt-5 flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ink" checked={truthful} onChange={(event) => setTruthful(event.target.checked)} />
            <span>{strings.truthful}</span>
          </label>
          {error ? <div className="mt-5"><Notice tone="negative" role="alert" title={error.message} /></div> : null}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row-reverse">
            <Button type="button" className="w-full sm:flex-1" disabled={!canContinue} loading={busy} loadingLabel={strings.working} onClick={() => void publish()}>{strings.publish}</Button>
            <Button type="button" variant="tertiary" className="w-full sm:w-auto" onClick={() => setIndex(index - 1)}>{strings.back}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
