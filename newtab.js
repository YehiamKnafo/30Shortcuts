const MAX_SHORTCUTS = 30;

applyI18n();

const grid = document.getElementById("shortcutsGrid");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalTitle = document.getElementById("modalTitle");
const nameInput = document.getElementById("shortcutName");
const urlInput = document.getElementById("shortcutUrl");
const saveBtn = document.getElementById("saveBtn");
const cancelBtn = document.getElementById("cancelBtn");
const deleteBtn = document.getElementById("deleteBtn");

let shortcuts = [];
let editingIndex = null;

function normalizeUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function getFaviconUrl(siteUrl) {
  try {
    const parsed = new URL(siteUrl);
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) {
      const faviconUrl = new URL(chrome.runtime.getURL("/_favicon/"));
      faviconUrl.searchParams.set("pageUrl", parsed.toString());
      faviconUrl.searchParams.set("size", "64");
      return faviconUrl.toString();
    }
    return "";
  } catch {
    return "";
  }
}

function render() {
  grid.innerHTML = "";

  shortcuts.forEach((item, index) => {
    const a = document.createElement("a");
    a.className = "shortcut";
    a.href = item.url;
      a.draggable = true;
a.dataset.index = String(index);

a.addEventListener("click", (e) => {
  if (suppressNextClick) {
    e.preventDefault();
    suppressNextClick = false;
  }
});

a.addEventListener("dragstart", (e) => {
  draggedIndex = index;
  a.classList.add("dragging");
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(index));
  }
});

a.addEventListener("dragover", (e) => {
  if (draggedIndex !== null) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    if (draggedIndex !== index) {
      a.classList.add("drag-over");
    }
  } else if (hasExternalUrlDrag(e.dataTransfer)) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    grid.classList.add("external-drag-over");
    a.classList.add("drag-over");
  }
});

a.addEventListener("dragleave", () => {
  a.classList.remove("drag-over");
});

a.addEventListener("drop", async (e) => {
  e.preventDefault();
  a.classList.remove("drag-over");
  grid.classList.remove("external-drag-over");

  if (draggedIndex !== null) {
    const from = draggedIndex;
    draggedIndex = null;
    suppressNextClick = true;
    setTimeout(() => {
      suppressNextClick = false;
    }, 0);
    await moveShortcut(from, index);
    return;
  }

  e.stopPropagation();
  const dropped = extractDroppedWebsite(e.dataTransfer);
  if (dropped) {
    await addDroppedShortcut(dropped, index);
  }
});

a.addEventListener("dragend", () => {
  draggedIndex = null;
  grid.classList.remove("external-drag-over");
  grid.querySelectorAll(".drag-over, .dragging").forEach((el) => {
    el.classList.remove("drag-over", "dragging");
  });
});

    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "menu-btn";
    menuBtn.textContent = "⋮";
    menuBtn.title = t("editTooltip") || "Edit";
    menuBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openModal(index);
    });

    const iconWrap = document.createElement("div");
    iconWrap.className = "shortcut-icon";
    const img = document.createElement("img");
    img.src = getFaviconUrl(item.url);
    img.alt = item.name;
    iconWrap.appendChild(img);

    const title = document.createElement("span");
    title.className = "shortcut-title";
    title.textContent = item.name;

    a.append(menuBtn, iconWrap, title);
    grid.appendChild(a);
  });

  if (shortcuts.length < MAX_SHORTCUTS) {
    const addTile = document.createElement("button");
    addTile.type = "button";
    addTile.className = "shortcut";
    addTile.style.background = "transparent";
    addTile.style.border = "none";

    const iconWrap = document.createElement("div");
    iconWrap.className = "shortcut-icon";
    iconWrap.textContent = "+";

    const title = document.createElement("span");
    title.className = "shortcut-title";
    title.textContent = t("addShortcutTitle") || "Add shortcut";

    addTile.append(iconWrap, title);
    addTile.addEventListener("click", () => openModal(null));
    grid.appendChild(addTile);
  }

}

function openModal(index) {
  editingIndex = index;
  if (index === null) {
    modalTitle.textContent = t("addShortcutTitle") || "Add shortcut";
    nameInput.value = "";
    urlInput.value = "";
    deleteBtn.classList.add("hidden");
  } else {
    modalTitle.textContent = t("editShortcutTitle") || "Edit shortcut";
    nameInput.value = shortcuts[index].name;
    urlInput.value = shortcuts[index].url;
    deleteBtn.classList.remove("hidden");
  }
  modalBackdrop.classList.remove("hidden");
  nameInput.focus();
}

function closeModal() {
  modalBackdrop.classList.add("hidden");
}

saveBtn.addEventListener("click", async () => {
  const name = nameInput.value.trim();
  const url = normalizeUrl(urlInput.value);
  if (!name || !url) return;

  if (editingIndex === null) {
    if (shortcuts.length < MAX_SHORTCUTS) {
      const item = { id: `man_${Date.now()}`, name, url, source: "manual" };
      manualShortcuts.push(item);
      chrome.storage.local.set({ shortcuts: manualShortcuts });
      rebuildShortcutsGrid();
    }
  } else {
    const current = shortcuts[editingIndex];
    if (current?.source === "bookmark" && chrome?.bookmarks) {
      const bookmarkId = String(current.id).replace(/^bm_/, "");
      await chrome.bookmarks.update(bookmarkId, { title: name, url });
      await refreshBookmarkShortcuts();
      rebuildShortcutsGrid();
    } else {
      manualShortcuts = manualShortcuts.filter(
        (m) => m.id !== current?.id && urlKey(m.url) !== urlKey(current?.url)
      );
      manualShortcuts.push({
        id: current?.id || `man_${Date.now()}`,
        name,
        url,
        source: "manual"
      });
      chrome.storage.local.set({ shortcuts: manualShortcuts });
      rebuildShortcutsGrid();
    }
  }

  closeModal();
});

deleteBtn.addEventListener("click", async () => {
  if (editingIndex === null) {
    closeModal();
    return;
  }

  const target = shortcuts[editingIndex];
  if (target?.source === "bookmark" && chrome?.bookmarks) {
    const bookmarkId = String(target.id).replace(/^bm_/, "");
    try {
      await chrome.bookmarks.remove(bookmarkId);
    } catch {
      // Already removed
    }
    await refreshBookmarkShortcuts();
    rebuildShortcutsGrid();
  } else {
    const targetKey = urlKey(target?.url);
    manualShortcuts = manualShortcuts.filter((m) =>
      target?.id ? m.id !== target.id : urlKey(m.url) !== targetKey
    );
    chrome.storage.local.set({ shortcuts: manualShortcuts });
    rebuildShortcutsGrid();
  }

  closeModal();
});

cancelBtn.addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (e) => {
  if (e.target === modalBackdrop) closeModal();
});

let bookmarkFolderId = null;
let manualShortcuts = [];
let bookmarkShortcuts = [];

async function refreshBookmarkShortcuts() {
  try {
    const folderId = await getOrCreateBookmarkFolder();
    bookmarkFolderId = folderId;
    const children = await chrome.bookmarks.getChildren(folderId);
    bookmarkShortcuts = children
    .filter((node) => Boolean(node.url))
    .map((node) => {
      let fallback = node.url;
      try {
        fallback = new URL(node.url).hostname;
      } catch {}
      const label = (node.title && node.title.trim()) || fallback;
      return {
        id: `bm_${node.id}`,
        title: label,
        name: label,
        url: node.url,
        source: "bookmark"
      };
    });
    } catch {
      bookmarkShortcuts = [];
    }
  }

async function rebuildShortcutsGrid(limit = 30) {
  const seen = new Set();
  const merged = [];

  for (const item of [...manualShortcuts, ...bookmarkShortcuts]) {
    const key = urlKey(item.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  const { shortcutOrder = [] } = await chrome.storage.local.get("shortcutOrder");
  shortcuts = applySavedOrder(merged, shortcutOrder).slice(0, limit);
  render();
}

function bindBookmarkListeners() {
  if (!chrome?.bookmarks) return;

  const onChange = async () => {
    if (isApplyingBookmarkMove) return;
    await refreshBookmarkShortcuts();
    await rebuildShortcutsGrid();
  };

  chrome.bookmarks.onCreated.addListener(onChange);
  chrome.bookmarks.onChanged.addListener(onChange);
  chrome.bookmarks.onMoved.addListener(onChange);
  chrome.bookmarks.onRemoved.addListener(async (id) => {
    if (id === bookmarkFolderId) {
      bookmarkFolderId = null;
      await chrome.storage.local.remove("bookmarkFolderId");
    }
    await onChange();
  });
}
let isApplyingBookmarkMove = false;
let draggedIndex = null;
let suppressNextClick = false;

function hasExternalUrlDrag(dataTransfer) {
  if (!dataTransfer || draggedIndex !== null) return false;
  const types = Array.from(dataTransfer.types || []);
  return (
    types.includes("text/uri-list") ||
    types.includes("text/x-moz-url") ||
    types.includes("text/plain")
  );
}

function extractDroppedWebsite(dataTransfer) {
  if (!dataTransfer) return null;

  let rawUrl = "";
  let title = "";

  const mozUrl = dataTransfer.getData("text/x-moz-url");
  if (mozUrl) {
    const parts = mozUrl.split(/\r?\n/);
    rawUrl = (parts[0] || "").trim();
    title = (parts[1] || "").trim();
  }

  if (!rawUrl) {
    const uriList = dataTransfer.getData("text/uri-list");
    if (uriList) {
      const firstUri = uriList
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line && !line.startsWith("#"));
      if (firstUri) rawUrl = firstUri;
    }
  }

  if (!rawUrl) {
    const plain = (dataTransfer.getData("text/plain") || "").trim();
    if (/^https?:\/\//i.test(plain)) {
      rawUrl = plain;
    }
  }

  if (!rawUrl) return null;

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  if (!title) {
    const html = dataTransfer.getData("text/html");
    if (html) {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const anchor = doc.querySelector("a[href]");
      const anchorText = anchor?.textContent?.trim();
      if (anchorText && !/^https?:\/\//i.test(anchorText)) {
        title = anchorText;
      }
    }
  }

  if (!title) {
    title = parsed.hostname.replace(/^www\./i, "") || parsed.href;
  }

  return { name: title, url: parsed.href };
}

async function addDroppedShortcut(dropped, insertAt = null) {
  if (!dropped || shortcuts.length >= MAX_SHORTCUTS) return;

  const key = urlKey(dropped.url);
  if (!key || shortcuts.some((item) => urlKey(item.url) === key)) return;

  const item = {
    id: `man_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: dropped.name,
    url: dropped.url,
    source: "manual"
  };

  manualShortcuts.push(item);

  if (insertAt !== null && insertAt >= 0 && insertAt <= shortcuts.length) {
    const nextOrder = shortcuts.map(getItemKey).filter(Boolean);
    nextOrder.splice(insertAt, 0, key);
    await chrome.storage.local.set({
      shortcuts: manualShortcuts,
      shortcutOrder: nextOrder
    });
  } else {
    await chrome.storage.local.set({ shortcuts: manualShortcuts });
  }

  await rebuildShortcutsGrid();
}

grid.addEventListener("dragover", (e) => {
  if (!hasExternalUrlDrag(e.dataTransfer)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  grid.classList.add("external-drag-over");
});

grid.addEventListener("dragleave", (e) => {
  if (!grid.contains(e.relatedTarget)) {
    grid.classList.remove("external-drag-over");
  }
});

grid.addEventListener("drop", async (e) => {
  if (draggedIndex !== null) return;
  const dropped = extractDroppedWebsite(e.dataTransfer);
  grid.classList.remove("external-drag-over");
  if (!dropped) return;
  e.preventDefault();
  await addDroppedShortcut(dropped);
});

function getItemKey(item) {
  return urlKey(item?.url);
}

async function saveShortcutOrder(orderedItems) {
  const order = orderedItems.map(getItemKey).filter(Boolean);
  await chrome.storage.local.set({ shortcutOrder: order });
}

async function moveShortcut(fromIndex, toIndex) {
  if (
    fromIndex === null ||
    toIndex === null ||
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= shortcuts.length ||
    toIndex >= shortcuts.length
  ) {
    return;
  }

  const moved = shortcuts[fromIndex];
  const next = [...shortcuts];
  next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  shortcuts = next;

  // Keep manualShortcuts aligned with the new order for manual items
  const manualMap = new Map(manualShortcuts.map((m) => [getItemKey(m), m]));
  const reorderedManual = next
    .filter((item) => item.source !== "bookmark")
    .map((item) => manualMap.get(getItemKey(item)) || item);
  for (const m of manualShortcuts) {
    if (!reorderedManual.some((r) => getItemKey(r) === getItemKey(m))) {
      reorderedManual.push(m);
    }
  }
  manualShortcuts = reorderedManual;
  chrome.storage.local.set({ shortcuts: manualShortcuts });

  await saveShortcutOrder(shortcuts);

  // Best-effort sync to Chrome bookmarks folder if a bookmark was moved
  if (moved?.source === "bookmark" && bookmarkFolderId && chrome?.bookmarks) {
    const bookmarkId = String(moved.id).replace(/^bm_/, "");
    const bookmarkIndices = shortcuts
      .map((item, idx) => (item.source === "bookmark" ? idx : -1))
      .filter((idx) => idx !== -1);
    const bmIndex = Math.max(0, bookmarkIndices.indexOf(toIndex));

    isApplyingBookmarkMove = true;
    try {
      await chrome.bookmarks.move(bookmarkId, {
        parentId: bookmarkFolderId,
        index: bmIndex
      });
    } catch {
      // Ignore if move isn't allowed or already synced
    } finally {
      setTimeout(() => {
        isApplyingBookmarkMove = false;
      }, 150);
    }
  }

  render();
}

// Load saved shortcuts & preferences
chrome.storage.local.get(["shortcuts"], async (res) => {
  manualShortcuts = Array.isArray(res.shortcuts)
    ? res.shortcuts.map((item) => ({ ...item, source: "manual" }))
    : [];

  await refreshBookmarkShortcuts();
  rebuildShortcutsGrid();
  bindBookmarkListeners();
});

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (!changes.shortcuts && !changes.shortcutOrder) return;

  if (changes.shortcuts) {
    manualShortcuts = Array.isArray(changes.shortcuts.newValue)
      ? changes.shortcuts.newValue.map((item) => ({ ...item, source: "manual" }))
      : [];
  }
  rebuildShortcutsGrid();
});

document.getElementById("openNativeTabBtn")?.addEventListener("click", () => {
  window.open("https://www.google.com/", "_self");
});