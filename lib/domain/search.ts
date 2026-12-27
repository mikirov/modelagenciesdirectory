import "server-only";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import { can } from "@/lib/permissions/check";
import { agencyFilterSchema, searchAgencies } from "./agencies";
import { hiddenFrom } from "./blocks";
import { brandFilterSchema, searchBrands } from "./brands";
import { modelFilterSchema, searchModels } from "./models";
import { photographerFilterSchema, searchPhotographers } from "./photographers";

const PER_GROUP = 5;
const first = <T>({ rows, total }: { rows: T[]; total: number }) => ({ rows: rows.slice(0, PER_GROUP), total });

export const searchOperations = [
  op({
    method: "GET", path: "/search", tag: "Member directory", summary: "One search across agencies, models, photographers and brands. A group you may not browse is null", auth: "user", output: dto.searchDto,
    input: z.object({ q: z.string().trim().min(2).max(100) }), limit: { max: 120, windowSeconds: 600 },
    handler: async ({ db, actor, settings, input }) => {
      const [agencies, models, photographers, brands] = await Promise.all([
        can(actor, "browse_directory", settings) ? searchAgencies(db, agencyFilterSchema.parse(input), settings, { hidden: await hiddenFrom(db, actor) }).then(first) : null,
        can(actor, "browse_models", settings) ? searchModels(db, actor, settings, modelFilterSchema.parse(input)).then(first) : null,
        can(actor, "browse_photographers", settings) ? searchPhotographers(db, actor, settings, photographerFilterSchema.parse(input)).then(first) : null,
        can(actor, "browse_brands", settings) ? searchBrands(db, actor, settings, brandFilterSchema.parse(input)).then(first) : null,
      ]);
      return { agencies, models, photographers, brands };
    },
  }),
];
