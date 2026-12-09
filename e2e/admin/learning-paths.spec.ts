import { expect, test } from "@playwright/test";

// Runs authenticated as an admin via the "chromium-admin" project's
// storageState (see e2e/auth.setup.ts and playwright.config.ts).
test.describe("admin learning paths crud", () => {
  test("creates, updates, and deletes a learning path", async ({ page }) => {
    const title = `E2E Learning Path ${Date.now()}`;
    const updatedTitle = `${title} (updated)`;

    // The page heading is server-rendered, but button click handlers only
    // exist after React hydration. Wait for the client-side list query to
    // fire — it runs in a post-hydration effect — so the first click below
    // can't be lost to a pre-hydration page.
    const listAll = page.waitForResponse((r) =>
      r.url().includes("learningPath.listAll"),
    );
    await page.goto("/admin/learning-paths");
    await listAll;
    await expect(
      page.getByRole("heading", { name: "Learning Paths" }),
    ).toBeVisible();

    // Create
    await page.getByRole("button", { name: "New learning path" }).click();
    await expect(
      page.getByRole("dialog", { name: "New learning path" }),
    ).toBeVisible();
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Status").click();
    await page
      .locator(".ant-select-item-option", { hasText: "Published" })
      .click();
    await page.getByRole("button", { name: "OK" }).click();

    await expect(page.getByText("Learning path created")).toBeVisible();
    // Scope assertions to the created row — other learning paths in the
    // database may share the same status text.
    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toBeVisible();
    await expect(row.getByRole("cell", { name: "published" })).toBeVisible();

    // Update
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(
      page.getByRole("dialog", { name: new RegExp(`Edit "${title}"`) }),
    ).toBeVisible();
    // The edit form is populated from an async detail query; wait for it so
    // the fill below can't be clobbered by the populate effect.
    await expect(page.getByLabel("Title")).toHaveValue(title);
    await page.getByLabel("Title").fill(updatedTitle);
    await page.getByLabel("Status").click();
    await page.locator(".ant-select-item-option", { hasText: "Draft" }).click();
    await page.getByRole("button", { name: "OK" }).click();

    await expect(page.getByText("Learning path updated")).toBeVisible();
    const updatedRow = page.getByRole("row").filter({ hasText: updatedTitle });
    await expect(updatedRow).toBeVisible();
    await expect(updatedRow.getByRole("cell", { name: "draft" })).toBeVisible();

    // Delete
    await updatedRow.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete" }).last().click();

    await expect(page.getByText("Learning path deleted")).toBeVisible();
    await expect(
      page.getByRole("cell", { name: updatedTitle }),
    ).not.toBeVisible();
  });
});
