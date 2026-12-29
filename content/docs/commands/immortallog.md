+++
title = "immortallog"
description = "Replaceable stdin-to-file log writer with age/size rotation, lossless passthrough, and archive inspection."
weight = 4
[extra]
eyebrow = "Command Reference"
+++

`immortallog` is Immortal's default local file logging adapter. It reads bytes from standard input in bounded memory, writes and rotates a local log file, optionally passes original bytes unmodified to standard output for a downstream external logger, and inspects rotated archives.

Because `immortallog` runs as an independent supervised child process rather than inside the supervisor event loop, a slow disk never stalls service supervision — and you can substitute any custom `log_adapter` that implements the same CLI contract.

## Usage

Write mode (append stdin to `FILE`):

```sh
immortallog [OPTIONS] <FILE>
```

Inspect rotated archives for a live file:

```sh
immortallog archives [--output table|json] <FILE>
```

> `archives` is reserved as the first positional token. To write to a relative file literally named `archives`, pass `./archives`.

## Write-mode options

| Option | Value | Description |
|---|---|---|
| `--max-bytes` | `BYTES` | Rotate before a write exceeds `BYTES`. |
| `--max-age` | `SECONDS` | Rotate a nonempty live file after `SECONDS` from file creation time. |
| `--keep` | `COUNT` | Retain at most `COUNT` rotated archives (in addition to the live file). |
| `--max-total-bytes` | `BYTES` | Adapter-level cap on combined bytes across retained archives, evicting oldest first. |
| `--timestamp` | — | Prefix each logical line written to the local file with epoch time. |
| `--passthrough` | — | Copy every original stdin byte unchanged to stdout for a downstream logger stage. |

## Archive naming

Rotated files are created beside the live file using this sibling namespace:

```text
<live-file>.@<epoch-nanoseconds>.<immortallog-pid>.<sequence>
```

For example:

```text
/var/log/api.log.@1784103427741753038.297839.1
```

- Rotation time is recorded in epoch nanoseconds, followed by the adapter PID and a per-adapter sequence number to prevent collisions.
- `age` tracks the live file's creation time, so restarting an adapter does not reset the rotation clock and continuously written files still rotate on schedule.
- Retention sweeps are idempotent: archives already removed externally do not fail subsequent writes.

## Inspecting archives

List archives in chronological order (the live file itself does not need to exist):

```sh
immortallog archives /var/log/api.log
immortallog archives --output json /var/log/api.log
```

Table output displays path, UTC timestamp, size in bytes, and adapter PID. JSON output preserves the exact epoch-nanosecond timestamp as a string alongside the sequence number. Malformed names, directories, symlinks, and unrelated files are ignored.
