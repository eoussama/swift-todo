import { addLists, addTodos, expect, listedTexts, row, rowAction, test } from "./fixtures";



test.describe("lists", () => {
  test("adds lists as tabs, files new to-dos in the open list, and remembers it", async ({ popup, openPopup }) => {
    await addTodos(popup, "In the inbox");

    await popup.getByRole("button", { name: "New list" }).click();
    await popup.keyboard.type("Work");
    await popup.keyboard.press("Enter");

    const work = popup.getByRole("tab", { name: "Work" });

    await expect(work).toHaveAttribute("aria-selected", "true");

    const input = popup.getByLabel("New to-do");

    await input.fill("Write the report");
    await input.press("Enter");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Write the report"]);

    await popup.getByRole("tab", { name: "Inbox" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["In the inbox"]);

    await popup.getByRole("tab", { name: "All" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["In the inbox", "Write the report"]);

    // Arrow keys move between tabs.
    await popup.getByRole("tab", { name: "All" }).press("End");
    await expect(work).toBeFocused();
    await expect(work).toHaveAttribute("aria-selected", "true");

    const reopened = await openPopup();

    await expect(reopened.getByRole("tab", { name: "Work" })).toHaveAttribute("aria-selected", "true");
  });

  test("moves a to-do to another list from its menu", async ({ popup }) => {
    await addLists(popup, "Home");
    await popup.getByRole("tab", { name: "Inbox" }).click();
    await addTodos(popup, "Water the plants");

    await row(popup, "Water the plants").hover();
    await row(popup, "Water the plants").getByRole("button", { name: "More actions" }).click();
    await popup.getByRole("menuitem", { name: "Move to list" }).click();

    // The menu and its submenu stay fully inside the narrow popup.
    const viewport = await popup.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));

    for (const menu of [popup.getByRole("menu").first(), popup.getByRole("menu").last()]) {
      const box = (await menu.boundingBox())!;

      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }

    await popup.getByRole("menuitemradio", { name: "Home" }).click();

    await expect.poll(async () => listedTexts(popup)).toEqual([]);
    await popup.getByRole("tab", { name: "Home" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Water the plants"]);
  });

  test("keeps a list name being typed when lists change elsewhere", async ({ popup, worker, storage }) => {
    await addLists(popup, "Home", "Work");

    await popup.getByRole("button", { name: "Settings" }).click();

    const settings = popup.getByRole("dialog", { name: "Settings" });

    await settings.getByLabel("Name of list Home").fill("Hou");

    // Once both lists have reached sync, another device renames the other one.
    await expect.poll(async () => (await storage("sync")).lists, { timeout: 10_000 }).toHaveLength(2);
    await worker.evaluate(async () => {
      const sync = (globalThis as unknown as { chrome: { storage: { sync: { get: (key: string) => Promise<{ lists: Array<{ n: string }> }>; set: (items: object) => Promise<void> } } } }).chrome.storage.sync;
      const { lists } = await sync.get("lists");

      await sync.set({ lists: lists.map(list => (list.n === "Work" ? { ...list, n: "Job" } : list)) });
    });

    await expect(settings.getByLabel("Name of list Job")).toHaveValue("Job");
    await expect(settings.getByLabel("Name of list Home")).toHaveValue("Hou");
  });

  test("manages lists in settings", async ({ popup }) => {
    await addLists(popup, "Work", "Home");

    await addTodos(popup, "Fix the sink");
    await popup.getByRole("button", { name: "Settings" }).click();

    const settings = popup.getByRole("dialog", { name: "Settings" });

    await settings.getByLabel("Name of list Home").fill("House");
    await settings.getByLabel("Name of list Home").press("Enter");
    await settings.getByRole("button", { name: "Move House up" }).click();
    // Deleting takes two clicks within 6 seconds; retry the pair if a slow run misses the window.
    await expect(async () => {
      const remove = settings.getByRole("button", { name: "Delete House" });

      if (await remove.isVisible()) {
        await remove.click();
      }

      await settings.getByRole("button", { name: "Click again to delete House" }).click({ timeout: 1_000 });
      await expect(settings.getByLabel(/^Name of list/)).toHaveCount(1, { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    await settings.getByLabel("Add a list").fill("Errands");
    await settings.getByRole("button", { name: "Add a list" }).click();
    await expect(settings.getByLabel(/^Name of list/)).toHaveCount(2);

    await settings.getByRole("button", { name: "Back to the list" }).click();
    await expect(popup.getByRole("tab")).toHaveText(["All", "Today", "Inbox", "Work", "Errands"]);

    // The deleted list's to-do is back in the Inbox.
    await popup.getByRole("tab", { name: "Inbox" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Fix the sink"]);
  });

  test("scrolls the tabs only sideways, fading the edges that have more", async ({ popup }) => {
    for (const name of ["Groceries", "Paperwork", "Side project", "Holidays"]) {
      await popup.getByRole("button", { name: "New list" }).click();
      await popup.keyboard.type(name);
      await popup.keyboard.press("Enter");
      // A new list's tab is selected once it's saved; clicking another tab before that would lose to it.
      await expect(popup.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
    }

    const strip = popup.getByRole("tablist").locator("..");
    const state = async () => strip.evaluate(element => ({
      vertical: element.scrollHeight > element.clientHeight,
      left: element.scrollLeft,
      mask: getComputedStyle(element).maskImage,
    }));

    await popup.getByRole("tab", { name: "All" }).click();
    await expect.poll(async () => (await state()).left).toBe(0);
    await expect.poll(async () => (await state()).mask).toContain("calc(100% - 28px)");

    const start = await state();

    expect(start.vertical).toBe(false);
    expect(start.mask).not.toMatch(/rgb\(0, 0, 0\) 28px/);

    // The mouse wheel scrolls the tabs sideways.
    await strip.hover();
    await popup.mouse.wheel(0, 400);
    await expect.poll(async () => (await state()).left).toBeGreaterThan(0);
    await expect.poll(async () => (await state()).mask).toMatch(/rgb\(0, 0, 0\) 28px/);
    expect((await state()).vertical).toBe(false);

    // Clickable things show the pointer.
    for (const target of [popup.getByRole("tab", { name: "All" }), popup.getByRole("button", { name: "Settings" })]) {
      expect(await target.evaluate(element => getComputedStyle(element).cursor)).toBe("pointer");
    }
  });

  test("opens with the open list's tab in view, however far along the strip", async ({ popup, openPopup }) => {
    for (const name of ["Groceries", "Paperwork", "Side project", "Holidays"]) {
      await popup.getByRole("button", { name: "New list" }).click();
      await popup.keyboard.type(name);
      await popup.keyboard.press("Enter");
      await expect(popup.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
    }

    const reopened = await openPopup();
    const strip = reopened.getByRole("tablist").locator("..");
    const tab = reopened.getByRole("tab", { name: "Holidays" });

    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect.poll(async () => strip.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);

    // Whole, and clear of the faded edge.
    const bounds = (await strip.boundingBox())!;
    const box = (await tab.boundingBox())!;

    expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width - 27);
    expect(box.x).toBeGreaterThanOrEqual(bounds.x);
  });
});

test.describe("tags", () => {
  test("shows #tags as chips that filter the list", async ({ popup }) => {
    await addTodos(popup, "Draft #q3 plan", "Buy milk #home", "Review #q3 numbers");

    await row(popup, "Draft #q3 plan").getByRole("button", { name: "Show only #q3" }).click();
    await expect(popup.locator("span", { hasText: "Showing #q3" })).toBeVisible();
    // And said once, by the status that's always there.
    await expect(popup.getByRole("status").filter({ hasText: "Showing #q3" })).toHaveCount(1);
    await expect.poll(async () => listedTexts(popup)).toEqual(["Draft #q3 plan", "Review #q3 numbers"]);

    await popup.getByRole("button", { name: "Show all tags" }).click();
    await expect.poll(async () => listedTexts(popup)).toHaveLength(3);

    // The row menu offers the same filter, for keyboard users.
    await rowAction(row(popup, "Buy milk #home"), "Show only #home");
    await expect(popup.locator("span", { hasText: "Showing #home" })).toBeVisible();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Buy milk #home"]);
  });

  test("suggests tags while typing, and Tab completes", async ({ popup }) => {
    await addTodos(popup, "Read #books");

    const input = popup.getByLabel("New to-do");

    await input.fill("Lend #bo");
    await expect(popup.getByRole("listbox", { name: "Tag suggestions" }).getByRole("option", { name: "#books" })).toBeVisible();
    await input.press("Tab");
    await expect(input).toHaveValue("Lend #books ");
    await expect(input).toBeFocused();
  });

  test("brings up the tags in use from a bare #, chosen with the arrows, in every field a to-do is written in", async ({ popup }) => {
    await addTodos(popup, "Read #books", "Call #home", "Fix #house", "Wash #home");

    const input = popup.getByLabel("New to-do");
    const suggestions = popup.getByRole("listbox", { name: "Tag suggestions" });
    // Each option's tag, without the Tab key shown on the one Tab takes.
    const offered = suggestions.getByRole("option").locator("span:first-child");

    // A bare #: every tag, most used first.
    await input.fill("Plan #");
    await expect(offered).toHaveText(["#home", "#books", "#house"]);
    await expect(input).toHaveAttribute("aria-controls", (await suggestions.getAttribute("id"))!);

    // The arrows move through them, and Enter takes the one moved to instead of adding the to-do.
    await input.press("ArrowDown");
    await input.press("ArrowDown");
    await expect(suggestions.getByRole("option", { name: "#books" })).toHaveAttribute("aria-selected", "true");
    await expect(input).toHaveAttribute("aria-activedescendant", (await suggestions.getByRole("option", { name: "#books" }).getAttribute("id"))!);
    await input.press("Enter");
    await expect(input).toHaveValue("Plan #books ");
    await expect(suggestions).toHaveCount(0);

    // Without moving to one, Enter adds the to-do as typed.
    await input.fill("Plan #ho");
    await expect(offered).toHaveText(["#home", "#house"]);
    // Hovered, one isn't chosen.
    await suggestions.getByRole("option", { name: "#house" }).hover();
    await expect(suggestions.getByRole("option", { name: "#house" })).toHaveAttribute("aria-selected", "false");
    await input.press("Enter");
    await expect(input).toHaveValue("");
    await expect(row(popup, "Plan #ho")).toBeVisible();

    // Escape closes them, and keeps the text; a click takes one.
    await input.fill("Go #h");
    await input.press("Escape");
    await expect(suggestions).toHaveCount(0);
    await expect(input).toHaveValue("Go #h");
    await input.fill("Go #h #");
    await suggestions.getByRole("option", { name: "#house" }).click();
    await expect(input).toHaveValue("Go #h #house ");
    await expect(input).toBeFocused();
    await input.fill("");

    // Editing a row: picked with Tab, and Escape closes them without ending the edit.
    await row(popup, "Fix #house").focus();
    await popup.keyboard.press("F2");

    const editor = popup.getByRole("textbox", { name: "Edit to-do" });

    await expect(editor).toBeFocused();
    await editor.pressSequentially(" #bo");
    await expect(offered).toHaveText(["#books"]);
    await editor.press("Escape");
    await expect(suggestions).toHaveCount(0);
    await expect(editor).toBeVisible();
    // Typed again from the #, they come back.
    await editor.press("Backspace");
    await editor.press("Backspace");
    await editor.press("Backspace");
    await editor.pressSequentially("#b");
    await editor.press("Tab");
    await expect(editor).toHaveValue("Fix #house #books ");
    await editor.press("Enter");
    await expect(row(popup, "Fix #house #books")).toBeVisible();

    // In the full form: Escape closes them, not the dialog.
    await row(popup, "Read #books").focus();
    await popup.keyboard.press("Control+Enter");

    const dialog = popup.getByRole("dialog");
    const text = dialog.getByRole("textbox", { name: "Edit to-do" });

    await text.press("End");
    await text.pressSequentially(" #");
    await expect(dialog.getByRole("listbox", { name: "Tag suggestions" })).toBeVisible();
    await text.press("Escape");
    await expect(dialog.getByRole("listbox", { name: "Tag suggestions" })).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await text.pressSequentially("ho");
    await expect(dialog.getByRole("listbox", { name: "Tag suggestions" })).toHaveCount(0);
    await text.press("Backspace");
    await text.press("Backspace");
    await text.press("Backspace");
    await text.pressSequentially("#ho");
    await text.press("ArrowDown");
    await text.press("Enter");
    await expect(text).toHaveValue("Read #books #home ");
    await expect(dialog).toBeVisible();
  });
});

test.describe("row menu", () => {
  test("opens from the keyboard with M and returns focus to the row", async ({ popup }) => {
    await addTodos(popup, "A");
    await popup.keyboard.press("ArrowDown");
    await popup.keyboard.press("m");

    await expect(popup.getByRole("menuitem", { name: "Move to list" })).toBeVisible();
    await popup.keyboard.press("Escape");
    await expect(row(popup, "A")).toBeFocused();
  });

  test("keeps a to-do on the device from the menu", async ({ popup }) => {
    await addTodos(popup, "Private");
    await rowAction(row(popup, "Private"), "Keep on this device only");
    await expect(row(popup, "Private")).toHaveAccessibleName(/on this device only$/);
  });
});

test.describe("list tab menus", () => {
  test("mutes tabs with nothing left to do, and checks off, erases or deletes from a right-click, after asking", async ({ popup }) => {
    await addLists(popup, "Groceries");
    await addTodos(popup, "Milk", "Eggs");

    const tab = popup.getByRole("tab", { name: "Groceries" });
    const ask = popup.getByRole("dialog");

    // Empty, or all done: the tab steps back.
    await expect(popup.getByRole("tab", { name: "Inbox" })).toHaveAttribute("data-quiet", "");
    await expect(tab).not.toHaveAttribute("data-quiet");

    // Checked off together, after asking; Undo brings them back.
    await tab.click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Mark all as done" }).click();
    await expect(ask.getByRole("heading", { name: "Mark all as done?" })).toBeVisible();
    await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
    await ask.getByRole("button", { name: "Mark all done" }).click();
    await expect(popup.getByText("Checked off 2 to-dos")).toBeVisible();
    await expect(tab).toHaveAttribute("data-quiet", "");
    await popup.getByRole("button", { name: "Undo" }).click();
    await expect(tab).not.toHaveAttribute("data-quiet");

    // Cancelled, nothing happens.
    await tab.click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Erase all to-dos" }).click();
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Milk", "Eggs"]);

    // Erased into the trash.
    await tab.click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Erase all to-dos" }).click();
    await ask.getByRole("button", { name: "Erase all" }).click();
    await expect(popup.getByText("Moved 2 to-dos to the trash")).toBeVisible();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(0);
    await expect(popup.getByRole("button", { name: "Trash · 2" })).toBeVisible();

    // The list itself goes too.
    await tab.click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Delete list" }).click();
    await expect(ask.getByText("“Groceries” goes away, and its to-dos move to the Inbox.")).toBeVisible();
    await ask.getByRole("button", { name: "Delete list" }).click();
    await expect(tab).toHaveCount(0);

    // The views that aren't lists can't be deleted.
    await popup.getByRole("tab", { name: "All" }).click({ button: "right" });
    await expect(popup.getByRole("menuitem", { name: "Mark all as done" })).toBeVisible();
    await expect(popup.getByRole("menuitem", { name: "Delete list" })).toHaveCount(0);
  });
});

test.describe("the open tab", () => {
  test("opens the same menu when clicked again, or with Enter, and gives the focus back", async ({ popup }) => {
    await addLists(popup, "Groceries");
    await addTodos(popup, "Milk");

    const tab = popup.getByRole("tab", { name: "Groceries" });

    await expect(tab).toHaveAttribute("aria-haspopup", "menu");
    // A tab that isn't open opens its list instead.
    await expect(popup.getByRole("tab", { name: "Inbox" })).not.toHaveAttribute("aria-haspopup");

    await tab.click();
    await expect(tab).toHaveAttribute("aria-expanded", "true");
    await expect(popup.getByRole("menuitem")).toHaveText(["Sort by My order", "Mark all as done", "Keep on this device", "Hide list", "Archive list", "Erase all to-dos", "Delete list"]);
    await popup.keyboard.press("Escape");
    await expect(tab).toBeFocused();

    await popup.keyboard.press("Enter");
    await popup.getByRole("menuitem", { name: "Mark all as done" }).click();
    await expect(popup.getByRole("dialog").getByRole("heading", { name: "Mark all as done?" })).toBeVisible();
  });

  test("closes its menu when another list opens, like a new one that was still being saved", async ({ popup }) => {
    // Nothing is saved until the menu is open: a change goes to this device's storage first.
    await popup.evaluate(() => {
      const scope = globalThis as unknown as { chrome: { storage: { local: { set: (items: object) => Promise<void> } } }; release: () => void };
      const { local } = scope.chrome.storage;
      const set = local.set.bind(local);
      const released = new Promise<void>(resolve => (scope.release = resolve));

      local.set = async items => released.then(async () => set(items));
    });

    await popup.getByRole("button", { name: "New list" }).click();
    await popup.keyboard.type("Work");
    await popup.keyboard.press("Enter");
    await popup.getByRole("tab", { name: "All" }).click();
    await expect(popup.getByRole("menuitem", { name: "Mark all as done" })).toBeVisible();

    await popup.evaluate(() => (globalThis as unknown as { release: () => void }).release());

    const work = popup.getByRole("tab", { name: "Work" });

    await expect(work).toHaveAttribute("aria-selected", "true");
    await expect(popup.getByRole("menu")).toHaveCount(0);
    await expect(work).toBeFocused();
  });
});

test.describe("chips", () => {
  test("open what changes them: the date, the repeat, Today, the pin and sync", async ({ popup }) => {
    const input = popup.getByLabel("New to-do");

    await input.fill("Water plants every 3 days");
    await input.press("Enter");
    await input.fill("Call mom");
    await input.press("Enter");

    const plants = row(popup, "Water plants");
    const mom = row(popup, "Call mom");

    await plants.locator("[data-chip=due]").click();
    await expect(popup.getByRole("dialog", { name: "Schedule" })).toBeVisible();
    await popup.keyboard.press("Escape");

    // The repeat mark names the rule.
    await plants.locator("[data-chip=repeat]").hover();
    await expect(popup.locator("[data-slot=tooltip-content]", { hasText: "Every 3 days" })).toBeVisible();
    await plants.locator("[data-chip=repeat]").click();
    await expect(popup.getByRole("dialog", { name: "Repeat" })).toBeVisible();
    await popup.keyboard.press("Escape");

    await rowAction(mom, "Add to Today");
    await mom.locator("[data-chip=today]").click();
    await expect(popup.getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");

    await rowAction(mom, "Pin to the top");
    await mom.locator("[data-chip=pin]").click();
    await expect(mom).not.toHaveAccessibleName(/pinned/);

    // None of them starts editing the text.
    await expect(popup.getByLabel("Edit to-do")).toHaveCount(0);

    // A click on the text does.
    await popup.getByText("Call mom").click();
    await expect(popup.getByLabel("Edit to-do")).toBeFocused();
  });
});

test.describe("settings sections", () => {
  test("fold from their titles, stay folded next time, except About", async ({ popup, openPopup }) => {
    await popup.getByRole("button", { name: "Settings" }).click();

    const settings = popup.getByRole("dialog", { name: "Settings" });
    const appearance = settings.getByRole("button", { name: "Appearance" });

    await expect(appearance).toHaveAttribute("aria-expanded", "true");
    await appearance.click();
    await expect(appearance).toHaveAttribute("aria-expanded", "false");
    await expect(settings.getByText("Accent color")).toBeHidden();
    await expect(settings.getByRole("button", { name: "About" })).toHaveCount(0);
    await expect(settings.getByRole("heading", { name: "About" })).toBeVisible();
    await settings.getByRole("button", { name: "Back to the list" }).click();
    await popup.close();

    const next = await openPopup();

    await next.getByRole("button", { name: "Settings" }).click();
    await expect(next.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Appearance" })).toHaveAttribute("aria-expanded", "false");
    await expect(next.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Lists" })).toHaveAttribute("aria-expanded", "true");
  });
});

test.describe("settings", () => {
  test("slide back out the way they came when closed, then go", async ({ popup }) => {
    await popup.getByRole("button", { name: "Settings" }).click();

    const settings = popup.getByRole("dialog", { name: "Settings" });

    await expect(settings).toHaveAttribute("data-state", "open");

    // What the panel does as it closes: still there, closed, and moving out.
    type TClosing = { closing?: { state: string | null; animation: string } };

    await settings.evaluate((element) => {
      new MutationObserver((_, observer) => {
        observer.disconnect();
        (window as TClosing).closing = { state: element.getAttribute("data-state"), animation: getComputedStyle(element).animationName };
      }).observe(element, { attributes: true, attributeFilter: ["data-state"] });
    });
    await popup.keyboard.press("Escape");
    await expect.poll(async () => popup.evaluate(() => (window as TClosing).closing)).toEqual({ state: "closed", animation: "exit" });
    await expect(settings).toHaveCount(0);
  });
});

test.describe("sorting", () => {
  test("sorts each list its own way from its tab's menu, remembered, and drags only in the order by hand", async ({ popup, openPopup }) => {
    await popup.getByRole("button", { name: "New list" }).click();
    await popup.keyboard.type("Errands");
    await popup.keyboard.press("Enter");

    const tab = popup.getByRole("tab", { name: "Errands" });

    await expect(tab).toHaveAttribute("aria-selected", "true");
    await addTodos(popup, "banana", "Apple", "cherry");
    const radio = (name: string) => popup.getByRole("menuitemradio", { name });

    // By hand to begin with: rows drag, and move up and down from their menu.
    await row(popup, "Apple").hover();
    await expect(row(popup, "Apple").getByLabel("Drag to reorder")).toBeVisible();

    await tab.click();
    await popup.getByRole("menuitem", { name: "Sort by" }).click();
    await expect(radio("My order")).toHaveAttribute("aria-checked", "true");
    await radio("A to Z").click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Apple", "banana", "cherry"]);

    // Sorted, the sort decides where rows go: no dragging, no moving, and the tab says so.
    await expect(tab).toHaveAccessibleName(/Sorted: A to Z/);
    await row(popup, "Apple").hover();
    await expect(row(popup, "Apple").getByLabel("Drag to reorder")).toHaveCount(0);
    await row(popup, "Apple").getByRole("button", { name: "More actions" }).click();
    await expect(popup.getByRole("menuitem", { name: "Move up" })).toHaveCount(0);
    await popup.keyboard.press("Escape");

    // Newest first: a new one lands on top.
    await tab.click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Sort by" }).click();
    await radio("Newest first").click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["cherry", "Apple", "banana"]);

    const input = popup.getByLabel("New to-do");

    await input.fill("dates");
    await input.press("Enter");
    await expect.poll(async () => listedTexts(popup)).toEqual(["dates", "cherry", "Apple", "banana"]);

    // Other lists keep their own order.
    await popup.getByRole("tab", { name: "All" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["banana", "Apple", "cherry", "dates"]);

    const reopened = await openPopup();

    await reopened.getByRole("tab", { name: "Errands" }).click();
    await expect.poll(async () => listedTexts(reopened)).toEqual(["dates", "cherry", "Apple", "banana"]);

    // Back to by hand, it's the order it was in.
    await reopened.getByRole("tab", { name: "Errands" }).click();
    await reopened.getByRole("menuitem", { name: "Sort by" }).click();
    await reopened.getByRole("menuitemradio", { name: "My order" }).click();
    await expect.poll(async () => listedTexts(reopened)).toEqual(["banana", "Apple", "cherry", "dates"]);
    await expect(reopened.getByRole("tab", { name: "Errands" })).not.toHaveAccessibleName(/Sorted/);
  });

  test("sorts by due date, soonest first, undated last", async ({ popup }) => {
    await addTodos(popup, "Someday", "Dentist tomorrow", "Rent today");

    await popup.getByRole("tab", { name: "All" }).click();
    await popup.getByRole("menuitem", { name: "Sort by" }).click();
    await popup.getByRole("menuitemradio", { name: "Due date" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Rent", "Dentist", "Someday"]);
  });

  test("sorts the done ones by when they were done, the most recent first", async ({ popup }) => {
    await addTodos(popup, "First", "Second", "Third");

    for (const text of ["Second", "First", "Third"]) {
      await row(popup, text).getByRole("checkbox").click();
      await expect(popup.getByRole("button", { name: /^Done · / })).toContainText(String(["Second", "First", "Third"].indexOf(text) + 1));
    }

    // By hand, the done ones keep their places.
    await expect.poll(async () => listedTexts(popup)).toEqual(["First", "Second", "Third"]);

    // The open tab, clicked again, opens its menu.
    await popup.getByRole("tab", { name: "All" }).click();
    await popup.getByRole("menuitem", { name: "Sort by" }).click();
    await popup.getByRole("menuitemradio", { name: "Recently done" }).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Third", "First", "Second"]);
    await expect(popup.getByRole("tab", { name: "All" })).toHaveAccessibleName(/Sorted: Recently done/);
  });
});

test.describe("lists put away", () => {
  test("hides a list's tab, keeping its to-dos in All, or archives it, to-dos and all, and brings them back", async ({ popup }) => {
    await addLists(popup, "Work", "Home");

    await addTodos(popup, "Mow the lawn");
    await popup.getByRole("tab", { name: "Work" }).click();
    await popup.getByLabel("New to-do").fill("Send the report");
    await popup.getByLabel("New to-do").press("Enter");

    const all = popup.getByRole("tab", { name: "All" });

    // Hidden while open: its tab goes, the view goes to All, where its to-dos still are. Undo brings it back.
    await popup.getByRole("tab", { name: "Work" }).click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Hide list" }).click();
    await expect(popup.getByRole("tab", { name: "Work" })).toHaveCount(0);
    await expect(all).toHaveAttribute("aria-selected", "true");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Mow the lawn", "Send the report"]);
    await popup.getByRole("button", { name: "Undo" }).click();
    await expect(popup.getByRole("tab", { name: "Work" })).toHaveAttribute("aria-selected", "true");

    // Archived: its to-dos leave All too, and can't be filed into it.
    await all.click();
    await popup.getByRole("tab", { name: "Home" }).click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Archive list" }).click();
    await expect(popup.getByText("Archived “Home”. Settings › Lists brings it back.")).toBeVisible();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Send the report"]);
    await row(popup, "Send the report").click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Move to list" }).hover();
    await expect(popup.getByRole("menuitemradio")).toHaveText(["Inbox", "Work"]);
    await popup.keyboard.press("Escape");
    await popup.keyboard.press("Escape");

    // Settings bring both back.
    await popup.getByRole("tab", { name: "Work" }).click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Hide list" }).click();
    await popup.getByRole("button", { name: "Settings" }).click();

    const settings = popup.getByRole("dialog", { name: "Settings" });

    // A crossed eye without a tab (archived too), and a way back out of the archive, each saying what it does.
    await expect(settings.getByRole("button", { name: "Show Work" }).locator("svg")).toHaveClass(/lucide-eye-off/);
    await expect(settings.getByRole("button", { name: "Show Home" })).toBeVisible();
    await expect(settings.getByRole("button", { name: "Archive Work" }).locator("svg")).toHaveClass(/lucide-archive(?!-)/);
    await expect(settings.getByRole("button", { name: "Unarchive Home" }).locator("svg")).toHaveClass(/lucide-archive-restore/);
    await settings.getByRole("button", { name: "Show Work" }).click();
    await settings.getByRole("button", { name: "Unarchive Home" }).click();
    await expect(settings.getByRole("button", { name: "Hide Work" }).locator("svg")).toHaveClass(/lucide-eye(?!-)/);
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("tab", { name: /Work|Home/ })).toHaveCount(2);
    await expect.poll(async () => listedTexts(popup)).toEqual(["Mow the lawn", "Send the report"]);
  });

  test("keeps a list on this device after asking, new to-dos too, and syncs it again", async ({ popup }) => {
    await addLists(popup, "Private");
    await addTodos(popup, "Diary");

    const tab = popup.getByRole("tab", { name: /Private/ });

    await tab.click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Keep on this device" }).click();
    await popup.getByRole("dialog").getByRole("button", { name: "Keep on this device" }).click();
    await expect(tab).toHaveAccessibleName(/Kept on this device/);
    await tab.hover();
    await expect(popup.locator("[data-slot=tooltip-content]")).toContainText("Kept on this device");
    await expect(row(popup, "Diary").locator("[data-chip=sync]")).toBeVisible();

    await popup.getByLabel("New to-do").fill("Dreams");
    await popup.getByLabel("New to-do").press("Enter");
    await expect(row(popup, "Dreams")).toHaveAccessibleName(/on this device only/);

    await tab.click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Sync this list" }).click();
    await expect(tab).not.toHaveAccessibleName(/Kept on this device/);
    await expect(popup.locator("[data-chip=sync]")).toHaveCount(0);
  });
});

test.describe("moving tabs", () => {
  test("drags a list's tab into place, or moves it with Alt+arrows, and All, Today and the Inbox stay first", async ({ popup, openPopup }) => {
    await addLists(popup, "One", "Two", "Three");

    const names = async (page = popup): Promise<Array<string>> => (await page.getByRole("tab").allTextContents()).map(text => text.trim());

    await expect.poll(names).toEqual(["All", "Today", "Inbox", "One", "Two", "Three"]);

    // Dragged past Three's middle.
    const one = (await popup.getByRole("tab", { name: "One" }).boundingBox())!;
    const three = (await popup.getByRole("tab", { name: "Three" }).boundingBox())!;

    await popup.mouse.move(one.x + one.width / 2, one.y + one.height / 2);
    await popup.mouse.down();
    await popup.mouse.move(three.x + three.width - 4, one.y + one.height / 2, { steps: 12 });
    await expect(popup.getByRole("tab", { name: "One" })).toHaveAttribute("data-dragging", "");
    await popup.mouse.up();
    await expect.poll(names).toEqual(["All", "Today", "Inbox", "Two", "Three", "One"]);
    // It was a drag, not a click: Three stays open, with no menu.
    await expect(popup.getByRole("tab", { name: "Three" })).toHaveAttribute("aria-selected", "true");
    await expect(popup.getByRole("menu")).toHaveCount(0);

    // Escape puts a dragged tab back.
    const two = (await popup.getByRole("tab", { name: "Two" }).boundingBox())!;

    await popup.mouse.move(two.x + 10, two.y + 10);
    await popup.mouse.down();
    await popup.mouse.move(two.x + 200, two.y + 10, { steps: 8 });
    await popup.keyboard.press("Escape");
    await popup.mouse.up();
    await expect.poll(names).toEqual(["All", "Today", "Inbox", "Two", "Three", "One"]);

    // With the keyboard, and said.
    await popup.getByRole("tab", { name: "Three" }).focus();
    await popup.keyboard.press("Alt+ArrowLeft");
    await expect.poll(names).toEqual(["All", "Today", "Inbox", "Three", "Two", "One"]);
    await expect(popup.getByRole("status").filter({ hasText: "Moved to place 1 of 3." })).toBeAttached();
    await expect(popup.getByRole("tab", { name: "Three" })).toBeFocused();
    await popup.keyboard.press("Alt+ArrowLeft");
    await expect.poll(names).toEqual(["All", "Today", "Inbox", "Three", "Two", "One"]);

    // The views that aren't lists don't move.
    await popup.getByRole("tab", { name: "Three" }).press("Home");
    await popup.keyboard.press("Alt+ArrowRight");
    await expect.poll(names).toEqual(["All", "Today", "Inbox", "Three", "Two", "One"]);

    // Kept.
    await expect.poll(async () => names(await openPopup())).toEqual(["All", "Today", "Inbox", "Three", "Two", "One"]);
  });
});

test.describe("tab tooltips", () => {
  test("say how much is left to do there", async ({ popup }) => {
    await addTodos(popup, "One", "Two");

    // The app's own tooltip, as on its icon buttons.
    const tooltip = async (name: string): Promise<string> => {
      await popup.mouse.move(0, 300);
      await popup.getByRole("tab", { name }).hover();

      const content = popup.locator("[data-slot=tooltip-content]").filter({ hasText: `${name} ·` });

      await expect(content).toBeVisible();

      return (await content.textContent())!.trim();
    };

    expect(await tooltip("Inbox")).toBe("Inbox · 2 to-dos left");
    await row(popup, "One").getByRole("checkbox").click();
    expect(await tooltip("Inbox")).toBe("Inbox · 1 to-do left");
    await row(popup, "Two").getByRole("checkbox").click();
    expect(await tooltip("Inbox")).toBe("Inbox · All done");
    expect(await tooltip("Today")).toBe("Today · Nothing here yet");
    await expect(popup.getByRole("tab", { name: "Inbox" })).not.toHaveAttribute("title");
  });
});

test.describe("duplicates", () => {
  test("says a to-do is already there as it's typed, and still adds it", async ({ popup }) => {
    await addTodos(popup, "Buy milk");
    await popup.getByRole("button", { name: "New list" }).click();
    await popup.keyboard.type("Errands");
    await popup.keyboard.press("Enter");

    const input = popup.getByLabel("New to-do");
    const notice = popup.locator("[data-duplicate]");

    await input.fill("buy  MILK");
    await expect(notice).toHaveText("Already in “Inbox”");
    // Its words alone.
    await expect(notice.locator("svg")).toHaveCount(0);
    await expect(popup.getByRole("status").filter({ hasText: "Already in “Inbox”" })).toBeAttached();

    await popup.getByRole("tab", { name: "All" }).click();
    await input.fill("Buy milk tomorrow");
    // What's added is "Buy milk", due tomorrow: the same to-do.
    await expect(notice).toHaveText("Already on this list");
    await input.fill("Buy bread");
    await expect(notice).toHaveCount(0);

    await input.fill("Buy milk");
    await input.press("Enter");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Buy milk", "Buy milk"]);
  });
});
