# DeepSeek Harness Desktop companion

This package is bundled with the Zotero XPI. Select **DeepSeek Harness Desktop** in the discussion dialog, click **Install bridge**, then reopen Harness Desktop. The installer backs up the Desktop profile before adding this local package. It preserves other profile entries and does not modify the installed desktop application.

The Host plugin uses `sessionController.create` and `rename`; the client plugin uses `uiWorkspace.openSession` and acknowledges navigation through authenticated owner-only Fetch routes. The file queue under `$DSH_HOME/storages/zotero-harness-integration-bridge` has no network listener. Directory mode is 0700 and request/response mode is 0600. A fresh process heartbeat and per-instance request IDs prevent delivery to stale Desktop instances.

Only conversation creation and opening registered conversations are supported. PDF text is not extracted, model requests are not started, credentials are not read, and Session logs are not edited. Context paths live in the reading workspace's `AGENTS.md`, which Harness reads through its normal instruction provider. Existing different instructions are never overwritten.

Tested with the installed Linux Desktop `0.2.2-alpha.2`. No Harness TUI adapter is included. Remove the profile entry `zotero-harness-integration-bridge` and package `@zotero-harness-integration/dsh-bridge` before deleting or moving the plugin data directory. Installer backups are stored in the Desktop profile's `zotero-bridge-backups` directory.
