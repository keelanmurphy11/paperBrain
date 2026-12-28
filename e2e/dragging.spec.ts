import { expect, test, type Locator, type Page } from "@playwright/test";
import { BACKEND_URL, TEST_USER } from "./config";

test.beforeEach(({ context }) =>
  context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => route.abort()
  )
);

type Folder = { id: string; name: string };

/** Start from three root folders, one subfolder and four notes in the first. */
async function setUp(page: Page) {
  const signIn = await page.request.post(`${BACKEND_URL}/auth/v1/token?grant_type=password`, {
    data: TEST_USER,
  });
  const { access_token, user } = await signIn.json();
  const rest = async (method: string, path: string, data?: object) => {
    const response = await page.request.fetch(`${BACKEND_URL}/rest/v1/${path}`, {
      method,
      data,
      headers: {
        authorization: `Bearer ${access_token}`,
        prefer: "return=representation",
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  await rest("DELETE", "note_orders?list=neq.x");
  await rest("DELETE", "notes?title=like.Drag*");
  await rest("DELETE", "folders?is_inbox=is.false");
  const folder = async (name: string, position: number, parent_id: string | null = null) =>
    (await rest("POST", "folders", { name, position, parent_id, user_id: user.id }))[0] as Folder;
  const gym = await folder("Gym", 1);
  await folder("Food", 2);
  await folder("Work", 3);
  await folder("Legs", 1, gym.id);
  await folder("Arms", 2, gym.id);
  for (const name of ["Drag four", "Drag three", "Drag two", "Drag one"]) {
    await rest("POST", "notes", { title: name, user_id: user.id, folder_id: gym.id });
  }

  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  return { gym };
}

const centre = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  return { x: box.x + Math.min(box.width / 2, 120), y: box.y + box.height / 2 };
};

/** A finger on a phone, a mouse on a laptop. */
async function pointer(page: Page) {
  if (!(await page.evaluate(() => navigator.maxTouchPoints > 0))) {
    return {
      down: async (x: number, y: number) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
      },
      hold: async () => {},
      move: (x: number, y: number) => page.mouse.move(x, y),
      up: () => page.mouse.up(),
    };
  }
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  return {
    down: (x: number, y: number) => send("touchStart", x, y),
    hold: () => page.waitForTimeout(330),
    move: (x: number, y: number) => send("touchMove", x, y),
    up: () => send("touchEnd"),
  };
}

type Pointer = Awaited<ReturnType<typeof pointer>>;

async function glide(page: Page, hand: Pointer, from: { x: number; y: number }, to: { x: number; y: number }) {
  for (let step = 1; step <= 12; step++) {
    await hand.move(
      from.x + ((to.x - from.x) * step) / 12,
      from.y + ((to.y - from.y) * step) / 12
    );
    await page.waitForTimeout(16);
  }
}

async function drag(page: Page, row: Locator, to: { x: number; y: number }, pause = 0) {
  const hand = await pointer(page);
  const from = await centre(row);
  await hand.down(from.x, from.y);
  await hand.hold();
  await glide(page, hand, from, to);
  await page.waitForTimeout(pause);
  await hand.up();
  await expect(page.locator(".drag-overlay")).toHaveCount(0);
}

const noteRow = (page: Page, title: string) =>
  page.locator(".ui-note-item").filter({ hasText: title, visible: true });
const noteTitles = (page: Page) =>
  page.locator(".ui-note-title").filter({ visible: true }).allTextContents();
const folderRow = (page: Page, name: string) =>
  page.locator("li[data-depth]").filter({ hasText: name, visible: true });
/** Folder names, with subfolders indented. */
const folderNames = (page: Page) =>
  page
    .locator("li[data-depth]")
    .filter({ visible: true })
    .evaluateAll((rows) =>
      rows.map((row) => {
        const name = row.querySelector("a span.truncate")!.textContent;
        return (row as HTMLElement).dataset.depth === "1" ? `- ${name}` : name;
      })
    );

test("notes move aside while one is dragged, and the order is kept", async ({ page }) => {
  const { gym } = await setUp(page);
  await page.goto(`/folder/${gym.id}`);
  await expect.poll(() => noteTitles(page)).toEqual(["Drag one", "Drag two", "Drag three", "Drag four"]);

  const hand = await pointer(page);
  const from = await centre(noteRow(page, "Drag one"));
  const to = await centre(noteRow(page, "Drag three"));
  const two = (await noteRow(page, "Drag two").boundingBox())!;
  await hand.down(from.x, from.y);
  await hand.hold();
  await glide(page, hand, from, to);
  // Before letting go, the second note already sits where the first one was
  await expect
    .poll(async () => (await noteRow(page, "Drag two").boundingBox())!.y)
    .toBeLessThan(two.y - 40);

  // From here on, no row may jump: watch every painted frame
  await page.evaluate(() => {
    const frames: number[][] = [];
    (window as unknown as { frames: number[][] }).frames = frames;
    const watch = () => {
      const row = [...document.querySelectorAll<HTMLElement>(".ui-note-item")].find((el) =>
        el.textContent!.includes("Drag two")
      )!;
      frames.push([row.getBoundingClientRect().top]);
      if (frames.length < 60) requestAnimationFrame(watch);
    };
    watch();
  });
  const saved = page.waitForResponse((r) => r.url().includes("note_orders") && r.request().method() === "POST");
  await hand.up();
  await expect.poll(() => noteTitles(page)).toEqual(["Drag two", "Drag three", "Drag one", "Drag four"]);
  expect((await saved).ok()).toBe(true);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { frames: number[][] }).frames.length))
    .toBe(60);
  const tops = await page.evaluate(() => (window as unknown as { frames: number[][] }).frames.flat());
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(3);
  await expect(page).toHaveURL(`/folder/${gym.id}`);

  await page.reload();
  await expect.poll(() => noteTitles(page)).toEqual(["Drag two", "Drag three", "Drag one", "Drag four"]);
});

test("a note is dropped into a subfolder", async ({ page }) => {
  const { gym } = await setUp(page);
  await page.goto(`/folder/${gym.id}`);
  const chip = page.locator("button[data-drop-folder]").filter({ hasText: "Legs" });
  await drag(page, noteRow(page, "Drag two"), await centre(chip));
  await expect(page.getByText("Moved to Legs")).toBeVisible();
  await expect.poll(() => noteTitles(page)).toEqual(["Drag one", "Drag three", "Drag four"]);
  await expect(chip).toContainText("1");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => noteTitles(page)).toHaveLength(4);
});

test("subfolders are reordered on the folder's page", async ({ page }) => {
  const { gym } = await setUp(page);
  await page.goto(`/folder/${gym.id}`);
  const chips = page.locator("button[data-drop-folder]");
  await expect(chips).toHaveCount(2);
  const box = (await chips.nth(1).boundingBox())!;
  const saved = page.waitForResponse((r) => r.url().includes("arrange_folders"));
  await drag(page, chips.first(), { x: box.x + box.width, y: box.y + box.height / 2 });
  await expect(chips.first()).toContainText("Arms");
  expect((await saved).ok()).toBe(true);
});

test("folders are reordered, nested and taken out again", async ({ page }) => {
  await setUp(page);
  await expect.poll(() => folderNames(page)).toEqual(["Gym", "Food", "Work"]);
  const top = async (name: string) => {
    const box = (await folderRow(page, name).boundingBox())!;
    return { x: (await centre(folderRow(page, name))).x, y: box.y + 2, height: box.height };
  };

  // Above everything
  const gym = await top("Gym");
  await drag(page, folderRow(page, "Work"), { x: gym.x, y: gym.y + 4 });
  await expect.poll(() => folderNames(page)).toEqual(["Work", "Gym", "Food"]);

  // Resting on a folder goes into it
  const work = await top("Work");
  await drag(page, folderRow(page, "Food"), { x: work.x, y: work.y + work.height * 0.6 }, 300);
  await expect.poll(() => folderNames(page)).toEqual(["Work", "- Food", "Gym"]);

  // Sideways to the left takes the last subfolder out
  const food = await centre(folderRow(page, "Food"));
  await drag(page, folderRow(page, "Food"), { x: food.x - 40, y: food.y });
  await expect.poll(() => folderNames(page)).toEqual(["Work", "Food", "Gym"]);

  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect.poll(() => folderNames(page)).toEqual(["Work", "Food", "Gym"]);
});

test("on a laptop, a note is dragged to the sidebar and Escape cancels", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop");
  const { gym } = await setUp(page);
  await page.goto(`/folder/${gym.id}`);
  await expect(noteRow(page, "Drag one")).toBeVisible();

  const from = await centre(noteRow(page, "Drag one"));
  const to = await centre(folderRow(page, "Food"));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await expect(folderRow(page, "Food").locator("[data-drop-over]")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".drag-overlay")).toHaveCount(0);
  expect(await noteTitles(page)).toHaveLength(4);

  await drag(page, noteRow(page, "Drag one"), await centre(folderRow(page, "Food")));
  await expect(page.getByText("Moved to Food")).toBeVisible();
  await expect.poll(() => noteTitles(page)).toEqual(["Drag two", "Drag three", "Drag four"]);
  await expect(page).toHaveURL(`/folder/${gym.id}`);
});

test("on a phone, a note is moved with the bar, and holding a folder opens its menu", async ({ page }, info) => {
  test.skip(info.project.name !== "iphone");
  const { gym } = await setUp(page);

  const hand = await pointer(page);
  const work = await centre(folderRow(page, "Work"));
  await hand.down(work.x, work.y);
  await hand.hold();
  await hand.up();
  await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto(`/folder/${gym.id}`);
  const from = await centre(noteRow(page, "Drag one"));
  const size = page.viewportSize()!;
  await hand.down(from.x, from.y);
  await hand.hold();
  await glide(page, hand, from, { x: size.width / 2, y: size.height - 25 });
  await expect(page.locator("[data-drop-tray][data-drop-over]")).toBeVisible();
  await hand.up();
  await page.getByRole("dialog").getByRole("button", { name: "Food" }).click();
  await expect(page.getByText("Moved to Food")).toBeVisible();
  await expect.poll(() => noteTitles(page)).toEqual(["Drag two", "Drag three", "Drag four"]);
});

test("on a phone, a quick move scrolls the list instead of dragging", async ({ page }, info) => {
  test.skip(info.project.name !== "iphone");
  const { gym } = await setUp(page);
  await page.setViewportSize({ width: 393, height: 420 });
  await page.goto(`/folder/${gym.id}`);
  const from = await centre(noteRow(page, "Drag one"));
  const hand = await pointer(page);
  await hand.down(from.x, from.y);
  await glide(page, hand, from, { x: from.x, y: from.y - 120 });
  await expect(page.locator(".drag-overlay")).toHaveCount(0);
  await hand.up();
  const scrolled = await noteRow(page, "Drag one").evaluate(
    (row) => row.closest(".overflow-y-auto")!.scrollTop
  );
  expect(scrolled).toBeGreaterThan(50);
  expect(await noteTitles(page)).toEqual(["Drag one", "Drag two", "Drag three", "Drag four"]);
});

test("on a phone, swiping and dragging work on the same rows", async ({ page }, info) => {
  test.skip(info.project.name !== "iphone");
  const { gym } = await setUp(page);
  await page.goto(`/folder/${gym.id}`);
  const row = noteRow(page, "Drag two");
  const remove = row.getByRole("button", { name: /^Delete/ });
  const hand = await pointer(page);
  const at = await centre(row);
  const right = { x: at.x + 150, y: at.y };

  // A quick move to the left is a swipe, and an open row can't be picked up
  await hand.down(right.x, right.y);
  await glide(page, hand, right, { x: right.x - 110, y: right.y });
  await page.waitForTimeout(100);
  await hand.up();
  await expect(remove).toBeVisible();
  await expect(page.locator(".drag-overlay")).toHaveCount(0);
  await hand.down(at.x, at.y);
  await hand.hold();
  await expect(page.locator(".drag-overlay")).toHaveCount(0);
  await hand.up();
  await expect(remove).toBeHidden();
  await page.waitForTimeout(350);

  // Held first, the same move to the left drags and never uncovers Delete
  await hand.down(right.x, right.y);
  await hand.hold();
  await glide(page, hand, right, { x: right.x - 110, y: right.y });
  await expect(page.locator(".drag-overlay")).toHaveCount(1);
  await hand.up();
  await expect(page.locator(".drag-overlay")).toHaveCount(0);
  await expect(remove).toBeHidden();

  const three = await centre(noteRow(page, "Drag three"));
  await drag(page, row, { x: at.x, y: three.y + 5 });
  await expect.poll(() => noteTitles(page)).toEqual(["Drag one", "Drag three", "Drag two", "Drag four"]);
});
