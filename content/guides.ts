/**
 * Long-form guides. Kept as data so each one gets a table of contents, article
 * metadata and links without extra work. To translate, add `content/<locale>`.
 * Keep to general, checkable statements: no invented figures or named agencies.
 */
export interface Guide {
  slug: string;
  title: string;
  /** Shown in search results: up to about 155 characters. */
  description: string;
  updated: string;
  intro: string;
  sections: Array<{ id: string; title: string; body: Array<string | { list: string[] }> }>;
}

export const guides: Guide[] = [
  {
    slug: "how-to-check-a-modelling-agency",
    title: "How to check a modelling agency before you sign",
    description: "A practical checklist for models: how to confirm that a modelling agency is real, what to ask about money and housing, and which warning signs to take seriously.",
    updated: "2026-12-15",
    intro: "Most agencies are ordinary businesses. A few are not, and some good ones are simply wrong for you. An hour of checking before you sign is cheaper than a season in the wrong place.",
    sections: [
      { id: "company", title: "Confirm that the company exists", body: [
        "Ask for the full registered company name, the registration number and the country it is registered in. Then look it up yourself in that country’s public company register. Many registers are free to search.",
        "Compare the details. The name on the contract, on the invoice and in the register should belong to the same company. In some countries and cities, agencies also need a licence to represent models or to arrange work. If that applies, ask for the licence number and check it with the authority that issues it.",
        { list: ["Does the website use an email address on its own domain?", "Is there a real office address, and does the agency answer the phone there?", "Do the social accounts link to the official website, and the website back to them?"] },
      ] },
      { id: "impersonation", title: "Rule out an impersonator", body: [
        "People pretend to be scouts for well-known agencies. If someone contacts you first, do not reply with photos or documents. Find the agency’s official website yourself, use the contact details there, and ask whether that person works for them.",
        "A genuine scout will not mind you checking.",
      ] },
      { id: "money", title: "Ask about money in writing", body: [
        "You should be able to explain, in one sentence, how the agency earns its share and when you are paid. If you cannot, keep asking.",
        { list: ["What commission does the agency take, and from which amount?", "If a partner agency is involved, does it take a separate share?", "Which costs are paid in advance and deducted later? Ask for a list.", "When do you receive your money after a job, and what happens if the client pays late?", "Will you get a statement for each job that shows the gross amount and every deduction?"] },
        "Be careful with large payments up front. Paying for test photos or printed cards can be normal, but you should be free to choose who provides them, and you should know the price before you agree.",
      ] },
      { id: "contract", title: "Read the contract slowly", body: [
        "Look for the length, whether it is exclusive and in which countries, how you can end it, and what happens to unpaid money when it ends. Check who may use your pictures and for how long.",
        "Take it home. If the contract is in a language you do not read well, get it translated. Ask a lawyer or a models’ union or association if anything is unclear. Nobody serious will refuse you a day or two.",
      ] },
      { id: "travel", title: "Before you travel for a placement", body: [
        { list: ["Get the placement terms in writing: dates, guarantee if there is one, housing, pocket money and flights.", "Ask what housing costs per week, how many people share it and whether you can see photos.", "Find out which visa or work permit you need, and who applies for it.", "Share your address and contact details with someone you trust, and agree on regular calls.", "Keep your own passport. Nobody may take it from you for safekeeping."] },
      ] },
      { id: "people", title: "Talk to people who worked with them", body: [
        "Ask the agency for two or three models you can contact, and find one or two yourself. Ask about specific things: were they paid on time, did the deductions match the agreement, what was the housing like?",
        "One bad story proves little, and so does one good one. Look for patterns, and for how the agency answers when something went wrong.",
      ] },
      { id: "warning", title: "Warning signs", body: [
        { list: ["Pressure to sign today.", "A request for money before there is any contract.", "Requests for nude or underwear photos by message, or a private meeting outside an office.", "Promises of fame or fixed earnings.", "Reluctance to put answers in writing.", "If you are under 18: any suggestion that your parents do not need to be involved."] },
        "Any one of these is a good reason to stop and check. If you feel unsafe, leave first and sort out the paperwork later.",
      ] },
    ],
  },
  {
    slug: "mother-agency-and-local-agency",
    title: "Mother agency and local agency: what is the difference?",
    description: "What a mother agency does, how it works with local partner agencies abroad, who pays whom, and what to agree before you are placed in another market.",
    updated: "2026-12-15",
    intro: "Models who work in several countries often have more than one agency at a time. The names describe their role towards you, not their size.",
    sections: [
      { id: "mother", title: "What a mother agency does", body: [
        "A mother agency is usually your first agency, or the one that looks after your career as a whole. It helps you build a portfolio, decides with you which markets suit you, and introduces you to agencies in other cities.",
        "It is your long-term contact. When something goes wrong in another country, your mother agency is normally the first one to call.",
      ] },
      { id: "local", title: "What a local agency does", body: [
        "A local agency, also called a partner or placement agency, represents you in its own market. It sends you to castings, negotiates with clients there, invoices them and often arranges housing during your stay.",
        "You can have different local agencies in different cities, usually agreed through your mother agency.",
      ] },
      { id: "stay", title: "On-stay and direct booking", body: [
        "“On stay” means that you travel to a city for a period and attend castings there. “Direct booking” means that a client books you from your pictures, and you travel only for the job.",
        "The risks differ. On stay, costs build up before you have earned anything. With direct bookings, the job is confirmed before you leave.",
      ] },
      { id: "money", title: "How the money moves", body: [
        "The client normally pays the local agency. The local agency takes its commission and any costs it advanced, then pays you or passes the money on through your mother agency. The mother agency receives its own share, either from the local agency or from your earnings.",
        "There are several ways to arrange this, so ask which one applies to you. The question to settle is simple: of every 100 that the client pays, how much reaches you, and who deducts what on the way?",
      ] },
      { id: "agree", title: "What to agree before a placement", body: [
        { list: ["Dates, and whether the stay can be shortened or extended.", "Commission of each agency, in writing.", "Which costs are advanced, with prices: flights, housing, cards, website, transport, pocket money.", "What happens if you earn less than the costs. Do you owe the difference?", "Who you can call, day or night, in both agencies."] },
      ] },
      { id: "without", title: "Working without a mother agency", body: [
        "Some models contact agencies abroad directly, and some prefer to stay independent. That can work well, but you then do the checking yourself: the company, the contract, the visa and the housing.",
      ] },
    ],
  },
  {
    slug: "model-commissions-and-deductions",
    title: "Commissions and deductions: how to read your statement",
    description: "How model earnings work, from the gross booking value to what reaches your account: agency commission, advances, common deductions and what to check.",
    updated: "2026-12-15",
    intro: "The amount a client pays and the amount you receive are rarely the same. Every step between them should be visible on paper.",
    sections: [
      { id: "four", title: "Four amounts that are easy to mix up", body: [
        { list: ["Gross booking value: what was agreed for the job, before anything is taken off.", "Invoiced: what has been billed to the client so far.", "Received: what has actually been paid.", "Net: what remains for you after all deductions."] },
        "“You earned 3,000” can mean any of these. Ask which one.",
      ] },
      { id: "commission", title: "Commission", body: [
        "Commission is the agency’s share. Check the percentage, and also what it is taken from. A percentage of the gross amount is not the same as a percentage of what remains after costs.",
        "Agencies may also charge the client a separate fee on top of your rate. That is common and does not have to reduce your pay, but it is fair to ask.",
      ] },
      { id: "deductions", title: "Common deductions", body: [
        { list: ["Commission of a partner agency.", "Housing during a placement.", "Printed cards, portfolio and test photos.", "A fee for being shown on the agency’s website.", "Pocket money and other advances.", "Flights, taxis and drivers.", "Bank charges and currency conversion.", "Taxes or social contributions, where the law requires them."] },
        "Each one should appear on its own line with an amount. “Expenses” alone is not enough for you to check anything.",
      ] },
      { id: "example", title: "An example", body: [
        "These figures are invented. A job is agreed at 4,200. The agency’s commission is 840 and the partner agency’s is 420. Housing costs 610 and taxis 45.50. The deductions add up to 1,915.50, so your net is 2,284.50.",
        "If the client has paid only half so far, 2,100 has been received and 2,100 is still outstanding. Your statement should show both facts: what you will get in total, and what has arrived.",
      ] },
      { id: "late", title: "When payment is late", body: [
        "Write down the date the job was invoiced and the date payment was due. Ask the agency in writing whether the client has paid. If the client has not, ask what the agency is doing about it. If the client has, ask when your share will be sent.",
        "Keep booking confirmations, statements and messages together. If you later need advice from a union, a lawyer or an authority, these are the first things they will ask for.",
      ] },
      { id: "records", title: "Keep your own record", body: [
        "Note every job: date, client, city, agreed amount, costs you were told about and what you received. After a few months you will see patterns that no single statement shows.",
      ] },
    ],
  },
];

export const guideBySlug = (slug: string) => guides.find((guide) => guide.slug === slug);
