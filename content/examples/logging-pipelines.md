+++
title = "Logging pipelines"
description = "Configure combined rotation, split stdout/stderr files, syslog passthrough, and custom log_adapter scripts."
weight = 4
[extra]
eyebrow = "Examples"
+++

Every logging route in Immortal runs as a broker-owned child process connected over lossless kernel pipes. Service restarts inherit the same pipe endpoints so buffered bytes are never dropped.

## Combined local rotating log (`log.file`)

Write both `stdout` and `stderr` to one local file rotated daily or at `10MiB`, keeping 7 rotated archives beside the live file:

```yaml
# /etc/immortal/app.yml
---
version: 2
command: [/usr/local/bin/app, --foreground]
log:
  file: /var/log/app/app.log
  age: 1d
  size: 10MiB
  keep: 7
  timestamp: true
```

Inspect rotated archives in chronological order (table or machine-readable JSON):

```sh
immortallog archives /var/log/app/app.log
immortallog archives --output json /var/log/app/app.log
```

## Split `stdout` and `stderr` (and stderr-only)

Nested `log.stdout` and `log.stderr` create independent `immortallog` processes with separate rotation policies:

```yaml
# /etc/immortal/api-split.yml
---
version: 2
command: [/usr/local/bin/api, --foreground]
log:
  stdout:
    file: /var/log/api/access.log
    age: 1d
    size: 50MiB
    keep: 14
  stderr:
    file: /var/log/api/error.log
    age: 7d
    size: 10MiB
    keep: 14
    timestamp: true
```

Stream selection is strict. Defining only `log.stderr` records only `stderr` without touching `stdout`:

```yaml
# /etc/immortal/errors-only.yml
---
version: 2
command: [/usr/local/bin/batch-worker]
log:
  stderr:
    file: /var/log/batch/error.log
    size: 5MiB
    keep: 7
    timestamp: true
```

## Local rotation + centralized syslog (`--passthrough`)

Combine `log` and `logger` to keep local rotated files on disk **and** forward the raw, unmodified byte stream into syslog (or any log shipper reading stdin). Local `timestamp: true` never alters bytes forwarded over `--passthrough`:

```yaml
# /etc/immortal/api-syslog.yml
---
version: 2
command: [/usr/local/bin/api, --foreground]
log:
  stdout:
    file: /var/log/api/stdout.log
    age: 1d
    size: 20MiB
    keep: 7
    timestamp: true
  stderr:
    file: /var/log/api/stderr.log
    age: 1d
    size: 20MiB
    keep: 7
    timestamp: true
logger: [/usr/bin/logger, -t, api]
logger_restart:
  max_retries: 10
  backoff:
    initial_seconds: 1
    max_seconds: 30
    multiplier: 2
    jitter_percent: 20
    reset_after_seconds: 120
```

## Custom `log_adapter`

Set `log_adapter` to replace `immortallog` for local file routes while keeping Immortal's broker-owned pipes and passthrough wiring:

```yaml
# /etc/immortal/custom-log.yml
---
version: 2
command: [/usr/local/bin/api, --foreground]
log:
  file: /var/log/api/custom.log
  size: 10MiB
  keep: 5
log_adapter: /usr/local/libexec/simple-log-adapter
```

A custom adapter must accept `immortallog`'s write-mode flags (`--max-age`, `--keep`, `--max-bytes`, `--max-total-bytes`, `--timestamp`, `--passthrough`, and the trailing `FILE`), read stdin until EOF, exit nonzero on error, and copy unmodified stdin bytes to stdout whenever `--passthrough` is passed:

```sh
#!/bin/sh
set -eu

passthrough=0
while [ "$#" -gt 1 ]; do
  case "$1" in
    --max-age|--keep|--max-bytes|--max-total-bytes)
      shift 2
      ;;
    --timestamp)
      shift
      ;;
    --passthrough)
      passthrough=1
      shift
      ;;
    *)
      shift
      ;;
  esac
done

target="$1"
if [ "$passthrough" -eq 1 ]; then
  exec tee -a "$target"
fi
exec cat >> "$target"
```
