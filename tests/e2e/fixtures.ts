import type { BrowserContext, Locator, Page, Worker } from "@playwright/test";

import { resolve } from "node:path";

import { test as base, chromium, expect } from "@playwright/test";



const EXTENSION_PATH = resolve(import.meta.dirname, "../../.output/chrome-mv3");

type TStorage = Record<string, unknown>;

// The part of the extension API used inside `worker.evaluate` callbacks, which run in the service worker.
declare const chrome: {
  storage: Record<"sync" | "local", {
    get: (keys: null) => Promise<TStorage>;
    set: (items: TStorage) => Promise<void>;
  }>;
};

type TFixtures = {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  /**
   * Opens a new popup page, as if the toolbar icon was clicked. It's ready once the input has the
   * focus, unless something kept from last time (a dialog, an edit) is expected to take it.
   */
  openPopup: (options?: { restored?: boolean }) => Promise<Page>;
  popup: Page;
  /** Reads a storage area through the extension's service worker. */
  storage: (area: "sync" | "local") => Promise<TStorage>;
  /** Writes to storage areas, before the popup opens or as if from another device. */
  seed: (data: { sync?: TStorage; local?: TStorage }) => Promise<void>;
};

export const test = base.extend<TFixtures>({
  // A fresh browser profile per test, with the built extension loaded.
  // The showcase screenshots set a device scale factor for sharper images, and reduced motion.
  context: async ({ deviceScaleFactor, contextOptions, locale, timezoneId }, use) => {
    const context = await chromium.launchPersistentContext("", {
      ...contextOptions,
      channel: "chromium",
      deviceScaleFactor,
      locale,
      timezoneId,
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });

    await use(context);
    await context.close();
  },

  worker: async ({ context, timezoneId }, use) => {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");

    if (timezoneId !== undefined) {
      await pinWorkerZone(context, timezoneId);
    }

    await use(worker);
  },

  extensionId: async ({ worker }, use) => {
    await use(new URL(worker.url()).host);
  },

  openPopup: async ({ context, extensionId }, use) => {
    const errors: Array<string> = [];

    await use(async ({ restored = false } = {}) => {
      const page = await context.newPage();

      page.on("pageerror", error => errors.push(error.message));
      // The popup's real size (App.svelte).
      await page.setViewportSize({ width: 380, height: 560 });
      await page.goto(`chrome-extension://${extensionId}/popup.html`);
      await (restored ? expect(page.getByLabel("New to-do")).toBeAttached() : expect(page.getByLabel("New to-do")).toBeFocused());

      return page;
    });

    expect(errors, "uncaught errors in the popup").toEqual([]);
  },

  popup: async ({ openPopup }, use) => {
    await use(await openPopup());
  },

  storage: async ({ worker }, use) => {
    await use(async area => worker.evaluate(async name => chrome.storage[name].get(null), area));
  },

  seed: async ({ worker }, use) => {
    await use(async ({ sync = {}, local = {} }) => {
      await worker.evaluate(async ([syncItems, localItems]) => {
        await chrome.storage.sync.set(syncItems);
        await chrome.storage.local.set(localItems);
      }, [sync, local] as const);
    });
  },
});

export { expect };

/**
 * Puts the extension's service worker in the same time zone as its pages.
 * Playwright's `timezoneId` reaches pages only, and on Windows the browser
 * ignores `TZ`, so the worker (which works out "today" for the badge and
 * reminders) is set through the DevTools protocol instead. The override holds
 * while the session is attached, so a blank tab keeps it for the whole test.
 *
 * @param context The browser context.
 * @param timezoneId The zone, like "Asia/Kolkata".
 * @returns Once the worker reports that zone.
 */
async function pinWorkerZone(context: BrowserContext, timezoneId: string): Promise<void> {
  const anchor = await context.newPage();
  const cdp = await context.newCDPSession(anchor);
  const { targetInfos } = await cdp.send("Target.getTargets");
  const worker = targetInfos.find(target => target.type === "service_worker");
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: worker!.targetId, flatten: false });

  await cdp.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id: 1, method: "Emulation.setTimezoneOverride", params: { timezoneId } }) });
  // Zones go by more than one name ("Asia/Calcutta"), so compare the local time they give.
  const local = (zone?: string): string => new Date(0).toLocaleString("en-US", { timeZone: zone });

  await expect.poll(async () => context.serviceWorkers()[0]!.evaluate(() => new Date(0).toLocaleString("en-US"))).toBe(local(timezoneId));
}

/**
 * Lists the to-do texts shown in the popup, in order.
 *
 * @param page The popup.
 * @returns The texts.
 */
export async function listedTexts(page: Page): Promise<Array<string>> {
  const texts = await page.locator("[data-todo-row] .pencil-strike").allTextContents();

  return texts.map(text => text.trim());
}

/**
 * Waits for transitions and one-off animations to finish, so a check sees the
 * final colors rather than a fade halfway through. Endless ones (the timer's)
 * are left running.
 *
 * @param page The popup.
 * @returns Once they're done.
 */
export async function settled(page: Page): Promise<void> {
  await page.evaluate(async () => Promise.all(document.getAnimations()
    .filter(animation => animation.effect?.getComputedTiming().endTime !== Infinity)
    .map(async animation => animation.finished.catch(() => undefined))));
}

/**
 * A to-do as storage keeps it, to seed.
 *
 * @param text Its text.
 * @param position Its place among the others.
 * @param extra Its other fields, or another value for these.
 * @returns The record, for a `t:<id>` key.
 */
export function record(text: string, position: string, extra: object = {}): object {
  const now = Date.now();

  return { t: text, d: 0, p: position, c: now, u: now, ...extra };
}

/**
 * Creates lists from the tabs' "New list" button.
 *
 * A list opens once it's saved. Until then the tab before it is still the open one: a to-do added
 * goes there, and a click on that tab opens its menu. So each is waited for.
 *
 * @param page The popup.
 * @param names The lists' names, in order.
 * @returns Once the last one is open.
 */
export async function addLists(page: Page, ...names: Array<string>): Promise<void> {
  for (const name of names) {
    await page.getByRole("button", { name: "New list" }).click();
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
  }
}

/**
 * Adds to-dos through the input.
 *
 * @param page The popup.
 * @param texts The to-dos to add, in order.
 * @returns Once the last one shows up.
 */
export async function addTodos(page: Page, ...texts: Array<string>): Promise<void> {
  const input = page.getByLabel("New to-do");

  for (const text of texts) {
    await input.fill(text);
    await input.press("Enter");
    await expect(input).toHaveValue("");
  }

  await expect(page.locator("[data-todo-row]")).toHaveCount(texts.length);
}

/**
 * Finds a to-do row by its text.
 *
 * @param page The popup.
 * @param text The to-do text.
 * @returns The row locator.
 */
export function row(page: Page, text: string) {
  return page.getByRole("group", { name: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`) });
}

/**
 * Moves the pointer near a row's end, where View, Edit (and Show, for hidden text) appear.
 *
 * @param target The row, from {@link row} or a role locator.
 * @returns Once there.
 */
export async function hoverEnd(target: ReturnType<typeof row>): Promise<void> {
  // While a menu closes, the page takes no pointer events, and a single move would be lost: hovering waits for it.
  await target.hover();

  const box = (await target.boundingBox())!;

  await target.page().mouse.move(box.x + box.width - 60, box.y + 20);
}

/**
 * Runs an action from a row's "More actions" menu.
 *
 * @param target The row, from {@link row} or a role locator.
 * @param action The menu item's name.
 * @returns Once clicked.
 */
export async function rowAction(target: ReturnType<typeof row>, action: string | RegExp): Promise<void> {
  const page = target.page();

  await target.hover();
  await target.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

/**
 * Picks a date in a date button's calendar (the app's own, not the browser's).
 *
 * @param scope Where the date button is, like a dialog.
 * @param label The button's label, like "Date".
 * @param date The date as `YYYY-MM-DD`.
 * @returns Once picked.
 */
export async function pickDate(scope: Locator, label: string, date: string): Promise<void> {
  const page = scope.page();

  await scope.getByRole("button", { name: new RegExp(`^${label}: `) }).click();

  const day = page.locator(`[data-value="${date}"]:not([data-outside-month]) [data-bits-day]`);

  for (let month = 0; month < 13 && !(await day.isVisible()); month++) {
    await page.getByRole("button", { name: "Next" }).click();
  }

  await day.click();
}

/**
 * Types a time into a time field, segment by segment, in the 12-hour format the tests run in.
 *
 * @param field The field's group, from `getByRole("group", { name })`.
 * @param time The time as `HH:MM`.
 * @returns Once typed.
 */
export async function typeTime(field: Locator, time: string): Promise<void> {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const keyboard = field.page().keyboard;

  await field.getByRole("spinbutton").first().click();
  await keyboard.type(String(hours % 12 === 0 ? 12 : hours % 12).padStart(2, "0"));
  await keyboard.type(String(minutes).padStart(2, "0"));
  await keyboard.type(hours < 12 ? "A" : "P");
}

/**
 * Chooses an option in a dropdown (the app's own, not the browser's).
 *
 * @param scope Where the dropdown is.
 * @param label The dropdown's label.
 * @param option The option's text.
 * @returns Once chosen.
 */
export async function choose(scope: Locator, label: string, option: string): Promise<void> {
  await scope.getByRole("combobox", { name: label }).click();
  await scope.page().getByRole("option", { name: option, exact: true }).click();
}

/**
 * Holds back what the popup saves, which goes to this device's storage first, until let go.
 *
 * @param page The popup.
 * @returns Lets it be saved.
 */
export async function holdSaves(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const scope = globalThis as unknown as { chrome: { storage: { local: { set: (items: object) => Promise<void> } } }; save: () => void };
    const { local } = scope.chrome.storage;
    const set = local.set.bind(local);
    const released = new Promise<void>(resolve => (scope.save = resolve));

    local.set = async items => released.then(async () => set(items));
  });

  return async () => page.evaluate(() => (globalThis as unknown as { save: () => void }).save());
}

/**
 * Drags a row by its handle, over another one or by some way, and lets go there.
 *
 * @param from The row.
 * @param to The row it's dragged over, or how many pixels down it goes.
 * @param options What else happens.
 * @param options.pressed Run once its handle is pressed, before it moves.
 * @param options.moved Run once it has moved off its place, before it goes on.
 * @returns Once let go.
 */
export async function dragRow(from: ReturnType<typeof row>, to: ReturnType<typeof row> | number, { pressed, moved }: { pressed?: () => Promise<void>; moved?: () => Promise<void> } = {}): Promise<void> {
  const page = from.page();
  const { mouse } = page;

  // Not by hovering it, which now and then scrolls the list first: near its edge, the drag library would scroll it back under
  // the pointer.
  await from.scrollIntoViewIfNeeded();

  const handle = (await from.getByLabel("Drag to reorder").boundingBox())!;
  const target = typeof to === "number" ? null : (await to.boundingBox())!;
  const x = handle.x + handle.width / 2;
  const startY = handle.y + handle.height / 2;
  const endY = target === null ? startY + Number(to) : target.y + target.height * 0.8;

  await mouse.move(x, startY);
  await mouse.down();
  await page.waitForTimeout(80);
  await pressed?.();

  // Move in small, spaced steps: the drag library reacts on timers, not on single events.
  for (let step = 1; step <= 16; step++) {
    await mouse.move(x, startY + (endY - startY) * step / 16, { steps: 4 });
    await page.waitForTimeout(50);

    if (step === 4) {
      await moved?.();
    }
  }

  // Every 200 ms, that is, and only if the row moved by 10 pixels: back a little and there again, it looks once more after
  // the others have slid aside.
  for (const y of [endY - Math.sign(endY - startY) * 12, endY]) {
    await page.waitForTimeout(250);
    await mouse.move(x, y);
  }

  await page.waitForTimeout(250);
  await mouse.up();
}
