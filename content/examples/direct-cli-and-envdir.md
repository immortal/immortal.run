+++
title = "Direct CLI & envdir workflows"
description = "Supervise ad-hoc commands from the terminal, load environment directories with -e, and operate services with immortalctl."
weight = 5
[extra]
eyebrow = "Examples"
+++

You do not need a YAML file to supervise a process. Direct CLI launches validate into the exact same strict model and create an owner-only `$HOME/.immortal/<name>/immortal.sock` unless `--control-dir` is specified.

## Ad-hoc foreground and daemon launches

Run a service in the foreground (`-f`) during development, with local rotating logs (`-l`, 1 MiB × 7 archives by default):

```sh
immortal -f -n api \
  -d /srv/api \
  -l /tmp/api.log \
  -- /usr/local/bin/api --foreground
```

Omit `-f` for checked double-fork daemonization, combining a local rotating log with an external `logger` (`--` terminates the `--logger` argv before the service command). The log is written as the service user, here `www`:

```sh
install -d -m 0755 -o www /var/log/api
immortal -n api \
  -d /srv/api \
  -u www \
  -w 5 \
  -r 10 \
  --logfile /var/log/api/api.log \
  --logger /usr/bin/logger -t api \
  -- /usr/local/bin/api --foreground
```

Place every `immortal` option before the child command; everything after the command begins is passed verbatim to the child process.

## Loading an environment directory (`-e` / `--env-dir`)

For direct commands, `-e DIR` snapshots environment variables from regular files in `DIR` once before daemonization:

```sh
install -d -m 0700 /srv/api/envdir
printf 'production\n' > /srv/api/envdir/APP_ENV
printf '8080\n'       > /srv/api/envdir/PORT
printf 'info\n'       > /srv/api/envdir/LOG_LEVEL

immortal -n api \
  -d /srv/api \
  -e /srv/api/envdir \
  -- /usr/local/bin/api --foreground
```

Rules for `--env-dir`:

- Each regular file's UTF-8 filename becomes the variable name; its first UTF-8 line (CRLF stripped) becomes the value.
- A physically empty (`0`-byte) file contributes nothing; a file with an empty first line (`\n`) sets an empty string value.
- Symlinks and non-regular entries are ignored without following them.
- `--env-dir` conflicts with `--config`; YAML definitions use `environment` instead.

## Day-2 operations with `immortalctl`

Inspect all discoverable system and user supervisors:

```sh
immortalctl
```

Query structured JSON status for scripting or monitoring checks:

```sh
immortalctl --output json status api | jq '.[] | {scope, state, readiness, pid: .main_pid, starts, last_result}'
```

Target a specific scope when a service name exists in both system and user roots:

```sh
immortalctl --runtime-scope system restart api
immortalctl --runtime-scope user halt api
```

Send POSIX signals to the main process or the entire supervised process group:

```sh
# Ask the service to reload its configuration
immortalctl signal hup nginx

# Pause and resume a service
immortalctl signal stop worker
immortalctl signal cont worker

# Force-kill an entire runaway process group
immortalctl signal kill --scope group worker
```

Shorthand single-dash aliases when no subcommand is given:

```sh
immortalctl -t api      # signal term (main process)
immortalctl -k worker   # signal kill (--scope group)
immortalctl -s worker   # signal stop
immortalctl -c worker   # signal cont
```

Stop a service while leaving its supervisor alive (`Down`), or tear down both the service and its supervisor (`halt`):

```sh
immortalctl stop api
immortalctl start api
immortalctl halt api
```
