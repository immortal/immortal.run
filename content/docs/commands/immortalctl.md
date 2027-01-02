+++
title = "immortalctl"
description = "Inspect running supervisors, change desired service state, and deliver POSIX signals."
weight = 2
[extra]
eyebrow = "Command Reference"
+++

`immortalctl` discovers running supervisors over authenticated local domain sockets, formats status tables or JSON, executes generation-guarded lifecycle transitions, and sends POSIX signals.

Running `immortalctl` with no subcommand shows the status of all safely discoverable system and user services.

## Usage

```sh
immortalctl [GLOBAL OPTIONS] [SUBCOMMAND] [ARGS]...
```

## Subcommands

| Subcommand | Target | Description |
|---|---|---|
| `status` | `[SERVICE \| --all]` | Show status for one service or all discovered services (default when omitted). |
| `start` | `SERVICE \| --all` | Start a stopped or failed service; waits for `Ready`. |
| `stop` | `SERVICE \| --all` | Stop a service while keeping its supervisor running; waits for `Down`. Sends `SIGTERM`, and `SIGKILL` after 5 seconds. |
| `restart` | `SERVICE \| --all` | Restart a service without replacing its supervisor; waits for a new `Ready` generation. |
| `once` | `SERVICE \| --all` | Start a service once without restarting after exit; waits until it has run and is `Down` again. |
| `exit` | `SERVICE \| --all` | Exit the supervisor cleanly while detaching a foreground unlogged service. Refused for a running service that `immortaldir` manages; use `stop` to keep it down. |
| `halt` | `SERVICE \| --all` | Stop the service, drain its logging pipeline, and exit its supervisor; waits until the socket disappears. |
| `signal` | `SIGNAL [--scope main\|group] (SERVICE \| --all)` | Deliver a named POSIX signal to the main process or its whole group (`alrm`, `cont`, `hup`, `int`, `kill`, `quit`, `stop`, `term`, `ttin`, `ttou`, `usr1`, `usr2`, `winch`). |

## Global options

| Option | Default | Description |
|---|---|---|
| `--runtime-dir DIR` | — | Discover supervisors only under `DIR` (env: `IMMORTAL_SDIR`). Cannot be combined with `--runtime-scope`, which outranks the variable. |
| `--runtime-scope SCOPE` | `all` | Narrow automatic discovery to `all`, `system`, or `user`. |
| `-o`, `--output FORMAT` | `table` | Output format: `table` or `json`. |
| `--color WHEN` | `auto` | Color the state and the result in the table: `auto` (on a terminal, unless `NO_COLOR` is set), `always`, or `never`. |
| `--no-header` | `false` | Omit the table header row. Conflicts with `--output`. |
| `--timeout SECONDS` | `30` | Maximum seconds to wait for lifecycle completion, for each service. Its status probe may add up to 6 seconds. |
| `--no-wait` | `false` | Return as soon as the supervisor accepts the request without waiting for completion. |

## Runtime discovery and scopes

Automatic discovery inspects both:

- **System root**: `/run/immortal` (Linux), `/var/run/immortal` (FreeBSD), `/private/var/db/immortal/run` (macOS).
- **User root**: `$HOME/.immortal`.

If a service name exists in both scopes, `immortalctl status` displays both rows with their `SCOPE` column, while any mutation (`stop`, `restart`, `signal`, etc.) refuses ambiguity until you specify `--runtime-scope system` or `--runtime-scope user`.

## Reading status

The table is tab-separated so that `cut` and `awk` can read it. `--output json` returns an array with one object per service and the same information:

| Column | JSON field | Meaning |
|---|---|---|
| `SCOPE`, `SERVICE` | `scope`, `service` | `system`, `user`, or `custom` runtime root, and the service name. |
| `RESULT` | `result` | `ok`, `timeout` for an operation still under way at `--timeout`, or why this service could not be read or changed. |
| `SUPERVISOR`, `MAIN` | `supervisor_pid`, `main_pid` | Process identifiers of the supervisor and the service. |
| — | `ownership` | Who decides about the service: `operator` when its supervisor was started by hand, `manager` when `immortaldir` launched it, `disabled` once its definition was disabled, `released` when somebody started it after that. |
| `GENERATION` | `generation` | Increases each time the service is started. |
| `DESIRED`, `STATE` | `desired`, `state` | What was asked for, and the current state, such as `ready`, `backoff`, `down`, or `failed`. |
| `READINESS` | `readiness` | Readiness of the current generation. |
| `UP`, `DOWN` | `uptime_seconds`, `down_seconds` | Seconds in the current condition. |
| `STARTS`, `FAILURES` | `starts`, `failures` | Counters since the supervisor started. |
| `LAST` | `last_result` | How the previous generation ended, such as `exit:1` or `signal:15`. |
| — | `completed` | `true` when a job ended successfully and its policy, not an operator, left it down. |
| `BACKOFF` | `backoff_seconds` | Delay before the next start. |
| `LOGGER`, `LOGGER_LAST` | `logger`, `logger_last_result` | Health of the logging processes and their latest failure. |
| `COMMAND`, `MESSAGE` | `command`, `message` | The argv, cut beyond 1,024 arguments or 32 KiB with a final `…` and a checksum of the whole command, and the state or failure in words. |

### When a service is not running

`LAST`, `LOGGER_LAST`, and `MESSAGE` name the cause, also for a daemonized supervisor:

- `spawn-failed:execute:os-error:2` in `LAST`: the program never started. `MESSAGE` adds the reason, here `No such file or directory`.
- `no supervisor is running; the last one was killed`: only its socket is left. Start the service again; `immortaldir` does so by itself.
- `exit:74` in `LOGGER_LAST` with `LOGGER` in `backoff`: the log file cannot be written, for example because its directory does not exist or the service user may not write to it.

```sh
immortalctl --output json status api | jq -r '.[] | .last_result, .logger_last_result, .message'
```

### Requests while something else is in progress

- A `start`, `restart`, or `once` sent while the service is stopping is carried out as soon as the stop ends.
- `stop` and `halt` work in every state, also before the first start.
- Once a `halt`, an `exit`, or a `TERM` to the supervisor has begun, every other lifecycle request is refused with exit status `75`.
- Every start you ask for gives the service a fresh restart budget.

### Exit status

`immortalctl` uses the [shared exit codes](/docs/commands/immortal/#exit-status). In scripts, these matter most:

| Code | Meaning |
|---:|---|
| `0` | The operation reached its goal for every service, or was accepted with `--no-wait`. |
| `66` | No such service, or nothing is supervised. `status` without a name then exits `0`. |
| `69` | The supervisor is gone, or the service settled in `failed`. |
| `74` | The output could not be written, for example because the reader closed the pipe. |
| `75` | Still under way at `--timeout`; the request may yet complete. |
| `79` | With several services, at least one failed. Each row's `RESULT` says which. |

## Shorthand signal aliases

When no subcommand is given, `immortalctl` also accepts single-dash signal shortcuts:

| Alias | Equivalent |
|---|---|
| `-1`, `-2` | `signal usr1`, `signal usr2` |
| `-a` | `signal alrm` |
| `-c` | `signal cont` |
| `-i` | `signal int` |
| `-k` | `signal kill --scope group` |
| `-in`, `-ou` | `signal ttin`, `signal ttou` |
| `-q` | `signal quit` |
| `-s` | `signal stop` |
| `-t` | `signal term` |
| `-w` | `signal winch` |
| `-A` | `--color=never` |
| `-v` | `--version` |

> `immortalctl --help` and `immortalctl -h` display help; place them before any subcommand. To send `SIGHUP`, use `immortalctl signal hup SERVICE`.

## Examples

```sh
immortalctl
immortalctl --output json status api
immortalctl --runtime-scope user restart worker
immortalctl signal hup nginx
immortalctl signal kill --scope group runaway
immortalctl halt --all
```
