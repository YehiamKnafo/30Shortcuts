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

function normalizeBookmarkUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  try {
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol === "javascript:" || parsed.protocol === "data:") {
      return "";
    }
    return parsed.href;
  } catch {
    return "";
  }
}

function sanitizeBookmarkEntries(entries) {
  if (!Array.isArray(entries)) return [];
  const seenUrls = new Set();
  const list = [];
  for (const bm of entries) {
    const bmUrl = normalizeBookmarkUrl(bm?.url);
    const key = urlKey(bmUrl);
    if (!bmUrl || !key || seenUrls.has(key)) continue;
    seenUrls.add(key);
    list.push({
      title: String(bm?.title || bm?.name || "").trim() || bmUrl,
      url: bmUrl
    });
  }
  return list;
}

exportBtn.addEventListener("click", async () => {
  try {
    const { shortcuts = [], shortcutOrder = [] } = await chrome.storage.local.get([
      "shortcuts",
      "shortcutOrder"
    ]);

    const seen = new Set();
    const merged = [];

    for (let i = 0; i < (Array.isArray(shortcuts) ? shortcuts.length : 0); i++) {
      const item = shortcuts[i];
      if (item?.type === "bookmarks") {
        const id = String(item?.id || "").trim() || `bm_export_${i}`;
        const groupItem = {
          id,
          type: "bookmarks",
          name: String(item?.name || "").trim() || "Bookmarks",
          ...(item?.bookmarkFolderId ? { bookmarkFolderId: String(item.bookmarkFolderId) } : {}),
          ...(item?.syncDisabled ? { syncDisabled: true } : {}),
          bookmarks: sanitizeBookmarkEntries(item.bookmarks)
        };
        const key = getItemKey(groupItem);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(groupItem);
        continue;
      }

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
    const orderedKeys = ordered.map((item) => getItemKey(item)).filter(Boolean);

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

    const seen = new Set(nextShortcuts.map((item) => getItemKey(item)).filter(Boolean));
    const nextOrder = replace
      ? []
      : Array.isArray(stored.shortcutOrder)
        ? [...stored.shortcutOrder]
        : [];

    let added = 0;
    let skipped = 0;

    for (const entry of parsed.shortcuts) {
      if (entry?.type === "bookmarks") {
        const id =
          String(entry?.id || "").trim() ||
          `bm_${Date.now()}_${added}_${Math.random().toString(36).slice(2, 6)}`;
        const key = `bm:${id}`;
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        const syncDisabled = Boolean(entry?.syncDisabled);
        nextShortcuts.push({
          id,
          type: "bookmarks",
          name: String(entry?.name || "").trim() || "Bookmarks",
          ...(!syncDisabled && entry?.bookmarkFolderId
            ? { bookmarkFolderId: String(entry.bookmarkFolderId) }
            : {}),
          ...(syncDisabled ? { syncDisabled: true } : {}),
          bookmarks: sanitizeBookmarkEntries(entry.bookmarks)
        });
        seen.add(key);
        if (!nextOrder.includes(key)) {
          nextOrder.push(key);
        }
        added += 1;
        continue;
      }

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

    const validKeySet = new Set(nextShortcuts.map((item) => getItemKey(item)).filter(Boolean));
    const finalOrder =
      replace && Array.isArray(parsed.shortcutOrder) && parsed.shortcutOrder.length > 0
        ? [
            ...parsed.shortcutOrder.filter((k) => validKeySet.has(k)),
            ...nextOrder.filter((k) => !parsed.shortcutOrder.includes(k))
          ]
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
