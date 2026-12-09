import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TodoStore } from "~/lib/todos/todos.svelte";
import { searchTodos } from "~/lib/todos/view";

import { createDevice } from "./helpers";



const found = (todos: ReadonlyArray<{ text: string }>): Array<string> => todos.map(todo => todo.text);

describe("searchTodos", () => {
  const todo = (text: string, extra: { hidden?: boolean; source?: { url: string; title: string | null } | null } = {}) => ({ text, hidden: false, source: null, ...extra });
  const todos = [
    todo("Buy milk #home"),
    todo("Café with Sam"),
    todo("Read the pull request", { source: { url: "https://github.com/a/b/pull/1", title: "Fix the login" } }),
    todo("Wifi password hunter2", { hidden: true }),
    todo("Untitled page", { source: { url: "https://example.org/x", title: null } }),
  ];

  it("finds every word, in any case and without accents, in the text or the page it came from", () => {
    expect(found(searchTodos(todos, "MILK"))).toEqual(["Buy milk #home"]);
    expect(found(searchTodos(todos, "cafe sam"))).toEqual(["Café with Sam"]);
    expect(found(searchTodos(todos, "café"))).toEqual(["Café with Sam"]);
    expect(found(searchTodos(todos, "milk sam"))).toEqual([]);
    expect(found(searchTodos(todos, "login"))).toEqual(["Read the pull request"]);
    expect(found(searchTodos(todos, "github"))).toEqual(["Read the pull request"]);
    expect(found(searchTodos(todos, "example.org"))).toEqual(["Untitled page"]);
    expect(found(searchTodos(todos, "#home"))).toEqual(["Buy milk #home"]);
  });

  it("keeps the text folded for searching to a size, still finding once it starts over", () => {
    const many = Array.from({ length: 5001 }, (_, i) => ({ text: `Item ${i}`, hidden: false, source: null }));

    expect(found(searchTodos(many, "item 5000"))).toEqual(["Item 5000"]);
    expect(found(searchTodos(many, "item 4999"))).toEqual(["Item 4999"]);
  });

  it("never finds a hidden to-do by its text, and leaves the list alone for a blank search", () => {
    expect(found(searchTodos(todos, "hunter2"))).toEqual([]);
    expect(found(searchTodos(todos, "wifi"))).toEqual([]);
    expect(searchTodos(todos, "   ")).toBe(todos);
    expect(searchTodos(todos, "")).toBe(todos);
  });
});

describe("searching the store", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("finds to-dos in the current list, and says how many more are in the others", async () => {
    const device = createDevice();
    const store = new TodoStore(device.repository);

    await store.start();

    const work = await store.addList("Work");

    await store.add("Milk");
    await store.add("Oat milk", { list: work!.id });
    await store.add("Bread");

    expect(store.found).toEqual(store.visible);
    expect(store.foundElsewhere).toBe(0);

    store.setSearching(true);
    store.query = "milk";
    expect(found(store.found)).toEqual(["Milk", "Oat milk"]);
    // Everything is in All already.
    expect(store.foundElsewhere).toBe(0);
    // The header still counts the whole list.
    expect(store.visible).toHaveLength(3);

    await store.setFilter("inbox");
    expect(found(store.found)).toEqual(["Milk"]);
    expect(store.foundElsewhere).toBe(1);

    store.query = "  ";
    expect(store.foundElsewhere).toBe(0);

    // Leaving the search clears it.
    store.query = "bread";
    store.setSearching(false);
    expect(store.searching).toBe(false);
    expect(store.query).toBe("");
    expect(found(store.found)).toEqual(["Milk", "Bread"]);

    // Turning it on keeps what's typed.
    store.query = "x";
    store.setSearching(true);
    expect(store.query).toBe("x");
  });
});
