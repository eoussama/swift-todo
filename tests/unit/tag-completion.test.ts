// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TagCompletion } from "~/lib/todos/tag-completion.svelte";



describe("tagCompletion", () => {
  let text: string;
  let applied: Array<[string, number]>;
  let completion: TagCompletion;
  const tags = ["home", "homework", "health", "echo"];
  const field = (caret: number | null = text.length): { selectionStart: number | null } => ({ selectionStart: caret });
  const key = (name: string, init: KeyboardEventInit = {}): KeyboardEvent => new KeyboardEvent("keydown", { key: name, cancelable: true, bubbles: true, ...init });

  function type(value: string, caret = value.length): void {
    text = value;
    completion.input(field(caret));
  }

  beforeEach(() => {
    text = "";
    applied = [];
    completion = new TagCompletion({
      text: () => text,
      tags: () => tags,
      apply: (next, caret) => {
        text = next;
        applied.push([next, caret]);
      },
    });
  });

  it("suggests the tags in use from a bare #, and narrows them as it's typed", () => {
    type("Call #");
    expect(completion.open).toBe(true);
    expect(completion.suggestions).toEqual(["home", "homework", "health", "echo"]);
    expect(completion.index).toBe(-1);

    type("Call #ho");
    expect(completion.suggestions).toEqual(["home", "homework", "echo"]);

    type("Call #home");
    expect(completion.suggestions).toEqual(["homework"]);

    type("Call #homework");
    expect(completion.open).toBe(false);

    type("Call mom");
    expect(completion.query).toBeNull();
    expect(completion.open).toBe(false);
  });

  it("follows the caret, or the end without a field", () => {
    text = "#ho and more";
    completion.track(field(3));
    expect(completion.query).toEqual({ query: "ho", start: 0 });

    completion.track(null);
    expect(completion.caret).toBe(12);
    expect(completion.query).toBeNull();

    completion.track(field(null));
    expect(completion.caret).toBe(12);
  });

  it("moves through the suggestions with the arrows, around the ends", () => {
    type("#h");
    // Those starting with it first, then those with it inside.
    expect(completion.suggestions).toEqual(["home", "homework", "health", "echo"]);

    const down = key("ArrowDown");

    expect(completion.keydown(down)).toBe(true);
    expect(down.defaultPrevented).toBe(true);
    expect(completion.active).toBe("home");

    completion.keydown(key("ArrowDown"));
    expect(completion.index).toBe(1);
    completion.keydown(key("ArrowUp"));
    completion.keydown(key("ArrowUp"));
    expect(completion.active).toBe("echo");
    completion.keydown(key("ArrowDown"));
    expect(completion.active).toBe("home");

    // From none, up goes to the last.
    completion.active = null;
    completion.keydown(key("ArrowUp"));
    expect(completion.active).toBe("echo");
  });

  it("completes with Tab (the first, or the one moved to), or with Enter once moved to one", () => {
    type("Call #ho later", 8);

    expect(completion.keydown(key("Tab"))).toBe(true);
    expect(applied).toEqual([["Call #home later", 10]]);
    expect(completion.completed).toBe("home");
    expect(completion.caret).toBe(10);

    type("Do #ho");
    // Enter does what it does in the field until one is moved to.
    expect(completion.keydown(key("Enter"))).toBe(false);
    completion.keydown(key("ArrowDown"));
    completion.keydown(key("ArrowDown"));
    expect(completion.keydown(key("Enter"))).toBe(true);
    expect(text).toBe("Do #homework ");
    expect(completion.active).toBeNull();

    // Typing again, what was completed isn't news anymore.
    type("Do #homework x");
    expect(completion.completed).toBeNull();
  });

  it("leaves Shift+Tab, Shift+Enter, other keys and keys with modifiers to the field", () => {
    type("#ho");
    completion.keydown(key("ArrowDown"));

    expect(completion.keydown(key("Tab", { shiftKey: true }))).toBe(false);
    expect(completion.keydown(key("Enter", { shiftKey: true }))).toBe(false);
    expect(completion.keydown(key("a"))).toBe(false);
    expect(completion.keydown(key("ArrowDown", { altKey: true }))).toBe(false);
    expect(completion.keydown(key("ArrowDown", { ctrlKey: true }))).toBe(false);
    expect(completion.keydown(key("ArrowDown", { metaKey: true }))).toBe(false);
    expect(completion.keydown(key("Enter", { isComposing: true }))).toBe(false);
    expect(applied).toEqual([]);
  });

  it("closes with Escape until another # is typed, without the key going further", () => {
    type("#ho");

    // The key is the suggestions' own, so it stops there (a dialog around them stays open).
    const outside = vi.fn();
    const parent = document.createElement("div");
    const child = document.createElement("textarea");

    parent.append(child);
    parent.addEventListener("keydown", outside);
    child.addEventListener("keydown", event => completion.keydown(event));
    child.dispatchEvent(key("Escape"));
    expect(outside).not.toHaveBeenCalled();
    expect(completion.open).toBe(false);

    // More letters for the same tag: still closed.
    type("#hom");
    expect(completion.open).toBe(false);
    expect(completion.keydown(key("ArrowDown"))).toBe(false);

    // Away from it and back to a new one, it suggests again.
    type("#hom ");
    type("#hom #");
    expect(completion.open).toBe(true);
  });

  it("does nothing when asked to complete with no tag being typed", () => {
    type("Nothing here");
    completion.pick("home");
    expect(applied).toEqual([]);
  });
});
