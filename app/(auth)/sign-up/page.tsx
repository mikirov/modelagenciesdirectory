import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.signUp"))("title") };
}

export default async function SignUpPage({ searchParams }: Props) {
  const query = await searchParams;
  const params = new URLSearchParams({ mode: "sign-up" });
  if (query.next) params.set("next", query.next);
  redirect(`/auth?${params.toString()}`);
}
