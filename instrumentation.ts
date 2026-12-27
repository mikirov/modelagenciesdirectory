import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { alertTeam, errorKind } = await import("@/lib/alerts");
  await alertTeam(`${request.method} ${context.routePath || "unknown route"}`, errorKind(error));
};
