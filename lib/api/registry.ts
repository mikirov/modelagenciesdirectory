import "server-only";
import { applicationOperations } from "@/lib/domain/applications";
import { fileOperations } from "@/lib/domain/files";
import { guardianOperations } from "@/lib/domain/guardians";
import type { Operation } from "./define";
import { compile } from "./dispatch";

export const operations: Operation[] = [...applicationOperations, ...guardianOperations, ...fileOperations];
export const routes = compile(operations);
