import type { TList } from "~/lib/todos/lists";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { findDuplicate, indexTodos } from "~/lib/todos/duplicates";
import { DEFAULT_SYNC_LIMITS } from "~/lib/todos/limits";
import { encodeLists, encodeListState, moveInOrder, openLists, parseLists, reorderShown, shownLists, withListState } from "~/lib/todos/lists";
import { DEVICE_LISTS_KEY, readDeviceLists } from "~/lib/todos/sync-repository";
import { TodoStore } from "~/lib/todos/todos.svelte";
import { activeTodos, filterTodos, resolveFilter } from "~/lib/todos/view";

import { createDevice } from "./helpers";



const work: TList = { id: "work01", name: "Work", emoji: null };
const home: TList = { id: "home01", name: "Home", emoji: "🏠", state: "hidden" };
const old: TList = { id: "old001", name: "Old", emoji: null, state: "archived" };
const lists = [work, home, old];

function todo(text: string, list: string | null, more: Record<string, unknown> = {}) {
  return { id: text, text, list, done: false, hidden: false, ...more } as never;
}

describe("lists put away", () => {
  it("stores a hidden or archived list as such, and reads it back", () => {
    const stored = encodeLists(lists);

    expect(stored).toEqual([{ i: "work01", n: "Work" }, { i: "home01", n: "Home", e: "🏠", s: "h" }, { i: "old001", n: "Old", s: "a" }]);
    expect(parseLists(stored)).toEqual(lists);
    // A list on show, or a state this version doesn't know, has no code.
    expect([encodeListState(undefined), encodeListState("pinned")]).toEqual([undefined, undefined]);
    // A state a newer version wrote, unknown here, leaves the list on show, and is written back as it was.
    const newer = parseLists([{ i: "next01", n: "Next", s: "z", q: 1 }]);

    expect(newer).toEqual([{ id: "next01", name: "Next", emoji: null, extra: { s: "z", q: 1 } }]);
    expect(encodeLists(newer)).toEqual([{ i: "next01", n: "Next", s: "z", q: 1 }]);
    // Put away or back here, it no longer holds; other fields stay.
    expect(withListState(newer, "next01", "hidden")).toEqual([{ id: "next01", name: "Next", emoji: null, state: "hidden", extra: { q: 1 } }]);
    expect(withListState(parseLists([{ i: "next01", n: "Next", s: "z" }]), "next01", null)).toEqual([{ id: "next01", name: "Next", emoji: null }]);
  });

  it("gives tabs to lists on show only, and files to-dos in any list but an archived one", () => {
    expect(shownLists(lists)).toEqual([work]);
    expect(openLists(lists)).toEqual([work, home]);
  });

  it("puts a list away, and brings it back", () => {
    expect(withListState(lists, "work01", "archived")[0]).toEqual({ ...work, state: "archived" });
    expect(withListState(lists, "home01", null)[1]).toEqual({ id: "home01", name: "Home", emoji: "🏠" });
    expect(withListState(lists, "nope", null)).toEqual(lists);
  });

  it("opens only lists on show, and leaves an archived list's to-dos out of every view", () => {
    expect(resolveFilter("work01", lists)).toBe("work01");
    expect(resolveFilter("home01", lists)).toBe("all");
    expect(resolveFilter("old001", lists)).toBe("all");

    const todos = [todo("a", null), todo("b", "work01"), todo("c", "home01"), todo("d", "old001"), todo("e", "gone01")];

    expect(activeTodos(todos, lists).map(item => (item as { text: string }).text)).toEqual(["a", "b", "c", "e"]);
    expect(activeTodos(todos, [work])).toEqual(todos);

    const view = (filter: string): Array<string> => filterTodos(todos, { filter, tag: null, lists, isToday: () => true }).map(item => item.text);

    expect(view("all")).toEqual(["a", "b", "c", "e"]);
    expect(view("today")).toEqual(["a", "b", "c", "e"]);
    // The Inbox has the to-dos of lists that are gone, not of those put away.
    expect(view("inbox")).toEqual(["a", "e"]);
  });

  it("reorders the lists on show, leaving the others where they are", () => {
    const more: Array<TList> = [work, home, { id: "play01", name: "Play", emoji: null }, old, { id: "read01", name: "Read", emoji: null }];

    expect(reorderShown(more, ["read01", "work01", "play01"]).map(list => list.id)).toEqual(["read01", "home01", "work01", "old001", "play01"]);
    // Anything but the lists on show, each once, changes nothing.
    expect(reorderShown(more, ["read01", "work01"])).toEqual(more);
    expect(reorderShown(more, ["read01", "read01", "work01"])).toEqual(more);
    expect(reorderShown(more, ["read01", "home01", "work01"])).toEqual(more);
  });

  it("moves an ID along an order, within its ends", () => {
    expect(moveInOrder(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveInOrder(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveInOrder(["a", "b", "c"], "b", -3)).toEqual(["b", "a", "c"]);
    expect(moveInOrder(["a", "b", "c"], "b", 9)).toEqual(["a", "c", "b"]);
    expect(moveInOrder(["a", "b"], "z", 0)).toEqual(["a", "b"]);
  });
});

describe("duplicates", () => {
  it("finds an open to-do with the same text, spacing and case aside", () => {
    const todos = [todo("Buy milk", null, { done: true }), todo("Secret", null, { hidden: true }), todo("Buy  MILK", "work01"), todo("buy milk", null)];
    const index = indexTodos(todos);

    // The first open one with that text.
    expect(findDuplicate(" buy milk ", index)).toBe(todos[2]);
    // Done ones are done; hidden ones keep their text to themselves.
    expect(findDuplicate("secret", index)).toBeNull();
    expect(findDuplicate("Buy bread", index)).toBeNull();
    expect(findDuplicate("   ", indexTodos([todo("", null)]))).toBeNull();
    // One on the open list comes first.
    expect(findDuplicate("buy milk", index, item => item === todos[3])).toBe(todos[3]);
    expect(findDuplicate("buy milk", index, () => false)).toBe(todos[2]);
  });
});

describe("lists kept on the device", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the stored lists, skipping anything that isn't one", () => {
    expect(readDeviceLists(["a", 1, "b"])).toEqual(new Set(["a", "b"]));
    expect(readDeviceLists("a")).toEqual(new Set());
  });

  it("keeps a list's to-dos on the device, new ones and ones moved in too, and syncs them again", async () => {
    const device = createDevice();
    const repository = device.repository;
    const [inList, other] = await repository.addMany([{ text: "In it", fields: { list: "work01" } }, { text: "Elsewhere" }]);

    await repository.setListSynced("work01", false);
    expect(device.local.data.get(DEVICE_LISTS_KEY)).toEqual(["work01"]);

    let snapshot = await repository.load();

    expect(snapshot.deviceLists).toEqual(["work01"]);
    expect(snapshot.todos.find(item => item.id === inList!.id)).toMatchObject({ location: "device", keepOnDevice: true });
    expect(snapshot.todos.find(item => item.id === other!.id)).toMatchObject({ location: "sync", keepOnDevice: false });

    // Added to it, or moved into it: kept here.
    const added = await repository.add("New in it", { list: "work01" });

    expect(added).toMatchObject({ location: "device", keepOnDevice: true, pending: false });
    await repository.update(other!.id, { list: "work01" });
    expect((await repository.load()).todos.find(item => item.id === other!.id)).toMatchObject({ location: "device", keepOnDevice: true });

    // Moved out, it syncs like the rest of its new list.
    await repository.update(other!.id, { list: null });
    expect((await repository.load()).todos.find(item => item.id === other!.id)).toMatchObject({ location: "sync", keepOnDevice: false });

    // Kept already, it's left as it is; keeping it again changes nothing.
    await repository.setListSynced("work01", false);
    expect(device.local.data.get(DEVICE_LISTS_KEY)).toEqual(["work01"]);

    // Synced again, they go to sync together.
    await repository.setListSynced("work01", true);
    await repository.flush();
    snapshot = await repository.load();
    expect(snapshot.deviceLists).toEqual([]);
    expect(snapshot.todos.every(item => item.location === "sync" && !item.keepOnDevice)).toBe(true);
  });

  it("leaves a to-do moved between two kept lists, or within the synced ones, where it is", async () => {
    const device = createDevice();
    const repository = device.repository;
    const kept = await repository.add("Kept", { list: "aaaaaa" });

    await repository.setListSynced("aaaaaa", false);
    await repository.setListSynced("bbbbbb", false);
    await repository.update(kept.id, { list: "bbbbbb" });
    expect((await repository.load()).todos[0]).toMatchObject({ location: "device", keepOnDevice: true });

    // Kept by hand, in a list that isn't kept, moving it to another such list keeps it kept.
    const own = await repository.add("By hand");

    await repository.setSynced(own.id, false);
    await repository.update(own.id, { list: "cccccc" });
    expect((await repository.load()).todos.find(item => item.id === own.id)).toMatchObject({ location: "device", keepOnDevice: true });
  });

  it("lets moved-out to-dos wait on the device when sync is full, and syncs a whole list the same way", async () => {
    const device = createDevice({ limits: { ...DEFAULT_SYNC_LIMITS, quotaBytes: 200 } });
    const repository = device.repository;
    const kept = await repository.add("A to-do kept on this device for a while", { list: "work01" });

    await repository.setListSynced("work01", false);
    await repository.add("Something that fills up most of the little room in sync there is");
    await repository.flush();

    await repository.update(kept.id, { list: null });
    expect((await repository.load()).todos.find(item => item.id === kept.id)).toMatchObject({ location: "device", keepOnDevice: false });

    await repository.update(kept.id, { list: "work01" });
    await repository.setListSynced("work01", true);
    expect((await repository.load()).todos.find(item => item.id === kept.id)).toMatchObject({ location: "device", keepOnDevice: false });
  });

  it("keeps a list's to-dos on the device with sync off, and won't sync it then", async () => {
    const device = createDevice({ noSync: true });
    const repository = device.repository;
    const kept = await repository.add("Here", { list: "work01" });

    await repository.setListSynced("work01", false);
    expect((await repository.load()).todos[0]).toMatchObject({ id: kept.id, location: "device", keepOnDevice: true });
    await expect(repository.setListSynced("work01", true)).rejects.toMatchObject({ code: "sync-unavailable" });
  });

  it("forgets a deleted list, leaving its to-dos on the device", async () => {
    const device = createDevice();
    const repository = device.repository;

    await repository.saveLists([work, { id: "play01", name: "Play", emoji: null }]);
    await repository.add("Kept", { list: "work01" });
    await repository.setListSynced("work01", false);
    await repository.setListSynced("play01", false);

    await repository.deleteList("work01");

    const snapshot = await repository.load();

    expect(snapshot.deviceLists).toEqual(["play01"]);
    expect(snapshot.todos[0]).toMatchObject({ list: null, location: "device", keepOnDevice: true });

    // Deleting one that isn't kept leaves the rest as they are.
    await repository.deleteList("play01");
    await repository.deleteList("nope01");
    expect((await repository.load()).deviceLists).toEqual([]);
  });

  it("tells a change to the kept lists to anyone following storage", async () => {
    const device = createDevice();
    const listener = vi.fn();

    device.repository.subscribe(listener);
    await device.repository.setListSynced("work01", false);
    expect(listener).toHaveBeenCalledWith("local");
  });
});

describe("kept by hand, or with the list", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("leaves a to-do kept by hand on the device when it leaves a kept list, or the list syncs again", async () => {
    const device = createDevice();
    const repository = device.repository;
    const [byHand, withList] = await repository.addMany([{ text: "Private", fields: { list: "a00001" } }, { text: "Shared", fields: { list: "a00001" } }]);
    const of = async (id: string) => (await repository.load()).todos.find(todo => todo.id === id);

    await repository.setSynced(byHand!.id, false);
    await repository.setListSynced("a00001", false);
    expect(await of(byHand!.id)).not.toHaveProperty("keptWithList");
    expect(await of(withList!.id)).toMatchObject({ keepOnDevice: true, keptWithList: true });

    // Out of the kept list: the one kept by hand stays, the other syncs.
    await repository.update(byHand!.id, { list: null });
    await repository.update(withList!.id, { list: null });
    expect(await of(byHand!.id)).toMatchObject({ location: "device", keepOnDevice: true });
    expect(await of(withList!.id)).toMatchObject({ location: "sync", keepOnDevice: false });

    // Back in, and the list synced again: the same.
    await repository.update(byHand!.id, { list: "a00001" });
    await repository.update(withList!.id, { list: "a00001" });
    expect(await of(byHand!.id)).not.toHaveProperty("keptWithList");
    await repository.setListSynced("a00001", true);
    expect(await of(byHand!.id)).toMatchObject({ location: "device", keepOnDevice: true });
    expect(await of(withList!.id)).toMatchObject({ location: "sync", keepOnDevice: false });
  });

  it("keeps a kept list's to-dos by hand when the list is deleted, and by hand when synced or kept from their menu", async () => {
    const device = createDevice();
    const repository = device.repository;
    const [first, second] = await repository.addMany([{ text: "One", fields: { list: "a00001" } }, { text: "Two", fields: { list: "a00001" } }]);
    const of = async (id: string) => (await repository.load()).todos.find(todo => todo.id === id);

    await repository.saveLists([{ id: "a00001", name: "A", emoji: null }]);
    await repository.setListSynced("a00001", false);
    await repository.setSynced(second!.id, true);
    expect(await of(second!.id)).toMatchObject({ location: "sync", keepOnDevice: false });

    await repository.deleteList("a00001");
    expect(await of(first!.id)).toMatchObject({ list: null, location: "device", keepOnDevice: true });
    expect(await of(first!.id)).not.toHaveProperty("keptWithList");
  });
});

describe("store lists", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hides and archives lists, leaving the view when it was open, and brings them back", async () => {
    const device = createDevice();
    const store = new TodoStore(device.repository);

    await device.repository.saveLists([work, { id: "play01", name: "Play", emoji: null }]);
    await store.refresh();
    await store.setFilter("work01");
    await store.add("Work thing", { list: "work01" });

    await store.setListState("play01", "hidden");
    expect(store.activeFilter).toBe("work01");

    await store.setListState("work01", "archived");
    expect(store.filter).toBe("all");
    expect(store.lists.map(list => list.state)).toEqual(["archived", "hidden"]);
    // A to-do can still be moved to a hidden list, not an archived one.
    expect(store.movableLists.map(list => list.id)).toEqual(["play01"]);
    expect(store.active).toEqual([]);
    expect(store.todos).toHaveLength(1);

    await store.setListState("work01", null);
    expect(store.active).toHaveLength(1);
  });

  it("reorders the lists on show right away, and only when the order changed", async () => {
    const device = createDevice();
    const store = new TodoStore(device.repository);
    const save = vi.spyOn(device.repository, "saveLists");

    await device.repository.saveLists([work, home, { id: "play01", name: "Play", emoji: null }]);
    await store.refresh();
    save.mockClear();

    const saving = store.reorderLists(["play01", "work01"]);

    expect(store.lists.map(list => list.id)).toEqual(["play01", "home01", "work01"]);
    await saving;
    expect(save).toHaveBeenCalledOnce();

    await store.reorderLists(["play01", "work01"]);
    await store.reorderLists(["work01"]);
    expect(save).toHaveBeenCalledOnce();
  });

  it("says when putting a list away couldn't be saved", async () => {
    const device = createDevice();
    const store = new TodoStore(device.repository);

    await device.repository.saveLists([work]);
    await store.refresh();
    vi.spyOn(device.repository, "saveLists").mockRejectedValueOnce(new Error("quota"));
    expect(await store.setListState("work01", "hidden")).toBe(false);
    expect(await store.setListState("work01", "hidden")).toBe(true);
  });

  it("keeps lists on the device, says which, and turns down syncing one with sync off", async () => {
    const store = new TodoStore(createDevice().repository);

    await store.setListSynced("work01", false);
    expect(store.isDeviceList("work01")).toBe(true);
    expect(store.isDeviceList("home01")).toBe(false);

    const offline = new TodoStore(createDevice({ noSync: true }).repository);

    await offline.setListSynced("work01", true);
    expect(offline.error).toMatchObject({ code: "sync-unavailable" });
  });
});
