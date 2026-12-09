// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MENU_CLOSE_WAIT_MS, reopenMenus } from "~/lib/menus";



describe("reopenMenus", () => {
  let stop: () => void;
  let row: HTMLElement;
  // Where the page says the pointer is.
  let under: HTMLElement | null;
  // What each Escape closes: the innermost menu, as Bits UI does.
  let escapes: number;
  let listening: AbortController;

  const menu = (): HTMLElement => {
    const element = document.createElement("div");

    element.setAttribute("role", "menu");
    element.dataset.state = "open";
    element.append(document.createElement("button"));
    document.body.append(element);

    return element;
  };

  const rightClick = (target: EventTarget, at = { clientX: 40, clientY: 90 }): MouseEvent => {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, ...at });

    target.dispatchEvent(event);

    return event;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    row = document.createElement("div");
    document.body.append(row);
    under = row;
    escapes = 0;
    listening = new AbortController();
    document.elementFromPoint = vi.fn(() => under);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        escapes++;
        [...document.querySelectorAll("[role=menu]")].at(-1)?.remove();
      }
    }, { signal: listening.signal });
    stop = reopenMenus(window);
  });

  afterEach(() => {
    stop();
    listening.abort();
    vi.useRealTimers();
  });

  it("leaves a right-click alone with no menu open, or inside the open one, or its submenu", async () => {
    expect(rightClick(row).defaultPrevented).toBe(false);

    const open = menu();
    const sub = menu();

    expect(rightClick(open.firstElementChild!).defaultPrevented).toBe(false);
    expect(rightClick(sub.firstElementChild!).defaultPrevented).toBe(false);
    sub.remove();
    await vi.advanceTimersByTimeAsync(MENU_CLOSE_WAIT_MS);
    expect(escapes).toBe(0);
    expect(open.isConnected).toBe(true);
  });

  it("closes the open menu instead of the browser's, and passes the right-click on to what's under the pointer", async () => {
    const focused = menu().querySelector("button")!;
    const seen: Array<MouseEvent> = [];

    focused.focus();
    row.addEventListener("contextmenu", event => seen.push(event));

    // On the page around the menu, which takes no pointer events while it's open.
    const event = rightClick(document.documentElement, { clientX: 12, clientY: 345 });

    expect(event.defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(escapes).toBe(1);
    expect(document.querySelector("[role=menu]")).toBeNull();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ clientX: 12, clientY: 345, button: 2, bubbles: true, cancelable: true });
    expect(document.elementFromPoint).toHaveBeenCalledWith(12, 345);
  });

  it("takes a right-click on the page itself, outside any element", async () => {
    menu();
    expect(rightClick(document).defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(escapes).toBe(1);
  });

  it("closes a submenu and the menu it came from", async () => {
    menu();
    menu();

    rightClick(row);
    await vi.advanceTimersByTimeAsync(0);
    expect(escapes).toBe(2);
    expect(document.querySelector("[role=menu]")).toBeNull();
  });

  it("sends no Escape to a menu fading out, which may have opened a dialog, and waits for it to go", async () => {
    const fading = menu();
    const seen = vi.fn();

    fading.dataset.state = "closed";
    row.addEventListener("contextmenu", seen);
    expect(rightClick(row).defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(50);
    expect(escapes).toBe(0);
    fading.remove();
    await vi.advanceTimersByTimeAsync(20);
    expect(seen).toHaveBeenCalledOnce();
  });

  it("waits for a menu fading out, then gives up on one that won't close", async () => {
    const stubborn = menu();
    const seen = vi.fn();

    stubborn.addEventListener("keydown", event => event.stopPropagation());
    row.addEventListener("contextmenu", seen);
    rightClick(row);

    // Gone a moment later, as once its fade ends.
    await vi.advanceTimersByTimeAsync(50);
    stubborn.remove();
    await vi.advanceTimersByTimeAsync(20);
    expect(seen).toHaveBeenCalledOnce();

    const stuck = menu();

    stuck.addEventListener("keydown", event => event.stopPropagation());
    stuck.querySelector("button")!.focus();
    rightClick(row);
    await vi.advanceTimersByTimeAsync(MENU_CLOSE_WAIT_MS * 2);
    expect(seen).toHaveBeenCalledOnce();
    expect(stuck.isConnected).toBe(true);
  });

  it("lets the passed-on right-click through, even if a menu opened meanwhile", async () => {
    const seen: Array<boolean> = [];

    menu();
    row.addEventListener("contextmenu", event => seen.push(event.defaultPrevented));
    document.elementFromPoint = vi.fn(() => {
      menu();

      return row;
    });
    rightClick(row);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([false]);
  });

  it("closes with nothing focused, and passes nothing on with nothing under the pointer", async () => {
    vi.spyOn(document, "activeElement", "get").mockReturnValue(null);
    under = null;

    const seen = vi.fn();

    document.body.addEventListener("keydown", seen);
    menu();
    rightClick(row);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toHaveBeenCalledOnce();
    expect(document.querySelector("[role=menu]")).toBeNull();
  });

  it("stops watching", () => {
    stop();
    menu();
    expect(rightClick(row).defaultPrevented).toBe(false);
  });
});
