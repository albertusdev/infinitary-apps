# Several first mates on one computer

A person can run a second first mate on the same computer and the same account, fully apart from their own: a work first mate beside a personal one, for example.
Each keeps its own record, standing directions and knowledge, projects, accounts, devices, settings and Secrets, and listens for its paired devices on a port of its own.
The person's own first mate, the unnamed one, keeps working exactly as before: nothing of it moves or is renamed.

Internal code calls the place a first mate lives its home (`UserDataChoice`'s `home` kind); the words a person reads say "first mate", never "home".

## Choosing one

The switch `--first-mate=<name>` names one, in every build, before any command word (`readStartSwitches`, `src/main/userDataDir.ts`):

```sh
open -n -a Infinitary --args --first-mate=work            # its window
/Applications/Infinitary.app/Contents/MacOS/Infinitary --first-mate=work run      # no window
/Applications/Infinitary.app/Contents/MacOS/Infinitary --first-mate=work status
/Applications/Infinitary.app/Contents/MacOS/Infinitary --first-mate=work link
```

- A name is 1 to 32 of `a-z`, `0-9` and `-`, starting and ending with a letter or digit, since a Mac's folders ignore case and the name goes into Keychain and Bonjour names.
- A run from source also reads `INFINITARY_FIRST_MATE`; a packaged app never takes its data folder from the environment, so it reads only the switch.
- `INFINITARY_USER_DATA_DIR` and Chromium's `--user-data-dir` keep their precedence; naming a first mate beside either is refused rather than ignored.
- A name that is not one, a switch given twice, or `--first-mate` with no `=` prints the usage and exits 2.
- `work` and `start-at-boot` refuse `--first-mate` and `--connection-port` and exit 2: what they set up carries the flavor's labels and would take the person's own first mate's place ("What it sets up" below).

Every start of the app again keeps the name: a relaunch after an update or a reset, the window opened beside a run, a click on the app that reaches a run.

## Where it lives

A named first mate's folder is `<appData>/infinitary-homes/<name>`, or `<appData>/infinitary-dev-homes/<name>` for the development flavor (`FIRST_MATES_FOLDERS`, `src/shared/userDataFolders.ts`).
It sits beside the flavor's own folder, never inside it, and one listing of the parent finds every named first mate.
Its work folder, for a computer that runs work for it, is `<its folder>/work` (`workContext`, `src/main/workContext.ts`).
Its folder never takes part in the one-time move from Firstmate 3000's folders.

A run from source on a named first mate's folder counts as one on the person's own saved data: it keeps a copy of the record before it starts, as `pnpm dev` does.

## Its port

Paired devices keep `host:port`, so each first mate saves its port in `connection-port.json` (`{"port": n}`) in its own folder, written whole (`src/main/connectionPort.ts`):

1. `--connection-port=<n>` in every build, or `INFINITARY_CONNECTION_PORT` in a run from source, from 1024 to 65535, is saved when it differs from the saved port.
   The start then prints one line: a paired computer on the same network finds the first mate again by itself, over Bonjour, and any other joins again with a new link.
2. Else the saved port.
3. Else, for the unnamed first mate, `CONNECTION_PORT` (47623), saving nothing, so its folder stays as it was.
4. Else, for a named first mate, the lowest port from 47624 that no other named first mate saved and that is free now, saved at its first start.

The port reaches the core as `HostAppInfo.connectionPort`, and every listener, link address, Bonjour announcement, Tailscale target and the Linux and Windows firewall checks read it through `DevicePairing.port`, as does the `link` command's firewall line.
A run from source's loopback stand-in, `INFINITARY_CONNECTION_LOOPBACK_PORT`, still wins.

## Its name for other computers

A named first mate tells devices, Bonjour and a move its computer's name with its own after it, such as `Studio Mac (work)` (`ownComputerName`, `src/core/devices/computerName.ts`), so a computer that controls both lists them apart.
Key pinning, not the name, keeps each one safe: their device keys differ.

## Its Secrets

A named first mate keeps Secrets under names of its own (`keptNameFor`, `src/main/host/nativeSecrets.ts`): `Infinitary Secrets (work)`, `Infinitary Secret Approvals (work)` and `Infinitary Standby Secrets (work)`, or `(development, work)` in the development flavor.
The flavors' own names never change.
The reset command confirms the person for a named first mate as it does for the person's own (`freshAuthenticationFor`).

## What it sets up

Nothing outside its own folder: no run agent, LaunchAgents file, login item, Linux autostart entry or background helper for work (`commandStarter` reads it as a switched folder; `workContext` gives it no service manager).
Those labels are one per flavor, so a named first mate's would replace the person's own first mate's.

Resetting a named first mate wipes its folder and clears its own password-store items (`Infinitary Secrets (<name>)`, standby lock and approval key), so a fresh start never opens Secrets as tampered; it touches no other first mate's items and nothing else outside its folder.
Resetting the unnamed first mate keeps Chromium's cookie key, which every first mate of the app shares, while any named first mate's folder exists (`clearSafeStorage`, `src/main/reset/outside.ts`).

## Running a personal and a work first mate on one Mac

The personal first mate is the app as installed.
The work one starts beside it:

```sh
/Applications/Infinitary.app/Contents/MacOS/Infinitary --first-mate=work --connection-port=47624 run
```

The port is saved, so later starts need only `--first-mate=work`.
Each first mate holds a lock in its own folder, so both run at once, each with its window or with none.
On a workstation controlled from another Mac, one window for the personal first mate and one command with no window for the work one keeps the two easy to tell apart.

### Starting it at login

`start-at-boot` refuses a named first mate, so the person writes their own launchd agent, under a label of their own, such as `~/Library/LaunchAgents/com.example.infinitary-work.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.example.infinitary-work</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Applications/Infinitary.app/Contents/MacOS/Infinitary</string>
    <string>--first-mate=work</string>
    <string>run</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict>
</plist>
```

Then `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.example.infinitary-work.plist`.

### Joining it from the cockpit Mac

On the workstation, `Infinitary --first-mate=work link` prints a one-use link, or the work first mate's window shows one in Settings → Devices.
The cockpit Mac joins with it as it joins any first mate, and its first mates list shows `<Mac name> (work)` beside the personal one.
The personal first mate's window on the workstation can join the work one the same way.

### The command line for the crew

The `infinitary` command reads the folder `INFINITARY_DATA` names, the release's own folder by default, so it reaches the work first mate as `INFINITARY_DATA="$HOME/Library/Application Support/infinitary-homes/work" infinitary …`; the work first mate's Settings shows that line ready to copy (`InboxDoor.doorView`).
The card overlay's key is a shortcut for the whole computer, so only one window holds a given key: with both windows open, the work first mate takes another key in its own Settings → Keyboard.

### What stays shared

These belong to the computer's account, not to a first mate, and stay shared:

- `~/.claude/settings.json` and Claude Code's plugins.
- `gh`'s own sign-in and AWS profiles.
- The Tailscale hostname.
- Chromium's cookie-encryption key (the data it protects is each first mate's own).
- Personal instructions and skills from `~`, only where that first mate's switch for them is on; it is off by default and saved per first mate (`docs/personal-resources.md`).

## Not yet

- Start at boot, a login item, a run agent and the work mode for a named first mate need labels of their own.
- Words in the window saying which first mate it is need the design skill and every catalog language.
- A public help page in every shipped language.
- A Tailscale hostname per first mate, the phone's pairing over SSH, the default port shown in "Reach at another address", and moving a named first mate to another computer.

## Tests

- `src/main/firstMates.integration.test.ts` boots the person's own first mate and `work` at once under one scratch application-data folder, each at its own port, and checks that both listen, their device keys differ, a standing direction, project, account and setting written in one is absent from the other both ways, and neither folder holds anything the other wrote.
- `src/main/userDataDir.test.ts`, `src/main/connectionPort.test.ts`, `src/main/host/nativeSecrets.test.ts`, `src/core/devices/computerName.test.ts`, `src/main/reset/outside.test.ts` and `src/main/linkCommand.test.ts` hold the rules above.
