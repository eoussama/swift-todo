import { tick } from "svelte";

import { completeTag, suggestTags, tagQueryAt } from "./tags";



/** What of a text field the suggestions use: its caret, and putting it back after completing. */
export type TTagField = {
  selectionStart: number | null;
  focus: () => void;
  setSelectionRange: (start: number, end: number) => void;
};

export type TTagCompletionOptions = {
  /** The field's text. */
  text: () => string;
  /** Tags in use, most used first. */
  tags: () => ReadonlyArray<string>;
  /** The field, or `null` while it isn't there. */
  field: () => TTagField | null;
  /** Puts the completed text in the field; the caret is put after the tag once it's there. */
  apply: (text: string) => void;
};

/** What a field spreads on itself to suggest tags: their list, the option moved to, and following the caret. */
export type TTagFieldProps = {
  "aria-autocomplete": "list";
  "aria-controls": string | undefined;
  "aria-activedescendant": string | undefined;
  "oninput": () => void;
  "onkeyup": () => void;
  "onclick": () => void;
};

/**
 * Names a suggestion in a list, for `aria-activedescendant`.
 *
 * @param list The list's ID.
 * @param index The suggestion's place in it.
 * @returns Its ID.
 */
export function optionId(list: string, index: number): string {
  return `${list}-${index}`;
}

/**
 * Suggests the tags in use for the `#word` being typed at the caret of a
 * field, like an autocomplete: the arrows move through them, Tab takes the
 * one moved to (or the first), Enter takes one only once moved to (so Enter
 * still does what it does in the field), and Escape closes them until another
 * `#` is typed.
 */
export class TagCompletion {
  /** Where the caret is in the field. */
  caret = $state(0);
  /** The tag the arrows moved to, or `null` before they did. */
  active = $state<string | null>(null);
  /** The tag just completed, for announcing, until the next thing typed. */
  completed = $state<string | null>(null);
  // Escape closed the suggestions for the `#` at this position.
  #dismissed = $state<number | null>(null);
  readonly #options: TTagCompletionOptions;

  /** The `#word` at the caret, and where its `#` is. */
  readonly query = $derived.by(() => tagQueryAt(this.#options.text(), this.caret));
  /** The tags it could be, best first. */
  readonly suggestions = $derived.by(() => (this.query === null ? [] : suggestTags(this.#options.tags(), this.query.query)));
  /** Whether the suggestions show. */
  readonly open = $derived(this.suggestions.length > 0 && this.#dismissed !== this.query!.start);
  /** Which suggestion the arrows moved to, or -1. */
  readonly index = $derived(this.active === null ? -1 : this.suggestions.indexOf(this.active));

  /**
   * Creates the suggestions for a field.
   *
   * @param options The field, its text and the tags, and how to complete it.
   */
  constructor(options: TTagCompletionOptions) {
    this.#options = options;
  }

  /** Follows the caret, after a key, a click or typing. */
  track(): void {
    this.caret = this.#options.field()?.selectionStart ?? this.#options.text().length;

    // Away from any `#`, Escape stops counting: the next `#` there suggests again.
    if (this.query === null) {
      this.#dismissed = null;
    }

    // Closed, the one moved to is forgotten: Enter goes back to the field until the arrows move again.
    if (!this.open) {
      this.active = null;
    }
  }

  /** Follows typing: what was just completed isn't news anymore. */
  input(): void {
    this.completed = null;
    this.track();
  }

  /**
   * What the field spreads on itself.
   *
   * @param list The ID of the list of suggestions.
   * @returns The attributes and handlers.
   */
  props(list: string): TTagFieldProps {
    return {
      "aria-autocomplete": "list",
      "aria-controls": this.open ? list : undefined,
      "aria-activedescendant": this.open && this.index !== -1 ? optionId(list, this.index) : undefined,
      "oninput": () => this.input(),
      "onkeyup": () => this.track(),
      "onclick": () => this.track(),
    };
  }

  /**
   * Completes the tag being typed, with the caret after it.
   *
   * @param tag The tag, without `#`.
   * @returns Once the caret is in place.
   */
  async pick(tag: string): Promise<void> {
    const query = this.query;

    if (query === null) {
      return;
    }

    const done = completeTag(this.#options.text(), query.start, this.caret, tag);

    this.active = null;
    this.completed = tag;
    this.caret = done.caret;
    this.#options.apply(done.text);
    await tick();

    const field = this.#options.field();

    field?.focus();
    field?.setSelectionRange(done.caret, done.caret);
  }

  /**
   * Handles a key in the field while suggestions show.
   *
   * @param event The key event.
   * @returns Whether the key was for the suggestions; if so, the field leaves it alone.
   */
  keydown(event: KeyboardEvent): boolean {
    if (!this.open || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) {
      return false;
    }

    const count = this.suggestions.length;
    const index = this.index;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;

      this.active = this.suggestions[index === -1 ? (step === 1 ? 0 : count - 1) : (index + step + count) % count]!;
    }
    else if (event.key === "Tab" && !event.shiftKey) {
      void this.pick(this.suggestions[Math.max(index, 0)]!);
    }
    else if (event.key === "Enter" && !event.shiftKey && index !== -1) {
      void this.pick(this.suggestions[index]!);
    }
    else if (event.key === "Escape") {
      this.#dismissed = this.query!.start;
      this.active = null;
    }
    else {
      return false;
    }

    event.preventDefault();
    // Escape closes only the suggestions, not the dialog or the edit around them.
    event.stopPropagation();

    return true;
  }
}
