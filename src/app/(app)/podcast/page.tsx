import { PodcastView } from "@/components/podcast/PodcastView";

// The key is added in Vercel after the build, so check it on every visit.
export const dynamic = "force-dynamic";

export default function PodcastPage() {
  return <PodcastView hasKey={Boolean(process.env.GEMINI_API_KEY?.trim())} />;
}
