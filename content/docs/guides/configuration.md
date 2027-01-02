+++
title = "Configuration (version 2)"
description = "Complete version 2 YAML service definition schema, typing rules, defaults, and path resolution."
weight = 1
[extra]
eyebrow = "Guide"
+++

Immortal accepts one strict configuration schema: `version: 2`. The version marker is mandatory, unknown fields fail validation, commands are explicit argv arrays, durations state their unit, and every nested policy is typed.

## Complete schema example

Every section below except `version` and `command` is optional. A hook or condition needs its own `timeout_seconds`:

```yaml
---
version: 2
enabled: true
command: [/usr/local/bin/api, --foreground]
working_directory: /srv/api
environment:
  APP_ENV: production
  BUILD: "0010"
environment_mode: inherit # inherit | clear
user: www
start_delay_seconds: 0

restart:
  policy: on-failure       # always | on-failure | never
  success_exit_codes: [0]
  exit_when_done: false
  limits:
    max_retries: null      # restarts after the initial start
    max_elapsed_seconds: null
    burst:                 # null disables the rolling limit
      starts: 5
      window_seconds: 60
  backoff:
    initial_seconds: 1
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
    reset_after_seconds: 60

readiness:
  mode: immediate          # immediate | notify-fd
  timeout_seconds: 30
requires: [database]
start_condition:
  command: [/usr/bin/test, -e, /var/run/network-ready]
  timeout_seconds: 10
  backoff:
    initial_seconds: 1
    max_seconds: 30
    multiplier: 2
    jitter_percent: 20
post_exit:
  command: [/usr/local/libexec/api-cleanup]
  timeout_seconds: 30

log:
  stdout:
    file: /var/log/api/api.log
    age: 1d
    keep: 7
    size: 10MiB
    timestamp: true
  stderr:
    file: /var/log/api/api.err
    age: 1d
    keep: 7
    size: 10MiB
    timestamp: true
logger: [/usr/bin/logger, -t, api]
log_adapter: /usr/local/libexec/custom-immortallog
logger_restart:
  max_retries: null
  backoff:
    initial_seconds: 1
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
    reset_after_seconds: 60

pid_files:
  supervisor: /var/run/api.supervisor.pid
  main: /var/run/api.pid
process_mode: foreground   # foreground | descriptor-tracking
```

Validate any definition and print its canonical form without touching live state:

```sh
immortal --config api.yml --check-config
```

## Typing and quoting rules

- **Typed fields must not be quoted**: Write `start_delay_seconds: 5` and `enabled: true` without quotes. Quoted values like `"5"` or `"true"` are strings and are rejected with the line and column of the error.
- **Environment values are text**: Values in `environment` reach the service exactly as they are written, quoted or not: `NO`, `010`, and `1.0` stay that. Write an empty value as `''`; `null` and nested structures are rejected.
- **`environment` vs `env`**: `environment` is canonical. `env` is accepted as an input alias, but a file cannot specify both and `--check-config` always outputs `environment`.
- **No implicit shell parsing**: `command`, `logger`, `start_condition.command`, and `post_exit.command` are argv arrays. Add `[/bin/sh, -c, "..."]` explicitly only when shell evaluation is intentional.

## Path resolution and environment modes

All paths are resolved before daemonization:

- `working_directory`, `pid_files`, `log` file paths, and hook/logger executables containing `/` resolve relative to the definition file's directory.
- A `command` executable containing `/` resolves relative to the resolved `working_directory`.
- Bare executable names (without `/`) remain unresolved for standard `PATH` lookup during execution.
- `environment_mode: inherit` layers configured `environment` overrides over the supervisor's environment; `environment_mode: clear` starts from an empty environment containing only configured keys.

## Service names and requires dependencies

There is no `name:` key inside a `version: 2` YAML document. A service's identity is derived directly from its `.yml` filename stem:

- `/etc/immortal/database.yml` defines service **`database`**.
- `/etc/immortal/api.yml` defines service **`api`**, which can declare `requires: [database]`.

Names must be 1–255 ASCII characters from `[A-Za-z0-9_.-]` and may not start with `.`. Every entry in `requires` is validated as a unique, safe service name.

How `requires` is enforced at runtime:

- **Owned by `immortaldir`, not standalone `immortal`**: Running `immortal --config api.yml` directly when `requires` is non-empty is rejected because a single `immortal` process supervises only one child and does not coordinate sibling services (`--check-config` still validates the file offline). Before `immortaldir` launches `api`, it clears `requires` in the normalized launch snapshot written under `<runtime-dir>/.definitions/`.
- **Topological waves and live `Ready` verification**: `immortaldir` sorts enabled definitions into dependency waves, launches Wave 1 (`database`), and before launching `api` in Wave 2 queries `<runtime-dir>/database/immortal.sock` over the local control protocol to confirm `state == Ready` (immediately on `execve` under `readiness.mode: immediate`, or after `READY\n` on `IMMORTAL_READY_FD=3` under `notify-fd`).
- **Failure isolation**: If `database.yml` is missing, `enabled: false`, invalid, or part of a dependency cycle, only `api` and services transitively requiring it are withheld and reported; unrelated services still reconcile normally.
- **Initial-start gate only**: `requires` gates starting (or config-restarting) a service. Once `api` is running, if `database` restarts or stops later, `immortaldir` leaves `api` running rather than cascading stops.

## Limits and caps

- `max_retries` counts restarts *after* the initial start. A start you ask for with `immortalctl` begins a fresh budget for all limits. Absent limits mean retry forever.
- `burst` requires both `starts` and `window_seconds` to be nonzero; start history is bounded by `starts`.
- Exhausting a limit leaves the supervisor in `Failed` until an operator starts the service again.
- `success_exit_codes` cannot be empty.
- One argument, or one `NAME=value` of `environment`, may hold at most 131,071 bytes, and all of them together must fit the system's limit (`getconf ARG_MAX`). A command may have 4,096 environment variables, inherited ones included.
- With `environment_mode: clear`, a program without a `/` needs a `PATH` in `environment`.
- A stop sends `SIGTERM` to the process group, and `SIGKILL` if the service has not ended after 5 seconds. That time is fixed. A service that needs longer, such as a database, needs [descriptor tracking](/docs/guides/descriptor-tracking/) with its own stop command.
- With `enabled: false`, the account, the working directory, and these size limits are not checked, so a service can always be disabled.
- Lifecycle, readiness, and condition deadlines are capped at 24 hours; scheduled delays and backoffs are capped at one year.
- When `restart.policy` stops restarting a service (`never`, or a success exit code under `on-failure`), the supervisor stays running in `Down` unless `exit_when_done: true` is set, in which case it drains its log graph and exits: with `0` after success, or `75` after exhausting a limit. Use `exit_when_done` with `immortal` directly. `immortaldir` would find the supervisor missing and start the job again at its next scan.
