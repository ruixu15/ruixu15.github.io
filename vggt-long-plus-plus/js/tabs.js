/** Activate one tab at a time, including tab or panel links opened directly. */
export function setupTabs(list, onSelect, { keepHeight = false } = {}) {
  const tabs = Array.from(list.querySelectorAll('[role="tab"]'));
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute("aria-controls")));
  let active = -1;

  function select(index) {
    if (index === active) return;
    active = index;
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute("aria-selected", String(selected));
      if (keepHeight) panels[i].inert = !selected;
      else panels[i].hidden = !selected;
    });
    onSelect?.(panels[index]);
  }

  function selectFromHash() {
    const target = document.getElementById(location.hash.slice(1));
    const index = tabs.findIndex((tab, i) => tab === target || panels[i].contains(target));
    if (index < 0) return false;
    select(index);
    if (target !== tabs[index]) {
      requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
    }
    return true;
  }

  function activate(index) {
    select(index);
    const anchor = keepHeight ? panels[index] : tabs[index];
    history.replaceState(history.state, "", "#" + anchor.id);
  }

  tabs.forEach((tab, index) => {
    if (keepHeight) {
      panels[index].setAttribute("role", "tabpanel");
      panels[index].setAttribute("aria-labelledby", tab.id);
      panels[index].tabIndex = 0;
    }
    tab.addEventListener("click", () => activate(index));
    tab.addEventListener("keydown", event => {
      const next = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activate(next);
      tabs[next].focus();
    });
  });

  list.hidden = false;
  if (!selectFromHash()) select(0);
  window.addEventListener("hashchange", selectFromHash);
}
