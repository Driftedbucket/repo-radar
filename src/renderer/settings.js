// The settings panel: which folders are swept, and when a branch counts as stale.
(function () {
  const { cleanError } = window.view;

  window.createSettings = function createSettings(dialog, { api, getSettings, onChange }) {
    const roots = dialog.querySelector('.roots');
    const days = dialog.querySelector('#stale-days');
    const note = dialog.querySelector('.roots-empty');

    function el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function draw() {
      const settings = getSettings() || { roots: [], staleDays: 30 };
      roots.replaceChildren(...settings.roots.map((root) => {
        const li = el('li', 'root');
        const path = el('span', 'root-path', root);
        const remove = el('button', 'btn small', 'Remove');
        remove.type = 'button';
        remove.setAttribute('aria-label', `Stop scanning ${root}`);
        remove.addEventListener('click', () => change(() => api.removeRoot(root), `Could not remove ${root}`));
        li.append(path, remove);
        return li;
      }));
      note.hidden = settings.roots.length > 0;
      if (document.activeElement !== days) days.value = String(settings.staleDays);
    }

    // Every change goes to the main process, which answers with the settings it saved.
    async function change(call, failed) {
      try {
        const saved = await call();
        if (saved && Array.isArray(saved.roots)) onChange(saved);
      } catch (err) {
        window.toast({ title: failed, text: cleanError(err), bad: true });
      }
      draw();
    }

    dialog.querySelector('.add-root').addEventListener('click', () => change(() => api.addRoot(), 'Could not add a folder'));
    days.addEventListener('change', () => {
      const n = Math.round(Number(days.value));
      if (!(n >= 1 && n <= 3650)) {
        window.toast({ title: 'Pick between 1 and 3650 days', bad: true });
        return draw();
      }
      change(() => api.setStaleDays(n), 'Could not save the stale limit');
    });
    dialog.querySelector('.close').addEventListener('click', () => dialog.close());
    // A click on the dimmed backdrop lands on the dialog itself.
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

    return {
      open() {
        draw();
        dialog.showModal();
      },
      draw() { if (dialog.open) draw(); },
      addRoot: () => change(() => api.addRoot(), 'Could not add a folder'),
    };
  };
})();
