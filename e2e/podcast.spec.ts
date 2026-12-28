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
});

/** A fresh note with its summary panel open. */
async function newNote(page: Page, title: string) {
  await page.getByRole("button", { name: /new note/i }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/note/);
  await page.getByPlaceholder("Untitled").fill(title);
  await page.getByRole("button", { name: "Summarise a source" }).click();
}

const makeNotes = (page: Page) => page.getByRole("button", { name: "Make notes" }).click();
const editor = (page: Page) => page.locator(".ProseMirror");
const heading = (page: Page, name: string) => editor(page).getByRole("heading", { name });

test("a podcast goes into the note, under what was already written", async ({ page }) => {
  await newNote(page, "My strength reading");
  await editor(page).click();
  await page.keyboard.type("My own words");
  await page.getByLabel("Podcast episode").fill("https://open.spotify.com/episode/abc123?si=1");
  await page.getByLabel("What should the notes focus on?").fill("sets per week");
  await makeNotes(page);
  await expect(page.getByRole("button", { name: "Stop: Build Muscle with Ann Lee" })).toBeVisible();
  // Typing carries on while it works.
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" and more");

  await expect(heading(page, "Weekly sets")).toBeVisible({ timeout: 40_000 });
  await expect(editor(page)).toContainText("My own words and more");
  await expect(editor(page).getByText("Strength Lab: Build Muscle with Ann Lee")).toBeVisible();
  await expect(page.getByPlaceholder("Untitled")).toHaveValue("My strength reading");
  await expect(page.getByText("strength", { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // The note now waits to be reviewed.
  await expect(page.getByText("New AI notes")).toBeVisible();

  await page.reload();
  await expect(editor(page)).toContainText("My own words and more");
  await expect(heading(page, "Weekly sets")).toHaveCount(1);
});

test("the work goes on with the app closed and lands in its note", async ({ page }) => {
  await newNote(page, "Sleep");
  const address = page.url();
  await page.getByLabel("Podcast episode").fill("sleep");
  await makeNotes(page);
  const choices = page.getByRole("group", { name: "Which episode?" });
  await choices.getByRole("button", { name: /Sleep Basics/ }).click();
  await expect(page.getByRole("button", { name: "Stop: Sleep Basics" })).toBeVisible();
  await page.goto("about:blank");
  await page.waitForTimeout(20_000);
  await page.goto("/");
  await page.goto(address);
  await expect(heading(page, "Combined")).toBeVisible({ timeout: 40_000 });
});

test("an article link and an uploaded file are read", async ({ page }) => {
  await newNote(page, "");
  await page.getByText("Article", { exact: true }).click();
  await page.getByRole("textbox", { name: "Article" }).fill("https://journal.example.com/sets");
  await makeNotes(page);
  await expect(heading(page, "Weekly sets")).toHaveCount(0);
  await expect(editor(page)).toContainText("Aim for ten hard sets", { timeout: 40_000 });
  await expect(page.getByPlaceholder("Untitled")).toHaveValue("Sets and growth");

  await page.getByRole("button", { name: "Summarise a source" }).click();
  await page.getByText("Podcast", { exact: true }).click();
  await page.getByLabel("File", { exact: true }).setInputFiles({
    name: "gym_talk.mp3",
    mimeType: "audio/mpeg",
    buffer: Buffer.alloc(5 * 1024 * 1024),
  });
  await makeNotes(page);
  await expect(editor(page).getByText("gym talk")).toBeVisible({ timeout: 40_000 });
});

test("a failure says what to do, and the entry can be removed", async ({ page }) => {
  await newNote(page, "Quiet");
  await page.getByLabel("File", { exact: true }).setInputFiles({
    name: "Silent.mp3",
    mimeType: "audio/mpeg",
    buffer: Buffer.alloc(1000),
  });
  await makeNotes(page);
  const alert = page.getByRole("region", { name: "Summaries in progress" }).getByRole("alert");
  await expect(alert).toContainText("Check that it plays", { timeout: 40_000 });
  await page.getByRole("button", { name: "Remove: Silent" }).click();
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
  await newNote(page, "Apple");
  await page.getByLabel("Podcast episode").fill("refused");
  await makeNotes(page);
  await expect(
    page.getByRole("group", { name: "Which episode?" }).getByRole("button")
  ).toHaveCount(2);
});

test("a YouTube video is found by its name and channel", async ({ page }) => {
  await newNote(page, "Heat");
  await page.getByText("YouTube", { exact: true }).click();
  await page.getByLabel("YouTube video").fill("David Roach heat training");
  await makeNotes(page);
  await page
    .getByRole("group", { name: "Which video?" })
    .getByRole("button", { name: /Q&A/ })
    .click();
  await expect(editor(page).getByText("David Roach: Heat Training Q&A")).toBeVisible({ timeout: 40_000 });
});
