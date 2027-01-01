// Bootstrap for MV3-compliant Hairline Center figure embed (zero inline scripts!)
(() => {
  const stage = document.getElementById('hl-stage');
  const svg = document.getElementById('hl-svg');
  const read = document.getElementById('hl-read');
  if (!stage || !svg || !read || typeof window.hairline === 'undefined') return;

  const params = new URLSearchParams(window.location.search);
  const theme = params.get('theme') === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.body.dataset.theme = theme;

  const spec = window.__hlSpec;
  if (!spec) return;

  // Apply Hairline CSS tokens directly from kernel
  const style = document.createElement('style');
  style.textContent = HL.css(false);
  document.head.appendChild(style);
  HL.inject(document.documentElement);

  const inst = spec.mount({ stage, svg, read }, spec.range[1]);

  if (params.get('play') === '1' && spec.tour) {
    HL.tour(stage, spec.tour, () => {});
  }

  window.addEventListener('message', (e) => {
    if (e.data?.type === 'HL_THEME') {
      const t = e.data.theme === 'light' ? 'light' : 'dark';
      document.documentElement.dataset.theme = t;
      document.body.dataset.theme = t;
    } else if (e.data?.type === 'HL_SET' && typeof e.data.value === 'number') {
      inst.set(e.data.value);
    }
  });
})();
