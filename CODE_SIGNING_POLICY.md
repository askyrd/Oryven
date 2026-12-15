# Code signing policy

Oryven Client releases for Windows are built by GitHub Actions from the source
code in this repository, and the binaries are signed so that Windows can verify
who published them.

Free code signing provided by [SignPath.io](https://signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

## What is signed

- `Oryven Client.exe` (the launcher), and
- `Oryven-Client-Setup-x.y.z.exe` (the installer that contains it).

Only artifacts produced by the automated build of a tagged release in this
repository are submitted for signing. Nothing is signed from a developer's
machine.

## Roles

- **Author, reviewer and approver**: [Askyrd](https://github.com/askyrd), the
  project owner. Every release is a tag created by the owner.

## Privacy

The launcher talks to the Oryven relay (`oryven-client.com`) for licence checks,
friends, the in-game currency and the optional presence feature, to Microsoft
and Mojang to sign in and launch the game, and (only if enabled in Options) to
the local Discord client for Rich Presence. It does not collect anything else.
See the README for details.
