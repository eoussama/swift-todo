import type { TPrefs } from "../prefs/prefs";
import type { TList, TListState } from "../todos/lists";
import type { TTodo, TTrashedTodo } from "../todos/model";
import type { TDeviceSettings } from "./device";
import type { TBackupAttachment } from "./files";

import { formatRule } from "../time/format";
import { listLabel } from "../todos/lists";
import { shownText } from "../todos/model";
import { extractTags } from "../todos/tags";
import { listOf } from "../todos/view";



/** Identifies a Swift TODO backup file. */
export const BACKUP_APP = "swift-todo";
/** 2 adds the trash, lists put away, the device's own settings and attached files; 1 still imports. */
export const BACKUP_VERSION = 2;

export type TBackupTodo = {
  id: string;
  text: string;
  done: boolean;
  position: string;
  createdAt: number;
  updatedAt: number;
  list: string | null;
  due: string | null;
  repeat: string | null;
  source: { url: string; title: string | null } | null;
  today: string | null;
  /** Check-off times of a repeating to-do, in milliseconds, oldest first. */
  history: ReadonlyArray<number>;
  hidden: boolean;
  pinned: boolean;
  /** In progress, or at a stage of one's own (see `todos/status.ts`). */
  stage: string | null;
  /** When it was checked off, in milliseconds. */
  doneAt: number | null;
  keepOnDevice: boolean;
  /** Kept on the device with its list, rather than by hand. */
  keptWithList: boolean;
};

export type TBackup = {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  lists: Array<{ id: string; name: string; emoji: string | null; state?: TListState }>;
  todos: Array<TBackupTodo>;
  /** Deleted to-dos, still in the trash. */
  trash: Array<TBackupTodo & { deletedAt: number }>;
  prefs: TPrefs;
  /** How the device the backup was made on shows things. */
  device: TDeviceSettings;
  /** The files attached to the to-dos, on that device. */
  attachments: Array<TBackupAttachment>;
};

/** Everything a backup holds. */
export type TBackupData = {
  todos: ReadonlyArray<TTodo>;
  trash: ReadonlyArray<TTrashedTodo>;
  lists: ReadonlyArray<TList>;
  prefs: TPrefs;
  device: TDeviceSettings;
  attachments: ReadonlyArray<TBackupAttachment>;
};

function backupTodo(todo: TTodo): TBackupTodo {
  return {
    id: todo.id,
    text: todo.text,
    done: todo.done,
    position: todo.position,
    createdAt: todo.createdAt,
    updatedAt: todo.updatedAt,
    list: todo.list,
    due: todo.due,
    repeat: todo.repeat,
    source: todo.source,
    today: todo.today,
    history: todo.history,
    hidden: todo.hidden,
    pinned: todo.pinned,
    stage: todo.stage,
    doneAt: todo.doneAt,
    keepOnDevice: todo.keepOnDevice,
    keptWithList: todo.keptWithList === true,
  };
}

/**
 * Builds a full backup: lists (put away or not), every to-do with all its
 * details, the trash, settings, how this device shows things, and the files
 * attached on it, so importing it brings everything back as it was.
 *
 * @param data Everything to back up.
 * @param now When the backup is made.
 * @returns The backup, ready for `JSON.stringify`.
 */
export function toBackup(data: TBackupData, now: Date): TBackup {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    lists: data.lists.map(list => ({ id: list.id, name: list.name, emoji: list.emoji, ...(list.state === undefined ? {} : { state: list.state }) })),
    todos: data.todos.map(backupTodo),
    trash: data.trash.map(todo => ({ ...backupTodo(todo), deletedAt: todo.deletedAt })),
    prefs: data.prefs,
    device: data.device,
    attachments: [...data.attachments],
  };
}

// Lines after a to-do's first, in Markdown: lined up under its text, after "- [ ] ".
const MARKDOWN_INDENT = "      ";

/**
 * Keeps a to-do's later lines in its Markdown list item: indented under its
 * text, each on a line of its own (a backslash breaks the line), and escaped
 * where they'd start a heading, a list or a rule.
 *
 * @param text The to-do's text, already escaped.
 * @returns The lines, joined for a list item.
 */
function markdownLines(text: string): string {
  return text.split("\n").map((line, index, lines) => {
    // The first line follows "- [ ] ", so only later ones could start something.
    if (index === 0) {
      return line;
    }

    const safe = line.replace(/^([#+=-])/, "\\$1").replace(/^(\d+)([.)])/, "$1\\$2");

    // A blank line starts a new paragraph instead, which a backslash would run into.
    return line === "" || lines[index - 1] === "" ? `\n${line === "" ? "" : MARKDOWN_INDENT + safe}` : `\\\n${MARKDOWN_INDENT}${safe}`;
  }).join("");
}

function groupByList(todos: ReadonlyArray<TTodo>, lists: ReadonlyArray<TList>, inbox: string): Array<{ name: string; todos: Array<TTodo> }> {
  const groups = [{ id: null as string | null, name: inbox }, ...lists.map(list => ({ id: list.id as string | null, name: listLabel(list) }))];

  return groups
    .map(group => ({ name: group.name, todos: todos.filter(todo => listOf(todo, lists) === group.id) }))
    .filter(group => group.todos.length > 0);
}

/**
 * Writes to-dos as a Markdown checklist, grouped by list, with 📅 dates and 🔁 repeats.
 *
 * @param todos The to-dos.
 * @param lists The lists, for headings.
 * @param inbox The Inbox's name, in the user's language.
 * @param hidden What to write for a hidden to-do, like "Hidden to-do"; its link is left out too.
 * @returns The Markdown text.
 */
export function toMarkdown(todos: ReadonlyArray<TTodo>, lists: ReadonlyArray<TList>, inbox: string, hidden: string): string {
  // Escape characters that would start Markdown structure (or HTML) in user text.
  const escape = (text: string): string => text.replace(/([\\`*_[\]<>])/g, "\\$1");

  return groupByList(todos, lists, inbox)
    .map(group => [
      `## ${escape(group.name)}`,
      "",
      ...group.todos.map((todo) => {
        const details = [
          todo.due === null ? "" : ` 📅 ${todo.due.replace("T", " ")}`,
          todo.repeat === null ? "" : ` 🔁 ${formatRule(todo.repeat)}`,
          todo.source === null || todo.hidden ? "" : ` [↗](${todo.source.url.replace(/\)/g, "%29")})`,
        ].join("");

        return `- [${todo.done ? "x" : " "}] ${markdownLines(escape(shownText(todo, hidden)))}${details}`;
      }),
    ].join("\n"))
    .join("\n\n")
    .concat("\n");
}

/**
 * Quotes a CSV field, and neutralizes values a spreadsheet would run as a formula.
 *
 * @param value The field value.
 * @returns The safe, quoted field.
 */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;

  return /[",\n\r]/.test(safe) || safe !== value ? `"${safe.replace(/"/g, "\"\"")}"` : safe;
}

/**
 * Writes to-dos as CSV, one row per to-do.
 *
 * @param todos The to-dos.
 * @param lists The lists, for names.
 * @param inbox The Inbox's name, in the user's language.
 * @param hidden What to write for a hidden to-do, like "Hidden to-do"; its tags and link are left out too.
 * @returns The CSV text, with a header row.
 */
export function toCsv(todos: ReadonlyArray<TTodo>, lists: ReadonlyArray<TList>, inbox: string, hidden: string): string {
  const rows = todos.map((todo) => {
    const list = lists.find(item => item.id === listOf(todo, lists));
    const text = shownText(todo, hidden);

    return [
      list?.name ?? inbox,
      text,
      todo.done ? "yes" : "no",
      todo.due ?? "",
      // Stryker disable next-line ConditionalExpression: formatRule gives "" for no rule as well.
      todo.repeat === null ? "" : formatRule(todo.repeat),
      extractTags(text).join(" "),
      todo.hidden ? "" : todo.source?.url ?? "",
    ].map(csvField).join(",");
  });

  return [["list", "text", "done", "due", "repeat", "tags", "source"].join(","), ...rows].join("\r\n").concat("\r\n");
}

/**
 * Writes to-dos as plain text, one per line with a box (its later lines
 * indented under it), for pasting elsewhere; a hidden to-do shows only as hidden.
 *
 * @param todos The to-dos.
 * @param hidden What to write for a hidden one, like "Hidden to-do".
 * @returns The text.
 */
export function toPlainText(todos: ReadonlyArray<TTodo>, hidden: string): string {
  // Blank lines stay blank, without trailing spaces.
  return todos.map(todo => `${todo.done ? "☑" : "☐"} ${shownText(todo, hidden).replace(/\n(?=.)/g, "\n  ")}`).join("\n");
}
