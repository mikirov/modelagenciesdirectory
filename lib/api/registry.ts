import "server-only";
import { agencyOperations } from "@/lib/domain/agencies";
import { applicationOperations } from "@/lib/domain/applications";
import { billingOperations } from "@/lib/domain/billing";
import { fileOperations } from "@/lib/domain/files";
import { guardianOperations } from "@/lib/domain/guardians";
import { modelOperations } from "@/lib/domain/models";
import type { Operation } from "./define";
import { compile } from "./dispatch";

export const operations: Operation[] = [...agencyOperations, ...applicationOperations, ...modelOperations, ...guardianOperations, ...billingOperations, ...fileOperations];
export const routes = compile(operations);
