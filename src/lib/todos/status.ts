import type { TTodo } from "./model";

import { isObject } from "@eoussama/core";
import { customAlphabet } from "nanoid";

import { isOneOf } from "../values";



/** Where a to-do stands: not started, under way, or finished. */
export const STATUSES = ["todo", "doing", "done"] as const;
export type TStatus = (typeof STATUSES)[number];

/**
 * Reads the order the list's sections (To do, In progress, Done) are shown in:
 * the statuses it names, each once, then any it leaves out, in their usual order.
 *
 * @param value The stored order.
 * @returns Every status, once.
 */
export function parseSectionOrder(value: unknown): Array<TStatus> {
  const named = Array.isArray(value) ? value.filter(entry => isOneOf(STATUSES, entry)) : [];

  return [...new Set([...named, ...STATUSES])];
}

/**
 * Puts the sections on show in a new order, leaving the others (empty, so
 * without a title to drag) in their places among them.
 *
 * @param order Every section, in order.
 * @param shown The sections on show, in their new order.
 * @returns Every section, in the new order.
 */
export function reorderSections(order: ReadonlyArray<TStatus>, shown: ReadonlyArray<TStatus>): Array<TStatus> {
  const showing = new Set(shown);
  let next = 0;

  return order.map(status => (showing.has(status) ? shown[next++]! : status));
}

/** A stage of one's own (like "Review" or "Waiting"), under one of the three statuses. */
export type TStage = {
  id: string;
  name: string;
  status: TStatus;
};

/** Most stages of one's own under each status. */
export const MAX_STAGES_PER_STATUS = 6;
export const MAX_STAGE_NAME_LENGTH = 24;

/** Creates a stage ID, short since every to-do at that stage stores it. */
export const createStageId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 6);

const STAGE_ID_PATTERN = /^[0-9a-z]{1,12}$/;

/**
 * A to-do's stage, as stored: its status, and the stage of one's own it's at,
 * if any (`"doing"`, `"done:k3x9q1"`). The status is written out, so a to-do at
 * a stage deleted since (maybe on another device) still has its status.
 */
const STAGE_VALUE_PATTERN = /^(todo|doing|done)(?::([0-9a-z]{1,12}))?$/;

/**
 * Checks a stored stage value.
 *
 * @param value The value.
 * @returns Whether it is one.
 */
export function isStageValue(value: unknown): value is string {
  return typeof value === "string" && STAGE_VALUE_PATTERN.test(value);
}

function parseValue(stage: string | null): { status: TStatus; id: string | null } | null {
  const match = stage === null ? null : STAGE_VALUE_PATTERN.exec(stage);

  return match === null ? null : { status: match[1] as TStatus, id: match[2] ?? null };
}

/**
 * Tells a to-do's status. Being done wins: a version without stages checks a
 * to-do off (or back on) without touching its stage, which then no longer counts.
 *
 * @param todo The to-do.
 * @returns Its status.
 */
export function statusOf(todo: Pick<TTodo, "done" | "stage">): TStatus {
  const status = parseValue(todo.stage)?.status ?? "todo";

  return todo.done ? "done" : status === "done" ? "todo" : status;
}

/**
 * Finds the stage of one's own a to-do is at.
 *
 * @param todo The to-do.
 * @param stages The stages there are.
 * @returns The stage, or `null` when it's at none (or one that's gone, or no longer fits its status).
 */
export function stageOf(todo: Pick<TTodo, "done" | "stage">, stages: ReadonlyArray<TStage>): TStage | null {
  const value = parseValue(todo.stage);
  const status = statusOf(todo);

  if (value?.id == null || value.status !== status) {
    return null;
  }

  return stages.find(stage => stage.id === value.id && stage.status === status) ?? null;
}

/**
 * Says what to store for a status, and maybe a stage under it.
 *
 * @param status The status.
 * @param stage A stage of one's own under it, or nothing.
 * @returns The fields to save: whether it's done, and its stage.
 */
export function statusFields(status: TStatus, stage: Pick<TStage, "id"> | null = null): Pick<TTodo, "done" | "stage"> {
  // To do and Done, plainly, need no stage: being done (or not) says it.
  return {
    done: status === "done",
    stage: stage !== null ? `${status}:${stage.id}` : status === "doing" ? "doing" : null,
  };
}

/**
 * Cleans up a stage name: single spaces, trimmed and cut to the maximum length.
 *
 * @param name The name as typed.
 * @returns The name; empty when nothing is left.
 */
export function normalizeStageName(name: string): string {
  return Array.from(name.replace(/\s+/gu, " ").trim()).slice(0, MAX_STAGE_NAME_LENGTH).join("").trim();
}

/**
 * Reads the stored stages, skipping malformed or duplicate ones, and any past
 * the limit under a status.
 *
 * @param value The stored value.
 * @returns The stages, in order.
 */
export function parseStages(value: unknown): Array<TStage> {
  const stages: Array<TStage> = [];

  for (const entry of Array.isArray(value) ? value : []) {
    if (!isObject(entry) || typeof entry.id !== "string" || !STAGE_ID_PATTERN.test(entry.id) || !isOneOf(STATUSES, entry.status) || typeof entry.name !== "string") {
      continue;
    }

    const name = normalizeStageName(entry.name);
    const status = entry.status;

    if (name.length > 0 && !stages.some(stage => stage.id === entry.id) && stages.filter(stage => stage.status === status).length < MAX_STAGES_PER_STATUS) {
      stages.push({ id: entry.id, name, status });
    }
  }

  return stages;
}

/**
 * Lists the stages under a status, in order.
 *
 * @param stages Every stage.
 * @param status The status.
 * @returns Its stages.
 */
export function stagesUnder(stages: ReadonlyArray<TStage>, status: TStatus): Array<TStage> {
  return stages.filter(stage => stage.status === status);
}

/**
 * Adds a backup's stages of one's own to the ones here. One with the same ID,
 * or the same name under the same status, is the same stage; the rest come
 * after, as long as there's room under their status.
 *
 * @param own The stages here.
 * @param theirs The backup's.
 * @returns The stages, and what each of the backup's that isn't here under its own ID became: a stage here, or `null` when there was no room.
 */
export function mergeStages(own: ReadonlyArray<TStage>, theirs: ReadonlyArray<TStage>): { stages: Array<TStage>; renamed: Map<string, string | null> } {
  const stages = [...own];
  const renamed = new Map<string, string | null>();

  for (const stage of theirs) {
    const same = stages.find(mine => mine.id === stage.id || (mine.status === stage.status && mine.name.toLocaleLowerCase() === stage.name.toLocaleLowerCase()));

    if (same !== undefined) {
      if (same.id !== stage.id) {
        renamed.set(stage.id, same.id);
      }
    }
    else if (stagesUnder(stages, stage.status).length < MAX_STAGES_PER_STATUS) {
      stages.push(stage);
    }
    else {
      renamed.set(stage.id, null);
    }
  }

  return { stages, renamed };
}

/**
 * Points a to-do's stage at the stage it became (see {@link mergeStages}); one
 * that found no room leaves the to-do at its status, at no stage.
 *
 * @param value The stored stage.
 * @param renamed What the stages became.
 * @returns The stage to store.
 */
export function renameStage(value: string | null, renamed: ReadonlyMap<string, string | null>): string | null {
  const parsed = parseValue(value);

  if (parsed?.id == null || !renamed.has(parsed.id)) {
    return value;
  }

  const id = renamed.get(parsed.id)!;

  return id === null ? statusFields(parsed.status).stage : `${parsed.status}:${id}`;
}
