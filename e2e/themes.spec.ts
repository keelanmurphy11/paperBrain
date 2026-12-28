import { expect, test } from "@playwright/test";
import { TEST_USER } from "./config";

test("a look chosen in Settings applies at once and is remembered", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");

  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-theme");

  const settings = page.getByRole("button", { name: "Settings" }).filter({ visible: true });
  const look = (name: string) =>
    page.getByRole("menuitemradio", { name }).filter({ visible: true });

  await settings.click();
  await expect(look("Classic")).toHaveAttribute("aria-checked", "true");
  await look("Cards").click();
  await expect(html).toHaveAttribute("data-theme", "cards");
  await expect(look("Cards")).toHaveAttribute("aria-checked", "true");

  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "cards");

  await settings.click();
  await look("Classic").click();
  await expect(html).toHaveAttribute("data-theme", "classic");
});
