import { isConfigured } from "@/lib/env";
import { getAuth } from "@/lib/auth/server";

const handler = (request: Request) => (isConfigured() ? getAuth().handler(request) : Response.json({ code: "NOT_OPEN" }, { status: 503 }));
export { handler as GET, handler as POST };
