import type { Locator } from "@playwright/test";

import AxeBuilder from "@axe-core/playwright";

import { addTodos, expect, row, rowAction, settled, test, typeTime } from "./fixtures";



// The app's own dropdowns, steppers, calendars and time fields, used from the keyboard as well as the mouse.
const WCAG = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

test.describe("the app's own controls", () => {
  test("steps a number with its buttons and arrows, within its range, and keeps only digits", async ({ popup }) => {
    await addTodos(popup, "Gym");
    await rowAction(row(popup, "Gym"), "Repeat…");

    const dialog = popup.getByRole("dialog", { name: "Repeat" });

    await dialog.getByText("Custom", { exact: true }).click();

    const every = dialog.getByRole("spinbutton", { name: "Every" });
    const fewer = dialog.getByRole("button", { name: "Fewer" });
    const more = dialog.getByRole("button", { name: "More" });

    // Custom starts at every 2; 1 is the floor.
    await expect(every).toHaveValue("2");
    await fewer.click();
    await expect(every).toHaveValue("1");
    await expect(fewer).toBeDisabled();
    await every.press("ArrowDown");
    await expect(every).toHaveValue("1");
    await more.click();
    await more.click();
    await expect(every).toHaveValue("3");
    await expect(every).toHaveAttribute("aria-valuenow", "3");

    await every.press("ArrowDown");
    await expect(every).toHaveValue("2");
    await every.press("ArrowUp");
    await every.press("ArrowUp");
    await expect(every).toHaveValue("4");

    // Letters are dropped and the length stops at the largest number's.
    await every.fill("a12345");
    await expect(every).toHaveValue("123");
    await every.fill("999");
    await expect(more).toBeDisabled();
    await every.press("ArrowUp");
    await expect(every).toHaveValue("999");

    // Nothing to save while the field is empty.
    await every.fill("");
    await expect(every).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();

    await every.fill("3");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(row(popup, "Gym")).toHaveAccessibleName(/repeats Every 3 days/);
  });

  test("opens a dropdown, picks with arrows or by typing, and gives focus back", async ({ popup }) => {
    await addTodos(popup, "Gym");
    await rowAction(row(popup, "Gym"), "Repeat…");

    const dialog = popup.getByRole("dialog", { name: "Repeat" });

    await dialog.getByText("Custom", { exact: true }).click();

    const unit = dialog.getByRole("combobox", { name: "Unit" });

    await unit.focus();
    await popup.keyboard.press("Enter");
    await expect(popup.getByRole("listbox")).toBeVisible();
    await expect(popup.getByRole("option", { name: "days" })).toHaveAttribute("aria-selected", "true");

    // Axe also checks the open list.
    await settled(popup);
    expect((await new AxeBuilder({ page: popup }).withTags(WCAG).analyze()).violations).toEqual([]);

    await popup.keyboard.press("ArrowDown");
    await popup.keyboard.press("Enter");
    await expect(popup.getByRole("listbox")).toBeHidden();
    await expect(unit).toHaveText("weeks");
    await expect(unit).toBeFocused();

    await popup.keyboard.press("ArrowDown");
    await expect(popup.getByRole("listbox")).toBeVisible();
    await popup.keyboard.type("h");
    await popup.keyboard.press("Enter");
    await expect(unit).toHaveText("hours");

    // Escape closes the list without changing it, and leaves the dialog open.
    await popup.keyboard.press("Enter");
    await popup.keyboard.press("ArrowDown");
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("listbox")).toBeHidden();
    await expect(unit).toHaveText("hours");
    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(row(popup, "Gym")).toHaveAccessibleName(/repeats Every 2 hours/);
  });

  test("moves through the calendar by month and with arrow keys, and steps a time with arrows", async ({ popup }) => {
    await addTodos(popup, "Book dentist");
    await rowAction(row(popup, "Book dentist"), "Schedule…");

    const dialog = popup.getByRole("dialog", { name: "Schedule" });
    const calendar = dialog.getByRole("application");
    const month = await calendar.getAttribute("aria-label");

    expect(month).toMatch(/^Date /);
    await dialog.getByRole("button", { name: "Next", exact: true }).click();
    await expect(calendar).not.toHaveAttribute("aria-label", month!);
    await dialog.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(calendar).toHaveAttribute("aria-label", month!);

    // Today starts selected; clicking it again keeps it, and → then Enter picks tomorrow.
    const today = dialog.locator("[data-calendar-day][data-today]");

    await today.click();
    await expect(dialog.locator("[role=gridcell][data-selected]")).toHaveCount(1);
    await popup.keyboard.press("ArrowRight");
    await popup.keyboard.press("Enter");
    await expect(today).not.toHaveAttribute("data-selected");

    await dialog.getByRole("switch", { name: "Add a time" }).click();

    const time = dialog.getByRole("group", { name: "Time" });

    await typeTime(time, "09:15");
    await time.getByRole("spinbutton").first().click();
    await popup.keyboard.press("ArrowUp");

    await settled(popup);
    expect((await new AxeBuilder({ page: popup }).withTags(WCAG).analyze()).violations).toEqual([]);

    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(row(popup, "Book dentist")).toHaveAccessibleName(/due Tomorrow 10:15\sAM/);
  });

  test("picks a date from the full view's calendar, which shows no issues while open", async ({ popup }) => {
    await addTodos(popup, "Renew passport");
    await rowAction(row(popup, "Renew passport"), "View in full");

    const view = popup.getByRole("dialog", { name: "To-do" });

    await view.getByRole("button", { name: "Edit" }).click();
    await view.getByRole("button", { name: /^Date: / }).click();

    const calendar = popup.getByRole("application", { name: /^Date / });

    await expect(calendar).toBeVisible();
    await settled(popup);
    expect((await new AxeBuilder({ page: popup }).withTags(WCAG).analyze()).violations).toEqual([]);

    await calendar.locator("[data-calendar-day][data-today]").focus();
    await popup.keyboard.press("ArrowRight");
    await popup.keyboard.press("Enter");
    await expect(calendar).toBeHidden();
    await view.getByRole("button", { name: "Save" }).click();
    await expect(view.getByText("Tomorrow", { exact: false })).toBeVisible();
  });
});

test.describe("row menus", () => {
  test("keeps one open at a time", async ({ popup }) => {
    await addTodos(popup, "Alpha", "Beta");

    const open = popup.locator("[data-slot=dropdown-menu-content][data-state=open]");

    await row(popup, "Alpha").hover();
    await row(popup, "Alpha").getByRole("button", { name: "More actions" }).click();
    await expect(open).toHaveCount(1);

    // Another row's menu (M on it) takes over, and keeps the focus.
    await row(popup, "Beta").evaluate(element => element.dispatchEvent(new KeyboardEvent("keydown", { key: "m", bubbles: true })));
    await expect(open).toHaveCount(1);
    await expect(row(popup, "Alpha").getByRole("button", { name: "More actions" })).toHaveAttribute("aria-expanded", "false");
    await expect(row(popup, "Beta").getByRole("button", { name: "More actions" })).toHaveAttribute("aria-expanded", "true");
    await expect(open.getByRole("menuitem", { name: "View in full" })).toBeFocused();

    // Closed, the focus goes back to its row.
    await popup.keyboard.press("Escape");
    await expect(open).toHaveCount(0);
    await expect(row(popup, "Beta")).toBeFocused();
  });
});

test.describe("menus from the pointer", () => {
  test("keep a menu whole in the popup, and light up what it's for", async ({ popup }) => {
    for (const name of ["Work", "Home", "Portfolio", "Swift TODO"]) {
      await popup.getByRole("button", { name: "New list" }).click();
      await popup.keyboard.type(name);
      await popup.keyboard.press("Enter");
    }

    await addTodos(popup, "Install from the store");

    const width = popup.viewportSize()!.width;
    const whole = async (menu: Locator): Promise<void> => {
      const box = (await menu.boundingBox())!;

      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    };

    // The last tab, right-clicked at its far end: the menu and its submenu stay in the popup.
    const tab = popup.getByRole("tab", { name: /Swift TODO/ });
    const end = (await tab.boundingBox())!;

    await popup.mouse.click(end.x + end.width - 4, end.y + 10, { button: "right" });
    await expect(popup.getByRole("menu")).toBeVisible();
    await whole(popup.getByRole("menu"));
    await expect(tab).toHaveAttribute("data-menu-target", "");
    await popup.getByRole("menuitem", { name: "Sort by" }).hover();
    await expect(popup.getByRole("menu")).toHaveCount(2);
    await whole(popup.getByRole("menu").last());
    await popup.keyboard.press("Escape");
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("menu")).toHaveCount(0);
    await expect(tab).not.toHaveAttribute("data-menu-target");

    // A to-do, right-clicked in its middle: lit up, its menus whole.
    const target = row(popup, "Install from the store");
    const middle = (await target.boundingBox())!;

    await popup.mouse.click(middle.x + middle.width / 2, middle.y + 20, { button: "right" });
    await expect(target).toHaveAttribute("data-menu-target", "");
    await popup.getByRole("menuitem", { name: "Move to list" }).hover();
    await expect(popup.getByRole("menu")).toHaveCount(2);
    await whole(popup.getByRole("menu").first());
    await whole(popup.getByRole("menu").last());
    await popup.keyboard.press("Escape");
    await popup.keyboard.press("Escape");
    await expect(target).not.toHaveAttribute("data-menu-target");
  });

  test("give the shortcuts' close button a tooltip, as every icon-only button has", async ({ popup }) => {
    await popup.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await popup.getByRole("dialog").getByRole("button", { name: "Close" }).hover();
    await expect(popup.locator("[data-slot=tooltip-content]", { hasText: "Close" })).toBeVisible();
  });

  test("open another row's or tab's menu on a right-click with one open, never the browser's", async ({ popup }) => {
    await addTodos(popup, "Alpha", "Beta");

    const menu = popup.locator("[data-slot=dropdown-menu-content][data-state=open]");
    // The page's right-clicks, and whether something kept the browser's menu away.
    const prevented = async (): Promise<Array<boolean>> => popup.evaluate(() => (window as unknown as { seen: Array<boolean> }).seen);

    await popup.evaluate(() => {
      const seen: Array<boolean> = [];

      (window as unknown as { seen: Array<boolean> }).seen = seen;
      window.addEventListener("contextmenu", event => setTimeout(() => event.isTrusted && seen.push(event.defaultPrevented)), true);
    });

    await popup.getByText("Alpha").click({ button: "right" });
    await expect(row(popup, "Alpha").getByRole("button", { name: "More actions" })).toHaveAttribute("aria-expanded", "true");

    // The page takes no pointer events while a menu is open, so the click goes by its place.
    const beta = (await popup.getByText("Beta").boundingBox())!;

    await popup.mouse.click(beta.x + beta.width / 2, beta.y + beta.height / 2, { button: "right" });
    await expect(row(popup, "Beta").getByRole("button", { name: "More actions" })).toHaveAttribute("aria-expanded", "true");
    await expect(row(popup, "Alpha").getByRole("button", { name: "More actions" })).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toHaveCount(1);
    expect(Math.abs((await menu.boundingBox())!.y - (beta.y + beta.height / 2))).toBeLessThan(40);

    // On to a tab's menu.
    const inbox = (await popup.getByRole("tab", { name: "Inbox" }).boundingBox())!;

    await popup.mouse.click(inbox.x + inbox.width / 2, inbox.y + inbox.height / 2, { button: "right" });
    await expect(popup.getByRole("menuitem", { name: "Erase all to-dos" })).toBeVisible();
    await expect(popup.getByRole("menu")).toHaveCount(1);
    expect(await prevented()).toEqual([true, true, true]);
  });

  test("close a tab's menu when the tab is clicked, without opening it again", async ({ popup }) => {
    await popup.getByRole("button", { name: "New list" }).click();
    await popup.keyboard.type("Home");
    await popup.keyboard.press("Enter");

    const tab = popup.getByRole("tab", { name: "Home" });

    await expect(tab).toHaveAttribute("aria-selected", "true");

    // Its right-click menu.
    await tab.click({ button: "right" });
    await expect(popup.getByRole("menu")).toBeVisible();
    await tab.click();
    await expect(popup.getByRole("menu")).toHaveCount(0);

    // Its menu from a click.
    await tab.click();
    await expect(popup.getByRole("menu")).toBeVisible();
    await popup.mouse.click(...await middle(tab));
    await expect(popup.getByRole("menu")).toHaveCount(0);
    await expect(tab).toHaveAttribute("aria-expanded", "false");

    // And a click with nothing open still opens it.
    await tab.click();
    await expect(popup.getByRole("menu")).toBeVisible();
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("menu")).toHaveCount(0);

    // Another tab, clicked with a right-click menu open, opens in that one click.
    await tab.click({ button: "right" });
    await expect(popup.getByRole("menu")).toBeVisible();
    await popup.getByRole("tab", { name: "Inbox" }).click();
    await expect(popup.getByRole("tab", { name: "Inbox" })).toHaveAttribute("aria-selected", "true");
    await expect(popup.getByRole("menu")).toHaveCount(0);
  });

  test("leave a right-click inside a submenu to it, the menus staying open", async ({ popup }) => {
    await addTodos(popup, "Alpha");
    await popup.getByText("Alpha").click({ button: "right" });
    await popup.getByRole("menuitem", { name: "Move to list" }).hover();

    const inbox = popup.getByRole("menuitemradio", { name: "Inbox" });

    await expect(inbox).toBeVisible();
    await inbox.click({ button: "right" });
    await expect(popup.getByRole("menu")).toHaveCount(2);
  });

  test("open a row's menu on right-click, close Move to list once left, and red erasing on tabs", async ({ popup }) => {
    await addTodos(popup, "Alpha", "Beta");

    const alpha = row(popup, "Alpha");
    const text = popup.getByText("Alpha");
    const box = (await text.boundingBox())!;

    // Right-click on the row: its menu, at the pointer.
    await text.click({ button: "right" });

    const menu = popup.locator("[data-slot=dropdown-menu-content][data-state=open]");

    await expect(menu).toHaveCount(1);
    await expect(alpha.getByRole("button", { name: "More actions" })).toHaveAttribute("aria-expanded", "true");
    expect(Math.abs((await menu.boundingBox())!.x - (box.x + box.width / 2))).toBeLessThan(40);

    // Move to list opens on hover, and closes once the pointer leaves it, even off the menu.
    const moveTo = popup.getByRole("menuitem", { name: "Move to list" });
    const sub = popup.locator("[data-slot=dropdown-menu-sub-content]");
    const item = (await moveTo.boundingBox())!;

    await moveTo.hover();
    await expect(sub).toBeVisible();
    await popup.mouse.move(item.x - 30, item.y + item.height / 2, { steps: 4 });
    await expect(sub).toBeHidden();
    await popup.keyboard.press("Escape");

    // The pin's tooltip names its key.
    await rowAction(alpha, "Pin to the top");
    await alpha.locator("[data-chip=pin]").hover();
    await expect(popup.locator("[data-slot=tooltip-content]", { hasText: "Unpin" }).locator("kbd")).toHaveText("P");

    // On a tab's menu, erasing is red like a row's Erase.
    await popup.getByRole("tab", { name: "Inbox" }).click({ button: "right" });
    await expect(popup.getByRole("menuitem", { name: "Erase all to-dos" })).toHaveClass(/text-destructive/);
    await expect(popup.getByRole("menuitem", { name: "Mark all as done" })).not.toHaveClass(/text-destructive/);
  });
});

// The middle of an element, for a click by its place on the page.
async function middle(target: Locator): Promise<[number, number]> {
  const box = (await target.boundingBox())!;

  return [box.x + box.width / 2, box.y + box.height / 2];
}
