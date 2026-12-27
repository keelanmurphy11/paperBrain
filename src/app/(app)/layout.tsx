import { AppShell } from "@/components/layout/AppShell";
import { PodcastJobWatcher } from "@/components/podcast/use-podcast-jobs";
import { features } from "@/lib/features";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppShell>
      {children}
      {features.podcastAgent ? <PodcastJobWatcher /> : null}
    </AppShell>
  );
}
