/**
 * Gives an existing, confirmed account a staff role. This is the only way to
 * create the first administrator: nothing on the website can.
 *
 * bun run admin:grant person@example.com super_admin
 */
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { databaseSsl } from "../lib/db/ssl";
import * as schema from "../lib/db/schema";
import { STAFF_ROLES, type StaffRole } from "../lib/domain/constants";
import { describeTarget } from "./load-env";

const [email, role] = process.argv.slice(2);
if (!email || !STAFF_ROLES.includes(role as StaffRole)) {
  console.error(`Usage: bun run admin:grant <email> <role>\nRoles: ${STAFF_ROLES.join(", ")}`);
  process.exit(1);
}
console.log(`grant-staff: targeting ${describeTarget()}`);
const sql = postgres(process.env.DATABASE_URL!, { ...databaseSsl(process.env.DATABASE_URL!), max: 1 });
const db = drizzle(sql, { schema });
const [user] = await db.select().from(schema.users).where(and(eq(schema.users.email, email.toLowerCase()), eq(schema.users.emailVerified, true)));
if (!user) {
  console.error("No confirmed account uses that address. Register on the website and confirm the email first.");
  process.exitCode = 1;
} else {
  await db.insert(schema.staffRoles).values({ userId: user.id, role: role as StaffRole, grantedBy: "script" }).onConflictDoNothing();
  await db.insert(schema.auditLogs).values({ actorId: null, asStaff: true, action: "staff.grant", entityType: "user", entityId: user.id, reason: "Granted with the admin:grant script", details: { role } });
  console.log(`${role} granted. Turn on two-factor sign-in before opening /admin.`);
}
await sql.end();
