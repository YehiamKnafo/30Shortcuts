applyI18n();

const subtitleEl = document.getElementById("optionsSubtitle");
if (subtitleEl) {
  subtitleEl.textContent = t("optionsSubtitle");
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

function flattenBookmarkNodes(nodes, out = []) {
  for (const node of nodes || []) {
    if (!node || typeof node !== "object") continue;
    if (typeof node.url === "string" && node.url.trim()) {
      out.push({
        name: (node.title && String(node.title).trim()) || node.url.trim(),
        url: node.url.trim()
      });
    } else if (Array.isArray(node.children)) {
      flattenBookmarkNodes(node.children, out);
    }
  }
  return out;
}

function normalizeValidHttpUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.href;
  } catch {
    return "";
  }
}

async function getOptionalBookmarkFolderItems() {
  if (!chrome?.bookmarks) return [];
  try {
    const { bookmarkFolderId } = await chrome.storage.local.get("bookmarkFolderId");
    let folderId = null;

    if (bookmarkFolderId) {
      try {
        const [existing] = await chrome.bookmarks.get(bookmarkFolderId);
        if (existing && !existing.url) folderId = existing.id;
      } catch {}
    }

    if (!folderId) {
      const matches = await chrome.bookmarks.search({ title: BOOKMARK_FOLDER_TITLE });
      const folder = matches.find((n) => !n.url);
      if (folder) folderId = folder.id;
    }

    if (!folderId) return [];
    const [tree] = await chrome.bookmarks.getSubTree(folderId);
    return flattenBookmarkNodes(tree?.children || []);
  } catch {
    return [];
  }
}

exportBtn.addEventListener("click", async () => {
  try {
    const { shortcuts = [], shortcutOrder = [] } = await chrome.storage.local.get([
      "shortcuts",
      "shortcutOrder"
    ]);

    const folderItems = await getOptionalBookmarkFolderItems();
    const seen = new Set();
    const merged = [];

    for (const item of [...(Array.isArray(shortcuts) ? shortcuts : []), ...folderItems]) {
      const url = normalizeValidHttpUrl(item?.url);
      const key = urlKey(url);
      if (!url || !key || seen.has(key)) continue;
      seen.add(key);
      merged.push({
        name: String(item?.name || item?.title || "").trim() || url,
        url
      });
    }

    const ordered = applySavedOrder(merged, shortcutOrder);
    const orderedKeys = ordered.map((item) => urlKey(item.url)).filter(Boolean);

    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      shortcuts: ordered,
      shortcutOrder: orderedKeys
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json"
    });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = "your-shortcuts-backup.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);

    showStatus(t("exportSuccess", [String(ordered.length)]));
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
    let rawIncoming = null;

    if (parsed && Array.isArray(parsed.shortcuts)) {
      rawIncoming = parsed.shortcuts;
    } else if (parsed && Array.isArray(parsed.bookmarks)) {
      rawIncoming = flattenBookmarkNodes(parsed.bookmarks);
    }

    if (!rawIncoming) {
      showStatus(t("importInvalidFormat"), true);
      return;
    }

    const replace = Boolean(replaceExisting.checked);
    const stored = await chrome.storage.local.get(["shortcuts", "shortcutOrder"]);

    const nextShortcuts = replace
      ? []
      : (Array.isArray(stored.shortcuts) ? stored.shortcuts : []).map((item) => ({
          ...item,
          source: "manual"
        }));

    const seen = new Set(nextShortcuts.map((item) => urlKey(item.url)).filter(Boolean));
    const nextOrder = replace
      ? []
      : Array.isArray(stored.shortcutOrder)
        ? [...stored.shortcutOrder]
        : [];

    let added = 0;
    let skipped = 0;

    for (const entry of rawIncoming) {
      const url = normalizeValidHttpUrl(entry?.url);
      const key = urlKey(url);
      if (!url || !key || seen.has(key)) {
        skipped += 1;
        continue;
      }

      const name = String(entry?.name || entry?.title || "").trim() || new URL(url).hostname;
      nextShortcuts.push({
        id: `man_${Date.now()}_${added}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        url,
        source: "manual"
      });
      seen.add(key);
      if (!nextOrder.includes(key)) {
        nextOrder.push(key);
      }
      added += 1;
    }

    const finalOrder =
      replace && Array.isArray(parsed.shortcutOrder) && parsed.shortcutOrder.length > 0
        ? parsed.shortcutOrder
        : nextOrder;

    await chrome.storage.local.set({
      shortcuts: nextShortcuts,
      shortcutOrder: finalOrder
    });

    showStatus(t("importSuccess", [String(added), String(skipped)]));
  } catch (err) {
    showStatus(t("importError", [err?.message || String(err)]), true);
  } finally {
    e.target.value = "";
  }
});
