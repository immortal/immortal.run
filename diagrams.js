(() => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // 1. Home Hero Interactive Supervisor Simulator
  function initSupervisorSim(root) {
    const buttons = [...root.querySelectorAll("[data-sim-mode]")];
    const toggleBtn = root.querySelector("[data-sim-toggle]");
    const toggleLabel = root.querySelector("[data-sim-toggle-label]");
    const statusScope = root.querySelector("[data-s-scope]");
    const statusSvc = root.querySelector("[data-s-service]");
    const statusState = root.querySelector("[data-s-state]");
    const statusReady = root.querySelector("[data-s-ready]");
    const statusGen = root.querySelector("[data-s-gen]");
    const statusStarts = root.querySelector("[data-s-starts]");
    const statusNote = root.querySelector("[data-s-note]");
    const liveRegion = root.querySelector("[data-sim-live]");

    const modes = {
      healthy: {
        scope: "system",
        service: "api",
        state: "running",
        stateClass: "st-ok",
        ready: "yes",
        gen: "gen 1",
        starts: "1",
        note: "READY\\n received on fd 3; logs stream over kernel pipes to immortallog."
      },
      crash: {
        scope: "system",
        service: "api",
        state: "backoff 1s",
        stateClass: "st-warn",
        ready: "no",
        gen: "gen 1 → 2",
        starts: "2",
        note: "exit:1 reaped; post_exit ran; jittered backoff spawns gen 2 cleanly."
      },
      sigkill: {
        scope: "system",
        service: "api",
        state: "contained",
        stateClass: "st-ring",
        ready: "no",
        gen: "0 leaks",
        starts: "1",
        note: "Broker SIGKILL → socket EOF wakes guard helper → PGID killed; subreaper drains orphans."
      },
      wave: {
        scope: "system",
        service: "database → api",
        state: "wave 2 ready",
        stateClass: "st-pipe",
        ready: "yes",
        gen: "gen 1",
        starts: "1",
        note: "immortaldir started database in wave 1; api & worker ungate once Ready."
      }
    };

    const order = buttons.map((b) => b.dataset.simMode).filter((m) => modes[m]);
    if (order.length === 0) return;

    let current = 0;
    let userPaused = reducedMotion.matches;
    let inView = true;
    let timer = null;

    function apply(index, announceChange) {
      current = ((index % order.length) + order.length) % order.length;
      const key = order[current];
      const info = modes[key];
      root.dataset.mode = key;

      buttons.forEach((btn, i) => {
        const active = i === current;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });

      if (statusScope) statusScope.textContent = info.scope;
      if (statusSvc) statusSvc.textContent = info.service;
      if (statusState) {
        statusState.textContent = info.state;
        statusState.className = `sim-state ${info.stateClass}`;
      }
      if (statusReady) statusReady.textContent = info.ready;
      if (statusGen) statusGen.textContent = info.gen;
      if (statusStarts) statusStarts.textContent = info.starts;
      if (statusNote) statusNote.textContent = info.note;

      if (announceChange && liveRegion) {
        liveRegion.textContent = "";
        requestAnimationFrame(() => {
          liveRegion.textContent = `${info.service}: ${info.state}. ${info.note}`;
        });
      }
    }

    function stopTimer() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    }

    function syncPlayback() {
      const noAuto = reducedMotion.matches;
      const run = !noAuto && !userPaused && inView && !document.hidden;
      root.classList.toggle("is-paused", !run);

      if (toggleBtn) {
        toggleBtn.hidden = noAuto;
        toggleBtn.setAttribute("aria-pressed", String(userPaused || noAuto));
        toggleBtn.setAttribute("aria-label", userPaused ? "Resume cycle" : "Pause cycle");
      }
      if (toggleLabel) toggleLabel.textContent = userPaused ? "Play" : "Pause";

      if (run) {
        if (timer === null) {
          timer = setInterval(() => apply(current + 1, false), 4500);
        }
      } else {
        stopTimer();
      }
    }

    buttons.forEach((btn, i) => {
      btn.addEventListener("click", () => {
        userPaused = true;
        apply(i, true);
        syncPlayback();
      });
    });

    toggleBtn?.addEventListener("click", () => {
      if (reducedMotion.matches) return;
      userPaused = !userPaused;
      syncPlayback();
    });

    if ("IntersectionObserver" in window) {
      const obs = new IntersectionObserver(
        (entries) => {
          inView = entries.some((e) => e.isIntersecting);
          syncPlayback();
        },
        { threshold: 0.2 }
      );
      obs.observe(root);
    }

    document.addEventListener("visibilitychange", syncPlayback);
    const onMotionChange = () => {
      if (reducedMotion.matches) userPaused = true;
      syncPlayback();
    };
    // Safari before 14 only implements the deprecated addListener.
    if (reducedMotion.addEventListener) reducedMotion.addEventListener("change", onMotionChange);
    else if (reducedMotion.addListener) reducedMotion.addListener(onMotionChange);

    apply(0, false);
    syncPlayback();
  }

  // 2. Generic Interactive SVG State Explorer (Architecture page: guard-sim, lifecycle-sim, log-router)
  function initExplorer(root) {
    const buttons = [...root.querySelectorAll("[data-exp-btn]")];
    const notes = [...root.querySelectorAll("[data-exp-note]")];
    const snippets = [...root.querySelectorAll("[data-exp-snippet]")];
    const target = root.querySelector("[data-exp-stage]") || root;

    if (buttons.length === 0) return;

    function select(idx) {
      const i = Math.max(0, Math.min(idx, buttons.length - 1));
      const stateVal = buttons[i].dataset.expBtn;
      target.dataset.state = stateVal;

      buttons.forEach((btn, j) => {
        const active = j === i;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      notes.forEach((note) => {
        note.hidden = note.dataset.expNote !== stateVal;
      });
      snippets.forEach((snip) => {
        snip.hidden = snip.dataset.expSnippet !== stateVal;
      });
    }

    buttons.forEach((btn, i) => {
      btn.addEventListener("click", () => select(i));
    });

    select(0);
  }

  document.querySelectorAll("[data-supervisor-sim]").forEach(initSupervisorSim);
  document.querySelectorAll("[data-explorer]").forEach(initExplorer);
})();
