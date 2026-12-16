import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.signIn"))("title") };
}

export default async function SignInPage({ searchParams }: Props) {
  const query = await searchParams;
  const params = new URLSearchParams({ mode: "sign-in" });
  if (query.next) params.set("next", query.next);
  if (query.error) params.set("error", query.error);
  if (query.verified) params.set("verified", query.verified);
  redirect(`/auth?${params.toString()}`);
}
