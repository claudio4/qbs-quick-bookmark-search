/// <reference types="trusted-types" />

declare global {
  interface Window {
    QBS_Policy: any;
  }
}

interface SearchResult {
  id: string;
  title: string;
  url: string;
  dateAdded?: number;
}

const input = document.getElementById("search-input") as HTMLInputElement;
const resultsList = document.getElementById("results-list") as HTMLDivElement;
const a11yStatus = document.getElementById("a11y-status") as HTMLDivElement;

const ITEM_ID_PREFIX = "result-option-";
let bookmarks: SearchResult[] = [];
// Incremented on every new query; async results from an older query are discarded.
let requestId = 0;

updateShortcutHint();
loadDefaultView(++requestId);

input.addEventListener("input", () => {
  const query = input.value.trim();
  const id = ++requestId;
  if (query.length === 0) {
    loadDefaultView(id);
  } else {
    performSearch(query, id);
  }
});
input.addEventListener("keydown", handleNavigation);

// Event delegation for results list
resultsList.addEventListener("click", (e) => {
  const li = (e.target as HTMLElement).closest("li");
  if (!li || li.classList.contains("not-found")) return;

  const index = getIndexFromElementId(li.id);
  if (index === -1) return;

  const bookmark = bookmarks[index];
  if (bookmark) openBookmark(bookmark.url, e.ctrlKey);
});

resultsList.addEventListener("auxclick", (e) => {
  if (e.button !== 1) return; // Only handle middle click
  e.preventDefault();

  const li = (e.target as HTMLElement).closest("li");
  if (!li || li.classList.contains("not-found")) return;

  const index = getIndexFromElementId(li.id);
  if (index === -1) return;

  const bookmark = bookmarks[index];
  if (bookmark) openBookmark(bookmark.url, true);
});

resultsList.addEventListener("mousedown", (e) => {
  // stop mouse wheel from entering scroll mode
  if (e.button === 1) e.preventDefault();
});

async function loadDefaultView(id: number) {
  const tree = await chrome.bookmarks.getTree();
  if (id !== requestId) return;

  // In Chrome, the root (id:0) usually has children:
  // id:1 = Bookmarks Bar
  // id:2 = Other Bookmarks
  // id:3 = Mobile Bookmarks
  const bookmarksBar = tree[0].children?.find((n) => n.id === "1");
  if (!bookmarksBar || !bookmarksBar.children) {
    const results = await chrome.bookmarks.getRecent(50);
    if (id !== requestId) return;
    bookmarks = processBookmarks(results);
    renderResults();
    return;
  }

  // bookmarks has url, folder ha no url
  const pages = bookmarksBar.children.filter((n) => n.url);
  const folders = bookmarksBar.children.filter((n) => !n.url);

  const folderContents = flattenNodes(folders);

  // put straight bookmarks first, then the ones contained in folders.
  bookmarks = processBookmarks([...pages, ...folderContents]);
  renderResults();
}

async function performSearch(query: string, id: number) {
  const results = await chrome.bookmarks.search(query);
  if (id !== requestId) return;
  bookmarks = processBookmarks(results);
  renderResults();
}

function processBookmarks(nodes: chrome.bookmarks.BookmarkTreeNode[]): SearchResult[] {
  return nodes
    .filter((b) => b.url) // Must have URL
    .map((b) => ({
      id: b.id,
      title: b.title || extractDomain(b.url!) || "Untitled",
      url: b.url!,
      dateAdded: b.dateAdded,
    }));
}

function renderResults() {
  // we reset the index to -1 because the currently selected element is going to disappear.
  selectedIndex = -1;

  if (bookmarks.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No bookmarks found";
    li.className = "not-found";
    resultsList.replaceChildren(li);
    a11yStatus.textContent = "No bookmarks found";
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    return;
  }

  input.setAttribute("aria-expanded", "true");
  {
    const a11yStatusContent = input.value.length === 0 ? "Recent bookmarks" : `${bookmarks.length} results found`;
    if (a11yStatusContent !== a11yStatus.textContent) a11yStatus.textContent = a11yStatusContent;
  }

  const elements = bookmarks.map((b, i) => {
    const li = document.createElement("li");
    const itemId = `${ITEM_ID_PREFIX}${i}`;

    li.id = itemId;
    li.role = "option";
    li.setAttribute("aria-selected", "false");
    li.setAttribute("aria-label", b.title);

    const iconWrapper = document.createElement("div");
    iconWrapper.className = "icon-wrapper";

    const icon = document.createElement("img");
    icon.src = getFaviconUrl(b.url);
    icon.onerror = handleImgErrorLoad;
    icon.alt = "";

    const content = document.createElement("div");
    content.className = "content";

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = b.title;

    const url = document.createElement("div");
    url.className = "url";
    url.textContent = cleanUrlDisplay(b.url);

    content.appendChild(title);
    content.appendChild(url);
    iconWrapper.appendChild(icon);
    li.appendChild(iconWrapper);
    li.appendChild(content);

    li.addEventListener("mouseenter", handleMouseEnter);

    return li;
  }) as Node[];

  resultsList.replaceChildren(...elements);
  setSelected(0);
}

let selectedIndex = -1;
function setSelected(idx: number) {
  if (selectedIndex != -1) {
    document.getElementById(`${ITEM_ID_PREFIX}${selectedIndex}`)?.setAttribute("aria-selected", "false");
  }

  selectedIndex = idx;
  if (idx == -1) {
    return;
  }

  const activeItem = document.getElementById(`${ITEM_ID_PREFIX}${idx}`);
  if (!activeItem) {
    input.removeAttribute("aria-activedescendant");
    return;
  }

  activeItem?.setAttribute("aria-selected", "true");
  input.setAttribute("aria-activedescendant", activeItem.id);
  activeItem.scrollIntoView({ block: "nearest" });
}

function handleNavigation(e: KeyboardEvent) {
  if (bookmarks.length === 0) return;

  switch (e.key) {
    // @ts-expect-error
    case "n":
      if (!e.ctrlKey) return;
    case "ArrowDown":
      e.preventDefault();
      setSelected((selectedIndex + 1) % bookmarks.length);
      break;
    // @ts-expect-error
    case "p":
      if (!e.ctrlKey) return;
    case "ArrowUp":
      e.preventDefault();
      setSelected((selectedIndex - 1 + bookmarks.length) % bookmarks.length);
      break;
    case "Enter":
      e.preventDefault();
      if (selectedIndex < 0) return;
      const b = bookmarks[selectedIndex];
      if (b) openBookmark(b.url, e.ctrlKey);
      break;
    case "Home":
      setSelected(0);
      break;
    case "End":
      setSelected(bookmarks.length - 1);
      break;
  }
}

/**
 * Lenient percent-decoding, matching how browsers decode `javascript:` URLs
 * (WHATWG URL "percent-decode"): valid `%XX` sequences are decoded as UTF-8
 * bytes, while a `%` not followed by two hex digits (e.g. `left:50%;`) is kept
 * literally. Unlike decodeURIComponent, this never throws.
 */
function percentDecode(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const out = new Uint8Array(utf8.length);
  const isHex = (b: number) =>
    (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x46) || (b >= 0x61 && b <= 0x66);
  let j = 0;
  for (let i = 0; i < utf8.length; i++) {
    const b = utf8[i];
    if (b === 0x25 && i + 2 < utf8.length && isHex(utf8[i + 1]) && isHex(utf8[i + 2])) {
      out[j++] = parseInt(String.fromCharCode(utf8[i + 1], utf8[i + 2]), 16);
      i += 2;
    } else {
      out[j++] = b;
    }
  }
  return new TextDecoder().decode(out.subarray(0, j));
}

async function openBookmark(url: string, openInNewTab: boolean) {
  const jsPrefix = "javascript:";
  if (url.startsWith(jsPrefix)) {
    const code = percentDecode(url.substring(jsPrefix.length));

    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab || !activeTab.id) return;
    if (chrome.userScripts) {
      await executeInTabWithUserScript(activeTab.id, code);
    } else {
      await executeInTabWithExecuteScript(activeTab.id, code);
    }
  } else if (openInNewTab) {
    chrome.tabs.create({ url });
  } else {
    chrome.tabs.update({ url });
  }
  window.close();
}

async function executeInTabWithUserScript(tabId: number, code: string) {
  return chrome.userScripts.execute({
    target: { tabId },
    js: [{ code }],
    // Bookmarklets expect to run in the page's own JS context (access to page globals).
    // The default "USER_SCRIPT" world is isolated and can't see them.
    world: "MAIN",
  });
}

function executeInTabWithExecuteScript(tabId: number, code: string) {
  return chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: (scriptCode) => {
      try {
        const script = document.createElement("script");

        //  CSP BYPASS (Nonce Stealing)
        const existingScript = document.querySelector("script[nonce]");
        if (existingScript) {
          const nonce = existingScript.getAttribute("nonce");
          if (nonce) {
            script.setAttribute("nonce", nonce);
          }
        }

        //  TRUSTED TYPES BYPASS
        if (window.trustedTypes && window.trustedTypes.createPolicy) {
          try {
            // Try to create a policy to sanitize (or in this case, pass-through) the code
            // Note: Some sites strictly block policy creation via CSP.
            // If 'qbs-policy' is blocked, this will throw, and we catch it below.
            if (!window.QBS_Policy) {
              window.QBS_Policy = window.trustedTypes.createPolicy("qbs-policy", {
                createScript: (s: string) => s,
              });
            }

            // Assign using the created policy
            script.textContent = window.QBS_Policy.createScript(scriptCode) as unknown as string;
          } catch (e) {
            // Fallback: If policy creation failed (blocked by CSP),
            // we try raw assignment, though it will likely fail on the same sites.
            console.warn(
              "QBS: Trusted Type Policy creation blocked. Try enabling the userscript permission on the extension.",
              e,
            );
            script.textContent = scriptCode;
          }
        } else {
          // Standard assignment for sites without Trusted Types
          script.textContent = scriptCode;
        }

        // 4. Inject and Cleanup
        (document.head || document.documentElement).appendChild(script);
        script.remove();
      } catch (e) {
        console.error(e);
      }
      console.warn(
        "%c⚠️ QBS: Standard Bookmarklet Execution Mode%c\n\n" +
          "This bookmarklet is running in standard mode, which may fail on some websites with strict security policies.\n\n" +
          "For full site compatibility, enable the enhanced mode by granting the 'userscripts' permission.\n\n" +
          "Learn more: https://github.com/claudio4/qbs-quick-bookmark-search#bookmarklet-execution-modes",
        "background: #ff6b6b; color: white; font-weight: bold; font-size: 14px; padding: 8px 12px; border-radius: 4px;",
        "font-size: 12px; padding: 4px;",
      );
    },
    args: [code],
  });
}

async function updateShortcutHint() {
  const commands = await chrome.commands.getAll();

  // '_execute_action' is the internal name for the main extension click/shortcut
  const actionCommand = commands.find((c) => c.name === "_execute_action");

  const shortcutHint = document.getElementById("shortcut-hint");
  if (!shortcutHint) return;

  if (actionCommand && actionCommand.shortcut) {
    shortcutHint.textContent = actionCommand.shortcut;
  } else {
    shortcutHint.style.display = "none";
  }
}

// --- Helpers ---

function getIndexFromElementId(elementId: string): number {
  const iStr = elementId.slice(ITEM_ID_PREFIX.length);
  return iStr.length > 0 ? +iStr : -1;
}

function handleMouseEnter(e: MouseEvent) {
  const index = getIndexFromElementId((e.target as HTMLElement).id);
  if (index !== -1) setSelected(index);
}
function handleImgErrorLoad(e: Event | string) {
  if (typeof e === "string") return;
  (e.currentTarget as HTMLElement).style.opacity = "0";
}

function getFaviconUrl(u: string) {
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", u);
  url.searchParams.set("size", "16");
  return url.toString();
}

function cleanUrlDisplay(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    return u.hostname + (u.pathname !== "/" ? u.pathname : "");
  } catch (e) {
    return urlStr;
  }
}

function extractDomain(urlStr: string): string {
  try {
    return new URL(urlStr).hostname;
  } catch (e) {
    return "";
  }
}

function flattenNodes(nodes: chrome.bookmarks.BookmarkTreeNode[]): chrome.bookmarks.BookmarkTreeNode[] {
  let results: chrome.bookmarks.BookmarkTreeNode[] = [];

  for (const node of nodes) {
    if (node.url) {
      results.push(node);
    } else if (node.children) {
      // Depth-first traversal
      results = results.concat(flattenNodes(node.children));
    }
  }

  return results;
}
