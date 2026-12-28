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
    page.getByRole("menuitemradio", { name }).filter({ visible: true });

  await settings.click();
  await expect(look("Paper")).toHaveAttribute("aria-checked", "true");
  await look("Cards").click();
  await expect(html).toHaveAttribute("data-theme", "cards");
  await expect(look("Cards")).toHaveAttribute("aria-checked", "true");

  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "cards");

  await settings.click();
  await look("Paper").click();
  await expect(html).toHaveAttribute("data-theme", "paper");
});

test("Paper stays light on a device in dark mode, other looks follow it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/login");
  const statusBar = page.locator('meta[name="theme-color"]');
  const cream = "rgb(246, 240, 228)";
  await expect(page.locator("body")).toHaveCSS("background-color", cream);
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await expect(statusBar).toHaveAttribute("content", cream);

  await page.evaluate(() => localStorage.setItem("paperbrain-theme", "focus"));
  await page.reload();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 16, 18)");
  await expect(statusBar).toHaveAttribute("content", "rgb(16, 16, 18)");
});
