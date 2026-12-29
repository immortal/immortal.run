+++
title = "Self-daemonizing services"
description = "Supervise legacy software that cannot stay in the foreground using process_mode: descriptor-tracking and IMMORTAL_LIFETIME_FD."
weight = 6
[extra]
eyebrow = "Examples"
+++

Whenever a program offers a foreground switch (`nginx -g 'daemon off;'`, `sshd -D -e`, `redis-server --daemonize no`), use `process_mode: foreground`. For legacy software that always forks into the background, Immortal replaces fragile PID-file adoption with `process_mode: descriptor-tracking`.

## Complete descriptor-tracking definition

Descriptor tracking requires bounded `stop` and `reload` command hooks plus `lifetime_timeout_seconds`:

```yaml
# /etc/immortal/legacy-daemon.yml
---
version: 2
command: [/usr/local/sbin/legacy-daemon-wrapper]
working_directory: /var/lib/legacy
user: legacy
process_mode: descriptor-tracking
descriptor_tracking:
  stop:
    command: [/usr/local/sbin/legacy-daemonctl, stop]
    timeout_seconds: 30
  reload:
    command: [/usr/local/sbin/legacy-daemonctl, reload]
    timeout_seconds: 15
  lifetime_timeout_seconds: 30
restart:
  policy: on-failure
  backoff:
    initial_seconds: 2
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
log:
  file: /var/log/immortal/legacy-daemon.log
  size: 10MiB
  keep: 7
  timestamp: true
```

## Preserving `IMMORTAL_LIFETIME_FD=4` across fork

Before spawning, the process broker maps one end of a `CLOEXEC` socket pair to fd `4` and exports `IMMORTAL_LIFETIME_FD=4`:

- The self-daemonizing process must **keep fd `4` open** for the entire lifetime of that generation and **never write bytes** to fd `4` (writing bytes fails the generation as a protocol error).
- When the initial launcher exits, the broker reaps it while keeping the service `Ready` until EOF arrives on fd `4`.
- Closing fd `4` (explicitly or when the background daemon exits) signals end of generation.

Minimal POSIX wrapper illustrating how a self-daemonizing helper preserves the inherited lifetime descriptor across backgrounding:

```sh
#!/bin/sh
set -eu

# Verify Immortal exported the lifetime descriptor (fd 4).
: "${IMMORTAL_LIFETIME_FD:?must run under process_mode: descriptor-tracking}"

# Fork the background worker so it inherits fd 4 untouched (do not write to fd 4).
(
  # Detach stdio only; leave fd 4 open for the lifetime of the daemon.
  exec /usr/local/sbin/legacy-daemon-worker </dev/null
) &

# Launcher exits immediately; Immortal tracks the generation via fd 4 until EOF.
exit 0
```

## Operational behavior with `immortalctl`

```sh
# Validate the strict contract offline
immortal --config /etc/immortal/legacy-daemon.yml --check-config

# Reload runs descriptor_tracking.reload
immortalctl signal hup legacy-daemon

# Stop / restart / halt run descriptor_tracking.stop and wait up to lifetime_timeout_seconds for fd 4 EOF
immortalctl stop legacy-daemon
immortalctl restart legacy-daemon
immortalctl halt legacy-daemon
```

Because no numeric PID file is adopted:

- Arbitrary raw signals (other than `hup`, which runs `descriptor_tracking.reload`) and live `immortalctl exit` detach are rejected.
- If `stop` fails or times out before fd `4` closes, Immortal restores the live state instead of falsely reporting `Down`.
- If the supervisor connection is lost unexpectedly, the broker retains a pre-runtime copy of the stop command, executes it, and waits for fd `4` closure before exiting.
