/** User-facing export flow: pick a destination, render, write, report progress. */
import { suggestedFileName } from "../model/format";
import { isTauri } from "../platform";
import { setStatus } from "../state/status";
import { useEditor } from "../state/store";
import { errorDialog, pickFolder, pickSavePath } from "../io/dialogs";
import { downloadBlob, writeBinaryFile } from "../io/fs";

export type ExportKind = "pdf" | "png" | "pptx";

const MIME: Record<"pdf" | "pptx", string> = {
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

function baseTitle(): string {
  return suggestedFileName(useEditor.getState().deck.meta.title).replace(/\.slidr$/, "");
}

const progress = (label: string) => (done: number, total: number) => setStatus(`${label} ${done}/${total}…`);

async function saveSingle(kind: "pdf" | "pptx", make: () => Promise<Uint8Array>): Promise<void> {
  const name = `${baseTitle()}.${kind}`;
  let path: string | null = null;
  if (isTauri) {
    path = await pickSavePath(name, [{ name: kind === "pdf" ? "PDF" : "PowerPoint", extensions: [kind] }]);
    if (!path) return;
    if (!path.toLowerCase().endsWith(`.${kind}`)) path += `.${kind}`;
  }
  const bytes = await make();
  if (path) await writeBinaryFile(path, bytes);
  else downloadBlob(name, new Blob([bytes as BlobPart], { type: MIME[kind] }));
  setStatus(`Exported ${path ?? name}`);
}

export async function runExport(kind: ExportKind): Promise<void> {
  const deck = useEditor.getState().deck;
  try {
    if (kind === "pdf") {
      const { exportPdf } = await import("./pdf");
      await saveSingle("pdf", () => exportPdf(deck, progress("Rendering PDF page")));
    } else if (kind === "pptx") {
      const { exportPptx } = await import("./pptx");
      setStatus("Building PowerPoint…");
      await saveSingle("pptx", () => exportPptx(deck));
    } else {
      const { exportPngs } = await import("./png");
      let folder: string | null = null;
      if (isTauri) {
        folder = await pickFolder();
        if (!folder) return;
      }
      const files = await exportPngs(deck, baseTitle(), progress("Rendering slide"));
      if (folder) {
        const { join } = await import("@tauri-apps/api/path");
        for (const f of files) await writeBinaryFile(await join(folder, f.name), f.bytes);
      } else {
        for (const f of files) downloadBlob(f.name, new Blob([f.bytes as BlobPart], { type: "image/png" }));
      }
      setStatus(`Exported ${files.length} PNG${files.length > 1 ? "s" : ""}${folder ? ` to ${folder}` : ""}`);
    }
  } catch (e) {
    setStatus("Export failed", "error");
    await errorDialog(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
