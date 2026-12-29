+++
title = "Web servers & foreground services"
description = "Production version 2 definitions for nginx, OpenSSH, Redis, and isolated foreground application servers."
weight = 1
[extra]
eyebrow = "Examples"
+++

Foreground execution (`process_mode: foreground`, the default) is Immortal's native supervision model: the process broker remains direct parent and sole reaper, and every worker stays inside one fail-closed process group.

## nginx (foreground master + zero-downtime reload)

Run `nginx` with `daemon off;` while keeping `master_process` enabled so reload signals work cleanly. Split `stdout` and `stderr` into separate rotating files:

```yaml
# /etc/immortal/nginx.yml
---
version: 2
command: [/usr/sbin/nginx, -g, "daemon off;"]
restart:
  policy: always
  limits:
    burst:
      starts: 5
      window_seconds: 60
  backoff:
    initial_seconds: 1
    max_seconds: 30
    multiplier: 2
    jitter_percent: 20
    reset_after_seconds: 60
log:
  stdout:
    file: /var/log/immortal/nginx.log
    age: 1d
    size: 25MiB
    keep: 7
  stderr:
    file: /var/log/immortal/nginx.err
    age: 1d
    size: 25MiB
    keep: 7
    timestamp: true
```

Test the nginx configuration and reload workers without dropping connections:

```sh
nginx -t && immortalctl signal hup nginx
```

## OpenSSH (`sshd` with syslog forwarding)

Keep `sshd` attached with `-D` and route diagnostics to `stderr` (`-e`), forwarded directly to syslog over a broker-owned kernel pipe:

```yaml
# /etc/immortal/sshd.yml
---
version: 2
command: [/usr/sbin/sshd, -D, -e]
restart:
  policy: always
  backoff:
    initial_seconds: 1
    max_seconds: 30
    multiplier: 2
    jitter_percent: 20
logger: [/usr/bin/logger, -t, sshd]
```

## Redis (unprivileged user + burst protection)

Pass `--daemonize no` so Redis stays under direct process-group ownership, drop privileges to the `redis` account, and protect against tight crash loops with a rolling `burst` window:

```yaml
# /etc/immortal/redis.yml
---
version: 2
command: [/usr/local/bin/redis-server, /etc/redis/redis.conf, --daemonize, "no"]
working_directory: /var/lib/redis
user: redis
restart:
  policy: always
  limits:
    burst:
      starts: 5
      window_seconds: 60
  backoff:
    initial_seconds: 1
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
    reset_after_seconds: 120
log:
  file: /var/log/redis/immortal.log
  age: 1d
  size: 10MiB
  keep: 7
  timestamp: true
```

> Notice `"no"` is quoted in `command` because YAML booleans are not strings; `command` elements must always be strings.

## Application server with cleared environment

When a service should not inherit the supervisor's shell environment, set `environment_mode: clear` and supply every variable explicitly. Quote values whose exact formatting matters (such as leading zeros or port numbers):

```yaml
# /etc/immortal/api.yml
---
version: 2
command: [/usr/local/bin/api, --foreground, --bind, "127.0.0.1:8080"]
working_directory: /srv/api
user: www
environment_mode: clear
environment:
  PATH: /usr/local/bin:/usr/bin:/bin
  APP_ENV: production
  PORT: "8080"
  BUILD: "0010"
start_delay_seconds: 2
restart:
  policy: on-failure
  success_exit_codes: [0]
  limits:
    burst:
      starts: 5
      window_seconds: 60
  backoff:
    initial_seconds: 1
    max_seconds: 60
    multiplier: 2
    jitter_percent: 20
    reset_after_seconds: 60
log:
  stdout:
    file: /var/log/api/stdout.log
    age: 1d
    size: 20MiB
    keep: 14
    timestamp: true
  stderr:
    file: /var/log/api/stderr.log
    age: 1d
    size: 20MiB
    keep: 14
    timestamp: true
pid_files:
  supervisor: /run/api.supervisor.pid
  main: /run/api.pid
```

Validate the definition and inspect its live JSON status once running:

```sh
immortal --config /etc/immortal/api.yml --check-config
immortalctl --output json status api
```
