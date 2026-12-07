import { expect, test } from "@playwright/test";
import { importMedia } from "./helpers";

const current = (page: import("@playwright/test").Page) => page.getByTestId("slot-current");

test("smoke: import 3 photos + 1 video and play the slideshow", async ({ page }) => {
  await page.goto("/");
  await importMedia(page);
  await page.keyboard.press("Escape"); // deselect: the inspector shows the show settings

  // Short timings so the test runs fast.
  await page.getByText("Show settings").waitFor();
  await page.getByTestId("default-duration").fill("1");
  await page.getByTestId("transition").selectOption("crossfade");

  await page.getByTestId("play").click();
  const player = page.getByTestId("player");
  await expect(player).toBeVisible();
  await expect(current(page)).toHaveAttribute("data-name", "sunset.jpg");
  await expect(page.getByTestId("player-pos")).toHaveText(/1 \/ 4/);
  // The next item is already mounted (preloaded) but hidden.
  await expect(page.getByTestId("slot-next")).toHaveAttribute("data-name", "forest.png");

  // Photos advance on their own.
  await expect(current(page)).toHaveAttribute("data-name", "forest.png", { timeout: 3000 });

  // Arrow keys navigate; Space pauses and resumes.
  await page.keyboard.press("ArrowRight");
  await expect(current(page)).toHaveAttribute("data-name", "fractal.jpg");
  await page.keyboard.press("Space");
  await expect(player).toHaveAttribute("data-paused", "true");
  await page.waitForTimeout(1500);
  await expect(current(page)).toHaveAttribute("data-name", "fractal.jpg");
  await page.keyboard.press("Space");
  await expect(player).toHaveAttribute("data-paused", "false");

  // The video plays.
  await expect(current(page)).toHaveAttribute("data-name", "clip.mp4", { timeout: 3000 });
  await expect.poll(() => current(page).locator("video").evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 5000 }).toBeGreaterThan(0.3);

  // Hold to pause.
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await expect(player).toHaveAttribute("data-paused", "true");
  await page.mouse.up();
  await expect(player).toHaveAttribute("data-paused", "false");

  // After the video ends the show loops back to the first photo.
  await expect(current(page)).toHaveAttribute("data-name", "sunset.jpg", { timeout: 8000 });

  await page.keyboard.press("Escape");
  await expect(player).toBeHidden();
  await expect(page.getByTestId("grid")).toBeVisible();
});

test("shuffle plays every item once per pass", async ({ page }) => {
  await page.goto("/");
  await importMedia(page);
  await page.keyboard.press("Escape"); // deselect: the inspector shows the show settings
  await page.getByTestId("shuffle").check();
  await page.getByTestId("play").click();
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++) {
    seen.add((await current(page).getAttribute("data-name"))!);
    if (i < 3) await page.keyboard.press("ArrowRight");
  }
  expect(seen.size).toBe(4);
});
