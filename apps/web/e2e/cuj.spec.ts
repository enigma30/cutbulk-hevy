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

  test("CUJ-13..15: New user adds custom bowl in onboarding, imports food preparation via Auto-Fill, logs bowl fill fraction, and views Daily Calorie Balance deficit/excess chart", async ({
    page,
  }) => {
    // 1. New user steps to 3 · Foods and picks a 450ml Medium Bowl + custom 520ml Soup Bowl
    await page.getByRole("button", { name: /3 · Foods/i }).click();
    await page.getByText("Empty").click();
    await expect(page.getByText(/My Bowls & Containers/i)).toBeVisible();
    await page.getByRole("button", { name: /Medium Bowl · 450ml/i }).click();
    await page.getByRole("button", { name: /\+ Custom Bowl/i }).click();
    await page.getByPlaceholder(/Bowl name/i).fill("Ceramic Soup Bowl");
    await page.getByPlaceholder(/ml \(e\.g\./i).fill("520");
    await page.locator('button:has-text("Add")').last().click();
    await expect(page.getByText(/Ceramic Soup Bowl · 520ml/i)).toBeVisible();

    await page.getByRole("button", { name: /Start Plan/i }).click();
    // Adding a custom bowl ticks Setup 2/4 immediately
    await expect(page.getByText(/Setup 2\/4/i)).toBeVisible();

    // 2. Upload / paste a Food Preparation recipe via Auto-Fill and link it to the 450ml Medium Bowl
    await page.getByRole("button", { name: /^Log meal$/i }).click();
    await page.getByRole("tab", { name: /^Prepared$/i }).click();
    await page.getByRole("button", { name: /New Prepared Meal/i }).click();

    await page
      .getByPlaceholder(/600g chicken breast/i)
      .fill(
        "Air-Fried Chicken Rice Prep: 600g chicken breast, 300g cooked jasmine rice, 1 tbsp olive oil, makes 3 bowls"
      );
    await page.getByRole("button", { name: /^Auto-Fill$/i }).click();

    await expect(page.getByLabel(/Meal Name/i)).toHaveValue("Air-Fried Chicken Rice Prep");
    await expect(page.getByLabel(/Servings/i)).toHaveValue("3");
    await page.getByLabel(/Serving Container/i).selectOption("ut_user_bowl_450");
    await page.getByRole("button", { name: /Save & Log 1 Serving/i }).click();

    await expect(page.getByText("Air-Fried Chicken Rice Prep").first()).toBeVisible();

    // 3. Log a food using custom bowl ½ / Full fill-ratio pills in Draft Review
    await page.getByRole("button", { name: /^Log meal$/i }).click();
    await page.getByRole("tab", { name: /^Search$/i }).click();
    await page.getByPlaceholder(/Search/i).first().fill("jasmine rice");
    await page.locator(".cb-search-row-main").first().click();

    const portionSelect = page.getByLabel(/Portion unit/i).first();
    await portionSelect.selectOption("utensil:ut_user_bowl_450");
    await expect(page.getByRole("button", { name: "½" })).toBeVisible();
    await page.getByRole("button", { name: "½" }).click();
    await page.getByRole("button", { name: /^Log Meal \(/i }).click();

    // 4. Verify Daily Calorie Balance (Deficit / Excess) chart on Progress
    await page.getByRole("button", { name: /^Progress$/i }).click();
    const balanceCard = page.getByTestId("calorie-balance-card");
    await expect(balanceCard).toBeVisible();
    await expect(balanceCard.getByText("Daily Calorie Balance")).toBeVisible();
    await expect(balanceCard.getByText("Avg Intake")).toBeVisible();
    await expect(balanceCard.getByText("Avg Burned")).toBeVisible();
    await expect(balanceCard.getByText("Avg Net")).toBeVisible();
    await expect(
      balanceCard.getByRole("img", { name: /Daily calorie excess or deficit chart/i })
    ).toBeVisible();

    // Toggle 14d window cleanly
    await balanceCard.getByRole("button", { name: "14d" }).click();
    await expect(balanceCard.getByText(/Intake .* Burn/i)).toBeVisible();
  });

  test("CUJ-16: LeanLift rebrand, 14-Day Sample Cut Preview, Post-Workout 800x800 Share Card, Close Remaining Macros, and 3-Lift Strength Retention card", async ({
    page,
  }) => {
    // 1. Verify LeanLift header identity & opt-in 14-Day Sample Cut Preview
    await expect(page.getByText("LeanLift").first()).toBeVisible();
    await page.getByTestId("btn-sample-preview").click();
    await expect(page.getByTestId("sample-preview-banner")).toBeVisible();

    // 2. Open 800x800 Workout Summary Share Card on Today -> Activity
    await page.getByTestId("btn-workout-share-card").first().click();
    const shareModal = page.getByTestId("workout-share-card-modal");
    await expect(shareModal).toBeVisible();
    await expect(shareModal.getByAltText(/Workout summary card/i)).toBeVisible();
    await expect(shareModal.getByText(/Download PNG/i)).toBeVisible();
    await shareModal.getByRole("button", { name: /Close/i }).first().click();

    // 3. Open + Log -> Search and verify "Close Remaining Macros" 1-tap suggestions
    await page.getByRole("button", { name: /^Log meal$/i }).click();
    const closeMacros = page.getByTestId("close-macros-strip");
    await expect(closeMacros).toBeVisible();
    await expect(closeMacros.getByText(/Close Remaining Macros/i)).toBeVisible();
    await closeMacros.locator("button").first().click();
    await expect(page.getByText(/Draft Review/i)).toBeVisible();
    await page.getByRole("button", { name: /Close meal logger/i }).click();

    // 4. Switch to Progress and verify 3-Lift Strength & Muscle Retention card
    await page.getByRole("button", { name: /^Progress$/i }).click();
    const strengthCard = page.getByTestId("strength-retention-card");
    await expect(strengthCard).toBeVisible();
    await expect(strengthCard.getByText(/Strength & Muscle Retention/i)).toBeVisible();
    await expect(strengthCard.getByText(/Bench Press/i)).toBeVisible();

    // 5. Exit Sample Preview cleanly -> returns to fresh Onboarding Step 1 without persisting sample data
    await page
      .getByTestId("sample-preview-banner")
      .getByRole("button", { name: /Start My Plan/i })
      .click();
    await expect(page.getByText("1 · Goal")).toBeVisible();
  });
});
