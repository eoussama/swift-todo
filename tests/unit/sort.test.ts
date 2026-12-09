import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SUB_GRACE_MS, SubMenu } from "~/lib/components/sub-menu.svelte";
import { parseBackup } from "~/lib/export/backup";
import { BACKUP_APP } from "~/lib/export/formats";
import { DEFAULT_PREFS, mergePrefs, parsePrefs } from "~/lib/prefs/prefs";
import { decodeFields } from "~/lib/todos/model";
import { DEFAULT_SORT, parseSorts, SORTS, sortTodos, withSort } from "~/lib/todos/sort";
import { TodoStore } from "~/lib/todos/todos.svelte";

import { createDevice } from "./helpers";



type TItem = { id: string; text: string; createdAt: number; due: string | null; done: boolean; doneAt: number | null; updatedAt: number };

const item = (id: string, text: string, createdAt: number, due: string | null = null): TItem => ({ id, text, createdAt, due, done: false, doneAt: null, updatedAt: createdAt });
const ids = (todos: ReadonlyArray<TItem>): Array<string> => todos.map(todo => todo.id);

describe("sortTodos", () => {
  // In their order by hand: c was dragged above a and b.
  const todos = [
    item("c", "item 10", 3, "2026-12-01T09:00"),
    item("a", "Banana", 1, "2026-12-01"),
    item("b", "apple", 2),
    item("d", "item 9", 2, "2026-11-30T18:00"),
  ];

  it("keeps the order by hand, as a copy", () => {
    const sorted = sortTodos(todos, "manual");

    expect(ids(sorted)).toEqual(["c", "a", "b", "d"]);
    expect(sorted).not.toBe(todos);
  });

  it("sorts by when they were added, ties keeping their order by hand", () => {
    expect(ids(sortTodos(todos, "newest"))).toEqual(["c", "b", "d", "a"]);
    expect(ids(sortTodos(todos, "oldest"))).toEqual(["a", "b", "d", "c"]);
  });

  it("sorts by due date, soonest first, a date alone before a time that day, undated last", () => {
    expect(ids(sortTodos(todos, "due"))).toEqual(["d", "a", "c", "b"]);
    expect(ids(sortTodos([item("x", "", 1), item("y", "", 2), item("z", "", 3, "2026-01-01")], "due"))).toEqual(["z", "x", "y"]);
    expect(ids(sortTodos([item("x", "", 1, "2026-01-01"), item("y", "", 2, "2026-01-01")], "due"))).toEqual(["x", "y"]);
    expect(ids(sortTodos([item("late", "", 1, "2026-02-01"), item("early", "", 2, "2026-01-01")], "due"))).toEqual(["early", "late"]);
    expect(ids(sortTodos([item("early", "", 1, "2026-01-01"), item("late", "", 2, "2026-02-01")], "due"))).toEqual(["early", "late"]);
  });

  it("sorts by name, ignoring case and reading numbers as numbers", () => {
    expect(ids(sortTodos(todos, "alpha"))).toEqual(["b", "a", "d", "c"]);
  });

  it("sorts by when they were done, most recently first, then the open ones in their order", () => {
    const done = (id: string, doneAt: number | null, updatedAt = 0): TItem => ({ ...item(id, id, 1), done: true, doneAt, updatedAt });

    // One done before the date was noted goes by its last change.
    expect(ids(sortTodos([item("open1", "", 1), done("first", 100), item("open2", "", 2), done("last", 300), done("before", null, 200)], "done"))).toEqual(["last", "before", "first", "open1", "open2"]);
    expect(ids(sortTodos([done("x", 5), done("y", 5)], "done"))).toEqual(["x", "y"]);
    // Whichever way round they come.
    expect(ids(sortTodos([done("d", 1), item("o", "", 1)], "done"))).toEqual(["d", "o"]);
    expect(ids(sortTodos([item("o", "", 1), done("d", 1)], "done"))).toEqual(["d", "o"]);
  });

  it("leaves what it's given alone", () => {
    const before = ids(todos);

    for (const sort of SORTS) {
      sortTodos(todos, sort);
    }

    expect(ids(todos)).toEqual(before);
  });
});

describe("parseSorts", () => {
  it("keeps known sorts other than by hand, and drops the rest", () => {
    expect(parseSorts({ all: "due", inbox: "manual", home01: "alpha", work: "sideways", x: 3 })).toEqual({ all: "due", home01: "alpha" });
    expect(parseSorts(null)).toEqual({});
    expect(parseSorts(["due"])).toEqual({});
  });

  it("keeps no more than there could be lists and views", () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`l${index}`, "newest"]));

    expect(Object.keys(parseSorts(many))).toHaveLength(32);
  });
});

describe("withSort", () => {
  const keep = (id: string): boolean => id !== "gone";

  it("sets one list's sort, keeping the others", () => {
    expect(withSort({ all: "due" }, "home01", "alpha", keep)).toEqual({ all: "due", home01: "alpha" });
    expect(withSort({ all: "due" }, "all", "newest", keep)).toEqual({ all: "newest" });
  });

  it("drops a list going back to by hand, and lists that are gone", () => {
    expect(withSort({ all: "due", gone: "alpha" }, "all", DEFAULT_SORT, keep)).toEqual({});
    expect(withSort({ gone: "alpha" }, "inbox", "oldest", keep)).toEqual({ inbox: "oldest" });
  });
});

describe("sorts in settings", () => {
  it("start empty, and are read and written like any other setting", () => {
    expect(DEFAULT_PREFS.sorts).toEqual({});
    expect(parsePrefs({ sorts: { all: "due", inbox: "nope" } }).sorts).toEqual({ all: "due" });
    expect(parsePrefs({ sorts: "due" }).sorts).toEqual({});
    expect(mergePrefs({ skin: "chalk", future: 1 }, { sorts: { all: "alpha" } })).toEqual({ skin: "chalk", future: 1, sorts: { all: "alpha" } });
  });
});

describe("subMenu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("closes a moment after the pointer leaves its item and the submenu", () => {
    const sub = new SubMenu();

    sub.open = true;
    sub.trigger.onpointerenter();
    sub.trigger.onpointerleave();
    vi.advanceTimersByTime(SUB_GRACE_MS - 1);
    expect(sub.open).toBe(true);

    vi.advanceTimersByTime(1);
    expect(sub.open).toBe(false);
  });

  it("stays open while the pointer crosses over to the submenu, or back", () => {
    const sub = new SubMenu();

    sub.open = true;
    sub.trigger.onpointerenter();
    sub.trigger.onpointerleave();
    sub.content.onpointerenter();
    vi.advanceTimersByTime(SUB_GRACE_MS * 2);
    expect(sub.open).toBe(true);

    sub.content.onpointerleave();
    sub.trigger.onpointerenter();
    vi.advanceTimersByTime(SUB_GRACE_MS * 2);
    expect(sub.open).toBe(true);

    // Leaving the submenu for nowhere closes it.
    sub.trigger.onpointerleave();
    sub.content.onpointerenter();
    sub.content.onpointerleave();
    vi.advanceTimersByTime(SUB_GRACE_MS);
    expect(sub.open).toBe(false);
  });

  it("waits only from the last time the pointer left, and stops waiting when it goes away", () => {
    const sub = new SubMenu();

    sub.open = true;
    sub.trigger.onpointerleave();
    vi.advanceTimersByTime(SUB_GRACE_MS - 50);
    sub.content.onpointerleave();
    vi.advanceTimersByTime(SUB_GRACE_MS - 1);
    expect(sub.open).toBe(true);

    sub.dispose();
    vi.advanceTimersByTime(SUB_GRACE_MS);
    expect(sub.open).toBe(true);
  });
});

describe("todoStore sorts", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sorts each list on its own, by hand until told otherwise, on every device", async () => {
    const device = createDevice();
    const store = new TodoStore(device.repository);

    await store.start();

    const home = await store.addList("Home");

    expect(store.sort).toBe("manual");
    expect(store.sortOf(home!.id)).toBe("manual");

    await store.setSort("all", "due");
    await store.setSort(home!.id, "alpha");

    expect(store.sort).toBe("due");
    expect(store.sortOf(home!.id)).toBe("alpha");
    expect(store.sortOf("inbox")).toBe("manual");

    // Sorting another keeps the lists still there.
    await store.setSort("inbox", "oldest");
    expect(store.sortOf(home!.id)).toBe("alpha");
    await store.setSort("inbox", "manual");

    await store.setFilter(home!.id);
    expect(store.sort).toBe("alpha");

    // Synced, like the rest of the settings.
    await device.repository.flush();

    const phone = createDevice({ sync: device.sync });

    expect((await phone.repository.load()).prefs.sorts).toEqual({ all: "due", [home!.id]: "alpha" });
  });

  it("writes nothing when the sort doesn't change, and forgets deleted lists", async () => {
    const device = createDevice();
    const store = new TodoStore(device.repository);

    await store.start();

    const home = await store.addList("Home");

    await store.setSort(home!.id, "newest");
    await store.deleteList(home!.id);

    const save = vi.spyOn(device.repository, "savePrefs");

    await store.setSort("all", "manual");
    expect(save).not.toHaveBeenCalled();

    await store.setSort("today", "due");
    expect(store.prefs.sorts).toEqual({ today: "due" });
  });
});

describe("done date", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("notes when a to-do is checked off, keeps it while it stays done, and forgets it once unchecked", async () => {
    const device = createDevice();
    const repository = device.repository;
    const todo = await repository.add("Ship it");
    const of = async () => (await repository.load()).todos[0]!;

    expect((await of()).doneAt).toBeNull();

    device.clock.now = 2_000_000;
    await repository.update(todo.id, { done: true });
    expect((await of()).doneAt).toBe(2_000_000);
    expect(device.sync.data.get(`t:${todo.id}`) ?? (device.local.data.get("outbox") as Record<string, { record: unknown }>)[todo.id]!.record).toMatchObject({ f: 2_000_000 });

    // Edited while done, it keeps when it was done.
    device.clock.now = 3_000_000;
    await repository.update(todo.id, { text: "Ship it today" });
    expect((await of()).doneAt).toBe(2_000_000);

    await repository.update(todo.id, { done: false });
    expect((await of()).doneAt).toBeNull();

    // Given, as by undo, it's that.
    await repository.update(todo.id, { done: true, doneAt: 1_500_000 });
    expect((await of()).doneAt).toBe(1_500_000);
  });

  it("reads a malformed done date as none, and keeps it in a backup", () => {
    expect(decodeFields({ t: "x", d: 1, p: "a0", c: 1, u: 1, f: "soon" } as never).doneAt).toBeNull();
    expect(decodeFields({ t: "x", d: 1, p: "a0", c: 1, u: 1, f: -5 } as never).doneAt).toBeNull();

    const preview = parseBackup(JSON.stringify({ app: BACKUP_APP, version: 2, todos: [{ id: "a1", text: "Done", position: "a0", done: true, doneAt: 1_234 }] }));

    expect(preview.data.todos[0]?.doneAt).toBe(1_234);
  });
});
