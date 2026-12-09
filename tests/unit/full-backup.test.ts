import type { TMemoryStorage } from "./helpers";
import type { TAttachment } from "~/lib/attachments/attachments";

import type { TBackup } from "~/lib/export/formats";
import { IDBFactory } from "fake-indexeddb";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ATTACHMENT_LIMITS, AttachmentRepository } from "~/lib/attachments/attachments";
import { AttachmentStore } from "~/lib/attachments/attachments.svelte";
import { MAX_BACKUP_BYTES, MAX_BACKUP_SIZE, MAX_BACKUP_TODOS, parseBackup } from "~/lib/export/backup";
import { applyDeviceSettings, FOLD_KEYS, HINTS_KEY, parseDeviceSettings, readDeviceSettings, readFold, readSettingsFolded, saveFold, SETTINGS_FOLDED_KEY } from "~/lib/export/device";
import { base64Size, exportAttachments, fromBase64, MAX_BACKUP_ATTACHMENTS, parseAttachments, restoreAttachments, toBase64 } from "~/lib/export/files";
import { BACKUP_APP, toBackup } from "~/lib/export/formats";
import { DEFAULT_PREFS } from "~/lib/prefs/prefs";
import { decodeTodo, encodeTodo } from "~/lib/todos/model";

import { MAX_STAGES_PER_STATUS } from "~/lib/todos/status";

import { createDevice, memoryStorage } from "./helpers";



const NOW = new Date(2026, 11, 9, 10, 0);

// Storage that won't be read or written, as when it's turned off.
const blocked = { getItem: () => {
  throw new Error("blocked");
}, setItem: () => {
  throw new Error("blocked");
} };

function files(factory = new IDBFactory()) {
  return new AttachmentStore(new AttachmentRepository(() => factory), () => NOW);
}

function bytes(...values: Array<number>): Uint8Array<ArrayBuffer> {
  return new Uint8Array(values);
}

function file(name: string, content: Uint8Array<ArrayBuffer>, type = "image/png") {
  return { name, type, size: content.byteLength, arrayBuffer: async () => content.buffer };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a full backup", () => {
  it("brings everything back as it was: to-dos, lists, trash, settings, the device's ways and files", async () => {
    const first = createDevice();
    const repository = first.repository;
    const firstFiles = files();
    const firstPage = memoryStorage({ [FOLD_KEYS.done]: "1", [FOLD_KEYS.trash]: "0", [SETTINGS_FOLDED_KEY]: "[\"data\",\"focus\"]", [HINTS_KEY]: "[\"long\",\"menu\"]" });

    await repository.saveLists([
      { id: "work01", name: "Work", emoji: "💼" },
      { id: "home01", name: "Home", emoji: null, state: "hidden" },
      { id: "old001", name: "Old", emoji: null, state: "archived" },
    ]);
    await repository.savePrefs({ skin: "chalk", accent: "rose", theme: "dark", reminders: true, lead: 15, digest: "08:30", nudges: true, badge: "open", timer: 50, peek: "alt", sorts: { work01: "due", all: "alpha" }, stages: [{ id: "rev001", name: "Review", status: "doing" }], sections: ["doing", "done", "todo"] });

    const [plan, secret, kept, gone] = await repository.addMany([
      { text: "Plan the launch #q3", fields: { list: "work01", due: "2026-12-10T09:30", repeat: "1w", source: { url: "https://example.com/doc", title: "Doc" }, today: "2026-12-09", pinned: true } },
      { text: "Safe code 4321", fields: { hidden: true, list: "home01" } },
      { text: "Mine only", fields: { list: "old001" } },
      { text: "Done with this" },
    ]);

    await repository.update(plan!.id, { stage: "doing:rev001", history: [1_700_000_000_000] });
    await repository.update(secret!.id, { done: true });
    await repository.setSynced(kept!.id, false);
    await repository.setListSynced("work01", false);
    await repository.remove(gone!.id);
    await firstFiles.add(plan!.id, [file("shot.png", bytes(1, 2, 3, 250))]);
    await firstFiles.add(gone!.id, [file("notes.txt", bytes(104, 105), "text/plain")]);

    const exported = async (page: TMemoryStorage, store: AttachmentStore, device: typeof first, filter: string): Promise<TBackup> => {
      const snapshot = await device.repository.load();
      const ids = new Set([...snapshot.todos, ...snapshot.trash].map(todo => todo.id));

      return toBackup({
        todos: snapshot.todos,
        trash: snapshot.trash,
        lists: snapshot.lists,
        prefs: snapshot.prefs,
        device: readDeviceSettings(page, filter, snapshot.deviceLists),
        attachments: await exportAttachments(store, ids),
      }, NOW);
    };

    const backup = await exported(firstPage, firstFiles, first, "work01");

    // Into a new profile, as its first data.
    const second = createDevice();
    const secondFiles = files();
    const secondPage = memoryStorage();
    const preview = parseBackup(JSON.stringify(backup));
    const result = await second.repository.importData(preview.data, "replace");

    expect(await restoreAttachments(secondFiles, preview.attachments, result.ids, new Set(Object.values(result.ids)))).toEqual({ restored: 2, full: 0, failed: 0 });
    applyDeviceSettings(secondPage, preview.device!);

    const again = await exported(secondPage, secondFiles, second, preview.device!.filter!);
    // Imported, a to-do is saved anew; everything else is as it was.
    const comparable = (value: TBackup) => ({ ...value, todos: value.todos.map(todo => ({ ...todo, updatedAt: 0 })) });

    expect(comparable(again)).toEqual(comparable(backup));
    expect(backup.trash).toHaveLength(1);
    // Added at the same moment here, they come in either order.
    expect(backup.attachments.map(item => item.name).sort()).toEqual(["notes.txt", "shot.png"]);
    expect(backup.device).toMatchObject({ filter: "work01", lists: ["work01"], folded: { todo: false, doing: false, done: true, trash: false }, settingsFolded: ["data", "focus"], hints: ["long", "menu"] });
    expect((await second.repository.load()).todos.find(todo => todo.text === "Plan the launch #q3")).toMatchObject({ location: "device", keepOnDevice: true });
  });

  it("takes in a backup as big as one with every file there can be, and the most to-dos", () => {
    expect(MAX_BACKUP_SIZE).toBeGreaterThan(ATTACHMENT_LIMITS.totalBytes * 4 / 3 + 2 * MAX_BACKUP_TODOS * 3_000);
    expect(MAX_BACKUP_BYTES).toBeGreaterThan(MAX_BACKUP_SIZE);
  });

  it("still imports an older backup, without the trash, the device or files", () => {
    const preview = parseBackup(JSON.stringify({ app: BACKUP_APP, version: 1, todos: [{ id: "a1", text: "Old one", position: "a0" }], lists: [{ id: "l1", name: "L", emoji: null }] }));

    expect(preview).toMatchObject({ todos: 1, lists: 1, device: null, attachments: [] });
    expect(preview.data.trash).toEqual([]);
    expect(preview.data).not.toHaveProperty("deviceLists");
  });

  it("reads lists put away, and leaves out trash without a time and to-dos already read", () => {
    const valid = { id: "ok1", text: "Fine", position: "a0" };
    const preview = parseBackup(JSON.stringify({
      app: BACKUP_APP,
      version: 2,
      todos: [valid],
      trash: [{ ...valid, deletedAt: 5 }, { ...valid, id: "t1", deletedAt: "x" }, { ...valid, id: "t2", deletedAt: 9 }, "junk"],
      lists: [{ id: "l1", name: "A", emoji: null, state: "hidden" }, { id: "l2", name: "B", state: "archived" }, { id: "l3", name: "C", state: "toString" }],
      device: { filter: "l1", lists: ["l1"] },
    }));

    expect(preview.data.trash).toMatchObject([{ id: "t2", deletedAt: 9 }]);
    expect(preview.data.lists.map(list => list.state)).toEqual(["hidden", "archived", undefined]);
    expect(preview.data.deviceLists).toEqual(["l1"]);
  });
});

describe("importing the rest", () => {
  it("puts the trash back, leaving out what's here under the same ID", async () => {
    const device = createDevice();
    const here = await device.repository.add("Here");
    const trashed = await device.repository.add("Trashed here");

    await device.repository.remove(trashed.id);

    const deleted = (id: string, text: string) => ({ ...here, id, text, deletedAt: 7 });
    const result = await device.repository.importData({
      todos: [{ ...here, id: "new001", text: "New" }],
      lists: [],
      prefs: null,
      trash: [deleted(here.id, "Clash"), deleted(trashed.id, "Clash"), deleted("new001", "Clash"), deleted("old001", "Old"), deleted("old001", "Twice")],
    }, "merge");

    const { trash } = await device.repository.load();

    expect(trash.map(todo => [todo.id, todo.text])).toEqual([[trashed.id, "Trashed here"], ["old001", "Old"]]);
    expect(trash[1]?.deletedAt).toBe(7);
    expect(result.ids).toEqual({ new001: "new001", old001: "old001" });
    expect(result).toMatchObject({ added: 1, toTrash: 1 });
  });

  it("keeps an imported to-do on the device when its list is kept here, as one added by hand", async () => {
    const device = createDevice();
    const repository = device.repository;
    const backed = { ...(await createDevice().repository.add("From the backup", { list: "a00001" })), id: "imp001" };

    await repository.saveLists([{ id: "a00001", name: "A", emoji: null }]);
    await repository.setListSynced("a00001", false);
    await repository.importData({ todos: [backed, { ...backed, id: "imp002", list: null }], lists: [], prefs: null }, "merge");

    const { todos } = await repository.load();

    expect(todos.find(todo => todo.id === "imp001")).toMatchObject({ location: "device", keepOnDevice: true });
    expect(todos.find(todo => todo.id === "imp002")).toMatchObject({ location: "sync", keepOnDevice: false });

    // Kept on the backup's device, its lists are kept here once imported, and their to-dos with them.
    const other = createDevice();

    await other.repository.importData({ todos: [{ ...backed, id: "imp003" }], lists: [{ id: "a00001", name: "A", emoji: null }], prefs: null, deviceLists: ["a00001"] }, "replace");
    expect((await other.repository.load()).todos[0]).toMatchObject({ location: "device", keepOnDevice: true });
  });

  it("keeps the to-dos already in a list kept here only now, merging, as keeping it from its tab would", async () => {
    const device = createDevice();
    const repository = device.repository;
    const lists = [{ id: "a00001", name: "A", emoji: null }, { id: "b00001", name: "B", emoji: null }];

    await repository.saveLists(lists);

    const [inA, inB, mine] = await repository.addMany([{ text: "In A", fields: { list: "a00001" } }, { text: "In B", fields: { list: "b00001" } }, { text: "Mine", fields: { list: "a00001" } }]);

    await repository.setSynced(mine!.id, false);
    await repository.setListSynced("b00001", false);
    await repository.importData({ todos: [], lists, prefs: null, deviceLists: ["a00001", "b00001"] }, "merge");

    const { todos } = await repository.load();
    const of = (id: string) => todos.find(todo => todo.id === id);

    expect(of(inA!.id)).toMatchObject({ location: "device", keepOnDevice: true, keptWithList: true });
    expect(of(inB!.id)).toMatchObject({ location: "device", keepOnDevice: true, keptWithList: true });
    // Kept by hand already, it stays so.
    expect(of(mine!.id)).toMatchObject({ location: "device", keepOnDevice: true });
    expect(of(mine!.id)).not.toHaveProperty("keptWithList");
  });

  it("joins the backup's stages to the ones here when merging, its to-dos following theirs", async () => {
    const device = createDevice();
    const review = { id: "rev001", name: "Review", status: "doing" as const };
    const full = Array.from({ length: MAX_STAGES_PER_STATUS }, (_, index) => ({ id: `d${index}`, name: `Done ${index}`, status: "done" as const }));
    const todo = (id: string, stage: string, done = false) => ({ ...decodeTodo(id, encodeTodo({ text: id, done, position: "a0", createdAt: 1, updatedAt: 1 }), "sync"), stage });

    await device.repository.savePrefs({ stages: [review, ...full] });
    await device.repository.importData({
      todos: [todo("same01", "doing:rev009"), todo("new001", "doing:new009"), todo("full01", "done:x00009", true), todo("plain1", "doing")],
      lists: [],
      prefs: { ...DEFAULT_PREFS, stages: [{ id: "rev009", name: "review", status: "doing" }, { id: "new009", name: "Waiting", status: "doing" }, { id: "x00009", name: "Shipped", status: "done" }] },
    }, "merge");

    const { todos, prefs } = await device.repository.load();
    const stage = (id: string) => todos.find(item => item.id === id)?.stage;

    // The same name under the same status is the same stage; a new one joins; one with no room left goes.
    expect(prefs.stages.map(item => item.id)).toEqual(["rev001", ...full.map(item => item.id), "new009"]);
    expect([stage("same01"), stage("new001"), stage("full01"), stage("plain1")]).toEqual(["doing:rev001", "doing:new009", null, "doing"]);
  });

  it("keeps the backup's device lists, with this device's when merging, for lists that are there", async () => {
    const device = createDevice();
    const repository = device.repository;
    const lists = [{ id: "a00001", name: "A", emoji: null }, { id: "b00001", name: "B", emoji: null }];

    await repository.saveLists([{ id: "c00001", name: "C", emoji: null }]);
    await repository.setListSynced("c00001", false);
    await repository.importData({ todos: [], lists, prefs: null, deviceLists: ["a00001", "zzzzzz"] }, "merge");
    expect((await repository.load()).deviceLists).toEqual(["c00001", "a00001"]);

    await repository.importData({ todos: [], lists, prefs: null, deviceLists: ["b00001"] }, "replace");
    expect((await repository.load()).deviceLists).toEqual(["b00001"]);

    // A backup that doesn't say leaves them be.
    await repository.importData({ todos: [], lists, prefs: null }, "replace");
    expect((await repository.load()).deviceLists).toEqual(["b00001"]);
  });
});

describe("device settings", () => {
  it("reads folds, with each section's default, and remembers them", () => {
    const page = memoryStorage({ [FOLD_KEYS.todo]: "1", [FOLD_KEYS.trash]: "0" });

    expect(readFold(page, "todo")).toBe(true);
    expect(readFold(page, "doing")).toBe(false);
    expect(readFold(page, "trash")).toBe(false);
    expect(readFold(memoryStorage(), "trash")).toBe(true);

    saveFold(page, "doing", true);
    expect(page.getItem(FOLD_KEYS.doing)).toBe("1");
  });

  it("gets by without storage", () => {
    expect(readFold(blocked, "trash")).toBe(true);
    expect(readSettingsFolded(blocked)).toEqual([]);
    expect(() => saveFold(blocked, "todo", true)).not.toThrow();
    expect(() => applyDeviceSettings(blocked, parseDeviceSettings({})!)).not.toThrow();
  });

  it("reads a backup's settings, leaving out what isn't right", () => {
    expect(parseDeviceSettings(null)).toBeNull();
    expect(parseDeviceSettings({})).toEqual({ filter: null, lists: [], folded: { todo: false, doing: false, done: false, trash: true }, settingsFolded: [], hints: [] });
    expect(parseDeviceSettings({
      filter: "x".repeat(65),
      lists: ["a", 1, "", "b".repeat(65), ...Array.from({ length: 40 }, (_, index) => `l${index}`)],
      folded: { todo: true, done: "yes" },
      settingsFolded: "data",
      hints: ["long"],
    })).toMatchObject({ filter: null, folded: { todo: true, done: false, trash: true }, settingsFolded: [], hints: ["long"] });
    expect(parseDeviceSettings({ lists: Array.from({ length: 40 }, (_, index) => `l${index}`) })!.lists).toHaveLength(32);
    expect(readSettingsFolded(memoryStorage({ [SETTINGS_FOLDED_KEY]: "{" }))).toEqual([]);
  });
});

describe("backed-up files", () => {
  it("turns bytes into base64 and back, however many", () => {
    const many = new Uint8Array(70_000).map((_, index) => index % 256);

    expect(fromBase64(toBase64(many))).toEqual(many);
    expect(toBase64(bytes(104, 105))).toBe("aGk=");
    expect([base64Size("aGk="), base64Size("aA=="), base64Size("aGlt"), base64Size("")]).toEqual([2, 1, 3, 0]);
  });

  // Runs `test` with the runtime's own base64 swapped for `toBase64` and `fromBase64` (none, when undefined),
  // whichever the Node running the tests has, then puts back what it had.
  function withNative(native: { toBase64?: unknown; fromBase64?: unknown }, test: () => void): void {
    const proto = Uint8Array.prototype;
    const saved = [Object.getOwnPropertyDescriptor(proto, "toBase64"), Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64")] as const;
    const swap = (target: object, key: string, value: unknown): void => {
      Reflect.deleteProperty(target, key);

      if (value !== undefined) {
        Object.defineProperty(target, key, { value, configurable: true, writable: true });
      }
    };
    const restore = (target: object, key: string, descriptor: PropertyDescriptor | undefined): void => {
      Reflect.deleteProperty(target, key);

      if (descriptor !== undefined) {
        Object.defineProperty(target, key, descriptor);
      }
    };

    swap(proto, "toBase64", native.toBase64);
    swap(Uint8Array, "fromBase64", native.fromBase64);

    try {
      test();
    }
    finally {
      restore(proto, "toBase64", saved[0]);
      restore(Uint8Array, "fromBase64", saved[1]);
    }
  }

  it("turns bytes into base64 and back without the browser's own, as older ones have to", () => {
    const many = new Uint8Array(70_000).map((_, index) => (index * 7) % 256);

    withNative({}, () => {
      expect(toBase64(bytes(104, 105))).toBe("aGk=");
      expect(fromBase64(toBase64(many))).toEqual(many);
    });
  });

  it("uses the browser's own base64 where it has it", () => {
    const own = {
      toBase64(this: Uint8Array): string {
        return `own:${this.length}`;
      },
      fromBase64: (text: string): Uint8Array => bytes(text.length),
    };

    withNative(own, () => {
      expect(toBase64(bytes(104, 105))).toBe("own:2");
      expect(fromBase64("abc")).toEqual(bytes(3));
    });
  });

  it("reads files from a backup, leaving out anything malformed, empty or too big", () => {
    const good = { id: "f1", todo: "t1", name: " shot.png ", type: "image/png", addedAt: 3, data: "aGk=" };
    const parsed = parseAttachments([
      good,
      { ...good },
      { ...good, id: "Bad!" },
      { ...good, id: "f2", todo: 5 },
      { ...good, id: "f3", todo: "Bad!" },
      { ...good, id: "f4", name: "  " },
      { ...good, id: "f5", data: "not base64!" },
      { ...good, id: "f6", data: "abc" },
      { ...good, id: "f7", data: "" },
      { ...good, id: "f8", data: "A".repeat(Math.ceil(ATTACHMENT_LIMITS.fileBytes / 3) * 4 + 4) },
      { ...good, id: "f9", type: "x".repeat(200), addedAt: "x", name: 5 },
      { ...good, id: "f10", type: 5, addedAt: Number.NaN },
      "junk",
    ]);

    expect(parsed).toEqual([{ ...good, name: "shot.png" }, { ...good, id: "f10", name: "shot.png", type: "", addedAt: 0 }]);
    expect(parseAttachments("x")).toEqual([]);
    expect(parseAttachments(Array.from({ length: MAX_BACKUP_ATTACHMENTS + 5 }, (_, index) => ({ ...good, id: `f${index}` })))).toHaveLength(MAX_BACKUP_ATTACHMENTS);
  });

  it("backs up the files of the to-dos backed up, loading them first, and skips one that can't be read", async () => {
    const factory = new IDBFactory();
    const store = files(factory);

    await store.add("t1", [file("a.png", bytes(1))]);
    await store.add("t2", [file("b.png", bytes(2))]);

    const later = files(factory);
    const read = vi.spyOn(later, "read");

    expect(await exportAttachments(later, new Set(["t1"]))).toMatchObject([{ todo: "t1", name: "a.png", data: "AQ==" }]);
    expect(read).toHaveBeenCalledOnce();

    read.mockResolvedValue(null);
    expect(await exportAttachments(later, new Set(["t1", "t2"]))).toEqual([]);
  });

  it("puts files back on the to-dos imported, under a new ID when another to-do has theirs, and nothing twice", async () => {
    const store = files();
    const entry = (id: string, todo: string) => ({ id, todo, name: `${id}.png`, type: "image/png", addedAt: 1, data: "AQI=" });
    const live = new Set(["new1", "new2"]);

    expect(await restoreAttachments(store, [], {}, live)).toEqual({ restored: 0, full: 0, failed: 0 });
    expect(store.ready).toBe(false);

    // Loaded first, then put back under the IDs the to-dos have here.
    expect(await restoreAttachments(store, [entry("f1", "old1"), entry("f2", "skip")], { old1: "new1" }, live)).toEqual({ restored: 1, full: 0, failed: 0 });
    expect(store.ready).toBe(true);
    expect(store.items).toMatchObject([{ id: "f1", todo: "new1", size: 2 }]);

    // Already there on that to-do: left out. Its ID on another to-do in the list: a copy, under a new one.
    expect(await restoreAttachments(store, [entry("f1", "old1"), entry("f1", "other")], { old1: "new1", other: "new2" }, live)).toEqual({ restored: 1, full: 0, failed: 0 });
    expect(store.items).toHaveLength(2);
    expect(store.items[1]).toMatchObject({ todo: "new2", name: "f1.png" });
    expect(store.items[1]!.id).not.toBe("f1");
    expect(await store.read(store.items[1]!)).toEqual(new Blob([bytes(1, 2)], { type: "image/png" }));
  });

  it("moves the files of a to-do replaced by its own backup to the one imported, rather than store them twice", async () => {
    const device = createDevice();
    const factory = new IDBFactory();
    const store = files(factory);
    const mine = await device.repository.add("Plans");

    await store.add(mine.id, [file("plans.png", bytes(1, 2, 3))]);
    await store.add("other1", [file("other.png", bytes(4))]);

    const snapshot = await device.repository.load();
    const backup = toBackup({ todos: snapshot.todos, trash: [], lists: [], prefs: DEFAULT_PREFS, device: parseDeviceSettings({})!, attachments: await exportAttachments(store, new Set([mine.id])) }, NOW);
    const preview = parseBackup(JSON.stringify(backup));
    const result = await device.repository.importData(preview.data, "replace");
    const { todos } = await device.repository.load();

    expect(await restoreAttachments(store, preview.attachments, result.ids, new Set(todos.map(todo => todo.id)))).toEqual({ restored: 1, full: 0, failed: 0 });
    // The one file, now on the to-do imported in place of the one in the trash; another to-do's stays where it is.
    // Added at the same moment here, they come in either order.
    expect(store.items.map(item => [item.name, item.todo]).sort()).toEqual([["other.png", "other1"], ["plans.png", todos[0]!.id]]);
    expect(todos[0]!.id).not.toBe(mine.id);

    // Read again, it's still there.
    const again = files(factory);

    await again.start();
    expect(again.items.map(item => item.todo).sort()).toEqual([todos[0]!.id, "other1"].sort());

    // One gone meanwhile is passed over.
    await new AttachmentRepository(() => factory).relink([{ id: "gone12345678", todo: "x" }]);
    await again.start();
    expect(again.items).toHaveLength(2);
  });

  it("says files couldn't be stored when moving or storing them fails", async () => {
    const store = files();
    const entry = (id: string, todo: string) => ({ id, todo, name: `${id}.png`, type: "image/png", addedAt: 1, data: "AQI=" });

    await store.add("gone1", [file("a.png", bytes(1))]);

    const taken = store.items[0]!.id;

    vi.spyOn(AttachmentRepository.prototype, "relink").mockRejectedValueOnce(new Error("blocked"));
    vi.spyOn(AttachmentRepository.prototype, "put").mockRejectedValueOnce(new Error("disk full"));
    expect(await restoreAttachments(store, [entry(taken, "old1"), entry("f9", "old1")], { old1: "new1" }, new Set(["new1"]))).toEqual({ restored: 0, full: 0, failed: 2 });
    expect(store.items).toMatchObject([{ todo: "gone1" }]);
    expect(await store.relink([])).toBe(true);
  });

  it("puts back only what fits the limits, each file on its own", async () => {
    const store = files();
    const attachment = (id: string, todo: string, size = 1): TAttachment => ({ id, todo, name: id, type: "", size, addedAt: 2 });
    const data = new ArrayBuffer(1);

    await store.start();
    expect(await store.restore([])).toEqual({ restored: 0, full: 0, failed: 0 });
    expect(await store.restore(Array.from({ length: ATTACHMENT_LIMITS.perTodo + 1 }, (_, index) => ({ attachment: attachment(`f${index}`, "t1"), data })))).toEqual({ restored: ATTACHMENT_LIMITS.perTodo, full: 1, failed: 0 });
    // One already here is left as it is.
    expect(await store.restore([{ attachment: attachment("f0", "t2"), data }])).toEqual({ restored: 0, full: 0, failed: 0 });

    // One that can't be stored doesn't take the next with it.
    vi.spyOn(AttachmentRepository.prototype, "put").mockRejectedValueOnce(new Error("disk full"));
    expect(await store.restore([{ attachment: attachment("g1", "t3"), data }, { attachment: attachment("g2", "t3"), data }])).toEqual({ restored: 1, full: 0, failed: 1 });
    expect(store.items).toHaveLength(ATTACHMENT_LIMITS.perTodo + 1);
  });
});

describe("prefs in a backup", () => {
  it("are kept whole", () => {
    expect(toBackup({ todos: [], trash: [], lists: [], prefs: DEFAULT_PREFS, device: parseDeviceSettings({})!, attachments: [] }, NOW).prefs).toEqual(DEFAULT_PREFS);
  });
});
