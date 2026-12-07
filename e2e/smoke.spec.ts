import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";

async function addSlide(page: Page, layout: string) {
  await page.getByTestId("add-slide").selectOption(layout);
}

async function download(page: Page, exportValue: string): Promise<Buffer> {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export").selectOption(exportValue)]);
  const path = await dl.path();
  return readFile(path);
}

function pdfPageCount(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

/** Minimal valid solid-color PNG, generated so the repo needs no binary fixtures. */
function png(width: number, height: number, rgb: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("create a deck, add 3 slides, export a PDF", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("slide-thumb")).toHaveCount(1);

  await addSlide(page, "titleContent");
  await addSlide(page, "twoColumn");
  await addSlide(page, "imageCaption");
  await expect(page.getByTestId("slide-thumb")).toHaveCount(4);

  // Edit some text on the current slide and add a shape, so the export has real content.
  await page.getByTestId("add-text").click();
  await page.keyboard.type("Smoke test");
  await page.getByTestId("canvas").click({ position: { x: 5, y: 5 } });
  await expect(page.getByTestId("canvas")).toContainText("Smoke test");

  const pdf = await download(page, "pdf");
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdfPageCount(pdf)).toBe(4);
  await expect(page.getByTestId("status")).toContainText("Exported");
});

test("exports PowerPoint with one slide per deck slide", async ({ page }) => {
  await page.goto("/");
  await addSlide(page, "titleContent");
  await addSlide(page, "blank");
  const pptx = await download(page, "pptx");
  expect(pptx.subarray(0, 2).toString()).toBe("PK");
  const names = pptx.toString("latin1");
  expect(names).toContain("ppt/slides/slide3.xml");
  expect(names).not.toContain("ppt/slides/slide4.xml");
});

test("builds and plays a photo slideshow", async ({ page }) => {
  await page.goto("/");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("media-slideshow").click()]);
  await chooser.setFiles([
    { name: "photo_10.png", mimeType: "image/png", buffer: png(32, 18, [200, 40, 40]) },
    { name: "photo_2.png", mimeType: "image/png", buffer: png(32, 18, [40, 80, 200]) },
  ]);
  // The untouched starter deck is replaced by the slideshow.
  await expect(page.getByTestId("slide-thumb")).toHaveCount(2);
  await expect(page.getByTestId("auto-advance")).toBeChecked();
  await expect(page.getByTestId("loop")).toBeChecked();

  // Speed it up: 1 second per photo on every slide.
  await page.getByTestId("slide-thumb").first().click();
  await page.getByLabel("After (seconds)").fill("1");
  await page.getByRole("button", { name: "Apply timing to all slides" }).click();

  await page.getByTestId("present").click();
  const hud = page.locator(".present-hud span");
  await expect(hud).toHaveText("1 / 2");
  await expect(hud).toHaveText("2 / 2", { timeout: 4000 });
  await expect(hud).toHaveText("1 / 2", { timeout: 4000 }); // looped
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("canvas")).toBeVisible();
});
