import { openApi } from "@/lib/api/openapi";
import { operations } from "@/lib/api/registry";

/** Administration is left out of the public description. Access to it never depends on that. */
export const GET = () => Response.json(openApi(operations.filter((operation) => typeof operation.auth !== "object")));
