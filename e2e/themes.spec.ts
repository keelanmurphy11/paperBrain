import { expect, test } from "@playwright/test";
import { TEST_USER } from "./config";

test("a look chosen in Settings applies at once and is remembered", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");

  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "paper");

  const settings = page.getByRole("button", { name: "Settings" }).filter({ visible: true });
  const look = (name: string) =>
    page.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }).filter({ visible: true });

  await settings.click();
  await expect(look("Paper")).toHaveAttribute("aria-checked", "true");
  await look("Midnight").click();
  await expect(html).toHaveAttribute("data-palette", "midnight");
  await expect(look("Midnight")).toHaveAttribute("aria-checked", "true");

  await page.reload();
  await expect(html).toHaveAttribute("data-palette", "midnight");

  await settings.click();
  await look("Paper").click();
  await expect(html).toHaveAttribute("data-theme", "paper");
  await expect(html).not.toHaveAttribute("data-palette");
});

test("the chosen look wins over the device's dark mode", async ({ page }) => {
  const statusBar = page.locator('meta[name="theme-color"]');
  const expectLook = async (background: string, scheme: string) => {
    await expect(page.locator("body")).toHaveCSS("background-color", background);
    await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
    await expect(statusBar).toHaveAttribute("content", background);
  };

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/login");
  await expectLook("rgb(246, 240, 228)", "light");

  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => localStorage.setItem("paperbrain-theme", "ink"));
  await page.reload();
  await expectLook("rgb(19, 18, 17)", "dark");
});
