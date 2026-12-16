import "server-only";
import { agencyOperations } from "@/lib/domain/agencies";
import { applicationOperations } from "@/lib/domain/applications";
import { billingOperations } from "@/lib/domain/billing";
import { caseOperations } from "@/lib/domain/cases";
import { fileOperations } from "@/lib/domain/files";
import { guardianOperations } from "@/lib/domain/guardians";
import { modelOperations } from "@/lib/domain/models";
import { peopleOperations } from "@/lib/domain/people";
import { policyOperations } from "@/lib/domain/policies";
import { relationshipOperations } from "@/lib/domain/relationships";
import { reviewOperations } from "@/lib/domain/reviews";
import { settingOperations } from "@/lib/domain/setting-forms";
import type { Operation } from "./define";
import { compile } from "./dispatch";

export const operations: Operation[] = [...agencyOperations, ...applicationOperations, ...modelOperations, ...guardianOperations, ...relationshipOperations, ...reviewOperations, ...caseOperations, ...billingOperations, ...fileOperations, ...peopleOperations, ...settingOperations, ...policyOperations];
export const routes = compile(operations);
