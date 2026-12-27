import { expect, test, type Page } from "@playwright/test";
import { HYPERTROPHY, TEST_USER } from "./config";

// Keep the tests off the internet (site icons come from Google).
test.beforeEach(({ context }) =>
  context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => route.abort()
  )
);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
}

/** Create a note and wait until it is saved. Leaves the note open. */
async function writeNote(page: Page, title: string, body: string) {
  await page.getByRole("button", { name: /new note/i }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/note\//);
  await page.getByPlaceholder("Untitled").fill(title);
  await page.locator(".ProseMirror").click();
  await page.keyboard.type(body);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
}

test("signed-out visitors only reach the login page", async ({ page, request }) => {
  await page.goto("/note/anything");
  await expect(page).toHaveURL("/login");

  const api = await request.post("/api/fetch-title", {
    data: { url: "https://example.com" },
  });
  expect(api.status()).toBe(401);
});

test("a wrong password is refused", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid login credentials")).toBeVisible();
});

test("a note is saved, reopened and found by search", async ({ page }, info) => {
  const title = `Creatine ${info.project.name}`;
  await signIn(page);
  await writeNote(page, title, "Five grams daily helps power output.");

  await page.reload();
  await expect(page.getByPlaceholder("Untitled")).toHaveValue(title);
  await expect(page.locator(".ProseMirror")).toContainText("Five grams daily");

  await page.goto("/");
  const search = page.getByRole("searchbox", { name: "Search notes" });
  await search.filter({ visible: true }).fill("power output");
  await page.getByText(title).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/note\//);
});

test("a source is added inside the note and survives a reload", async ({ page }, info) => {
  await page.route("**/api/fetch-title", (route) =>
    route.fulfill({ json: { title: "Huberman Lab: Build Strength" } })
  );
  await signIn(page);
  await writeNote(page, `Source test ${info.project.name}`, "Notes below the source.");
  await page.getByRole("button", { name: "Add source" }).click();
  await page.getByPlaceholder(/http|url/i).first().fill("https://example.com/episode");
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      Boolean(response.request().postData()?.includes("sourceBlock"))
  );
  await page.keyboard.press("Enter");

  const source = page.locator(".ProseMirror").getByText("Huberman Lab: Build Strength");
  await expect(source).toBeVisible();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(source).toBeVisible();
});

test("a topic search finds a related note that never uses the words", async ({ page }) => {
  await signIn(page);
  await writeNote(page, HYPERTROPHY.title, HYPERTROPHY.body);

  await page.goto("/");
  const search = page
    .getByRole("searchbox", { name: "Search notes" })
    .filter({ visible: true });
  await search.fill("building muscle");
  const result = page.getByRole("option", { name: HYPERTROPHY.title }).first();
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.getByPlaceholder("Untitled")).toHaveValue(HYPERTROPHY.title);
});

test("search still matches words and typos when meaning is unavailable", async ({ page }, info) => {
  const title = `Magnesium ${info.project.name}`;
  await signIn(page);
  await writeNote(page, title, "Before bed.");
  await page.route("**/functions/v1/**", (route) => route.abort());

  await page.goto("/");
  const search = page
    .getByRole("searchbox", { name: "Search notes" })
    .filter({ visible: true });
  await search.fill("magnesum");
  await expect(page.getByRole("option", { name: title })).toBeVisible();
});
