import { mock } from "bun:test";
// `server-only` throws outside a React Server Component build.
mock.module("server-only", () => ({}));
process.env.PASSWORD_BREACH_CHECK = "off";
