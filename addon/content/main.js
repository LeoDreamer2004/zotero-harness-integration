/* global Zotero, Services, ChromeUtils, Localization, HarnessReader, HarnessBridge */
var HarnessIntegration = {
  clients: ['codex-desktop', 'codex-cli', 'dsh-desktop', 'opencode-desktop', 'opencode-cli'],
  labels: ['Codex Desktop', 'Codex CLI', 'DeepSeek Harness Desktop', 'OpenCode Desktop', 'OpenCode CLI'],
  bindings: new Set(),
  windows: new Map(),
  async startup({ id, version, rootURI }) {
    this.id = id; this.version = version; this.rootURI = rootURI;
    this.l10n = new Localization(['zotero-harness-integration.ftl'], true);
    this.css = await Zotero.File.getResourceAsync(rootURI + 'content/reader.css');
    this.bridge = new HarnessBridge(this);
    Zotero.HarnessIntegration = this;
    this.prefPaneID = await Zotero.PreferencePanes.register({ pluginID: id,
      src: rootURI + 'content/preferences.xhtml', scripts: [rootURI + 'content/preferences.js'] });
    this.readerHandler = event => {
      if (event.reader.type !== 'pdf') return;
      // Zotero rerenders its toolbar while the PDF loads. Reattach our existing
      // control so an open menu or an in-flight handoff keeps its state.
      for (let binding of this.bindings) {
        if (binding.reader === event.reader && binding.doc === event.doc) { event.append(binding.root); return; }
      }
      let binding = new HarnessReader(this, event.reader, event.doc, event.append);
      this.bindings.add(binding);
    };
    Zotero.Reader.registerEventListener('renderToolbar', this.readerHandler, id);
    if (Zotero.MenuManager) this.menuID = Zotero.MenuManager.registerMenu({
      menuID: 'zotero-harness-integration-item', pluginID: id, target: 'main/library/item',
      menus: [{ menuType: 'menuitem', l10nID: 'zhi-open-agent', icon: rootURI + 'content/icon.svg',
        onShowing: (_event, context) => context.setVisible(!!this.attachmentFor(context.items)),
        onCommand: (_event, context) => this.showFor(this.attachmentFor(context.items))
          .catch(error => Zotero.alert(null, this.t('zhi-open-agent'), String(error.message || error))),
      }],
    });
    for (let win of Zotero.getMainWindows()) this.addToWindow(win);
  },
  t(id, args) { return this.l10n.formatValueSync(id, args) || id; },
  getPref(key) { return Zotero.Prefs.get('extensions.zotero-harness-integration.' + key, true); },
  setPref(key, value) { Zotero.Prefs.set('extensions.zotero-harness-integration.' + key, value, true); },
  preferences() { Zotero.Utilities.Internal.openPreferences(this.prefPaneID); },
  attachmentFor(items = []) {
    if (items.length !== 1) return null;
    let item = items[0];
    if (item.isAttachment() && item.attachmentContentType === 'application/pdf') return item;
    if (!item.isRegularItem()) return null;
    return item.getAttachments().map(id => Zotero.Items.get(id))
      .find(attachment => attachment?.attachmentContentType === 'application/pdf') || null;
  },
  async showFor(attachment) {
    if (!attachment) return;
    let reader = await Zotero.Reader.open(attachment.id);
    await reader._initPromise;
    for (let i = 0; i < 100; i++) {
      let binding = [...this.bindings].find(b => b.reader === reader);
      if (binding) { await binding.show(); return; }
      await Zotero.Promise.delay(50);
    }
    throw new Error(this.t('zhi-reader-not-ready'));
  },
  addToWindow(win) {
    win.MozXULElement.insertFTLIfNeeded('zotero-harness-integration.ftl');
    if (Zotero.MenuManager || this.windows.has(win)) return;
    let popup = win.document.getElementById('zotero-itemmenu');
    if (!popup) return;
    let entry = win.document.createXULElement('menuitem'); entry.setAttribute('label', this.t('zhi-open-agent'));
    let showing = event => {
      if (event.target === popup) entry.hidden = !this.attachmentFor(win.ZoteroPane.getSelectedItems());
    };
    entry.addEventListener('command', () => this.showFor(this.attachmentFor(win.ZoteroPane.getSelectedItems()))
      .catch(error => Zotero.alert(null, this.t('zhi-open-agent'), String(error.message || error))));
    popup.addEventListener('popupshowing', showing); popup.append(entry);
    this.windows.set(win, () => { popup.removeEventListener('popupshowing', showing); entry.remove(); });
  },
  removeFromWindow(win) {
    this.windows.get(win)?.(); this.windows.delete(win);
    win.document.querySelector('[href="zotero-harness-integration.ftl"]')?.remove();
  },
  shutdown() {
    if (this.stopped) return;
    this.stopped = true;
    this.bridge?.shutdown();
    if (this.readerHandler) Zotero.Reader.unregisterEventListener('renderToolbar', this.readerHandler);
    for (let binding of [...this.bindings]) binding.dispose();
    if (this.menuID) Zotero.MenuManager.unregisterMenu(this.menuID);
    for (let win of Zotero.getMainWindows()) this.removeFromWindow(win);
    Zotero.PreferencePanes.unregister?.(this.prefPaneID);
    delete Zotero.HarnessIntegration;
  },
};
