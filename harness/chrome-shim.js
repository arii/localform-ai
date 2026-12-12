// ============================================================================
// HARNESS-ONLY CHROME API SHIM — NOT PRODUCT CODE
// ============================================================================
// This file exists solely to run extension/sidepanel.html, service-worker.js,
// and content-script.js in a plain browser tab without installing the MV3
// extension. It is never copied into extension/ or dist/.
//
// Roles (selected via <script src="/harness/chrome-shim.js" data-role="...">):
//   - "host":      owns the shared localStorage-backed storage.local store,
//                  runtime message bus (service worker), and tab bridge.
//   - "sidepanel": attaches window.chrome backed by the host bus (sender = {}).
//   - "content":   attaches window.chrome backed by the host bus
//                  (sender = { tab: { id: 1, url } }) and receives tab messages.
// ============================================================================

(() => {
  const STORAGE_PREFIX = "localform-harness:";
  const role = document.currentScript?.dataset?.role || "host";

  function cloneValue(val) {
    if (val === undefined) return undefined;
    try {
      return structuredClone(val);
    } catch {
      return JSON.parse(JSON.stringify(val));
    }
  }

  function logNoop(api, args) {
    console.info(`[harness:${api}]`, ...args);
  }

  function createHostBus() {
    const storageListeners = new Set();
    const runtimeListeners = new Set();
    const tabListeners = new Set();
    const installedListeners = new Set();
    const startupListeners = new Set();
    const callLog = [];

    function recordLog(api, args) {
      callLog.push({ api, ts: Date.now(), args: args.length });
      if (callLog.length > 200) callLog.shift();
      logNoop(api, args);
    }

    function readRaw(key) {
      const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
      if (raw === null) return undefined;
      try {
        return JSON.parse(raw);
      } catch {
        return undefined;
      }
    }

    function listKeys() {
      const out = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          out.push(k.slice(STORAGE_PREFIX.length));
        }
      }
      return out;
    }

    function emitStorageChanges(changes) {
      if (Object.keys(changes).length === 0) return;
      for (const fn of Array.from(storageListeners)) {
        try {
          fn(cloneValue(changes), "local");
        } catch (err) {
          console.error("[harness:storage.onChanged listener error]", err);
        }
      }
    }

    const storageLocal = {
      async get(keys) {
        const result = {};
        if (keys === null || keys === undefined) {
          for (const k of listKeys()) {
            result[k] = cloneValue(readRaw(k));
          }
          return result;
        }
        if (typeof keys === "string") {
          const val = readRaw(keys);
          if (val !== undefined) result[keys] = cloneValue(val);
          return result;
        }
        if (Array.isArray(keys)) {
          for (const k of keys) {
            const val = readRaw(k);
            if (val !== undefined) result[k] = cloneValue(val);
          }
          return result;
        }
        if (typeof keys === "object") {
          for (const [k, fallback] of Object.entries(keys)) {
            const val = readRaw(k);
            result[k] = val !== undefined ? cloneValue(val) : cloneValue(fallback);
          }
          return result;
        }
        return result;
      },

      async set(items) {
        if (!items || typeof items !== "object") return;
        const changes = {};
        for (const [k, rawNew] of Object.entries(items)) {
          if (rawNew === undefined) continue;
          const oldValue = readRaw(k);
          const newValue = cloneValue(rawNew);
          const serializedOld = oldValue === undefined ? null : JSON.stringify(oldValue);
          const serializedNew = JSON.stringify(newValue);
          window.localStorage.setItem(STORAGE_PREFIX + k, serializedNew);
          if (serializedOld !== serializedNew) {
            changes[k] = { oldValue, newValue };
          }
        }
        emitStorageChanges(changes);
      },

      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        const changes = {};
        for (const k of list) {
          const oldValue = readRaw(k);
          if (oldValue !== undefined) {
            window.localStorage.removeItem(STORAGE_PREFIX + k);
            changes[k] = { oldValue, newValue: undefined };
          }
        }
        emitStorageChanges(changes);
      },

      async clear() {
        const changes = {};
        for (const k of listKeys()) {
          const oldValue = readRaw(k);
          window.localStorage.removeItem(STORAGE_PREFIX + k);
          changes[k] = { oldValue, newValue: undefined };
        }
        emitStorageChanges(changes);
      }
    };

    function dispatchMessage(listeners, message, sender, callback) {
      const cloned = cloneValue(message);
      const promise = new Promise((resolve) => {
        let settled = false;
        let asyncPending = false;
        const sendResponse = (response) => {
          if (settled) return;
          settled = true;
          const out = cloneValue(response);
          if (typeof callback === "function") callback(out);
          resolve(out);
        };
        for (const listener of Array.from(listeners)) {
          try {
            const ret = listener(cloned, sender, sendResponse);
            if (ret === true) asyncPending = true;
          } catch (err) {
            console.error("[harness:onMessage listener error]", err);
          }
        }
        if (!settled && !asyncPending) {
          settled = true;
          if (typeof callback === "function") callback(undefined);
          resolve(undefined);
        }
      });
      return promise;
    }

    function getFixtureTabInfo() {
      const frame = document.getElementById("fixture-frame");
      let url = new URL("/harness/fixture", window.location.origin).href;
      let title = "Fixture Form";
      try {
        if (frame?.contentWindow?.location?.href && frame.contentWindow.location.href !== "about:blank") {
          url = frame.contentWindow.location.href;
        }
        if (frame?.contentDocument?.title) {
          title = frame.contentDocument.title;
        }
      } catch {
        // Ignore cross-origin or mid-navigation reads.
      }
      return { id: 1, url, title, active: true, currentWindow: true };
    }

    return {
      storageLocal,
      storageListeners,
      runtimeListeners,
      tabListeners,
      installedListeners,
      startupListeners,
      callLog,
      recordLog,
      dispatchRuntimeMessage(message, sender, callback) {
        return dispatchMessage(runtimeListeners, message, sender, callback);
      },
      dispatchTabMessage(tabId, payload, options, callback) {
        recordLog("chrome.tabs.sendMessage", [tabId, payload?.action || payload?.type || payload, options]);
        if (tabListeners.size === 0) {
          return Promise.reject(new Error("Could not establish connection. Receiving end does not exist."));
        }
        return dispatchMessage(tabListeners, payload, { id: "localform-harness" }, callback);
      },
      getFixtureTabInfo,
      async boot() {
        for (const fn of Array.from(installedListeners)) {
          await fn({ reason: "install" });
        }
        for (const fn of Array.from(startupListeners)) {
          await fn();
        }
      },
      async resetStorage() {
        await storageLocal.clear();
      }
    };
  }

  function buildChromeApi(bus, ctxRole) {
    const ownedStorageListeners = [];
    const ownedTabListeners = [];
    const ownedRuntimeListeners = [];

    window.addEventListener("unload", () => {
      for (const fn of ownedStorageListeners) bus.storageListeners.delete(fn);
      for (const fn of ownedTabListeners) bus.tabListeners.delete(fn);
      for (const fn of ownedRuntimeListeners) bus.runtimeListeners.delete(fn);
    });

    const onMessageTarget = ctxRole === "content" ? bus.tabListeners : bus.runtimeListeners;
    const ownedMessageList = ctxRole === "content" ? ownedTabListeners : ownedRuntimeListeners;

    return {
      __HARNESS_SHIM__: true,
      storage: {
        local: bus.storageLocal,
        onChanged: {
          addListener(fn) {
            bus.storageListeners.add(fn);
            ownedStorageListeners.push(fn);
          },
          removeListener(fn) {
            bus.storageListeners.delete(fn);
          },
          hasListener(fn) {
            return bus.storageListeners.has(fn);
          }
        }
      },
      runtime: {
        lastError: null,
        getManifest() {
          return {
            manifest_version: 3,
            name: "LocalForm AI (Web Harness)",
            version: "1.0.0",
            oauth2: {}
          };
        },
        onInstalled: {
          addListener(fn) {
            bus.installedListeners.add(fn);
          }
        },
        onStartup: {
          addListener(fn) {
            bus.startupListeners.add(fn);
          }
        },
        onMessage: {
          addListener(fn) {
            onMessageTarget.add(fn);
            ownedMessageList.push(fn);
          },
          removeListener(fn) {
            onMessageTarget.delete(fn);
          },
          hasListener(fn) {
            return onMessageTarget.has(fn);
          }
        },
        sendMessage(message, callback) {
          const sender =
            ctxRole === "content"
              ? { tab: { id: 1, url: window.location.href } }
              : {};
          return bus.dispatchRuntimeMessage(message, sender, callback);
        }
      },
      sidePanel: {
        async setPanelBehavior(opts) {
          bus.recordLog("chrome.sidePanel.setPanelBehavior", [opts]);
        },
        async getPanelBehavior() {
          bus.recordLog("chrome.sidePanel.getPanelBehavior", []);
          return { openPanelOnActionClick: true };
        },
        async setOptions(opts) {
          bus.recordLog("chrome.sidePanel.setOptions", [opts]);
        },
        async open(opts) {
          bus.recordLog("chrome.sidePanel.open", [opts]);
        }
      },
      action: {
        async setBadgeText(details) {
          bus.recordLog("chrome.action.setBadgeText", [details]);
        },
        async setBadgeBackgroundColor(details) {
          bus.recordLog("chrome.action.setBadgeBackgroundColor", [details]);
        }
      },
      tabs: {
        async query(queryInfo) {
          bus.recordLog("chrome.tabs.query", [queryInfo]);
          return [bus.getFixtureTabInfo()];
        },
        sendMessage(tabId, payload, options, callback) {
          if (typeof options === "function") {
            callback = options;
            options = undefined;
          }
          return bus.dispatchTabMessage(tabId, payload, options, callback);
        },
        async create(createProperties) {
          bus.recordLog("chrome.tabs.create", [createProperties]);
          return { id: 2, url: createProperties?.url || "" };
        }
      },
      scripting: {
        async executeScript(injection) {
          bus.recordLog("chrome.scripting.executeScript", [injection]);
          return [];
        }
      },
      identity: {
        async getAuthToken(details) {
          bus.recordLog("chrome.identity.getAuthToken", [details]);
          throw new Error("Google Drive auth is not available in the web harness.");
        },
        async removeCachedAuthToken(details) {
          bus.recordLog("chrome.identity.removeCachedAuthToken", [details]);
        }
      }
    };
  }

  let bus;
  if (role === "host") {
    bus = createHostBus();
    window.__LOCALFORM_HARNESS__ = bus;
  } else {
    bus = window.parent?.__LOCALFORM_HARNESS__ || createHostBus();
  }

  window.chrome = buildChromeApi(bus, role);
})();
