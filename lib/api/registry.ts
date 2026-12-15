import "server-only";
import { agencyOperations } from "@/lib/domain/agencies";
import { applicationOperations } from "@/lib/domain/applications";
import { billingOperations } from "@/lib/domain/billing";
import { caseOperations } from "@/lib/domain/cases";
import { fileOperations } from "@/lib/domain/files";
import { guardianOperations } from "@/lib/domain/guardians";
import { modelOperations } from "@/lib/domain/models";
import { relationshipOperations } from "@/lib/domain/relationships";
import { reviewOperations } from "@/lib/domain/reviews";
import type { Operation } from "./define";
import { compile } from "./dispatch";

export const operations: Operation[] = [...agencyOperations, ...applicationOperations, ...modelOperations, ...guardianOperations, ...relationshipOperations, ...reviewOperations, ...caseOperations, ...billingOperations, ...fileOperations];
export const routes = compile(operations);
