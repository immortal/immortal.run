+++
title = "Logging & rotation"
description = "Configure combined or split local log files, external loggers, lossless kernel pipes, and custom log adapters."
weight = 2
[extra]
eyebrow = "Guide"
+++

Immortal separates local rotating files (`log`) from centralized forwarding (`logger`). Both run as broker-owned child processes connected by kernel pipes, so log I/O never blocks or enters the supervisor event loop.

## Combined local file

Flat `log` writes both `stdout` and `stderr` through one `immortallog` process:

```yaml
---
version: 2
command: [/usr/local/bin/api, --foreground]
log:
  file: /var/log/api.log
  age: 1d
  keep: 7
  size: 10MiB
  timestamp: true
```

## Split `stdout` and `stderr`

Nested `log.stdout` and `log.stderr` are strict stream selections. Defining only `log.stderr` records only `stderr` and never silently redirects `stdout`. Defining both creates two independent adapter processes and files:

```yaml
---
version: 2
command: [/usr/local/bin/api, --foreground]
log:
  stdout:
    file: /var/log/api.log
    size: 10MiB
    keep: 7
  stderr:
    file: /var/log/api.err
    size: 10MiB
    keep: 7
```

## External `logger` and passthrough

Top-level `logger` specifies one exact argv that always receives combined `stdout` and `stderr`:

```yaml
---
version: 2
command: [/usr/local/bin/api, --foreground]
logger: [/usr/bin/logger, -t, api]
```

`log` and `logger` can be used together:

- With flat `log.file`, Immortal builds `(stdout + stderr) -> immortallog --passthrough -> logger`.
- With split `log.stdout` / `log.stderr`, each configured adapter runs with `--passthrough` into one shared kernel pipe, and any locally unselected stream writes directly into that same shared pipe.
- Local `timestamp: true` never alters bytes forwarded over `--passthrough`.

## Create the log directory first

Immortal creates log files, not their directories. Log adapters and the external `logger` run as the service's `user`, so that user must be able to write to the directory:

```sh
install -d -m 0755 -o www /var/log/api
```

Without a writable directory the service still starts, but its log adapter keeps failing: `immortalctl` shows `LOGGER` as `backoff` and `LOGGER_LAST` as `exit:74`. The output waits in a kernel pipe, and a full pipe eventually blocks the service. Give services that run as different users separate log directories.

## Rotation rules

- **`age`**: Accepts bare seconds or `s`, `m`, `h`, `d`, `w` (e.g., `1d`, `12h`). Measured from the live file's creation time, so adapter restarts do not reset the clock.
- **`size`**: Accepts bare MiB or `B`, `KiB`, `MiB`, `GiB` (e.g., `10MiB`).
- **`keep`**: Counts rotated archives in addition to the live file. Defaults to `7` whenever `age` or `size` is set; specifying `keep` without a rotation trigger is rejected.
- **Whole lines**: Files are divided between lines, and a line no longer than `size` is never split. A longer one is split only once the file is well past its limit.
- **Failed rotation**: If the file cannot be rotated, logging goes on in the same file. It gets one line `immortallog: log rotation failed and will be retried: …`, and the adapter tries again every 30 seconds. If only the cleanup afterwards fails, such as removing an old archive, the line says so once, the other archives are still removed, and the next rotation is not delayed.
- **Full disk**: The adapter keeps what it could not write and tries again twice a second, while the pipe holds the service back, so no line is lost. After one minute without space it exits with `74`, which `LOGGER_LAST` shows, and is started again. Each such exit loses at most 64 KiB.
- **Moved or removed file**: If you move or remove the live file, the adapter creates a new one at the configured path at the next write. If that path cannot be opened, as when its directory is gone, output waits as on a full disk.
- **Mode and owner kept**: A new file takes over the mode of the one before it, and its owner and group where the adapter may set them, so a log created as `0640` stays private.
- **Regular files only**: A FIFO or device is refused. A symlink is followed when the log is opened, and the file it names is rotated.
- **Different files**: `log.stdout` and `log.stderr` must name different files.
- **Archive names**: `<live-file>.@<epoch-nanoseconds>.<adapter-pid>.<sequence>`, inspectable with [`immortallog archives`](/docs/commands/immortallog/#inspecting-archives).

## Startup, restarts, and shutdown

1. The broker creates stable `CLOEXEC` pipes, starts the external `logger` first, then starts local file adapters, and waits for every required stage to exec before launching the service.
2. Service restarts receive duplicated endpoints of the same pipes, preserving buffered bytes and lossless kernel backpressure.
3. `logger_restart` controls retry limits and backoff for the external `logger`; local file adapters remain independently supervised.
4. On shutdown, file adapters drain first; once all upstream writers close, the shared pipe signals EOF to the external logger so it drains cleanly before bounded `TERM`/`KILL` escalation.
5. Output that no logger has read by the end of a shutdown is lost. A supervisor in the foreground then writes `logging ended with N bytes of output that the logger had not read` to standard error.

## Custom `log_adapter`

Set `log_adapter: /path/to/adapter` to replace `immortallog` for local file routes. A custom adapter must implement:

```text
ADAPTER [--max-age SECONDS] [--keep COUNT] [--max-bytes BYTES]
        [--max-total-bytes BYTES] [--timestamp] [--passthrough] FILE
```

It must read stdin until EOF, exit nonzero on write or rotation errors, and forward every original byte unmodified to stdout when `--passthrough` is present.
