import "server-only";
import { accountOperations } from "@/lib/domain/account";
import { agencyOperations } from "@/lib/domain/agencies";
import { agencyInviteOperations } from "@/lib/domain/agency-invites";
import { applicationOperations } from "@/lib/domain/applications";
import { billingOperations } from "@/lib/domain/billing";
import { brandOperations } from "@/lib/domain/brands";
import { caseOperations } from "@/lib/domain/cases";
import { fileOperations } from "@/lib/domain/files";
import { freePassOperations } from "@/lib/domain/free-passes";
import { guardianOperations } from "@/lib/domain/guardians";
import { insightOperations } from "@/lib/domain/insights";
import { modelOperations } from "@/lib/domain/models";
import { peopleOperations } from "@/lib/domain/people";
import { photographerOperations } from "@/lib/domain/photographers";
import { policyOperations } from "@/lib/domain/policies";
import { privacyOperations } from "@/lib/domain/privacy";
import { profileClaimOperations } from "@/lib/domain/profile-claims";
import { relationshipOperations } from "@/lib/domain/relationships";
import { contractOperations } from "@/lib/domain/contracts";
import { reportOperations } from "@/lib/domain/reports";
import { reviewOperations } from "@/lib/domain/reviews";
import { settingOperations } from "@/lib/domain/setting-forms";
import { supportOperations } from "@/lib/domain/support";
import { compile } from "./dispatch";

/** Not annotated on purpose: lib/api/types.ts reads the exact type of each one. */
export const operations = [...agencyOperations, ...profileClaimOperations, ...applicationOperations, ...agencyInviteOperations, ...modelOperations, ...photographerOperations, ...brandOperations, ...guardianOperations, ...relationshipOperations, ...contractOperations, ...reviewOperations, ...caseOperations, ...reportOperations, ...insightOperations, ...billingOperations, ...freePassOperations, ...fileOperations, ...accountOperations, ...privacyOperations, ...supportOperations, ...peopleOperations, ...settingOperations, ...policyOperations];
export const routes = compile(operations);
