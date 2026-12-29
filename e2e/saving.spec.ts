import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { BACKEND_URL, TEST_USER } from "./config";

/** A separate phone or laptop, signed in to the same account. */
async function openDevice(browser: Browser, info: TestInfo): Promise<Page> {
  const { baseURL, viewport, userAgent, hasTouch, isMobile } = info.project.use;
  const context = await browser.newContext({
    baseURL,
    viewport,
    userAgent,
    hasTouch,
    isMobile,
  });
  await context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => route.abort()
  );
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  return page;
}

const body = (page: Page) => page.locator(".ProseMirror");
const saved = (page: Page) =>
  expect(page.getByText("Saved", { exact: true })).toBeVisible();

async function writeNote(page: Page, title: string, text: string) {
  await page.getByRole("button", { name: /new note/i }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/note\//);
  await page.getByPlaceholder("Untitled").fill(title);
  await body(page).click();
  await page.keyboard.type(text);
  await saved(page);
}

async function typeAtEnd(page: Page, text: string) {
  await body(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(text);
}

test("edits on two devices are both kept", async ({ browser }, info) => {
  const phone = await openDevice(browser, info);
  const laptop = await openDevice(browser, info);
  await writeNote(phone, `Two devices ${info.project.name}`, "Shared start.");
  await laptop.goto(phone.url());
  await expect(body(laptop)).toContainText("Shared start.");

  await phone.context().setOffline(true);
  await typeAtEnd(phone, " Phone edit.");
  await expect(phone.getByText("Saved on this device")).toBeVisible();
  await typeAtEnd(laptop, " Laptop edit.");
  await saved(laptop);

  await phone.context().setOffline(false);
  await expect(phone.getByText(/also changed on another device/)).toBeInViewport();
  await expect(body(phone)).toContainText("Phone edit.");
  await expect(body(phone)).not.toContainText("Laptop edit.");

  await phone.getByRole("button", { name: "Open other version" }).click();
  await expect(phone.getByPlaceholder("Untitled")).toHaveValue(/other device/);
  await expect(body(phone)).toContainText("Laptop edit.");
});

test("an open note picks up edits from another device", async ({ browser }, info) => {
  const phone = await openDevice(browser, info);
  const laptop = await openDevice(browser, info);
  await writeNote(phone, `Pick up ${info.project.name}`, "First.");
  await laptop.clock.install();
  await laptop.goto(phone.url());
  await expect(body(laptop)).toContainText("First.");
  await typeAtEnd(phone, " Second.");
  await saved(phone);

  // Arrives with the regular check, without a reload
  await laptop.clock.fastForward("00:31");
  await expect(body(laptop)).toContainText("First. Second.");
  await typeAtEnd(laptop, " Third.");
  await saved(laptop);
  await expect(laptop.getByText(/also changed on another device/)).toBeHidden();
});

test("an edit made without signal survives closing the app", async ({ browser }, info) => {
  const phone = await openDevice(browser, info);
  await writeNote(phone, `No signal ${info.project.name}`, "Before the run.");
  const url = phone.url();
  await phone.context().setOffline(true);
  await typeAtEnd(phone, " During the run.");
  await expect(phone.getByText("Saved on this device")).toBeVisible();
  const context = phone.context();
  await phone.close();
  await context.setOffline(false);

  const reopened = await context.newPage();
  await reopened.goto("/");
  await expect
    .poll(async () => {
      const laptop = await openDevice(browser, info);
      await laptop.goto(url);
      const text = await body(laptop).innerText();
      await laptop.context().close();
      return text;
    })
    .toContain("During the run.");
});

test("undo brings a removed source back completely", async ({ browser }, info) => {
  const page = await openDevice(browser, info);
  await page.route("**/api/fetch-title", (route) =>
    route.fulfill({ json: { title: "Huberman Lab: Build Strength" } })
  );
  await writeNote(page, `Undo ${info.project.name}`, "Notes.");
  await page.getByRole("button", { name: "Add source" }).click();
  await page.getByPlaceholder(/http|url/i).first().fill("https://example.com/episode");
  const created = page.waitForResponse(
    (response) =>
      response.url().startsWith(`${BACKEND_URL}/rest/v1/sources`) &&
      response.request().method() === "POST"
  );
  await page.keyboard.press("Enter");
  const row = await (await created).json();
  const source = body(page).getByText("Huberman Lab: Build Strength");
  await expect(source).toBeVisible();
  await saved(page);

  const removed = page.waitForResponse(
    (response) =>
      response.url().startsWith(`${BACKEND_URL}/rest/v1/sources`) &&
      response.request().method() === "DELETE"
  );
  await page.getByRole("button", { name: "Remove source" }).click();
  await expect(source).toBeHidden();
  expect((await removed).ok()).toBe(true);

  const restored = page.waitForRequest(
    (request) =>
      request.url().startsWith(`${BACKEND_URL}/rest/v1/sources`) &&
      request.method() === "POST"
  );
  await body(page).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(source).toBeVisible();
  // The same saved source, with every detail it had
  expect((await restored).postDataJSON()).toEqual([row]);
  expect((await (await restored).response())?.ok()).toBe(true);

  await page.reload();
  await expect(source).toHaveCount(1);
});

test("deleting a note with unsaved edits doesn't bring it back", async ({ browser }, info) => {
  const page = await openDevice(browser, info);
  const title = `Delete me ${info.project.name}`;
  await writeNote(page, title, "Text.");
  await typeAtEnd(page, " More");
  await page.getByRole("button", { name: "Delete note" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/note/"));
  await page.waitForTimeout(2000);
  await page.reload();
  await page.goto("/");
  await page.getByRole("link", { name: /^All Notes/ }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All Notes" })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});
