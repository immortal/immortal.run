+++
title = "Init-system integration"
description = "Run immortaldir under Linux systemd, FreeBSD rc.d, and macOS launchd with graceful host shutdown ordering."
weight = 5
[extra]
eyebrow = "Guide"
+++

Immortal does not replace PID 1. Your host init system starts `immortaldir` at boot; `immortaldir` reconciles your YAML definitions into independent service supervisors.

Because stopping or restarting `immortaldir` intentionally leaves running services untouched, Linux and FreeBSD also ship an optional **shutdown companion** that runs `immortalctl halt --all` during system shutdown while the network and filesystems are still available.

## Runtime roots by platform

| Platform | System runtime root | User runtime root |
|---|---|---|
| Linux | `/run/immortal` *(canonical; do not use `/var/run`)* | `$HOME/.immortal` |
| FreeBSD | `/var/run/immortal` | `$HOME/.immortal` |
| macOS | `/private/var/db/immortal/run` *(persistent; canonical)* | `$HOME/.immortal` |

## Linux (systemd)

Install `/etc/systemd/system/immortaldir.service`:

```ini
[Unit]
Description=Immortal service-definition reconciler
After=local-fs.target
Wants=immortal-halt.service
After=immortal-halt.service

[Service]
Type=simple
ExecStartPre=/usr/bin/install -d -m 0755 /run/immortal
ExecStart=/usr/local/sbin/immortaldir --runtime-dir /run/immortal --supervisor-binary /usr/local/sbin/immortal /etc/immortal
Restart=on-failure
RestartSec=1s
TimeoutStopSec=30s
KillMode=process

[Install]
WantedBy=multi-user.target
```

`KillMode=process` is critical: restarting `immortaldir` must not terminate the supervised services in its cgroup.

Install the companion `immortal-halt.service` (from `contrib/systemd/immortal-halt.service`) and enable both so system shutdown halts every service cleanly in order:

```sh
systemctl daemon-reload
systemctl enable --now immortal-halt.service immortaldir.service
```

Size `TimeoutStopSec` on `immortal-halt.service` for your service count (each halted service may use up to `--timeout` plus 5 seconds for its status probe). To opt out of shutdown halting, run `systemctl mask immortal-halt.service`.

## FreeBSD (rc.d)

Install `contrib/freebsd/immortaldir` as `/usr/local/etc/rc.d/immortaldir` (mode `0755`, owned by `root`) and ensure `/usr/local/etc/immortal` exists with mode `0755` or stricter:

```sh
sysrc immortaldir_enable=YES
sysrc immortaldir_definitions=/usr/local/etc/immortal
sysrc immortaldir_runtime_dir=/var/run/immortal
sysrc immortaldir_supervisor=/usr/local/sbin/immortal
service immortaldir start
service immortaldir status
```

The `rc.d` script wraps `immortaldir` with FreeBSD `daemon(8)` and recreates `/var/run/immortal` (`0755`) in `start_precmd`.

Install `contrib/freebsd/immortal_halt` as `/usr/local/etc/rc.d/immortal_halt` and enable it for graceful shutdown:

```sh
sysrc immortal_halt_enable=YES
```

Check `rcshutdown_timeout` in `rc.conf` (default 90 seconds) against your service count and `immortal_halt_timeout` (default 30 seconds per service).

## macOS (launchd)

Create canonical, root-owned, non-group-writable directories once (because `/var` is a symlink on macOS and launchd has no pre-start hook):

```sh
sudo install -d -m 0755 /private/var/db/immortal/run /usr/local/etc/immortal
```

Install `contrib/launchd/run.immortal.immortaldir.plist` into `/Library/LaunchDaemons/`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>run.immortal.immortaldir</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/sbin/immortaldir</string>
    <string>--runtime-dir</string>
    <string>/private/var/db/immortal/run</string>
    <string>--supervisor-binary</string>
    <string>/usr/local/sbin/immortal</string>
    <string>/usr/local/etc/immortal</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>1</integer>
  <key>AbandonProcessGroup</key>
  <true/>
</dict>
</plist>
```

`AbandonProcessGroup` keeps independent service supervisors alive when `immortaldir` restarts.

## Boot and network ordering

Use host init ordering only to ensure filesystems and basic networking exist, then rely on each service's [`start_condition`](/docs/guides/readiness-and-hooks/#pre-start-checks-start-condition) for the exact resource it needs (default route, DNS, remote port, or mounted share). Interfaces and routes can appear or change well after boot.
