var HarnessIntegration;
var HarnessReader;
var HarnessBridge;
var chromeHandle;

function install() {}

async function startup({ id, version, rootURI }) {
  let aom = Cc['@mozilla.org/addons/addon-manager-startup;1'].getService(Ci.amIAddonManagerStartup);
  chromeHandle = aom.registerChrome(Services.io.newURI(rootURI + 'manifest.json'), [
    ['content', 'zotero-harness-integration', 'content/'],
  ]);
  for (let file of ['platform.js', 'context.js', 'clients/codex.js', 'clients/dsh.js', 'clients/opencode.js', 'clients/index.js', 'bridge.js', 'reader.js', 'main.js']) {
    Services.scriptloader.loadSubScript(rootURI + 'content/' + file);
  }
  await HarnessIntegration.startup({ id, version, rootURI });
}

function onMainWindowLoad({ window }) { HarnessIntegration?.addToWindow(window); }
function onMainWindowUnload({ window }) { HarnessIntegration?.removeFromWindow(window); }
function shutdown() {
  HarnessIntegration?.shutdown();
  HarnessIntegration = undefined;
  chromeHandle?.destruct();
  chromeHandle = undefined;
}
function uninstall() {}
