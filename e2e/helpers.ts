import { expect, type Page } from "@playwright/test";
import path from "node:path";

export const FIXTURES = path.join(process.cwd(), "e2e", "fixtures");
export const MEDIA = ["sunset.jpg", "forest.png", "fractal.jpg", "clip.mp4"].map((f) => path.join(FIXTURES, f));

export async function importMedia(page: Page, files = MEDIA): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^Add/ }).first().click();
  await (await chooser).setFiles(files);
  await expect(page.getByTestId("thumb")).toHaveCount(files.length);
}
