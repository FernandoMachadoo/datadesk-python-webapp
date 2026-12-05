/**
 * @param {string} key
 * @param {number} index
 * @param {number} length
 */
function targetIndex(key, index, length) {
  if (key === 'ArrowLeft') return (index - 1 + length) % length;
  if (key === 'ArrowRight') return (index + 1) % length;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return null;
}

/**
 * Abas no padrão ARIA: uma só parada de tabulação; setas, Home e End trocam de aba.
 * @param {HTMLElement} tablist
 * @param {HTMLElement} panel
 * @param {(tab: HTMLElement) => void} onSelect
 */
export function setupTabs(tablist, panel, onSelect) {
  const tabs = /** @type {HTMLElement[]} */ ([...tablist.querySelectorAll('[role="tab"]')]);

  /** @param {HTMLElement} selected */
  const select = (selected) => {
    for (const tab of tabs) {
      const active = tab === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', selected.id);
    onSelect(selected);
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      const next = targetIndex(event.key, index, tabs.length);
      if (next === null) return;
      event.preventDefault();
      tabs[next].focus();
      select(tabs[next]);
    });
  });

  return { select };
}
