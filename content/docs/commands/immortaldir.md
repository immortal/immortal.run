+++
title = "immortaldir"
description = "Watch and reconcile a directory of version 2 service definitions into running supervisors."
weight = 3
[extra]
eyebrow = "Command Reference"
+++

`immortaldir` continuously reconciles a directory of YAML service definitions into supervised `immortal` instances. Your host init system (`systemd`, FreeBSD `rc.d`, or macOS `launchd`) runs `immortaldir`; `immortaldir` owns discovery, dependency ordering, configuration reloads, and confirmed deletions.

## Usage

```sh
immortaldir [OPTIONS] <DIRECTORY>
```

## Options

| Option | Default | Description |
|---|---|---|
| `<DIRECTORY>` | *(required)* | Directory containing `*.yml` service definitions. |
| `--runtime-dir DIR` | Platform system root | Store and discover supervisor state under `DIR` (env: `IMMORTAL_SDIR`). |
| `--scan-interval SECONDS` | `30` | Maximum delay between authoritative full reconciliation scans. |
| `--max-concurrent-starts COUNT` | `8` | Maximum supervisors launched concurrently within one dependency wave (`1..64`; env: `IMMORTAL_MAX_CONCURRENT_STARTS`). |
| `--supervisor-binary PATH` | `immortal` | Executable used to launch new supervisors (env: `IMMORTAL_BIN`). Set explicitly in init units. |
| `--once` | `false` | Run a single reconciliation pass and exit. |
| `--dry-run` | `false` | Plan actions without opening a launcher broker or changing live supervisors. |

## Directory trust boundary

Before scanning any file, `immortaldir` verifies that `<DIRECTORY>` is:

- a real directory (not a symlink),
- owned by `root` or the effective user, and
- neither group- nor world-writable (mode `0755` or stricter).

If a directory fails any of these checks, `immortaldir` refuses to start rather than treating it as a per-file warning.

Only the directory itself must not be a symlink. A folder above it may be one, so you can deploy by switching a link such as `/srv/immortal/current`, with the definitions in `/srv/immortal/current/definitions`. The next complete scan follows the link, within 30 seconds by default.

### When the directory is replaced

If another directory appears at the path without any valid definition, as when its filesystem is not mounted, no service is stopped. Every scan reports it until you decide:

- To accept the new directory, put any valid definition into it. It may have `enabled: false`.
- To remove every service, delete the definitions from the directory itself.

## Reconciliation semantics

- **Hints plus full scans**: Native filesystem watchers (`inotify` on Linux and FreeBSD 14.5+, `kqueue` on older FreeBSD, `FSEvents` on macOS) trigger a scan after a 250 ms debounce. Full scans still run on startup and every `--scan-interval` seconds so dropped events never cause drift.
- **Dependency waves**: `requires: [database]` gates initial starts on the dependency reaching `Ready`, or, for a job, having completed successfully. Missing, disabled, or cyclic dependencies isolate only the affected subtree; unrelated services reconcile normally.
- **Operator intent preserved**: Stopping a service via `immortalctl stop` keeps it `Down` across scans. Pending configuration edits apply once the service runs again or after its supervisor is halted.
- **Invalid edits are safe**: Replacing a valid definition with malformed YAML reports the error and leaves the existing running supervisor intact.
- **Checked before a service is stopped**: A changed definition is applied only if its program, account, and PID-file directories exist and its snapshot could be written. With a missing program or a full disk, the service keeps running as it was. Replacements are made one after the other, and there is no automatic return to the old definition if the new one then fails.
- **Edits that restart nothing**: A change of only `requires` or `exit_when_done` does not restart the service.
- **Two-scan confirmed deletion**: A removed definition must stay missing across two complete scans (persisted in an owner-only ledger) before its supervisor is halted.
- **Renames**: A renamed file is a deletion and a new service. When the command is unchanged, the new name starts once the deletion of the old one is confirmed, so the service does not run twice. Do not change the requirements together with the name. With `--once`, a rename therefore needs two passes, and the first exits `79`.
- **Finished jobs**: A service that its restart policy does not restart stays `Down` and is not started again by a scan. `exit_when_done` has no effect here: the supervisor stays as the record that the job ran.
- **Killed supervisors**: If a supervisor is killed, for example by the out-of-memory killer, its process broker ends the service and the next scan starts both again, with the current definition.
- **Disabled services**: Disabling a definition stops its service. It then never starts by itself. If you start it by hand, with `immortalctl start` or with `immortal`, it stays up until you stop it or its supervisor ends. To take it down, use `immortalctl stop`; `immortaldir` reports that it left it running.
- **Supervisors you started by hand**: A supervisor under the name of a definition is kept when it runs the same command. Otherwise it is replaced. Under a disabled definition it is left alone until you enable the definition. Start one by hand only while `immortaldir` is stopped or the definition is disabled.
- **One manager per runtime root**: A second `immortaldir` on the same runtime root, also with `--once`, exits `75`.
- **Independent supervisors**: Stopping or restarting `immortaldir` shuts down only its own launcher broker; running service supervisors keep running uninterrupted. A replacement in progress is finished first, so give the init system's stop timeout at least 90 seconds, as the shipped units do.

## Resolving `requires`

Service names come from top-level `*.yml` filename stems — there is no `name:` key inside a YAML file. Given two files in `/etc/immortal`:

```yaml
# /etc/immortal/database.yml  ->  service "database"
---
version: 2
command: [/usr/local/bin/postgres, -D, /var/db/pg]
readiness:
  mode: notify-fd
  timeout_seconds: 30
```

```yaml
# /etc/immortal/api.yml  ->  service "api"
---
version: 2
command: [/usr/local/bin/api, --foreground]
requires: [database]
```

1. `immortaldir` resolves `database` to `database.yml`, schedules `database` in Wave 1 and `api` in Wave 2, and isolates any missing, disabled, invalid, or cyclic requirement without blocking unrelated services.
2. Before starting `api`, `immortaldir` checks `<runtime-dir>/database/immortal.sock` over the local control protocol to verify that `database` reports `Ready`, or is a job that completed successfully.
3. When launching `api`, `immortaldir` strips `requires` from the normalized snapshot under `<runtime-dir>/.definitions/` — standalone `immortal --config api.yml` rejects non-empty `requires` because cross-service ordering belongs to `immortaldir`.
4. `requires` gates initial starts only; once `api` is running, a later restart of `database` does not cascade-stop `api`.

## Examples

Preview a directory plan without touching runtime state:

```sh
immortaldir --once --dry-run /etc/immortal
```

A dry run does not check whether the programs exist.

In `--once` mode (real or dry-run), `immortaldir` exits `0` when every definition is valid and scheduled, `79` when a service could not be scheduled or applied, and `78` when an invalid definition was skipped.

The plan lists each action and service in name order. Dependency waves decide the real start order:

```text
START	api
START	database
START	worker
```

Run continuously against a custom runtime root:

```sh
immortaldir \
  --runtime-dir /run/immortal \
  --supervisor-binary /usr/local/sbin/immortal \
  /etc/immortal
```
