const MAX_SHORTCUTS = 30;
const SVG_NS = "http://www.w3.org/2000/svg";

applyI18n();

const grid = document.getElementById("shortcutsGrid");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalTitle = document.getElementById("modalTitle");
const shortcutTypeTabs = document.getElementById("shortcutTypeTabs");
const typeWebsiteBtn = document.getElementById("typeWebsiteBtn");
const typeBookmarksBtn = document.getElementById("typeBookmarksBtn");
const mergePreview = document.getElementById("mergePreview");
const nameInput = document.getElementById("shortcutName");
const urlFieldGroup = document.getElementById("urlFieldGroup");
const urlInput = document.getElementById("shortcutUrl");
const bookmarksPickerGroup = document.getElementById("bookmarksPickerGroup");
const bookmarkSearchInput = document.getElementById("bookmarkSearchInput");
const bookmarkFolderFilter = document.getElementById("bookmarkFolderFilter");
const syncBookmarkFolderSelect = document.getElementById("syncBookmarkFolderSelect");
const selectFolderBookmarksBtn = document.getElementById("selectFolderBookmarksBtn");
const selectedBookmarksCount = document.getElementById("selectedBookmarksCount");
const clearSelectedBookmarksBtn = document.getElementById("clearSelectedBookmarksBtn");
const addBookmarkTitleInput = document.getElementById("addBookmarkTitleInput");
const addBookmarkUrlInput = document.getElementById("addBookmarkUrlInput");
const addBookmarkItemBtn = document.getElementById("addBookmarkItemBtn");
const savedBookmarksList = document.getElementById("savedBookmarksList");
const chromeBookmarksDetails = document.getElementById("chromeBookmarksDetails");
const bookmarksPickerList = document.getElementById("bookmarksPickerList");
const bookmarksPopover = document.getElementById("bookmarksPopover");
const saveBtn = document.getElementById("saveBtn");
const cancelBtn = document.getElementById("cancelBtn");
const deleteBtn = document.getElementById("deleteBtn");
const bookmarkRemoveActions = document.getElementById("bookmarkRemoveActions");
const removeShortcutOnlyBtn = document.getElementById("removeShortcutOnlyBtn");
const deleteEverywhereBtn = document.getElementById("deleteEverywhereBtn");

let shortcuts = [];
let editingIndex = null;
let pendingMerge = null;
let editingBookmarkKey = null;
let modalType = "website";
let chromeBookmarksCache = [];
let chromeFoldersCache = [];
let selectedModalBookmarks = new Map();

let activePopoverIndex = null;
let activePopoverAnchor = null;

let isApplyingBookmarkSync = false;
let bookmarkSyncClearTimer = null;
let syncFromChromeTimer = null;
let syncFromChromeInFlight = null;
let syncFromChromeQueued = false;

function normalizeUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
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

function createBookmarksIconSvg() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute(
    "d",
    "M17 3H7a2 2 0 0 0-2 2v16l7-3 7 3V5a2 2 0 0 0-2-2z"
  );
  svg.appendChild(path);
  return svg;
}

const BOOKMARK_PREVIEW_ROWS = {
  1: [1],
  2: [2],
  3: [1, 2],
  4: [2, 2],
  5: [2, 3],
  6: [3, 3],
  7: [2, 3, 2]
};

function getBookmarkInitial(bm) {
  const label = String(bm?.title || "").trim();
  if (label) return label[0].toUpperCase();
  try {
    const host = new URL(bm.url).hostname.replace(/^www\./i, "");
    if (host) return host[0].toUpperCase();
  } catch {
    // Ignore invalid URL
  }
  return "•";
}

function createBookmarksPreviewIcon(bookmarks) {
  const items = (Array.isArray(bookmarks) ? bookmarks : [])
    .filter((bm) => bm?.url)
    .slice(0, 7);

  if (items.length === 0) {
    return createBookmarksIconSvg();
  }

  const container = document.createElement("div");
  container.className = `bookmarks-preview bookmarks-preview-${items.length}`;
  container.setAttribute("aria-hidden", "true");

  const rowCounts = BOOKMARK_PREVIEW_ROWS[items.length] || [2, 3, 2];
  let cursor = 0;

  for (const count of rowCounts) {
    const row = document.createElement("div");
    row.className = "bookmarks-preview-row";

    for (let i = 0; i < count && cursor < items.length; i++) {
      const bm = items[cursor++];
      const tile = document.createElement("span");
      tile.className = "bookmarks-preview-tile";

      const src = getFaviconUrl(bm.url);
      if (src) {
        const img = document.createElement("img");
        img.src = src;
        img.alt = "";
        img.addEventListener("error", () => {
          tile.textContent = getBookmarkInitial(bm);
          tile.classList.add("fallback");
        });
        tile.appendChild(img);
      } else {
        tile.textContent = getBookmarkInitial(bm);
        tile.classList.add("fallback");
      }

      row.appendChild(tile);
    }

    container.appendChild(row);
  }

  return container;
}

function closeBookmarksPopover() {
  if (activePopoverAnchor) {
    activePopoverAnchor.classList.remove("open");
    activePopoverAnchor.setAttribute("aria-expanded", "false");
  }
  activePopoverAnchor = null;
  activePopoverIndex = null;
  bookmarksPopover.classList.add("hidden");
  bookmarksPopover.innerHTML = "";
}

function positionBookmarksPopover(anchorEl) {
  bookmarksPopover.style.left = "0px";
  bookmarksPopover.style.top = "0px";

  const rect = anchorEl.getBoundingClientRect();
  const popRect = bookmarksPopover.getBoundingClientRect();
  const margin = 8;

  let left = rect.left + rect.width / 2 - popRect.width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));

  let top = rect.bottom + 4;
  if (top + popRect.height > window.innerHeight - margin && rect.top - popRect.height - 4 >= margin) {
    top = rect.top - popRect.height - 4;
  }

  bookmarksPopover.style.left = `${Math.round(left)}px`;
  bookmarksPopover.style.top = `${Math.round(top)}px`;
}

function moveBookmarkEntry(items, sourceKey, targetKey) {
  const next = [...items];
  const sourceIndex = next.findIndex((bm) => urlKey(bm?.url) === sourceKey);
  const targetIndex = next.findIndex((bm) => urlKey(bm?.url) === targetKey);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return null;
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

function attachBookmarkReorderDrag(row, key, onReorder) {
  row.draggable = true;
  row.addEventListener("dragstart", (event) => {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", key);
    row.classList.add("bookmark-dragging");
  });
  row.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    row.classList.add("bookmark-drag-over");
  });
  row.addEventListener("dragleave", (event) => {
    if (!row.contains(event.relatedTarget)) row.classList.remove("bookmark-drag-over");
  });
  row.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    row.classList.remove("bookmark-drag-over");
    const sourceKey = event.dataTransfer.getData("text/plain");
    if (sourceKey && sourceKey !== key) onReorder(sourceKey, key);
  });
  row.addEventListener("dragend", () => {
    document.querySelectorAll(".bookmark-dragging, .bookmark-drag-over").forEach((el) => {
      el.classList.remove("bookmark-dragging", "bookmark-drag-over");
    });
  });
}

async function saveBookmarkGroupOrder(index, bookmarks) {
  const current = shortcuts[index];
  if (current?.type !== "bookmarks") return;
  const currentKey = getItemKey(current);
  const manualIndex = manualShortcuts.findIndex((item) => getItemKey(item) === currentKey);
  if (manualIndex < 0) return;

  const synced = await syncGroupToChromeFolder(
    { ...current, bookmarks },
    { createIfMissing: false }
  );
  manualShortcuts[manualIndex] = synced;
  await chrome.storage.local.set({ shortcuts: manualShortcuts });
  await rebuildShortcutsGrid();
  const tile = grid.children[index];
  if (tile?.classList.contains("shortcut-bookmarks")) {
    openBookmarksPopover(shortcuts[index], index, tile);
  }
}

function openBookmarksPopover(item, index, anchorEl) {
  if (activePopoverAnchor && activePopoverAnchor !== anchorEl) {
    activePopoverAnchor.classList.remove("open");
    activePopoverAnchor.setAttribute("aria-expanded", "false");
  }

  activePopoverIndex = index;
  activePopoverAnchor = anchorEl;

  anchorEl.classList.add("open");
  anchorEl.setAttribute("aria-expanded", "true");

  bookmarksPopover.innerHTML = "";

  const header = document.createElement("div");
  header.className = "bookmarks-popover-header";
  const headerTitle = document.createElement("span");
  headerTitle.textContent = item.name;
  const countBadge = document.createElement("span");
  countBadge.className = "bookmarks-popover-count";
  const saved = Array.isArray(item.bookmarks) ? item.bookmarks : [];
  countBadge.textContent = String(saved.length);
  header.append(headerTitle, countBadge);
  bookmarksPopover.appendChild(header);

  if (saved.length === 0) {
    const empty = document.createElement("div");
    empty.className = "bookmarks-popover-empty";
    empty.textContent = t("noSavedBookmarks") || "No bookmarks saved yet.";
    const editLink = document.createElement("button");
    editLink.type = "button";
    editLink.className = "text-link-btn";
    editLink.textContent = t("addBookmarksLink") || "Add bookmarks";
    editLink.addEventListener("click", () => {
      closeBookmarksPopover();
      openModal(index);
    });
    empty.appendChild(editLink);
    bookmarksPopover.appendChild(empty);
  } else {
    const list = document.createElement("div");
    list.className = "bookmarks-popover-list";
    let didDrag = false;
    for (const bm of saved) {
      const link = document.createElement("a");
      link.className = "bookmark-popover-item";
      link.href = bm.url;
      const key = urlKey(bm.url);
      attachBookmarkReorderDrag(link, key, (sourceKey, targetKey) => {
        didDrag = true;
        const next = moveBookmarkEntry(saved, sourceKey, targetKey);
        if (next) saveBookmarkGroupOrder(index, next);
      });
      link.addEventListener("dragstart", () => {
        didDrag = true;
      });
      link.addEventListener("click", (event) => {
        if (!didDrag) return;
        event.preventDefault();
        didDrag = false;
      });

      const img = document.createElement("img");
      img.src = getFaviconUrl(bm.url);
      img.alt = "";

      const label = document.createElement("span");
      label.className = "bookmark-popover-title";
      label.textContent = bm.title || bm.url;

      link.append(img, label);
      list.appendChild(link);
    }
    bookmarksPopover.appendChild(list);
  }

  bookmarksPopover.classList.remove("hidden");
  positionBookmarksPopover(anchorEl);
}

function clearShortcutDragClasses(el) {
  el.classList.remove("drag-over", "drag-merge", "drag-insert-left", "drag-insert-right");
}

function getShortcutDragIntent(el, clientX, fromIndex, toIndex) {
  const rect = el.getBoundingClientRect();
  const width = rect.width || 1;
  const relX = Math.max(0, Math.min(1, (clientX - rect.left) / width));

  if (relX >= 0.2 && relX <= 0.8) {
    return { mode: "merge" };
  }

  const isRtl = document.documentElement.dir === "rtl";
  const visualSide = relX < 0.5 ? "left" : "right";
  const logicalSide = isRtl
    ? visualSide === "left"
      ? "after"
      : "before"
    : visualSide === "left"
      ? "before"
      : "after";

  const insertIndex =
    logicalSide === "before"
      ? fromIndex < toIndex
        ? toIndex - 1
        : toIndex
      : fromIndex < toIndex
        ? toIndex
        : toIndex + 1;

  return { mode: "move", visualSide, insertIndex };
}

function extractBookmarkEntries(item) {
  if (!item) return [];
  if (item.type === "bookmarks") {
    return (Array.isArray(item.bookmarks) ? item.bookmarks : [])
      .filter((bm) => bm?.url)
      .map((bm) => ({ title: bm.title || bm.url, url: bm.url }));
  }
  if (!item.url) return [];
  return [{ title: item.name || item.url, url: item.url }];
}

function mergeBookmarkEntries(primaryEntries, secondaryEntries) {
  const seen = new Set();
  const merged = [];
  for (const entry of [...primaryEntries, ...secondaryEntries]) {
    const key = urlKey(entry?.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push({ title: entry.title || entry.url, url: entry.url });
  }
  return merged;
}

function createMergePreviewChip(item) {
  const chip = document.createElement("span");
  chip.className = "merge-chip";
  if (item.type === "bookmarks") {
    chip.appendChild(createBookmarksIconSvg());
  } else {
    const img = document.createElement("img");
    const favicon = getFaviconUrl(item.url);
    if (favicon) img.src = favicon;
    img.alt = "";
    chip.appendChild(img);
  }
  const label = document.createElement("span");
  label.className = "merge-chip-label";
  label.textContent = item.name || item.url || "";
  chip.appendChild(label);
  return chip;
}

function openMergeModal(fromIndex, toIndex) {
  const fromItem = shortcuts[fromIndex];
  const toItem = shortcuts[toIndex];
  if (!fromItem || !toItem) return;

  pendingMerge = { fromIndex, toIndex };
  editingIndex = null;
  modalType = "bookmarks";

  const isAddingToExisting = toItem.type === "bookmarks";
  modalTitle.textContent = isAddingToExisting
    ? t("addToBookmarkGroupTitle") || "Add to bookmark"
    : t("createBookmarkGroupTitle") || "Create bookmark";

  shortcutTypeTabs.classList.add("hidden");
  urlFieldGroup.classList.add("hidden");
  bookmarksPickerGroup.classList.add("hidden");
  deleteBtn.classList.add("hidden");
  bookmarkRemoveActions.classList.add("hidden");
  modalBackdrop.querySelector(".modal")?.classList.remove("modal-wide");

  mergePreview.innerHTML = "";
  const plus = document.createElement("span");
  plus.className = "merge-plus";
  plus.textContent = "+";
  mergePreview.append(
    createMergePreviewChip(fromItem),
    plus,
    createMergePreviewChip(toItem)
  );
  mergePreview.classList.remove("hidden");

  nameInput.placeholder = t("bookmarksNamePlaceholder") || "e.g. Bookmarks";
  nameInput.value = isAddingToExisting
    ? toItem.name || t("defaultBookmarksName") || "Bookmarks"
    : t("defaultBookmarksName") || "Bookmarks";

  modalBackdrop.classList.remove("hidden");
  nameInput.focus();
  nameInput.select();
}

function attachShortcutDragHandlers(el, index) {
  el.draggable = true;
  el.dataset.index = String(index);

  el.addEventListener("dragstart", (e) => {
    closeBookmarksPopover();
    draggedIndex = index;
    el.classList.add("dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(index));
    }
  });

  el.addEventListener("dragover", (e) => {
    if (draggedIndex !== null) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      clearShortcutDragClasses(el);
      if (draggedIndex !== index) {
        const intent = getShortcutDragIntent(el, e.clientX, draggedIndex, index);
        if (intent.mode === "merge") {
          el.classList.add("drag-merge");
        } else if (intent.insertIndex !== draggedIndex) {
          el.classList.add(
            intent.visualSide === "left" ? "drag-insert-left" : "drag-insert-right"
          );
        }
      }
    } else if (hasExternalUrlDrag(e.dataTransfer)) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      grid.classList.add("external-drag-over");
      el.classList.add("drag-over");
    }
  });

  el.addEventListener("dragleave", (e) => {
    if (!el.contains(e.relatedTarget)) {
      clearShortcutDragClasses(el);
    }
  });

  el.addEventListener("drop", async (e) => {
    e.preventDefault();
    clearShortcutDragClasses(el);
    grid.classList.remove("external-drag-over");

    if (draggedIndex !== null) {
      const from = draggedIndex;
      draggedIndex = null;
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 0);

      if (from === index) return;

      const intent = getShortcutDragIntent(el, e.clientX, from, index);
      if (intent.mode === "merge") {
        openMergeModal(from, index);
      } else if (intent.insertIndex !== from) {
        await moveShortcut(from, intent.insertIndex);
      }
      return;
    }

    e.stopPropagation();
    const dropped = extractDroppedWebsite(e.dataTransfer);
    if (dropped) {
      await addDroppedShortcut(dropped, index);
    }
  });

  el.addEventListener("dragend", () => {
    draggedIndex = null;
    grid.classList.remove("external-drag-over");
    grid
      .querySelectorAll(
        ".drag-over, .drag-merge, .drag-insert-left, .drag-insert-right, .dragging"
      )
      .forEach((node) => {
        node.classList.remove(
          "drag-over",
          "drag-merge",
          "drag-insert-left",
          "drag-insert-right",
          "dragging"
        );
      });
  });
}

function render() {
  closeBookmarksPopover();
  grid.innerHTML = "";

  shortcuts.forEach((item, index) => {
    const isBookmarksGroup = item.type === "bookmarks";
    const tile = document.createElement(isBookmarksGroup ? "div" : "a");
    tile.className = isBookmarksGroup ? "shortcut shortcut-bookmarks" : "shortcut";
    if (!isBookmarksGroup) {
      tile.href = item.url;
      tile.addEventListener("click", (e) => {
        if (suppressNextClick) {
          e.preventDefault();
          suppressNextClick = false;
        }
      });
    }

    attachShortcutDragHandlers(tile, index);

    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "menu-btn";
    menuBtn.textContent = "⋮";
    menuBtn.title = t("editTooltip") || "Edit";
    menuBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeBookmarksPopover();
      openModal(index);
    });

    const iconWrap = document.createElement("div");
    iconWrap.className = "shortcut-icon";
    if (isBookmarksGroup) {
      iconWrap.appendChild(createBookmarksPreviewIcon(item.bookmarks));
    } else {
      const img = document.createElement("img");
      img.src = getFaviconUrl(item.url);
      img.alt = item.name;
      iconWrap.appendChild(img);
    }

    const title = document.createElement("span");
    title.className = "shortcut-title";
    title.textContent = item.name;

    if (isBookmarksGroup) {
      tile.setAttribute("aria-haspopup", "menu");
      tile.setAttribute("aria-expanded", "false");

      tile.addEventListener("click", (e) => {
        if (e.target.closest(".menu-btn")) return;
        e.preventDefault();
        if (suppressNextClick) {
          suppressNextClick = false;
          return;
        }
        if (activePopoverIndex === index) {
          closeBookmarksPopover();
        } else {
          openBookmarksPopover(item, index, tile);
        }
      });
    }

    tile.append(menuBtn, iconWrap, title);
    grid.appendChild(tile);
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

function setModalType(nextType) {
  modalType = nextType === "bookmarks" ? "bookmarks" : "website";
  const isBookmarks = modalType === "bookmarks";

  typeWebsiteBtn.classList.toggle("active", !isBookmarks);
  typeBookmarksBtn.classList.toggle("active", isBookmarks);
  urlFieldGroup.classList.toggle("hidden", isBookmarks);
  bookmarksPickerGroup.classList.toggle("hidden", !isBookmarks);
  modalBackdrop.querySelector(".modal")?.classList.toggle("modal-wide", isBookmarks);

  nameInput.placeholder = isBookmarks
    ? t("bookmarksNamePlaceholder") || "e.g. Bookmarks"
    : t("shortcutNamePlaceholder") || "e.g. YouTube";
}

async function bmCall(method, ...args) {
  if (!chrome?.bookmarks?.[method]) {
    throw new Error("Bookmarks API unavailable");
  }
  return await new Promise((resolve, reject) => {
    try {
      const maybePromise = chrome.bookmarks[method](...args, (result) => {
        if (chrome.runtime?.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(result);
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

async function runBookmarkSyncWrite(fn) {
  if (bookmarkSyncClearTimer !== null) {
    clearTimeout(bookmarkSyncClearTimer);
    bookmarkSyncClearTimer = null;
  }
  isApplyingBookmarkSync = true;
  try {
    return await fn();
  } finally {
    bookmarkSyncClearTimer = setTimeout(() => {
      isApplyingBookmarkSync = false;
      bookmarkSyncClearTimer = null;
    }, 250);
  }
}

async function getDefaultBookmarkParentId() {
  try {
    const tree = await bmCall("getTree");
    const roots = tree?.[0]?.children || [];
    const bar =
      roots.find((n) => n.folderType === "bookmarks-bar" || n.id === "1") || roots[0];
    return bar?.id || "1";
  } catch {
    return "1";
  }
}

function areBookmarkListsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      (a[i].bookmarkId || "") !== (b[i].bookmarkId || "") ||
      (a[i].title || "") !== (b[i].title || "") ||
      urlKey(a[i].url) !== urlKey(b[i].url)
    ) {
      return false;
    }
  }
  return true;
}

async function syncGroupToChromeFolder(group, { createIfMissing = true } = {}) {
  if (!chrome?.bookmarks || !group || group.type !== "bookmarks" || group.syncDisabled) {
    return group;
  }

  return await runBookmarkSyncWrite(async () => {
    let folderId = group.bookmarkFolderId || "";
    let folderNode = null;

    if (folderId) {
      try {
        const res = await bmCall("get", folderId);
        if (res?.[0] && !res[0].url) {
          folderNode = res[0];
        } else {
          folderId = "";
        }
      } catch {
        folderId = "";
      }
    }

    const desiredTitle = String(group.name || "").trim() || t("defaultBookmarksName") || "Bookmarks";

    if (!folderId) {
      if (!createIfMissing) return group;
      const parentId = await getDefaultBookmarkParentId();
      try {
        folderNode = await bmCall("create", { parentId, title: desiredTitle });
      } catch {
        folderNode = await bmCall("create", { title: desiredTitle });
      }
      folderId = folderNode.id;
    } else if ((folderNode.title || "").trim() !== desiredTitle) {
      await bmCall("update", folderId, { title: desiredTitle });
    }

    const children = (await bmCall("getChildren", folderId)) || [];
    const urlChildren = children.filter((c) => Boolean(c.url));

    const desired = [];
    const seenUrls = new Set();
    for (const bm of Array.isArray(group.bookmarks) ? group.bookmarks : []) {
      const k = urlKey(bm?.url);
      if (!k || seenUrls.has(k)) continue;
      seenUrls.add(k);
      desired.push({
        bookmarkId: bm.bookmarkId || "",
        title: String(bm?.title || "").trim() || bm.url,
        url: bm.url
      });
    }

    // Remove Chrome bookmarks in this folder that were deleted from the shortcut
    for (const child of urlChildren) {
      const k = urlKey(child.url);
      if (!seenUrls.has(k)) {
        try {
          await bmCall("remove", child.id);
        } catch {
          // Ignore if already removed
        }
      }
    }

    const remainingChildren = ((await bmCall("getChildren", folderId)) || []).filter((c) =>
      Boolean(c.url)
    );
    const byId = new Map(remainingChildren.map((c) => [c.id, c]));
    const byUrl = new Map(remainingChildren.map((c) => [urlKey(c.url), c]));

    const syncedBookmarks = [];
    for (let i = 0; i < desired.length; i++) {
      const item = desired[i];
      const existing =
        (item.bookmarkId && byId.get(item.bookmarkId)) || byUrl.get(urlKey(item.url));

      if (existing) {
        if (
          (existing.title || "") !== item.title ||
          urlKey(existing.url) !== urlKey(item.url)
        ) {
          await bmCall("update", existing.id, { title: item.title, url: item.url });
        }
        try {
          await bmCall("move", existing.id, { parentId: folderId, index: i });
        } catch {
          // Ignore move errors
        }
        syncedBookmarks.push({
          bookmarkId: existing.id,
          title: item.title,
          url: item.url
        });
      } else {
        const created = await bmCall("create", {
          parentId: folderId,
          index: i,
          title: item.title,
          url: item.url
        });
        syncedBookmarks.push({
          bookmarkId: created.id,
          title: item.title,
          url: item.url
        });
      }
    }

    return {
      ...group,
      name: desiredTitle,
      bookmarkFolderId: folderId,
      syncDisabled: false,
      bookmarks: syncedBookmarks
    };
  });
}

async function syncAllBookmarkGroupsFromChrome() {
  if (!chrome?.bookmarks) return;
  if (syncFromChromeInFlight) {
    syncFromChromeQueued = true;
    return syncFromChromeInFlight;
  }

  syncFromChromeInFlight = (async () => {
    try {
      let changed = false;
      const nextManual = [];

      for (const item of manualShortcuts) {
        if (item?.type !== "bookmarks" || item.syncDisabled) {
          nextManual.push(item);
          continue;
        }

        if (!item.bookmarkFolderId) {
          const synced = await syncGroupToChromeFolder(item, { createIfMissing: true });
          if (
            synced.bookmarkFolderId !== item.bookmarkFolderId ||
            !areBookmarkListsEqual(synced.bookmarks, item.bookmarks || [])
          ) {
            changed = true;
          }
          nextManual.push(synced);
          continue;
        }

        let folderNode = null;
        try {
          const res = await bmCall("get", item.bookmarkFolderId);
          if (res?.[0] && !res[0].url) folderNode = res[0];
        } catch {
          folderNode = null;
        }

        if (!folderNode) {
          // Folder no longer exists (e.g. imported backup or deleted externally) -> recreate from saved items
          const synced = await syncGroupToChromeFolder(
            { ...item, bookmarkFolderId: "" },
            { createIfMissing: true }
          );
          changed = true;
          nextManual.push(synced);
          continue;
        }

        const children = (await bmCall("getChildren", folderNode.id)) || [];
        const nextBookmarks = children
          .filter((c) => Boolean(c.url))
          .map((c) => ({
            bookmarkId: c.id,
            title: String(c.title || "").trim() || c.url,
            url: c.url
          }));
        const nextName = String(folderNode.title || "").trim() || item.name;

        if (
          item.name !== nextName ||
          !areBookmarkListsEqual(item.bookmarks || [], nextBookmarks)
        ) {
          changed = true;
          nextManual.push({
            ...item,
            name: nextName,
            bookmarks: nextBookmarks
          });
        } else {
          nextManual.push(item);
        }
      }

      if (changed) {
        manualShortcuts = nextManual;
        await chrome.storage.local.set({ shortcuts: manualShortcuts });
        await rebuildShortcutsGrid();
      }
    } finally {
      syncFromChromeInFlight = null;
      if (syncFromChromeQueued) {
        syncFromChromeQueued = false;
        syncAllBookmarkGroupsFromChrome();
      }
    }
  })();

  return syncFromChromeInFlight;
}

function scheduleSyncFromChrome() {
  if (isApplyingBookmarkSync) return;
  if (syncFromChromeTimer !== null) {
    clearTimeout(syncFromChromeTimer);
  }
  syncFromChromeTimer = setTimeout(() => {
    syncFromChromeTimer = null;
    syncAllBookmarkGroupsFromChrome();
  }, 60);
}

function bindBookmarkSyncListeners() {
  if (!chrome?.bookmarks) return;

  const onBookmarkChange = () => {
    if (isApplyingBookmarkSync) return;
    scheduleSyncFromChrome();
  };

  chrome.bookmarks.onCreated?.addListener(onBookmarkChange);
  chrome.bookmarks.onChanged?.addListener(onBookmarkChange);
  chrome.bookmarks.onMoved?.addListener(onBookmarkChange);
  chrome.bookmarks.onChildrenReordered?.addListener(onBookmarkChange);
  chrome.bookmarks.onRemoved?.addListener(async (id) => {
    if (isApplyingBookmarkSync) return;
    const removedFolder = manualShortcuts.some(
      (item) => item?.type === "bookmarks" && item.bookmarkFolderId === id
    );
    if (removedFolder) {
      manualShortcuts = manualShortcuts.filter(
        (item) => !(item?.type === "bookmarks" && item.bookmarkFolderId === id)
      );
      await chrome.storage.local.set({ shortcuts: manualShortcuts });
      await rebuildShortcutsGrid();
      return;
    }
    scheduleSyncFromChrome();
  });
}

async function fetchBookmarksTree() {
  if (!chrome?.bookmarks?.getTree) {
    return null;
  }
  return await bmCall("getTree");
}

let bookmarksLoadError = "";

async function loadChromeBookmarksTree() {
  chromeBookmarksCache = [];
  chromeFoldersCache = [];
  bookmarksLoadError = "";

  if (!chrome?.bookmarks?.getTree) {
    bookmarksLoadError =
      t("bookmarksPermissionHint") ||
      "Bookmarks permission not active yet. Reload the extension in chrome://extensions.";
    return;
  }

  let tree;
  try {
    tree = await fetchBookmarksTree();
  } catch (err) {
    bookmarksLoadError = err?.message || "Failed to load Chrome bookmarks.";
    return;
  }

  const walk = (nodes, pathParts, ancestorIds) => {
    for (const node of nodes || []) {
      const nodeTitle = String(node.title || "").trim();
      if (node.url) {
        chromeBookmarksCache.push({
          id: node.id,
          title: nodeTitle || node.url,
          url: node.url,
          folderId: node.parentId || "",
          ancestorIds: new Set(ancestorIds),
          folderPath: pathParts.join(" / ")
        });
      } else if (Array.isArray(node.children)) {
        const nextPath = nodeTitle ? [...pathParts, nodeTitle] : pathParts;
        const nextAncestors = node.id ? [...ancestorIds, node.id] : ancestorIds;
        if (nodeTitle) {
          chromeFoldersCache.push({
            id: node.id,
            title: nodeTitle,
            path: nextPath.join(" / ")
          });
        }
        walk(node.children, nextPath, nextAncestors);
      }
    }
  };

  walk(tree, [], []);
}

function populateSyncFolderOptions(selectedFolderId = "__auto__", syncDisabled = false) {
  syncBookmarkFolderSelect.innerHTML = "";

  const autoOpt = document.createElement("option");
  autoOpt.value = "__auto__";
  autoOpt.textContent =
    t("createSyncedFolderOption") || "Create new synced Chrome folder";
  syncBookmarkFolderSelect.appendChild(autoOpt);

  for (const folder of chromeFoldersCache) {
    const opt = document.createElement("option");
    opt.value = folder.id;
    opt.textContent = folder.path;
    syncBookmarkFolderSelect.appendChild(opt);
  }

  const noneOpt = document.createElement("option");
  noneOpt.value = "__none__";
  noneOpt.textContent = t("noSyncFolderOption") || "Don't sync (shortcuts page only)";
  syncBookmarkFolderSelect.appendChild(noneOpt);

  if (syncDisabled) {
    syncBookmarkFolderSelect.value = "__none__";
  } else if (
    selectedFolderId &&
    selectedFolderId !== "__auto__" &&
    chromeFoldersCache.some((f) => f.id === selectedFolderId)
  ) {
    syncBookmarkFolderSelect.value = selectedFolderId;
  } else {
    syncBookmarkFolderSelect.value = "__auto__";
  }
}

function populateFolderFilterOptions() {
  const prevValue = bookmarkFolderFilter.value;
  bookmarkFolderFilter.innerHTML = "";

  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = t("allBookmarksFolders") || "All bookmarks";
  bookmarkFolderFilter.appendChild(allOpt);

  for (const folder of chromeFoldersCache) {
    const opt = document.createElement("option");
    opt.value = folder.id;
    opt.textContent = folder.path;
    bookmarkFolderFilter.appendChild(opt);
  }

  if (prevValue && chromeFoldersCache.some((f) => f.id === prevValue)) {
    bookmarkFolderFilter.value = prevValue;
  }
}

function getFilteredChromeBookmarks() {
  const query = bookmarkSearchInput.value.trim().toLowerCase();
  const folderId = bookmarkFolderFilter.value;

  const seen = new Set();
  const list = [];

  for (const bm of chromeBookmarksCache) {
    if (folderId && bm.folderId !== folderId && !bm.ancestorIds?.has(folderId)) {
      continue;
    }
    if (
      query &&
      !bm.title.toLowerCase().includes(query) &&
      !bm.url.toLowerCase().includes(query) &&
      !bm.folderPath.toLowerCase().includes(query)
    ) {
      continue;
    }
    const key = urlKey(bm.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push(bm);
  }

  for (const saved of selectedModalBookmarks.values()) {
    const key = urlKey(saved.url);
    if (!key || seen.has(key)) continue;
    if (folderId) continue;
    if (
      query &&
      !saved.title.toLowerCase().includes(query) &&
      !saved.url.toLowerCase().includes(query)
    ) {
      continue;
    }
    seen.add(key);
    list.unshift({
      id: "",
      title: saved.title,
      url: saved.url,
      folderId: "",
      folderPath: t("savedInShortcutLabel") || "Saved"
    });
  }

  return list;
}

function updateSelectedBookmarksMeta() {
  const count = selectedModalBookmarks.size;
  selectedBookmarksCount.textContent =
    t("selectedBookmarksCount", [String(count)]) || `Saved: ${count}`;
  clearSelectedBookmarksBtn.classList.toggle("hidden", count === 0);
}

function parseBookmarkUrlInput(raw) {
  const normalized = normalizeUrl(raw);
  if (!normalized) return "";
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === "javascript:" || parsed.protocol === "data:") {
      return "";
    }
    return parsed.href;
  } catch {
    return "";
  }
}

function deriveTitleFromUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, "") || url;
  } catch {
    return url;
  }
}

function replaceBookmarkEntry(oldKey, newEntry) {
  const next = new Map();
  const newKey = urlKey(newEntry.url);
  for (const [k, v] of selectedModalBookmarks.entries()) {
    if (k === oldKey) {
      if (newKey && !next.has(newKey)) {
        next.set(newKey, newEntry);
      }
    } else if (k !== newKey) {
      next.set(k, v);
    }
  }
  selectedModalBookmarks = next;
}

function moveSavedBookmark(sourceKey, targetKey) {
  const moved = moveBookmarkEntry(Array.from(selectedModalBookmarks.values()), sourceKey, targetKey);
  if (!moved) return;
  selectedModalBookmarks = new Map(moved.map((bm) => [urlKey(bm.url), bm]));
  renderSavedBookmarksList();
}

function renderSavedBookmarksList() {
  savedBookmarksList.innerHTML = "";
  updateSelectedBookmarksMeta();

  if (selectedModalBookmarks.size === 0) {
    const empty = document.createElement("div");
    empty.className = "bookmarks-picker-empty";
    empty.textContent = t("noSavedBookmarks") || "No bookmarks saved yet.";
    savedBookmarksList.appendChild(empty);
    return;
  }

  const bookmarkEntries = Array.from(selectedModalBookmarks.entries());
  for (const [key, bm] of bookmarkEntries) {
    if (editingBookmarkKey === key) {
      const editRow = document.createElement("div");
      editRow.className = "saved-bookmark-edit-row";

      const titleField = document.createElement("input");
      titleField.type = "text";
      titleField.value = bm.title;
      titleField.placeholder = t("bookmarkTitlePlaceholder") || "Bookmark name";

      const urlField = document.createElement("input");
      urlField.type = "text";
      urlField.value = bm.url;
      urlField.placeholder = "https://example.com";
      urlField.dir = "ltr";

      const commitEdit = () => {
        const nextUrl = parseBookmarkUrlInput(urlField.value);
        if (!nextUrl) {
          urlField.focus();
          return;
        }
        const nextTitle = titleField.value.trim() || deriveTitleFromUrl(nextUrl);
        replaceBookmarkEntry(key, { title: nextTitle, url: nextUrl });
        editingBookmarkKey = null;
        renderSavedBookmarksList();
        renderBookmarksPickerList();
      };

      const cancelEdit = () => {
        editingBookmarkKey = null;
        renderSavedBookmarksList();
      };

      [titleField, urlField].forEach((input) => {
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            commitEdit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            cancelEdit();
          }
        });
      });

      const actions = document.createElement("div");
      actions.className = "saved-bookmark-actions";

      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "icon-action-btn save";
      okBtn.textContent = "✓";
      okBtn.title = t("saveBtn") || "Save";
      okBtn.addEventListener("click", commitEdit);

      const cancelRowBtn = document.createElement("button");
      cancelRowBtn.type = "button";
      cancelRowBtn.className = "icon-action-btn";
      cancelRowBtn.textContent = "✕";
      cancelRowBtn.title = t("cancelBtn") || "Cancel";
      cancelRowBtn.addEventListener("click", cancelEdit);

      actions.append(okBtn, cancelRowBtn);
      editRow.append(titleField, urlField, actions);
      savedBookmarksList.appendChild(editRow);
      continue;
    }

    const row = document.createElement("div");
    row.className = "saved-bookmark-row";
    attachBookmarkReorderDrag(row, key, moveSavedBookmark);

    const img = document.createElement("img");
    img.loading = "lazy";
    const favicon = getFaviconUrl(bm.url);
    if (favicon) img.src = favicon;
    img.alt = "";

    const info = document.createElement("div");
    info.className = "bookmark-picker-info";

    const titleEl = document.createElement("span");
    titleEl.className = "bookmark-picker-title";
    titleEl.textContent = bm.title;

    const urlEl = document.createElement("span");
    urlEl.className = "bookmark-picker-sub";
    urlEl.textContent = bm.url;
    urlEl.dir = "ltr";

    info.append(titleEl, urlEl);

    const actions = document.createElement("div");
    actions.className = "saved-bookmark-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "icon-action-btn";
    editBtn.textContent = "✎";
    editBtn.title = t("editTooltip") || "Edit";
    editBtn.addEventListener("click", () => {
      editingBookmarkKey = key;
      renderSavedBookmarksList();
    });

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-action-btn danger";
    removeBtn.textContent = "✕";
    removeBtn.title = t("deleteBtn") || "Remove";
    removeBtn.addEventListener("click", () => {
      selectedModalBookmarks.delete(key);
      if (editingBookmarkKey === key) editingBookmarkKey = null;
      renderSavedBookmarksList();
      renderBookmarksPickerList();
    });

    actions.append(editBtn, removeBtn);
    row.append(img, info, actions);
    savedBookmarksList.appendChild(row);
  }
}

function addBookmarkItemFromInputs() {
  const url = parseBookmarkUrlInput(addBookmarkUrlInput.value);
  if (!url) {
    addBookmarkUrlInput.focus();
    return;
  }
  const title = addBookmarkTitleInput.value.trim() || deriveTitleFromUrl(url);
  const key = urlKey(url);
  if (!key) return;

  selectedModalBookmarks.set(key, { title, url });
  addBookmarkTitleInput.value = "";
  addBookmarkUrlInput.value = "";
  editingBookmarkKey = null;
  renderSavedBookmarksList();
  renderBookmarksPickerList();
  addBookmarkTitleInput.focus();
}

function renderBookmarksPickerList() {
  bookmarksPickerList.innerHTML = "";
  const items = getFilteredChromeBookmarks();
  updateSelectedBookmarksMeta();

  if (bookmarksLoadError) {
    const empty = document.createElement("div");
    empty.className = "bookmarks-picker-empty";
    empty.textContent = bookmarksLoadError;
    bookmarksPickerList.appendChild(empty);
    return;
  }

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "bookmarks-picker-empty";
    empty.textContent = t("noBookmarksFound") || "No matching bookmarks found.";
    bookmarksPickerList.appendChild(empty);
    return;
  }

  const MAX_RENDERED_PICKER_ITEMS = 150;
  const visibleItems = items.slice(0, MAX_RENDERED_PICKER_ITEMS);

  for (const bm of visibleItems) {
    const key = urlKey(bm.url);
    const row = document.createElement("label");
    row.className = "bookmark-picker-row";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedModalBookmarks.has(key);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        selectedModalBookmarks.set(key, { title: bm.title, url: bm.url });
      } else {
        selectedModalBookmarks.delete(key);
        if (editingBookmarkKey === key) editingBookmarkKey = null;
      }
      renderSavedBookmarksList();
    });

    const img = document.createElement("img");
    img.loading = "lazy";
    const favicon = getFaviconUrl(bm.url);
    if (favicon) {
      img.src = favicon;
    }
    img.alt = "";

    const info = document.createElement("div");
    info.className = "bookmark-picker-info";

    const title = document.createElement("span");
    title.className = "bookmark-picker-title";
    title.textContent = bm.title;

    const sub = document.createElement("span");
    sub.className = "bookmark-picker-sub";
    sub.textContent = bm.folderPath || bm.url;

    info.append(title, sub);
    row.append(checkbox, img, info);
    bookmarksPickerList.appendChild(row);
  }

  if (items.length > MAX_RENDERED_PICKER_ITEMS) {
    const more = document.createElement("div");
    more.className = "bookmarks-picker-empty";
    more.textContent =
      t("moreBookmarksHint", [String(items.length - MAX_RENDERED_PICKER_ITEMS)]) ||
      `+${items.length - MAX_RENDERED_PICKER_ITEMS} more bookmarks — search or pick a folder to narrow down.`;
    bookmarksPickerList.appendChild(more);
  }
}

async function openModal(index) {
  pendingMerge = null;
  editingBookmarkKey = null;
  mergePreview.classList.add("hidden");
  mergePreview.innerHTML = "";
  editingIndex = index;
  bookmarkSearchInput.value = "";
  addBookmarkTitleInput.value = "";
  addBookmarkUrlInput.value = "";
  selectedModalBookmarks = new Map();

  if (index === null) {
    modalTitle.textContent = t("addShortcutTitle") || "Add shortcut";
    shortcutTypeTabs.classList.remove("hidden");
    setModalType("website");
    nameInput.value = "";
    urlInput.value = "";
    chromeBookmarksDetails.open = true;
    deleteBtn.classList.add("hidden");
    bookmarkRemoveActions.classList.add("hidden");
  } else {
    const current = shortcuts[index];
    const isBookmarks = current?.type === "bookmarks";
    modalTitle.textContent = t("editShortcutTitle") || "Edit shortcut";
    shortcutTypeTabs.classList.add("hidden");
    setModalType(isBookmarks ? "bookmarks" : "website");
    nameInput.value = current.name || "";
    urlInput.value = current.url || "";
    chromeBookmarksDetails.open = false;
    if (isBookmarks && Array.isArray(current.bookmarks)) {
      for (const bm of current.bookmarks) {
        const key = urlKey(bm?.url);
        if (key) {
          selectedModalBookmarks.set(key, {
            bookmarkId: bm.bookmarkId || "",
            title: bm.title || bm.url,
            url: bm.url
          });
        }
      }
    }
    if (isBookmarks) {
      deleteBtn.classList.add("hidden");
      bookmarkRemoveActions.classList.remove("hidden");
      deleteEverywhereBtn.classList.toggle("hidden", !current.bookmarkFolderId);
    } else {
      deleteBtn.classList.remove("hidden");
      bookmarkRemoveActions.classList.add("hidden");
    }
  }

  modalBackdrop.classList.remove("hidden");
  await loadChromeBookmarksTree();
  populateFolderFilterOptions();
  if (index === null) {
    populateSyncFolderOptions("__auto__", false);
  } else {
    const current = shortcuts[index];
    populateSyncFolderOptions(
      current?.bookmarkFolderId || "__auto__",
      Boolean(current?.syncDisabled)
    );
  }
  renderSavedBookmarksList();
  renderBookmarksPickerList();
  if (modalType === "bookmarks") {
    addBookmarkTitleInput.focus();
  } else {
    nameInput.focus();
  }
}

function closeModal() {
  pendingMerge = null;
  editingBookmarkKey = null;
  mergePreview.classList.add("hidden");
  mergePreview.innerHTML = "";
  modalBackdrop.classList.add("hidden");
}

typeWebsiteBtn.addEventListener("click", () => {
  setModalType("website");
  nameInput.focus();
});
typeBookmarksBtn.addEventListener("click", async () => {
  setModalType("bookmarks");
  if (!nameInput.value.trim()) {
    nameInput.value = t("defaultBookmarksName") || "Bookmarks";
  }
  if (chromeBookmarksCache.length === 0 && !bookmarksLoadError) {
    await loadChromeBookmarksTree();
    populateFolderFilterOptions();
    populateSyncFolderOptions("__auto__", false);
  }
  renderSavedBookmarksList();
  renderBookmarksPickerList();
  addBookmarkTitleInput.focus();
});

syncBookmarkFolderSelect.addEventListener("change", () => {
  const folderId = syncBookmarkFolderSelect.value;
  if (!folderId || folderId === "__auto__" || folderId === "__none__") return;

  const folder = chromeFoldersCache.find((f) => f.id === folderId);
  const currentName = nameInput.value.trim();
  const defaultName = t("defaultBookmarksName") || "Bookmarks";
  if (folder?.title && (!currentName || currentName === defaultName)) {
    nameInput.value = folder.title;
  }

  for (const bm of chromeBookmarksCache) {
    if (bm.folderId !== folderId) continue;
    const key = urlKey(bm.url);
    if (key && !selectedModalBookmarks.has(key)) {
      selectedModalBookmarks.set(key, {
        bookmarkId: bm.id,
        title: bm.title,
        url: bm.url
      });
    }
  }
  renderSavedBookmarksList();
  renderBookmarksPickerList();
});

addBookmarkItemBtn.addEventListener("click", addBookmarkItemFromInputs);
[addBookmarkTitleInput, addBookmarkUrlInput].forEach((input) => {
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      addBookmarkItemFromInputs();
    }
  });
});

bookmarkSearchInput.addEventListener("input", renderBookmarksPickerList);
bookmarkFolderFilter.addEventListener("change", renderBookmarksPickerList);

selectFolderBookmarksBtn.addEventListener("click", () => {
  for (const bm of getFilteredChromeBookmarks()) {
    const key = urlKey(bm.url);
    if (key) {
      selectedModalBookmarks.set(key, { title: bm.title, url: bm.url });
    }
  }
  renderSavedBookmarksList();
  renderBookmarksPickerList();
});

clearSelectedBookmarksBtn.addEventListener("click", () => {
  selectedModalBookmarks.clear();
  editingBookmarkKey = null;
  renderSavedBookmarksList();
  renderBookmarksPickerList();
});

document.addEventListener("click", (e) => {
  if (
    !bookmarksPopover.classList.contains("hidden") &&
    !bookmarksPopover.contains(e.target) &&
    !e.target.closest(".shortcut-bookmarks")
  ) {
    closeBookmarksPopover();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!bookmarksPopover.classList.contains("hidden")) {
    closeBookmarksPopover();
  }
  if (!modalBackdrop.classList.contains("hidden")) {
    closeModal();
  }
});

window.addEventListener("resize", closeBookmarksPopover);

saveBtn.addEventListener("click", async () => {
  if (pendingMerge) {
    const { fromIndex, toIndex } = pendingMerge;
    const fromItem = shortcuts[fromIndex];
    const toItem = shortcuts[toIndex];
    if (!fromItem || !toItem) {
      closeModal();
      return;
    }

    const name = nameInput.value.trim() || t("defaultBookmarksName") || "Bookmarks";
    const mergedBookmarks = mergeBookmarkEntries(
      extractBookmarkEntries(toItem),
      extractBookmarkEntries(fromItem)
    );

    const existingGroup =
      toItem.type === "bookmarks"
        ? toItem
        : fromItem.type === "bookmarks"
          ? fromItem
          : null;

    let mergedItem = {
      id:
        existingGroup?.id ||
        `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: "bookmarks",
      name,
      bookmarkFolderId: existingGroup?.bookmarkFolderId || "",
      syncDisabled: Boolean(existingGroup?.syncDisabled),
      bookmarks: mergedBookmarks
    };

    if (!mergedItem.syncDisabled) {
      mergedItem = await syncGroupToChromeFolder(mergedItem, { createIfMissing: true });
    }

    const fromKey = getItemKey(fromItem);
    const toKey = getItemKey(toItem);
    const mergedKey = getItemKey(mergedItem);

    const nextOrder = [];
    for (const item of shortcuts) {
      const k = getItemKey(item);
      if (!k || k === fromKey) continue;
      if (k === toKey) {
        if (!nextOrder.includes(mergedKey)) nextOrder.push(mergedKey);
      } else if (!nextOrder.includes(k)) {
        nextOrder.push(k);
      }
    }

    manualShortcuts = manualShortcuts.filter((m) => {
      const mk = getItemKey(m);
      if (fromItem.id && m.id === fromItem.id) return false;
      if (toItem.id && m.id === toItem.id) return false;
      return mk !== fromKey && mk !== toKey;
    });
    manualShortcuts.push(mergedItem);

    await chrome.storage.local.set({
      shortcuts: manualShortcuts,
      shortcutOrder: nextOrder
    });
    await rebuildShortcutsGrid();
    closeModal();
    return;
  }

  if (modalType === "bookmarks") {
    const name = nameInput.value.trim() || t("defaultBookmarksName") || "Bookmarks";
    const savedBookmarks = Array.from(selectedModalBookmarks.values());
    const folderChoice = syncBookmarkFolderSelect.value || "__auto__";
    const syncDisabled = folderChoice === "__none__";
    const chosenFolderId =
      folderChoice !== "__auto__" && folderChoice !== "__none__" ? folderChoice : "";

    if (editingIndex === null) {
      if (shortcuts.length < MAX_SHORTCUTS) {
        let item = {
          id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: "bookmarks",
          name,
          bookmarkFolderId: chosenFolderId,
          syncDisabled,
          bookmarks: savedBookmarks
        };
        if (!syncDisabled) {
          item = await syncGroupToChromeFolder(item, { createIfMissing: true });
        }
        manualShortcuts.push(item);
        await chrome.storage.local.set({ shortcuts: manualShortcuts });
        await rebuildShortcutsGrid();
      }
    } else {
      const current = shortcuts[editingIndex];
      let updated = {
        id: current?.id || `bm_${Date.now()}`,
        type: "bookmarks",
        name,
        bookmarkFolderId: syncDisabled
          ? ""
          : chosenFolderId || current?.bookmarkFolderId || "",
        syncDisabled,
        bookmarks: savedBookmarks
      };
      if (!syncDisabled) {
        updated = await syncGroupToChromeFolder(updated, { createIfMissing: true });
      }
      const existingIdx = manualShortcuts.findIndex(
        (m) => (current?.id && m.id === current.id) || getItemKey(m) === getItemKey(current)
      );
      if (existingIdx !== -1) {
        manualShortcuts[existingIdx] = updated;
      } else {
        manualShortcuts.push(updated);
      }
      await chrome.storage.local.set({ shortcuts: manualShortcuts });
      await rebuildShortcutsGrid();
    }

    closeModal();
    return;
  }

  const name = nameInput.value.trim();
  const url = normalizeUrl(urlInput.value);
  if (!name || !url) return;

  if (editingIndex === null) {
    if (shortcuts.length < MAX_SHORTCUTS) {
      const item = { id: `man_${Date.now()}`, name, url };
      manualShortcuts.push(item);
      await chrome.storage.local.set({ shortcuts: manualShortcuts });
      await rebuildShortcutsGrid();
    }
  } else {
    const current = shortcuts[editingIndex];
    const oldKey = urlKey(current?.url);
    const newKey = urlKey(url);
    const updated = {
      id: current?.id || `man_${Date.now()}`,
      name,
      url
    };

    const existingIdx = manualShortcuts.findIndex(
      (m) => (current?.id && m.id === current.id) || urlKey(m.url) === oldKey
    );
    if (existingIdx !== -1) {
      manualShortcuts[existingIdx] = updated;
    } else {
      manualShortcuts.push(updated);
    }

    if (oldKey !== newKey) {
      const { shortcutOrder = [] } = await chrome.storage.local.get("shortcutOrder");
      const nextOrder = shortcutOrder.map((k) => (k === oldKey ? newKey : k));
      await chrome.storage.local.set({ shortcuts: manualShortcuts, shortcutOrder: nextOrder });
    } else {
      await chrome.storage.local.set({ shortcuts: manualShortcuts });
    }
    await rebuildShortcutsGrid();
  }

  closeModal();
});

async function removeEditingShortcut({ deleteChromeBookmarks = false } = {}) {
  if (editingIndex === null) {
    closeModal();
    return;
  }

  const target = shortcuts[editingIndex];
  const targetKey = getItemKey(target);

  if (deleteChromeBookmarks && target?.type === "bookmarks" && target.bookmarkFolderId) {
    await runBookmarkSyncWrite(async () => {
      try {
        await bmCall("removeTree", target.bookmarkFolderId);
      } catch {
        // Ignore if folder was already removed in Chrome
      }
    });
  }

  manualShortcuts = manualShortcuts.filter((m) =>
    target?.id ? m.id !== target.id : getItemKey(m) !== targetKey
  );
  await chrome.storage.local.set({ shortcuts: manualShortcuts });
  await rebuildShortcutsGrid();

  closeModal();
}

deleteBtn.addEventListener("click", () => removeEditingShortcut({ deleteChromeBookmarks: false }));
removeShortcutOnlyBtn.addEventListener("click", () =>
  removeEditingShortcut({ deleteChromeBookmarks: false })
);
deleteEverywhereBtn.addEventListener("click", () =>
  removeEditingShortcut({ deleteChromeBookmarks: true })
);

cancelBtn.addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (e) => {
  if (e.target === modalBackdrop) closeModal();
});

[nameInput, urlInput].forEach((inputEl) => {
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveBtn.click();
    }
  });
});

let manualShortcuts = [];

async function rebuildShortcutsGrid(limit = 30) {
  const seen = new Set();
  const merged = [];

  for (const item of manualShortcuts) {
    const key = getItemKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  const { shortcutOrder = [] } = await chrome.storage.local.get("shortcutOrder");
  shortcuts = applySavedOrder(merged, shortcutOrder).slice(0, limit);
  render();
}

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

  const manualMap = new Map(manualShortcuts.map((m) => [getItemKey(m), m]));
  const reorderedManual = next.map((item) => manualMap.get(getItemKey(item)) || item);
  for (const m of manualShortcuts) {
    if (!reorderedManual.some((r) => getItemKey(r) === getItemKey(m))) {
      reorderedManual.push(m);
    }
  }
  manualShortcuts = reorderedManual;
  await chrome.storage.local.set({ shortcuts: manualShortcuts });
  await saveShortcutOrder(shortcuts);

  render();
}

// Load saved shortcuts & preferences
chrome.storage.local.get(["shortcuts"], async (res) => {
  manualShortcuts = Array.isArray(res.shortcuts) ? res.shortcuts : [];
  await rebuildShortcutsGrid();
  await syncAllBookmarkGroupsFromChrome();
  bindBookmarkSyncListeners();
});

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (!changes.shortcuts && !changes.shortcutOrder) return;

  if (changes.shortcuts) {
    manualShortcuts = Array.isArray(changes.shortcuts.newValue)
      ? changes.shortcuts.newValue
      : [];
  }
  rebuildShortcutsGrid();
});

document.getElementById("openNativeTabBtn")?.addEventListener("click", () => {
  window.open("https://www.google.com/", "_self");
});

document.getElementById("openOptionsBtn")?.addEventListener("click", () => {
  if (chrome?.runtime?.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  } else {
    window.open("options.html", "_blank");
  }
});
