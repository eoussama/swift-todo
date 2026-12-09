<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import type { WithElementRef } from "@/lib/utils.js";
  import { cn } from "@/lib/utils.js";



  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();

  // Cut short, it fades out at the edge it continues past, as the list's tabs do, instead of
  // stopping hard there.
  let fadeTop = $state(false);
  let fadeBottom = $state(false);

  const FADE = 24;
  const mask = $derived(fadeTop || fadeBottom ? `linear-gradient(to bottom, transparent, #000 ${fadeTop ? FADE : 0}px, #000 calc(100% - ${fadeBottom ? FADE : 0}px), transparent)` : undefined);

  function measure(): void {
    if (ref === null) {
      return;
    }

    const { scrollTop, scrollHeight, clientHeight } = ref;

    fadeTop = scrollTop > 1;
    fadeBottom = scrollTop + clientHeight < scrollHeight - 1;
  }

  $effect(() => {
    const element = ref;

    if (element === null) {
      return;
    }

    // Its own size, and what's in it: a field showing up, a list of files growing.
    const resized = new ResizeObserver(measure);
    const watch = (): void => {
      resized.disconnect();
      resized.observe(element);

      for (const child of element.children) {
        resized.observe(child);
      }
    };
    const added = new MutationObserver(watch);

    watch();
    added.observe(element, { childList: true });
    measure();

    return () => {
      resized.disconnect();
      added.disconnect();
    };
  });
</script>

<!--
  A dialog's middle: the part that scrolls when the dialog is taller than there's room for, with
  its title above and its buttons below staying in place. What's in it keeps its size rather than
  squeeze to fit. Its padding, taken back by a negative margin, leaves room for the focus rings at
  its edges, which the scrolling would cut off.
-->
<div
  bind:this={ref}
  data-slot="dialog-body"
  data-fade-top={fadeTop ? "" : undefined}
  data-fade-bottom={fadeBottom ? "" : undefined}
  class={cn("-m-1.5 flex min-h-0 flex-col overflow-y-auto p-1.5 [&>*]:shrink-0", className)}
  style:mask-image={mask}
  onscroll={measure}
  {...restProps}
>
  {@render children?.()}
</div>
