import type { TList } from "./lists";
import type { TTodo } from "./model";

import { isOneOf } from "../values";
import { extractTags } from "./tags";



/**
 * Which to-dos the popup shows: every list, the Inbox, the Today view, or a
 * single list by ID.
 */
export type TListFilter = "all" | "inbox" | "today" | (string & {});

export const BUILT_IN_FILTERS = ["all", "inbox", "today"] as const;

/** The Inbox in list pickers, where it stands for to-dos without a list. */
export const INBOX = "inbox";

/**
 * Resolves the filter to one that still has a tab, falling back to "all" when
 * the chosen list was deleted (maybe on another device), hidden or archived.
 *
 * @param filter The chosen filter.
 * @param lists The current lists.
 * @returns The filter to use.
 */
export function resolveFilter(filter: TListFilter, lists: ReadonlyArray<TList>): TListFilter {
  return isOneOf(BUILT_IN_FILTERS, filter) || lists.some(list => list.id === filter && list.state === undefined) ? filter : "all";
}

/**
 * Leaves out the to-dos put away with an archived list.
 *
 * @param todos The to-dos, in order.
 * @param lists The current lists.
 * @returns The others, in order.
 */
export function activeTodos<T extends Pick<TTodo, "list">>(todos: ReadonlyArray<T>, lists: ReadonlyArray<TList>): ReadonlyArray<T> {
  const archived = new Set(lists.filter(list => list.state === "archived").map(list => list.id));

  // None archived, the same to-dos: nothing that follows them has to change.
  return archived.size === 0 ? todos : todos.filter(todo => todo.list === null || !archived.has(todo.list));
}

/**
 * Tells which list a to-do belongs to, treating unknown lists as the Inbox
 * (a list deleted on another device before this one caught up).
 *
 * @param todo The to-do.
 * @param lists The current lists.
 * @returns The list ID, or `null` for the Inbox.
 */
export function listOf(todo: Pick<TTodo, "list">, lists: ReadonlyArray<TList>): string | null {
  return lists.some(list => list.id === todo.list) ? todo.list : null;
}

/**
 * What a list tab's menu does to all of its to-dos at once, or to the list: hide or archive it, keep
 * it on this device or sync it again, or delete it.
 */
export type TListAction = "complete" | "erase" | "delete" | "hide" | "archive" | "keep" | "sync";

export type TViewOptions = {
  filter: TListFilter;
  /** Only to-dos with this tag, or `null` for all. */
  tag: string | null;
  lists: ReadonlyArray<TList>;
  /** Decides what's in the Today view (see `time/today.ts`). */
  isToday?: (todo: TTodo) => boolean;
};

/**
 * Picks the to-dos to show for a list filter and an optional tag.
 *
 * @param todos All to-dos, in order.
 * @param options The filter, tag and lists.
 * @returns The matching to-dos, in order.
 */
export function filterTodos(todos: ReadonlyArray<TTodo>, options: TViewOptions): Array<TTodo> {
  const filter = resolveFilter(options.filter, options.lists);

  // An archived list's to-dos have no tab to show in, and the views across lists leave them out.
  return activeTodos(todos, options.lists).filter((todo) => {
    if (options.tag !== null && !extractTags(todo.text).includes(options.tag)) {
      return false;
    }

    switch (filter) {
      case "all":
        return true;

      case "inbox":
        return listOf(todo, options.lists) === null;

      case "today":
        return options.isToday?.(todo) ?? false;

      default:
        return listOf(todo, options.lists) === filter;
    }
  });
}

/** Text folded for searching, by text: each to-do's is folded once, not again at every key. */
const folded = new Map<string, string>();
const FOLDED_LIMIT = 5000;

/**
 * Folds text for searching: lower case, without accents, so "cafe" finds "Café".
 *
 * @param text The text.
 * @returns The folded text.
 */
function fold(text: string): string {
  let result = folded.get(text);

  if (result === undefined) {
    // Kept to a size: past it, the to-dos edited since start over.
    if (folded.size >= FOLDED_LIMIT) {
      folded.clear();
    }

    result = text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
    folded.set(text, result);
  }

  return result;
}

/**
 * Picks the to-dos a search finds: those with every word of it in their text,
 * or in the title or address of the page they were captured from. A hidden
 * to-do keeps its text to itself, so a search never finds it.
 *
 * @param todos The to-dos, in order.
 * @param query What was typed in the search; blank finds every to-do.
 * @returns The ones found, in order (the same array for a blank search).
 */
export function searchTodos<T extends Pick<TTodo, "text" | "hidden" | "source">>(todos: ReadonlyArray<T>, query: string): ReadonlyArray<T> {
  const words = fold(query).split(/\s+/u).filter(word => word !== "");

  if (words.length === 0) {
    return todos;
  }

  return todos.filter((todo) => {
    if (todo.hidden) {
      return false;
    }

    const haystack = fold([todo.text, todo.source?.title ?? "", todo.source?.url ?? ""].join("\n"));

    return words.every(word => haystack.includes(word));
  });
}

/**
 * Tells which list new to-dos go to for the current filter.
 *
 * @param filter The current filter.
 * @param lists The current lists.
 * @returns The list ID, or `null` for the Inbox.
 */
export function listForNew(filter: TListFilter, lists: ReadonlyArray<TList>): string | null {
  const resolved = resolveFilter(filter, lists);

  return isOneOf(BUILT_IN_FILTERS, resolved) ? null : resolved;
}

/**
 * Puts pinned to-dos first, each group keeping its order.
 *
 * @param todos The to-dos, in list order.
 * @returns The pinned ones, then the rest.
 */
export function pinnedFirst<T extends { pinned: boolean }>(todos: ReadonlyArray<T>): Array<T> {
  return [...todos.filter(todo => todo.pinned), ...todos.filter(todo => !todo.pinned)];
}

/**
 * Chooses which neighbor a moved to-do is placed against: one in its own
 * group (pinned or not), since the other group is sorted apart and placing
 * against it would put the to-do somewhere else than where it was dropped.
 *
 * @param list The to-dos as shown, with the moved one at its new place.
 * @param index Where the moved one is.
 * @returns Place it after or before that neighbor, or `null` when it's alone.
 */
export function moveAnchor(list: ReadonlyArray<{ id: string; pinned: boolean }>, index: number): { after: string } | { before: string } | null {
  const todo = list[index];
  const previous = list[index - 1];
  const next = list[index + 1];

  if (todo === undefined) {
    return null;
  }

  if (previous !== undefined && previous.pinned === todo.pinned) {
    return { after: previous.id };
  }

  if (next !== undefined && next.pinned === todo.pinned) {
    return { before: next.id };
  }

  return previous !== undefined ? { after: previous.id } : next !== undefined ? { before: next.id } : null;
}
