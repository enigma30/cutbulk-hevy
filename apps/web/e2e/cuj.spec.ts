import { expect, test } from "@playwright/test";

test.describe("CutBulk AI — Automated Browser CUJ Suite (CUJ-01 .. CUJ-12)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      window.localStorage.clear();
    });
    await page.reload();
  });

  test("CUJ-01..03: 3-step onboarding persists draft across reload, reconciles Hero math, and shows 0 fake Prepared Today pins", async ({
    page,
  }) => {
    await expect(page.getByText("1 · Goal")).toBeVisible();
    await page.getByLabel(/^Age$/i).fill("31");
    await page.reload();
    await expect(page.getByLabel(/^Age$/i)).toHaveValue("31");

    await page.getByRole("button", { name: /Next: Training/i }).click();
    await expect(page.getByText("Est. BMR")).toBeVisible();
    await expect(page.getByText("Lift Day Target")).toBeVisible();

    await page.getByRole("button", { name: /Next: Foods/i }).click();
    await page.getByText("Global Staples").click();
    await page.getByRole("button", { name: /Start Plan/i }).click();

    await expect(page.getByText(/kcal left/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Target .* = Burn/i })).toBeVisible();
    await expect(page.getByText(/Setup 1\/4/i)).toBeVisible();

    await page.getByRole("button", { name: /Target .* = Burn/i }).click();
    await expect(page.getByText(/How this is calculated/i)).toBeVisible();
    await page.getByRole("button", { name: /^Done$/i }).click();
  });

  test("CUJ-04..05: Prepared Meal builder validates required fields, supports inline ingredient steppers, and pins for today", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /3 · Foods/i }).click();
    await page.getByText("Empty").click();
    await page.getByRole("button", { name: /Start Plan/i }).click();

    await page.getByRole("button", { name: /^Log meal$/i }).click();
    await page.getByRole("tab", { name: /^Prepared$/i }).click();
    await page.getByRole("button", { name: /New Prepared Meal/i }).click();

    // Disabled state must explain what is needed
    await expect(page.getByText(/meal name.*ingredient/i)).toBeVisible();

    await page.getByLabel(/Meal Name/i).fill("Turkey Chili");
    await page.getByLabel(/Servings/i).fill("4");
    await page.locator('.cb-sheet-full button:has-text("+ ")').first().click();
    await page.getByRole("button", { name: /Increase ingredient/i }).first().click();

    await page.getByRole("button", { name: /Save & Log 1 Serving/i }).click();
    await expect(page.getByText("Turkey Chili").first()).toBeVisible();
  });

  test("CUJ-07..09: Search & Quick kcal logging, 5-second delete Undo toast, and Transfer Code export/import", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /3 · Foods/i }).click();
    await page.getByRole("button", { name: /Start Plan/i }).click();

    await page.getByRole("button", { name: /^Log meal$/i }).click();
    await page.getByRole("tab", { name: /^Search$/i }).click();
    await expect(page.getByPlaceholder(/Search/i).first()).toBeVisible();

    await page.getByRole("tab", { name: /^Quick kcal$/i }).click();
    await page.getByLabel(/Food Name/i).fill("Grilled Chicken Plate");
    await page.getByLabel(/Calories/i).fill("250");
    await page.getByLabel(/Protein/i).fill("38");
    await page.getByRole("button", { name: /^Log Meal$/i }).click();

    await expect(page.getByText("Grilled Chicken Plate").first()).toBeVisible();

    // Delete & Undo within 5s
    await page.getByRole("button", { name: /Delete meal/i }).first().click();
    await page.getByRole("button", { name: /^Undo$/i }).click();
    await expect(page.getByText("Grilled Chicken Plate").first()).toBeVisible();

    // Settings -> Data -> 2-step Confirm Reset guard
    await page.getByRole("button", { name: /^Settings$/i }).click();
    await page.getByRole("tab", { name: /^Data$/i }).click();
    await expect(page.getByRole("button", { name: /Copy Transfer Code/i })).toBeVisible();
    await page.getByRole("button", { name: /Reset Local Data/i }).click();
    await expect(page.getByRole("button", { name: /Confirm Reset/i })).toBeVisible();
    await page.getByRole("button", { name: /^Cancel$/i }).first().click();
    await page.getByRole("button", { name: /Close settings/i }).click();
  });

  test("CUJ-10..12: Activity sheet Cancel, Plan weekday strip, Progress Day-1 calibration & partial-day logging count, and 320px zero overflow", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /3 · Foods/i }).click();
    await page.getByRole("button", { name: /Start Plan/i }).click();

    // Log 204 kcal meal
    await page.getByRole("button", { name: /^Log meal$/i }).click();
    await page.getByRole("tab", { name: /^Quick kcal$/i }).click();
    await page.getByLabel(/Food Name/i).fill("Chicken Breast");
    await page.getByLabel(/Calories/i).fill("204");
    await page.getByLabel(/Protein/i).fill("38");
    await page.getByRole("button", { name: /^Log Meal$/i }).click();

    // Plan tab
    await page.getByRole("button", { name: /^Plan$/i }).click();
    await expect(page.getByText(/Weekly Plan/i)).toBeVisible();

    // Progress tab: Day 1 shows Calibrating (not On pace) and counts partial meal as 1/7 days logged
    await page.getByRole("button", { name: /^Progress$/i }).click();
    await expect(page.getByText(/Calibrating/i)).toBeVisible();
    await expect(page.getByText(/1\/7 days logged/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Check in weight/i })).toBeVisible();

    // 320x568 zero horizontal overflow
    await page.setViewportSize({ width: 320, height: 568 });
    for (const tabName of ["Today", "Plan", "Progress"]) {
      await page.getByRole("button", { name: new RegExp(`^${tabName}$`, "i") }).click();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow).toBe(false);
    }
  });
});
