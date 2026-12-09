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
  import { listLabel, MAX_LIST_NAME_LENGTH, MAX_LISTS, shownLists } from "@/lib/todos/lists";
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
  };

  const { lists, active, onselect, onadd, count, onaction, sortOf, onsort, onDevice, syncAvailable }: Props = $props();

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

  // A tab's tooltip: its name, how it's sorted (if not by hand), and whether it's kept on this device.
  function tabTitle(tab: TTab, sorted: TSort): string {
    return [
      tab.label,
      ...(sorted === "manual" ? [] : [i18n.t("lists.sort.sorted", [sortLabel(sorted)])]),
      ...(isKept(tab) ? [i18n.t("lists.kept")] : []),
    ].join(" · ");
  }

  // The open tab, clicked again (or Enter on it), opens its menu below it.
  let tabMenuOpen = $state(false);
  let tabMenuAnchor = $state<HTMLElement | null>(null);

  const itemClass = "flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

  type TTab = { id: TListFilter; label: string; own: boolean };

  // The lists with a tab: hidden and archived ones have none.
  const shown = $derived(shownLists(lists));

  const tabs = $derived<Array<TTab>>([
    { id: "all", label: i18n.t("lists.all"), own: false },
    { id: "today", label: i18n.t("focus.today"), own: false },
    { id: "inbox", label: i18n.t("lists.inbox"), own: false },
    ...shown.map(list => ({ id: list.id, label: listLabel(list), own: true })),
  ]);
  const openTab = $derived(tabs.find(tab => tab.id === active));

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

  const tabElement = (id: string): HTMLElement | null => strip?.querySelector<HTMLElement>(`#tab-${CSS.escape(id)}`) ?? null;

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
  const tabIds = $derived(tabs.map(tab => tab.id).join(" "));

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
  function onkeydown(event: KeyboardEvent, index: number): void {
    const last = tabs.length - 1;
    const forward = index === last ? 0 : index + 1;
    const back = index === 0 ? last : index - 1;
    const rtl = getComputedStyle(event.currentTarget as Element).direction === "rtl";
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
      <!-- Right-click (or the menu key) for what can be done to all of a tab's to-dos at once. -->
      <ContextMenu.Root onOpenChange={opened => opened && hints.done("tabs")}>
        <ContextMenu.Trigger>
          {#snippet child({ props })}
            <button
              {...mergeProps(props, {
                onclick: (event: MouseEvent) => {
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
              tabindex={selected ? 0 : -1}
              class={[
                "flex max-w-36 shrink-0 items-center gap-0.5 rounded-t-md border-2 border-b-0 border-border px-2.5 pt-1 pb-1 font-hand text-[18px] leading-none font-bold outline-none focus-visible:focus-ring",
                selected ? "translate-y-(--tab-join) bg-sheet pb-[6px] shadow-[inset_0_3px_0_var(--primary)]" : "bg-sheet-back text-muted-foreground hover:text-foreground",
                // Nothing left to do there (empty, or all done): the tab steps back.
                counted.open === 0 && !selected && "border-border/50 opacity-60",
              ]}
              data-quiet={counted.open === 0 ? "" : undefined}
              title={tabTitle(tab, sorted)}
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
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content
            class="z-50 min-w-52 rounded-lg border-2 border-border bg-popover p-1 font-bold text-popover-foreground shadow-sticker outline-none"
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
          tabMenuAnchor?.focus();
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
