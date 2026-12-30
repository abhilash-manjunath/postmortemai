(function () {
  'use strict';
  document.querySelectorAll('button[data-copy]').forEach(button => {
    button.addEventListener('click', async () => {
      const block = document.getElementById(button.dataset.copy);
      if (!block) return;
      try {
        await navigator.clipboard.writeText(block.textContent);
        button.textContent = 'Copied';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(block);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = 'Selected';
      }
      setTimeout(() => { button.textContent = 'Copy'; }, 1800);
    });
  });
})();
