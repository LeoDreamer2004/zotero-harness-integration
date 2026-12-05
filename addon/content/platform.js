/* global Zotero, Services, ChromeUtils, IOUtils, PathUtils, Cc, Ci */
var { Subprocess } = ChromeUtils.importESModule('resource://gre/modules/Subprocess.sys.mjs');
var HarnessTimers = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');

var HarnessPlatform = class {
  constructor(plugin) { this.plugin = plugin; this.processes = new Set(); this.closed = false; }
  get home() { return Services.dirsvc.get('Home', Ci.nsIFile).path; }
  get directory() { return PathUtils.join(Zotero.DataDirectory.dir, 'harness-integration'); }
  expandPath(path) {
    if (path === '~') return this.home;
    return /^~[\\/]/.test(path) ? PathUtils.join(this.home, ...path.slice(2).split(/[\\/]/)) : path;
  }
  realPath(path) {
    try { let file = Zotero.File.pathToFile(path); if (file.isSymlink()) return file.target; } catch { /* Keep the original path. */ }
    return path;
  }
  uuid() { return Services.uuid.generateUUID().toString().slice(1, -1); }
  validUUID(value) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value || '')) throw new Error('Invalid conversation ID.');
    return value.toLowerCase();
  }
  stableUUID(name) {
    let namespace = '6ba7b8119dad11d180b400c04fd430c8';
    let prefix = Uint8Array.from(namespace.match(/../g), byte => parseInt(byte, 16));
    let suffix = new TextEncoder().encode(name), input = new Uint8Array(prefix.length + suffix.length);
    input.set(prefix); input.set(suffix, prefix.length);
    let hash = Cc['@mozilla.org/security/hash;1'].createInstance(Ci.nsICryptoHash);
    hash.init(Ci.nsICryptoHash.SHA1); hash.update(input, input.length);
    let bytes = Uint8Array.from(hash.finish(false).slice(0, 16), c => c.charCodeAt(0));
    bytes[6] = (bytes[6] & 15) | 80; bytes[8] = (bytes[8] & 63) | 128;
    let hex = [...bytes].map(v => v.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  async sleep(ms) {
    if (this.closed) throw new Error('The harness plugin is closed.');
    await new Promise(resolve => HarnessTimers.setTimeout(resolve, ms));
    if (this.closed) throw new Error('The harness plugin is closed.');
  }
  async mkdir(path) {
    await IOUtils.makeDirectory(path, { ignoreExisting: true, createAncestors: true });
    if (!Zotero.isWin) await IOUtils.setPermissions(path, 0o700);
  }
  async json(path) { return JSON.parse(await IOUtils.readUTF8(path)); }
  async writeJSON(path, value) {
    return this.writeText(path, JSON.stringify(value, null, 2) + '\n');
  }
  async writeText(path, value) {
    await this.mkdir(PathUtils.parent(path));
    let temporary = path + '.' + this.uuid() + '.tmp';
    try {
      await IOUtils.writeUTF8(temporary, value);
      if (!Zotero.isWin) await IOUtils.setPermissions(temporary, 0o600);
      await IOUtils.move(temporary, path);
    }
    finally { await IOUtils.remove(temporary, { ignoreAbsent: true }); }
  }
  async executable(pref, names, candidates = []) {
    let custom = this.expandPath((pref ? this.plugin.getPref(pref) || '' : '').trim());
    if (custom) {
      if (await IOUtils.exists(custom)) return custom;
      throw new Error(this.plugin.t('zhi-program-missing', { program: custom }));
    }
    for (let name of names) {
      if (PathUtils.isAbsolute(name) && await IOUtils.exists(name)) return name;
      try { return await Subprocess.pathSearch(name); } catch { /* Check GUI-safe paths below. */ }
    }
    for (let path of candidates) if (await IOUtils.exists(path)) return path;
    throw new Error(this.plugin.t('zhi-program-missing', { program: names[0] }));
  }
  async start(command, args, { cwd = this.directory, environment = {}, managed = true } = {}) {
    if (this.closed) throw new Error('The harness plugin is closed.');
    let path = Services.env.get('PATH') || '';
    let separator = Zotero.isWin ? ';' : ':';
    let directories = [PathUtils.parent(command)];
    try {
      let file = Zotero.File.pathToFile(command);
      if (file.isSymlink()) directories.push(PathUtils.parent(file.target));
    } catch { /* The supplied executable may already be resolved. */ }
    let proc = await Subprocess.call({ command, arguments: args, workdir: cwd, stderr: 'pipe',
      environmentAppend: true, environment: { LD_LIBRARY_PATH: null, DYLD_LIBRARY_PATH: null,
        MOZILLA_FIVE_HOME: null, ELECTRON_RUN_AS_NODE: null,
        PATH: [...directories, path].join(separator), ...environment },
    });
    if (managed) {
      this.processes.add(proc);
      proc.wait().finally(() => this.processes.delete(proc)).catch(error => Zotero.logError(error));
      if (this.closed) await proc.kill();
    }
    return proc;
  }
  async read(pipe, limit = 4_000_000, truncate = false) {
    let output = '', chunk;
    while ((chunk = await pipe.readString())) {
      output += chunk;
      if (output.length > limit) {
        if (!truncate) throw new Error('The client returned too much output.');
        output = output.slice(-limit);
      }
    }
    return output;
  }
  async run(command, args, { timeout = 150000, ...options } = {}) {
    let proc = await this.start(command, args, options), expired = false;
    let timer = HarnessTimers.setTimeout(() => { expired = true; proc.kill().catch(() => {}); }, timeout);
    try {
      await proc.stdin.close();
      let [stdout, stderr, outcome] = await Promise.all([
        this.read(proc.stdout), this.read(proc.stderr, 40000, true), proc.wait(),
      ]);
      if (expired) throw new Error('The client request timed out.');
      if (outcome.exitCode !== 0) throw new Error(stderr.trim() || stdout.trim()
        || this.plugin.t('zhi-process-error', { code: outcome.exitCode }));
      return stdout.trim();
    }
    catch (error) { await proc.kill().catch(() => {}); await proc.wait().catch(() => {}); throw error; }
    finally { HarnessTimers.clearTimeout(timer); }
  }
  async launch(command, args, options = {}) {
    // An application or terminal opened for the user outlives the plugin.
    let proc = await this.start(command, args, { ...options, managed: false });
    await proc.stdin.close();
    Promise.all([this.read(proc.stdout, 4000, true), this.read(proc.stderr, 4000, true), proc.wait()])
      .catch(error => Zotero.logError(error));
  }
  async openURI(url, environment = {}) {
    if (!/^(codex:\/\/threads\/[0-9a-f-]+|dsh:\/\/open|opencode:\/\/)$/i.test(url)) throw new Error('Unsupported client link.');
    if (Zotero.isWin) {
      let scheme = url.split(':')[0], found = {};
      let service = Cc['@mozilla.org/uriloader/external-protocol-service;1'].getService(Ci.nsIExternalProtocolService);
      let handler = service.getProtocolHandlerInfoFromOS(scheme, found);
      if (!found.value) throw new Error(this.plugin.t('zhi-handler-missing', { scheme }));
      handler.preferredAction = Ci.nsIHandlerInfo.useSystemDefault;
      handler.launchWithURI(Services.io.newURI(url), null);
    }
    else {
      let name = Zotero.isMac ? 'open' : 'xdg-open';
      let executable = await this.executable('', [name], [Zotero.isMac ? '/usr/bin/open' : '/usr/bin/xdg-open']);
      await this.run(executable, [url], { environment, timeout: 20000 });
    }
  }
  async terminal(command, folder, configured = '') {
    if (command.some(value => /[\r\n]/.test(value))) throw new Error('Invalid terminal arguments.');
    let quote = value => "'" + value.replaceAll("'", "'\"'\"'") + "'";
    if (Zotero.isWin) {
      if (command.some(value => value.includes('"'))) throw new Error('Invalid terminal arguments.');
      let script = PathUtils.join(folder, 'open-agent.cmd');
      let line = command.map(value => '"' + value.replaceAll('%', '%%') + '"').join(' ');
      await IOUtils.writeUTF8(script, '@echo off\r\nsetlocal DisableDelayedExpansion\r\nchcp 65001 >nul\r\n' + line + '\r\n');
      Zotero.File.pathToFile(script).launch();
    }
    else if (Zotero.isMac) {
      let shell = 'exec ' + command.map(quote).join(' ');
      let literal = JSON.stringify(shell);
      await this.run('/usr/bin/osascript', ['-e', `tell application "Terminal" to do script ${literal}`,
        '-e', 'tell application "Terminal" to activate']);
    }
    else {
      let candidates = configured ? [configured] : ['x-terminal-emulator', 'konsole', 'gnome-terminal', 'kgx', 'ghostty', 'kitty', 'alacritty', 'wezterm', 'xfce4-terminal', 'xterm'];
      let terminal = await this.executable('', candidates), name = PathUtils.filename(terminal);
      try { let file = Zotero.File.pathToFile(terminal); if (file.isSymlink()) name = PathUtils.filename(file.target); } catch { /* Use the supplied name. */ }
      let args = ['gnome-terminal', 'kgx', 'kitty'].includes(name) ? ['--', ...command]
        : name === 'wezterm' ? ['start', '--', ...command]
        : name === 'xfce4-terminal' ? ['--command', command.map(quote).join(' ')] : ['-e', ...command];
      await this.launch(terminal, args, { cwd: folder });
    }
  }
  shutdown() { this.closed = true; for (let proc of this.processes) proc.kill().catch(() => {}); }
};
