import { isObject } from "@eoussama/core";



/** Where the list's sections remember being folded, on this device, in page `localStorage`. */
export const FOLD_KEYS = Object.freeze({
  todo: "swift-todo:todo-collapsed",
  doing: "swift-todo:doing-collapsed",
  done: "swift-todo:done-collapsed",
  trash: "swift-todo:trash-folded",
});

export type TFoldSection = keyof typeof FOLD_KEYS;

/** How each section starts: open, but for the trash. */
export const FOLD_DEFAULTS: Readonly<Record<TFoldSection, boolean>> = Object.freeze({ todo: false, doing: false, done: false, trash: true });

/** The settings sections folded on this device, by ID. */
export const SETTINGS_FOLDED_KEY = "swift-todo:settings-folded";

/** Where the tips already shown are remembered (see `hints.svelte.ts`). */
export const HINTS_KEY = "swift-todo:hints";

/** How this device shows things, which isn't synced, kept in a backup so it comes back as it was. */
export type TDeviceSettings = {
  /** The tab that was open. */
  filter: string | null;
  /** Lists kept on this device. */
  lists: Array<string>;
  /** Which of the list's sections are folded. */
  folded: Record<TFoldSection, boolean>;
  /** The settings sections folded, by ID. */
  settingsFolded: Array<string>;
  /** The one-time tips already shown. */
  hints: Array<string>;
};

/** The part of `localStorage` used. */
type TPageStorage = Pick<Storage, "getItem" | "setItem">;

const MAX_ENTRIES = 32;
const MAX_ENTRY_LENGTH = 64;

// Short strings only, and not too many: what a backup could hold that this app never writes is left out.
function strings(value: unknown): Array<string> {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0 && entry.length <= MAX_ENTRY_LENGTH).slice(0, MAX_ENTRIES) : [];
}

/**
 * Reads a value kept as JSON in page `localStorage`.
 *
 * @param storage Page `localStorage`.
 * @param key Its key.
 * @returns The value, or `null` when there's none, it isn't JSON, or storage can't be read.
 */
export function readStored(storage: TPageStorage, key: string): unknown {
  try {
    return JSON.parse(String(storage.getItem(key))) as unknown;
  }
  catch {
    return null;
  }
}

/**
 * Reads whether a section of the list is folded on this device.
 *
 * @param storage Page `localStorage`.
 * @param section The section.
 * @returns Whether it's folded; its default when never set, or when storage can't be read.
 */
export function readFold(storage: TPageStorage, section: TFoldSection): boolean {
  try {
    const value = storage.getItem(FOLD_KEYS[section]);

    return value === null ? FOLD_DEFAULTS[section] : value === "1";
  }
  catch {
    return FOLD_DEFAULTS[section];
  }
}

/**
 * Remembers whether a section of the list is folded on this device.
 *
 * @param storage Page `localStorage`.
 * @param section The section.
 * @param folded Whether it's folded.
 */
export function saveFold(storage: TPageStorage, section: TFoldSection, folded: boolean): void {
  try {
    storage.setItem(FOLD_KEYS[section], folded ? "1" : "0");
  }
  catch {}
}

/**
 * Reads the settings sections folded on this device.
 *
 * @param storage Page `localStorage`.
 * @returns Their IDs.
 */
export function readSettingsFolded(storage: TPageStorage): Array<string> {
  return strings(readStored(storage, SETTINGS_FOLDED_KEY));
}

/**
 * Remembers the settings sections folded on this device.
 *
 * @param storage Page `localStorage`.
 * @param ids Their IDs.
 */
export function saveSettingsFolded(storage: TPageStorage, ids: ReadonlyArray<string>): void {
  try {
    storage.setItem(SETTINGS_FOLDED_KEY, JSON.stringify(ids));
  }
  catch {}
}

// Each of the list's sections, mapped.
function bySection(value: (section: TFoldSection) => boolean): Record<TFoldSection, boolean> {
  return { todo: value("todo"), doing: value("doing"), done: value("done"), trash: value("trash") };
}

/**
 * Gathers how this device shows things, for a backup.
 *
 * @param storage Page `localStorage`.
 * @param filter The tab that's open.
 * @param lists The lists kept on this device.
 * @returns The device's settings.
 */
export function readDeviceSettings(storage: TPageStorage, filter: string, lists: ReadonlyArray<string>): TDeviceSettings {
  return {
    filter,
    lists: [...lists],
    folded: bySection(section => readFold(storage, section)),
    settingsFolded: readSettingsFolded(storage),
    hints: strings(readStored(storage, HINTS_KEY)),
  };
}

/**
 * Reads a backup's device settings, leaving out anything malformed.
 *
 * @param value The backup's `device` entry.
 * @returns The settings, or `null` when the backup has none (an older one).
 */
export function parseDeviceSettings(value: unknown): TDeviceSettings | null {
  if (!isObject(value)) {
    return null;
  }

  const folded = isObject(value.folded) ? value.folded : {};

  return {
    filter: typeof value.filter === "string" && value.filter.length > 0 && value.filter.length <= MAX_ENTRY_LENGTH ? value.filter : null,
    lists: strings(value.lists),
    folded: bySection(section => (typeof folded[section] === "boolean" ? folded[section] : FOLD_DEFAULTS[section])),
    settingsFolded: strings(value.settingsFolded),
    hints: strings(value.hints),
  };
}

/**
 * Puts a backup's device settings in place: the folded sections and the tips
 * seen. They show the next time the popup opens. The open tab and the lists
 * kept on the device go through the to-do store.
 *
 * @param storage Page `localStorage`.
 * @param settings The settings.
 */
export function applyDeviceSettings(storage: TPageStorage, settings: TDeviceSettings): void {
  for (const section of Object.keys(FOLD_KEYS) as Array<TFoldSection>) {
    saveFold(storage, section, settings.folded[section]);
  }

  saveSettingsFolded(storage, settings.settingsFolded);

  try {
    storage.setItem(HINTS_KEY, JSON.stringify(settings.hints));
  }
  catch {}
}
