import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_PREFS, mergePrefs, parsePrefs } from "~/lib/prefs/prefs";
import { parseSectionOrder, reorderSections } from "~/lib/todos/status";
import { TodoStore } from "~/lib/todos/todos.svelte";

import { createDevice } from "./helpers";



describe("section order", () => {
  it("reads the order, keeping each section once and adding the ones left out", () => {
    expect(parseSectionOrder(["doing", "todo", "done"])).toEqual(["doing", "todo", "done"]);
    expect(parseSectionOrder(["done"])).toEqual(["done", "todo", "doing"]);
    expect(parseSectionOrder(["doing", "doing", "waiting", 3, "todo"])).toEqual(["doing", "todo", "done"]);
    expect(parseSectionOrder("doing")).toEqual(["todo", "doing", "done"]);
    expect(parseSectionOrder(undefined)).toEqual(["todo", "doing", "done"]);
  });

  it("puts the sections on show in a new order, leaving the others in their places", () => {
    expect(reorderSections(["todo", "doing", "done"], ["done", "doing"])).toEqual(["todo", "done", "doing"]);
    expect(reorderSections(["todo", "doing", "done"], ["doing", "todo", "done"])).toEqual(["doing", "todo", "done"]);
    expect(reorderSections(["done", "todo", "doing"], ["todo", "done"])).toEqual(["todo", "done", "doing"]);
  });

  it("is a setting, kept as stored and checked when changed", () => {
    expect(DEFAULT_PREFS.sections).toEqual(["todo", "doing", "done"]);
    expect(parsePrefs({ sections: ["done", "doing", "todo"] }).sections).toEqual(["done", "doing", "todo"]);
    expect(parsePrefs({ sections: "nope" }).sections).toEqual(["todo", "doing", "done"]);
    expect(mergePrefs({ skin: "chalk" }, { sections: ["doing", "todo", "done"] })).toEqual({ skin: "chalk", sections: ["doing", "todo", "done"] });
  });
});

describe("the section order in the store", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("puts the sections in a new order on every device, once", async () => {
    const device = createDevice();
    const store = new TodoStore(device.repository);

    await store.start();

    const save = vi.spyOn(store, "savePrefs");

    await store.setSectionOrder(["doing", "todo", "done"]);
    expect(store.prefs.sections).toEqual(["doing", "todo", "done"]);

    await store.setSectionOrder(["doing", "todo", "done"]);
    await store.setSectionOrder(["doing"]);
    expect(save).toHaveBeenCalledTimes(1);

    const phone = new TodoStore(createDevice({ sync: device.sync }).repository);

    await device.repository.flush();
    await phone.start();
    expect(phone.prefs.sections).toEqual(["doing", "todo", "done"]);
  });
});
