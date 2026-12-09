import { completeTag, suggestTags, tagQueryAt } from "./tags";



export type TTagCompletionOptions = {
  /** The field's text. */
  text: () => string;
  /** Tags in use, most used first. */
  tags: () => ReadonlyArray<string>;
  /** Puts the completed text in the field, with the caret after the tag. */
  apply: (text: string, caret: number) => void;
};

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
   * @param options The field's text and tags, and how to complete it.
   */
  constructor(options: TTagCompletionOptions) {
    this.#options = options;
  }

  /**
   * Follows the caret, after a key, a click or typing.
   *
   * @param field The field, or `null` before it's there.
   * @param field.selectionStart Where its caret is.
   */
  track(field: { selectionStart: number | null } | null): void {
    this.caret = field?.selectionStart ?? this.#options.text().length;

    // Away from any `#`, Escape stops counting: the next `#` there suggests again.
    if (this.query === null) {
      this.#dismissed = null;
    }
  }

  /**
   * Follows typing: what was just completed isn't news anymore.
   *
   * @param field The field typed in.
   * @param field.selectionStart Where its caret is.
   */
  input(field: { selectionStart: number | null } | null): void {
    this.completed = null;
    this.track(field);
  }

  /**
   * Completes the tag being typed.
   *
   * @param tag The tag, without `#`.
   */
  pick(tag: string): void {
    const query = this.query;

    if (query === null) {
      return;
    }

    const done = completeTag(this.#options.text(), query.start, this.caret, tag);

    this.active = null;
    this.completed = tag;
    this.caret = done.caret;
    this.#options.apply(done.text, done.caret);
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
      this.pick(this.suggestions[Math.max(index, 0)]!);
    }
    else if (event.key === "Enter" && !event.shiftKey && index !== -1) {
      this.pick(this.suggestions[index]!);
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
