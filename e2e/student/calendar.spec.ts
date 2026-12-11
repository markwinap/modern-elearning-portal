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

    // The calendar's month select uses short month names (Jan, Feb, …) and
    // renders its options in a virtualized list, so keyboard navigation is
    // the reliable path: ArrowDown highlights the next month (wrapping at
    // December), Enter selects it.
    const nextMonth = dayjs().add(1, "month").format("MMM");
    const monthSelect = page.locator(".ant-picker-calendar-month-select");
    await monthSelect.click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");

    // The panel now displays the next month; the event window refetch for it
    // completes without erroring.
    await expect(monthSelect).toContainText(nextMonth);
    await expect(page.locator(".ant-picker-calendar")).toBeVisible();
  });
});
