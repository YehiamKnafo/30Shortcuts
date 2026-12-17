applyI18n();

const subtitleEl = document.getElementById("optionsSubtitle");
if (subtitleEl) {
  subtitleEl.textContent = t("optionsSubtitle", [BOOKMARK_FOLDER_TITLE]);
}

const exportBtn = document.getElementById("exportBtn");
const importBtn = document.getElementById("importBtn");
const importFile = document.getElementById("importFile");
const replaceExisting = document.getElementById("replaceExisting");
const statusEl = document.getElementById("status");

function showStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.remove("hidden", "ok", "error");
  statusEl.classList.add(isError ? "error" : "ok");
}

function serializeNodes(nodes) {
  const result = [];
  let count = 0;

  for (const node of nodes || []) {
    if (node.url) {
      result.push({ title: node.title || "", url: node.url });
      count += 1;
    } else if (Array.isArray(node.children)) {
      const nested = serializeNodes(node.children);
      result.push({ title: node.title || "", children: nested.items });
      count += nested.count;
    }
  }

  return { items: result, count };
}

function collectUrlKeys(nodes, seen = new Set()) {
  for (const node of nodes || []) {
    if (node.url) {
      const key = urlKey(node.url);
      if (key) seen.add(key);
    } else if (Array.isArray(node.children)) {
      collectUrlKeys(node.children, seen);
    }
  }
  return seen;
}

async function importNodes(parentId, items, seen, stats) {
  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    if (typeof item.url === "string" && item.url.trim()) {
      const key = urlKey(item.url);
      if (!key || seen.has(key)) {
        stats.skipped += 1;
        continue;
      }

      try {
        await chrome.bookmarks.create({
          parentId,
          title: (item.title && String(item.title).trim()) || item.url.trim(),
          url: item.url.trim()
        });
        seen.add(key);
        stats.added += 1;
      } catch {
        stats.skipped += 1;
      }
    } else if (Array.isArray(item.children)) {
      const folder = await chrome.bookmarks.create({
        parentId,
        title: (item.title && String(item.title).trim()) || "Folder"
      });
      await importNodes(folder.id, item.children, seen, stats);
    }
  }
}

exportBtn.addEventListener("click", async () => {
  try {
    const folderId = await getOrCreateBookmarkFolder();
    const [tree] = await chrome.bookmarks.getSubTree(folderId);
    const { items, count } = serializeNodes(tree?.children || []);

    const payload = {
      version: 1,
      folderTitle: BOOKMARK_FOLDER_TITLE,
      exportedAt: new Date().toISOString(),
      bookmarks: items
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json"
    });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = "newtab-bookmarks-backup.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);

    showStatus(t("exportSuccess", [String(count)]));
  } catch (err) {
    showStatus(t("exportError", [err?.message || String(err)]), true);
  }
});

importBtn.addEventListener("click", () => {
  importFile.click();
});

importFile.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || !Array.isArray(parsed.bookmarks)) {
      showStatus(t("importInvalidFormat"), true);
      return;
    }

    const folderId = await getOrCreateBookmarkFolder();
    const replace = Boolean(replaceExisting.checked);

    if (replace) {
      const existingChildren = await chrome.bookmarks.getChildren(folderId);
      for (const child of existingChildren) {
        await chrome.bookmarks.removeTree(child.id);
      }
    }

    const [tree] = await chrome.bookmarks.getSubTree(folderId);
    const seen = replace ? new Set() : collectUrlKeys(tree?.children || []);
    const stats = { added: 0, skipped: 0 };

    await importNodes(folderId, parsed.bookmarks, seen, stats);
    showStatus(t("importSuccess", [String(stats.added), String(stats.skipped)]));
  } catch (err) {
    showStatus(t("importError", [err?.message || String(err)]), true);
  } finally {
    e.target.value = "";
  }
});
