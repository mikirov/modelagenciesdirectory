import { isConfigured } from "@/lib/env";
import { withTokenForNativeOnly } from "@/lib/auth/native";
import { getAuth } from "@/lib/auth/server";

const handler = async (request: Request) =>
  isConfigured() ? withTokenForNativeOnly(request, await getAuth().handler(request)) : Response.json({ code: "NOT_OPEN" }, { status: 503 });
export { handler as GET, handler as POST };
