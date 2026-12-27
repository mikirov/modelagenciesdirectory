import { expect, test } from "bun:test";
import { databaseSsl } from "@/lib/db/ssl";

test("every database away from this machine is reached over an encrypted connection", () => {
  for (const url of ["postgres://u:p@db.example.test:5432/app", "postgres://u:p@db.example.test/app?sslmode=disable"]) expect(databaseSsl(url)).toEqual({ ssl: "require" });
  expect(databaseSsl("postgres://u:p@db.example.test/app?sslmode=verify-full")).toEqual({});
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) expect(databaseSsl(`postgres://u:p@${host}:5432/app`)).toEqual({});
});
