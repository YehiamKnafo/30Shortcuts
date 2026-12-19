function urlKey(url) {
  return String(url || "").trim().replace(/\/+$/, "").toLowerCase();
}

function applySavedOrder(items, order) {
  if (!Array.isArray(order) || order.length === 0) return items;
  const rank = new Map(order.map((key, idx) => [key, idx]));

  return [...items].sort((a, b) => {
    const ra = rank.has(urlKey(a?.url)) ? rank.get(urlKey(a?.url)) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(urlKey(b?.url)) ? rank.get(urlKey(b?.url)) : Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return 0;
  });
}

function t(key, substitutions) {
  if (typeof chrome !== "undefined" && chrome.i18n && chrome.i18n.getMessage) {
    return chrome.i18n.getMessage(key, substitutions) || "";
  }
  return "";
}

function applyI18n(root = document) {
  if (typeof chrome !== "undefined" && chrome.i18n) {
    document.documentElement.lang = chrome.i18n.getUILanguage();
    document.documentElement.dir = chrome.i18n.getMessage("@@bidi_dir") || "ltr";
  }

  root.querySelectorAll("[data-i18n]").forEach((el) => {
    const msg = t(el.getAttribute("data-i18n"));
    if (msg) el.textContent = msg;
  });

  root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const msg = t(el.getAttribute("data-i18n-placeholder"));
    if (msg) el.setAttribute("placeholder", msg);
  });

  root.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const msg = t(el.getAttribute("data-i18n-title"));
    if (msg) el.setAttribute("title", msg);
  });

  root.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
    const msg = t(el.getAttribute("data-i18n-aria-label"));
    if (msg) el.setAttribute("aria-label", msg);
  });
}
