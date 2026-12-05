/* global Zotero, Services, IOUtils, PathUtils, Ci, HarnessPlatform, HarnessContext, HarnessAdapters */
var HarnessBridge = class {
  constructor(plugin) {
    this.plugin = plugin;
    this.platform = new HarnessPlatform(plugin);
    this.context = new HarnessContext(this.platform);
    this.operations = new Map();
    this.historyPromise = null;
    this.filesPromise = null;
    this.closed = false;
  }

  get directory() { return this.platform.directory; }
  get home() { return this.platform.home; }
  paperKey(attachment) {
    let paper = attachment.parentItemID ? Zotero.Items.get(attachment.parentItemID) : attachment;
    return `${paper.libraryID}/${paper.key}`;
  }

  installFiles() {
    if (!this.filesPromise) this.filesPromise = (async () => {
      let files = [...['package.json', 'index.mjs', 'client.js', 'install.mjs'].map(n => `content/adapters/dsh/${n}`),
        ...['package.json', 'gui-experimental.cjs'].map(n => `content/adapters/opencode/${n}`)];
      await IOUtils.makeDirectory(this.directory, { ignoreExisting: true, createAncestors: true });
      for (let name of files) {
        if (this.closed) throw new Error('The harness plugin is closed.');
        let path = PathUtils.join(this.directory, ...name.split('/'));
        await IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true, createAncestors: true });
        await IOUtils.writeUTF8(path, await Zotero.File.getResourceAsync(this.plugin.rootURI + name));
      }
    })().catch(error => { this.filesPromise = null; throw error; });
    return this.filesPromise;
  }

  executable(pref, names, candidates) { return this.platform.executable(pref, names, candidates); }

  async options(client) {
    let options = { client, terminal_path: this.plugin.getPref('terminalPath') || '' };
    if (client.startsWith('codex-')) {
      let bundled = Zotero.isMac ? ['/Applications/Codex.app/Contents/Resources/codex',
        PathUtils.join(this.home, 'Applications', 'Codex.app', 'Contents', 'Resources', 'codex')] : [];
      let customDesktop = client === 'codex-desktop' && this.plugin.getPref('codexDesktopBackend');
      let pref = customDesktop ? 'codexDesktopBackend' : 'codexPath';
      options.codex_path = await this.executable(pref, [Zotero.isWin ? 'codex.exe' : 'codex'], [
        ...bundled, ...(!Zotero.isWin ? ['/usr/bin/codex', '/usr/local/bin/codex', '/opt/homebrew/bin/codex',
          PathUtils.join(this.home, '.local', 'bin', 'codex')] : [])]);
      if (client === 'codex-desktop') {
        options.codex_desktop_backend = options.codex_path;
        options.codex_desktop_home = this.platform.expandPath(this.plugin.getPref('codexDesktopHome') || '');
      }
    }
    else if (client.startsWith('opencode-')) {
      options.opencode_path = await this.executable('opencodePath', [Zotero.isWin ? 'opencode.exe' : 'opencode'],
        Zotero.isWin ? [] : ['/usr/bin/opencode', '/usr/local/bin/opencode', '/opt/homebrew/bin/opencode',
          PathUtils.join(this.home, '.opencode', 'bin', 'opencode')]);
      options.opencode_desktop_path = this.plugin.getPref('opencodeDesktopPath') || '';
    }
    else if (client === 'dsh-desktop') options.dsh_home = this.plugin.getPref('dshHome') || '';
    else throw new Error('Unsupported agent client.');
    return options;
  }

  async run(command, job, onStatus = () => {}) {
    if (this.closed) throw new Error('The harness plugin is closed.');
    await this.installFiles();
    let Factory = HarnessAdapters.get(job.client);
    if (!Factory) throw new Error('Unsupported agent client.');
    let adapter = new Factory(this.platform, job);
    if (command === 'setup-dsh' || command === 'setup-opencode') return adapter.install(job);
    if (!PathUtils.isAbsolute(job.workspace || '')) throw new Error('The workspace path must be absolute.');
    let record = PathUtils.join(job.workspace, 'conversation.json');
    if (command === 'create') {
      if (await IOUtils.exists(record)) {
        let saved = await this.platform.json(record);
        if (saved.client !== job.client) throw new Error('The workspace belongs to another client.');
        return { type: 'done', ...saved };
      }
      let { bundle, warnings } = await this.context.prepare(job, onStatus);
      onStatus('zhi-creating');
      let conversation = await adapter.createConversation(bundle, job.workspace);
      let result = { conversation, client: job.client, workspace: job.workspace,
        files: bundle.sources.length, warnings, paper: job.paper || {} };
      await this.platform.writeJSON(record, result);
      return { type: 'done', ...result };
    }
    if (command === 'open') {
      let saved = await this.platform.json(record);
      if (saved.client !== job.client || saved.conversation?.workspace !== job.workspace) {
        throw new Error('The saved conversation belongs to another client or workspace.');
      }
      onStatus('zhi-opening');
      await adapter.openConversation(saved.conversation);
      return { type: 'done', ...saved, opened: true };
    }
    throw new Error('Unknown bridge command.');
  }

  history() {
    if (!this.historyPromise) this.historyPromise = (async () => {
      let history = new Map(), root = PathUtils.join(this.directory, 'conversations');
      if (!await IOUtils.exists(root)) return history;
      for (let folder of await IOUtils.getChildren(root)) {
        let path = PathUtils.join(folder, 'conversation.json');
        if (!await IOUtils.exists(path)) continue;
        try {
          let result = JSON.parse(await IOUtils.readUTF8(path));
          if (!result.paper?.key || !this.plugin.clients.includes(result.client)
              || !result.conversation?.conversation_id || result.workspace !== folder) continue;
          let key = `${result.paper.key}/${result.client}`, modified = (await IOUtils.stat(path)).lastModified;
          if (!history.has(key) || history.get(key).modified < modified) history.set(key, { result, modified });
        }
        catch (error) { Zotero.logError(error); }
      }
      return history;
    })().catch(error => { this.historyPromise = null; throw error; });
    return this.historyPromise;
  }

  async savedFor(attachment, client) { return (await this.history()).get(`${this.paperKey(attachment)}/${client}`)?.result || null; }

  async sources(attachment, client, workspace) {
    let paper = attachment.parentItemID ? Zotero.Items.get(attachment.parentItemID) : attachment;
    let input = await attachment.getFilePathAsync();
    if (!input || !await IOUtils.exists(input)) throw new Error(this.plugin.t('zhi-file-missing'));
    let title = paper.getField('title') || attachment.attachmentFilename || 'Paper';
    let snapshot = null, webURL = paper.getField('url') || '';
    if (paper.isRegularItem()) {
      for (let id of paper.getAttachments()) {
        let item = Zotero.Items.get(id);
        if (!['text/html', 'application/xhtml+xml'].includes(item?.attachmentContentType)) continue;
        let path = await item.getFilePathAsync();
        if (path && await IOUtils.exists(path)) { snapshot = path; webURL = item.getField('url') || webURL; break; }
      }
    }
    return { input, workspace, client, title, conversation_title: this.plugin.t('zhi-conversation-title', { title }),
      pdf_origin: Zotero.URI.getItemURI(attachment), web_snapshot: snapshot, web_url: webURL,
      paper: { key: this.paperKey(attachment) },
      metadata: { title, creators: paper.getCreators(), date: paper.isRegularItem() ? paper.getField('date') : '',
        DOI: paper.isRegularItem() ? paper.getField('DOI') : '', abstract: paper.isRegularItem() ? paper.getField('abstractNote') : '',
        url: webURL, library_id: paper.libraryID, item_key: paper.key, attachment_key: attachment.key } };
  }

  async discuss(attachment, client, { fresh = false, onStatus = () => {} } = {}) {
    let key = `${this.paperKey(attachment)}/${client}`;
    if (this.operations.has(key)) throw new Error(this.plugin.t('zhi-busy'));
    let operation = (async () => {
      let options = await this.options(client);
      let saved = !fresh && await this.savedFor(attachment, client);
      if (!saved) {
        let workspace = PathUtils.join(this.directory, 'conversations', Zotero.Utilities.randomString(24));
        let job = { ...await this.sources(attachment, client, workspace), ...options };
        saved = await this.run('create', job, onStatus);
        (await this.history()).set(key, { result: saved, modified: Date.now() });
      }
      this.plugin.setPref('client', client);
      onStatus('zhi-opening');
      await this.run('open', { ...options, workspace: saved.workspace }, onStatus);
      return saved;
    })();
    this.operations.set(key, operation);
    try { return await operation; }
    finally { this.operations.delete(key); }
  }

  async setup(client, onStatus = () => {}) {
    let options = await this.options(client);
    onStatus('zhi-installing');
    let job = { ...options, plugin_dir: PathUtils.join(this.directory, 'content', 'adapters', client === 'dsh-desktop' ? 'dsh' : 'opencode') };
    if (client === 'dsh-desktop') {
      job.desktop_path = await this.executable('dshPath', [Zotero.isWin ? 'deepseek-harness.exe' : 'deepseek-harness'],
        ['/opt/dsh-desktop-linux-bin/deepseek-harness', '/usr/bin/deepseek-harness', '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness']);
    }
    return this.run(client === 'dsh-desktop' ? 'setup-dsh' : 'setup-opencode', job, onStatus);
  }

  shutdown() {
    this.closed = true;
    this.platform.shutdown();
  }
};
