import { expect, test, type Page } from "@playwright/test";
import { TEST_USER } from "./config";

const GOOGLE = "generativelanguage.googleapis.com";

test.beforeEach(async ({ context, page }) => {
  await context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) =>
      new URL(route.request().url()).hostname === GOOGLE
        ? route.fulfill({ json: {}, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } })
        : route.abort()
  );
  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "Add podcast" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Add podcast" })).toBeVisible();
});

const makeNotes = (page: Page) => page.getByRole("button", { name: "Make notes" }).click();
/** Earlier tests leave finished podcasts behind, so wait for the new one. */
const started = (page: Page, title: string) =>
  expect(page.getByRole("button", { name: `Stop: ${title}` })).toBeVisible();
const firstJob = (page: Page) =>
  page.getByRole("region", { name: "Your podcasts" }).getByRole("listitem").first();

test("a Spotify link becomes a note that search can find", async ({ page }) => {
  await page.getByLabel("Podcast episode").fill("https://open.spotify.com/episode/abc123?si=1");
  await page.getByLabel("What should the notes focus on?").fill("sets per week");
  await makeNotes(page);
  await started(page, "Build Muscle with Ann Lee");
  await firstJob(page).getByRole("button", { name: "Open note" }).click({ timeout: 40_000 });

  await expect(page.getByPlaceholder("Untitled")).toHaveValue("Build Muscle with Ann Lee");
  const editor = page.locator(".ProseMirror");
  await expect(editor.getByText("Strength Lab: Build Muscle with Ann Lee")).toBeVisible();
  await expect(editor.getByRole("heading", { name: "Weekly sets" })).toBeVisible();
  await expect(editor).toContainText("Aim for ten hard sets per muscle (whole). 12:34");
  await expect(page.getByText("strength", { exact: true }).filter({ visible: true }).first()).toBeVisible();

  await page.goto("/");
  await page.getByRole("searchbox", { name: "Search notes" }).filter({ visible: true }).fill("hard sets");
  await expect(
    page.getByText("Build Muscle with Ann Lee").filter({ visible: true }).first()
  ).toBeVisible();
});

test("a vague request asks which episode, and a long one is done in parts", async ({ page }) => {
  await page.getByLabel("Podcast episode").fill("sleep");
  await makeNotes(page);
  const choices = page.getByRole("group", { name: "Which episode?" });
  await expect(choices.getByRole("button")).toHaveCount(2);
  await choices.getByRole("button", { name: /Sleep Basics/ }).click();

  // The work goes on with the page closed.
  await started(page, "Sleep Basics");
  await page.goto("about:blank");
  await page.waitForTimeout(20_000);
  await page.goto("/podcast");
  await firstJob(page).getByRole("button", { name: "Open note" }).click();
  await expect(page.locator(".ProseMirror").getByRole("heading", { name: "Combined" })).toBeVisible();
});

test("an uploaded file becomes a note", async ({ page }) => {
  await page.getByLabel("Audio file").setInputFiles({
    name: "gym_talk.mp3",
    mimeType: "audio/mpeg",
    buffer: Buffer.alloc(5 * 1024 * 1024),
  });
  await makeNotes(page);
  await started(page, "gym talk");
  await firstJob(page).getByRole("button", { name: "Open note" }).click({ timeout: 40_000 });
  await expect(page.getByPlaceholder("Untitled")).toHaveValue("gym talk");
});

test("a failure says what to do, and the entry can be removed", async ({ page }) => {
  await page.getByLabel("Audio file").setInputFiles({
    name: "Silent.mp3",
    mimeType: "audio/mpeg",
    buffer: Buffer.alloc(1000),
  });
  await makeNotes(page);
  await started(page, "Silent");
  await expect(firstJob(page).getByRole("alert")).toContainText("Check that it plays", { timeout: 40_000 });
  await expect(firstJob(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await page.getByRole("button", { name: "Remove from list: Silent" }).click();
  await expect(page.getByText("Silent")).toHaveCount(0);
});

test("the browser asks Apple when Apple refuses the server", async ({ page }) => {
  await page.route("https://itunes.apple.com/**", (route) =>
    route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        results: ["one", "two"].map((name, index) => ({
          wrapperType: "podcastEpisode",
          trackId: index + 1,
          trackName: `Refused ${name}`,
          trackViewUrl: "https://podcasts.apple.com/x",
          episodeUrl: "https://cdn.example.com/x.mp3",
        })),
      },
    })
  );
  await page.getByLabel("Podcast episode").fill("refused");
  await makeNotes(page);
  await expect(
    page.getByRole("group", { name: "Which episode?" }).getByRole("button")
  ).toHaveCount(2);
});
