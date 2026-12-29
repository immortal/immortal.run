+++
title = "Architecture"
description = "Interactive diagrams of Immortal's single-threaded process broker, fail-closed process groups, lifecycle state machine, and lossless kernel-pipe logging."
template = "architecture.html"
+++

## Directory reconciliation (`immortaldir`)

`immortaldir` turns a directory of `version: 2` YAML files into running `immortal` supervisors:

- **Trust boundary checked first**: Before reading any file, `immortaldir` verifies that the definitions directory is a real directory (not a symlink), owned by `root` or the effective user, and neither group- nor world-writable.
- **Hints plus authoritative scans**: Native watchers (`inotify` on Linux and FreeBSD 14.5+, `kqueue` on older FreeBSD, `FSEvents` on macOS) debounce edits at 250 ms. A complete scan still runs on startup and every 30 seconds (`--scan-interval`), so dropped or coalesced events never cause drift.
- **Dependency waves**: `requires: [database]` orders startups into waves gated on `Ready`, launching independent services concurrently up to `--max-concurrent-starts`. Missing, disabled, or cyclic dependencies isolate only the affected subtree.
- **Operator intent & two-scan deletion**: Stopping a service with `immortalctl stop` keeps it `Down` across scans. Broken YAML edits keep the last-known-good supervisor running. Removing a file requires two complete scans (checkpointed in an owner-only ledger) before the supervisor is halted.

## Authenticated local control (`immortalctl`)

Each supervisor binds `ROOT/SERVICE/immortal.sock` with mode `0600` inside a `0700` service directory:

- **Explicit scopes**: Automatic discovery reads both the platform system root (`/run/immortal`, `/var/run/immortal`, or `/private/var/db/immortal/run`) and `$HOME/.immortal`. Duplicate service names remain visible in `status` (`SCOPE` column) and require `--runtime-scope system|user` before mutating.
- **Kernel peer credentials**: Only `root` or the socket owner is authorized; every other caller receives `permission-denied` (exit `77`).
- **Generation-guarded mutations**: Every control action probes status first and attaches the exact monotonic generation (or `NoChild`), rejecting concurrent restart races with exit `75`.

## Descriptor tracking (`IMMORTAL_LIFETIME_FD=4`)

Foreground execution (`process_mode: foreground`) is always preferred because it preserves direct parentage and POSIX process-group containment. When legacy software must self-daemonize, Immortal rejects numeric PID-file adoption (which breaks under stale files and PID reuse) and instead offers `process_mode: descriptor-tracking`:

1. The broker opens a `CLOEXEC` socket pair, maps only the service endpoint to descriptor `4`, and sets `IMMORTAL_LIFETIME_FD=4`.
2. The background daemon inherits fd `4` across its fork and closes it only when that generation ends.
3. `stop`, `restart`, and `halt` execute the bounded `descriptor_tracking.stop` hook and wait for fd `4` EOF; `HUP` runs `descriptor_tracking.reload`. If the supervisor disconnects unexpectedly, the broker runs its fallback copy of the stop hook before exiting.

Read the complete contract in [Descriptor tracking](/docs/guides/descriptor-tracking/) and [Process safety & fork](/docs/guides/process-safety/).
