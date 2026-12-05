/* global Zotero */
var HarnessReader = class {
  constructor(plugin, reader, doc, append) {
    this.plugin = plugin; this.reader = reader; this.doc = doc; this.disposed = false; this.busy = false;
    if (!doc.getElementById('zhi-style')) {
      let style = this.node('style'); style.id = 'zhi-style'; style.textContent = plugin.css; doc.head.append(style);
    }
    this.root = this.node('span', 'zhi-toolbar');
    this.button = this.node('button', 'zhi-launch', plugin.t('zhi-open-agent') + ' ▾');
    this.button.setAttribute('aria-haspopup', 'dialog'); this.button.setAttribute('aria-expanded', 'false');
    this.root.append(this.button); append(this.root);
    this.panel = this.node('div', 'zhi-menu'); this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog'); this.panel.setAttribute('aria-label', plugin.t('zhi-open-agent'));
    this.client = this.node('select'); this.client.setAttribute('aria-label', plugin.t('zhi-client'));
    for (let [i, value] of plugin.clients.entries()) {
      let option = this.node('option', '', plugin.labels[i]); option.value = value; this.client.append(option);
    }
    this.client.value = plugin.getPref('client') || 'codex-desktop';
    this.open = this.node('button', 'zhi-primary');
    this.fresh = this.node('button', '', plugin.t('zhi-new'));
    this.fresh.hidden = true;
    this.settings = this.node('button', 'zhi-subtle', plugin.t('zhi-settings'));
    this.install = this.node('button', 'zhi-subtle', plugin.t('zhi-install-bridge'));
    this.install.hidden = true;
    this.status = this.node('div', 'zhi-status'); this.status.setAttribute('role', 'status');
    let header = this.node('div', 'zhi-row zhi-header'); header.append(this.client, this.settings);
    let actions = this.node('div', 'zhi-row'); actions.append(this.open, this.fresh);
    this.footer = this.node('div', 'zhi-row zhi-footer'); this.footer.append(this.install);
    this.footer.hidden = true;
    this.panel.append(header, actions, this.status, this.footer); doc.body.append(this.panel);
    this.button.addEventListener('click', () => this.panel.hidden ? this.show() : this.hide());
    this.client.addEventListener('change', () => this.refresh());
    this.open.addEventListener('click', () => this.discuss(false));
    this.fresh.addEventListener('click', () => this.discuss(true));
    this.settings.addEventListener('click', () => { this.hide(); plugin.preferences(); });
    this.install.addEventListener('click', () => this.action(async () => {
      await plugin.bridge.setup(this.client.value, key => this.setStatus(plugin.t(key)));
      this.setStatus(plugin.t('zhi-installed'));
    }));
    this.outside = event => { if (!this.root.contains(event.target) && !this.panel.contains(event.target)) this.hide(); };
    this.keydown = event => { if (event.key === 'Escape' && !this.panel.hidden) { this.hide(); this.button.focus(); } };
    this.unload = () => this.dispose();
    doc.addEventListener('pointerdown', this.outside, true); doc.addEventListener('keydown', this.keydown, true);
    doc.defaultView.addEventListener('unload', this.unload, { once: true });
  }
  node(tag, className = '', text) {
    let node = this.doc.createElementNS('http://www.w3.org/1999/xhtml', tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  attachment() { return Zotero.Items.get(this.reader.itemID); }
  setStatus(text, error = false) {
    if (this.disposed) return;
    this.status.textContent = text; this.status.classList.toggle('zhi-error', error);
  }
  async refresh() {
    let client = this.client.value;
    let saved = await this.plugin.bridge.savedFor(this.attachment(), client);
    if (this.disposed || this.client.value !== client) return;
    this.open.textContent = this.plugin.t(saved ? 'zhi-reopen' : 'zhi-create-open');
    this.fresh.hidden = !saved;
    this.install.hidden = !['dsh-desktop', 'opencode-desktop'].includes(client);
    this.footer.hidden = this.install.hidden;
    this.setStatus('');
  }
  async action(call) {
    if (this.busy || this.disposed) return;
    this.busy = true;
    for (let node of [this.client, this.open, this.fresh, this.install]) node.disabled = true;
    try { await call(); }
    catch (error) { this.setStatus(this.plugin.t('zhi-error', { detail: String(error.message || error) }), true); Zotero.logError(error); }
    finally {
      this.busy = false;
      if (!this.disposed) for (let node of [this.client, this.open, this.fresh, this.install]) node.disabled = false;
    }
  }
  discuss(fresh) {
    return this.action(async () => {
      this.setStatus(this.plugin.t('zhi-preparing'));
      await this.plugin.bridge.discuss(this.attachment(), this.client.value,
        { fresh, onStatus: key => this.setStatus(this.plugin.t(key)) });
      this.hide(); await this.refresh();
    });
  }
  async show() {
    this.panel.hidden = false; this.button.setAttribute('aria-expanded', 'true');
    this.open.disabled = true;
    let rect = this.button.getBoundingClientRect();
    this.panel.style.left = `${Math.max(8, Math.min(rect.right - 276, this.doc.defaultView.innerWidth - 284))}px`;
    this.panel.style.top = `${rect.bottom + 5}px`;
    try { await this.refresh(); }
    catch (error) { this.setStatus(String(error.message || error), true); }
    finally { if (!this.disposed) this.open.disabled = this.busy; }
  }
  hide() { this.panel.hidden = true; this.button.setAttribute('aria-expanded', 'false'); }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.doc.removeEventListener('pointerdown', this.outside, true); this.doc.removeEventListener('keydown', this.keydown, true);
    this.doc.defaultView.removeEventListener('unload', this.unload);
    this.root.remove(); this.panel.remove(); this.plugin.bindings.delete(this);
  }
};
