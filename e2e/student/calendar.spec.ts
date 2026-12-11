import dayjs from "dayjs";

import { expect, test } from "@playwright/test";

/**
 * Learner calendar view (SUGGESTIONS #18).
 *
 * The seeded E2E student has no deadline-bearing quiz, so these tests cover
 * the page shell, navigation wiring, day selection, and month navigation
 * (which refetches the event window for the visible month).
 */

test.describe("learner calendar", () => {
  test("nav link opens the calendar with month grid and agenda", async ({
    page,
  }) => {
    await page.goto("/dashboard");

    const navLink = page.getByRole("link", { name: "Calendar" }).first();
    await expect(navLink).toHaveAttribute("href", "/calendar");
    await navLink.click();
    await expect(page).toHaveURL(/\/calendar/);

    // Page title is an h1 (satisfies the page-has-heading-one a11y rule).
    await expect(
      page.getByRole("heading", { level: 1, name: "Calendar" }),
    ).toBeVisible();
    await expect(page.locator(".ant-picker-calendar")).toBeVisible();
    await expect(page.getByText(/^Agenda —/).first()).toBeVisible();
    // Today has no seeded deadlines — the agenda shows the empty state.
    await expect(page.getByText("Nothing on this day")).toBeVisible();
  });

  test("selecting a day updates the agenda header", async ({ page }) => {
    await page.goto("/calendar");
    await expect(page.locator(".ant-picker-calendar")).toBeVisible();

    const agenda = page.getByText(/^Agenda —/).first();
    const before = await agenda.textContent();

    // Click the first date cell that is not today (today's cell carries the
    // -today modifier; selecting it would leave the agenda unchanged).
    await page
      .locator(".ant-picker-calendar-date:not(.ant-picker-calendar-date-today)")
      .first()
      .click();
    await expect(agenda).not.toHaveText(before ?? "");
  });

  test("month navigation refetches the event window", async ({ page }) => {
    await page.goto("/calendar");
    await expect(page.locator(".ant-picker-calendar")).toBeVisible();

    // The accessible header's Month combobox (aria-label="Month") lists
    // short month names (Jan, Feb, …); pick the next month from the dropdown.
    const nextMonth = dayjs().add(1, "month").format("MMM");
    const monthSelect = page.getByRole("combobox", { name: "Month" });
    await monthSelect.click();
    const nextMonthOption = page.getByRole("option", { name: nextMonth });
    await nextMonthOption.click();

    // The dropdown closes and the Month select shows the next month; the
    // panel now displays it and the event window refetch completes without
    // erroring. (antd 6 / rc-select 1.6 renders the selected label inside
    // `.ant-select-content`, so assert on the select's wrapper.)
    await expect(nextMonthOption).toBeHidden();
    await expect(
      page.locator(".ant-select").filter({ has: monthSelect }),
    ).toContainText(nextMonth);
    await expect(page.locator(".ant-picker-calendar")).toBeVisible();
  });
});
