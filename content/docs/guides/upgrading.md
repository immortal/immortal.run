+++
title = "Upgrading definitions"
description = "Convert unversioned legacy YAML files to strict version 2 definitions and switch supervisors cleanly without duplicate processes."
weight = 7
[extra]
eyebrow = "Guide"
+++

Immortal accepts only strict `version: 2` service definitions and uses a versioned, authenticated local control protocol. Unversioned definitions fail validation rather than guessing at intent, so you can convert and validate every service offline before switching over.

## Field-by-field mapping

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

## Before and after example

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
- Quote values inside `environment` when exact text preservation matters (e.g., `BUILD: "0010"`).

## Safe upgrade checklist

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

## CLI spelling updates

- Foreground shorthand is `-f` / `--foreground` (formerly `-n`).
- Direct-command service name is `-n SERVICE` / `--name SERVICE` (the ambiguous `-name` token is rejected).
- Direct-command logging uses `-l FILE` / `--logfile FILE` and `--logger PROGRAM [ARGS]... -- COMMAND ...` (`--log-file` and `-logger` are rejected).
- In `immortalctl`, `-h` always prints help; use `immortalctl signal hup SERVICE` to send `SIGHUP`.
