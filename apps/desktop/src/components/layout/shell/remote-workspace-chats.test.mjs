import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(__dirname, "..", "..", "..");

async function read(...parts) {
  return readFile(path.join(srcDir, ...parts), "utf8");
}

test("the remote binding is persisted, so a reload does not drop chats into General", async () => {
  const state = await read(
    "components",
    "layout",
    "shell",
    "state",
    "remoteWorkspace.ts",
  );

  // This is the regression: an in-memory binding was wiped by every reload
  // (agent restart, HMR, crash recovery), so the host's conversations fell back
  // into "General".
  assert.match(state, /atomWithStorage<RemoteSshBinding \| null>/);
  assert.match(state, /miraos-remote-ssh-binding-v1/);
  assert.match(state, /workspacePath: string;/);
  assert.match(state, /sessionIds: string\[\];/);
});

test("binding identity is the host, and its chats survive disconnect", async () => {
  const hook = await read("lib", "useRemoteSshWorkspace.ts");

  // Bind on connect + on folder commit.
  assert.match(hook, /const bindHost = useCallback/);
  assert.match(hook, /profileKey: info\.profileId/);
  assert.match(hook, /bindHost\(current, remotePath\)/);

  // Disconnect drops the socket only — the binding (and its chats) stays.
  const disconnectBlock = hook.slice(
    hook.indexOf("const disconnect = useCallback"),
    hook.indexOf("const listDirectory = useCallback"),
  );
  assert.match(disconnectBlock, /setSession\(null\)/);
  assert.doesNotMatch(disconnectBlock, /setBinding\(null\)/);
});

test("a new folder starts a new tree instead of inheriting ids", async () => {
  const hook = await read("lib", "useRemoteSshWorkspace.ts");
  // Same host AND same folder keeps the chats; anything else resets them.
  assert.match(
    hook,
    /previous\?\.profileKey === info\.profileId &&\s*\n\s*previous\?\.workspacePath === remotePath\s*\n\s*\? previous\.sessionIds\s*\n\s*: \[\]/,
  );
});

test("a remote conversation cannot silently run on this machine", async () => {
  const main = await readFile(
    path.join(srcDir, "..", "electron", "main.ts"),
    "utf8",
  );
  // The socket does not survive an app restart, but the binding does. Without
  // this guard the turn would run locally while the sidebar still says
  // "remote" — the agent would edit the wrong machine.
  assert.match(main, /payload\.remote_workspace_expected === true/);
  assert.match(main, /bound to a remote host that is not connected/);

  const chatPane = await read("components", "panes", "ChatPane", "index.tsx");
  assert.match(chatPane, /remote_workspace_expected: true/);
  assert.match(chatPane, /remote_workspace_origin:/);
  assert.match(chatPane, /resolveRemoteWorkspacePath\(\{/);
});

test("General stays visible when empty and starts a local draft", async () => {
  const sidebar = await read("components", "layout", "shell", "Sidebar.tsx");
  assert.doesNotMatch(
    sidebar,
    /generalSessions\.length === 0 &&[\s\S]*scheduledSessions\.length === 0/,
  );
  assert.match(
    sidebar,
    /label=\{t\("sidebar\.general"\)\}[\s\S]*?onNewChat=\{\(\) => void startNewChat\("local"\)\}/,
  );
});

test("the SSH host action explicitly starts a remote draft", async () => {
  const sidebar = await read("components", "layout", "shell", "Sidebar.tsx");
  assert.match(sidebar, /onNewChat=\{\(\) => void startNewChat\("remote"\)\}/);
  assert.match(sidebar, /void startNewChat\("remote"\);/);
});

test("a failed history lookup still opens a safe local draft", async () => {
  const hook = await read("components", "layout", "shell", "useStartNewChat.ts");
  const lookup = hook.slice(
    hook.indexOf("if (!requestedTarget && !last)"),
    hook.indexOf("const target = requestedTarget"),
  );
  assert.match(lookup, /catch \(error\)[\s\S]*opening a local draft instead/);
  assert.doesNotMatch(lookup, /return;/);
  assert.match(hook, /mode: "draft"/);
});

test("the connect prompt aligns with the General sidebar heading", async () => {
  const section = await read(
    "components",
    "layout",
    "shell",
    "SidebarRemoteSection.tsx",
  );
  assert.match(
    section,
    /className="flex h-7 w-full items-center gap-1\.5 rounded-md px-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"/,
  );
  assert.doesNotMatch(section, /variant="outline"/);
  assert.doesNotMatch(section, /<div className="px-2">\s*<Button/);
});

test("SSH chat titles and task indicators share the general conversation row", async () => {
  const section = await read(
    "components",
    "layout",
    "shell",
    "SidebarRemoteSection.tsx",
  );

  assert.match(section, /<SidebarConversationRow/);
  // The working directory remains available in the tooltip; the visible title
  // uses the same single-line label as a local conversation.
  assert.match(section, /running=\{Boolean\(chat\.running\)\}/);
  assert.match(section, /tooltip=\{/);
  assert.doesNotMatch(section, /onClick=\{changeFolder\}[\s\S]{0,80}\{workspacePath\}/);
  const sharedRow = await read(
    "components",
    "layout",
    "shell",
    "SidebarConversationRow.tsx",
  );
  assert.match(sharedRow, /flex h-7 items-center rounded-md text-sm/);
  assert.match(sharedRow, /animate-spin text-muted-foreground/);
  assert.match(sharedRow, /group-hover\/session:opacity-0/);
});

test("the MiraApps sidebar label is removed while installed app shortcuts remain", async () => {
  const sidebar = await read("components", "layout", "shell", "Sidebar.tsx");
  assert.match(sidebar, /function SidebarInstalledAppsSection\(\)/);
  assert.doesNotMatch(sidebar, /function SidebarMiraAppsSection\(\)/);
  assert.doesNotMatch(sidebar, />\s*MiraApps\s*</);
});

test("remote conversations can be renamed and deleted like local ones", async () => {
  const section = await read(
    "components",
    "layout",
    "shell",
    "SidebarRemoteSection.tsx",
  );
  // Per-row overflow menu offering both actions.
  assert.match(section, /onRenameChat: \(chat: RemoteChatRow\) => void/);
  assert.match(section, /onDeleteChat: \(chat: RemoteChatRow\) => void/);
  assert.match(section, /onClick=\{\(\) => onRenameChat\(chat\)\}/);
  assert.match(section, /onClick=\{\(\) => onDeleteChat\(chat\)\}/);

  const sidebar = await read("components", "layout", "shell", "Sidebar.tsx");
  // Rename goes through the same IPC as a local session.
  assert.match(sidebar, /updateMainSession\(selectedWorkspaceId, target\.sessionId, \{ title \}\)/);
  // Delete uses the same route, drops the row from local state, and forgets the
  // id so it cannot reappear under the host.
  assert.match(sidebar, /deleteMainSession\(\s*selectedWorkspaceId,\s*chat\.sessionId,?\s*\)/);
  assert.match(sidebar, /setSelectedRemoteSessionIds\(\(current\) =>\s*\n\s*current\.filter\(\(id\) => id !== chat\.sessionId\)/);
});

test("SSH profile deletion is confirmation-gated and reports unsuccessful IPC", async () => {
  const dialog = await read(
    "components",
    "projects",
    "RemoteSshConnectDialog.tsx",
  );

  assert.match(dialog, /aria-label=\{`Delete connection to \$\{profile\.label\}`\}/);
  assert.match(dialog, /setPendingDelete\(profile\);/);
  assert.match(dialog, /step === "confirm-delete"/);
  assert.match(dialog, /confirmDeleteProfile\(\)/);
  assert.match(dialog, /if \(!deleted\)/);
  assert.match(dialog, /catch \(caught\)/);
  assert.match(dialog, /role="alert" className="text-sm text-destructive"/);
  assert.match(dialog, /pendingDelete\?\.id === boundProfileId/);
  assert.match(
    dialog,
    /Future messages in these chats will run on the\s+local workspace\./,
  );
  const deletionResultCheck = dialog.indexOf("if (!deleted)");
  const profileDeletedCallback = dialog.indexOf("onProfileDeleted(profile.id)");
  assert.ok(
    deletionResultCheck >= 0 && profileDeletedCallback > deletionResultCheck,
    "the renderer binding is cleared only after IPC confirms deletion",
  );
});

test("hover actions never change display, or the dropdown anchors to nothing", async () => {
  const section = await read(
    "components",
    "layout",
    "shell",
    "SidebarRemoteSection.tsx",
  );

  // The whisper: the host row used to swap `hidden` → `flex` on hover. A
  // `display: none` trigger is out of layout, so the popup measured a
  // zero-size anchor and opened in the wrong place. Actions must instead stay
  // in layout and change only opacity/show-on-hover, positioned absolutely.
  assert.doesNotMatch(
    section,
    /group-hover\/host:(hidden|flex|inline|block)/,
    "host-row actions must not toggle display on hover",
  );
  assert.match(section, /group-hover\/host:opacity-100/);
  assert.match(section, /absolute inset-y-0 right-1/);

  // Same rule for a chat row's menu: shared with the local session rows.
  assert.match(section, /absolute top-1\/2 right-1 .*group-hover\/session:opacity-100/);
  assert.doesNotMatch(section, /group-hover\/session:(hidden|flex|inline|block)/);

  // `data-[popup-open]` keeps the trigger visible while its menu is open —
  // otherwise it fades out the moment the pointer leaves the row.
  assert.match(section, /data-\[popup-open\]:opacity-100/);
});
test("session open requests use a monotonic key, never a bare Date.now", async () => {
  const state = await read(
    "components",
    "layout",
    "shell",
    "state",
    "ui.ts",
  );

  // Regression: `requestKey: Date.now()` collided for two clicks in the same
  // millisecond. ChatPane remembers consumed keys, so the second request looked
  // already-consumed and selecting another conversation silently did nothing.
  assert.match(state, /export function nextSessionOpenRequestKey\(\): number/);
  assert.match(
    state,
    /lastSessionOpenRequestKey =\s*\n\s*now > lastSessionOpenRequestKey \? now : lastSessionOpenRequestKey \+ 1;/,
  );
});

test("no caller builds an open request from a raw timestamp", async () => {
  const callers = [
    ["components", "layout", "shell", "Sidebar.tsx"],
    ["components", "layout", "shell", "useStartNewChat.ts"],
    ["components", "layout", "shell", "useReferenceFileInChat.ts"],
    ["components", "layout", "shell", "useOpenMiraAppDraftChat.ts"],
    ["components", "layout", "shell", "useOpenMiraAppClose.ts"],
    ["components", "layout", "shell", "useNotificationActivated.ts"],
  ];
  for (const parts of callers) {
    const source = await read(...parts);
    assert.doesNotMatch(
      source,
      /requestKey: Date\.now\(\)/,
      `${parts.at(-1)} must use nextSessionOpenRequestKey()`,
    );
  }
});

test("the sidebar session list asks the runtime for the summary payload", async () => {
  const main = await readFile(
    path.join(srcDir, "..", "electron", "main.ts"),
    "utf8",
  );
  // The list is up to 500 rows polled every 5s; the full payload costs three
  // queries per session (subagent run, cronjob, latest input) and none of those
  // fields render in the sidebar.
  assert.match(main, /function listWorkspaceMainSessions/);
});

test("General group header leads with its icon and reveals the chevron on hover", async () => {
  const sidebar = await read("components", "layout", "shell", "Sidebar.tsx");

  // Icon before the label, chevron AFTER it, and the chevron only appears on
  // hover (or stays visible when collapsed, where it is the only affordance).
  // Slice between the function and the next top-level declaration — the body has
  // nested braces, so a `\n}` terminator would stop too early.
  const start = sidebar.indexOf("function CollapsibleSectionLabel(");
  assert.ok(start >= 0, "CollapsibleSectionLabel must exist");
  const nextDecl = sidebar.indexOf("\nfunction ", start + 1);
  const labelFn = sidebar.slice(start, nextDecl > start ? nextDecl : start + 4000);

  const iconIndex = labelFn.indexOf("{icon}");
  const chevronIndex = labelFn.indexOf("ChevronDownFilled");
  assert.ok(iconIndex >= 0 && chevronIndex >= 0);
  assert.ok(
    iconIndex < chevronIndex,
    "the icon must render before the chevron so the label starts flush left",
  );
  assert.match(labelFn, /group-hover:opacity-100/);
  assert.match(labelFn, /collapsed \? "-rotate-90 opacity-100" :/);
});

test("stream events from another conversation never paint into the visible one", async () => {
  const chatPane = await read("components", "panes", "ChatPane", "index.tsx");

  // Regression: adoption matched on stream/input id only. A run in the
  // conversation the user just LEFT still matched, and its events painted into
  // the chat they had just opened — the "open another chat, it blinks and jumps
  // back" report.
  assert.match(
    chatPane,
    /const eventBelongsToVisibleSession =\s*\n\s*!eventSessionId \|\|\s*\n\s*!activeSessionIdForEvents \|\|\s*\n\s*eventSessionId === activeSessionIdForEvents;/,
  );
  assert.match(
    chatPane,
    /const canAdoptStream =\s*\n\s*!streamMatches && inputMatchesPending && eventBelongsToVisibleSession;/,
  );
  // And a stream that matched but belongs elsewhere is dropped, not painted.
  assert.match(chatPane, /action: "drop_foreign_session_event"/);
});

test("a bound host reconnects on startup using the saved profile", async () => {
  const hook = await read("lib", "useRemoteSshWorkspace.ts");
  const main = await readFile(
    path.join(srcDir, "..", "electron", "main.ts"),
    "utf8",
  );

  // Binding survives a restart; the socket does not. Without the reconnect every
  // send was refused until credentials were re-entered.
  assert.match(hook, /reconnectRemoteProfileOnce\(\s*\n\s*persistedProfileId,/);
  assert.match(hook, /remoteSsh\s*\.reconnect\(\{\s*profileId\s*\}\)/);
  assert.match(hook, /reconnectedProfileRef/);
  // Once per profile, not on every binding mutation (chat ids append constantly).
  assert.match(hook, /binding\?\.profileKey\]\);/);

  // Main reads the secret from the keychain and never round-trips it.
  assert.match(main, /REMOTE_SSH_CHANNELS\.reconnect/);
  assert.match(main, /readSecret\(profile\.id\)/);
  assert.match(
    main,
    /The saved password is not available\. Connect again to re-enter it\./,
  );
});
