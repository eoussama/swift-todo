<script lang="ts">
  import type { TodoStore } from "@/lib/todos/todos.svelte";

  import ClipboardIcon from "@lucide/svelte/icons/clipboard";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
  import { browser } from "wxt/browser";
  import { i18n } from "#i18n";
  import { attachments } from "@/lib/attachments/attachments.svelte";

  import { Button } from "@/lib/components/ui/button";
  import { MAX_BACKUP_SIZE, MAX_BACKUP_TODOS } from "@/lib/export/backup";
  import { readDeviceSettings } from "@/lib/export/device";
  import { downloadText, exportName } from "@/lib/export/download";
  import { exportAttachments } from "@/lib/export/files";
  import { toBackup, toCsv, toMarkdown, toPlainText } from "@/lib/export/formats";
  import { toast } from "@/lib/toast";

  import ImportPanel from "./ImportPanel.svelte";



  type Props = { store: TodoStore };

  const { store }: Props = $props();

  const inbox = i18n.t("lists.inbox");

  async function exportAs(kind: "json" | "md" | "csv"): Promise<void> {
    const now = new Date();

    if (kind === "json") {
      // Everything: the trash, this device's settings and the files attached on it too.
      const files = await exportAttachments(attachments, new Set([...store.todos, ...store.trash].map(todo => todo.id)));
      const device = readDeviceSettings(localStorage, store.filter, store.deviceLists);
      const backup = toBackup({ todos: store.todos, trash: store.trash, lists: store.lists, prefs: store.prefs, device, attachments: files }, now);
      const text = `${JSON.stringify(backup, null, 2)}\n`;

      downloadText(exportName(now, "json"), text, "application/json");

      // Saved all the same, but a backup past what an import takes says so now, not when it's needed.
      if (text.length > MAX_BACKUP_SIZE || store.todos.length > MAX_BACKUP_TODOS || store.trash.length > MAX_BACKUP_TODOS) {
        toast.error(i18n.t("settings.data.tooBig"));
      }
    }
    else if (kind === "md") {
      downloadText(exportName(now, "md"), toMarkdown(store.todos, store.lists, inbox, i18n.t("item.hidden")), "text/markdown");
    }
    else {
      downloadText(exportName(now, "csv"), toCsv(store.todos, store.lists, inbox, i18n.t("item.hidden")), "text/csv");
    }
  }

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(toPlainText(store.visible, i18n.t("item.hidden")));
      toast.success(i18n.t("settings.data.copied"));
    }
    catch {
      toast.error(i18n.t("errors.unknown"));
    }
  }

  // Firefox can close the popup when a file picker opens, so it imports from a tab.
  const importInTab = import.meta.env.FIREFOX;
</script>

<div class="flex flex-col gap-3">
  <div>
    <h4 class="mb-1.5 text-[13px] font-extrabold">{i18n.t("settings.data.export")}</h4>
    <div class="flex flex-wrap gap-1.5">
      <Button variant="outline" size="sm" onclick={() => void exportAs("json")}><DownloadIcon />{i18n.t("settings.data.json")}</Button>
      <Button variant="outline" size="sm" onclick={() => void exportAs("md")}><DownloadIcon />{i18n.t("settings.data.markdown")}</Button>
      <Button variant="outline" size="sm" onclick={() => void exportAs("csv")}><DownloadIcon />{i18n.t("settings.data.csv")}</Button>
      <Button variant="outline" size="sm" onclick={() => void copy()}><ClipboardIcon />{i18n.t("settings.data.copy")}</Button>
    </div>
    <p class="mt-1.5 text-xs font-semibold text-muted-foreground">{i18n.t("settings.data.exportHint")}</p>
  </div>

  <div>
    <h4 class="mb-1.5 text-[13px] font-extrabold">{i18n.t("settings.data.import")}</h4>
    {#if importInTab}
      <Button variant="outline" size="sm" onclick={() => void browser.tabs.create({ url: browser.runtime.getURL("/import.html") })}>
        <ExternalLinkIcon />
        {i18n.t("settings.data.openImport")}<span class="sr-only"> ({i18n.t("link.newTab")})</span>
      </Button>
    {:else}
      <ImportPanel {store} />
    {/if}
  </div>
</div>
