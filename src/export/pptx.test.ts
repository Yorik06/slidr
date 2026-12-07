import { describe, expect, it } from "vitest";
import { hexColor, primaryFont } from "./pptx";
import { pngFileName } from "./png";

describe("export helpers", () => {
  it("converts colors for PowerPoint", () => {
    expect(hexColor("#4f46e5")).toBe("4F46E5");
    expect(hexColor("#abc")).toBe("AABBCC");
    expect(hexColor("rgb(255, 0, 16)")).toBe("FF0010");
    expect(hexColor("transparent")).toBeNull();
  });
  it("picks a concrete font", () => {
    expect(primaryFont('Georgia, "Times New Roman", serif')).toBe("Georgia");
    expect(primaryFont('"Helvetica Neue", Arial')).toBe("Helvetica Neue");
    expect(primaryFont("system-ui, sans-serif")).toBe("Calibri");
  });
  it("numbers PNG files so they sort", () => {
    expect(pngFileName("Talk", 0, 9)).toBe("Talk-01.png");
    expect(pngFileName("Talk", 99, 120)).toBe("Talk-100.png");
  });
});
