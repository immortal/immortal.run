+++
title = "Descriptor tracking"
description = "Supervise self-daemonizing legacy software safely using IMMORTAL_LIFETIME_FD and bounded stop/reload hooks."
weight = 4
[extra]
eyebrow = "Guide"
+++

Foreground execution (`process_mode: foreground`) is always Immortal's preferred model because it preserves direct parentage and fail-closed process-group containment. Almost all modern server software supports running in the foreground:

- **nginx**: `nginx -g 'daemon off;'` (keeping `master_process` enabled)
- **OpenSSH**: `sshd -D -e`
- **Redis**: `daemonize no`

When you must supervise software that genuinely cannot stay in the foreground, Immortal provides `process_mode: descriptor-tracking` instead of unsafe numeric PID-file adoption.

## Why numeric PID adoption is rejected

Reading a PID from a file and treating that number as a supervised process breaks under real `*nix` conditions:

- A stale or overwritten PID file — or kernel PID reuse after a crash — can aim signals at an unrelated process.
- A self-daemonized process is no longer a direct child, so the supervisor cannot reliably `waitpid` or reap it.

## Configuration contract

Descriptor tracking requires bounded `stop` and `reload` hooks alongside `lifetime_timeout_seconds`:

```yaml
---
version: 2
command: [/usr/local/sbin/legacy-daemon]
process_mode: descriptor-tracking
descriptor_tracking:
  stop:
    command: [/usr/local/sbin/legacy-daemonctl, stop]
    timeout_seconds: 30
  reload:
    command: [/usr/local/sbin/legacy-daemonctl, reload]
    timeout_seconds: 30
  lifetime_timeout_seconds: 30
```

## How the lifetime descriptor works

1. Before spawning, the broker creates a `CLOEXEC` socket pair, maps only the service endpoint to descriptor `4`, and exports `IMMORTAL_LIFETIME_FD=4`.
2. The application keeps fd `4` open across its own fork and closes it only when the self-daemonized generation ends. Writing bytes to fd `4` is treated as a protocol failure (`LifetimeFailed`).
3. Once the initial launcher exits, the broker reaps it and clears its PID while keeping the logical generation `Ready` until EOF arrives on fd `4`.
4. `immortalctl stop`, `restart`, and `halt` execute `descriptor_tracking.stop` and wait up to `lifetime_timeout_seconds` for fd `4` EOF.
5. `immortalctl signal hup` executes `descriptor_tracking.reload`. Other raw signals and live `exit` detach are rejected because no arbitrary PID is adopted.
6. If a hook fails or times out without EOF, the supervisor restores the live generation state rather than pretending the service stopped. You may ask again. After a `TERM` or `INT` to the supervisor, it repeats the stop hook every 5 seconds until the service has ended.
7. If the supervisor connection is lost unexpectedly, the broker retains a pre-runtime fallback copy of the stop command, executes it, and waits for fd `4` closure before exiting.
8. While a stop or reload hook runs, every request but `status` is refused with exit status `75`.
9. The end of such a service never counts as a success, because nothing shows how it ended. Under `restart.policy: on-failure` it is started again; use `never` for one that may simply finish.
