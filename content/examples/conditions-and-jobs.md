+++
title = "Start conditions, jobs & hooks"
description = "Wait for network or external resources with start_condition, run retry-until-success jobs, and react to exits with post_exit."
weight = 3
[extra]
eyebrow = "Examples"
+++

Immortal separates external preconditions (`start_condition`), finite/retry-until-success jobs (`exit_when_done`), and exit cleanup (`post_exit`) into bounded, independent contracts.

## Wait for a default network route (`start_condition`)

Use `start_condition` when a service needs connectivity — such as a DHCP-assigned default route — before starting. The check runs before every generation with its own backoff and **never** consumes the service's restart limits:

```yaml
# /etc/immortal/sync-agent.yml
---
version: 2
command: [/usr/local/bin/sync-agent, --foreground]
restart:
  policy: always
start_condition:
  # `ip` on Linux; `route -n get` on FreeBSD and macOS.
  command:
    - /bin/sh
    - -c
    - ip -4 route show default 2>/dev/null | grep -q . || route -n get default > /dev/null 2>&1
  timeout_seconds: 10
  backoff:
    initial_seconds: 1
    max_seconds: 30
    multiplier: 2
    jitter_percent: 20
```

## Wait for a mounted volume or marker file

Prefer checking the exact resource the service requires — a mounted path, configuration file, or reachable socket:

```yaml
# /etc/immortal/indexer.yml
---
version: 2
command: [/usr/local/bin/indexer, --data-dir, /mnt/data]
working_directory: /srv/indexer
user: indexer
start_condition:
  command: [/usr/bin/test, -d, /mnt/data/segments]
  timeout_seconds: 5
  backoff:
    initial_seconds: 2
    max_seconds: 30
    multiplier: 2
    jitter_percent: 10
restart:
  policy: on-failure
  limits:
    burst:
      starts: 5
      window_seconds: 60
```

## Retry-until-success job (`exit_when_done: true`)

Combine `policy: on-failure`, `success_exit_codes`, `max_retries`, and `exit_when_done: true` to run a bounded task such as a schema migration or bootstrap job that retries on failure and exits the supervisor once it succeeds (or exhausts retries):

```yaml
# /etc/immortal/migrate-db.yml
---
version: 2
command: [/usr/local/bin/migrate-db, --up]
working_directory: /srv/api
user: www
requires: [database]
restart:
  policy: on-failure
  success_exit_codes: [0]
  exit_when_done: true
  limits:
    max_retries: 5
    max_elapsed_seconds: 300
  backoff:
    initial_seconds: 2
    max_seconds: 30
    multiplier: 2
    jitter_percent: 20
log:
  file: /var/log/immortal/migrate-db.log
  size: 5MiB
  keep: 5
  timestamp: true
```

## Run-once task (`policy: never`)

To execute a command a single time and exit the supervisor cleanly after draining logs:

```yaml
# /etc/immortal/warm-cache.yml
---
version: 2
command: [/usr/local/bin/warm-cache]
restart:
  policy: never
  exit_when_done: true
```

> Without `exit_when_done: true`, a supervisor whose restart policy stops restarting remains running in `Down` so you can inspect its status or trigger another run with `immortalctl once <service>`.

## Post-exit cleanup & alerting (`post_exit`)

`post_exit` runs in its own isolated process group after each generation finishes and before the supervisor publishes its next state:

```yaml
# /etc/immortal/api-with-hook.yml
---
version: 2
command: [/usr/local/bin/api, --foreground]
working_directory: /srv/api
user: www
restart:
  policy: on-failure
  backoff:
    initial_seconds: 1
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
post_exit:
  command: [/usr/local/libexec/api-post-exit]
  timeout_seconds: 15
```

Inside `/usr/local/libexec/api-post-exit`, inspect the five environment variables injected by Immortal:

```sh
#!/bin/sh
set -eu

# Remove stale temporary socket if the service crashed.
rm -f /srv/api/tmp/worker.sock

# Log non-clean exits to syslog with full generation context.
if [ "${IMMORTAL_EXIT_KIND:-}" != "exit" ] || [ "${IMMORTAL_EXIT_STATUS:-0}" != "0" ]; then
  /usr/bin/logger -t api-post-exit \
    "gen=${IMMORTAL_GENERATION:-?} kind=${IMMORTAL_EXIT_KIND:-?} status=${IMMORTAL_EXIT_STATUS:-?} start_failed=${IMMORTAL_START_FAILED:-false} readiness_failed=${IMMORTAL_READINESS_FAILED:-false}"
fi
```

A failing `post_exit` hook never overwrites the service's own exit result, and exceeding `timeout_seconds` kills and reaps the hook's process group cleanly.
