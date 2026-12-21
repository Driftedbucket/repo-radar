// Ties the window together: state from the main process in, clicks and actions out.
(function () {
  const view = window.view;
  const api = window.repoRadar;
  const $ = (id) => document.getElementById(id);

  let state = null;
  const scope = window.createScope($('scope'));

  function render() {
    if (!state) return;
    const summary = state.summary || view.summarise(state.repos);
    $('summary').textContent = `${view.plural(summary.total, 'repo')} on the radar`;
    for (const item of $('legend').children) {
      const n = summary[item.dataset.state] || 0;
      item.querySelector('b').textContent = String(n);
      item.classList.toggle('none', !n);
      item.hidden = !n && item.dataset.state === 'error';
    }

  }

  function update(next) {
    state = next;
    render();
    scope.sync(state.repos);
  }

  if (api.onState) api.onState(update);
  api.getState().then((first) => { if (!state && first) update(first); });
})();
