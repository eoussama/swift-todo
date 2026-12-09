<script lang="ts">
  import type { TagCompletion } from "@/lib/todos/tag-completion.svelte";

  import { i18n } from "#i18n";

  import { Keys } from "@/lib/components/ui/keys";
  import { optionId } from "@/lib/todos/tag-completion.svelte";
  import { cn } from "@/lib/utils";



  type Props = {
    completion: TagCompletion;
    /** The list's ID, which the field points to with `aria-controls`, and its options' prefix. */
    id: string;
    /**
     * "below" floats it under the field (inside a positioned parent), turning it above when the
     * space below runs out; "inline" puts it in the flow, for fields in a scrolling, faded area.
     */
    placement?: "below" | "inline";
    class?: string;
  };

  const { completion, id, placement = "below", class: className }: Props = $props();

  let list = $state<HTMLElement | null>(null);
  let above = $state(false);

  // Whatever clips it: the nearest scrolling or clipping parent, or the popup.
  function clipOf(element: HTMLElement): DOMRect | { top: number; bottom: number } {
    for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY !== "visible") {
        return parent.getBoundingClientRect();
      }
    }

    return { top: 0, bottom: window.innerHeight };
  }

  // Under the field unless it would be cut off there and fits better above it.
  $effect(() => {
    if (placement !== "below" || list === null || !completion.open) {
      return;
    }

    void completion.suggestions.length;

    const anchor = list.parentElement!.getBoundingClientRect();
    const clip = clipOf(list);
    const height = list.offsetHeight + 4;

    above = anchor.bottom + height > clip.bottom && anchor.top - height >= clip.top;
  });

  // The option the arrows reach stays in view.
  $effect(() => {
    if (completion.index !== -1) {
      list?.querySelector(`#${CSS.escape(optionId(id, completion.index))}`)?.scrollIntoView({ block: "nearest" });
    }
  });
</script>

{#if completion.open}
  <!-- Clicking an option keeps the focus in the field, which an edit saves on leaving. -->
  <ul
    bind:this={list}
    {id}
    role="listbox"
    aria-label={i18n.t("tags.suggestions")}
    class={cn(
      "z-30 flex max-h-[11.5rem] min-w-40 flex-col overflow-y-auto rounded-lg border-2 border-border bg-popover p-1 text-popover-foreground shadow-sticker",
      placement === "below" ? ["absolute", above ? "bottom-full mb-1" : "top-full mt-1"] : "self-start",
      className,
    )}
  >
    {#each completion.suggestions as tag, index (tag)}
      <!-- Moved to with the arrows, or where Tab goes: the first, until the arrows move. -->
      {@const taken = index === Math.max(completion.index, 0)}
      <!-- The keyboard stays in the field, which moves through these and takes one (aria-activedescendant). -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id={optionId(id, index)}
        role="option"
        tabindex={-1}
        aria-selected={index === completion.index}
        class={[
          "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-[13px] font-extrabold select-none",
          index === completion.index ? "bg-accent text-accent-foreground" : "hover:bg-muted",
        ]}
        onmousedown={event => event.preventDefault()}
        onclick={() => void completion.pick(tag)}
      >
        <span class="min-w-0 flex-1 truncate">#{tag}</span>
        {#if taken}
          <Keys keys="Tab" class="opacity-70" />
        {/if}
      </li>
    {/each}
  </ul>
{/if}
