import type { TTodo } from "./model";

import { normalizeTodoText } from "./model";



// Two texts are the same to-do when they read the same: spacing and case aside.
function key(text: string): string {
  return normalizeTodoText(text).toLocaleLowerCase();
}

/**
 * Indexes the open to-dos by their text, so the one being written can be
 * looked up as it's typed without going through them all each time. Hidden
 * ones are left out: saying one is there would give its text away.
 *
 * @param todos The to-dos to look through, in order.
 * @returns The open ones with each text, in order.
 */
export function indexTodos<T extends Pick<TTodo, "text" | "done" | "hidden">>(todos: ReadonlyArray<T>): Map<string, Array<T>> {
  const index = new Map<string, Array<T>>();

  for (const todo of todos) {
    const text = key(todo.text);

    if (!todo.done && !todo.hidden) {
      index.set(text, [...index.get(text) ?? [], todo]);
    }
  }

  return index;
}

/**
 * Finds an open to-do with the same text as the one being written, so the
 * input can say it's already there.
 *
 * @param text The text being written, as it would be added.
 * @param index The to-dos, from {@link indexTodos}.
 * @param prefer Which to give first when there are several, like those on the open list.
 * @returns The first such to-do, preferred ones first, or `null`.
 */
export function findDuplicate<T>(text: string, index: ReadonlyMap<string, ReadonlyArray<T>>, prefer: (todo: T) => boolean = () => false): T | null {
  const wanted = key(text);
  const found = wanted === "" ? [] : index.get(wanted) ?? [];

  return found.find(prefer) ?? found[0] ?? null;
}
