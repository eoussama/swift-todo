import type { Page } from "@playwright/test";

import { generateNKeysBetween } from "fractional-indexing";

import { dragRow, expect, listedTexts, record, row, settled, test } from "./fixtures";



const COUNT = 60;

/**
 * Holds a list at its first rows: the next steps don't come until let go.
 *
 * @param page The popup.
 * @returns Lets the next one come, or all of them.
 */
async function hold(page: Page): Promise<{ next: () => Promise<void>; letGo: () => Promise<void> }> {
  await page.evaluate(() => {
    const scope = globalThis as unknown as { next: () => void; letGo: () => void };
    const wait = globalThis.setTimeout;
    const held: Array<() => void> = [];

    // The breath between two steps.
    globalThis.setTimeout = ((step: () => void, ms?: number) => (ms === 16 ? held.push(step) : wait(step, ms))) as typeof setTimeout;

    scope.next = () => held.splice(0).forEach(step => step());
    scope.letGo = () => {
      globalThis.setTimeout = wait;
      scope.next();
    };
  });

  return {
    next: async () => page.evaluate(() => (globalThis as unknown as { next: () => void }).next()),
    letGo: async () => page.evaluate(() => (globalThis as unknown as { letGo: () => void }).letGo()),
  };
}

/**
 * Opens a list from its tab, and maybe presses a key on its first row, all within the moment it opens.
 *
 * @param page The popup.
 * @param list The list.
 * @param key The key.
 * @returns The names of the row with the focus, and of all those there are by then.
 */
async function openAtOnce(page: Page, list: "work" | "home", key?: string): Promise<{ focused: string | null; rows: Array<string> }> {
  return page.evaluate(async ([id, pressed]) => {
    const tab = document.querySelector<HTMLElement>(`#tab-${id}`)!;

    tab.click();

    while (tab.getAttribute("aria-selected") !== "true") {
      await Promise.resolve();
    }

    if (pressed !== undefined) {
      const top = document.querySelector<HTMLElement>("[data-todo-row]")!;

      top.focus();
      top.dispatchEvent(new KeyboardEvent("keydown", { key: pressed, bubbles: true, cancelable: true }));
    }

    return {
      focused: document.activeElement!.getAttribute("aria-label"),
      rows: [...document.querySelectorAll("[data-todo-row]")].map(element => element.getAttribute("aria-label")!),
    };
  }, [list, key] as const);
}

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
    const { rows: first } = await openAtOnce(popup, "home");

    expect(first.length).toBeGreaterThanOrEqual(10);
    expect(first.length).toBeLessThan(COUNT);
    expect(first.every(label => label.startsWith("Home "))).toBe(true);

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
    const { focused } = await openAtOnce(popup, "work", "End");

    expect(focused).toMatch(/^Work 1, not done, In progress,/);
  });

  test("builds only what an arrow key needs while it fills in", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);

    const state = await openAtOnce(popup, "home", "ArrowDown");

    expect(state.focused).toMatch(/^Home 2, /);
    expect(state.rows.length).toBeLessThan(COUNT);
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

  test("keeps the rows already there as a section above them unfolds", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);

    const title = popup.getByRole("button", { name: /^To do/ });
    // In progress, under To do.
    const under = await row(popup, "Work 1").elementHandle();

    await title.click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(1);

    const { letGo } = await hold(popup);

    await title.click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(13);
    expect(await under!.evaluate(element => element.isConnected)).toBe(true);
    await letGo();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    expect(await under!.evaluate(element => element.isConnected)).toBe(true);
  });

  test("opens an edit left far down it with the popup, before the rest fills in", async ({ popup, openPopup, context }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await row(popup, "Work 50").getByText("Work 50").click();
    await popup.getByLabel("Edit to-do").pressSequentially(" and more");
    await popup.close();

    // Held at its first rows.
    await context.addInitScript(() => {
      const wait = globalThis.setTimeout;

      globalThis.setTimeout = ((step: () => void, ms?: number) => (ms === 16 ? 0 : wait(step, ms))) as typeof setTimeout;
    });

    const next = await openPopup({ restored: true });
    const editor = next.getByLabel("Edit to-do");

    await expect(editor).toHaveValue("Work 50 and more");
    await expect(editor).toBeFocused();
    await expect(editor).toBeInViewport();
    // Everything above it is there already, so nothing pushes it away.
    expect((await listedTexts(next)).slice(0, 3)).toEqual(["Work 0", "Work 2", "Work 3"]);
    expect(await next.locator("[data-todo-row]").count()).toBe(50);
  });

  test("opens at the to-do whose dialog was left open with the popup, in All too", async ({ popup, openPopup }) => {
    await popup.getByRole("tab", { name: "All" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT * 2);
    await row(popup, "Home 20").focus();
    await popup.keyboard.press("v");
    await expect(popup.getByRole("dialog")).toBeVisible();
    await popup.close();

    const next = await openPopup({ restored: true });

    await expect(next.getByRole("dialog")).toBeVisible();
    await next.keyboard.press("Escape");
    await expect(next.getByRole("dialog")).toHaveCount(0);
    await expect(row(next, "Home 20")).toBeInViewport();
    await expect(row(next, "Home 20")).toHaveAttribute("tabindex", "0");
  });

  test("keeps an edit going when its list goes away elsewhere, and All opens instead", async ({ popup, seed }) => {
    await popup.getByRole("tab", { name: "Home" }).click();
    await row(popup, "Home 50").getByText("Home 50").click();
    await popup.getByLabel("Edit to-do").pressSequentially(" and");
    await hold(popup);

    await seed({ sync: { lists: [{ i: "work", n: "Work" }] } });
    await expect(popup.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
    await expect(row(popup, "Work 0")).toBeAttached();
    await expect(popup.getByLabel("Edit to-do")).toBeFocused();
    await expect(popup.getByLabel("Edit to-do")).toBeInViewport();
    await popup.keyboard.type(" more");
    await expect(popup.getByLabel("Edit to-do")).toHaveValue("Home 50 and more");
  });

  test("keeps the focus on a to-do, in view, when another list with it opens", async ({ popup, seed }) => {
    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await row(popup, "Home 40").focus();

    const { letGo } = await hold(popup);

    await seed({ sync: { lists: [{ i: "work", n: "Work" }] } });
    await expect(row(popup, "Work 0")).toBeAttached();
    await expect(row(popup, "Home 40")).toBeFocused();
    await expect(row(popup, "Home 40")).toBeInViewport();
    await letGo();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT * 2);
    await expect(row(popup, "Home 40")).toBeInViewport();
    await popup.keyboard.press("ArrowDown");
    await expect(row(popup, "Home 41")).toBeFocused();
  });

  test("keeps the to-do whose tag is clicked in view as the rest with that tag fills in", async ({ popup, seed }) => {
    const positions = generateNKeysBetween("b30", null, COUNT);

    await seed({ sync: Object.fromEntries(positions.map((position, i) => [`t:tagged${String(i).padStart(4, "0")}`, record(`Tagged ${i} #all${i % 20 === 19 ? " #few" : ""}`, position, { l: "work", k: 1 })])) });
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT * 2);
    await row(popup, "Tagged 19 #all #few").getByRole("button", { name: "Show only #few" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(3);

    await row(popup, "Tagged 59 #all #few").getByRole("button", { name: "Show only #all" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await settled(popup);
    await expect(row(popup, "Tagged 59 #all #few")).toBeInViewport();
  });

  test("gives the focus back from a to-do's dialog when another list with it opened meanwhile", async ({ popup, seed }) => {
    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await row(popup, "Home 40").focus();
    await popup.keyboard.press("v");
    await expect(popup.getByRole("dialog")).toBeVisible();
    await hold(popup);

    await seed({ sync: { lists: [{ i: "work", n: "Work" }] } });
    await expect(row(popup, "Work 0")).toBeAttached();
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("dialog")).toHaveCount(0);
    await expect(row(popup, "Home 40")).toBeFocused();
    await expect(row(popup, "Home 40")).toBeInViewport();
  });

  test("drags a row with others still to come above it, from where it is", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await popup.getByRole("button", { name: "Search to-dos" }).click();

    const search = popup.getByRole("searchbox", { name: "Search to-dos" });

    await search.fill("Work 50");
    await expect(popup.locator("[data-todo-row]")).toHaveCount(1);
    await hold(popup);
    await search.fill("");
    await expect(popup.locator("[data-todo-row]")).toHaveCount(13);

    const line = row(popup, "Work 50");

    // Slid down to its place first: only then does hovering scroll to it.
    await settled(popup);
    await line.hover();

    const top = (await line.boundingBox())!.y;

    // Up, past the two above it.
    await dragRow(line, -100, {
      pressed: async () => {
        await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
        expect(Math.abs((await line.boundingBox())!.y - top)).toBeLessThan(1);
      },
    });
    await expect.poll(async () => (await listedTexts(popup)).slice(45, 50)).toEqual(["Work 46", "Work 47", "Work 50", "Work 48", "Work 49"]);
  });

  // In the section it's dragged in, before it moves, or in the one under it.
  for (const [moment, stage, title, count] of [["pressed", {}, /^To do/, "79"], ["pressed", { g: "doing" }, /^In progress/, "21"], ["moved", { g: "doing" }, /^In progress/, "21"]] as const) {
    test(`keeps a drag going as many to-dos come in from elsewhere, its row ${moment}: ${count}`, async ({ popup, seed }) => {
      await popup.getByRole("tab", { name: "Work" }).click();
      await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
      await hold(popup);

      const more = Object.fromEntries(generateNKeysBetween("b20", null, 20).map((position, i) => [`t:more${String(i).padStart(6, "0")}`, record(`More ${i}`, position, { l: "work", ...stage })]));

      await dragRow(row(popup, "Work 0"), row(popup, "Work 3"), {
        // Still all there once it moves.
        moved: async () => expect(popup.getByRole("button", { name: title })).toContainText(count),
        [moment]: async () => {
          await seed({ sync: more });
          await expect(popup.getByRole("button", { name: title })).toContainText(count);
        },
      });
      await expect.poll(async () => (await listedTexts(popup)).slice(0, 4)).toEqual(["Work 2", "Work 3", "Work 0", "Work 4"]);
      await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT + 20);
    });
  }

  test("keeps a row dragged where it is when its list goes away elsewhere, and All opens instead", async ({ popup, seed }) => {
    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    // Clear of the edges, where the drag library scrolls the list by itself.
    await row(popup, "Home 41").evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await settled(popup);

    const home = popup.getByRole("tab", { name: "Home" });

    await dragRow(row(popup, "Home 40"), row(popup, "Home 42"), {
      moved: async () => {
        await seed({ sync: { lists: [{ i: "work", n: "Work" }] } });
        await expect(home).toHaveCount(0);
      },
    });
    await expect.poll(async () => (await listedTexts(popup)).filter(text => /^Home (?:39|4[0-4])$/.test(text))).toEqual(["Home 39", "Home 41", "Home 42", "Home 40", "Home 43", "Home 44"]);
  });

  test("builds nothing more for a right click on a handle", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await hold(popup);
    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(12);

    const handle = row(popup, "Home 2").getByLabel("Drag to reorder");

    // On a Mac, with Ctrl too.
    await popup.evaluate(() => Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }));
    await handle.click({ modifiers: ["Control"] });
    await expect(popup.locator("[data-todo-row]")).toHaveCount(12);
    await handle.click({ button: "right" });
    await expect(popup.getByRole("menu")).toBeVisible();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(12);
  });

  test("still opens at once after a handle was let go of where the popup can't tell", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await row(popup, "Work 2").getByLabel("Drag to reorder").hover();
    await popup.mouse.down();
    await popup.evaluate(() => addEventListener("pointerup", event => event.stopImmediatePropagation(), { capture: true, once: true }));
    await popup.mouse.up();
    await popup.mouse.move(150, 200);

    const { rows } = await openAtOnce(popup, "home");

    expect(rows.length).toBeLessThan(COUNT);
  });

  test("keeps the row with the focus as a to-do comes in above it, the rest still filling in", async ({ popup, seed }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);

    const { next, letGo } = await hold(popup);

    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(12);
    await next();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(24);

    // The last one there.
    await row(popup, "Home 24").focus();
    await seed({ sync: { "t:first0000": record("First", generateNKeysBetween(null, "a0", 1)[0]!, { l: "home" }) } });
    await expect(popup.getByRole("button", { name: /^To do/ })).toContainText("60");
    await expect(row(popup, "Home 24")).toBeFocused();
    await letGo();
    await expect(row(popup, "First")).toBeAttached();
    await expect(row(popup, "Home 24")).toBeFocused();
  });

  test("shows what a search finds at once, the rest still filling in", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await popup.getByRole("button", { name: "Search to-dos" }).click();
    await hold(popup);
    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(12);
    await popup.getByRole("searchbox", { name: "Search to-dos" }).fill("Home 50");
    await expect(row(popup, "Home 50")).toBeVisible();
  });

  test("lets Tab into the to-dos while they still fill in, wherever it was before", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await row(popup, "Work 40").focus();
    await popup.getByRole("button", { name: "Search to-dos" }).click();

    const search = popup.getByRole("searchbox", { name: "Search to-dos" });
    const stop = popup.locator("[data-todo-row][tabindex=\"0\"]");

    await search.fill("Work 50");
    await expect(popup.locator("[data-todo-row]")).toHaveCount(1);

    const { letGo } = await hold(popup);

    await search.fill("");
    await expect(popup.locator("[data-todo-row]")).toHaveCount(13);
    await expect(stop).toHaveAccessibleName(/^Work 0/);
    await letGo();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await expect(stop).toHaveAccessibleName(/^Work 40/);
  });

  test("drags a row while the rest still fills in", async ({ popup }) => {
    await popup.getByRole("tab", { name: "Work" }).click();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
    await hold(popup);
    await popup.getByRole("tab", { name: "Home" }).click();
    await expect(row(popup, "Home 0")).toBeVisible();
    await expect(popup.locator("[data-todo-row]")).toHaveCount(12);

    await dragRow(row(popup, "Home 0"), row(popup, "Home 3"));
    await expect.poll(async () => (await listedTexts(popup)).slice(0, 4)).toEqual(["Home 2", "Home 3", "Home 0", "Home 4"]);
    await expect(popup.locator("[data-todo-row]")).toHaveCount(COUNT);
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

  test("open at the first tap of a pen that doesn't hover", async ({ popup, context }) => {
    const chip = row(popup, "Work 1").locator("[data-chip=status]");

    await chip.scrollIntoViewIfNeeded();

    const box = (await chip.boundingBox())!;
    const cdp = await context.newCDPSession(popup);
    const pen = { x: box.x + box.width / 2, y: box.y + box.height / 2, button: "left", clickCount: 1, pointerType: "pen" } as const;

    // Straight down on it: it comes to the row and presses at once.
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", buttons: 1, ...pen });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...pen });
    await expect(popup.getByRole("menuitemradio", { name: "In progress" })).toBeVisible();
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

    // Closed, it gives the focus back.
    await popup.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(chip).toBeFocused();
  });

  test("a chip that was tapped keeps the focus as a mouse comes over its row", async ({ popup }) => {
    await popup.getByLabel("New to-do").fill("Water the plants tomorrow");
    await popup.keyboard.press("Enter");

    const line = row(popup, "Water the plants");
    const chip = line.locator("[data-chip=due]");

    await chip.tap();
    await expect(popup.getByRole("dialog")).toBeVisible();
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("dialog")).toHaveCount(0);
    await expect(chip).toBeFocused();
    await expect(line.locator("[data-tooltip-trigger]")).toHaveCount(0);

    // Cut off at the bottom but for its first pixels, it isn't scrolled to either.
    await popup.mouse.move(5, 5);
    await settled(popup);

    const list = popup.locator(".overflow-y-auto", { has: line });
    const { x, y, height } = (await list.boundingBox())!;
    const bottom = y + height;

    await list.evaluate((element, by) => element.scrollBy({ top: by, behavior: "instant" }), (await line.boundingBox())!.y - bottom + 8);

    const scrolled = await list.evaluate(element => element.scrollTop);

    await popup.mouse.move(x + 60, bottom - 4);
    await expect(line.locator("[data-tooltip-trigger]")).not.toHaveCount(0);
    await expect(chip).toBeFocused();
    expect(await list.evaluate(element => element.scrollTop)).toBe(scrolled);
  });

  test("a tap makes room on the line for the buttons it shows", async ({ popup }) => {
    const text = "Pick up the dry cleaning, then call the plumber about the kitchen sink, and book a table";

    await popup.getByLabel("New to-do").fill(`${text} tomorrow`);
    await popup.keyboard.press("Enter");

    const line = row(popup, text);

    await line.locator("[data-chip=due]").tap();
    await expect(popup.getByRole("dialog")).toBeVisible();
    await popup.keyboard.press("Escape");
    await expect(popup.getByRole("dialog")).toHaveCount(0);

    const more = line.getByRole("button", { name: "More actions" });

    await expect(more).toBeVisible();
    await expect.poll(async () => {
      const arrow = (await line.locator("[data-chip=more]").boundingBox())!;

      return arrow.x + arrow.width <= (await more.boundingBox())!.x;
    }).toBe(true);
  });
});
