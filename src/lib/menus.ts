/**
 * Longest wait for an open menu to close (it fades out), in milliseconds: enough for a busy
 * machine, and it ends as soon as the menu is gone.
 */
export const MENU_CLOSE_WAIT_MS = 1_000;
const POLL_MS = 16;

// Any menu, open or still fading out after closing; and one that's open.
const ANY_MENU = "[role=menu]";

/** A menu that's open, not one fading out after it closed. */
export const OPEN_MENU = "[role=menu][data-state=open]";

// Right-clicks passed on to what's under the pointer, left alone when they come back around.
const passed = new WeakSet<Event>();

/**
 * While one of the app's menus is open, the page around it takes no pointer
 * events, so a right-click elsewhere reaches only the page, which brings up
 * the browser's own menu, and leaves the app's open. This closes the open menu
 * instead, and passes the right-click on to what's under the pointer, which
 * may open a menu of its own: another row's, or a tab's.
 *
 * @param target The popup's window.
 * @returns A function that stops watching.
 */
export function reopenMenus(target: Window): () => void {
  const doc = target.document;

  async function closed(): Promise<boolean> {
    for (let waited = 0; waited < MENU_CLOSE_WAIT_MS; waited += POLL_MS) {
      if (doc.querySelector(ANY_MENU) === null) {
        return true;
      }

      await new Promise(resolve => target.setTimeout(resolve, POLL_MS));
    }

    return false;
  }

  const onContextMenu = (event: MouseEvent): void => {
    // Passed on here, or inside a menu (a submenu is a menu of its own): left as it is.
    if (passed.has(event) || doc.querySelector(ANY_MENU) === null || (event.target instanceof Element && event.target.closest(ANY_MENU) !== null)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const { clientX, clientY } = event;

    // Escape closes the innermost menu; a submenu takes a second one for the menu it came from. Only
    // menus still open take one: a menu fading out after a pick may have opened a dialog, which
    // an Escape would close.
    void (async () => {
      for (let tries = 0; tries < 3 && doc.querySelector(OPEN_MENU) !== null; tries++) {
        (doc.activeElement ?? doc.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        await new Promise(resolve => target.setTimeout(resolve, 0));
      }

      if (!(await closed())) {
        return;
      }

      const next = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true, clientX, clientY, button: 2, view: target });

      passed.add(next);
      doc.elementFromPoint(clientX, clientY)?.dispatchEvent(next);
    })();
  };

  target.addEventListener("contextmenu", onContextMenu, true);

  return () => target.removeEventListener("contextmenu", onContextMenu, true);
}
