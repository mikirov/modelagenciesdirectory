import { requireActor } from "@/lib/auth/session";
export default async function MemberHome() {
  const actor = await requireActor();
  return <h1 className="display text-[2.5rem]">{actor.name}</h1>;
}
