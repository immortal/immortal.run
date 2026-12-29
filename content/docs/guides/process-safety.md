+++
title = "Process safety & fork"
description = "Inside Immortal's process broker, ProcessGroupGuard PGID pinning, retiring groups, and nested subreapers on Linux and FreeBSD."
weight = 6
[extra]
eyebrow = "Architecture Guide"
+++

Supervising `*nix` processes reliably means respecting subtle kernel contracts: multithreaded `fork()` hazards, `SIGCHLD` dispositions, PID/PGID reuse races, and platform differences in orphan reaping.

Immortal centralizes all low-level `*nix` mechanisms inside the companion [`immortal/fork`](https://github.com/immortal/fork) library, keeping policy in Immortal and reviewed OS primitives in `fork`.

## Single-threaded process broker

Calling `fork()` after background threads exist is inherently hazardous: a forked child inherits locks held by threads that no longer exist. Immortal therefore structures every supervisor into two roles:

```text
invoking process
  -> checked double-fork daemonization (if not -f)
      -> supervisor (still single-threaded)
          -> restore waitable SIGCHLD policy
          -> acquire backing child-subreaper role
          -> fork one single-threaded process broker over private IPC
          -> start async supervisor event loop
```

- **Supervisor**: handles timers, restart policy, readiness transitions, and the authenticated control socket.
- **Process broker**: remains strictly single-threaded, stays the direct parent and sole reaper of every managed child, owns logger pipes and group guards, and resolves every command by monotonic generation rather than by PID.

Before every fork, argv, environment, working directory, credentials, descriptors, and process-group actions are fully validated and materialized so the post-fork path runs only async-signal-safe operations.

## Fail-closed process groups (`ProcessGroupGuard`)

Normally, if a supervisor or broker is killed with `SIGKILL` (or by the OOM killer), destructors never run and supervised services can survive untracked. Furthermore, sending a signal to a numeric PGID is unsafe if the group emptied and the kernel reused that ID.

`fork`'s `ProcessGroupGuard` solves both problems in one ordered transaction:

```text
supervisor
   │ bounded IPC
   ▼
process broker ─── owner socket ─── guard helper (outside group)
   │                                    │  │
   │ spawns workload into PGID          │  │ unexpected EOF → SIGKILL group
   ▼                                    │  │
reserved process group ◄────────────────┘  │
   ├── anchor zombie (helper's child) ◄────┘ reaped on clean disarm
   └── supervised service process(es)
```

1. An out-of-group **guard helper** starts holding one end of an owner-lifetime socket.
2. The helper forks an **anchor** child that creates a fresh process group and exits immediately, staying an unreaped zombie so the kernel keeps that PGID reserved even after all workload members exit.
3. The broker launches the workload directly into the reserved PGID and activates the guard.
4. All armed group signals are delivered through the helper while the anchor pins the ID.
5. On broker `SIGKILL`, the kernel closes the broker's socket endpoint; EOF wakes the helper to `SIGKILL` the complete group (even stopped members) and reap its anchor.

## Retiring groups and clean draining

Killing a process group does not end the broker's responsibility for it. Every killed group enters a **retiring set** until `fork`'s null-signal probe confirms no member — including unreaped zombies — remains. Ordered shutdown waits within bounded grace windows (`2s` TERM + `3s` KILL) until no workload, open lifetime descriptor, or retiring group persists, preventing exiting members from reparenting unexpectedly.

## Nested subreapers and the FreeBSD fork-time rule

Both the broker (primary reaper while alive) and the supervisor (backing reaper if the broker is killed) claim the OS child-subreaper role so double-forked orphans are reaped as hygiene rather than leaking to PID 1.

Linux and FreeBSD implement subreapers differently:

| Platform | Mechanism | When an orphan's reaper is chosen |
|---|---|---|
| Linux | `prctl(PR_SET_CHILD_SUBREAPER, 1)` | **Dynamically** at orphan time by walking up ancestors. |
| FreeBSD | `procctl(P_PID, pid, PROC_REAP_ACQUIRE, NULL)` | **At fork time**, fixed permanently for the child. |
| macOS | None | `launchd` adopts and reaps orphans. |

Because FreeBSD fixes a child's reaper at the instant of `fork()`, Immortal always acquires the supervisor's backing subreaper role **before** forking the process broker. If the broker is later force-killed on FreeBSD, its entire orphaned subtree comes home to the supervisor and is drained cleanly to `ECHILD`.

## `SIGCHLD` hygiene

Inherited `SIGCHLD=SIG_IGN` or `SA_NOCLDWAIT` survives `exec` and causes the kernel to auto-reap children before `waitpid` can observe them. Before daemonization or broker creation, Immortal restores auto-reaping dispositions to default (emitting one diagnostic warning) and aborts startup if the policy cannot be established.
