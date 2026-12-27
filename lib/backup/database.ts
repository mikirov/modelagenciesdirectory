import type postgres from "postgres";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import type { Archive } from "./archive";

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Every table of the site, read at one moment. The migration history is left to the migrations. */
export async function readDatabase(sql: postgres.Sql): Promise<Archive> {
  return sql.begin("isolation level repeatable read read only", async (tx) => {
    const columns = await tx<Array<{ name: string; columns: string[] }>>`
      select c.table_name as name, array_agg(c.column_name::text order by c.ordinal_position) as columns
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
      where c.table_schema = 'public' and c.is_generated = 'NEVER'
      group by c.table_name order by c.table_name`;
    const tables: Archive["tables"] = [];
    for (const table of columns) {
      const stream = await tx.unsafe(`copy public.${quoted(table.name)} (${table.columns.map(quoted).join(", ")}) to stdout`).readable();
      tables.push({ name: table.name, columns: table.columns, rows: await text(stream) });
    }
    return { createdAt: new Date().toISOString(), tables };
  }) as Promise<Archive>;
}

/** Replaces everything in a migrated database with the backup. Needs a database owner that may switch off triggers. */
export async function writeDatabase(sql: postgres.Sql, archive: Archive): Promise<void> {
  await sql.begin(async (tx) => {
    await tx.unsafe("set local session_replication_role = replica");
    const existing = await tx<Array<{ name: string }>>`select tablename as name from pg_tables where schemaname = 'public'`;
    const missing = archive.tables.filter((table) => !existing.some((row) => row.name === table.name));
    if (missing.length) throw new Error(`Run the migrations first. Missing tables: ${missing.map((table) => table.name).join(", ")}`);
    await tx.unsafe(`truncate ${existing.map((row) => `public.${quoted(row.name)}`).join(", ")} cascade`);
    for (const table of archive.tables) {
      const stream = await tx.unsafe(`copy public.${quoted(table.name)} (${table.columns.map(quoted).join(", ")}) from stdin`).writable();
      await pipeline(Readable.from([table.rows]), stream);
    }
    await tx.unsafe(`
      select setval(pg_get_serial_sequence(format('public.%I', c.table_name), c.column_name), coalesce(x.max, 1), x.max is not null)
      from information_schema.columns c,
        lateral (select (xpath('/row/max/text()', query_to_xml(format('select max(%I) from public.%I', c.column_name, c.table_name), false, true, '')))[1]::text::bigint as max) x
      where c.table_schema = 'public' and pg_get_serial_sequence(format('public.%I', c.table_name), c.column_name) is not null`);
  });
}
