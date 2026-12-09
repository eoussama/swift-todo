<script lang="ts">
  import type { TRule } from "@/lib/time/recur";
  import type { TTodo } from "@/lib/todos/model";

  import { i18n } from "#i18n";

  import { Button } from "@/lib/components/ui/button";
  import * as Dialog from "@/lib/components/ui/dialog";
  import { NumberInput } from "@/lib/components/ui/number-input";
  import { Select } from "@/lib/components/ui/select";
  import { dialogForm, keepDialog } from "@/lib/drafts.svelte";
  import { formatRule, weekdayNames } from "@/lib/time/format";
  import { baseRule, encodeRule, MAX_INTERVAL, parseRule } from "@/lib/time/recur";

  import TodoDialog from "./TodoDialog.svelte";



  type Props = {
    open: boolean;
    todo: TTodo | null;
    /** Saves the stored rule, or `null` to stop repeating. */
    onsave: (repeat: string | null) => void;
  };

  let { open = $bindable(false), todo, onsave }: Props = $props();

  type TChoice = "none" | "1d" | "wd" | "1w" | "1M" | "custom";

  const PRESETS: Array<{ id: TChoice; label: string }> = [
    { id: "none", label: i18n.t("repeatDialog.none") },
    // Named as rows name them.
    ...(["1d", "wd", "1w", "1M"] as const).map(id => ({ id, label: formatRule(id) })),
    { id: "custom", label: i18n.t("repeatDialog.custom") },
  ];

  const UNITS = [
    { id: "m", label: i18n.t("repeatDialog.minutes") },
    { id: "h", label: i18n.t("repeatDialog.hours") },
    { id: "d", label: i18n.t("repeatDialog.days") },
    { id: "w", label: i18n.t("repeatDialog.weeks") },
    { id: "M", label: i18n.t("repeatDialog.months") },
  ] as const;

  const days = weekdayNames(navigator.language);
  // Monday first, which reads more naturally in most of the world.
  const dayOrder = [1, 2, 3, 4, 5, 6, 0];

  let choice = $state<TChoice>("none");
  let every = $state<number | null>(2);
  let unit = $state<"m" | "h" | "d" | "w" | "M">("d");
  let picked = $state<Array<number>>([]);

  // Start from the to-do's current rule each time the dialog opens, or from the choice made
  // when the popup closed with it open.
  $effect.pre(() => {
    if (!open || todo === null) {
      return;
    }

    const saved = dialogForm("repeat", todo.id);

    if (saved !== null) {
      restore(saved);

      return;
    }

    // A monthly rule's day ("1M@31") comes from the due date, so it's left out here.
    const current = baseRule(todo.repeat);
    const rule = current === null ? null : parseRule(current);

    every = 2;
    unit = "d";
    picked = [];

    if (rule === null) {
      choice = "none";
    }
    else if (["1d", "wd", "1w", "1M"].includes(current!)) {
      choice = current as TChoice;
    }
    else {
      choice = "custom";

      if (rule.kind === "interval") {
        every = rule.every;
        unit = rule.unit;
      }
      else {
        picked = [...rule.days];
      }
    }
  });

  function restore(saved: Record<string, unknown>): void {
    const units = UNITS.map(option => option.id) as Array<unknown>;

    choice = PRESETS.some(preset => preset.id === saved.choice) ? saved.choice as TChoice : "none";
    every = saved.every === null || (Number.isInteger(saved.every) && (saved.every as number) >= 1 && (saved.every as number) <= MAX_INTERVAL) ? saved.every as number | null : 2;
    unit = units.includes(saved.unit) ? saved.unit as typeof unit : "d";
    picked = Array.isArray(saved.picked) ? saved.picked.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6) : [];
  }

  keepDialog("repeat", { open: () => open, id: () => todo?.id ?? null, form: () => ({ choice, every, unit, picked }) });

  function toggleDay(day: number): void {
    picked = picked.includes(day) ? picked.filter(d => d !== day) : [...picked, day];
  }

  const custom = $derived<TRule>(picked.length > 0
    ? { kind: "weekdays", days: picked }
    : { kind: "interval", every: every ?? 1, unit });

  function save(): void {
    if (choice === "none") {
      onsave(null);
    }
    else {
      onsave(choice === "custom" ? encodeRule(custom) : choice);
    }

    open = false;
  }

</script>

<TodoDialog bind:open {todo} title={i18n.t("repeatDialog.title")} description={text => i18n.t("repeatDialog.description", [text])}>
  <!-- The choices scroll when the popup is short; the buttons below stay. -->
  <Dialog.Body class="gap-3">
    <!-- Native radios: one tab stop, arrow keys move between them. -->
    <fieldset class="grid grid-cols-2 gap-1.5">
      <legend class="sr-only">{i18n.t("repeatDialog.title")}</legend>
      {#each PRESETS as preset (preset.id)}
        <label class="cursor-pointer">
          <input class="peer sr-only" type="radio" name="repeat-preset" value={preset.id} checked={choice === preset.id} onchange={() => (choice = preset.id)} />
          <span class="block rounded-md border-2 border-border bg-sheet px-2 py-1.5 text-left text-[13px] font-bold peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:focus-ring hover:bg-muted peer-checked:hover:bg-primary">
            {preset.label}
          </span>
        </label>
      {/each}
    </fieldset>

    {#if choice === "custom"}
      <div class="flex flex-col gap-2 rounded-md border-2 border-dashed border-border/50 p-2">
        <div class="flex items-center gap-2 text-[13px] font-bold">
          <span aria-hidden="true">{i18n.t("repeatDialog.every")}</span>
          <NumberInput bind:value={every} min={1} max={MAX_INTERVAL} label={i18n.t("repeatDialog.every")} less={i18n.t("repeatDialog.fewer")} more={i18n.t("repeatDialog.more")} disabled={picked.length > 0} />
          <Select
            bind:value={() => unit, next => (unit = next as typeof unit)}
            options={UNITS.map(option => ({ value: option.id, label: option.label }))}
            aria-label={i18n.t("repeatDialog.unit")}
            disabled={picked.length > 0}
            class="flex-1"
          />
        </div>

        <fieldset>
          <legend class="mb-1 text-xs font-bold text-muted-foreground">{i18n.t("repeatDialog.onDays")}</legend>
          <div class="flex gap-1">
            {#each dayOrder as day (day)}
              <button
                type="button"
                aria-pressed={picked.includes(day)}
                class={[
                  "h-8 min-w-0 flex-1 rounded-md border-2 border-border text-xs font-bold outline-none focus-visible:focus-ring",
                  picked.includes(day) ? "bg-primary text-primary-foreground" : "bg-sheet hover:bg-muted",
                ]}
                onclick={() => toggleDay(day)}
              >
                {days[day]}
              </button>
            {/each}
          </div>
        </fieldset>
      </div>
    {/if}

    <p class="text-xs font-semibold text-muted-foreground">{i18n.t("repeatDialog.hint")}</p>
  </Dialog.Body>

  <Dialog.Footer class="-mx-3 -mb-3 flex-row justify-end gap-2 rounded-b-md p-3">
    <Button variant="ghost" size="sm" onclick={() => (open = false)}>{i18n.t("schedule.cancel")}</Button>
    <Button size="sm" disabled={choice === "custom" && picked.length === 0 && (every === null || every < 1 || every > MAX_INTERVAL)} onclick={save}>{i18n.t("schedule.save")}</Button>
  </Dialog.Footer>
</TodoDialog>
