/**
 * Native menu bar (Tauri). On macOS it is the app menu; on Windows/Linux it is attached to the
 * main window only (the audience window stays chrome-free). Items run commands from ../commands.
 */
import { runCommand, type CommandId } from "../commands";
import { baseName } from "../model/format";
import { isMac, isTauri } from "../platform";
import { getSetting, onSettingChange, setSetting } from "../io/settings";
import { openDeckAt } from "../io/files";

type MenuApi = typeof import("@tauri-apps/api/menu");

interface ItemSpec {
  text: string;
  command: CommandId;
  accelerator?: string;
}

async function item(api: MenuApi, s: ItemSpec) {
  return api.MenuItem.new({ id: s.command, text: s.text, accelerator: s.accelerator, action: () => runCommand(s.command) });
}

async function sep(api: MenuApi) {
  return api.PredefinedMenuItem.new({ item: "Separator" });
}

async function buildMenu(): Promise<void> {
  const api = await import("@tauri-apps/api/menu");
  const recent = await getSetting("recentFiles");
  const autosave = await getSetting("autosave");

  const recentItems = recent.length
    ? await Promise.all(
        recent.map((path, i) =>
          api.MenuItem.new({ id: `recent-${i}`, text: baseName(path), action: () => void openDeckAt(path) }),
        ),
      )
    : [await api.MenuItem.new({ id: "recent-none", text: "No recent decks", enabled: false })];
  const clearRecent = await api.MenuItem.new({
    id: "recent-clear",
    text: "Clear Menu",
    enabled: recent.length > 0,
    action: () => void setSetting("recentFiles", []),
  });

  const file = await api.Submenu.new({
    text: "File",
    items: [
      await item(api, { text: "New Deck", command: "new", accelerator: "CmdOrCtrl+N" }),
      await item(api, { text: "Open…", command: "open", accelerator: "CmdOrCtrl+O" }),
      await api.Submenu.new({ text: "Open Recent", items: [...recentItems, await sep(api), clearRecent] }),
      await sep(api),
      await item(api, { text: "Save", command: "save", accelerator: "CmdOrCtrl+S" }),
      await item(api, { text: "Save As…", command: "saveAs", accelerator: "CmdOrCtrl+Shift+S" }),
      await api.CheckMenuItem.new({
        id: "autosave",
        text: "Autosave",
        checked: autosave,
        action: () => void getSetting("autosave").then((v) => setSetting("autosave", !v)),
      }),
      await sep(api),
      await api.Submenu.new({
        text: "Export",
        items: [
          await item(api, { text: "PDF…", command: "exportPdf", accelerator: "CmdOrCtrl+Shift+E" }),
          await item(api, { text: "PNG Images…", command: "exportPng" }),
          await item(api, { text: "PowerPoint (.pptx)…", command: "exportPptx" }),
        ],
      }),
      await sep(api),
      await api.PredefinedMenuItem.new({ item: "CloseWindow" }),
      ...(isMac ? [] : [await api.PredefinedMenuItem.new({ item: "Quit" })]),
    ],
  });

  const edit = await api.Submenu.new({
    text: "Edit",
    items: [
      await item(api, { text: "Undo", command: "undo", accelerator: "CmdOrCtrl+Z" }),
      await item(api, { text: "Redo", command: "redo", accelerator: isMac ? "CmdOrCtrl+Shift+Z" : "CmdOrCtrl+Y" }),
      await sep(api),
      await api.PredefinedMenuItem.new({ item: "Cut" }),
      await api.PredefinedMenuItem.new({ item: "Copy" }),
      await api.PredefinedMenuItem.new({ item: "Paste" }),
      await api.PredefinedMenuItem.new({ item: "SelectAll" }),
    ],
  });

  const slide = await api.Submenu.new({
    text: "Slide",
    items: [
      await item(api, { text: "New Slide", command: "newSlide", accelerator: "CmdOrCtrl+Shift+M" }),
      await item(api, { text: "Duplicate Slide", command: "duplicateSlide" }),
      await item(api, { text: "Delete Slide", command: "deleteSlide" }),
    ],
  });

  const view = await api.Submenu.new({
    text: "View",
    items: [
      await item(api, { text: "Present", command: "present", accelerator: "CmdOrCtrl+Enter" }),
      await item(api, { text: "Presenter View", command: "presenter", accelerator: "CmdOrCtrl+Shift+Enter" }),
      await sep(api),
      await item(api, { text: "GitHub…", command: "github", accelerator: "CmdOrCtrl+Shift+G" }),
      await sep(api),
      await api.PredefinedMenuItem.new({ item: "Fullscreen" }),
    ],
  });

  const window_ = await api.Submenu.new({
    text: "Window",
    items: [await api.PredefinedMenuItem.new({ item: "Minimize" }), await api.PredefinedMenuItem.new({ item: "Maximize" })],
  });

  const help = await api.Submenu.new({
    text: "Help",
    items: [
      await api.MenuItem.new({
        id: "help-site",
        text: "Slidr on GitHub",
        action: () => void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl("https://github.com/Yorik06/slidr")),
      }),
    ],
  });

  const items = [file, edit, slide, view, window_, help];
  if (isMac) {
    const app = await api.Submenu.new({
      text: "Slidr",
      items: [
        await api.PredefinedMenuItem.new({ item: { About: { name: "Slidr" } } }),
        await sep(api),
        await api.PredefinedMenuItem.new({ item: "Services" }),
        await sep(api),
        await api.PredefinedMenuItem.new({ item: "Hide" }),
        await api.PredefinedMenuItem.new({ item: "HideOthers" }),
        await api.PredefinedMenuItem.new({ item: "ShowAll" }),
        await sep(api),
        await api.PredefinedMenuItem.new({ item: "Quit" }),
      ],
    });
    items.unshift(app);
  }
  const menu = await api.Menu.new({ items });
  if (isMac) await menu.setAsAppMenu();
  else {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await menu.setAsWindowMenu(getCurrentWindow());
  }
}

export async function installAppMenu(): Promise<() => void> {
  if (!isTauri) return () => undefined;
  await buildMenu();
  return onSettingChange((key) => {
    if (key === "recentFiles" || key === "autosave") void buildMenu();
  });
}
