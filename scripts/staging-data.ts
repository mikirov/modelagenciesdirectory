import type { Sql, TransactionSql } from "postgres";
import type Stripe from "stripe";

interface Reference { child: string; column: string; parent: string; parentColumn: string; nullable: boolean }

/** Empty these instead of deleting the row that holds them: the row belongs to someone or something else. */
const LOOSE_COLUMNS = new Set(["mother_agency_id", "existing_agency_id", "reviewer_agency_id", "agency_id", "free_pass_id"]);
const isLoose = ({ column, parent, nullable }: Reference) => nullable && (parent === "users" || column.endsWith("_file_id") || LOOSE_COLUMNS.has(column));

const references = (tx: TransactionSql) => tx<Reference[]>`
  select c.conrelid::regclass::text as child, a.attname as "column", c.confrelid::regclass::text as parent, p.attname as "parentColumn", not a.attnotnull as nullable
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  join pg_attribute p on p.attrelid = c.confrelid and p.attnum = c.confkey[1]
  where c.contype = 'f' and c.connamespace = 'public'::regnamespace`;

async function deleteWithDependents(tx: TransactionSql, all: Reference[], table: string, column: string, values: string[]): Promise<void> {
  if (values.length === 0) return;
  const incoming = all.filter((reference) => reference.parent === table);
  for (const parentColumn of new Set(incoming.map((reference) => reference.parentColumn))) {
    const rows = await tx`select distinct ${tx(parentColumn)}::text as value from ${tx(table)} where ${tx(column)}::text = any(${values})`;
    const keys = rows.map((row) => row.value as string).filter(Boolean);
    if (keys.length === 0) continue;
    const pointing = incoming.filter((reference) => reference.parentColumn === parentColumn);
    for (const reference of pointing.filter((item) => !isLoose(item))) await deleteWithDependents(tx, all, reference.child, reference.column, keys);
    for (const reference of pointing.filter(isLoose)) await tx`update ${tx(reference.child)} set ${tx(reference.column)} = null where ${tx(reference.column)}::text = any(${keys})`;
  }
  await tx`delete from ${tx(table)} where ${tx(column)}::text = any(${values})`;
}

export interface Removed { accounts: number; agencies: number; customers: number; kept: number }

/**
 * Removes accounts that staging tests created, everything that hangs on them, and their sandbox customers.
 * `pattern` is a LIKE pattern. Only addresses at example.test and unclaimed.invalid are ever matched, which no real person can have.
 * The audit log is append-only and stays, as do accounts with records the database refuses to delete.
 */
export async function removeTestAccounts(sql: Sql, stripe: Stripe | null, pattern: string, created = { from: new Date(0), to: new Date() }): Promise<Removed> {
  const matched = await sql<{ id: string; created_at: Date; customer_id: string | null; locked: boolean }[]>`
    select u.id, u.created_at, c.customer_id,
      exists (select 1 from guardian_relationships g join guardian_consents gc on gc.guardian_relationship_id = g.id where u.id in (g.minor_user_id, g.guardian_user_id))
      or exists (select 1 from financial_reports r join financial_report_versions v on v.report_id = r.id where r.user_id = u.id) as locked
    from users u left join stripe_customers c on c.user_id = u.id
    where u.email like ${pattern} and (u.email like '%@example.test' or u.email like '%@unclaimed.invalid')
      and u.created_at between ${created.from} and ${created.to}`;
  const accounts = matched.filter((user) => !user.locked);
  if (accounts.length === 0) return { accounts: 0, agencies: 0, customers: 0, kept: matched.length };

  const customers = accounts.flatMap((user) => user.customer_id ?? []);
  for (const customer of stripe ? customers : []) {
    await stripe!.customers.del(customer).catch((error: { code?: string }) => {
      if (error.code !== "resource_missing") throw error;
    });
  }

  const ids = accounts.map((user) => user.id);
  const since = new Date(Math.min(...accounts.map((user) => user.created_at.getTime())) - 60_000);
  const agencies = await sql.begin(async (tx) => {
    const all = [...await references(tx)];
    const placeholders = await tx<{ id: string }[]>`
      select u.id from users u join user_roles r on r.user_id = u.id where u.email like '%@unclaimed.invalid' and r.granted_by = any(${ids})`;
    const listings = await tx<{ id: string }[]>`
      select a.id from agency_profiles a where a.created_at >= ${since} and a.created_at <= ${created.to} and (
        a.synthetic
        or a.id in (select agency_id from agency_representatives where user_id = any(${ids}))
        or a.id::text in (select answers->>'createdAgencyId' from applications where user_id = any(${ids}))
        or a.id::text in (select entity_id from audit_logs where action = 'agency.create' and actor_id = any(${ids})))`;
    await deleteWithDependents(tx, all, "users", "id", [...ids, ...placeholders.map((user) => user.id)]);
    await deleteWithDependents(tx, all, "agency_profiles", "id", listings.map((agency) => agency.id));
    await tx`delete from withdrawal_requests where account_email like ${pattern} and account_email like '%@example.test'`;
    return listings.length;
  });
  return { accounts: accounts.length, agencies, customers: customers.length, kept: matched.length - accounts.length };
}
