<script lang="ts">
  import type { TBackupPreview } from "@/lib/export/backup";
  import type { TImportMode } from "@/lib/todos/repository";
  import type { TodoStore } from "@/lib/todos/todos.svelte";

  import UploadIcon from "@lucide/svelte/icons/upload";
  import { i18n } from "#i18n";
  import { attachments } from "@/lib/attachments/attachments.svelte";

  import { Button } from "@/lib/components/ui/button";
  import { MAX_BACKUP_BYTES, parseBackup } from "@/lib/export/backup";
  import { applyDeviceSettings } from "@/lib/export/device";
  import { restoreAttachments } from "@/lib/export/files";
  import { errorMessage } from "@/lib/messages";
  import { toast } from "@/lib/toast";
  import { TodoError } from "@/lib/todos/errors";



  type Props = {
    store: TodoStore;
    /** Called after a successful import. */
    ondone?: () => void;
  };

  const { store, ondone }: Props = $props();

  // Raw: a backup can hold a lot (its files, as text), and nothing in it changes.
  let preview = $state.raw<TBackupPreview | null>(null);
  let input = $state<HTMLInputElement | null>(null);

  async function read(event: Event): Promise<void> {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];

    preview = null;

    if (file === undefined) {
      return;
    }

    try {
      // Refuse huge files before reading them into memory.
      if (file.size > MAX_BACKUP_BYTES) {
        throw new TodoError("invalid-backup");
      }

      preview = parseBackup(await file.text());
    }
    catch (error) {
      toast.error(errorMessage(error as Error));
    }
    finally {
      // Let the same file be picked again.
      if (input !== null) {
        input.value = "";
      }
    }
  }

  async function apply(mode: TImportMode): Promise<void> {
    if (preview === null) {
      return;
    }

    const { data, device, attachments: files } = preview;
    const result = await store.importData(data, mode);

    if (result !== undefined) {
      // The files follow their to-dos; this device takes the backup's ways of showing things, its open tab too.
      const restored = await restoreAttachments(attachments, files, result.ids, new Set(store.todos.map(todo => todo.id)));

      if (device !== null) {
        applyDeviceSettings(localStorage, device);

        if (device.filter !== null) {
          await store.setFilter(device.filter);
        }
      }

      // What was added, and what went back to the trash; nothing new only when neither.
      const imported = result.added > 0 || result.toTrash === 0 ? i18n.t("settings.data.imported", result.added) : "";

      toast.success([imported, result.toTrash > 0 ? i18n.t("settings.data.toTrash", result.toTrash) : ""].filter(part => part !== "").join(" "));

      // Files past the room there is on this device, or that couldn't be stored, stay behind, and it says which.
      if (restored.full > 0) {
        toast.error(i18n.t("settings.data.filesLeft", restored.full));
      }

      if (restored.failed > 0) {
        toast.error(i18n.t("settings.data.filesFailed", restored.failed));
      }

      preview = null;
      ondone?.();
    }
  }
</script>

<div class="flex flex-col gap-2">
  <p class="text-xs font-semibold text-muted-foreground">{i18n.t("settings.data.importHint")}</p>

  <input bind:this={input} type="file" accept=".json,application/json" hidden id="import-file" onchange={event => void read(event)} />
  <Button variant="outline" size="sm" class="self-start" onclick={() => input?.click()}>
    <UploadIcon />
    {i18n.t("settings.data.chooseFile")}
  </Button>

  {#if preview !== null}
    <div class="flex flex-col gap-2 rounded-md border-2 border-dashed border-border/50 p-2" role="status">
      <p class="text-[13px] font-bold">{i18n.t("settings.data.preview", [i18n.t("settings.data.backupTodos", preview.todos), i18n.t("settings.data.backupLists", preview.lists)])}</p>
      <div class="flex flex-wrap gap-1.5">
        <Button size="sm" onclick={() => void apply("merge")}>{i18n.t("settings.data.merge")}</Button>
        <Button size="sm" variant="outline" onclick={() => void apply("replace")}>{i18n.t("settings.data.replace")}</Button>
      </div>
      <p class="text-xs font-semibold text-muted-foreground">{i18n.t("settings.data.replaceHint")} {i18n.t("settings.data.settingsHint")}</p>
    </div>
  {/if}
</div>
