<script lang="ts">
  import type { TList } from "@/lib/todos/lists";
  import type { TSort } from "@/lib/todos/sort";
  import type { TListAction, TListFilter } from "@/lib/todos/view";

  import ArchiveIcon from "@lucide/svelte/icons/archive";
  import CheckCheckIcon from "@lucide/svelte/icons/check-check";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import CloudIcon from "@lucide/svelte/icons/cloud";
  import CloudOffIcon from "@lucide/svelte/icons/cloud-off";
  import EraserIcon from "@lucide/svelte/icons/eraser";
  import EyeOffIcon from "@lucide/svelte/icons/eye-off";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import TrashIcon from "@lucide/svelte/icons/trash";
  import { ContextMenu } from "bits-ui";
  import { onMount, tick } from "svelte";
  import { i18n } from "#i18n";

  import * as DropdownMenu from "@/lib/components/ui/dropdown-menu";
  import { readDraft, saveDraft } from "@/lib/drafts.svelte";
  import { hints } from "@/lib/hints.svelte";
  import { OPEN_MENU } from "@/lib/menus";
  import { listLabel, MAX_LIST_NAME_LENGTH, MAX_LISTS, moveInOrder, shownLists } from "@/lib/todos/lists";
  import { mergeProps } from "@/lib/utils";

  import SortMenu, { SORT_ICONS, sortLabel } from "./SortMenu.svelte";
  import Tip from "./Tip.svelte";



  type Props = {
    lists: ReadonlyArray<TList>;
    active: TListFilter;
    onselect: (filter: TListFilter) => void;
    /** Creates a list; resolves to it, or `undefined` when refused. */
    onadd: (name: string) => Promise<TList | undefined>;
    /** How many to-dos a tab shows, and how many of those are still open. */
    count: (filter: TListFilter) => { total: number; open: number };
    /** Asks to check off or erase a tab's to-dos, or to delete its list (right-click menu). */
    onaction: (action: TListAction, filter: TListFilter, label: string) => void;
    /** How a tab's to-dos are sorted. */
    sortOf: (filter: TListFilter) => TSort;
    /** Sorts a tab's to-dos another way (its menu's "Sort by"). */
    onsort: (filter: TListFilter, sort: TSort) => void;
    /** Whether a list is kept on this device. */
    onDevice: (id: string) => boolean;
    /** False when sync is off in this browser: then there's nothing to keep a list from. */
    syncAvailable: boolean;
    /** Puts the lists' tabs in a new order, dragged or moved with Alt+arrows. */
    onreorder: (order: ReadonlyArray<string>) => void;
  };

  const { lists, active, onselect, onadd, count, onaction, sortOf, onsort, onDevice, syncAvailable, onreorder }: Props = $props();

  type TTabAction = { action: TListAction; label: string; icon: typeof CheckCheckIcon; disabled: boolean; destructive: boolean };

  // Kept on this device, and so marked: only where sync is there to be kept from.
  const isKept = (tab: TTab): boolean => syncAvailable && tab.own && onDevice(tab.id);

  // What a tab's menu offers, the same from a right-click and from the open tab's own chevron.
  // A list's own tab can also be kept on this device (or synced again), hidden or archived.
  // Erasing and deleting are red, under a line, as erasing is in a row's menu.
  function tabActions(tab: TTab, counted: { total: number; open: number }): Array<TTabAction> {
    const kept = isKept(tab);

    return [
      { action: "complete", label: i18n.t("lists.menu.complete"), icon: CheckCheckIcon, disabled: counted.open === 0, destructive: false },
      ...(tab.own && syncAvailable
        ? [{ action: kept ? "sync" as const : "keep" as const, label: i18n.t(kept ? "lists.menu.sync" : "lists.menu.keep"), icon: kept ? CloudIcon : CloudOffIcon, disabled: false, destructive: false }]
        : []),
      ...(tab.own
        ? [
          { action: "hide" as const, label: i18n.t("lists.menu.hide"), icon: EyeOffIcon, disabled: false, destructive: false },
          { action: "archive" as const, label: i18n.t("lists.menu.archive"), icon: ArchiveIcon, disabled: false, destructive: false },
        ]
        : []),
      { action: "erase", label: i18n.t("lists.menu.erase"), icon: EraserIcon, disabled: counted.total === 0, destructive: true },
      ...(tab.own ? [{ action: "delete" as const, label: i18n.t("lists.menu.delete"), icon: TrashIcon, disabled: false, destructive: true }] : []),
    ];
  }

  // A tab's tooltip: its name, how much is left to do there, how it's sorted (if not by hand), and
  // whether it's kept on this device.
  function tabTitle(tab: TTab, counted: { total: number; open: number }, sorted: TSort): string {
    const left = counted.total === 0
      ? i18n.t("lists.left.empty")
      : counted.open === 0 ? i18n.t("lists.left.done") : i18n.t("lists.left.open", counted.open);

    return [
      tab.label,
      left,
      ...(sorted === "manual" ? [] : [i18n.t("lists.sort.sorted", [sortLabel(sorted)])]),
      ...(isKept(tab) ? [i18n.t("lists.kept")] : []),
    ].join(" · ");
  }

  // The open tab, clicked again (or Enter on it), opens its menu below it.
  let tabMenuOpen = $state(false);
  // The tab a right-click menu is open for, lit up so it's plain what the menu is about. Its menu
  // follows it, so a click on any tab closes it for sure.
  let contextFor = $state<TListFilter | null>(null);
  // Whether a menu was open as the pointer went down, closing it: the click that follows is only that.
  let menuWasOpen = false;
  let tabMenuAnchor = $state<HTMLElement | null>(null);

  const itemClass = "flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

  type TTab = { id: TListFilter; label: string; own: boolean };

  // The lists with a tab: hidden and archived ones have none. While one is dragged, in the order it's taking.
  const shown = $derived(shownLists(lists));
  let dragOrder = $state<Array<string> | null>(null);
  const ordered = $derived(dragOrder === null ? shown : dragOrder.flatMap(id => shown.filter(list => list.id === id)));

  const tabs = $derived<Array<TTab>>([
    { id: "all", label: i18n.t("lists.all"), own: false },
    { id: "today", label: i18n.t("focus.today"), own: false },
    { id: "inbox", label: i18n.t("lists.inbox"), own: false },
    ...ordered.map(list => ({ id: list.id, label: listLabel(list), own: true })),
  ]);
  const openTab = $derived(tabs.find(tab => tab.id === active));

  // The open tab's menu is about that tab: when another one opens some other way (a new list, once
  // it's saved), it closes, rather than turn into that one's.
  $effect(() => {
    void active;
    tabMenuOpen = false;
  });

  let strip = $state<HTMLElement | null>(null);
  // A new list's name, still being typed when the popup closed, comes back.
  const kept = readDraft("new-list");
  let adding = $state(typeof kept === "string");

  // Tabs that don't fit fade out at the edge they continue past, instead of being cut off.
  let fadeStart = $state(false);
  let fadeEnd = $state(false);

  const FADE = 28;
  const mask = $derived(`linear-gradient(to right, transparent, #000 ${fadeStart ? FADE : 0}px, #000 calc(100% - ${fadeEnd ? FADE : 0}px), transparent)`);

  function measure(): void {
    if (strip === null) {
      return;
    }

    const { scrollLeft, scrollWidth, clientWidth } = strip;

    fadeStart = scrollLeft > 1;
    fadeEnd = scrollLeft + clientWidth < scrollWidth - 1;
  }

  // A mouse wheel only scrolls up and down; turn that into scrolling the tabs sideways.
  function onwheel(event: WheelEvent): void {
    if (strip === null || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY) || strip.scrollWidth <= strip.clientWidth) {
      return;
    }

    event.preventDefault();
    strip.scrollLeft += event.deltaY;
  }

  // Dragging a list's tab along the strip puts it elsewhere among the lists; All, Today and the Inbox stay first.
  // It follows the pointer once it has moved a few pixels (so a click stays a click), its neighbors sliding aside.
  const DRAG_START_PX = 6;
  let dragged = $state<string | null>(null);
  let dragOffset = $state(0);
  let pressed: { id: string; pointerId: number; startX: number; grab: number; element: HTMLElement } | null = null;
  // The click that ends a drag isn't a click on the tab.
  let dropped = false;
  let announcement = $state("");
  const still = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

  const tabElement = (id: string): HTMLElement | null => strip?.querySelector<HTMLElement>(`#tab-${CSS.escape(id)}`) ?? null;

  // A tab with the focus loses it as it changes places (moved with Alt+arrows, or as its list moves elsewhere), and gets
  // it back.
  $effect.pre(() => {
    void tabs;

    const focused = strip?.querySelector<HTMLElement>("[role=tab]:focus");

    void tick().then(() => {
      if (document.activeElement === document.body) {
        focused?.focus({ preventScroll: true });
      }
    });
  });

  // A tab moved by `shift` pixels slides there from where it was, rather than jump.
  function settle(element: HTMLElement | null, shift: number): void {
    if (element !== null && shift !== 0 && !still()) {
      element.animate([{ transform: `translateX(${shift}px)` }, { transform: "none" }], { duration: 150, easing: "ease-out" });
    }
  }

  // Neighbors that moved slide from where they were.
  function slide(before: Map<string, number>): void {
    for (const [id, left] of before) {
      const element = tabElement(id);

      if (id !== dragged && element !== null) {
        settle(element, left - element.getBoundingClientRect().left);
      }
    }
  }

  function lefts(ids: ReadonlyArray<string>): Map<string, number> {
    return new Map(ids.map(id => [id, tabElement(id)?.getBoundingClientRect().left ?? 0]));
  }

  // Keeps the dragged tab under the pointer, wherever its place in the strip is now.
  function follow(x: number): void {
    const element = pressed?.element;

    if (element === undefined) {
      return;
    }

    const natural = element.getBoundingClientRect().left - dragOffset;

    dragOffset = x - pressed!.grab - natural;
  }

  function onTabPointerDown(event: PointerEvent, tab: TTab): void {
    dropped = false;

    if (!tab.own || event.button !== 0 || event.pointerType === "touch") {
      return;
    }

    const element = event.currentTarget as HTMLElement;

    pressed = { id: tab.id, pointerId: event.pointerId, startX: event.clientX, grab: event.clientX - element.getBoundingClientRect().left, element };
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", cancelDrag);
    window.addEventListener("keydown", onDragKey, true);
  }

  function onDragMove(event: PointerEvent): void {
    if (pressed === null || event.pointerId !== pressed.pointerId) {
      return;
    }

    // Let go outside the popup, where its release went unseen: it goes back where it was.
    if (event.buttons === 0) {
      cancelDrag();

      return;
    }

    if (dragged === null) {
      if (Math.abs(event.clientX - pressed.startX) < DRAG_START_PX) {
        return;
      }

      dragged = pressed.id;
      dragOrder = shown.map(list => list.id);
    }

    event.preventDefault();

    // Near an edge of the strip, it scrolls on.
    if (strip !== null) {
      const bounds = strip.getBoundingClientRect();

      strip.scrollLeft += event.clientX < bounds.left + FADE ? -8 : event.clientX > bounds.right - FADE ? 8 : 0;
    }

    // Its place: after every other tab whose middle its own middle has passed.
    const order = dragOrder!;
    const width = pressed.element.offsetWidth;
    const middle = event.clientX - pressed.grab + width / 2;
    const others = order.filter(id => id !== dragged);
    const index = others.filter((id) => {
      const rect = tabElement(id)?.getBoundingClientRect();

      return rect !== undefined && rect.left + rect.width / 2 < middle;
    }).length;
    const next = moveInOrder(order, dragged, index);
    const x = event.clientX;

    if (next.join(" ") !== order.join(" ")) {
      const before = lefts(order);

      dragOrder = next;
      void tick().then(() => {
        slide(before);
        follow(x);
      });
    }
    else {
      follow(x);
    }
  }

  function stopDragging(): void {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", cancelDrag);
    window.removeEventListener("keydown", onDragKey, true);

    // Settles into its place.
    settle(pressed?.element ?? null, dragOffset);
    pressed = null;
    dragged = null;
    dragOrder = null;
    dragOffset = 0;
  }

  function onDragEnd(event: PointerEvent): void {
    if (pressed === null || event.pointerId !== pressed.pointerId) {
      return;
    }

    // Set together once a drag starts; read before they're cleared.
    const order = dragOrder;
    const id = dragged;

    stopDragging();

    if (order !== null && id !== null) {
      dropped = true;
      onreorder(order);
      announce(id, order);
    }
  }

  // Canceled, or Escape: it goes back where it was, and letting go of it after isn't a click on it.
  function cancelDrag(): void {
    dropped = dragged !== null;
    stopDragging();
  }

  function onDragKey(event: KeyboardEvent): void {
    if (event.key === "Escape" && dragged !== null) {
      event.preventDefault();
      event.stopPropagation();
      cancelDrag();
    }
  }

  $effect(() => () => cancelDrag());

  function announce(id: string, order: ReadonlyArray<string>): void {
    announcement = "";
    void tick().then(() => (announcement = i18n.t("lists.movedTab", [String(order.indexOf(id) + 1), String(order.length)])));
  }

  // Alt+arrows move a list's tab one place along, as they move a to-do.
  function moveTab(id: string, delta: -1 | 1): void {
    const order = shown.map(list => list.id);
    const from = order.indexOf(id);
    const next = moveInOrder(order, id, from + delta);

    if (next.join(" ") !== order.join(" ")) {
      onreorder(next);
      announce(id, next);
      void tick().then(() => reveal(id));
    }
  }

  $effect(() => {
    // Measure again whenever the tabs or the new-list field change what's in the strip.
    void [tabs, adding];
    measure();

    if (strip === null) {
      return;
    }

    // The strip resizing, or the tabs inside it (a late-loading font widens them).
    const observer = new ResizeObserver(measure);

    observer.observe(strip);

    for (const child of strip.children) {
      observer.observe(child);
    }

    return () => observer.disconnect();
  });
  let name = $state(typeof kept === "string" ? kept : "");
  let input = $state<HTMLInputElement | null>(null);
  let addButton = $state<HTMLButtonElement | null>(null);

  // Selects a tab by ID; it may not be rendered yet (a list just created), so focus waits a tick.
  function selectId(id: TListFilter, focus = true): void {
    onselect(id);
    void tick().then(() => {
      if (focus) {
        tabElement(id)?.focus();
      }

      reveal(id);
    });
  }

  // Scrolls the strip sideways, only as far as it takes to show a tab clear of the faded edges.
  function reveal(id: TListFilter): void {
    const element = tabElement(id);

    if (strip === null || element === null) {
      return;
    }

    const bounds = strip.getBoundingClientRect();
    const tab = element.getBoundingClientRect();

    if (tab.left < bounds.left + FADE) {
      strip.scrollLeft -= bounds.left + FADE - tab.left;
    }
    else if (tab.right > bounds.right - FADE) {
      strip.scrollLeft += tab.right - (bounds.right - FADE);
    }
  }

  // The open tab is in view when the popup opens (its list may be far along the strip), and
  // whenever it changes some other way: a shortcut, a chip, or the lists loading.
  // Storage refreshes hand over new but equal lists, which mustn't undo scrolling by hand: only
  // a change in which tabs there are counts.
  // Nor does a tab moving along (dragged, or with Alt+arrows): the set of them, not their order.
  const tabIds = $derived(tabs.map(tab => tab.id).toSorted().join(" "));

  $effect(() => {
    void tabIds;
    reveal(active);
  });

  function select(index: number): void {
    const tab = tabs[index];

    if (tab !== undefined) {
      selectId(tab.id);
    }
  }

  // Arrow keys move between tabs, as in the WAI-ARIA tabs pattern; right to left, they swap.
  // With Alt, a list's tab moves along instead.
  function onkeydown(event: KeyboardEvent, index: number): void {
    const last = tabs.length - 1;
    const forward = index === last ? 0 : index + 1;
    const back = index === 0 ? last : index - 1;
    const rtl = getComputedStyle(event.currentTarget as Element).direction === "rtl";
    const tab = tabs[index]!;

    if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();

      if (tab.own) {
        moveTab(tab.id, (event.key === "ArrowRight") !== rtl ? 1 : -1);
      }

      return;
    }

    const next = { ArrowRight: rtl ? back : forward, ArrowLeft: rtl ? forward : back, Home: 0, End: last }[event.key];

    if (next !== undefined) {
      event.preventDefault();
      select(next);
    }
  }

  async function startAdding(): Promise<void> {
    adding = true;
    name = "";
    await tick();
    input?.focus();
  }

  async function finishAdding(save: boolean): Promise<void> {
    if (!adding) {
      return;
    }

    // Closed from the keyboard (not by clicking elsewhere), focus has to land somewhere.
    const hadFocus = document.activeElement === input;

    adding = false;

    if (save && name.trim().length > 0) {
      const shown = active;
      const list = await onadd(name);

      // The new list opens, unless another tab was picked while it was being saved.
      if (list !== undefined) {
        // The focus goes to its tab only if it's still nowhere (the field it was in is gone) or on the
        // tabs: not when another name is being typed, or the settings opened meanwhile.
        const focused = document.activeElement;
        const free = focused === null || focused === document.body || (strip?.contains(focused) ?? false);

        if (active === shown) {
          selectId(list.id, !adding && free);
        }

        return;
      }
    }

    if (hadFocus) {
      await tick();
      addButton?.focus();
    }
  }

  $effect(() => {
    saveDraft("new-list", adding ? name : null);
  });

  onMount(() => {
    // After the to-do input has taken the focus, as it does on opening.
    if (adding) {
      void tick().then(() => input?.focus());
    }
  });

  function onInputKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      void finishAdding(true);
    }
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      void finishAdding(false);
    }
  }
</script>

<!-- Open, not one still fading out after a pick: a click then is a click. -->
<svelte:window onpointerdowncapture={() => (menuWasOpen = document.querySelector(OPEN_MENU) !== null)} />

<!-- Index tabs sticking out of the top of the sheet. The strip only scrolls sideways; the
     bottom padding and matching negative margin leave room for the selected tab, which
     sits 2px lower to cover the sheet's edge. -->
<div
  class="relative z-10 mx-3 -mb-(--tab-join) flex scroll-px-8 items-end gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain px-2 pt-1 pb-(--tab-join) [scrollbar-width:none]"
  style:mask-image={mask}
  bind:this={strip}
  onscroll={measure}
  {onwheel}
>
  <div role="tablist" aria-label={i18n.t("lists.tabsLabel")} class="flex shrink-0 items-end gap-1">
    {#each tabs as tab, index (tab.id)}
      {@const selected = tab.id === active}
      {@const counted = count(tab.id)}
      {@const sorted = sortOf(tab.id)}
      {@const target = contextFor === tab.id || (selected && tabMenuOpen)}
      <!-- Right-click (or the menu key) for what can be done to all of a tab's to-dos at once. -->
      <ContextMenu.Root
        open={contextFor === tab.id}
        onOpenChange={(opened) => {
          if (opened) {
            contextFor = tab.id;
            hints.done("tabs");
          }
          else if (contextFor === tab.id) {
            contextFor = null;
          }
        }}
      >
        <ContextMenu.Trigger>
          {#snippet child({ props })}
            <!-- Its name, what's left there, its sort and whether it's kept here, in the app's own tooltip. -->
            <Tip label={tabTitle(tab, counted, sorted)} side="bottom">
              {#snippet children(tip)}
                <button
                  {...mergeProps(mergeProps(props, tip), {
                    onpointerdown: (event: PointerEvent) => onTabPointerDown(event, tab),
                    onclick: (event: MouseEvent) => {
                      // On the open tab, a click that closes a menu (its own, or another's) only closes it,
                      // rather than open its menu again; another tab still opens. A click that ends a drag
                      // does nothing more. From the keyboard, it's a click.
                      // A tab's right-click menu goes, whichever tab is clicked.
                      if (event.detail > 0) {
                        contextFor = null;
                      }

                      if (event.detail > 0 && ((menuWasOpen && selected) || dropped)) {
                        menuWasOpen = false;
                        dropped = false;

                        return;
                      }

                      if (selected) {
                        tabMenuAnchor = event.currentTarget as HTMLElement;
                        tabMenuOpen = true;
                        hints.done("tabs");
                      }
                      else {
                        select(index);
                      }
                    },
                    onkeydown: (event: KeyboardEvent) => onkeydown(event, index),
                  })}
                  type="button"
                  role="tab"
                  id="tab-{tab.id}"
                  aria-selected={selected}
                  aria-controls="todo-sheet"
                  aria-haspopup={selected ? "menu" : undefined}
                  aria-expanded={selected ? tabMenuOpen : undefined}
                  aria-keyshortcuts={tab.own ? "Alt+ArrowLeft Alt+ArrowRight" : undefined}
                  tabindex={selected ? 0 : -1}
                  class={[
                    "flex max-w-36 shrink-0 items-center gap-0.5 rounded-t-md border-2 border-b-0 border-border px-2.5 pt-1 pb-1 font-hand text-[18px] leading-none font-bold outline-none focus-visible:focus-ring",
                    selected && "translate-y-(--tab-join) pb-[6px] shadow-[inset_0_3px_0_var(--primary)]",
                    // With a menu open for it, it's lit up, like a row with the focus.
                    target ? "bg-(--row-focus) text-foreground" : selected ? "bg-sheet" : "bg-sheet-back text-muted-foreground hover:text-foreground",
                    // Nothing left to do there (empty, or all done): the tab steps back.
                    counted.open === 0 && !selected && !target && "border-border/50 opacity-60",
                    // Dragged, it rides above the others, under the pointer.
                    dragged === tab.id && "relative z-20 cursor-grabbing opacity-100 shadow-sticker",
                  ]}
                  style:transform={dragged === tab.id ? `translateX(${dragOffset}px)` : undefined}
                  data-quiet={counted.open === 0 ? "" : undefined}
                  data-menu-target={target ? "" : undefined}
                  data-dragging={dragged === tab.id ? "" : undefined}
                >
                  <span class="min-w-0 truncate py-px pr-0.5">{tab.label}</span>
                  {#if isKept(tab)}
                    <!-- Kept on this device: its to-dos don't sync. -->
                    <CloudOffIcon class="ml-0.5 size-3 shrink-0 opacity-60" aria-hidden="true" data-kept />
                    <span class="sr-only">, {i18n.t("lists.kept")}</span>
                  {/if}
                  {#if sorted !== "manual"}
                    {@const SortIcon = SORT_ICONS[sorted]}
                    <!-- Sorted some other way than by hand, which is why its to-dos don't drag. -->
                    <SortIcon class="ml-0.5 size-3 shrink-0 opacity-60" aria-hidden="true" />
                    <span class="sr-only">, {i18n.t("lists.sort.sorted", [sortLabel(sorted)])}</span>
                  {/if}
                  {#if selected}<ChevronDownIcon class="-mr-1.5 size-3.5 shrink-0 opacity-70" aria-hidden="true" />{/if}
                </button>
              {/snippet}
            </Tip>
          {/snippet}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <!-- Below the pointer, from where it slides sideways to stay whole in the popup (beside it,
               it could only flip, and spilled off the edge with no room either way), and no taller
               or wider than there's room for. -->
          <ContextMenu.Content
            class="z-50 max-h-(--bits-floating-available-height) min-w-52 max-w-(--bits-floating-available-width) overflow-x-hidden overflow-y-auto rounded-lg border-2 border-border bg-popover p-1 font-bold text-popover-foreground shadow-sticker outline-none"
            side="bottom"
            align="start"
            collisionPadding={8}
          >
            <SortMenu sort={sorted} onsort={next => onsort(tab.id, next)} />
            <ContextMenu.Separator class="-mx-1 my-1 h-px bg-border" />
            {@const actions = tabActions(tab, counted)}
            {#each actions as item, i (item.action)}
              {#if item.destructive && !actions[i - 1]!.destructive}
                <ContextMenu.Separator class="-mx-1 my-1 h-px bg-border" />
              {/if}
              <ContextMenu.Item
                class={[itemClass, item.destructive && "text-destructive focus:bg-destructive/10 focus:text-destructive"]}
                disabled={item.disabled}
                onSelect={() => onaction(item.action, tab.id, tab.label)}
              >
                <item.icon />
                {item.label}
              </ContextMenu.Item>
            {/each}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    {/each}
  </div>

  {#if openTab !== undefined}
    <DropdownMenu.Root bind:open={tabMenuOpen}>
      <DropdownMenu.Content
        customAnchor={tabMenuAnchor}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          tabElement(active)?.focus();
        }}
        class="min-w-52"
      >
        <SortMenu sort={sortOf(openTab.id)} onsort={next => onsort(openTab.id, next)} />
        <DropdownMenu.Separator />
        {@const actions = tabActions(openTab, count(openTab.id))}
        {#each actions as item, i (item.action)}
          {#if item.destructive && !actions[i - 1]!.destructive}
            <DropdownMenu.Separator />
          {/if}
          <DropdownMenu.Item
            variant={item.destructive ? "destructive" : "default"}
            disabled={item.disabled}
            onSelect={() => onaction(item.action, openTab.id, openTab.label)}
          >
            <item.icon />
            {item.label}
          </DropdownMenu.Item>
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/if}

  <span class="sr-only" role="status">{announcement}</span>

  {#if adding}
    <input
      bind:this={input}
      bind:value={name}
      class="w-28 shrink-0 rounded-t-md border-2 border-b-0 border-border bg-sheet px-2 py-0.5 font-hand text-[18px] font-bold outline-none placeholder:text-muted-foreground"
      placeholder={i18n.t("lists.namePlaceholder")}
      aria-label={i18n.t("lists.add")}
      maxlength={MAX_LIST_NAME_LENGTH}
      onkeydown={onInputKeydown}
      onblur={() => {
        // Clicking elsewhere adds it; the popup closing leaves it to finish next time.
        if (document.hasFocus()) {
          void finishAdding(true);
        }
      }}
    />
  {:else if lists.length < MAX_LISTS}
    <Tip label={i18n.t("lists.add")}>
      {#snippet children(tip)}
        <button
          bind:this={addButton}
          {...mergeProps(tip, { onclick: startAdding })}
          type="button"
          class="flex h-7 shrink-0 items-center rounded-t-md border-2 border-b-0 border-dashed border-border/60 px-1.5 text-muted-foreground outline-none hover:text-foreground focus-visible:focus-ring"
          aria-label={i18n.t("lists.add")}
        >
          <PlusIcon class="size-4" strokeWidth={3} />
        </button>
      {/snippet}
    </Tip>
  {/if}
</div>
