import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { PublicShell } from "@/components/site/chrome";
import { Lockup, Mark, WideMark } from "@/components/site/logo";
import { Button, ButtonLink } from "@/components/ui/button";
import { ArrowIcon, BellIcon, BookmarkIcon, SearchIcon, UserIcon, VerifiedIcon } from "@/components/ui/icons";
import { Accordion, Badge, Chip, DataTable, Details, EmptyState, Metric, Notice, PageHeader, Pagination, Panel, Skeleton, Tabs, Timeline } from "@/components/ui/primitives";
import { RatingBreakdown, RatingScale } from "@/components/ui/rating";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

/** Component reference for developers. Not translated, and not served in production. */
export default function DesignPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  const swatches = [
    ["Obsidian", "bg-[#0b0b0b]"], ["Ivory", "bg-[#f6f3ed]"], ["Champagne", "bg-[#b69a6a]"], ["Stone", "bg-[#d9d3c9]"],
    ["Taupe", "bg-[#8d8276]"], ["White", "bg-[#fffefc]"], ["Deep Grey (added)", "bg-[#6b6257]"], ["Deep Gold (added)", "bg-[#7d6740]"],
  ];
  return (
    <PublicShell>
      <div className="mx-auto max-w-[72rem] space-y-10 px-5 py-14 md:px-10">
        <PageHeader title="Design system" intro="Every component used across the site, in whichever theme is selected at the foot of the page. All data on this page is synthetic." />
        <Panel title="Logo">
          <div className="flex flex-wrap items-center gap-14"><Lockup className="w-72" alt="MAD. Model Agencies Directory by VÈLISHE Model Management" /><WideMark className="h-auto w-80" alt="MAD." /><Mark className="h-8" /></div>
        </Panel>
        <Panel title="Colour">
          <ul className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            {swatches.map(([name, className]) => (
              <li key={name}><span className={`block h-16 rounded-control ring-1 ring-line ${className}`} /><span className="mt-2 block text-sm">{name}</span></li>
            ))}
          </ul>
        </Panel>
        <Panel title="Type">
          <p className="display text-[4rem]">Know before you sign</p>
          <p className="heading mt-6 text-[1.625rem]">What other models have documented</p>
          <p className="mt-4 max-w-[66ch]">Body text is Inter at 15 to 17 pixels, with a line length under 75 characters. Figures align in columns: <span className="figures">1,250.00</span>.</p>
        </Panel>
        <Panel title="Buttons">
          <div className="flex flex-wrap items-center gap-4">
            <ButtonLink href="#content">Search the directory</ButtonLink><Button>Save changes</Button><Button variant="secondary">Compare</Button><Button variant="tertiary">View policy</Button>
            <Button variant="destructive">Withdraw</Button><Button disabled>Unavailable</Button><Button loading loadingLabel="Saving">Save</Button>
            <OpButton action="/api/v1/none" label="Open dialog" confirm={{ title: "Withdraw this review?", body: "It will no longer count towards the agency’s reputation.", confirmLabel: "Withdraw review", fields: [{ name: "reason", label: "Reason", type: "textarea", required: true }] }} />
          </div>
        </Panel>
        <Panel title="Icons"><div className="flex flex-wrap items-center gap-8"><SearchIcon className="size-7" /><BellIcon className="size-7" /><BellIcon dot className="size-7" /><UserIcon className="size-7" /><VerifiedIcon className="size-7" /><BookmarkIcon className="size-7" /><BookmarkIcon filled className="size-7" /><ArrowIcon className="size-7" /></div></Panel>
        <Panel title="Status and labels">
          <div className="flex flex-wrap gap-6"><Badge>Application received</Badge><Badge verified>Verified business</Badge><Badge tone="caution">More information required</Badge><Badge tone="negative">Subscription past due</Badge><Chip>Editorial</Chip><Chip>Runway</Chip></div>
        </Panel>
        <Panel title="Ratings">
          <div className="grid gap-10 md:grid-cols-2">
            <RatingBreakdown notShown="Not shown yet" scoreLabel={(c, s) => `${c}: ${s} out of 5`} categories={[{ key: "a", label: "Financial transparency", average: 4.2 }, { key: "b", label: "Payment reliability", average: 2.6 }, { key: "c", label: "Accommodation", average: null }]} />
            <div><p className="figures text-[2.5rem] font-medium leading-none">3.8</p><p className="mt-2 text-soft">Average of 14 published reviews</p><div className="mt-4"><RatingScale wide value={3.8} label="3.8 out of 5" /></div></div>
          </div>
        </Panel>
        <Panel title="Metrics"><div className="grid gap-6 sm:grid-cols-3"><Metric label="Gross booking value" value="EUR 4,200.00" /><Metric label="Received" value="EUR 2,100.00" note="Last payment 4 March" /><Metric label="Outstanding" value="EUR 1,260.00" /></div></Panel>
        <Panel title="Tabs, table, pages">
          <Tabs label="Example" current="a" items={[{ key: "a", href: "#a", label: "Published" }, { key: "b", href: "#b", label: "In moderation" }]} />
          <DataTable caption="Example" rowKey={(r) => r.id} rows={[{ id: "1", n: "Sample Agency Aster", v: "4.1" }, { id: "2", n: "Sample Agency Borage", v: "3.2" }]} columns={[{ key: "n", header: "Agency", cell: (r) => r.n, sortHref: "#", sorted: "ascending" }, { key: "v", header: "Average", align: "right", cell: (r) => r.v }]} />
          <Pagination page={2} pageCount={4} hrefFor={(p) => `#${p}`} labels={{ nav: "Pages", previous: "Previous", next: "Next", position: "Page 2 of 4" }} />
        </Panel>
        <Panel title="Timeline and details"><div className="grid gap-10 md:grid-cols-2"><Timeline items={[{ key: "1", title: "Application received", at: "2 March 2026, 10:14", tone: "positive" }, { key: "2", title: "More information required", at: "4 March 2026, 09:02", tone: "caution", detail: "Please upload a clearer copy of the booking confirmation." }]} /><Details items={[{ label: "Country", value: "Italy" }, { label: "Markets", value: "Editorial, runway" }]} /></div></Panel>
        <Panel title="Notices"><div className="space-y-4"><Notice title="Approval and payment are separate">Your membership starts once payment is confirmed.</Notice><Notice tone="negative" title="This file could not be read">Upload a PDF, JPG, PNG or WebP file.</Notice><EmptyState title="No saved agencies yet" action={<Button variant="secondary">Search the directory</Button>}>Save an agency to compare it with others later. Only you can see this list.</EmptyState><Skeleton className="h-5 w-1/2" /></div></Panel>
        <Panel title="Questions"><Accordion items={[{ key: "1", title: "Who can see my evidence?", body: "Only you and the authorised reviewer handling your submission." }]} /></Panel>
        <Panel title="Form">
          <OpForm action="/api/v1/none" submitLabel="Send for review" fields={[
            { name: "name", label: "Professional name", required: true, half: true }, { name: "gross", label: "Gross booking value", type: "money", suffix: "EUR", half: true },
            { name: "country", label: "Country", type: "select", options: [{ value: "IT", label: "Italy" }], half: true }, { name: "date", label: "Booking date", type: "date", half: true },
            { name: "scores", label: "Scores", type: "scores", required: true, help: "1 is poor and 5 is excellent.", options: [{ value: "a", label: "Punctuality" }, { value: "b", label: "Communication" }] },
            { name: "markets", label: "Markets", type: "multiselect", options: [{ value: "e", label: "Editorial" }, { value: "r", label: "Runway" }] },
            { name: "body", label: "What happened", type: "textarea", maxLength: 2000, help: "Describe the work, not the person." },
            { name: "files", label: "Evidence", type: "files", required: true }, { name: "agree", label: "This is based on my own professional experience.", type: "checkbox", required: true },
          ]} />
        </Panel>
      </div>
    </PublicShell>
  );
}
