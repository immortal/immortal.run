+++
title = "Configuration (version 2)"
description = "Complete version 2 YAML service definition schema, typing rules, defaults, and path resolution."
weight = 1
[extra]
eyebrow = "Guide"
+++

Immortal accepts one strict configuration schema: `version: 2`. The version marker is mandatory, unknown fields fail validation, commands are explicit argv arrays, durations state their unit, and every nested policy is typed.

## Complete schema example

Every section below except `version` and `command` has safe defaults:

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
    file: /var/log/api.log
    age: 1d
    keep: 7
    size: 10MiB
    timestamp: true
  stderr:
    file: /var/log/api.err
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
- **Quote exact environment values**: In `environment`, strings, numbers, and booleans are normalized to text (unquoted integers past 64 bits are rejected, and `null` or nested structures are rejected). Quote values whose exact formatting matters, such as `BUILD: "0010"`.
- **`environment` vs `env`**: `environment` is canonical. `env` is accepted as an input alias, but a file cannot specify both and `--check-config` always outputs `environment`.
- **No implicit shell parsing**: `command`, `logger`, `start_condition.command`, and `post_exit.command` are argv arrays. Add `[/bin/sh, -c, "..."]` explicitly only when shell evaluation is intentional.

## Path resolution and environment modes

All paths are resolved before daemonization:

- `working_directory`, `pid_files`, `log` file paths, and hook/logger executables containing `/` resolve relative to the definition file's directory.
- A `command` executable containing `/` resolves relative to the resolved `working_directory`.
- Bare executable names (without `/`) remain unresolved for standard `PATH` lookup during execution.
- `environment_mode: inherit` layers configured `environment` overrides over the supervisor's environment; `environment_mode: clear` starts from an empty environment containing only configured keys.

## Limits and caps

- `max_retries` counts restarts *after* the initial start. Absent limits mean retry forever.
- `burst` requires both `starts` and `window_seconds` to be nonzero; start history is bounded by `starts`.
- `success_exit_codes` cannot be empty.
- Lifecycle, readiness, and condition deadlines are capped at 24 hours; scheduled delays and backoffs are capped at one year.
- When `restart.policy` stops restarting a service (`never`, or a success exit code under `on-failure`), the supervisor stays running in `Down` unless `exit_when_done: true` is set, in which case it drains its log graph and exits.
