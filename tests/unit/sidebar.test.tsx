// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Sidebar } from "@/components/layout/Sidebar";
import { features } from "@/lib/features";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/lib/folders-api", () => ({ fetchFolders: async () => [] }));
vi.mock("@/lib/notes-api", () => ({ fetchNoteList: async () => [] }));

const original = features.podcastAgent;
afterEach(() => {
  cleanup();
  features.podcastAgent = original;
});

function renderSidebar() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Sidebar notes={[]} onNewNoteInFolder={() => {}} />
    </QueryClientProvider>
  );
}

it("hides Add podcast while the feature is off", () => {
  features.podcastAgent = false;
  renderSidebar();
  expect(screen.getByRole("link", { name: /All Notes/ })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Add podcast" })).toBeNull();
});

it("links to the podcast page once the feature is on", () => {
  features.podcastAgent = true;
  renderSidebar();
  expect(
    screen.getByRole("link", { name: "Add podcast" }).getAttribute("href")
  ).toBe("/podcast");
});
