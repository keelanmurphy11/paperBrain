import { AppShell } from "@/components/layout/AppShell";
import { PodcastJobWatcher } from "@/components/podcast/use-podcast-jobs";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppShell>
      {children}
      <PodcastJobWatcher />
    </AppShell>
  );
}
