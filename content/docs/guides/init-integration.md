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

Do not remove or move a runtime root to stop services; use `immortalctl halt --all`. When the directory of a running supervisor disappears, the supervisor stops its service within seconds and exits with `75`. If only one service's directory is gone, `immortaldir` starts that service again at its next scan. If the whole root is gone, `immortaldir` exits with `75` too, and starts every enabled service again once the init system has restarted it. On macOS, create the root again first. A service you started by hand stays down.

Run the commands below as root from the unpacked release archive, after [installing the executables](/install/#1-install-the-four-executables). Put your definitions in place before starting the manager.

## Linux (systemd)

Install both units and create the definitions directory:

```sh
install -m 0644 contrib/systemd/immortaldir.service \
  contrib/systemd/immortal-halt.service /etc/systemd/system/
install -d -m 0755 /etc/immortal
systemctl daemon-reload
```

`immortaldir.service` contains:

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
TimeoutStopSec=90s
KillMode=process

[Install]
WantedBy=multi-user.target
```

`KillMode=process` is critical: restarting `immortaldir` must not terminate the supervised services in its cgroup.

Enable the manager and its companion, so that a system shutdown halts every service in order:

```sh
systemctl enable --now immortal-halt immortaldir
immortalctl status
```

Services are halted one after another, and each may use up to `--timeout` (30 seconds) plus 6 seconds for its status probe. The default `TimeoutStopSec` of 180 seconds on `immortal-halt.service` therefore covers five services that use their whole budget; raise it for more. To opt out of shutdown halting, run `systemctl mask immortal-halt.service`.

## FreeBSD (rc.d)

Install both `rc.d` scripts and create the definitions directory:

```sh
install -d -m 0755 /usr/local/etc/rc.d /usr/local/etc/immortal
install -m 0555 contrib/freebsd/immortaldir contrib/freebsd/immortal_halt \
  /usr/local/etc/rc.d/
```

Enable the manager and its companion, so that a system shutdown halts every service in order:

```sh
sysrc immortaldir_enable=YES immortal_halt_enable=YES
service immortal_halt start
service immortaldir start
immortalctl status
```

These settings show the defaults; change them only when your paths differ:

```sh
sysrc immortaldir_definitions=/usr/local/etc/immortal
sysrc immortaldir_runtime_dir=/var/run/immortal
sysrc immortaldir_supervisor=/usr/local/sbin/immortal
```

The `rc.d` script wraps `immortaldir` with FreeBSD `daemon(8)` and recreates `/var/run/immortal` (`0755`) in `start_precmd`.

FreeBSD ends the whole shutdown sequence after `rcshutdown_timeout` (90 seconds by default), which covers two services that each use their full `immortal_halt_timeout` (30 seconds) plus the 6-second probe. Raise it in `rc.conf` to fit your service count. To opt out of shutdown halting, run `sysrc immortal_halt_enable=NO`.

## macOS (launchd)

macOS is supported as best effort and is not a server target. Become root with `sudo -i`; plain `sudo` works for a single command too.

Create the directories once, because launchd has no pre-start hook, and install the LaunchDaemon. Keep the `/private/var` spelling: `/var` is a symlink on macOS, and runtime roots must be canonical:

```sh
install -d -m 0755 /private/var/db/immortal /private/var/db/immortal/run
install -d -m 0755 /usr/local/etc/immortal
install -m 0644 contrib/launchd/run.immortal.immortaldir.plist \
  /Library/LaunchDaemons/
```

`run.immortal.immortaldir.plist` contains:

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
  <key>StandardOutPath</key>
  <string>/var/log/immortaldir.out.log</string>
  <key>StandardErrorPath</key>
  <string>/var/log/immortaldir.err.log</string>
</dict>
</plist>
```

Start the manager:

```sh
launchctl bootstrap system /Library/LaunchDaemons/run.immortal.immortaldir.plist
immortalctl status
```

`AbandonProcessGroup` keeps independent service supervisors alive when `immortaldir` restarts. launchd has no counterpart to the shutdown companions, so run `immortalctl halt --all` before a shutdown when services need an ordered stop.

## Upgrade or remove

[Upgrading](/docs/guides/upgrading/#upgrade-between-releases) shows how to move to a newer release. [INSTALL.md](https://github.com/immortal/immortal/blob/develop/INSTALL.md), which is also in every release archive, lists the removal and rollback steps for each platform.

## Boot and network ordering

Use host init ordering only to ensure filesystems and basic networking exist, then rely on each service's [`start_condition`](/docs/guides/readiness-and-hooks/#pre-start-checks-start-condition) for the exact resource it needs (default route, DNS, remote port, or mounted share). Interfaces and routes can appear or change well after boot.
