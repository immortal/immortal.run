+++
title = "Readiness, conditions & hooks"
description = "Gate service starts with start_condition, signal readiness over IMMORTAL_READY_FD, and react to exits with post_exit."
weight = 3
[extra]
eyebrow = "Guide"
+++

Immortal models startup preconditions, application readiness, and exit cleanup as distinct, timeout-bounded contracts.

## Pre-start checks (`start_condition`)

Use `start_condition` when a service depends on an external resource — a default network route, a mounted volume, a reachable TCP endpoint, or a fetched secret — before starting:

```yaml
---
version: 2
command: [/usr/local/bin/worker, --foreground]
start_condition:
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

- Runs through the single-threaded process broker using the service's resolved working directory, environment, and credentials.
- Exit status `0` allows one service generation to start. Nonzero exit, signal termination, spawn failure, or timeout retries using the condition's own backoff.
- Condition retries **never** consume the service's `restart.limits` or increment its start counter.

## Explicit readiness (`notify-fd`)

By default (`readiness.mode: immediate`), a generation becomes `Ready` as soon as `execve` succeeds. For daemons that need to finish loading configuration or binding sockets before dependents start, use `notify-fd`:

```yaml
---
version: 2
command: [/usr/local/bin/api, --foreground]
readiness:
  mode: notify-fd
  timeout_seconds: 30
```

- The broker creates a `CLOEXEC` pipe before spawning, maps only the child write endpoint to fd `3`, and sets `IMMORTAL_READY_FD=3`.
- The child writes the exact 6-byte token `READY\n` before `timeout_seconds` elapses (fragmented writes are accepted).
- Invalid bytes, premature EOF, or timeout fail that generation and apply the restart policy.
- Readiness deadlines continue counting while a service is paused via `SIGSTOP`.

In `immortaldir`, services listing `requires: [api]` wait until `api` reports `Ready` before launching.

## Retry-until-success jobs

To run a task that should retry on failure and exit cleanly once it succeeds, combine `policy: on-failure` with `exit_when_done: true`:

```yaml
---
version: 2
command: [/usr/local/bin/migrate-db]
restart:
  policy: on-failure
  success_exit_codes: [0]
  exit_when_done: true
  limits:
    max_retries: 5
```

If `migrate-db` exits `0`, or exhausts `max_retries`, the supervisor drains its logging pipeline and exits cleanly with the preserved status instead of staying resident in `Down` or `Failed`.

## Post-exit hooks (`post_exit`)

`post_exit` runs after a service generation ends and before the supervisor publishes its next `Backoff`, `Down`, `Failed`, or `Exited` state:

```yaml
---
version: 2
command: [/usr/local/bin/api, --foreground]
post_exit:
  command: [/usr/local/libexec/api-cleanup]
  timeout_seconds: 30
```

The hook executes in its own isolated process group with the service's resolved environment plus five metadata variables describing the finished generation:

| Variable | Meaning |
|---|---|
| `IMMORTAL_EXIT_KIND` | `exit`, `signal`, `lifetime`, or `lifetime-failed` |
| `IMMORTAL_EXIT_STATUS` | Numeric exit code or signal number |
| `IMMORTAL_GENERATION` | Monotonic generation identifier |
| `IMMORTAL_START_FAILED` | Whether startup failed before execution |
| `IMMORTAL_READINESS_FAILED` | Whether readiness failed or timed out |

A nonzero hook exit or exec failure never rewrites the service's own result; a hook that exceeds `timeout_seconds` (or is interrupted by shutdown) has its process group killed and reaped.
