+++
title = "immortal"
description = "Daemonize and supervise a single command or version 2 YAML service definition."
weight = 1
[extra]
eyebrow = "Command Reference"
+++

`immortal` runs a single command detached from its controlling terminal (or in the foreground with `-f`), supervises its process group through a dedicated process broker, routes logs over kernel pipes, and serves an authenticated local control socket.

## Usage

```sh
immortal [OPTIONS] (-n <SERVICE> | --control-dir <DIR>) <COMMAND> [ARGUMENTS]...
immortal [OPTIONS] --config <FILE>
```

Place every `immortal` option before the child command. Arguments after `<COMMAND>` begins are always passed verbatim to the child process.

## Options

| Option | Value | Description |
|---|---|---|
| `-c`, `--config` | `FILE` | Load a strict `version: 2` YAML service definition. Conflicts with direct command options. |
| `--check-config` | — | Validate `--config FILE`, print the canonical schema, and exit without creating runtime state. |
| `-f`, `--foreground` | — | Stay in the foreground instead of performing checked double-fork daemonization. |
| `--control-dir` | `DIR` | Own `DIR` as this service's exact runtime directory and serve `immortal.sock` there. |
| `--managed` | — | Added by `immortaldir` to what it launches, so that it may stop the service when its definition is disabled. Needs `--config` and `--control-dir`. Not meant for operators. |
| `-n`, `--name` | `SERVICE` | Service name under `$HOME/.immortal`. Required for direct commands unless `--control-dir` is set. |
| `-r`, `--retries` | `COUNT` | Restarts allowed after the initial start (default `-1`, unlimited). When they are used up, the supervisor stays available in `Failed`. |
| `-w`, `--wait` | `SECONDS` | Delay only the first start by `SECONDS` (up to one year). |
| `-d`, `--working-dir` | `DIR` | Change to `DIR` before executing the command. |
| `-u`, `--user` | `USER` | Execute the supervised command as `USER`. |
| `-e`, `--env-dir` | `DIR` | Snapshot environment variables from regular files in `DIR` before daemonization. |
| `-l`, `--logfile` | `FILE` | Write combined `stdout`/`stderr` to `FILE` (1 MiB rotation, 7 archives). Its directory must exist and be writable by the service user. |
| `--logger` | `PROGRAM [ARGS]... --` | Pipe combined `stdout`/`stderr` to an exact external logger argv; terminate with `--`. |
| `-p`, `--child-pid` | `PIDFILE` | Write the supervised child PID to `PIDFILE` (observation-only metadata). |
| `-P`, `--supervisor-pid` | `PIDFILE` | Write the supervisor PID to `PIDFILE` (observation-only metadata). |
| `-V`, `--version` | — | Print short version (`-V`) or version with full source commit (`--version`). |

## Examples

Validate a service definition before deploying:

```sh
immortal --config /etc/immortal/api.yml --check-config
```

Supervise a service from a definition file (derives service name `api` under `$HOME/.immortal` when `--control-dir` is omitted):

```sh
immortal --config api.yml
```

Run in the foreground with a direct command and local rotating log:

```sh
immortal -f -n worker --logfile /var/log/worker.log -- /usr/local/bin/worker --queue default
```

Combine a local rotating log with an external logger (`--` separates logger arguments from the service command):

```sh
immortal -n api \
  --logfile /var/log/api.log \
  --logger /usr/bin/logger -t api \
  -- /usr/local/bin/api --foreground
```

## Precedence and environment directories

- `--config` cannot be combined with direct policy options (`--retries`, `--user`, `--working-dir`, `--logfile`, `--logger`, `--env-dir`, `--wait`, `--name`, or PID-file flags); edit the definition file instead.
- `--env-dir DIR` reads each regular file once before daemonization, using its UTF-8 filename as the variable name and its first UTF-8 line (CRLF stripped) as the value. Symlinks and non-regular entries are skipped. Limits: 4,096 entries, 256 KiB per line, 1 MiB total.

## Exit status

Every executable in Immortal shares a `sysexits(3)`-style exit contract (`--help` and `--version` return `0`):

| Code | Meaning |
|---:|---|
| `0` | Success |
| `64` | Wrong command line |
| `65` | Malformed data or protocol, or a request that the service does not allow in its state or mode |
| `66` | Missing `--config` file or service |
| `69` | Unavailable capability or supervisor |
| `70` | Internal invariant or software failure |
| `71` | Operating-system facility failure |
| `73` | Runtime or output creation failure |
| `74` | I/O failure |
| `75` | Retryable generation conflict or timeout, a supervisor already runs there, or its runtime directory was removed or moved |
| `77` | Permission or peer authorization failure |
| `78` | Invalid service or runtime configuration, including an unknown account or program |
| `79` | Partial multi-service failure |
