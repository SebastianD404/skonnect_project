import HomePageContent from "../HomePageContent";
import YouthDashboardWelcomeToast from "./YouthDashboardWelcomeToast";
import { getYouthPortalHeroImageUrl } from "@/lib/youth-portal-settings";

export const dynamic = "force-dynamic";

export default async function YouthDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string; email_confirmation?: string }>;
}) {
  const [params, initialHeroImageUrl] = await Promise.all([
    searchParams,
    getYouthPortalHeroImageUrl(),
  ]);
  const showWelcomeToast =
    params.welcome === "1" || params.email_confirmation === "success";

  return (
    <>
      <YouthDashboardWelcomeToast show={showWelcomeToast} />
      <HomePageContent initialHeroImageUrl={initialHeroImageUrl} />
    </>
  );
}
