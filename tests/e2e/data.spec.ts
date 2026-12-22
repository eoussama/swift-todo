import type { Page } from "@playwright/test";

import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";

import { addLists, addTodos, expect, listedTexts, test } from "./fixtures";



async function openData(popup: Page) {
  await popup.getByRole("button", { name: "Settings" }).click();

  return popup.getByRole("dialog", { name: "Settings" });
}

async function download(popup: Page, settings: ReturnType<Page["getByRole"]>, name: string): Promise<{ filename: string; text: string }> {
  const [file] = await Promise.all([popup.waitForEvent("download"), settings.getByRole("button", { name }).click()]);

  return { filename: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
}

test.describe("your data", () => {
  test("exports a backup, Markdown and CSV", async ({ popup }) => {
    await addTodos(popup, "Plan #launch tomorrow", "=HYPERLINK(\"x\")");

    const settings = await openData(popup);
    const json = await download(popup, settings, "Backup (JSON)");

    expect(json.filename).toMatch(/^swift-todo-\d{4}-\d{2}-\d{2}\.json$/);

    const backup = JSON.parse(json.text) as { app: string; todos: Array<{ text: string; due: string | null }> };

    expect(backup.app).toBe("swift-todo");
    expect(backup.todos.map(todo => todo.text).sort()).toEqual(["=HYPERLINK(\"x\")", "Plan #launch"]);
    expect(backup.todos.find(todo => todo.text === "Plan #launch")?.due).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const markdown = await download(popup, settings, "Markdown");

    expect(markdown.filename).toMatch(/\.md$/);
    expect(markdown.text).toContain("## Inbox");
    expect(markdown.text).toMatch(/- \[ \] Plan #launch 📅 \d{4}-\d{2}-\d{2}/);

    const csv = await download(popup, settings, "CSV");

    expect(csv.text.split("\r\n")[0]).toBe("list,text,done,due,repeat,tags,source");
    expect(csv.text).toContain("\"'=HYPERLINK(\"\"x\"\")\"");
  });

  test("imports a backup, adding or replacing", async ({ popup }) => {
    await addTodos(popup, "Already here");

    const backup = JSON.stringify({
      app: "swift-todo",
      version: 1,
      todos: [
        { id: "imported01", text: "From the backup", done: false, position: "a0", createdAt: 1, updatedAt: 1, list: "trip01" },
        { id: "imported02", text: "Done in the backup", done: true, position: "a1", createdAt: 1, updatedAt: 1 },
      ],
      lists: [{ id: "trip01", name: "Trip", emoji: null }],
    });
    const settings = await openData(popup);
    const file = { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(backup) };

    await settings.locator("#import-file").setInputFiles(file);
    await expect(settings.getByRole("status").filter({ hasText: "2 to-dos and 1 list in this backup." })).toBeVisible();
    await settings.getByRole("button", { name: "Add to my to-dos" }).click();
    await expect(popup.getByText("Imported 2 to-dos.")).toBeVisible();

    await settings.locator("#import-file").setInputFiles(file);
    await settings.getByRole("button", { name: "Add to my to-dos" }).click();
    await expect(popup.getByText("Nothing new to import.")).toBeVisible();

    await settings.locator("#import-file").setInputFiles(file);
    await settings.getByRole("button", { name: "Replace my to-dos" }).click();
    await popup.keyboard.press("Escape");

    await expect(popup.getByRole("tab", { name: /Trip/ })).toBeVisible();
    await expect.poll(async () => listedTexts(popup)).toEqual(["From the backup", "Done in the backup"]);
  });

  test("brings everything back from its own backup: lists put away, sorts, the trash, files and the device's ways", async ({ popup, openPopup, storage, worker }) => {
    test.slow();

    // A list, sorted its own way, and a hidden one.
    await addLists(popup, "Work", "Home");

    await addTodos(popup, "Fix the roof", "Paint the door", "Old idea");
    await popup.getByRole("tab", { name: /Home/ }).click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Sort by" }).hover();
    await popup.getByRole("menuitemradio", { name: "A to Z" }).click();
    await popup.getByRole("tab", { name: /Work/ }).click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Hide list" }).click();
    await expect(popup.getByRole("tab", { name: /Work/ })).toHaveCount(0);

    // One erased into the trash, a file on another, and the Done section folded.
    await popup.locator("[data-todo-row]", { hasText: "Old idea" }).click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Erase" }).click();
    await popup.locator("[data-todo-row]", { hasText: "Fix the roof" }).evaluate((row) => {
      const data = new DataTransfer();

      data.items.add(new File(["roof plans"], "plans.txt", { type: "text/plain" }));
      row.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(popup.locator("[data-chip=files]")).toHaveCount(1);
    await popup.locator("[data-todo-row]", { hasText: "Paint the door" }).getByRole("checkbox").click();
    await popup.getByRole("button", { name: /^Done · 1/ }).click();
    await expect(popup.getByRole("button", { name: /^Done · 1/ })).toHaveAttribute("aria-expanded", "false");

    let settings = await openData(popup);
    const first = await download(popup, settings, "Backup (JSON)");

    // Wiped: every setting, to-do, list and file, as a new profile.
    await popup.close();
    await worker.evaluate(async () => {
      const api = (globalThis as unknown as { chrome: { storage: Record<"sync" | "local", { clear: () => Promise<void> }> } }).chrome;

      await api.storage.sync.clear();
      await api.storage.local.clear();
    });

    // Left with the settings open, it opens them again.
    const fresh = await openPopup({ restored: true });

    // Its files go once no page has them open.
    await fresh.evaluate(async () => {
      localStorage.clear();
      await new Promise(resolve => Object.assign(indexedDB.deleteDatabase("swift-todo-files"), { onsuccess: resolve, onblocked: resolve }));
    });
    // It writes the storage version shortly after opening; closed sooner, that waits for the next popup.
    await expect.poll(async () => (await storage("sync")).meta).toBeDefined();
    await fresh.close();
    // Nothing left but the storage version a new profile writes.
    expect(Object.keys(await storage("sync"))).toEqual(["meta"]);

    const again = await openPopup();

    settings = await openData(again);
    await settings.locator("#import-file").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(first.text) });
    await settings.getByRole("button", { name: "Replace my to-dos" }).click();
    await expect(again.getByText("Imported 2 to-dos.")).toBeVisible();
    await again.keyboard.press("Escape");

    // As it was: the open tab, its sort, the hidden list, the trash and the file, and the folded section.
    const restored = await openPopup({ restored: true });

    await expect(restored.getByRole("tab", { name: /Home/ })).toHaveAttribute("aria-selected", "true");
    await expect(restored.getByRole("tab", { name: /Home/ })).toHaveAccessibleName(/Sorted: A to Z/);
    await expect(restored.getByRole("tab", { name: /Work/ })).toHaveCount(0);
    await expect(restored.getByRole("button", { name: "Trash · 1" })).toBeVisible();
    await expect(restored.locator("[data-chip=files]")).toHaveCount(1);
    await expect(restored.getByRole("button", { name: /^Done · 1/ })).toHaveAttribute("aria-expanded", "false");

    // And its own backup is the same, but for when it was made and the to-dos saved anew.
    const second = await download(restored, await openData(restored), "Backup (JSON)");
    const comparable = (text: string): unknown => {
      const { exportedAt: _at, ...backup } = JSON.parse(text) as { exportedAt: string; todos: Array<{ updatedAt: number }> };

      return { ...backup, todos: backup.todos.map(todo => ({ ...todo, updatedAt: 0 })) };
    };

    expect(comparable(second.text)).toEqual(comparable(first.text));
  });

  test("refuses a file that isn't a backup", async ({ popup }) => {
    const settings = await openData(popup);

    await settings.locator("#import-file").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from("{\"hello\":1}") });
    await expect(popup.getByText("That file isn't a Swift TODO backup.")).toBeVisible();
    await expect(settings.getByRole("button", { name: "Add to my to-dos" })).toHaveCount(0);
  });
});
