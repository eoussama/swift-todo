import type { TAttachment } from "../attachments/attachments";
import type { TRestored } from "../attachments/attachments.svelte";

import { isObject } from "@eoussama/core";

import { ATTACHMENT_LIMITS, createAttachmentId } from "../attachments/attachments";



/** A file attached to a to-do, as a backup keeps it: its details, and its bytes in base64. */
export type TBackupAttachment = Omit<TAttachment, "size"> & { data: string };

/** The part of the attachment store a backup reads and writes. */
export type TAttachmentSource = {
  items: ReadonlyArray<TAttachment>;
  ready: boolean;
  start: () => Promise<void>;
  read: (attachment: TAttachment) => Promise<Blob | null>;
  restore: (entries: ReadonlyArray<{ attachment: TAttachment; data: ArrayBuffer }>) => Promise<TRestored>;
  relink: (moves: ReadonlyArray<{ id: string; todo: string }>) => Promise<boolean>;
};

/** Most attachments a backup brings back: 10 on each of 100 to-dos would be the most anyone keeps. */
export const MAX_BACKUP_ATTACHMENTS = 1_000;

/** What a to-do's or an attachment's ID in a backup looks like. */
export const ID_PATTERN = /^[0-9a-z]{1,32}$/;
const BASE64_PATTERN = /^[A-Z0-9+/]*={0,2}$/i;
const MAX_NAME_LENGTH = 255;
const MAX_TYPE_LENGTH = 127;
// Bytes turned into text a piece at a time, to stay clear of the limit on arguments to a call.
const CHUNK = 0x8000;

// The browser's own base64, much quicker on a big file, where it has it (Chrome 140, Firefox 133).
type TNativeBase64 = { toBase64?: (this: Uint8Array) => string; fromBase64?: (text: string) => Uint8Array<ArrayBuffer> };

/**
 * Writes bytes as base64.
 *
 * @param bytes The bytes.
 * @returns The base64 text.
 */
export function toBase64(bytes: Uint8Array): string {
  const native = (Uint8Array.prototype as TNativeBase64).toBase64;

  if (native !== undefined) {
    return native.call(bytes);
  }

  let text = "";

  for (let start = 0; start < bytes.length; start += CHUNK) {
    text += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }

  return btoa(text);
}

/**
 * Reads base64 back into bytes.
 *
 * @param text The base64 text.
 * @returns The bytes.
 */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const native = (Uint8Array as TNativeBase64).fromBase64;

  if (native !== undefined) {
    return native(text);
  }

  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

/**
 * How many bytes a base64 text holds.
 *
 * @param text The base64 text.
 * @returns The size, in bytes.
 */
export function base64Size(text: string): number {
  return Math.floor(text.length * 3 / 4) - (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0);
}

/**
 * Reads the attachments of the to-dos in a backup (in the list or the trash),
 * with their files, for the backup to keep.
 *
 * @param store The attachments on this device.
 * @param todos The IDs of the to-dos backed up.
 * @returns The attachments, oldest first; any that can't be read are left out.
 */
export async function exportAttachments(store: TAttachmentSource, todos: ReadonlySet<string>): Promise<Array<TBackupAttachment>> {
  if (!store.ready) {
    await store.start();
  }

  const entries: Array<TBackupAttachment> = [];

  for (const attachment of store.items.filter(item => todos.has(item.todo))) {
    const blob = await store.read(attachment);

    if (blob !== null) {
      const { size: _size, ...details } = attachment;

      entries.push({ ...details, data: toBase64(new Uint8Array(await blob.arrayBuffer())) });
    }
  }

  return entries;
}

/**
 * Reads a backup's attachments, leaving out anything malformed, empty or too big.
 *
 * @param value The backup's `attachments` entry.
 * @returns The attachments, at most {@link MAX_BACKUP_ATTACHMENTS}.
 */
export function parseAttachments(value: unknown): Array<TBackupAttachment> {
  const seen = new Set<string>();
  const entries: Array<TBackupAttachment> = [];

  for (const entry of Array.isArray(value) ? value : []) {
    if (!isObject(entry) || typeof entry.id !== "string" || !ID_PATTERN.test(entry.id) || seen.has(entry.id) || typeof entry.todo !== "string" || !ID_PATTERN.test(entry.todo)) {
      continue;
    }

    const name = typeof entry.name === "string" ? entry.name.trim().slice(0, MAX_NAME_LENGTH) : "";
    const data = typeof entry.data === "string" && entry.data.length % 4 === 0 && BASE64_PATTERN.test(entry.data) ? entry.data : "";
    const size = base64Size(data);

    if (name === "" || size === 0 || size > ATTACHMENT_LIMITS.fileBytes) {
      continue;
    }

    seen.add(entry.id);
    entries.push({
      id: entry.id,
      todo: entry.todo,
      name,
      type: typeof entry.type === "string" && entry.type.length <= MAX_TYPE_LENGTH ? entry.type : "",
      addedAt: Number.isFinite(entry.addedAt) ? entry.addedAt as number : 0,
      data,
    });

    if (entries.length === MAX_BACKUP_ATTACHMENTS) {
      break;
    }
  }

  return entries;
}

/**
 * Puts a backup's attachments back on the to-dos they belong to, as imported.
 * One on a to-do skipped by the import, or already here, is left out. One
 * whose ID is here on a to-do no longer in the list (the copy that replacing
 * moved to the trash) moves to the to-do imported in its place, rather than
 * take room twice; one whose ID another to-do in the list has comes back
 * under a new ID.
 *
 * @param store The attachments on this device.
 * @param entries The backup's attachments.
 * @param ids The to-dos imported: each backup ID, with the ID it has here.
 * @param live The to-dos in the list now.
 * @returns How many were put back (or moved), how many didn't fit, and how many couldn't be stored.
 */
export async function restoreAttachments(store: TAttachmentSource, entries: ReadonlyArray<TBackupAttachment>, ids: Readonly<Record<string, string>>, live: ReadonlySet<string>): Promise<TRestored> {
  if (entries.length === 0) {
    return { restored: 0, full: 0, failed: 0 };
  }

  if (!store.ready) {
    await store.start();
  }

  const copies: Array<{ attachment: TAttachment; data: ArrayBuffer }> = [];
  const moves: Array<{ id: string; todo: string }> = [];

  for (const { data, ...details } of entries) {
    const todo = Object.hasOwn(ids, details.todo) ? ids[details.todo]! : null;
    const taken = store.items.find(item => item.id === details.id);

    if (todo === null || taken?.todo === todo) {
      continue;
    }

    if (taken !== undefined && !live.has(taken.todo)) {
      moves.push({ id: taken.id, todo });
      continue;
    }

    const bytes = fromBase64(data);

    copies.push({ attachment: { ...details, id: taken === undefined ? details.id : createAttachmentId(), todo, size: bytes.byteLength }, data: bytes.buffer });
  }

  const moved = await store.relink(moves);
  const result = await store.restore(copies);

  return moved ? { ...result, restored: result.restored + moves.length } : { ...result, failed: result.failed + moves.length };
}
