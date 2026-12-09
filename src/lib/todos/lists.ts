import { isObject } from "@eoussama/core";
import { customAlphabet } from "nanoid";

import { BUILT_IN_FILTERS } from "./view";



/**
 * A list put away. Hidden, it has no tab, but its to-dos still show in All and
 * Today, remind and count. Archived, its to-dos are put away with it: in no
 * view, and they don't remind or count, until it's brought back.
 */
export type TListState = "hidden" | "archived";

/** A user list ("collection"). The Inbox is implicit: to-dos without a list. */
export type TList = {
  id: string;
  name: string;
  /** Optional emoji shown before the name. */
  emoji: string | null;
  /** Put away (see {@link TListState}); absent while it has its tab. */
  state?: TListState;
  /** Stored fields this version doesn't know, written back as they were. */
  extra?: Record<string, unknown>;
};

/** Stored shape of a list, with short keys. */
type TListRecord = { i: string; n: string; e?: string; s?: "h" | "a" };

// How each state is stored, and read back.
const STATE_CODES: Readonly<Record<TListState, "h" | "a">> = Object.freeze({ hidden: "h", archived: "a" });

/**
 * The stored code of a list's state.
 *
 * @param state The state, as a list (or a backup) has it.
 * @returns Its code, or `undefined` for a list on show or a state this version doesn't know.
 */
export function encodeListState(state: unknown): "h" | "a" | undefined {
  return state === "hidden" || state === "archived" ? STATE_CODES[state] : undefined;
}

// The state a stored code stands for; one this version doesn't know leaves the list on show.
function decodeListState(code: unknown): TListState | undefined {
  return (Object.keys(STATE_CODES) as Array<TListState>).find(state => STATE_CODES[state] === code);
}

/** List IDs: short lowercase letters and digits, never a built-in view's name. */
const LIST_ID_PATTERN = /^[0-9a-z]{1,24}$/;
const RESERVED_IDS = new Set<string>(BUILT_IN_FILTERS);

/** Longest emoji kept, in UTF-16 units; enough for flags and family emoji. */
const MAX_EMOJI_LENGTH = 24;

export const MAX_LISTS = 20;
export const MAX_LIST_NAME_LENGTH = 32;

/**
 * A list's name as menus and tabs show it, after its emoji.
 *
 * @param list The list.
 * @returns "🏠 Home", or "Home" without an emoji.
 */
export function listLabel(list: Pick<TList, "name" | "emoji">): string {
  return list.emoji === null ? list.name : `${list.emoji} ${list.name}`;
}

/** Creates a list ID, short since every to-do in the list stores it. */
export const createListId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 6);

/**
 * Cleans up a list name: single spaces, trimmed and cut to the maximum length.
 *
 * @param name The name as typed.
 * @returns The name to store; empty when nothing is left.
 */
export function normalizeListName(name: string): string {
  return Array.from(name.replace(/\s+/gu, " ").trim()).slice(0, MAX_LIST_NAME_LENGTH).join("").trim();
}

/**
 * Keeps only the first character (grapheme) of an emoji field.
 *
 * @param emoji The emoji as typed.
 * @returns A single grapheme, or `null` when empty.
 */
export function normalizeEmoji(emoji: string | null | undefined): string | null {
  const trimmed = emoji?.trim() ?? "";

  if (trimmed.length === 0) {
    return null;
  }

  // A non-empty string always has a first grapheme.
  const [first] = new Intl.Segmenter().segment(trimmed);

  return first!.segment.length <= MAX_EMOJI_LENGTH ? first!.segment : null;
}

/**
 * Reads the stored lists document, skipping malformed or duplicate entries.
 *
 * @param value The stored value.
 * @returns The lists, in order.
 */
export function parseLists(value: unknown): Array<TList> {
  if (!Array.isArray(value)) {
    return [];
  }

  const lists: Array<TList> = [];
  const seen = new Set<string>();

  for (const entry of value) {
    if (!isObject(entry) || typeof entry.i !== "string" || !LIST_ID_PATTERN.test(entry.i) || RESERVED_IDS.has(entry.i) || typeof entry.n !== "string" || seen.has(entry.i)) {
      continue;
    }

    const name = normalizeListName(entry.n);

    if (name.length === 0) {
      continue;
    }

    const { i: id, n: _name, e: emoji, s: code, ...rest } = entry;
    const state = decodeListState(code);
    // A state a newer version wrote, unknown here, is kept as it was, like its other fields.
    const extra = state === undefined && code !== undefined ? { ...rest, s: code } : rest;

    seen.add(id);
    lists.push({
      id,
      name,
      emoji: normalizeEmoji(typeof emoji === "string" ? emoji : null),
      ...(state === undefined ? {} : { state }),
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
    });

    if (lists.length === MAX_LISTS) {
      break;
    }
  }

  return lists;
}

/**
 * Converts lists to their stored shape.
 *
 * @param lists The lists, in order.
 * @returns The value to store.
 */
export function encodeLists(lists: ReadonlyArray<TList>): Array<TListRecord> {
  return lists.map(list => ({
    ...list.extra,
    i: list.id,
    n: list.name,
    ...(list.emoji === null ? {} : { e: list.emoji }),
    ...(list.state === undefined ? {} : { s: encodeListState(list.state) }),
  }));
}

/**
 * The lists that have a tab: not hidden or archived.
 *
 * @param lists Every list, in order.
 * @returns The lists on show, in order.
 */
export function shownLists<T extends Pick<TList, "state">>(lists: ReadonlyArray<T>): Array<T> {
  return lists.filter(list => list.state === undefined);
}

/**
 * The lists a to-do can be filed in: all but archived ones.
 *
 * @param lists Every list, in order.
 * @returns The lists, in order.
 */
export function openLists<T extends Pick<TList, "state">>(lists: ReadonlyArray<T>): Array<T> {
  return lists.filter(list => list.state !== "archived");
}

/**
 * Puts a list away, or brings it back.
 *
 * @param lists Every list, in order.
 * @param id The list.
 * @param state Hidden or archived, or `null` to give it its tab back.
 * @returns The lists, in the same order.
 */
export function withListState(lists: ReadonlyArray<TList>, id: string, state: TListState | null): Array<TList> {
  return lists.map((list) => {
    if (list.id !== id) {
      return list;
    }

    // Put away or back here, a state a newer version wrote no longer holds.
    const { state: _state, extra, ...rest } = list;
    const { s: _code, ...others } = extra ?? {};
    const kept = Object.keys(others).length > 0 ? { ...rest, extra: others } : rest;

    return state === null ? kept : { ...kept, state };
  });
}

/**
 * Puts the lists on show in a new order, keeping the hidden and archived ones
 * where they were among them.
 *
 * @param lists Every list, in order.
 * @param order The IDs of the lists on show, in their new order.
 * @returns Every list, in the new order; unchanged when `order` isn't the lists on show.
 */
export function reorderShown(lists: ReadonlyArray<TList>, order: ReadonlyArray<string>): Array<TList> {
  const shown = shownLists(lists);
  const byId = new Map(shown.map(list => [list.id, list]));

  if (order.length !== shown.length || new Set(order).size !== order.length || !order.every(id => byId.has(id))) {
    return [...lists];
  }

  let next = 0;

  return lists.map(list => (list.state === undefined ? byId.get(order[next++]!)! : list));
}

/**
 * Moves an ID to another place in an order, as a tab dragged or moved with the keyboard.
 *
 * @param order The IDs, in order.
 * @param id The one to move.
 * @param index Where it goes, among the others; kept within the ends.
 * @returns The new order; the same one when `id` isn't in it.
 */
export function moveInOrder<T extends string>(order: ReadonlyArray<T>, id: T, index: number): Array<T> {
  if (!order.includes(id)) {
    return [...order];
  }

  const others = order.filter(entry => entry !== id);

  others.splice(Math.max(0, Math.min(index, others.length)), 0, id);

  return others;
}
