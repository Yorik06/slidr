import { expect, test } from "@playwright/test";
import { importMedia } from "./helpers";

test("imports photos and a video, edits, sorts and removes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Drop photos, videos or folders here")).toBeVisible();
  await importMedia(page);

  // The video's length is measured and shown on its tile.
  const clip = page.locator('[data-name="clip.mp4"]');
  await expect(clip.locator(".badge-video")).toHaveText(/0:03/);
  await expect(page.getByTestId("summary")).toHaveText(/3 photos · 1 video/);

  // Per-item settings: a custom duration and a caption on one photo.
  await page.locator('[data-name="forest.png"]').click();
  await page.getByText(/Use show default/).click();
  await page.getByTestId("item-duration").fill("8");
  await page.getByTestId("caption").fill("Morning walk");
  await expect(page.locator('[data-name="forest.png"] .badge-time')).toHaveText("0:08");
  await expect(page.locator('[data-name="forest.png"] .badge-caption')).toBeVisible();

  // Sort by name.
  await page.getByRole("combobox", { name: "Sort" }).selectOption("name:asc");
  const names = await page.getByTestId("thumb").evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));
  expect(names).toEqual(["clip.mp4", "forest.png", "fractal.jpg", "sunset.jpg"]);

  // Multi-select with shift-click and remove with Delete; undo brings them back.
  await page.locator('[data-name="clip.mp4"]').click();
  await page.locator('[data-name="fractal.jpg"]').click({ modifiers: ["Shift"] });
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("thumb")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByTestId("thumb")).toHaveCount(4);

  // Drag to reorder: move sunset to the front.
  const from = await page.locator('[data-name="sunset.jpg"]').boundingBox();
  const to = await page.locator('[data-name="clip.mp4"]').boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(from!.x + from!.width / 2 - 20, from!.y + from!.height / 2, { steps: 4 });
  await page.mouse.move(to!.x + 10, to!.y + to!.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => page.getByTestId("thumb").first().getAttribute("data-name")).toBe("sunset.jpg");
});
