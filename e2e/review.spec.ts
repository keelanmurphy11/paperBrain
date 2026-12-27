import { expect, test, type Page } from "@playwright/test";
import { BACKEND_URL, TEST_USER } from "./config";

test.beforeEach(async ({ context, page }) => {
  await context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => route.abort()
  );
  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
});

const editor = (page: Page) => page.locator(".note-editor.ProseMirror");
const saved = (page: Page) => expect(page.getByText("Saved", { exact: true })).toBeVisible();

async function writeNote(page: Page, title: string, lines: string[]) {
  await page.getByRole("button", { name: /new note/i }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/note\//);
  await page.getByPlaceholder("Untitled").fill(title);
  await editor(page).click();
  for (const [index, line] of lines.entries()) {
    if (index) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
  await saved(page);
}

/** Save a podcast note the way the podcast agent does, as the signed-in user. */
async function addPodcastNote(page: Page, title: string) {
  const headers = page.waitForRequest((request) => request.url().includes("/rest/v1/notes_to_review"));
  await page.goto("/");
  const { authorization, apikey } = await (await headers).allHeaders();
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`${BACKEND_URL}/rest/v1/${path}`, {
      data,
      headers: { authorization, apikey, prefer: "return=representation" },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const [job] = await post("podcast_jobs", { episode: { title, show: "Strength Lab", url: "https://e.com" } });
  await post("rpc/save_podcast_note", {
    p_job_id: job.id,
    p_title: title,
    p_content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Ten sets." }] }] },
    p_content_text: "Ten sets.",
    p_source: { id: crypto.randomUUID(), url: "https://e.com", title, show_name: "Strength Lab", guests: [] },
    p_tags: [],
  });
}

test("AI notes wait to be reviewed, one after the other", async ({ page }, info) => {
  const first = `Review one ${info.project.name}`;
  const second = `Review two ${info.project.name}`;
  await addPodcastNote(page, first);
  await addPodcastNote(page, second);

  await page.goto("/");
  await page.getByRole("link", { name: /To review/ }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "To review" })).toBeVisible();
  // Marking keeps the row, so a slip can be put right
  await page.getByRole("button", { name: `Mark reviewed: ${first}` }).click();
  await page.getByRole("button", { name: `Put back: ${first}` }).click();
  await expect(page.getByRole("button", { name: `Mark reviewed: ${first}` })).toBeVisible();

  await page.getByRole("button", { name: new RegExp(`^${second}`) }).click();
  await expect(page.getByText("New AI notes")).toBeVisible();
  await page.getByRole("button", { name: "Mark reviewed", exact: true }).click();
  await page.getByRole("button", { name: "Next note" }).click();
  await expect(page.getByPlaceholder("Untitled")).toHaveValue(first);

  await page.goto("/review");
  await expect(page.getByRole("button", { name: `Mark reviewed: ${first}` })).toBeVisible();
  await expect(page.getByText(second)).toHaveCount(0);
});

const LONG = [
  "Aim for ten hard sets per muscle every week if you want steady growth",
  "Protein matters a great deal and most people should eat about 1.6 grams per kilo",
  "Sleep is when the muscle grows so do not cut it short during hard weeks",
];

test("simplify shows both versions, saves the new one and can be undone later", async ({ page }, info) => {
  let sent = 0;
  page.on("request", (request) => void (request.url().endsWith("/api/simplify") && sent++));
  await writeNote(page, `Simplify ${info.project.name}`, LONG);

  await page.getByRole("button", { name: "Simplify", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("sends the note’s title and text to Google");
  expect(sent).toBe(0);
  await dialog.getByRole("button", { name: "Send to Gemini and simplify" }).click();

  const phone = info.project.name === "iphone";
  await expect(dialog.getByRole("region", { name: "After" })).toContainText("Aim for ten hard sets per");
  await expect(dialog.getByRole("region", { name: "After" })).not.toContainText("steady growth");
  if (phone) await dialog.getByRole("button", { name: "Before" }).click();
  await expect(dialog.getByRole("region", { name: "Before" })).toContainText("steady growth");
  // Nothing has changed yet
  await expect(editor(page)).toContainText("steady growth");
  await dialog.getByRole("button", { name: "Use the shorter one" }).click();
  await expect(dialog).toBeHidden();
  await expect(editor(page)).not.toContainText("steady growth");
  await saved(page);

  await page.reload();
  await expect(editor(page)).toContainText("Aim for ten hard sets per");
  await expect(editor(page)).not.toContainText("steady growth");
  await page.getByRole("button", { name: "Undo Simplify" }).click();
  await expect(editor(page)).toContainText("steady growth");
  await saved(page);
  await page.reload();
  await expect(editor(page)).toContainText("steady growth");
  await expect(page.getByRole("button", { name: "Undo Simplify" })).toHaveCount(0);
  expect(sent).toBe(1);
});

test("undo asks first when the simplified note was edited", async ({ page }, info) => {
  await writeNote(page, `Edited ${info.project.name}`, LONG);
  await page.getByRole("button", { name: "Simplify", exact: true }).click();
  await page.getByRole("button", { name: "Send to Gemini and simplify" }).click();
  await page.getByRole("button", { name: "Use the shorter one" }).click();
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" My own words");
  await saved(page);

  await page.getByRole("button", { name: "Undo Simplify" }).click();
  await expect(page.getByText("You have edited this note since.")).toBeVisible();
  await expect(editor(page)).toContainText("My own words");
  await page.getByRole("button", { name: "Undo anyway" }).click();
  await expect(editor(page)).toContainText("steady growth");
  await expect(editor(page)).not.toContainText("My own words");
});

test("a failed simplify leaves the note alone and says why", async ({ page }, info) => {
  await writeNote(page, `Allowance used up ${info.project.name}`, LONG);
  await page.getByRole("button", { name: "Simplify", exact: true }).click();
  await page.getByRole("button", { name: "Send to Gemini and simplify" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("free Gemini allowance");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(editor(page)).toContainText("steady growth");
});
