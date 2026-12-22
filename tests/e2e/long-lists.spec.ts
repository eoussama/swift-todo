import { generateNKeysBetween } from "fractional-indexing";

import { expect, listedTexts, record, row, test } from "./fixtures";



const COUNT = 60;

// Two long lists, kept on the device: "Work 0" to "Work 59", and "Home 0" to "Home 59". The second of each is in
// progress, so it comes last, in the section under To do.
test.beforeEach(async ({ seed }) => {
  const positions = generateNKeysBetween(null, null, COUNT * 2);
  const local: Record<string, unknown> = {};

  for (const [i, name] of ["Work", "Home"].entries()) {
    for (let j = 0; j < COUNT; j++) {
      local[`t:${name.toLowerCase()}${String(j).padStart(6, "0")}`] = record(`${name} ${j}`, positions[i * COUNT + j]!, { l: name.toLowerCase(), k: 1, ...(j === 1 ? { g: "doing" } : {}) });
    }
  }

  await seed({ sync: { meta: { v: 1 }, lists: [{ i: "work", n: "Work" }, { i: "home", n: "Home" }] }, local });
});

test.describe("a long list", () => {
  test("shows its first rows with its tab, and the rest right after, in order", async ({ popup }) => {
    const rows = popup.locator("[data-todo-row]");

    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(rows).toHaveCount(COUNT);

    // As the tab lights up, only what fills the popup is there.
    const first = await popup.evaluate(async () => {
      const tab = document.querySelector<HTMLElement>("#tab-home")!;

      tab.click();

      while (tab.getAttribute("aria-selected") !== "true") {
        await Promise.resolve();
      }

      return [...document.querySelectorAll("[data-todo-row]")].map(element => element.getAttribute("aria-label")!.split(",")[0]);
    });

    expect(first.length).toBeGreaterThanOrEqual(10);
    expect(first.length).toBeLessThan(COUNT);
    expect(first.every(text => text!.startsWith("Home "))).toBe(true);

    await expect(rows).toHaveCount(COUNT);

    const texts = Array.from({ length: COUNT }, (_, i) => `Home ${i}`);

    expect(await listedTexts(popup)).toEqual([...texts.filter(text => text !== "Home 1"), "Home 1"]);
  });

  test("opens at its top, and End goes to its very last to-do even as it's still filling in", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await row(popup, "Work 59").scrollIntoViewIfNeeded();

    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(row(popup, "Home 0")).toBeInViewport();

    // Straight from the tab to the list's end, within the same moment.
    const focused = await popup.evaluate(async () => {
      const tab = document.querySelector<HTMLElement>("#tab-work")!;

      tab.click();

      while (tab.getAttribute("aria-selected") !== "true") {
        await Promise.resolve();
      }

      const top = document.querySelector<HTMLElement>("[data-todo-row]")!;

      top.focus();
      top.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));

      return document.activeElement!.getAttribute("aria-label");
    });

    expect(focused).toMatch(/^Work 1, not done, In progress,/);
  });

  test("builds only what an arrow key needs while it fills in", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);

    const state = await popup.evaluate(async () => {
      const tab = document.querySelector<HTMLElement>("#tab-home")!;

      tab.click();

      while (tab.getAttribute("aria-selected") !== "true") {
        await Promise.resolve();
      }

      const top = document.querySelector<HTMLElement>("[data-todo-row]")!;

      top.focus();
      top.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));

      return { focused: document.activeElement!.getAttribute("aria-label"), rows: document.querySelectorAll("[data-todo-row]").length };
    });

    expect(state.focused).toMatch(/^Home 2, /);
    expect(state.rows).toBeLessThan(COUNT);
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
  });

  test("fills in again as a section unfolds or a search is cleared", async ({ popup }) => {
    const rows = popup.locator("[data-todo-row]");
    const title = popup.getByRole("button", { name: /^To do/ });
    // How many rows there are at once after something, before the next step.
    const right = async (what: "unfold" | "clear") => popup.evaluate(async (action) => {
      const before = document.querySelectorAll("[data-todo-row]").length;

      if (action === "unfold") {
        document.querySelector<HTMLElement>("[data-section=todo] [aria-expanded]")!.click();
      }
      else {
        const input = document.querySelector<HTMLInputElement>("[role=searchbox], input[type=search]")!;

        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }

      while (document.querySelectorAll("[data-todo-row]").length === before) {
        await Promise.resolve();
      }

      return document.querySelectorAll("[data-todo-row]").length;
    }, what);

    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(rows).toHaveCount(COUNT);
    await title.click();
    await expect(rows).toHaveCount(1);
    expect(await right("unfold")).toBeLessThan(COUNT);
    await expect(rows).toHaveCount(COUNT);

    await popup.getByRole("button", { name: "Search to-dos" }).click();
    await popup.getByRole("searchbox", { name: "Search to-dos" }).fill("Work 59");
    await expect(rows).toHaveCount(1);
    expect(await right("clear")).toBeLessThan(COUNT);
    await expect(rows).toHaveCount(COUNT);
  });
});

test.describe("a row's menus and tooltips", () => {
  test("are built once it's pointed at or focused", async ({ popup }) => {
    const first = row(popup, "Work 0");
    const second = row(popup, "Work 2");
    const tipped = "[data-tooltip-trigger]";

    await expect(first.getByRole("button", { name: "More actions" })).toBeAttached();
    await expect(first.locator(tipped)).toHaveCount(0);
    await first.hover();
    await expect(first.locator(tipped)).not.toHaveCount(0);

    await expect(second.locator(tipped)).toHaveCount(0);
    await second.focus();
    await expect(second.locator(tipped)).not.toHaveCount(0);
  });

  test("show for a pointer that lands straight on them", async ({ popup }) => {
    const box = (await row(popup, "Work 3").boundingBox())!;

    await popup.mouse.move(box.x + box.width - 30, box.y + 20);
    await expect(row(popup, "Work 3").getByRole("button", { name: "View in full" })).toBeVisible();

    await row(popup, "Work 1").locator("[data-chip=status]").hover();
    await expect(popup.locator("[data-slot=tooltip-content]", { hasText: "Change its status" })).toBeVisible();
  });
});

test.describe("on a touch screen", () => {
  test.use({ contextOptions: { hasTouch: true } });

  test("a tap opens a row's menu, and its status menu at its chip", async ({ popup }) => {
    const line = row(popup, "Work 0");

    await line.getByRole("button", { name: "More actions" }).tap({ force: true });
    await expect(popup.getByRole("menuitem", { name: "View in full" })).toBeVisible();
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("menu")).toHaveCount(0);
    await expect(line).toBeFocused();

    const chip = row(popup, "Work 1").locator("[data-chip=status]");

    await chip.tap();

    const menu = popup.getByRole("menu");

    await expect(menu).toBeVisible();

    const [at, near] = [(await menu.boundingBox())!, (await chip.boundingBox())!];

    expect(Math.abs(at.x - near.x)).toBeLessThan(40);
    expect(Math.min(Math.abs(at.y - near.y - near.height), Math.abs(at.y + at.height - near.y))).toBeLessThan(20);
  });
});
