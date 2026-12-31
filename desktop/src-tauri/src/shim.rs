// JS injected at window load. Maps `window.electronAPI.*` calls to Tauri's
// invoke()/listen(), so the renderer code (which targets the Electron API)
// runs unmodified on Tauri.
//
// IMPORTANT: this string runs in the webview *before* page scripts. It must
// be self-contained (no imports), use only browser globals, and be idempotent.

pub const SHIM_JS: &str = r#"
(function () {
  if (window.__noterivShimInstalled) return;
  window.__noterivShimInstalled = true;

  // Wait for Tauri's globalTauri (loaded with `withGlobalTauri = true`).
  function ready() {
    return window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke;
  }

  function whenReady(cb) {
    if (ready()) return cb();
    var i = 0;
    var t = setInterval(function () {
      if (ready() || i++ > 200) { clearInterval(t); cb(); }
    }, 25);
  }

  whenReady(function () {
    var T = window.__TAURI__;
    var invoke = T.core.invoke;
    var listen = T.event && T.event.listen;

    // Snake-case command names (Tauri convention) are derived from the Rust
    // function names by tauri::generate_handler!. We use those names below.

    function on(channel, handler, mapPayload) {
      var unlisten = null;
      if (!listen) return function () {};
      listen(channel, function (e) {
        var data = e && e.payload;
        try { handler(mapPayload ? mapPayload(data) : data); } catch (err) { /* swallow */ }
      }).then(function (un) { unlisten = un; });
      return function () { try { unlisten && unlisten(); } catch (e) {} };
    }

    var api = {
      // ---- window
      windowMinimize: function () { return invoke("window_minimize"); },
      windowMaximize: function () { return invoke("window_maximize"); },
      windowToggleFullscreen: function () { return invoke("window_toggle_fullscreen"); },
      windowClose: function () { return invoke("window_close"); },
      // Closing this window waits for cb (issue 79): it hears the request,
      // and calls windowCloseNow when the window may close.
      // The window waits only while the page is listening: it is guarded once
      // the listener is in place, and unguarded when the listener goes.
      onWindowCloseRequested: function (cb) {
        var w = T.window && T.window.getCurrentWindow && T.window.getCurrentWindow();
        var label = w && w.label;
        if (!label || !listen) return function () {};
        var unlisten = null;
        var stopped = false;
        var guarded = false;
        listen("window:close-requested", function (e) {
          if (e && e.payload === label) { try { cb(); } catch (err) {} }
        }).then(function (un) {
          unlisten = un;
          if (stopped) { try { un(); } catch (e) {} return; }
          guarded = true;
          invoke("window_guard_close", { on: true }).catch(function () {});
        });
        return function () {
          stopped = true;
          if (guarded) invoke("window_guard_close", { on: false }).catch(function () {});
          try { unlisten && unlisten(); } catch (e) {}
        };
      },
      windowCloseNow: function () { return invoke("window_close_now"); },
      openPopout: function (path) { return invoke("window_open_popout", { path: path }); },
      // ---- requests from a command line, a second launch or a noteriv:// link
      takeAppRequests: function () { return invoke("app_take_requests"); },
      onAppRequest: function (cb) { return on("app:request", cb); },
      windowIsMaximized: function () { return invoke("window_is_maximized"); },
      windowSetTitle: function (title) { return invoke("window_set_title", { title: title }); },
      getPlatform: function () { return invoke("window_platform"); },
      // ---- the desktop's light or dark setting, where the web view cannot tell (Linux)
      getSystemColorScheme: function () { return invoke("system_color_scheme"); },
      onSystemColorScheme: function (cb) {
        var unlisten = null;
        var stopped = false;
        if (!listen) return function () {};
        listen("system:color-scheme", function (e) {
          try { cb(e && e.payload); } catch (err) {}
        }).then(function (un) {
          unlisten = un;
          if (stopped) { try { un(); } catch (e) {} return; }
          // Listening starts a moment after it is asked for. An answer that
          // came in before that was not heard, so ask for it now.
          invoke("system_color_scheme").then(function (v) {
            if (!stopped) { try { cb(v); } catch (err) {} }
          }, function () {});
        });
        return function () { stopped = true; try { unlisten && unlisten(); } catch (e) {} };
      },

      // ---- workspace
      loadWorkspace: function (vaultPath) { return invoke("workspace_load", { vaultPath: vaultPath }); },
      saveWorkspace: function (vaultPath, state) { return invoke("workspace_save", { args: { vaultPath: vaultPath, state: state } }); },

      // ---- file dialogs
      openFile: function () { return invoke("dialog_open_file"); },
      openFolder: function () { return invoke("dialog_open_folder"); },
      saveFileDialog: function (defaultPath) { return invoke("dialog_save_file", { args: { defaultPath: defaultPath } }); },
      showOpenDialog: function (options) { return invoke("dialog_show_open", { options: options || {} }); },
      saveHtmlDialog: function (defaultPath) { return invoke("dialog_save_html", { args: { defaultPath: defaultPath } }); },
      saveZipDialog: function (fileName) { return invoke("dialog_save_zip", { args: { defaultPath: fileName } }); },

      // ---- file system
      readFile: function (filePath) { return invoke("fs_read_file", { filePath: filePath }); },
      readTextFile: function (filePath) { return invoke("fs_read_text_file", { filePath: filePath }); },
      readBinaryFile: function (filePath) { return invoke("fs_read_binary_file", { filePath: filePath }); },
      readBinaryChunk: function (filePath, offset, length) { return invoke("fs_read_binary_chunk", { filePath: filePath, offset: offset, length: length }); },
      listVaultFonts: function (vaultPath) { return invoke("fonts_list", { vaultPath: vaultPath }); },
      readVaultFont: function (vaultPath, file) { return invoke("fonts_read", { vaultPath: vaultPath, file: file }); },
      openVaultFonts: function (vaultPath) { return invoke("fonts_open_folder", { vaultPath: vaultPath }); },
      writeFile: function (filePath, content) { return invoke("fs_write_file", { args: { filePath: filePath, content: content } }); },
      writeFileGuarded: function (filePath, content, baseHash) { return invoke("fs_write_file_guarded", { args: { filePath: filePath, content: content, baseHash: baseHash } }); },
      exportZip: function (vaultPath, sourcePath, destPath) { return invoke("fs_export_zip", { args: { vaultPath: vaultPath, sourcePath: sourcePath, destPath: destPath } }); },
      readDir: function (dirPath) { return invoke("fs_read_dir", { dirPath: dirPath }); },
      createFile: function (filePath) { return invoke("fs_create_file", { filePath: filePath }); },
      deleteFile: function (filePath) { return invoke("fs_delete_file", { filePath: filePath }); },
      deleteDir: function (dirPath) { return invoke("fs_delete_dir", { dirPath: dirPath }); },
      renameUpdatingLinks: function (vaultPath, oldPath, newPath, open) {
        return invoke("fs_rename_update_links", { args: { vaultPath: vaultPath, oldPath: oldPath, newPath: newPath, open: open || [] } });
      },
      rename: function (oldPath, newPath) { return invoke("fs_rename", { args: { oldPath: oldPath, newPath: newPath } }); },
      createDir: function (dirPath) { return invoke("fs_create_dir", { dirPath: dirPath }); },
      copyFile: function (src, dest) { return invoke("fs_copy_file", { args: { src: src, dest: dest } }); },
      writeBinaryFile: function (filePath, b64) { return invoke("fs_write_binary_file", { args: { filePath: filePath, base64: b64 } }); },
      appendBinaryFile: function (filePath, b64) { return invoke("fs_append_binary_file", { args: { filePath: filePath, base64: b64 } }); },
      applyKnowledgeChange: function (change) { return invoke("fs_apply_knowledge_change", { args: change }); },
      listKnowledgeFiles: function (dirPath) { return invoke("fs_list_knowledge_files", { dir: dirPath }); },

      // ---- vault
      getConfig: function () { return invoke("vault_get_config"); },
      isSetupComplete: function () { return invoke("vault_is_setup_complete"); },
      getVaults: function () { return invoke("vault_get_all"); },
      getActiveVault: function () { return invoke("vault_get_active"); },
      createVault: function (data) { return invoke("vault_create", { data: data }); },
      homeFolder: function () { return invoke("vault_home_folder"); },
      vaultSavedName: function (folder) { return invoke("vault_saved_name", { folder: folder }); },
      vaultMenuEntry: function () { return invoke("vault_menu_entry"); },
      showTrayIcon: function (shown) { return invoke("tray_show", { shown: shown }); },
      keepVaultName: function (id) { return invoke("vault_keep_name", { id: id }); },
      updateVault: function (id, updates) { return invoke("vault_update", { args: { id: id, updates: updates } }); },
      deleteVault: function (id, force) { return invoke("vault_delete", { id: id, force: force === true }); },
      setActiveVault: function (id) { return invoke("vault_set_active", { id: id }); },

      // ---- auth
      authSaveToken: function (vaultId, token, username) { return invoke("auth_save_token", { args: { vaultId: vaultId, token: token, username: username } }); },
      authHasToken: function (vaultId) { return invoke("auth_has_token", { vaultId: vaultId }); },
      authRemoveToken: function (vaultId) { return invoke("auth_remove_token", { vaultId: vaultId }); },
      authValidateToken: function (token) { return invoke("auth_validate_token", { token: token }); },
      authListRepos: function (token, page) { return invoke("auth_list_repos", { args: { token: token, page: page } }); },
      authCreateRepo: function (token, name, isPrivate, description) {
        return invoke("auth_create_repo", { args: { token: token, name: name, isPrivate: isPrivate, description: description } });
      },
      authOpenTokenPage: function () { return invoke("auth_open_token_page"); },
      authGetUser: function (vaultId) { return invoke("auth_get_user", { vaultId: vaultId }); },

      // ---- git
      gitIsInstalled: function () { return invoke("git_is_installed"); },
      gitIsRepo: function (dir) { return invoke("git_is_repo", { dir: dir }); },
      gitInit: function (dir) { return invoke("git_init", { dir: dir }); },
      gitSetRemote: function (dir, url) { return invoke("git_set_remote", { args: { dir: dir, url: url } }); },
      gitStatus: function (dir) { return invoke("git_status", { dir: dir }); },
      gitSync: function (dir, message, vaultId) { return invoke("git_sync", { args: { dir: dir, message: message, vaultId: vaultId } }); },
      gitPull: function (dir, vaultId) { return invoke("git_pull", { args: { dir: dir, vaultId: vaultId } }); },
      gitFetch: function (dir, vaultId) { return invoke("git_fetch", { args: { dir: dir, vaultId: vaultId } }); },
      gitLog: function (dir, count) { return invoke("git_log", { args: { dir: dir, count: count } }); },
      gitClone: function (url, dir, vaultId) { return invoke("git_clone", { args: { url: url, dir: dir, vaultId: vaultId } }); },
      gitFileLog: function (dir, filePath) { return invoke("git_file_log", { args: { dir: dir, filePath: filePath } }); },
      gitShowFile: function (dir, filePath, hash, blob) { return invoke("git_show_file", { args: { dir: dir, filePath: filePath, hash: hash, blob: blob } }); },

      // ---- settings
      loadSettings: function () { return invoke("settings_load"); },
      saveSettings: function (settings) { return invoke("settings_save", { settings: settings }); },

      // ---- shell
      aiKeyState: function (provider, account) { return invoke("ai_key_state", { provider: provider, account: account }); },
      aiSaveKey: function (provider, account, key) { return invoke("ai_save_key", { provider: provider, account: account, key: key }); },
      aiForgetKey: function (provider, account) { return invoke("ai_forget_key", { provider: provider, account: account }); },
      aiModels: function (provider, account) { return invoke("ai_models", { provider: provider, account: account }); },
      aiChat: function (question, onText) {
        var unlisten = null;
        var stop = function () { try { unlisten && unlisten(); } catch (e) {} };
        return listen("ai:text", function (e) {
          if (e.payload && e.payload.id === question.id) onText(e.payload.text);
        }).then(function (un) {
          unlisten = un;
          return invoke("ai_chat", { question: question });
        }).then(function (answer) { stop(); return answer; }, function (error) { stop(); throw error; });
      },
      aiStop: function (id) { return invoke("ai_stop", { id: id }); },
      openExternal: function (url) { return invoke("shell_open_external", { url: url }); },
      openPath: function (filePath) { return invoke("shell_open_path", { filePath: filePath }); },
      revealPath: function (path) { return invoke("shell_reveal_path", { path: path }); },

      // ---- vault watcher
      onVaultChanged: function (cb) { return on("vault:changed", cb); },

      // ---- what is on the clipboard, for a paste that reached the page
      // empty (WebKitGTK 2.50). Answered only right after the paste keys were
      // pressed in this window, once: see src/clipboard.rs.
      takeClipboardPaste: function () { return invoke("clipboard_take_paste"); },
      takeMenuPaste: function () { return invoke("clipboard_take_menu_paste"); },
      setInterfaceZoom: function (percent) { return invoke("window_set_zoom", { percent: percent }); },

      // ---- files dragged onto this window from outside the app
      // On Linux and macOS the app takes these drops itself, so the page
      // gets no "drop" event for them. `x` and `y` are as the platform
      // gives them: see `dropPoint` in src/lib/image-insert.ts. On Windows
      // nothing is reported here: the page gets the "drop" event itself
      // (src/lib/outside-drops.ts).
      onFileDrag: function (cb) {
        var unlisten = null;
        var stopped = false;
        try {
          var webview = T.webview && T.webview.getCurrentWebview && T.webview.getCurrentWebview();
          if (!webview || !webview.onDragDropEvent) return function () {};
          webview.onDragDropEvent(function (e) {
            var p = (e && e.payload) || {};
            var at = p.position || {};
            try { cb({ type: p.type, paths: p.paths || [], x: at.x || 0, y: at.y || 0 }); } catch (err) { /* swallow */ }
          }).then(function (un) { if (stopped) { un(); } else { unlisten = un; } });
        } catch (err) { /* swallow */ }
        return function () { stopped = true; try { unlisten && unlisten(); } catch (e) {} };
      },

      // ---- clipper
      clipperGetPort: function () { return invoke("clipper_get_port"); },
      clipperSetEnabled: function (enabled) { return invoke("clipper_set_enabled", { enabled: enabled }); },
      onClipperClipped: function (cb) { return on("clipper:clipped", cb); },

      // ---- web reader
      webFetchPage: function (url) { return invoke("web_fetch_page", { url: url }); },
      webFetchImage: function (url) { return invoke("web_fetch_image", { url: url }); },

      // ---- updater
      updaterCheck: function () { return invoke("updater_check"); },
      updaterDownload: function () { return invoke("updater_download"); },
      updaterInstall: function () { return invoke("updater_install"); },
      updaterGetVersion: function () { return invoke("updater_get_version"); },
      updaterIsManaged: function () { return invoke("updater_is_managed"); },
      onUpdaterUpdateAvailable: function (cb) { return on("updater:update-available", cb); },
      onUpdaterUpdateNotAvailable: function (cb) { return on("updater:update-not-available", function () { return undefined; }); },
      onUpdaterDownloadProgress: function (cb) { return on("updater:download-progress", cb); },
      onUpdaterUpdateDownloaded: function (cb) { return on("updater:update-downloaded", cb); },
      onUpdaterError: function (cb) { return on("updater:error", cb); },

      // ---- sync providers
      syncProviderSync: function (vaultPath, providerType, config) {
        return invoke("sync_run", { args: { vaultPath: vaultPath, providerType: providerType, config: config } });
      },
      selfHostInfo: function (id) { return invoke("selfhost_info", { id: id }); },
      selfHostGenerate: function (device) { return invoke("selfhost_generate", { device: device }); },
      selfHostLink: function (args) { return invoke("selfhost_link", { args: args }); },
      selfHostDisconnect: function (id) { return invoke("selfhost_disconnect", { id: id }); },
      selfHostReveal: function (id) { return invoke("selfhost_reveal", { id: id }); },
      selfHostHistory: function (id, before) { return invoke("selfhost_history", { id: id, before: before || null }); },
      selfHostRestore: function (id, revision) { return invoke("selfhost_restore", { id: id, revision: revision }); },
      syncProviderTest: function (providerType, config, vaultPath) {
        return invoke("sync_test", { args: { providerType: providerType, config: config, vaultPath: vaultPath || null } });
      },
      s3KeyState: function (vaultId) { return invoke("s3_key_state", { vaultId: vaultId }); },
      s3SaveKey: function (vaultId, key) { return invoke("s3_save_key", { vaultId: vaultId, key: key }); },
      s3ForgetKey: function (vaultId) { return invoke("s3_forget_key", { vaultId: vaultId }); },

      // ---- search/listing
      searchInFiles: function (dir, query) { return invoke("fs_search_in_files", { args: { dir: dir, query: query } }); },
      listAllFiles: function (dir) { return invoke("fs_list_all_files", { dir: dir }); },
      vaultIndex: function (dir) { return invoke("fs_vault_index", { dir: dir }); },
      htmlHeads: function (dir) { return invoke("fs_html_heads", { dir: dir }); },
      listVaultFiles: function (dir) { return invoke("fs_list_vault_files", { dir: dir }); },
      listVaultFolders: function (dir) { return invoke("fs_list_vault_folders", { dir: dir }); },
      trashSystem: function (path) { return invoke("fs_trash_system", { path: path }); },
      importNotes: function (args) { return invoke("fs_import_notes", { args: args }); },
      searchVault: function (dir, query, options) {
        var o = options || {};
        return invoke("fs_search_vault", { args: { dir: dir, query: query, caseSensitive: !!o.caseSensitive, sort: o.sort || "nameAsc", exclude: o.exclude || [] } });
      },
      getFileStats: function (dir) { return invoke("fs_get_file_stats", { dir: dir }); },

      // ---- menu events
      onMenuSave: function (cb) { return on("menu:save", function () { return undefined; }); },
      onMenuSaveAs: function (cb) { return on("menu:save-as", function () { return undefined; }); },
      onMenuNewFile: function (cb) { return on("menu:new-file", function () { return undefined; }); },
      onMenuOpenFile: function (cb) { return on("menu:open-file", function () { return undefined; }); },
      onMenuOpenFolder: function (cb) { return on("menu:open-folder", function () { return undefined; }); },
      onMenuSettings: function (cb) { return on("menu:settings", function () { return undefined; }); },
    };

    // The original menu listeners ignore payload; rewire them to pass the user
    // callback directly instead of the noop above.
    function rebindMenu(name, channel) {
      api[name] = function (cb) {
        var unlisten = null;
        listen(channel, function () { try { cb(); } catch (e) {} }).then(function (un) { unlisten = un; });
        return function () { try { unlisten && unlisten(); } catch (e) {} };
      };
    }
    rebindMenu("onMenuSave", "menu:save");
    rebindMenu("onMenuSaveAs", "menu:save-as");
    rebindMenu("onMenuNewFile", "menu:new-file");
    rebindMenu("onMenuOpenFile", "menu:open-file");
    rebindMenu("onMenuOpenFolder", "menu:open-folder");
    rebindMenu("onMenuSettings", "menu:settings");

    Object.defineProperty(window, "electronAPI", { value: api, writable: false, configurable: false });

    // ---- Window drag region polyfill --------------------------------------
    // WebKitGTK doesn't honor Chrome's `-webkit-app-region: drag` and won't
    // even expose it via getComputedStyle, so detect the renderer's known
    // titlebar classes directly.
    var INTERACTIVE = /^(?:BUTTON|INPUT|TEXTAREA|SELECT|A|LABEL|SUMMARY)$/;
    // Only the top row of the titlebar is a drag region. The `.titlebar`
    // wrapper also contains the `.tab-bar` row, which must remain clickable
    // and HTML5-draggable for tab selection / reordering.
    var DRAG_CLASSES = ["drag-region", "titlebar-controls"];
    var NO_DRAG_CLASSES = [
      "no-drag",
      "titlebar-section", "titlebar-btn",
      "tab-bar", "tab", "tab-close", "tab-new", "tab-pinned", "tab-label",
      "view-toggle", "view-toggle-btn",
      "mac-controls", "mac-dot", "win-controls", "win-btn"
    ];

    function classListHasAny(cl, list) {
      if (!cl) return false;
      for (var i = 0; i < list.length; i++) if (cl.contains(list[i])) return true;
      return false;
    }

    function inDragRegion(target) {
      // Walk up. Stop at any no-drag / interactive ancestor before any drag ancestor.
      for (var cur = target; cur && cur.nodeType === 1; cur = cur.parentElement) {
        if (INTERACTIVE.test(cur.tagName)) return false;
        if (cur.hasAttribute && cur.hasAttribute("data-tauri-drag-region")) {
          if (cur.getAttribute("data-tauri-drag-region") === "false") return false;
          return true;
        }
        if (classListHasAny(cur.classList, NO_DRAG_CLASSES)) return false;
        if (classListHasAny(cur.classList, DRAG_CLASSES)) return true;
      }
      return false;
    }

    document.addEventListener("mousedown", function (e) {
      if (e.button !== 0) return;
      // Resize handler claims first via capture below; if it fired, e.defaultPrevented.
      if (e.defaultPrevented) return;
      if (!inDragRegion(e.target)) return;
      try {
        e.preventDefault();
        invoke("plugin:window|start_dragging");
      } catch (err) { /* swallow */ }
    }, false);

    document.addEventListener("dblclick", function (e) {
      if (e.button !== 0) return;
      if (!inDragRegion(e.target)) return;
      try { invoke("window_maximize"); } catch (err) {}
    }, false);

    // ---- Resize hot zones --------------------------------------------------
    // decorations:false on Linux removes all window edges. Add 6px hot zones
    // along each edge that change the cursor and trigger Tauri's resize drag.
    var EDGE = 6;

    function edgeFor(x, y) {
      var w = window.innerWidth, h = window.innerHeight;
      var top = y < EDGE, bot = y > h - EDGE, left = x < EDGE, right = x > w - EDGE;
      if (top && left) return "NorthWest";
      if (top && right) return "NorthEast";
      if (bot && left) return "SouthWest";
      if (bot && right) return "SouthEast";
      if (top) return "North";
      if (bot) return "South";
      if (left) return "West";
      if (right) return "East";
      return null;
    }

    var CURSOR_BY_EDGE = {
      NorthWest: "nwse-resize", SouthEast: "nwse-resize",
      NorthEast: "nesw-resize", SouthWest: "nesw-resize",
      North: "ns-resize", South: "ns-resize",
      East: "ew-resize", West: "ew-resize",
    };

    document.addEventListener("mousemove", function (e) {
      var edge = edgeFor(e.clientX, e.clientY);
      if (edge) {
        document.body.style.cursor = CURSOR_BY_EDGE[edge];
      } else if (document.body.style.cursor && CURSOR_BY_EDGE[document.body.style.cursor]) {
        // only clear if we set it
        document.body.style.cursor = "";
      } else if (
        document.body.style.cursor === "ns-resize" ||
        document.body.style.cursor === "ew-resize" ||
        document.body.style.cursor === "nwse-resize" ||
        document.body.style.cursor === "nesw-resize"
      ) {
        document.body.style.cursor = "";
      }
    }, true);

    document.addEventListener("mousedown", function (e) {
      if (e.button !== 0) return;
      var edge = edgeFor(e.clientX, e.clientY);
      if (!edge) return;
      try {
        e.preventDefault();
        e.stopPropagation();
        invoke("plugin:window|start_resize_dragging", { value: edge });
      } catch (err) { /* swallow */ }
    }, true); // capture: claim resize before drag handler
  });
})();
"#;
