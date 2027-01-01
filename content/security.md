+++
title = "Security & trust model"
description = "Trust boundaries, runtime path validation, kernel peer-credential authorization, process ownership guarantees, and private vulnerability reporting."
[extra]
eyebrow = "Safety & Security"
+++

Immortal treats process ownership, runtime directory permissions, and local control authorization as correctness contracts rather than afterthoughts.

## Runtime roots and path hygiene

Each service is discovered only at `ROOT/SERVICE/immortal.sock`. Before reading or writing runtime state, Immortal enforces:

- **Canonical roots**: Every runtime root must be absolute, canonical, a real directory, and neither group- nor world-writable. On Linux, use `/run/immortal` rather than the symlinked `/var/run/immortal`.
- **Owner-only user root**: Automatic launches create `$HOME/.immortal` with mode `0700`. An existing `$HOME/.immortal` that is a symlink, owned by another user, or readable/writable by group or other is refused.
- **Strict service directories and sockets**: Service directories must grant no group or other bits (`0700`); control sockets must be mode `0600`; root, service directory, and socket ownership must agree.
- **Safe service names**: Names contain 1–255 ASCII characters from `[A-Za-z0-9_.-]`, may not begin with `.`, and are never silently sanitized. The full `ROOT/SERVICE/immortal.sock` path is checked against the portable 103-byte socket path limit before creating any files.
- **Definitions trust boundary**: Whoever can write to the definitions directory chooses which commands run and as which user. `immortaldir` refuses any definitions directory that is not a real directory, is group- or world-writable, or is not owned by `root` or the effective user.

## Authenticated local control

Control sockets use a bounded, versioned binary protocol over local domain sockets:

- **Kernel peer credentials**: On Linux, FreeBSD, and macOS, the supervisor verifies the connecting peer's kernel UID. Only `root` or the socket owner is authorized; every other peer receives `permission-denied` (client exit `77`) and is disconnected immediately.
- **Bounded frames and deadlines**: Frames are capped at 64 KiB, idle reads/writes/accepts time out after 5 seconds, and concurrent client connections are bounded.
- **Generation-guarded mutations**: Every control mutation probes status first and binds to an exact monotonic generation (or `NoChild`). A race with a concurrent restart fails safely with exit `75` rather than signaling a newly spawned process.
- **No privileged JSON parsing**: Supervisors exchange fixed, typed binary payloads; `immortalctl` handles table and JSON formatting on the client side.

## Process ownership and documented limits

- **No PID-file authority**: PID files are written atomically as observation-only metadata. Immortal never reads a PID file to decide what to signal or reap.
- **No silent auto-reaping**: Before daemonization or broker startup, Immortal restores inherited `SIGCHLD=SIG_IGN` or `SA_NOCLDWAIT` to default disposition so every managed child remains waitable.
- **Fail-closed group containment**: Each foreground service, logger, and hook runs inside a process group reserved and pinned by an out-of-group guard helper from [`immortal/fork`](https://github.com/immortal/fork). If the broker dies unexpectedly, kernel EOF wakes the helper to `SIGKILL` the pinned group, and the supervisor's backing subreaper drains orphaned descendants.
- **Documented boundary**: Process-group containment is portable POSIX containment, not a cgroup or sandbox. A service that deliberately calls `setsid` or changes process group escapes group-level signaling. For self-daemonizing software that must do so, use [descriptor tracking](/docs/guides/descriptor-tracking/) with bounded stop and reload hooks.

## Reporting a vulnerability

Please report security issues privately rather than in a public issue:

- Open a [private GitHub security advisory](https://github.com/immortal/immortal/security/advisories/new).
- Include the output of `immortal --version`, your operating system, what access an attacker needs first, and minimal reproduction steps (with credentials redacted).

Examples of security bugs to report privately:

- Controlling or reading another user's supervisor over its control socket.
- Signaling or executing a process Immortal does not own.
- Running a service with more privileges than its definition specifies.
- Crashing or blocking a supervisor from an unauthorized local account.

Expect a first answer within seven days and an assessment within 30 days; these are goals for a project maintained in spare time, not guarantees. Please keep the details private until a fix is published or 90 days have passed.

Only the latest release receives security fixes, published alongside a [GitHub security advisory](https://github.com/immortal/immortal/security/advisories).
