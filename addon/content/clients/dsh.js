/* global HarnessConversationAdapter, IOUtils, PathUtils, Services */
var HarnessDshAdapter = class extends HarnessConversationAdapter {
  get home() { return this.platform.expandPath(this.options.dsh_home || Services.env.get('DSH_HOME') || PathUtils.join(this.platform.home, '.dsh')); }
  get directory() { return PathUtils.join(this.home, 'storages', 'zotero-harness-integration-bridge'); }
  async showDesktop() {
    if (this.options.desktop_path) await this.platform.launch(this.options.desktop_path, [], { environment: { DSH_HOME: this.home } });
    else await this.platform.openURI('dsh://open', { DSH_HOME: this.home });
  }
  async status() {
    try {
      let status = await this.platform.json(PathUtils.join(this.directory, 'status.json'));
      if (status.version === 1 && Math.abs(Date.now() - status.updated) < 15000) {
        this.platform.validUUID(status.instance); return status;
      }
    } catch { /* Wait for a fresh heartbeat from Desktop. */ }
    return null;
  }
  async request(action, data) {
    let installed = PathUtils.join(this.home, 'profiles', 'desktop', 'node_modules', '@zotero-harness-integration', 'dsh-bridge');
    if (!await IOUtils.exists(installed)) throw new Error('Install the Desktop bridge from the Zotero discussion menu first.');
    let deadline = Date.now() + 35000, status = await this.status();
    if (!status) {
      await this.showDesktop();
      while (!status && Date.now() < deadline) { await this.platform.sleep(200); status = await this.status(); }
    }
    if (!status) throw new Error('DeepSeek Harness Desktop bridge is not running. Restart Desktop after installing it.');
    let id = this.platform.uuid(), file = id + '.json';
    let request = PathUtils.join(this.directory, 'requests', file), response = PathUtils.join(this.directory, 'responses', file);
    await this.platform.writeJSON(request, { id, action, instance: status.instance, expires: deadline, ...data });
    try {
      while (Date.now() < deadline) {
        if (await IOUtils.exists(response)) {
          let result = await this.platform.json(response);
          if (result.ok !== true) throw new Error(result.error || 'Desktop bridge request failed.');
          return result.value;
        }
        await this.platform.sleep(100);
      }
      throw new Error('DeepSeek Harness Desktop did not acknowledge the request. Check Desktop before creating another conversation.');
    }
    finally {
      await IOUtils.remove(request, { ignoreAbsent: true }); await IOUtils.remove(response, { ignoreAbsent: true });
    }
  }
  async createConversation(bundle, workspace) {
    let identity = this.platform.stableUUID('zotero-dsh:' + workspace);
    let result = await this.request('create', { workspace, sessionId: identity, title: bundle.title });
    return this.reference(this.platform.validUUID(result.sessionId), 'dsh://open', workspace);
  }
  async openConversation(reference) {
    this.validate(reference);
    let result = await this.request('open', { sessionId: this.platform.validUUID(reference.conversation_id) });
    if (result.opened !== true) throw new Error('Desktop did not acknowledge the conversation.');
    await this.showDesktop();
  }
  async install(job) {
    let desktop = this.platform.realPath(job.desktop_path), parent = PathUtils.parent(desktop);
    let candidates = [PathUtils.join(parent, 'resources', 'app', 'dsh'),
      PathUtils.join(PathUtils.parent(parent), 'Resources', 'app', 'dsh')];
    let runtime = null;
    for (let path of candidates) if (await IOUtils.exists(PathUtils.join(path, 'package.json'))) { runtime = path; break; }
    if (!runtime) throw new Error('The installed DeepSeek Harness Desktop runtime could not be found.');
    await this.platform.run(desktop, [PathUtils.join(job.plugin_dir, 'install.mjs'), this.home, runtime],
      { timeout: 30000, environment: { ELECTRON_RUN_AS_NODE: '1' } });
    return { installed: true };
  }
};
