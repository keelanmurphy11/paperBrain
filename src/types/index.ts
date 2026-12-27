export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type NoteId = string;
export type TagId = string;
export type SourceId = string;
export type NoteLinkId = string;
export type FolderId = string;

/** Tiptap document JSON (ProseMirror schema). */
export type TipTapDoc = {
  type: "doc";
  content?: Json[];
  [key: string]: Json | undefined;
};

export type Note = {
  id: NoteId;
  title: string;
  content: TipTapDoc | Json;
  content_text: string;
  created_at: string;
  updated_at: string;
  user_id: string;
  folder_id: FolderId | null;
};

/** What the note list needs. Never save one of these back as a note. */
export type NoteSummary = Omit<Note, "content" | "content_text"> & {
  /** Start of the note text. */
  preview: string;
  /** First image in the note. */
  thumbnail: string | null;
};

export type Folder = {
  id: FolderId;
  name: string;
  parent_id: FolderId | null;
  user_id: string;
  position: number;
  is_inbox: boolean;
  created_at: string;
};

export type SourceType = "podcast" | "video" | "article" | "book" | "other";

export type Source = {
  id: SourceId;
  note_id: NoteId;
  url: string;
  title: string | null;
  created_at: string;
  /*
   * Added by 20261227165652_source_details.sql. Live since
   * 2026-12-27. Optional so that code building a plain source can omit them.
   */
  source_type?: SourceType | null;
  show_name?: string | null;
  episode_title?: string | null;
  guests?: string[];
  /** YYYY-MM-DD */
  published_on?: string | null;
};

export type Tag = {
  id: TagId;
  name: string;
  user_id: string;
};

export type NoteTag = {
  note_id: NoteId;
  tag_id: TagId;
};

export type NoteLink = {
  id: NoteLinkId;
  source_note_id: NoteId;
  target_note_id: NoteId;
  created_at: string;
};
