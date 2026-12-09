import type { TTodo, TTrashedTodo } from "../todos/model";
import type { TImportData } from "../todos/repository";
import type { TDeviceSettings } from "./device";
import type { TBackupAttachment } from "./files";

import { isObject } from "@eoussama/core";

import { ATTACHMENT_LIMITS } from "../attachments/attachments";
import { parsePrefs } from "../prefs/prefs";
import { parseRule } from "../time/recur";
import { TodoError } from "../todos/errors";
import { encodeHistory } from "../todos/history";
import { encodeListState, parseLists } from "../todos/lists";
import { decodeFields, decodeTodo, encodeTodo, normalizeTodoText } from "../todos/model";
import { isOrderKey } from "../todos/ordering";
import { parseDeviceSettings } from "./device";
import { ID_PATTERN, parseAttachments } from "./files";
import { BACKUP_APP } from "./formats";



/** Most to-dos a backup brings back, and most in its trash. */
export const MAX_BACKUP_TODOS = 5_000;
// Room for one to-do with all its details, written out with indents, well over what one takes.
const TODO_ROOM = 4_000;

/**
 * Largest backup accepted, in characters: room for every attachment there can
 * be (a third more as base64 than in bytes), and for the most to-dos, in the
 * list and the trash.
 */
export const MAX_BACKUP_SIZE = Math.ceil(ATTACHMENT_LIMITS.totalBytes * 4 / 3) + 2 * MAX_BACKUP_TODOS * TODO_ROOM;
/**
 * Largest backup file read, in bytes. A backup is mostly plain text, a byte to
 * a character, but its to-dos' own words may take up to 4 bytes each.
 */
export const MAX_BACKUP_BYTES = MAX_BACKUP_SIZE + 30_000_000;


export type TBackupPreview = {
  data: TImportData;
  todos: number;
  lists: number;
  /** How the device the backup was made on showed things; `null` from an older backup. */
  device: TDeviceSettings | null;
  /** The files attached to its to-dos. */
  attachments: Array<TBackupAttachment>;
};

function fail(): never {
  throw new TodoError("invalid-backup");
}

// One to-do of a backup, checked as storage checks it; `null` when it can't be imported.
function readTodo(entry: unknown, seen: Set<string>): TTodo | null {
  if (!isObject(entry) || typeof entry.id !== "string" || !ID_PATTERN.test(entry.id) || seen.has(entry.id) || typeof entry.text !== "string") {
    return null;
  }

  const text = normalizeTodoText(entry.text);
  const position = typeof entry.position === "string" && entry.position.length <= 64 && isOrderKey(entry.position) ? entry.position : null;

  if (text.length === 0 || position === null) {
    return null;
  }

  // Number.isFinite is false for anything that isn't a number.
  const created = Number.isFinite(entry.createdAt) ? entry.createdAt as number : 0;
  const updated = Number.isFinite(entry.updatedAt) ? entry.updatedAt as number : created;
  const source = isObject(entry.source) ? { u: entry.source.url, t: entry.source.title } : undefined;

  // Storage keeps rules it can't read, for newer versions; a backup must use ones this version knows.
  // Stryker disable next-line ConditionalExpression: without the typeof check, a non-string that reads as a rule (["1d"]) is still dropped by decodeFields.
  const repeat = typeof entry.repeat === "string" && parseRule(entry.repeat) !== null ? entry.repeat : undefined;

  // Reuse the storage decoder, so the same checks apply to imported fields.
  const history = Array.isArray(entry.history) ? encodeHistory(entry.history.filter(time => Number.isFinite(time) && (time as number) > 0) as Array<number>) : undefined;
  const fields = decodeFields({ t: text, d: 0, p: position, c: created, u: updated, l: entry.list, w: entry.due, r: repeat, s: source, y: entry.today, h: history, v: entry.hidden === true ? 1 : undefined, n: entry.pinned === true ? 1 : undefined, g: entry.stage, f: entry.doneAt } as never);

  seen.add(entry.id);

  return {
    ...decodeTodo(entry.id, encodeTodo({ text, done: entry.done === true, position, createdAt: created, updatedAt: updated, ...fields }), "sync"),
    keepOnDevice: entry.keepOnDevice === true,
    ...(entry.keepOnDevice === true && entry.keptWithList === true ? { keptWithList: true } : {}),
  };
}

/**
 * Reads and checks a backup file. Anything malformed in a to-do (a bad date,
 * an unsafe link), a list or an attachment is dropped rather than imported;
 * a file that isn't a Swift TODO backup is refused. Older backups, without the
 * trash, the device's settings or attachments, still import.
 *
 * @param text The file's content.
 * @returns What will be imported, with counts for a preview.
 * @throws {TodoError} `invalid-backup` when the file isn't a usable backup.
 */
export function parseBackup(text: string): TBackupPreview {
  if (text.length > MAX_BACKUP_SIZE) {
    fail();
  }

  let raw: unknown = null;

  try {
    raw = JSON.parse(text);
  }
  catch {
    // Not JSON: refused just below, like any other non-backup.
  }

  if (!isObject(raw) || raw.app !== BACKUP_APP || typeof raw.version !== "number" || !Array.isArray(raw.todos)) {
    fail();
  }

  const seen = new Set<string>();
  const todos = raw.todos.slice(0, MAX_BACKUP_TODOS).map(entry => readTodo(entry, seen)).filter(todo => todo !== null);
  const trash: Array<TTrashedTodo> = [];

  // The trash, where each to-do also says when it was deleted.
  for (const entry of [raw.trash].flat().slice(0, MAX_BACKUP_TODOS)) {
    const todo = isObject(entry) && Number.isFinite(entry.deletedAt) ? readTodo(entry, seen) : null;

    if (todo !== null) {
      trash.push({ ...todo, deletedAt: (entry as { deletedAt: number }).deletedAt });
    }
  }

  // A missing or odd "lists" becomes entries that parseLists skips.
  const lists = parseLists([raw.lists].flat().map(list => (isObject(list) ? { i: list.id, n: list.name, e: list.emoji ?? undefined, s: encodeListState(list.state) } : null)));
  const device = parseDeviceSettings(raw.device);

  return {
    data: { todos, lists, prefs: isObject(raw.prefs) ? parsePrefs(raw.prefs) : null, trash, ...(device === null ? {} : { deviceLists: device.lists }) },
    todos: todos.length,
    lists: lists.length,
    device,
    attachments: parseAttachments(raw.attachments),
  };
}
