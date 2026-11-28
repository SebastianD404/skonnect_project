import SettingsPageClient from "./SettingsPageClient";
import { getYouthPortalHeroImageUrl } from "@/lib/youth-portal-settings";

export default async function AdminSettingsPage() {
  const initialHeroImageUrl = await getYouthPortalHeroImageUrl();
  const dateLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-6 sm:gap-8">
      <SettingsPageClient
        dateLabel={dateLabel}
        initialHeroImageUrl={initialHeroImageUrl}
      />
    </div>
  );
}
