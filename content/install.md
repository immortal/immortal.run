+++
title = "Install & quick start"
description = "Download, verify, and install all four binaries, validate a version 2 YAML service definition, supervise it, and control it with immortalctl."
[extra]
eyebrow = "Getting Started"
+++

Immortal runs below your host init system across Linux, FreeBSD, and macOS. You can supervise a single command immediately, or let `immortaldir` reconcile a directory of YAML definitions at boot.

## 1. Install the four executables

Release archives cover these platforms. Pick the target for your host:

| Host | Target |
|---|---|
| Linux, glibc 2.28 or later | `x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu` |
| FreeBSD 14.5 or later | `x86_64-unknown-freebsd`, `aarch64-unknown-freebsd` |
| macOS, latest release, Apple silicon (best effort) | `aarch64-apple-darwin` |

Download the archive and its checksums from [GitHub Releases](https://github.com/immortal/immortal/releases/latest). On FreeBSD, use `fetch` in place of `curl -fLO`:

```sh
version=0.25.0
target=x86_64-unknown-linux-gnu
url=https://github.com/immortal/immortal/releases/download/$version
curl -fLO "$url/immortal-$version-$target.tar.gz"
curl -fLO "$url/SHA256SUMS"
```

Verify it before unpacking. The checksum shows that the download is complete; the attestation shows that Immortal's release workflow built it, and needs a logged-in [GitHub CLI](https://cli.github.com). On macOS, use `shasum -a 256` in place of `sha256sum`:

```sh
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify "immortal-$version-$target.tar.gz" \
  --repo immortal/immortal \
  --signer-workflow immortal/immortal/.github/workflows/release.yml
```

Do not install the archive if either check fails. Otherwise unpack it:

```sh
tar -xzf "immortal-$version-$target.tar.gz"
cd "immortal-$version-$target"
```

Become root with `sudo -i`, return to that directory, and install all four executables from the same release:

```sh
install -d -m 0755 /usr/local/sbin /usr/local/bin
install -m 0755 immortal /usr/local/sbin/immortal
install -m 0755 immortaldir /usr/local/sbin/immortaldir
install -m 0755 immortallog /usr/local/sbin/immortallog
install -m 0755 immortalctl /usr/local/bin/immortalctl
```

Confirm that every executable reports the same version and source commit:

```sh
/usr/local/sbin/immortal --version
/usr/local/sbin/immortaldir --version
/usr/local/sbin/immortallog --version
/usr/local/bin/immortalctl --version
```

> Why keep `immortallog` beside `immortal`? A supervisor launches its default file adapter from its own directory unless a service defines a custom `log_adapter`.

To build from source instead, follow [INSTALL.md](https://github.com/immortal/immortal/blob/develop/INSTALL.md) in the repository. Coming from the Go release, [convert your definitions](/docs/guides/upgrading/) first.

## 2. Write and validate a service definition

Service definitions declare strict `version: 2` YAML with explicit `command` argv arrays and typed units. Create `sleep.yml`:

```yaml
---
version: 2
command: [/bin/sleep, "30"]
restart:
  policy: always
log:
  file: /tmp/sleep.log
  size: 1MiB
  keep: 5
  timestamp: true
```

Validate it without creating runtime state. Run the check on the host that will run the service, because it also confirms host state such as an existing `working_directory`:

```sh
immortal --config sleep.yml --check-config
```

An invalid definition exits `78` with the exact line and column of the error.

## 3. Supervise a service

Run in the foreground (`-f`) first to observe startup, or omit `-f` for checked double-fork daemonization:

```sh
immortal -f --config sleep.yml
```

Without `--control-dir`, `sleep.yml` derives the service name `sleep` and creates an owner-only `$HOME/.immortal` runtime root (mode `0700`).

You can also supervise a command directly without a YAML file:

```sh
immortal -n sleeper --logfile /tmp/sleeper.log -- /bin/sleep 30
```

## 4. Inspect and control

From another terminal, inspect discovered system and user supervisors:

```sh
immortalctl
```

The table is tab-separated, with one column for each [status field](/docs/commands/immortalctl/#reading-status). Pick columns with `cut`:

```sh
immortalctl | cut -f 1,2,4,5,8,10,12 | column -t
```

```text
SCOPE  SERVICE  SUPERVISOR  MAIN   STATE  UP  STARTS
user   sleep    14208       14221  ready  12  1
```

Query JSON for automation, or change the state of the service:

```sh
immortalctl --output json status sleep
immortalctl restart sleep
immortalctl stop sleep
immortalctl start sleep
immortalctl halt sleep
```

`stop` stops the supervised child while keeping its supervisor alive; `halt` stops the service, drains its logging pipeline, and exits the supervisor cleanly.

## 5. Reconcile a directory at boot

Place definitions in a root-owned, non-group-writable directory (such as `/etc/immortal` on Linux or `/usr/local/etc/immortal` on FreeBSD and macOS) and preview the startup plan first:

```sh
immortaldir --once --dry-run /etc/immortal
```

Continue to [Init-system integration](/docs/guides/init-integration/) to wire `immortaldir` into `systemd`, FreeBSD `rc.d`, or macOS `launchd`.
