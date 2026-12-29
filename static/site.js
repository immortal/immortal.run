(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const liveStatus = document.querySelector("[data-live-status]");

  function announce(message) {
    if (!liveStatus) return;
    liveStatus.textContent = "";
    requestAnimationFrame(() => {
      liveStatus.textContent = message;
    });
  }

  function makeIcon(id, extraClass) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", `icon icon-sm ${extraClass}`);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", `#${id}`);
    svg.append(use);
    return svg;
  }

  async function copyText(text) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch {
        // Fallback below.
      }
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    area.style.pointerEvents = "none";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (!ok) throw new Error("Copy failed");
  }

  function bindCopyButton(button, getText) {
    let timer;
    const label = button.querySelector("[data-copy-label]");
    button.hidden = false;
    button.addEventListener("click", async () => {
      clearTimeout(timer);
      try {
        await copyText(getText());
        if (label) label.textContent = "Copied";
        button.dataset.copied = "true";
        announce("Copied to clipboard.");
      } catch {
        if (label) label.textContent = "Failed";
        delete button.dataset.copied;
        announce("Copy failed. Select the text to copy it.");
      }
      timer = setTimeout(() => {
        if (label) label.textContent = "Copy";
        delete button.dataset.copied;
      }, 1800);
    });
  }

  document.querySelectorAll("[data-copy]").forEach((button) => {
    bindCopyButton(button, () => button.dataset.copy || "");
  });

  document.querySelectorAll(".prose pre").forEach((pre) => {
    if (pre.closest(".cmd-row")) return;
    if (pre.querySelector('code.language-text, code[data-lang="text"], code[data-lang="plain"]')) return;
    const wrapper = document.createElement("div");
    wrapper.className = "cmd-row cmd-row-prose";
    pre.replaceWith(wrapper);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-btn";
    button.setAttribute("aria-label", "Copy snippet");

    const label = document.createElement("span");
    label.dataset.copyLabel = "";
    label.textContent = "Copy";

    button.append(makeIcon("icon-copy", "icon-copy"), makeIcon("icon-check", "icon-copied"), label);
    wrapper.append(pre, button);
    bindCopyButton(button, () => pre.textContent.trim());
  });

  document.querySelectorAll(".prose table").forEach((table) => {
    if (table.closest(".table-wrap")) return;
    const wrapper = document.createElement("div");
    wrapper.className = "table-wrap";
    table.replaceWith(wrapper);
    wrapper.append(table);
  });

  // Four Executables Workbench
  document.querySelectorAll("[data-workbench]").forEach((wb) => {
    const tabs = [...wb.querySelectorAll("[data-wb-tab]")];
    const panels = [...wb.querySelectorAll("[data-wb-panel]")];
    if (tabs.length === 0 || tabs.length !== panels.length) return;

    wb.classList.add("is-interactive");
    const rail = wb.querySelector("[data-wb-rail]");
    if (rail) rail.hidden = false;

    function select(index, focus = false) {
      const idx = Math.max(0, Math.min(index, tabs.length - 1));
      tabs.forEach((tab, i) => {
        const active = i === idx;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
      });
      panels.forEach((panel, i) => {
        panel.hidden = i !== idx;
      });
      if (focus) tabs[idx].focus();
    }

    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => select(i));
      tab.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowRight") {
          event.preventDefault();
          select((i + 1) % tabs.length, true);
        } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
          event.preventDefault();
          select((i - 1 + tabs.length) % tabs.length, true);
        }
      });
    });

    select(0);
  });
})();
