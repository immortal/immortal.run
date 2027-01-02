+++
title = "Upgrading"
description = "Move between releases without interrupting services, and convert unversioned Go definitions to strict version 2."
weight = 7
[extra]
eyebrow = "Guide"
+++

## Upgrade between releases

Supervisors run independently of `immortaldir`. Replacing the executables and restarting the manager interrupts no service: each running supervisor keeps the program it was started with, and the new `immortalctl` controls it.

That holds within one `0.x` series, such as from `0.25.0` to `0.25.1`. Between series, as from `0.25.x` to `0.26.0`, the new `immortalctl` may not control the old supervisors. Unless the changelog says otherwise, stop the manager and halt every service with the installed `immortalctl` **before** you replace the executables.

Read the [changelog](https://github.com/immortal/immortal/blob/develop/CHANGELOG.md), then [install the new executables](/install/#1-install-the-four-executables) and the files from `contrib` over the old ones, and restart the manager:

```sh
# Linux
systemctl daemon-reload
systemctl restart immortaldir

# FreeBSD
service immortaldir restart
```

To move the services to the new version too, which stops and starts each of them, stop the manager, halt the services, and start the manager:

```sh
# Linux: stopping immortal-halt halts every service
systemctl stop immortaldir
systemctl stop immortal-halt
systemctl start immortaldir

# FreeBSD
service immortaldir stop
service immortal_halt stop
service immortaldir start
```

On macOS, stop the manager and wait until launchd has removed it:

```sh
launchctl bootout system/run.immortal.immortaldir
while launchctl print system/run.immortal.immortaldir > /dev/null 2>&1; do
  sleep 1
done
```

Run `immortalctl halt --all` now if the services should move to the new version. Install the new files and start the manager again:

```sh
launchctl bootstrap system /Library/LaunchDaemons/run.immortal.immortaldir.plist
```

Until 1.0.0, a change in the second number, such as `0.25` to `0.26`, may break compatibility and the release notes say what to do. A change in the third number only fixes bugs. Only the latest release receives fixes. See the [versioning policy](https://github.com/immortal/immortal/blob/develop/VERSIONING.md).

## Coming from the Go release

Releases up to 0.24.7 were written in Go. Version 0.25.0 replaces them and does not read their configuration. Immortal accepts only strict `version: 2` service definitions and uses a versioned, authenticated local control protocol. Unversioned definitions fail validation rather than guessing at intent, so you can convert and validate every service before switching over.

### Field-by-field mapping

| Legacy field | Version 2 field | Notes |
|---|---|---|
| `cmd` (string) | `command` (argv array) | Split arguments explicitly; add `/bin/sh -c` only when shell evaluation is intended. |
| `cwd`, `env`, `user` | `working_directory`, `environment`, `user` | `env` remains an input alias; choose `environment_mode: inherit` or `clear`. |
| `wait` | `start_delay_seconds` and `restart.backoff` | Separates initial startup delay from crash-loop backoff. |
| `retries` | `restart.policy` and `restart.limits` | Configure `success_exit_codes`, `max_retries`, `max_elapsed_seconds`, `burst`, and `exit_when_done`. |
| `require` | `requires` + `readiness` | Validated as a dependency graph; gates on `Ready`. |
| `require_cmd` | `start_condition` | Exact argv, timeout, and independent backoff. |
| `post_exit` | `post_exit` | Exact argv and timeout; receives `IMMORTAL_EXIT_*` context. |
| `log`, `stderr`, `logger` | `log` + `logger` | Local files (`log.file` or split `log.stdout`/`log.stderr`) plus one external `logger` argv. |
| `pid.parent`, `pid.child` | `pid_files.supervisor`, `pid_files.main` | Atomic observation-only output, never process identity. |
| `pid.follow` | Foreground mode or `descriptor-tracking` | Numeric PID adoption is intentionally unsupported. |

### Before and after example

An unversioned definition:

```yaml
---
cmd: /usr/local/bin/api --foreground
cwd: /srv/api
env:
  APP_ENV: production
wait: 2
retries: 3
log:
  file: /var/log/api.log
  age: 86400
  num: 7
  size: 1
```

Becomes a strict `version: 2` definition:

```yaml
---
version: 2
command: [/usr/local/bin/api, --foreground]
working_directory: /srv/api
environment:
  APP_ENV: production
environment_mode: inherit
start_delay_seconds: 2
restart:
  policy: always
  limits:
    max_retries: 3
log:
  file: /var/log/api.log
  age: 1d
  keep: 7
  size: 1MiB
```

Watch out for two quoting rules when converting templates:

- Write numbers and booleans **without quotes** in typed fields (`start_delay_seconds: 2`, `enabled: true`).
- Values inside `environment` are kept exactly as written, quoted or not. Write an empty value as `''`.

### Safe upgrade checklist

1. **Convert into a staging directory** while existing services keep running, then validate every file and preview the plan on the target host:

```sh
for f in /usr/local/etc/immortal-v2/*.yml; do
  immortal --config "$f" --check-config > /dev/null || echo "invalid: $f"
done
immortaldir --once --dry-run /usr/local/etc/immortal-v2
```

2. **Stop the old manager first**, then halt running services with the previous `immortalctl` before replacing the binaries (supervisors outlive `immortaldir`, so skipping this would leave old services running beside new ones):

```sh
immortalctl halt '*'
immortalctl status
```

3. **Tighten user root permissions** if `$HOME/.immortal` already exists:

```sh
chmod 700 "$HOME/.immortal"
```

4. **Install all four binaries together** (`immortal`, `immortaldir`, `immortallog`, `immortalctl`), treat runtime directories (`/run/immortal`, `/var/run/immortal`, or `/private/var/db/immortal/run`) as disposable state, and start the new `immortaldir` unit.

### CLI spelling updates

- Foreground shorthand is `-f` / `--foreground` (formerly `-n`).
- Direct-command service name is `-n SERVICE` / `--name SERVICE` (the ambiguous `-name` token is rejected).
- Direct-command logging uses `-l FILE` / `--logfile FILE` and `--logger PROGRAM [ARGS]... -- COMMAND ...` (`--log-file` and `-logger` are rejected).
- In `immortalctl`, `-h` always prints help; use `immortalctl signal hup SERVICE` to send `SIGHUP`.
