<script lang="ts">
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import PencilLineIcon from "@lucide/svelte/icons/pencil-line";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import RepeatIcon from "@lucide/svelte/icons/repeat";
  import SlidersHorizontalIcon from "@lucide/svelte/icons/sliders-horizontal";
  import XIcon from "@lucide/svelte/icons/x";
  import { onMount, tick } from "svelte";
  import { i18n } from "#i18n";

  import { filesToAttach } from "@/lib/attachments/attachments";
  import { autosize } from "@/lib/autosize";
  import { Button } from "@/lib/components/ui/button";
  import { flagOf, readFields, saveDraft, textOf } from "@/lib/drafts.svelte";
  import { formatDue, formatRule } from "@/lib/time/format";
  import { parseTodo } from "@/lib/time/parse";
  import { TODO_LIMITS } from "@/lib/todos/limits";
  import { completeTag, suggestTags, tagQueryAt } from "@/lib/todos/tags";
  import { mergeProps } from "@/lib/utils";

  import PendingFiles from "./PendingFiles.svelte";
  import Tip from "./Tip.svelte";



  type Props = {
    /** Adds the to-do with what was understood; resolves to whether it was added, so the text can be cleared. */
    onadd: (text: string, fields: { due: string | null; repeat: string | null }) => Promise<boolean>;
    /** Called on Arrow Down, to move focus into the list. */
    onnavigatedown: () => void;
    /** Opens the full form for the to-do being written, with what was understood, to add it from there. */
    ondetails: (text: string, fields: { due: string | null; repeat: string | null }) => void;
    /** Tags in use, most used first, for suggestions after `#`. */
    tags?: ReadonlyArray<string>;
    /** Files pasted or dropped on it, attached to the to-do once it's added. */
    files?: Array<File>;
    /** Says where a to-do with the same text already is ("Already on this list"), or `null`. */
    duplicate?: (text: string) => string | null;
  };

  let { onadd, onnavigatedown, ondetails, tags = [], files = $bindable([]), duplicate = () => null }: Props = $props();

  /** The counter shows once this few characters are left. */
  const COUNTER_THRESHOLD = 50;

  // What was typed before the popup last closed, and whether its date was dismissed.
  const saved = readFields("input");
  let value = $state(textOf(saved, "text", ""));
  let ref = $state<HTMLTextAreaElement | null>(null);
  let form = $state<HTMLFormElement | null>(null);

  // Files dragged over the input, to drop on it.
  let dropping = $state(false);

  function take(event: ClipboardEvent | DragEvent): void {
    const taken = filesToAttach("clipboardData" in event ? event.clipboardData : event.dataTransfer);

    if (taken.length > 0) {
      event.preventDefault();
      files = [...files, ...taken];
      ref?.focus();
    }
  }

  const left = $derived(TODO_LIMITS.maxTextLength - value.length);
  const showCounter = $derived(left <= COUNTER_THRESHOLD);
  // Screen readers hear the count at a few steps, not on every key.
  const milestone = $derived([0, 10, 20, COUNTER_THRESHOLD].find(step => left <= step) ?? null);
  const empty = $derived(value.trim().length === 0);

  // Dates and repeats typed in the text ("tomorrow 3pm", "every day"), unless dismissed.
  let ignoreParse = $state(flagOf(saved, "ignore", false));
  const parsed = $derived(parseTodo(value, new Date()));
  const understood = $derived(!ignoreParse && (parsed.due !== null || parsed.repeat !== null));
  // Worked out once for the chip and the status line.
  const dueLabel = $derived(parsed.due === null ? null : formatDue(parsed.due, new Date()).label);
  const ruleLabel = $derived(parsed.repeat === null ? null : formatRule(parsed.repeat));

  // The same to-do already there, said as it's typed: only said, it can still be added.
  const already = $derived(empty ? null : duplicate(understood ? parsed.text : value));

  $effect(() => {
    // Typing something new brings parsing back.
    if (value.trim().length === 0) {
      ignoreParse = false;
    }
  });

  // Kept while the popup is closed, until added.
  $effect(() => {
    saveDraft("input", value === "" ? null : { text: value, ignore: ignoreParse });
  });

  // Tag suggestions for the `#word` being typed at the caret.
  let caret = $state(0);
  const query = $derived(tagQueryAt(value, caret));
  const suggestions = $derived(query === null ? [] : suggestTags(tags, query.query));

  function trackCaret(): void {
    caret = ref?.selectionStart ?? value.length;
  }

  // The tag just completed, said once, until the next thing typed.
  let completedTag = $state<string | null>(null);

  async function pick(tag: string): Promise<void> {
    if (query === null) {
      return;
    }

    const completed = completeTag(value, query.start, caret, tag);

    value = completed.text;
    completedTag = tag;
    await tick();
    ref?.focus();
    ref?.setSelectionRange(completed.caret, completed.caret);
    caret = completed.caret;
  }

  /** Moves focus to the input. */
  export function focus(): void {
    ref?.focus();
  }

  onMount(() => {
    // Focus right away so typing works as soon as the popup opens, after anything kept from last time.
    ref?.focus();
    ref?.setSelectionRange(value.length, value.length);
    caret = value.length;
  });

  async function submit(event: Event): Promise<void> {
    event.preventDefault();

    if (empty) {
      return;
    }

    // Clear right away, so typing the next to-do while this one saves isn't wiped;
    // put the text back only if adding failed and nothing new was typed.
    const submitted = value;
    const text = understood ? parsed.text : submitted;
    const fields = understood ? { due: parsed.due, repeat: parsed.repeat } : { due: null, repeat: null };

    value = "";
    caret = 0;

    if (!(await onadd(text, fields)) && value === "") {
      value = submitted;
    }

    ref?.focus();
  }

  // The to-do as typed, with the date and repeat understood from it, unless dismissed.
  function understoodNow(): { text: string; fields: { due: string | null; repeat: string | null } } {
    return understood ? { text: parsed.text, fields: { due: parsed.due, repeat: parsed.repeat } } : { text: value, fields: { due: null, repeat: null } };
  }

  function details(): void {
    if (!empty) {
      const { text, fields } = understoodNow();

      ondetails(text, fields);
    }
  }

  /** Empties the input, once the to-do it held was added from the full form. */
  export function clear(): void {
    value = "";
    caret = 0;
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
      // Ctrl+Enter: add it with details, from the full form.
      event.preventDefault();
      details();
    }
    else if (event.key === "Tab" && !event.shiftKey && suggestions.length > 0) {
      event.preventDefault();
      void pick(suggestions[0]!);
    }
    else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      // Enter adds the to-do; Shift+Enter starts a new line in it.
      event.preventDefault();
      form?.requestSubmit();
    }
    else if (event.key === "ArrowDown" && !value.slice(ref?.selectionEnd ?? 0).includes("\n")) {
      // From the last line down into the list; above it, the caret moves down a line.
      event.preventDefault();
      onnavigatedown();
    }
    else if (event.key === "Escape" && understood) {
      // Keeps the words as typed, like the chip's ✕, without leaving the input.
      event.preventDefault();
      event.stopPropagation();
      ignoreParse = true;
    }
  }
</script>

<!-- The first line of the sheet. Focus darkens its rule and highlights it like a marker. -->
<form
  bind:this={form}
  class={["margin-line relative flex min-h-12 shrink-0 items-start border-b-2 border-rule pr-2 transition-colors focus-within:border-border focus-within:bg-highlight", dropping && "outline-2 -outline-offset-2 outline-primary outline-dashed"]}
  onsubmit={submit}
  onpaste={take}
  ondragover={(event) => {
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      dropping = true;
    }
  }}
  ondragleave={(event) => {
    if (!form?.contains(event.relatedTarget as Node | null)) {
      dropping = false;
    }
  }}
  ondrop={(event) => {
    dropping = false;
    take(event);
  }}
>
  <!-- The icon and the button stay on the first line as the to-do grows to more. -->
  <label for="new-todo" class="flex h-12 w-10 shrink-0 items-center justify-center text-muted-foreground">
    <PencilLineIcon class="size-[18px]" />
    <span class="sr-only">{i18n.t("input.label")}</span>
  </label>

  <!-- One line, growing with the text (Shift+Enter for a new line) up to five, then scrolling; files to attach under it. -->
  <div class="flex min-w-0 flex-1 flex-col">
    <textarea
      id="new-todo"
      bind:this={ref}
      bind:value
      use:autosize={value}
      rows={1}
      class="block max-h-36 min-h-12 w-full min-w-0 resize-none bg-transparent py-3 pr-2 pl-3 text-[16px] leading-6 written outline-none [overflow-wrap:anywhere] placeholder:font-hand placeholder:text-[22px] placeholder:font-semibold placeholder:text-muted-foreground"
      placeholder={i18n.t("input.placeholder")}
      maxlength={TODO_LIMITS.maxTextLength}
      autocomplete="off"
      spellcheck="true"
      enterkeyhint="done"
      aria-describedby={showCounter ? "new-todo-counter" : undefined}
      aria-keyshortcuts="/"
      {onkeydown}
      oninput={() => {
        completedTag = null;
        trackCaret();
      }}
      onkeyup={trackCaret}
      onclick={trackCaret}
    ></textarea>
    <PendingFiles bind:files class="-mt-1 pb-2 pl-3" />
  </div>

  <!-- Add, and once there's text, joined on its left, add with details: one pill, split by a line. -->
  <div class={["mt-2 flex shrink-0 items-center rounded-full", !empty && "shadow-sticker-sm"]}>
    {#if !empty}
      <Button
        variant="default"
        size="icon-sm"
        class="w-7 rounded-l-full rounded-r-none border-r-0 pl-0.5 shadow-none brightness-95 animate-in fade-in-0 slide-in-from-right-2 duration-200 active:translate-y-0"
        tooltip={i18n.t("input.details")}
        shortcut="Ctrl+Enter"
        onmousedown={(event: MouseEvent) => event.preventDefault()}
        onclick={details}
      >
        <SlidersHorizontalIcon class="size-[15px]" strokeWidth={2.5} />
      </Button>
    {/if}
    <Button
      type="submit"
      variant="default"
      size="icon-sm"
      class={["transition-[opacity,transform]", empty ? "scale-90 rounded-full opacity-40" : "rounded-l-none rounded-r-full shadow-none active:translate-y-0"]}
      tooltip={i18n.t("input.add")}
      shortcut="Enter"
      disabled={empty}
    >
      <PlusIcon class="size-[18px]" strokeWidth={3} />
    </Button>
  </div>

  {#if suggestions.length > 0}
    <!-- Tab completes the first suggestion; clicking completes any. -->
    <div class="absolute top-full left-[52px] z-20 mt-1 flex flex-wrap gap-1" role="group" aria-label={i18n.t("tags.suggestions")}>
      {#each suggestions as tag (tag)}
        <button
          type="button"
          tabindex={-1}
          class="rounded-full border-2 border-border bg-sheet px-2 text-[12.5px] leading-5 font-extrabold shadow-sticker-sm hover:bg-sky"
          onmousedown={event => event.preventDefault()}
          onclick={() => void pick(tag)}
        >#{tag}</button>
      {/each}
    </div>
  {/if}

  {#if (understood || already !== null) && suggestions.length === 0}
    <!-- Under the line: what the text was understood as, and whether it's on the list already. -->
    <div class="pointer-events-none absolute top-full right-2 left-[52px] z-20 mt-1 flex flex-wrap items-center gap-1 [&>*]:pointer-events-auto">
      {#if understood}
        <!-- What the text was understood as; the ✕ keeps the words as plain text instead. Screen readers hear the
             status below, so only the ✕ is left for them here. -->
        <div class="flex items-center gap-1 rounded-full border-2 border-border bg-sheet py-0.5 pr-0.5 pl-2 text-[12px] font-extrabold shadow-sticker-sm">
          {#if parsed.due !== null}
            <CalendarIcon class="size-3.5" aria-hidden="true" />
            <span aria-hidden="true">{dueLabel}</span>
          {/if}
          {#if parsed.repeat !== null}
            <RepeatIcon class="ml-1 size-3.5" aria-hidden="true" />
            <span aria-hidden="true">{ruleLabel}</span>
          {/if}
          <Tip label={i18n.t("input.ignore")}>
            {#snippet children(tip)}
              <button
                {...mergeProps(tip, { onclick: () => (ignoreParse = true) })}
                type="button"
                tabindex={-1}
                class="-my-1 ml-0.5 grid size-6 place-items-center rounded-full hover:bg-muted"
                aria-label={i18n.t("input.ignore")}
                onmousedown={event => event.preventDefault()}
              >
                <XIcon class="size-3" strokeWidth={3} />
              </button>
            {/snippet}
          </Tip>
        </div>
      {/if}
      {#if already !== null}
        <p class="flex min-w-0 items-center gap-1 rounded-full border-2 border-border bg-sheet px-2 py-0.5 text-[12px] font-extrabold text-warning shadow-sticker-sm" data-duplicate aria-hidden="true">
          <CopyIcon class="size-3.5 shrink-0" />
          <span class="truncate">{already}</span>
        </p>
      {/if}
    </div>
  {/if}

  {#if showCounter}
    <p
      id="new-todo-counter"
      class={["absolute right-12 -bottom-[9px] rounded-full border-2 border-border bg-sheet px-1.5 text-[11px] leading-4 font-bold", left === 0 ? "text-destructive" : "text-foreground"]}
    >
      {i18n.t("input.charactersLeft", left)}
    </p>
  {/if}

  <!-- Always present, so changes are announced: tag suggestions, what the text was understood as, and the characters left. -->
  <p class="sr-only" role="status">
    {suggestions.length > 0 ? i18n.t("tags.complete", [suggestions[0]!]) : completedTag === null ? "" : i18n.t("tags.completed", [completedTag])}
    {understood && suggestions.length === 0
      ? i18n.t("item.understoodAs", [[dueLabel, ruleLabel].filter(part => part !== null && part !== "").join(", ")])
      : ""}
    {already === null || suggestions.length > 0 ? "" : already}
    {milestone === null ? "" : i18n.t("input.charactersLeft", milestone)}
  </p>
</form>
