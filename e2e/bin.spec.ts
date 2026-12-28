import { expect, test, type Page } from "@playwright/test";
import { TEST_USER } from "./config";

test.beforeEach(async ({ page }) => {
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
  page.getByRole("link", { name: new RegExp(`^${name}`) }).filter({ visible: true });

async function openAllNotes(page: Page) {
  await page.goto("/");
  await link(page, "All Notes").click();
}

const row = (page: Page, title: string) =>
  page.locator(".ui-note-item").filter({ hasText: title, visible: true });

/** A real touch, so the browser also decides between scrolling and us. */
async function swipe(
  page: Page,
  title: string,
  by: { x?: number; y?: number },
  options: { hold?: number; stepTime?: number } = {}
) {
  await row(page, title).scrollIntoViewIfNeeded();
  const box = (await row(page, title).boundingBox())!;
  const start = { x: box.x + box.width - 60, y: box.y + box.height / 2 };
  const touch = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", part = 0) =>
    touch.send("Input.dispatchTouchEvent", {
      type,
      touchPoints:
        type === "touchEnd"
          ? []
          : [{ x: start.x + (by.x ?? 0) * part, y: start.y + (by.y ?? 0) * part }],
    });
  await send("touchStart");
  await page.waitForTimeout(options.hold ?? 0);
  for (let step = 1; step <= 12; step++) {
    await send("touchMove", step / 12);
    await page.waitForTimeout(options.stepTime ?? 16);
  }
  await page.waitForTimeout(100);
  await send("touchEnd");
  await touch.detach();
}

test("a deleted note waits in the bin and can be restored", async ({ page }, info) => {
  const title = `Bin me ${info.project.name}`;
  await writeNote(page, title);
  await page.getByRole("button", { name: "Delete note" }).click();
  await expect(page).not.toHaveURL(/\/note\//);
  await expect(page.getByText("Moved to the bin")).toBeVisible();

  await page.goto("/bin");
  await expect(page.getByText("30 days left").first()).toBeVisible();
  await page.getByRole("button", { name: `Restore: ${title}` }).click();
  await expect(page.getByRole("button", { name: `Restore: ${title}` })).toBeHidden();
  await openAllNotes(page);
  await expect(row(page, title)).toBeVisible();
});

test("a note deleted from the bin is gone for good", async ({ page }, info) => {
  const title = `For good ${info.project.name}`;
  await writeNote(page, title);
  await page.getByRole("button", { name: "Delete note" }).click();
  await expect(page.getByText("Moved to the bin")).toBeVisible();
  await page.goto("/bin");
  await page.getByRole("button", { name: `Delete for good: ${title}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: `Delete for good: ${title}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(title)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Bin" })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});

test.describe("swiping", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "iphone", "Touch only");
    await page.waitForLoadState("networkidle");
  });

  test("a short swipe uncovers Delete, and a tap elsewhere closes it", async ({ page }) => {
    await writeNote(page, "Swipe short");
    await openAllNotes(page);
    const remove = page.getByRole("button", { name: "Delete Swipe short" });
    await swipe(page, "Swipe short", { x: -90 });
    await expect(remove).toBeVisible();
    await expect(page).toHaveURL("/");

    await page.getByRole("heading", { name: "All Notes" }).tap();
    await expect(remove).toBeHidden();
    await swipe(page, "Swipe short", { x: -90 });
    // Tapping the open row closes it rather than opening the note
    await row(page, "Swipe short").tap({ position: { x: 20, y: 20 } });
    await expect(remove).toBeHidden();
    await expect(page).toHaveURL("/");

    await swipe(page, "Swipe short", { x: -90 });
    await remove.tap();
    await expect(row(page, "Swipe short")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo", exact: true }).tap();
    await expect(row(page, "Swipe short")).toBeVisible();
    await row(page, "Swipe short").tap();
    await expect(page).toHaveURL(/\/note\//);
    await expect(page.getByPlaceholder("Untitled")).toHaveValue("Swipe short");
  });

  test("a full swipe deletes at once", async ({ page }) => {
    await writeNote(page, "Swipe full");
    await openAllNotes(page);
    await swipe(page, "Swipe full", { x: -290 });
    await expect(row(page, "Swipe full")).toHaveCount(0);
    await expect(page.getByText("Moved to the bin")).toBeVisible();
    await page.reload();
    await link(page, "Bin").click();
    await expect(page.getByRole("heading", { name: "Swipe full" })).toBeVisible();
  });

  test("scrolling, swiping right and holding still don't delete", async ({ page }) => {
    await writeNote(page, "Swipe not");
    await openAllNotes(page);
    const open = page.locator('.ui-swipe-delete[aria-hidden="false"]');
    await swipe(page, "Swipe not", { x: -40, y: -200 });
    await swipe(page, "Swipe not", { x: 50 });
    await swipe(page, "Swipe not", { x: -290 }, { hold: 400 });
    await expect(open).toHaveCount(0);
    await expect(row(page, "Swipe not")).toBeVisible();
    await expect(page).toHaveURL("/");
  });

  test("a swipe without signal is sent once there is one", async ({ page, context }) => {
    await writeNote(page, "Swipe offline");
    await openAllNotes(page);
    await expect(row(page, "Swipe offline")).toBeVisible();
    await context.setOffline(true);
    await swipe(page, "Swipe offline", { x: -290 });
    await expect(row(page, "Swipe offline")).toHaveCount(0);
    await expect(page.getByText(/No connection/)).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText("Moved to the bin")).toBeVisible({ timeout: 15_000 });
    await page.goto("/bin");
    await expect(page.getByRole("heading", { name: "Swipe offline" })).toBeVisible();
  });

  test("a note comes back when deleting it fails", async ({ page }) => {
    await writeNote(page, "Swipe fails");
    await openAllNotes(page);
    await page.route("**/rpc/move_to_bin", (route) => route.fulfill({ status: 500, json: {} }));
    await swipe(page, "Swipe fails", { x: -290 });
    await expect(page.getByText("Couldn’t delete the note. Try again.")).toBeVisible();
    await expect(row(page, "Swipe fails")).toBeVisible();
  });
});
