<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type { DndEvent } from "svelte-dnd-action";
  import type { TTodo } from "@/lib/todos/model";
  import type { TStage, TStatus } from "@/lib/todos/status";
  import type { TodoStore } from "@/lib/todos/todos.svelte";

  import CircleIcon from "@lucide/svelte/icons/circle";
  import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
  import CircleDashedIcon from "@lucide/svelte/icons/circle-dashed";
  import EraserIcon from "@lucide/svelte/icons/eraser";
  import TrashIcon from "@lucide/svelte/icons/trash";
  import { flushSync, tick, untrack } from "svelte";
  import { dragHandleZone } from "svelte-dnd-action";
  import { flip } from "svelte/animate";
  import { SvelteMap } from "svelte/reactivity";
  import { i18n } from "#i18n";

  import { ConfirmTwice } from "@/lib/components/confirm.svelte";
  import { Button } from "@/lib/components/ui/button";

  import { readTodoDraft } from "@/lib/drafts.svelte";
  import { readFold, saveFold } from "@/lib/export/device";
  import { toDateString } from "@/lib/time/date";
  import { moveInOrder } from "@/lib/todos/lists";
  import { sortTodos } from "@/lib/todos/sort";
  import { reorderSections, STATUSES, statusOf } from "@/lib/todos/status";
  import { moveAnchor, pinnedFirst } from "@/lib/todos/view";
  import { prefersReducedMotion } from "@/lib/utils";
  import { same } from "@/lib/values";

  import SectionHeader from "./SectionHeader.svelte";
  import TodoItem from "./TodoItem.svelte";
  import TrashItem from "./TrashItem.svelte";



  type TItem = TTodo & { isDndShadowItem?: boolean };
  /** The sections that drag: to do, and in progress. Done ones don't. */
  type TZone = "todo" | "doing";

  type Props = {
    store: TodoStore;
    /** Deletes the to-do and offers undo. */
    onremove: (todo: TTodo) => Promise<void>;
    /** Erases every done to-do and offers undo. */
    onclear: () => void;
    /** Called on Arrow Up from the first row, to move focus back to the input. */
    onexitup: () => void;
    onschedule: (todo: TTodo) => void;
    onrepeat: (todo: TTodo) => void;
    onview: (todo: TTodo) => void;
    /** Edits it in the full form, maybe with the text typed in the row so far. */
    oneditfull: (todo: TTodo, text?: string) => void;
    onlink: (todo: TTodo) => void;
    /** A repeating to-do was checked off and moved to its next date. */
    onrescheduled: (todo: TTodo, next: string) => void;
    /** The current moment, from the popup's clock. */
    now: Date;
    /** Tags in use, most used first, suggested while editing a to-do. */
    tags?: ReadonlyArray<string>;
  };

  const { store, onremove, onclear, onexitup, onschedule, onrepeat, onview, oneditfull, onlink, onrescheduled, now, tags = [] }: Props = $props();

  const FLIP_MS = 150;

  // To do and in progress follow the store, except during a drag: the drag library owns
  // its section then, and swapping it out underneath (say, when a sync write lands) breaks it.
  let dragging = $state<TZone | null>(null);
  // Whether a row's handle is pressed, moved yet or not.
  let grabbed = $state(false);
  // Rows go to their new places without sliding.
  let still = $state(false);
  const zones = $state<Record<TZone, Array<TItem>>>({ todo: [], doing: [] });
  let active = $state(0);
  let announcement = $state("");
  let container = $state<HTMLElement | null>(null);
  // Each section folds away from its title, remembered on this device (a UI preference, in plain
  // localStorage). The trash starts folded: it's there when needed, out of the way otherwise.
  let collapsed = $state(readFold(localStorage, "done"));
  let todoFolded = $state(readFold(localStorage, "todo"));
  let doingFolded = $state(readFold(localStorage, "doing"));
  let trashFolded = $state(readFold(localStorage, "trash"));
  // Emptying the trash is permanent, so it takes a second click within a few seconds.
  const emptying = new ConfirmTwice();

  $effect(() => () => emptying.dispose());

  // Just-checked to-dos stay in their section for a moment, so the check and the strike
  // can draw before they move down to "Done".
  const LINGER_MS = 650;
  const lingering = new SvelteMap<string, TZone>();

  // A list sorted by hand can be dragged and moved; sorted otherwise, the sort decides.
  const manual = $derived(store.sort === "manual");

  // The section a to-do shows in: its status, or the one it was just checked off from.
  const sectionOf = (todo: TTodo): TZone | "done" => lingering.get(todo.id) ?? statusOf(todo);
  // Each section in order (pinned first, then by the list's sort); positions are still shared across all lists.
  // Sorted apart from the search, so typing in it only filters.
  const sorted = $derived(Object.fromEntries(STATUSES.map(section => [
    section,
    pinnedFirst(sortTodos(store.visible.filter(todo => sectionOf(todo) === section), store.sort)),
  ])) as Record<TStatus, Array<TTodo>>);
  const foundIds = $derived(store.searched ? new Set(store.found.map(todo => todo.id)) : null);
  // What the search found of a section: all of it, when not searching.
  const arranged = (section: TStatus): Array<TTodo> => (foundIds === null ? sorted[section] : sorted[section].filter(todo => foundIds.has(todo.id)));

  const done = $derived(arranged("done"));
  // To do has a title of its own once there's another section to tell it from.
  const todoTitled = $derived(zones.todo.length > 0 && (zones.doing.length > 0 || done.length > 0));

  // The sections can be dragged by their titles into another order, kept on every device. While one is dragged,
  // they all fold to their titles, to see where it goes; dropped, they open again as they were. During a drag:
  // which one, and the titled sections in the order they're dragged into.
  let sectionDrag = $state<{ id: TStatus; order: Array<TStatus> } | null>(null);
  const folding = $derived(sectionDrag !== null);
  const order = $derived(sectionDrag === null ? store.prefs.sections : reorderSections(store.prefs.sections, sectionDrag.order));

  // The rows of each section unless folded by hand: they stay in the page during a drag, only hidden.
  const unfolded = $derived({
    todo: todoTitled && todoFolded ? [] : zones.todo,
    doing: doingFolded ? [] : zones.doing,
    done: collapsed ? [] : done,
  });

  // Every row, in order, built yet or not, and each one's place among them.
  const visible = $derived(order.flatMap(section => unfolded[section]));
  const places = $derived(new Map(visible.map((todo, index) => [todo.id, index])));
  const placeOf = (id: string | undefined): number => places.get(id ?? "") ?? -1;

  // At most this many rows are built at once, enough to fill the popup, and the rest in steps with a breath between
  // them to draw and to take a click: built in one go, a long list held everything up for a second. The ones already
  // there stay, but for another list's (or tag's).
  const STEP_ROWS = 12;
  const BREATH_MS = 16;
  // The step under way, and the rows built so far, noted right away, with the step they came in if there are more to come.
  let step = $state(0);
  let built: { scope: string; ids: ReadonlySet<string>; step: number | null } = { scope: "", ids: new Set(), step: null };
  // The to-do with the focus, or its menu open, or being edited, or else the one a dialog gives the focus back to.
  const inUse = (): string | undefined => container?.querySelector<HTMLElement>("[data-todo-id]:is(:focus-within, [data-menu-target])")?.dataset.todoId ?? readTodoDraft("dialog")?.id;
  const open = $derived.by(() => {
    // The drag library needs all of its section's rows, from the press on a handle on.
    if (grabbed || dragging !== null) {
      return unfolded;
    }

    // None there yet, as another list opens or a search finds others: the first ones come right away.
    const there = built.scope === store.scope && visible.some(({ id }) => built.ids.has(id)) ? built.ids : null;
    const part: Record<TStatus, Array<TItem>> = { todo: [], doing: [], done: [] };
    // To-dos that come in between two steps wait for the next one too.
    let left = built.step === step ? 0 : STEP_ROWS;

    // A to-do in use that this one has too stays, and an edit left open when the popup closed opens again with its row:
    // they come with all those above them, which would push them out of view later.
    if (there === null) {
      left = Math.max(STEP_ROWS, ...[inUse(), readTodoDraft("row")?.id].map(id => 1 + placeOf(id)));
    }

    for (const section of order) {
      part[section] = unfolded[section].filter(({ id }) => there?.has(id) === true || left-- > 0);
    }

    return left < 0 ? part : unfolded;
  });
  const whole = $derived(open === unfolded);
  const openIds = $derived(new Set(order.flatMap(section => open[section].map(todo => todo.id))));
  // The row Tab goes to: the active one, or the first one until that's there.
  const tabStop = $derived.by(() => {
    const index = Math.min(active, visible.length - 1);

    return openIds.has(visible[index]?.id ?? "") ? index : visible.findIndex(todo => openIds.has(todo.id));
  });

  $effect(() => {
    if (!store.loaded) {
      return;
    }

    built = { scope: store.scope, ids: openIds, step: whole ? null : step };

    if (whole) {
      return;
    }

    const timer = setTimeout(() => (step += 1), BREATH_MS);

    return () => clearTimeout(timer);
  });

  // Builds what's left at once, for what can't wait for it.
  function finish(): void {
    if (!whole) {
      built = { scope: store.scope, ids: new Set(places.keys()), step: null };
      step += 1;
      flushSync();
    }
  }

  // Rows only drag once they're all there: pressing one's handle doesn't wait for that. The ones that come above it
  // push it down, so the list scrolls along, without sliding, to keep it under the pointer.
  function grab(handle: HTMLElement): void {
    if (whole) {
      grabbed = true;

      return;
    }

    const { top } = handle.getBoundingClientRect();

    grabbed = true;
    still = true;
    flushSync();
    still = false;
    container?.scrollBy({ top: handle.getBoundingClientRect().top - top, behavior: "instant" });
  }

  // Another list (or tag) opens at its top, unless a to-do in use is further down, as does the first one once loaded. Not
  // while a row is dragged: it would go into another place.
  $effect(() => {
    void [store.scope, store.loaded];

    untrack(() => {
      const id = inUse();

      active = Math.max(0, placeOf(id));

      if (!grabbed && dragging === null) {
        container?.scrollTo({ top: 0, behavior: "instant" });
        rowOf(id)?.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
    });
  });

  // The sections with a title, in order: those that move, once there are two.
  const titled = $derived(order.filter(section => (section === "todo" ? todoTitled : section === "doing" ? zones.doing.length > 0 : done.length > 0)));
  const movable = $derived(titled.length > 1);
  const syncAvailable = $derived(store.status.mode === "sync");

  $effect.pre(() => {
    for (const zone of ["todo", "doing"] as const) {
      const todos = arranged(zone);

      if (dragging !== zone) {
        zones[zone] = todos;
      }
    }
  });

  function toggleCollapsed(): void {
    collapsed = !collapsed;
    saveFold(localStorage, "done", collapsed);
  }

  function toggleTodo(): void {
    todoFolded = !todoFolded;
    saveFold(localStorage, "todo", todoFolded);
  }

  function toggleDoing(): void {
    doingFolded = !doingFolded;
    saveFold(localStorage, "doing", doingFolded);
  }

  function toggleTrash(): void {
    trashFolded = !trashFolded;
    saveFold(localStorage, "trash", trashFolded);
  }

  async function emptyTrash(): Promise<void> {
    if (emptying.press()) {
      await store.emptyTrash();
    }
  }

  // Shift (held to see whole to-dos) turns the wheel sideways, and Ctrl zooms; the list only
  // scrolls up and down, so with either held for that, the wheel still scrolls it.
  function onwheel(event: WheelEvent): void {
    const peeking = document.documentElement.dataset.peek !== undefined;
    const delta = event.deltaY === 0 ? event.deltaX : event.deltaY;

    if (container === null || delta === 0 || !(event.shiftKey || peeking)) {
      return;
    }

    event.preventDefault();
    // Lines, pages or pixels.
    container.scrollTop += delta * ([1, 22, container.clientHeight][event.deltaMode] ?? 1);
  }

  /** Moves focus to the first to-do. */
  export function focusFirst(): void {
    focusRow(0);
  }

  /**
   * Scrolls a to-do into view, as just added at the end of the list. One the
   * current list or tag doesn't show stays out of view.
   *
   * @param id The to-do's ID.
   */
  export function reveal(id: string): void {
    rowOf(id)?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "instant" : "smooth" });
  }

  // The row of a to-do, built now if it wasn't yet; none if the list doesn't show it.
  function rowOf(id: string | undefined): HTMLElement | null {
    const find = (): HTMLElement | null => container?.querySelector<HTMLElement>(`[data-todo-id="${CSS.escape(id ?? "")}"]`) ?? null;

    if (placeOf(id) !== -1 && find() === null) {
      finish();
    }

    return find();
  }

  function focusRow(index: number): void {
    // Not while a section is dragged, its rows hidden.
    if (folding) {
      return;
    }

    if (visible.length === 0) {
      onexitup();

      return;
    }

    active = Math.max(0, Math.min(index, visible.length - 1));
    rowOf(visible[active]!.id)?.focus();
  }

  function focusTodo(id: string): void {
    const index = placeOf(id);

    if (index !== -1) {
      focusRow(index);
    }
  }

  function navigate(index: number, target: "previous" | "next" | "first" | "last"): void {
    if (target === "previous" && index === 0) {
      onexitup();

      return;
    }

    focusRow({ previous: index - 1, next: index + 1, first: 0, last: visible.length - 1 }[target]);
  }

  function announce(message: string): void {
    // Clear first so the same message is read again.
    announcement = "";
    void tick().then(() => {
      announcement = message;
    });
  }

  /**
   * Turns "put this to-do right after (or before) that one" into the index the
   * store expects: its position among all the other to-dos.
   *
   * @param id The to-do being moved.
   * @param anchor The to-do it should end up right after, or right before.
   * @returns The index for `store.move`.
   */
  function storeIndex(id: string, anchor: { after: string } | { before: string }): number {
    const rest = store.todos.filter(todo => todo.id !== id);

    return "after" in anchor
      ? rest.findIndex(todo => todo.id === anchor.after) + 1
      : rest.findIndex(todo => todo.id === anchor.before);
  }

  // Alt + arrows: swap places with the neighbor in the same section.
  async function move(todo: TTodo, index: number, delta: -1 | 1): Promise<void> {
    const where = sectionOf(todo);
    const section = where === "done" ? done : zones[where];
    const position = section.findIndex(item => item.id === todo.id);
    const neighbor = section[position + delta];

    // Pinned and unpinned to-dos are sorted apart; moving stops at the edge between them.
    if (neighbor === undefined || neighbor.pinned !== todo.pinned) {
      return;
    }

    const to = storeIndex(todo.id, delta === 1 ? { after: neighbor.id } : { before: neighbor.id });

    await store.move(todo.id, to);
    await tick();
    focusRow(index + delta);
    announce(i18n.t("list.moved", [String(position + delta + 1), String(section.length)]));
  }

  // From the menu, the stage chip, or I: done this way, it lingers like checked off.
  async function setStatus(todo: TTodo, status: TStatus, stage: TStage | null): Promise<void> {
    const from = statusOf(todo);
    // It moves to another section, as a new row there; the focus goes along with it.
    const hadFocus = document.activeElement?.getAttribute("data-todo-id") === todo.id;

    if (status === "done" && from !== "done") {
      lingering.set(todo.id, from);
    }

    const next = await store.setStatus(todo.id, status, stage);

    if (typeof next === "string") {
      onrescheduled(todo, next);
    }

    if (hadFocus) {
      await tick();
      focusTodo(todo.id);
    }

    if (lingering.has(todo.id)) {
      await new Promise(resolve => setTimeout(resolve, LINGER_MS));

      const stillFocused = document.activeElement?.getAttribute("data-todo-id") === todo.id;

      lingering.delete(todo.id);

      if (stillFocused) {
        await tick();
        focusTodo(todo.id);
      }
    }
  }

  async function remove(todo: TTodo, index: number): Promise<void> {
    const hadFocus = container?.contains(document.activeElement) ?? false;

    await onremove(todo);
    await tick();

    if (hadFocus) {
      focusRow(index);
    }
  }

  // Back on the same spot after a to-do moved: on it, if it's still there, or else on the one that came after it,
  // wherever the sections put that now.
  function refocus(id: string, index: number, after: string | undefined): void {
    const following = visible[index]?.id === id ? -1 : placeOf(after);

    focusRow(following === -1 ? index : following);
  }

  async function toggle(todo: TTodo, index: number): Promise<void> {
    const focused = (): boolean => document.activeElement?.getAttribute("data-todo-id") === todo.id;
    const after = visible[index + 1]?.id;
    // A repeating to-do moves to its next date instead of to "Done", so it doesn't linger.
    const from = statusOf(todo);
    const checking = from !== "done" && todo.repeat === null;
    const hadFocus = focused();

    if (from !== "done" && checking) {
      lingering.set(todo.id, from);
    }

    const next = await store.toggle(todo.id);

    if (typeof next === "string") {
      onrescheduled(todo, next);
    }

    if (checking) {
      await new Promise(resolve => setTimeout(resolve, LINGER_MS));

      const stillFocused = focused();

      lingering.delete(todo.id);
      await tick();

      // It moved to "Done"; keep focus on the same spot in the list.
      if (stillFocused) {
        refocus(todo.id, index, after);
      }

      return;
    }

    await tick();

    if (hadFocus) {
      refocus(todo.id, index, after);
    }
  }

  function consider(zone: TZone, event: CustomEvent<DndEvent<TItem>>): void {
    dragging = zone;
    zones[zone] = event.detail.items;
  }

  async function finalize(zone: TZone, event: CustomEvent<DndEvent<TItem>>): Promise<void> {
    const items = event.detail.items;

    zones[zone] = items;
    dragging = null;

    const id = event.detail.info.id;
    const position = items.findIndex(item => item.id === id);

    if (position === -1) {
      return;
    }

    const anchor = moveAnchor(items, position);
    const to = anchor === null ? -1 : storeIndex(id, anchor);

    if (to !== -1) {
      await store.move(id, to);
      active = Math.max(0, placeOf(id));
    }
  }

  // A section dragged by its title follows the pointer once it has moved a few pixels (so a click still folds
  // it), the others sliding aside as it passes their middles. (Not with animate:flip on the sections: that keeps
  // a to-do just added from scrolling into view.)
  const SECTION_DRAG_PX = 6;
  let sectionOffset = $state(0);
  let pressedSection: { id: TStatus; pointerId: number; startY: number; grab: number } | null = null;
  // The click that ends a drag (or comes after one canceled) isn't a click on the title.
  let sectionDropped = false;

  const sectionElement = (id: TStatus): HTMLElement | null => container?.querySelector<HTMLElement>(`[data-section="${id}"]`) ?? null;

  // Keeps the dragged section under the pointer, wherever its place is now.
  function followSection(y: number): void {
    const element = sectionDrag === null ? null : sectionElement(sectionDrag.id);

    if (element !== null && pressedSection !== null) {
      sectionOffset = y - pressedSection.grab - (element.getBoundingClientRect().top - sectionOffset);
    }
  }

  // The sections that moved slide from where they were.
  function slideSections(before: ReadonlyMap<TStatus, number>, dragged: TStatus): void {
    for (const [id, top] of before) {
      const element = sectionElement(id);

      if (id !== dragged && element !== null && !prefersReducedMotion()) {
        element.animate([{ transform: `translateY(${top - element.getBoundingClientRect().top}px)` }, { transform: "none" }], { duration: FLIP_MS, easing: "ease-out" });
      }
    }
  }

  function onSectionPointerDown(event: PointerEvent, id: TStatus): void {
    sectionDropped = false;

    // Not while a row is dragged, nor with nothing to move past.
    if (!movable || dragging !== null || event.button !== 0 || event.pointerType === "touch") {
      return;
    }

    pressedSection = { id, pointerId: event.pointerId, startY: event.clientY, grab: event.clientY - sectionElement(id)!.getBoundingClientRect().top };
    window.addEventListener("pointermove", onSectionMove);
    window.addEventListener("pointerup", onSectionUp);
    window.addEventListener("pointercancel", cancelSectionDrag);
    window.addEventListener("keydown", onSectionKey, true);
  }

  function onSectionMove(event: PointerEvent): void {
    if (pressedSection === null || event.pointerId !== pressedSection.pointerId) {
      return;
    }

    // Let go outside the popup, where its release went unseen: it goes back where it was.
    if (event.buttons === 0) {
      cancelSectionDrag();

      return;
    }

    const y = event.clientY;

    if (sectionDrag === null) {
      if (Math.abs(y - pressedSection.startY) < SECTION_DRAG_PX) {
        return;
      }

      // They all fold to their titles; this one stays under the pointer as they do.
      sectionDrag = { id: pressedSection.id, order: [...titled] };
      void tick().then(() => followSection(y));

      return;
    }

    event.preventDefault();

    // Its place: after every other section whose middle its own middle has passed.
    const { id, order: current } = sectionDrag;
    const middle = y - pressedSection.grab + sectionElement(id)!.offsetHeight / 2;
    const index = current.filter(other => other !== id).filter((other) => {
      const rect = sectionElement(other)?.getBoundingClientRect();

      return rect !== undefined && rect.top + rect.height / 2 < middle;
    }).length;
    const next = moveInOrder(current, id, index);

    if (same(next, current)) {
      followSection(y);

      return;
    }

    const before = new Map(current.map(other => [other, sectionElement(other)?.getBoundingClientRect().top ?? 0]));

    sectionDrag = { id, order: next };
    void tick().then(() => {
      slideSections(before, id);
      followSection(y);
    });
  }

  function stopSectionDrag(): void {
    window.removeEventListener("pointermove", onSectionMove);
    window.removeEventListener("pointerup", onSectionUp);
    window.removeEventListener("pointercancel", cancelSectionDrag);
    window.removeEventListener("keydown", onSectionKey, true);
    pressedSection = null;
    sectionDrag = null;
    sectionOffset = 0;
  }

  function onSectionUp(event: PointerEvent): void {
    if (pressedSection === null || event.pointerId !== pressedSection.pointerId) {
      return;
    }

    const drag = sectionDrag;

    if (drag === null) {
      stopSectionDrag();

      return;
    }

    // Saved first, so the sections stay in their new order as the drag's own order goes.
    void store.setSectionOrder(reorderSections(store.prefs.sections, drag.order));
    stopSectionDrag();
    sectionDropped = true;
    announce(i18n.t("list.moved", [String(drag.order.indexOf(drag.id) + 1), String(drag.order.length)]));
    // Opened again, the others may push its title away: it's brought back into view.
    void tick().then(() => sectionElement(drag.id)?.firstElementChild?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "instant" : "smooth" }));
  }

  // Canceled, or Escape: it goes back where it was, and letting go of it after isn't a click on it.
  function cancelSectionDrag(): void {
    sectionDropped = sectionDrag !== null;
    stopSectionDrag();
  }

  function onSectionKey(event: KeyboardEvent): void {
    if (event.key === "Escape" && sectionDrag !== null) {
      event.preventDefault();
      event.stopPropagation();
      cancelSectionDrag();
    }
  }

  $effect(() => () => cancelSectionDrag());

  // Alt + arrows on a section's title move it up or down among the others.
  async function onSectionKeydown(event: KeyboardEvent, id: TStatus): Promise<void> {
    const delta = { ArrowUp: -1, ArrowDown: 1 }[event.key];

    if (delta === undefined || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !movable) {
      return;
    }

    event.preventDefault();

    const next = moveInOrder(titled, id, titled.indexOf(id) + delta);

    if (same(next, titled)) {
      return;
    }

    // In its new place right away (saving goes on meanwhile), with the focus kept on it.
    void store.setSectionOrder(reorderSections(store.prefs.sections, next));
    await tick();
    sectionElement(id)?.querySelector<HTMLElement>("[aria-expanded]")?.focus();
    announce(i18n.t("list.moved", [String(next.indexOf(id) + 1), String(next.length)]));
  }

  // What a section's title needs to fold, and to move.
  function header(id: TStatus, toggle: () => void): Pick<ComponentProps<typeof SectionHeader>, "ontoggle" | "onpointerdown" | "onkeydown" | "keyshortcuts" | "dragging"> {
    return {
      // A click from the keyboard always folds; one that ends a drag doesn't.
      ontoggle: (event) => {
        const swallowed = sectionDropped && event.detail > 0;

        sectionDropped = false;

        if (!swallowed) {
          toggle();
        }
      },
      onpointerdown: event => onSectionPointerDown(event, id),
      onkeydown: event => void onSectionKeydown(event, id),
      keyshortcuts: movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined,
      dragging: sectionDrag?.id === id,
    };
  }
</script>

<!-- Let go of outside the popup, a handle may only tell by the next move. -->
<svelte:window
  onpointerup={() => (grabbed = false)}
  onpointercancel={() => (grabbed = false)}
  onpointermove={(event) => {
    if (event.buttons === 0) {
      grabbed = false;
    }
  }}
/>

<div bind:this={container} class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain" {onwheel}>
  <!-- The sections, in the order they were dragged into; the one being dragged rides above the others, under the pointer. -->
  {#each order as section (section)}
    <div
      class={["shrink-0", sectionDrag?.id === section && "relative z-20"]}
      style:transform={sectionDrag?.id === section ? `translateY(${sectionOffset}px)` : undefined}
      data-section={section}
    >
      {#if section === "todo"}
        {#if todoTitled}
          <SectionHeader
            label={i18n.t("list.todo", [String(zones.todo.length)])}
            icon={CircleIcon}
            expanded={!todoFolded && !folding}
            controls="todo-list"
            {...header("todo", toggleTodo)}
          />
        {/if}
        {@render zone("todo", "todo-list", i18n.t("list.label"))}
      {:else if section === "doing"}
        {#if zones.doing.length > 0}
          <SectionHeader
            label={i18n.t("list.doing", [String(zones.doing.length)])}
            icon={CircleDashedIcon}
            expanded={!doingFolded && !folding}
            controls="doing-list"
            {...header("doing", toggleDoing)}
          />
          {@render zone("doing", "doing-list", i18n.t("list.doingLabel"))}
        {/if}
      {:else if done.length > 0}
        <SectionHeader
          label={i18n.t("list.done", [String(done.length)])}
          icon={CircleCheckIcon}
          expanded={!collapsed && !folding}
          controls="done-list"
          {...header("done", toggleCollapsed)}
        >
          {#snippet action()}
            <Button variant="ghost" size="sm" aria-label={i18n.t("list.eraseDoneLabel")} onclick={onclear}>
              <EraserIcon />
              {i18n.t("list.eraseDone")}
            </Button>
          {/snippet}
        </SectionHeader>

        {#if open.done.length > 0}
          <ul id="done-list" aria-label={i18n.t("list.doneLabel")} hidden={folding}>
            {#each open.done as todo (todo.id)}
              <li animate:flip={{ duration: still ? 0 : FLIP_MS }}>
                {@render item(todo, false)}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>
  {/each}

  <!-- To do, or in progress: rows dragged into place within their section (but not from one to another). -->
  {#snippet zone(name: TZone, id: string, label: string)}
    {#if open[name].length > 0 || (name === "todo" && !todoTitled)}
      <ul
        {id}
        aria-label={label}
        hidden={folding}
        use:dragHandleZone={{
          items: open[name],
          type: name,
          flipDurationMs: FLIP_MS,
          zoneTabIndex: -1,
          zoneItemTabIndex: -1,
          autoAriaDisabled: true,
          dropTargetStyle: {},
          dragDisabled: !manual || !whole,
        }}
        onconsider={event => consider(name, event)}
        onfinalize={event => void finalize(name, event)}
      >
        {#each open[name] as todo (todo.id)}
          <li animate:flip={{ duration: still ? 0 : FLIP_MS }}>
            {@render item(todo, manual)}
          </li>
        {/each}
      </ul>
    {/if}
  {/snippet}

  <!-- A row, open or done; its place counts across both lists, for the keyboard. -->
  {#snippet item(todo: TItem, draggable: boolean)}
    {@const index = placeOf(todo.id)}
    <TodoItem
      {todo}
      {syncAvailable}
      {draggable}
      tabindex={index === tabStop ? 0 : -1}
      onfocus={() => (active = index)}
      ontoggle={() => void toggle(todo, index)}
      onsave={text => void store.update(todo.id, { text })}
      onremove={() => void remove(todo, index)}
      onsync={synced => void store.setSynced(todo.id, synced)}
      lists={store.movableLists}
      onmoveto={list => void store.update(todo.id, { list })}
      ontag={tag => store.setTagFilter(tag)}
      {now}
      onschedule={() => onschedule(todo)}
      onrepeat={() => onrepeat(todo)}
      onview={() => onview(todo)}
      oneditfull={text => oneditfull(todo, text)}
      stages={store.prefs.stages}
      {tags}
      onstatus={(status, stage) => void setStatus(todo, status, stage)}
      onlink={() => onlink(todo)}
      ontoday={pin => void store.update(todo.id, { today: pin ? toDateString(now) : null })}
      onhidden={hidden => void store.update(todo.id, { hidden })}
      onpinned={pinned => void store.update(todo.id, { pinned })}
      onshowtoday={() => void store.setFilter("today")}
      ongrab={grab}
      onmove={manual ? delta => void move(todo, index, delta) : undefined}
      onnavigate={target => navigate(index, target)}
    />
  {/snippet}

  {#if zones.todo.length === 0 && zones.doing.length === 0 && done.length === 0}
    <!-- Nothing left but the trash, or nothing the search finds. -->
    <p class="margin-line border-b border-rule bg-sheet py-[9px] pr-3 pl-[52px] font-hand text-[21px] leading-[26px] font-bold [overflow-wrap:anywhere] text-muted-foreground">
      {store.query.trim() !== "" ? i18n.t("search.none", [store.query.trim()]) : store.todos.length > 0 ? i18n.t("lists.emptyList") : i18n.t("empty.title")}
    </p>
  {/if}

  {#if store.foundElsewhere > 0}
    <!-- The search finds more in other lists: All shows them with these. -->
    <div class="margin-line flex min-h-11 shrink-0 items-center gap-2 border-b border-rule bg-sheet pr-2 pl-[52px] text-[13px] font-bold text-muted-foreground">
      <span class="min-w-0 flex-1">{i18n.t("search.elsewhere", store.foundElsewhere)}</span>
      <!-- It goes with the click: the search takes the focus back. -->
      <Button
        variant="ghost"
        size="sm"
        onclick={async () => {
          await store.setFilter("all");
          onexitup();
        }}
      >
        {i18n.t("search.everywhere")}
      </Button>
    </div>
  {/if}

  {#if store.trash.length > 0}
    <SectionHeader
      label={i18n.t("list.trash", [String(store.trash.length)])}
      icon={TrashIcon}
      expanded={!trashFolded}
      controls="trash-list"
      ontoggle={toggleTrash}
    >
      {#snippet action()}
        <Button
          variant="destructive"
          size="sm"
          class={emptying.armed ? "bg-destructive-soft text-destructive" : ""}
          onclick={emptyTrash}
          aria-describedby="empty-trash-hint"
        >
          <TrashIcon />
          {emptying.armed ? i18n.t("list.emptyTrashConfirm") : i18n.t("list.emptyTrash")}
        </Button>
        <span id="empty-trash-hint" class="sr-only" role="status">{emptying.armed ? i18n.t("list.emptyTrashHint") : ""}</span>
      {/snippet}
    </SectionHeader>

    {#if !trashFolded}
      <ul id="trash-list" aria-label={i18n.t("list.trashLabel")}>
        {#each store.trash as todo (todo.id)}
          <li>
            <TrashItem
              {todo}
              onrestore={() => void store.restoreFromTrash(todo.id)}
              ondelete={() => void store.deleteForever(todo.id)}
            />
          </li>
        {/each}
      </ul>
      <p class="margin-line border-b border-rule bg-sheet py-2 pr-3 pl-[52px] text-xs font-semibold text-muted-foreground">{i18n.t("list.trashHint")}</p>
    {/if}
  {/if}

  <!-- The rest of the page: empty ruled lines. -->
  <div class="ruled min-h-11 flex-1" aria-hidden="true"></div>
</div>

<div class="sr-only" aria-live="polite">{announcement}</div>
