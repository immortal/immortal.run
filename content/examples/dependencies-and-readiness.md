+++
title = "Dependencies & readiness"
description = "Order multi-service stacks with requires, signal true readiness over IMMORTAL_READY_FD, and dry-run waves with immortaldir."
weight = 2
[extra]
eyebrow = "Examples"
+++

Service names in `immortaldir` come directly from top-level `.yml` filename stems — there is no `name:` key inside a YAML file. Combining `requires` with `readiness.mode: notify-fd` ensures downstream services start only after upstream dependencies have actually bound sockets or finished warming up.

## Three-tier stack under `/etc/immortal`

Place three definitions in one owner-only definitions directory (`/etc/immortal`):

```text
/etc/immortal/
├── database.yml   -> service "database" (Wave 1)
├── api.yml        -> service "api"      (Wave 2, requires database)
└── worker.yml     -> service "worker"   (Wave 3, requires database & api)
```

### 1. Wave 1 — `database.yml` (`notify-fd`)

```yaml
# /etc/immortal/database.yml
---
version: 2
command: [/usr/local/libexec/db-launcher]
working_directory: /var/db/app
user: postgres
readiness:
  mode: notify-fd
  timeout_seconds: 30
restart:
  policy: always
  backoff:
    initial_seconds: 2
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
log:
  file: /var/log/immortal/database.log
  age: 1d
  size: 20MiB
  keep: 7
  timestamp: true
```

### 2. Wave 2 — `api.yml` (`requires: [database]`)

```yaml
# /etc/immortal/api.yml
---
version: 2
command: [/usr/local/bin/api, --foreground]
working_directory: /srv/api
user: www
requires: [database]
readiness:
  mode: notify-fd
  timeout_seconds: 20
restart:
  policy: on-failure
  limits:
    burst:
      starts: 5
      window_seconds: 60
log:
  file: /var/log/immortal/api.log
  age: 1d
  size: 20MiB
  keep: 7
  timestamp: true
```

### 3. Wave 3 — `worker.yml` (`requires: [database, api]`)

```yaml
# /etc/immortal/worker.yml
---
version: 2
command: [/usr/local/bin/worker, --queues, default]
working_directory: /srv/api
user: www
requires: [database, api]
restart:
  policy: always
  backoff:
    initial_seconds: 1
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
log:
  file: /var/log/immortal/worker.log
  age: 1d
  size: 20MiB
  keep: 7
  timestamp: true
```

## Signaling `READY\n` over `IMMORTAL_READY_FD`

When `readiness.mode: notify-fd` is set, the process broker maps a `CLOEXEC` pipe write endpoint to fd `3` and exports `IMMORTAL_READY_FD=3`. The service writes the exact 6-byte token `READY\n` before `timeout_seconds` expires.

### POSIX shell wrapper

```sh
#!/bin/sh
set -eu

# Run initialization checks or warm up before accepting traffic.
/usr/local/bin/api --preflight

# Notify immortal that this generation is Ready.
if [ -n "${IMMORTAL_READY_FD:-}" ]; then
  printf 'READY\n' >&"$IMMORTAL_READY_FD"
fi

exec /usr/local/bin/api --foreground
```

### Python application snippet

```python
import os

def signal_ready() -> None:
    fd_str = os.environ.get("IMMORTAL_READY_FD")
    if not fd_str:
        return
    fd = int(fd_str)
    os.write(fd, b"READY\n")
    os.close(fd)
```

Call `signal_ready()` immediately after your listening socket is bound and ready to accept connections. Invalid bytes, premature EOF, or exceeding `timeout_seconds` fail that generation and trigger the configured restart policy.

## Validating and dry-running the directory

`immortaldir` refuses a group- or world-writable definitions directory, so enforce explicit permissions first, validate every file, and preview the topological plan without touching runtime state:

```sh
chmod 0755 /etc/immortal
for def in /etc/immortal/*.yml; do
  immortal --config "$def" --check-config > /dev/null
done
immortaldir --once --dry-run /etc/immortal
```

Key operational guarantees:

- Standalone `immortal --config /etc/immortal/api.yml` rejects non-empty `requires` because a single supervisor does not coordinate sibling services (`--check-config` still validates the file offline). `immortaldir` queries `<runtime-dir>/database/immortal.sock` for `Ready` and strips `requires` from the launched snapshot.
- If `database.yml` is invalid, missing, or `enabled: false`, only `api` and `worker` are withheld; unrelated services in `/etc/immortal` still reconcile normally.
- `requires` gates initial starts only — once `api` is running, a later restart of `database` does not cascade-stop `api`.
