import "server-only";
import { accountOperations } from "@/lib/domain/account";
import { agencyOperations } from "@/lib/domain/agencies";
import { applicationOperations } from "@/lib/domain/applications";
import { billingOperations } from "@/lib/domain/billing";
import { caseOperations } from "@/lib/domain/cases";
import { fileOperations } from "@/lib/domain/files";
import { guardianOperations } from "@/lib/domain/guardians";
import { modelOperations } from "@/lib/domain/models";
import { privacyOperations } from "@/lib/domain/privacy";
import { relationshipOperations } from "@/lib/domain/relationships";
import { reviewOperations } from "@/lib/domain/reviews";
import { supportOperations } from "@/lib/domain/support";
import type { Operation } from "./define";
import { compile } from "./dispatch";

export const operations: Operation[] = [...agencyOperations, ...applicationOperations, ...modelOperations, ...guardianOperations, ...relationshipOperations, ...reviewOperations, ...caseOperations, ...billingOperations, ...fileOperations, ...accountOperations, ...privacyOperations, ...supportOperations];
export const routes = compile(operations);
