import { expect, test, type Page } from "@playwright/test";
import { TEST_USER } from "./config";

const PICTURE = "https://pictures.example/wide.svg";

type Frame = {
  path: string;
  /** Left edge of the page. */
  left: number;
  /** Top of the note's title and of its text's last line; null when not shown. */
  title: number | null;
  text: number | null;
  opacity: number;
};

declare global {
  interface Window {
    paintedFrames: Frame[];
  }
}

test.beforeEach(async ({ context, page }) => {
  await context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => route.abort()
  );
  // Everything that loads after the note itself arrives clearly later
  await context.route(PICTURE, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({
      contentType: "image/svg+xml",
      headers: { "cache-control": "no-store" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>',
    });
  });
  await context.route("**/rest/v1/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.continue();
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
});

/** Write a note with a long title, a tag, a picture and text below it. */
async function writeNote(page: Page, title: string) {
  await page.getByRole("button", { name: /new note/i }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/note\//);
  await page.getByPlaceholder("Untitled").fill(title);
  await page.getByPlaceholder("Add tag…").fill("strength");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Remove tag strength" })).toBeVisible();
  await page.locator(".ProseMirror").click();
  await page.locator(".ProseMirror").evaluate((editor, src) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/html", `<img src="${src}"><p>Last line</p>`);
    editor.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })
    );
  }, PICTURE);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
}

/** What is on screen after each painted frame, from now on. */
async function watchFrames(page: Page) {
  await page.evaluate(() => {
    window.paintedFrames = [];
    const { port1, port2 } = new MessageChannel();
    // A message sent while preparing a frame arrives once it is painted
    port1.onmessage = () => {
      const section = [...document.querySelectorAll("section")].find(
        (el) => el.getClientRects().length > 0
      );
      if (!section) return;
      const top = (el?: Element | null) =>
        el ? Math.round(el.getBoundingClientRect().top) : null;
      window.paintedFrames.push({
        path: location.pathname,
        left: Math.round(section.getBoundingClientRect().left),
        title: top(section.querySelector(".note-title")),
        text: top(section.querySelector(".ProseMirror > p:last-child")),
        opacity: Number(getComputedStyle(section.parentElement!).opacity),
      });
    };
    const next = () => {
      port2.postMessage(null);
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
}

/** Open the note from the list and return the frames that show it. */
async function openNote(page: Page, title: string): Promise<Frame[]> {
  await page.evaluate(() => (window.paintedFrames = []));
  await page.getByRole("button", { name: title }).filter({ visible: true }).first().click();
  await expect(page.locator(".ProseMirror")).toContainText("Last line");
  // Until the tag, picture and everything else that comes later is there
  await page.waitForTimeout(800);
  const frames = await page.evaluate(() => window.paintedFrames);
  return frames.filter((frame) => frame.path.startsWith("/note/"));
}

async function openInbox(page: Page) {
  await page.getByRole("link", { name: /^Inbox/ }).filter({ visible: true }).click();
  await page.waitForURL(/\/folder\//);
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`a note opens without anything moving (${reducedMotion})`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion });
    const phone = info.project.name === "iphone";
    const title = `A long title that needs more than one line on a phone ${info.project.name} ${reducedMotion}`;
    await writeNote(page, title);

    await page.goto("/");
    await expect(page.getByRole("link", { name: /^Inbox/ }).filter({ visible: true })).toBeVisible();
    // Recent notes are loaded ahead
    await page.waitForLoadState("networkidle");
    await watchFrames(page);
    await openInbox(page);

    // Looking at a note must not count as editing it
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH") writes.push(request.url());
    });
    const frames = await openNote(page, title);
    expect(frames.length).toBeGreaterThan(10);
    const settled = frames.at(-1)!;
    expect(settled.opacity).toBe(1);
    for (const { left, title, text } of frames) {
      expect({ left, title, text }).toEqual({
        left: settled.left,
        title: settled.title,
        text: settled.text,
      });
    }

    const opacities = frames.map((frame) => frame.opacity);
    // Starts faint and only gets clearer; never shown, hidden and shown again
    expect(opacities).toEqual([...opacities].sort((a, b) => a - b));
    expect(opacities[0] < 1).toBe(phone && reducedMotion === "no-preference");

    await page.waitForTimeout(1500);
    expect(writes).toEqual([]);

    // Swiping back is animated by iOS, so the page must not add its own
    await page.evaluate(() => (window.paintedFrames = []));
    await page.goBack();
    await page.waitForURL(/\/folder\//);
    await page.waitForTimeout(300);
    const back = (await page.evaluate(() => window.paintedFrames)).filter((frame) =>
      frame.path.startsWith("/folder/")
    );
    expect(back.length).toBeGreaterThan(5);
    for (const frame of back) {
      expect(frame).toMatchObject({ left: settled.left, opacity: 1 });
    }
  });
}
