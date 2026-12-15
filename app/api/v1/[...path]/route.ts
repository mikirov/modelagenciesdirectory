import { dispatch } from "@/lib/api/dispatch";
import { isConfigured } from "@/lib/env";
import { routes } from "@/lib/api/registry";

type Context = { params: Promise<{ path: string[] }> };
const handler = async (request: Request, { params }: Context) =>
  isConfigured() ? dispatch(request, (await params).path, routes) : Response.json({ error: { code: "not_open" } }, { status: 503 });

export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
