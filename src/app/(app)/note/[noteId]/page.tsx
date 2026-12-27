import { NotePageClient } from "@/components/editor/NotePageClient";

type NotePageProps = {
  params: Promise<{ noteId: string }>;
};

export default async function NotePage({ params }: NotePageProps) {
  const { noteId } = await params;
  return <NotePageClient noteId={noteId} />;
}
