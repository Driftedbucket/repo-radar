// Short messages in the corner. Failures stay longer, and none leave under the pointer.
window.toast = function toast({ title, text, bad = false }) {
  const box = document.createElement('div');
  box.className = bad ? 'toast bad' : 'toast';
  const strong = document.createElement('strong');
  const p = document.createElement('p');
  strong.textContent = title;
  p.textContent = text || '';
  box.append(strong);
  if (text) box.append(p);

  let timer;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const close = () => {
    clearTimeout(timer);
    if (still) return box.remove();
    box.animate({ opacity: [1, 0], translate: ['0 0', '0 10px'] }, { duration: 180, easing: 'ease-in', fill: 'forwards' })
      .finished.then(() => box.remove());
  };
  const wait = () => { timer = setTimeout(close, bad ? 9000 : 4500); };
  box.addEventListener('mouseenter', () => clearTimeout(timer));
  box.addEventListener('mouseleave', wait);
  box.addEventListener('click', close);

  const stack = document.getElementById('toasts');
  stack.append(box);
  while (stack.children.length > 3) stack.firstElementChild.remove();
  if (!still) box.animate({ opacity: [0, 1], translate: ['0 18px', '0 0'] }, { duration: 280, easing: 'cubic-bezier(.2, 1.3, .4, 1)' });
  wait();
};
