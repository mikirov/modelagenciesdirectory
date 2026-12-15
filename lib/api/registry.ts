import "server-only";
import { fileOperations } from "@/lib/domain/files";
import type { Operation } from "./define";
import { compile } from "./dispatch";

export const operations: Operation[] = [...fileOperations];
export const routes = compile(operations);
