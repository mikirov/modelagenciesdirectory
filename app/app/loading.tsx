import { getTranslations } from "next-intl/server";
import { PageSkeleton } from "@/components/ui/primitives";

export default async function Loading() {
  return <PageSkeleton label={(await getTranslations("ui"))("loading")} />;
}
