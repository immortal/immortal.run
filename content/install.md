+++
title = "Install & quick start"
description = "Install all four binaries, validate a version 2 YAML service definition, supervise it, and control it with immortalctl."
[extra]
eyebrow = "Getting Started"
+++

Immortal runs below your host init system across Linux, FreeBSD, and macOS. You can supervise a single command immediately, or let `immortaldir` reconcile a directory of YAML definitions at boot.

## 1. Install the four executables

Download the release archive for your platform from [GitHub Releases](https://github.com/immortal/immortal/releases/latest) (Linux `x86_64` / `aarch64`, FreeBSD 14.5+ `x86_64` / `aarch64`, macOS Apple silicon).

Install all four binaries from the same release so `immortallog` sits beside `immortal`:

```sh
install -m 0755 immortal /usr/local/sbin/immortal
install -m 0755 immortaldir /usr/local/sbin/immortaldir
install -m 0755 immortallog /usr/local/sbin/immortallog
install -m 0755 immortalctl /usr/local/bin/immortalctl
```

Confirm every binary reports the same version and source commit:

```sh
immortal --version
immortalctl --version
immortaldir --version
immortallog --version
```

> Why keep `immortallog` beside `immortal`? A supervisor launches its default file adapter from its own directory unless a service defines a custom `log_adapter`.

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

Validate it offline without creating runtime state:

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

```text
SCOPE  SERVICE  SUPERVISOR  MAIN   STATE    READY  UPTIME  STARTS  LAST  COMMAND
user   sleep    14208       14221  running  yes    0m12s   1       -     /bin/sleep 30
```

Query JSON for automation, send signals, or stop and halt the service:

```sh
immortalctl --output json status sleep
immortalctl restart sleep
immortalctl signal usr1 sleep
immortalctl halt sleep
```

`stop` stops the supervised child while keeping its supervisor alive; `halt` stops the service, drains its logging pipeline, and exits the supervisor cleanly.

## 5. Reconcile a directory at boot

Place definitions in a root-owned, non-group-writable directory (such as `/etc/immortal` on Linux or `/usr/local/etc/immortal` on FreeBSD) and preview the startup plan first:

```sh
immortaldir --once --dry-run /etc/immortal
```

Continue to [Init-system integration](/docs/guides/init-integration/) to wire `immortaldir` into `systemd`, FreeBSD `rc.d`, or macOS `launchd`.
