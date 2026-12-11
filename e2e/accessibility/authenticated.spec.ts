import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("authenticated pages a11y", () => {
  test("dashboard has no detectable a11y violations", async ({ page }) => {
    await page.goto("/dashboard");
    await page.locator("h1").first().waitFor({ state: "visible" });
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("teacher course list has no detectable a11y violations", async ({
    page,
  }) => {
    await page.goto("/teach");
    await page.locator("h1").first().waitFor({ state: "visible" });
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("search page has no detectable a11y violations", async ({ page }) => {
    await page.goto("/search?q=course");
    await page.locator("h1").first().waitFor({ state: "visible" });
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("calendar page has no detectable a11y violations", async ({ page }) => {
    await page.goto("/calendar");
    await page.locator("h1").first().waitFor({ state: "visible" });
    // The custom calendar header (TECH_DEBT §16, fixed 2026-12-11) labels
    // every control, so the whole page — header, grid, and agenda panel —
    // is audited with no exclusions.
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });

  test("profile page has no detectable a11y violations", async ({ page }) => {
    await page.goto("/profile");
    await page.locator("h1").first().waitFor({ state: "visible" });
    // The preferences save button sits in antd's loading state (faded
    // primary background, fails contrast) until the preferences query
    // settles — wait for it before auditing.
    await expect(
      page.getByRole("button", { name: "Save Preferences" }),
    ).not.toHaveClass(/ant-btn-loading/);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
