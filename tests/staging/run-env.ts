import { randomBytes } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
process.env.STAGING_E2E = "1";
process.env.STAGING_RUN ??= randomBytes(3).toString("hex");
