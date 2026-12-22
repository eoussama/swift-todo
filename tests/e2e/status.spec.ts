import type { Page } from "@playwright/test";

import { addTodos, choose, expect, holdSaves, listedTexts, row, settled, test } from "./fixtures";



/**
 * Adds a stage of one's own in the settings, and leaves them.
 *
 * @param page The popup.
 * @param status The status it's under: "todo", "doing" or "done".
 * @param name Its name.
 * @returns Once added.
 */
async function addStage(page: Page, status: string, name: string): Promise<void> {
  await page.getByRole("button", { name: "Settings" }).click();

  const field = page.locator(`[data-stages=${status}]`).getByPlaceholder("New stage");

  await field.fill(name);
  await field.press("Enter");
  await expect(page.locator(`[data-stages=${status}] li input`).last()).toHaveValue(name);
  await page.keyboard.press("Escape");
}

/**
 * Picks a status (or a stage) for a to-do from its menu.
 *
 * @param page The popup.
 * @param text The to-do's text.
 * @param choice The status or stage, as the menu names it.
 * @returns Once picked.
 */
async function pickStatus(page: Page, text: string, choice: string): Promise<void> {
  await row(page, text).hover();
  await row(page, text).getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /^Status/ }).click();
  await page.getByRole("menuitemradio", { name: choice, exact: true }).click();
}

const header = (page: Page, name: RegExp) => page.getByRole("button", { name });

test.describe("statuses", () => {
  test("splits the list into To do, In progress and Done, each folding away, with I for in progress", async ({ popup, openPopup }) => {
    await addTodos(popup, "Write notes", "Fix the bug", "Pay rent");

    // Only to-dos to do: no titles at all.
    await expect(header(popup, /^To do/)).toHaveCount(0);

    await row(popup, "Fix the bug").focus();
    await popup.keyboard.press("i");

    const fixing = row(popup, "Fix the bug");

    await expect(fixing).toHaveAccessibleName(/In progress/);
    await expect(fixing.getByRole("checkbox")).toHaveAttribute("aria-checked", "mixed");
    await expect(fixing.locator("[data-chip=status]")).toHaveText("In progress");
    await expect(header(popup, /^To do · 2$/)).toBeVisible();
    await expect(header(popup, /^In progress · 1$/)).toBeVisible();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Write notes", "Pay rent", "Fix the bug"]);

    await row(popup, "Pay rent").getByRole("checkbox").click();
    await expect(header(popup, /^Done · 1$/)).toBeVisible();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Write notes", "Fix the bug", "Pay rent"]);

    // Folded, and still folded next time.
    await header(popup, /^In progress/).click();
    await expect(header(popup, /^In progress/)).toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Write notes", "Pay rent"]);
    await header(popup, /^To do/).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Pay rent"]);

    const reopened = await openPopup();

    await expect(header(reopened, /^To do/)).toHaveAttribute("aria-expanded", "false");
    await expect(header(reopened, /^In progress/)).toHaveAttribute("aria-expanded", "false");
    await header(reopened, /^To do/).click();
    await header(reopened, /^In progress/).click();

    // Checked off from in progress, it's done; unchecked, it's to do again, at no stage.
    await row(reopened, "Fix the bug").getByRole("checkbox").click();
    await expect.poll(async () => listedTexts(reopened)).toEqual(["Write notes", "Fix the bug", "Pay rent"]);
    await expect(header(reopened, /^In progress/)).toHaveCount(0);
    await row(reopened, "Fix the bug").getByRole("checkbox").click();
    await expect(row(reopened, "Fix the bug").locator("[data-chip=status]")).toHaveCount(0);

    // I takes it back and forth.
    await row(reopened, "Write notes").focus();
    await reopened.keyboard.press("i");
    await expect(row(reopened, "Write notes").locator("[data-chip=status]")).toBeVisible();
    await reopened.keyboard.press("i");
    await expect(row(reopened, "Write notes").locator("[data-chip=status]")).toHaveCount(0);
  });

  test("leaves the focus alone as a status is saved while a section is dragged", async ({ popup }) => {
    await addTodos(popup, "Write notes", "Fix the bug", "Pay rent");
    await row(popup, "Fix the bug").focus();
    await popup.keyboard.press("i");
    await expect(header(popup, /^In progress/)).toBeVisible();

    const save = await holdSaves(popup);

    await row(popup, "Write notes").focus();
    await popup.keyboard.press("i");
    await settled(popup);

    const doing = (await header(popup, /^In progress/).boundingBox())!;

    await popup.mouse.move(doing.x + 80, doing.y + doing.height / 2);
    await popup.mouse.down();
    await popup.mouse.move(doing.x + 80, doing.y + doing.height / 2 - 12, { steps: 4 });
    await expect(popup.locator("[data-todo-row]:visible")).toHaveCount(0);
    await save();
    await expect(popup.locator("[data-section=doing] [data-todo-row]")).toHaveCount(2);
    await expect(popup.getByLabel("New to-do")).not.toBeFocused();
    await popup.mouse.up();
  });

  test("drags a section by its title into another order, all of them folded meanwhile, or moves it with Alt+arrows, kept", async ({ popup, openPopup }) => {
    await addTodos(popup, "Write notes", "Fix the bug", "Pay rent");
    await row(popup, "Fix the bug").focus();
    await popup.keyboard.press("i");
    await row(popup, "Pay rent").getByRole("checkbox").click();
    await expect(header(popup, /^Done · 1$/)).toBeVisible();
    // Folded before the drag, folded after it.
    await header(popup, /^Done/).click();
    await expect(header(popup, /^Done/)).toHaveAttribute("aria-expanded", "false");

    const titles = async (page = popup): Promise<Array<string>> => (await page.locator("[data-section] > div > button[aria-expanded]").allTextContents()).map(text => text.replace(/ · \d+$/, "").trim());

    await expect.poll(titles).toEqual(["To do", "In progress", "Done"]);

    // Past the middle of To do's title, In progress goes first. Meanwhile, every section is folded to its title.
    const doing = (await header(popup, /^In progress/).boundingBox())!;
    const x = doing.x + 80;

    await popup.mouse.move(x, doing.y + doing.height / 2);
    await popup.mouse.down();
    await popup.mouse.move(x, doing.y + doing.height / 2 - 12, { steps: 4 });
    await expect(popup.locator("[data-section=doing]")).toHaveCSS("transform", /matrix/);
    await expect(header(popup, /^To do/)).toHaveAttribute("aria-expanded", "false");
    await expect(popup.locator("[data-todo-row]:visible")).toHaveCount(0);

    const todo = (await header(popup, /^To do/).boundingBox())!;

    await popup.mouse.move(x, todo.y + 4, { steps: 8 });
    await popup.mouse.up();
    await expect.poll(titles).toEqual(["In progress", "To do", "Done"]);
    await expect(popup.locator("[aria-live]").filter({ hasText: "Moved to position 1 of 3." })).toBeAttached();
    // Open again as they were, and the drag wasn't a click that folded it.
    await expect(header(popup, /^In progress/)).toHaveAttribute("aria-expanded", "true");
    await expect(header(popup, /^To do/)).toHaveAttribute("aria-expanded", "true");
    await expect(header(popup, /^Done/)).toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => listedTexts(popup)).toEqual(["Fix the bug", "Write notes"]);

    // Escape puts it back.
    const done = (await header(popup, /^Done/).boundingBox())!;

    await popup.mouse.move(done.x + 80, done.y + done.height / 2);
    await popup.mouse.down();
    await popup.mouse.move(done.x + 80, done.y - 120, { steps: 8 });
    await popup.keyboard.press("Escape");
    await popup.mouse.up();
    await expect.poll(titles).toEqual(["In progress", "To do", "Done"]);
    await expect(header(popup, /^To do/)).toHaveAttribute("aria-expanded", "true");
    await expect(header(popup, /^Done/)).toHaveAttribute("aria-expanded", "false");

    // Put back with Escape and let go over its own title: that's no click that folds it.
    const todoTitle = (await header(popup, /^To do/).boundingBox())!;

    await popup.mouse.move(todoTitle.x + 80, todoTitle.y + 22);
    await popup.mouse.down();
    await popup.mouse.move(todoTitle.x + 80, todoTitle.y + 34, { steps: 4 });
    await expect(header(popup, /^To do/)).toHaveAttribute("aria-expanded", "false");
    await popup.keyboard.press("Escape");
    await expect(header(popup, /^To do/)).toHaveAttribute("aria-expanded", "true");
    await popup.mouse.move(todoTitle.x + 80, todoTitle.y + 22, { steps: 2 });
    await popup.mouse.up();
    await expect(header(popup, /^To do/)).toHaveAttribute("aria-expanded", "true");
    await expect.poll(titles).toEqual(["In progress", "To do", "Done"]);

    // With the keyboard, and said.
    await header(popup, /^Done/).focus();
    await popup.keyboard.press("Alt+ArrowUp");
    await expect.poll(titles).toEqual(["In progress", "Done", "To do"]);
    await expect(header(popup, /^Done/)).toBeFocused();
    await expect(popup.locator("[aria-live]").filter({ hasText: "Moved to position 2 of 3." })).toBeAttached();
    await popup.keyboard.press("Alt+ArrowDown");
    await popup.keyboard.press("Alt+ArrowDown");
    await expect.poll(titles).toEqual(["In progress", "To do", "Done"]);

    // The rows follow the sections, for the keyboard too.
    await header(popup, /^Done/).click();
    await expect.poll(async () => listedTexts(popup)).toEqual(["Fix the bug", "Write notes", "Pay rent"]);
    await row(popup, "Fix the bug").focus();
    await popup.keyboard.press("ArrowDown");
    await expect(row(popup, "Write notes")).toBeFocused();
    await popup.keyboard.press("ArrowDown");
    await expect(row(popup, "Pay rent")).toBeFocused();

    // Kept, for every device.
    await expect.poll(async () => titles(await openPopup())).toEqual(["In progress", "To do", "Done"]);
  });

  test("sets stages of one's own from the menu or the chip, and keeps a to-do's status when its stage goes", async ({ popup }) => {
    await addTodos(popup, "Ship the release");
    await addStage(popup, "doing", "Review");
    await addStage(popup, "done", "Shipped");

    await pickStatus(popup, "Ship the release", "Review");

    const task = row(popup, "Ship the release");
    const chip = task.locator("[data-chip=status]");

    await expect(chip).toHaveText("Review");
    await expect(header(popup, /^In progress · 1$/)).toBeVisible();

    // The chip opens the same choices.
    await chip.click();
    await expect(popup.getByRole("menuitemradio", { name: "Review", exact: true })).toHaveAttribute("aria-checked", "true");
    await popup.getByRole("menuitemradio", { name: "Shipped", exact: true }).click();
    await expect(header(popup, /^Done · 1$/)).toBeVisible();
    await expect(chip).toHaveText("Shipped");
    await expect(task.getByRole("checkbox")).toHaveAttribute("aria-checked", "true");

    // The full view says where it stands, and its form changes it.
    await task.locator("[data-chip=status]").click();
    await popup.getByRole("menuitemradio", { name: "Review", exact: true }).click();
    await task.focus();
    await popup.keyboard.press("v");

    const view = popup.getByRole("dialog", { name: "To-do" });

    await expect(view.locator("[data-view-status]")).toContainText("In progress · Review");
    await view.getByRole("button", { name: "Edit", exact: true }).click();
    await choose(view, "Status", "Done › Shipped");
    await view.getByRole("button", { name: "Save" }).click();
    await expect(view.locator("[data-view-status]")).toContainText("Done · Shipped");
    await popup.keyboard.press("Escape");

    // Its stage deleted, it stays done.
    await popup.getByRole("button", { name: "Settings" }).click();
    await popup.getByRole("button", { name: "Delete Shipped" }).click();
    await popup.keyboard.press("Escape");
    await expect(header(popup, /^Done · 1$/)).toBeVisible();
    await expect(task.locator("[data-chip=status]")).toHaveCount(0);
  });

  test("moves a repeating to-do to its next date when set to done, starting over as to do", async ({ popup }) => {
    await addTodos(popup, "Water the plants every day");
    await pickStatus(popup, "Water the plants", "In progress");
    await expect(header(popup, /^In progress · 1$/)).toBeVisible();

    await pickStatus(popup, "Water the plants", "Done");
    await expect(header(popup, /^In progress/)).toHaveCount(0);
    await expect(header(popup, /^Done/)).toHaveCount(0);
    await expect(row(popup, "Water the plants").locator("[data-chip=due]")).toContainText("Tomorrow");
  });
});
