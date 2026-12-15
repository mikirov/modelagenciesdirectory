import { dispatch } from "@/lib/api/dispatch";
import { routes } from "@/lib/api/registry";

type Context = { params: Promise<{ path: string[] }> };
const handler = async (request: Request, { params }: Context) => dispatch(request, (await params).path, routes);

export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
