import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Badge, Notice, Panel } from "@/components/ui/primitives";
import { RatingScale } from "@/components/ui/rating";
import type { AgencyDimension } from "@/lib/domain/constants";
import { toneOf } from "@/lib/ui/tones";

/** One review with its full text and scores, for its author, its subject or staff. */
export async function ReviewBody({ title, body, scores, answers = [] }: { title: string; body: string; scores: Array<{ dimension: string; score: number }>; answers?: Array<{ question: string; answer: boolean }> }) {
  const [labels, ui, yesNo] = await Promise.all([getTranslations("labels.dimension"), getTranslations("ui"), getTranslations("reviews.yesNo")]);
  return (
    <div className="grid gap-x-12 gap-y-5 lg:grid-cols-[1fr_19rem]">
      <div>
        <h3 className="heading text-[1.25rem]">{title}</h3>
        <p className="mt-2 max-w-[66ch] whitespace-pre-line break-words">{body}</p>
      </div>
      <ul className="space-y-1.5">
        {scores.map((item) => {
          const label = labels(item.dimension as AgencyDimension);
          return <li key={item.dimension} className="grid grid-cols-[1fr_auto_1rem] items-center gap-3 text-sm"><span>{label}</span><RatingScale value={item.score} label={ui("ratingLabel", { category: label, score: item.score })} /><span aria-hidden className="figures text-right font-medium">{item.score}</span></li>;
        })}
      </ul>
      {answers.length > 0 ? (
        <ul className="lg:col-span-2 grid gap-2 sm:grid-cols-2">
          {answers.map((item) => (
            <li key={item.question} className="rounded-control bg-sunken px-3 py-2 text-sm">
              {yesNo(item.question as "informed_rate")}: <strong>{item.answer ? "Yes" : "No"}</strong>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export async function OwnReview({ heading, status, message, children, actions }: { heading: string; status: string; message?: { title: string; text: string } | null; children: ReactNode; actions?: ReactNode }) {
  const labels = await getTranslations("labels.review");
  return (
    <Panel title={heading} actions={<Badge tone={toneOf(status)}>{labels(status as "published")}</Badge>}>
      <div className="space-y-5">
        {message ? <Notice tone="caution" title={message.title}>{message.text}</Notice> : null}
        {children}
        {actions ? <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">{actions}</div> : null}
      </div>
    </Panel>
  );
}
