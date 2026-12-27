import Link from "next/link";
import type { ReactNode } from "react";
import { policyBlocks } from "@/lib/domain/policies";
import { slugify } from "@/lib/domain/slug";

/** Latin headings keep their existing anchors. Headings without Latin letters, such as Bulgarian ones, keep their own letters. */
const anchorOf = (heading: string): string =>
  /[a-z]/i.test(heading) ? slugify(heading) : heading.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export const policyHeadings = (text: string) => policyBlocks(text).filter((block) => block.startsWith("## ")).map((block) => ({ id: anchorOf(block.slice(3)), title: block.slice(3) }));

const rowOf = (line: string) => line.replace(/^\|\s*|\s*\|$/g, "").split(/\s+\|\s+/);

/** A table on wide screens. On phones every row becomes a short list, so nothing scrolls sideways. */
function PolicyTable({ lines }: { lines: string[] }) {
  const [head, ...rows] = lines.map(rowOf);
  return (
    <table className="policy-table" role="table">
      <thead role="rowgroup"><tr role="row">{head!.map((cell) => <th key={cell} role="columnheader" scope="col">{cell}</th>)}</tr></thead>
      <tbody role="rowgroup">
        {rows.map((cells) => (
          <tr key={cells[0]} role="row">{cells.map((cell, index) => (
            index === 0 ? <th key={index} role="rowheader" scope="row">{cell}</th> : <td key={index} role="cell"><span className="policy-label" aria-hidden="true">{head![index]}</span>{cell}</td>
          ))}</tr>
        ))}
      </tbody>
    </table>
  );
}

/** "[words](/path)" becomes a link. Only addresses on this site, so an edited policy cannot send readers elsewhere. */
function inline(text: string): ReactNode {
  const parts = text.split(/(\[[^\]\n]+\]\(\/[\w\-/#]*\))/g);
  if (parts.length === 1) return text;
  return parts.map((part, index) => {
    const link = /^\[([^\]]+)\]\((\/[\w\-/#]*)\)$/.exec(part);
    return link ? <Link key={index} className="link" href={link[2]!}>{link[1]}</Link> : part;
  });
}

/** Policies are plain text: "## " starts a section, "- " a list item, "| " a table row, "[words](/path)" a link. */
export function PolicyText({ text, level = 2, className = "" }: { text: string; level?: 2 | 3; className?: string }) {
  const Heading = level === 2 ? "h2" : "h3";
  const render = (block: string, index: number): ReactNode => {
    if (block.startsWith("## ")) return <Heading key={index} id={level === 2 ? anchorOf(block.slice(3)) : undefined} className={level === 2 ? "scroll-mt-20" : "heading text-[1.25rem]"}>{block.slice(3)}</Heading>;
    const lines = block.split("\n");
    if (lines.every((line) => line.startsWith("- "))) return <ul key={index}>{lines.map((line) => <li key={line}>{inline(line.slice(2))}</li>)}</ul>;
    if (lines.length > 1 && lines.every((line) => line.startsWith("|"))) return <PolicyTable key={index} lines={lines} />;
    return <p key={index} className="whitespace-pre-line break-words">{inline(block)}</p>;
  };
  return <div className={`prose-mad ${className}`}>{policyBlocks(text).map(render)}</div>;
}
