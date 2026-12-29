import { expect, test, type Page } from "@playwright/test";
import { TEST_USER } from "./config";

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

async function writeNote(page: Page, title: string) {
  await page.getByRole("button", { name: /new note/i }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/note\//);
  await page.getByPlaceholder("Untitled").fill(title);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
}

const link = (page: Page, name: string) =>
  page.getByRole("link", { name: new RegExp(`^${name}`) }).filter({ visible: true }).first();
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test("a link in a note opens, also when typed without https", async ({ page, context }, info) => {
  await writeNote(page, `Links ${info.project.name}`);
  await page.locator(".ProseMirror").click();
  await page.keyboard.type("see https://example.com/page now");
  const opened = context.waitForEvent("page");
  await page.locator(".ProseMirror a").click();
  await (await opened).close();

  await page.locator(".ProseMirror p").dblclick({ position: { x: 8, y: 10 } });
  page.once("dialog", (dialog) => void dialog.accept("example.org/x"));
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await expect(page.locator('.ProseMirror a[href="https://example.org/x"]')).toBeVisible();
});

test("adding a tag keeps the cursor, and Enter in the title goes to the start", async ({ page }, info) => {
  await writeNote(page, `Cursor ${info.project.name}`);
  await page.locator(".ProseMirror").click();
  await page.keyboard.type("body");
  const tag = page.getByRole("combobox");
  await tag.fill(`t-${info.project.name}`);
  await tag.press("Enter");
  await expect(page.getByRole("button", { name: `Remove tag t-${info.project.name}` })).toBeVisible();
  await expect(tag).toBeFocused();
  await page.getByPlaceholder("Untitled").press("Enter");
  await page.keyboard.type("first ");
  await expect(page.locator(".ProseMirror")).toContainText("first body");
});

test("two new folders in a row both get made", async ({ page }) => {
  const add = page.getByRole("button", { name: "New folder", exact: true }).filter({ visible: true });
  const field = page.getByRole("textbox", { name: "Rename folder" }).filter({ visible: true });
  for (let i = 0; i < 2; i++) {
    await add.click();
    await field.press("Enter");
    await expect(field).toBeHidden();
  }
  await expect(link(page, "New folder 2")).toBeVisible();
});

test("on a phone, back goes to where you were", async ({ page }, info) => {
  test.skip(info.project.name !== "iphone", "phone navigation");
  await writeNote(page, "Back test");
  await page.goto("/");
  await link(page, "All Notes").click();
  await expect(heading(page, "All Notes")).toBeVisible();

  // All Notes, a folder, and back
  await page.locator(".ui-note-row p button").filter({ visible: true }).first().click();
  await page.waitForURL(/\/folder\//);
  await page.getByRole("button", { name: "Back", exact: true }).or(page.getByRole("button", { name: "All Notes" })).filter({ visible: true }).click();
  await expect(heading(page, "All Notes")).toBeVisible();

  // Deleting a note returns to the list, and one Back leaves it
  await page.locator(".ui-note-row").filter({ hasText: "Back test", visible: true }).click();
  await page.getByRole("button", { name: "Delete note" }).click();
  await expect(heading(page, "All Notes")).toBeVisible();
  await page.getByRole("button", { name: "Folders" }).filter({ visible: true }).click();
  await expect(link(page, "All Notes")).toBeVisible();
  await expect(heading(page, "All Notes")).toBeHidden();
});
