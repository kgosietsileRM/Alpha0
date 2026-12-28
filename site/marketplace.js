/* Marketplace: filtering, sorting and the package detail view.
   Data lives in marketplace-data.js; this file never fetches a service. */
(function () {
  'use strict';

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  const catalogue = Array.isArray(window.ALPHA0_PACKAGES) ? window.ALPHA0_PACKAGES : [];
  const bySlug = new Map(catalogue.map((item) => [item.slug, item]));

  const state = { category: 'all', query: '', sort: 'featured' };

  const normalise = (value) => value.toLowerCase().replace(/&amp;/g, '&').trim();

  /* ------------------------------------------------------------------ */
  /* Catalogue                                                          */
  /* ------------------------------------------------------------------ */
  const catalog = $('[data-catalog]');
  const search = $('[data-package-search]');
  const sort = $('[data-package-sort]');
  const count = $('[data-result-count]');
  const empty = $('[data-empty]');
  const chips = $$('[data-filter]');

  if (catalog) {
    const cards = $$('[data-package-card]', catalog);

    const cardText = (card) =>
      normalise([card.dataset.title, card.dataset.category, card.dataset.tags, card.textContent].join(' '));

    const apply = () => {
      let visible = 0;
      for (const card of cards) {
        const categoryMatch = state.category === 'all' || card.dataset.category === state.category;
        const queryMatch = !state.query || cardText(card).includes(normalise(state.query));
        const show = categoryMatch && queryMatch;
        card.hidden = !show;
        if (show) visible += 1;
      }

      const sorted = [...cards].sort((a, b) => {
        if (state.sort === 'rating') return Number(b.dataset.rating) - Number(a.dataset.rating);
        if (state.sort === 'downloads') {
          const number = (value) => Number(String(value).replace(/[^\d.]/g, '')) || 0;
          return number(b.dataset.downloads) - number(a.dataset.downloads);
        }
        if (state.sort === 'price') return Number(a.dataset.price) - Number(b.dataset.price);
        return cards.indexOf(a) - cards.indexOf(b);
      });
      for (const card of sorted) catalog.append(card);

      if (count) count.textContent = String(visible);
      if (empty) empty.hidden = visible !== 0;
    };

    for (const chip of chips) {
      chip.addEventListener('click', () => {
        state.category = chip.dataset.filter;
        for (const other of chips) {
          const active = other === chip;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        }
        apply();
      });
    }

    search?.addEventListener('input', () => {
      state.query = search.value;
      apply();
    });

    $('[data-catalog-search]')?.addEventListener('submit', (event) => {
      event.preventDefault();
      state.query = search?.value ?? '';
      apply();
    });

    sort?.addEventListener('change', () => {
      state.sort = sort.value;
      apply();
    });

    $('[data-clear-filters]')?.addEventListener('click', () => {
      state.category = 'all';
      state.query = '';
      state.sort = 'featured';
      if (search) search.value = '';
      if (sort) sort.value = 'featured';
      for (const chip of chips) {
        const active = chip.dataset.filter === 'all';
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', String(active));
      }
      apply();
    });

    apply();
  }

  /* ------------------------------------------------------------------ */
  /* Package detail                                                     */
  /* ------------------------------------------------------------------ */
  const detail = $('.package-detail');
  if (!detail) return;

  const params = new URLSearchParams(window.location.search);
  const requested = params.get('pkg');
  const pkg = bySlug.get(requested) || catalogue[0];
  if (!pkg) return;

  const setText = (selector, value) => {
    for (const node of $$(selector, detail)) node.textContent = value;
  };

  setText('[data-pkg-title]', pkg.name);
  setText('[data-pkg-author]', pkg.author);
  for (const node of $$('[data-pkg-name]')) node.textContent = pkg.name;
  for (const node of $$('[data-pkg-category]')) node.textContent = pkg.category;
  setText('[data-pkg-eyebrow]', `${pkg.category} · ${pkg.compat}`);
  setText('[data-pkg-blurb]', pkg.blurb);
  setText('[data-pkg-description]', pkg.description);
  setText('[data-pkg-rating]', pkg.rating);
  setText('[data-pkg-reviews]', String(pkg.reviews));
  setText('[data-pkg-downloads]', pkg.downloads);
  setText('[data-pkg-version]', pkg.version);
  setText('[data-pkg-size]', pkg.size);
  setText('[data-pkg-updated]', pkg.updated);
  setText('[data-pkg-compat]', pkg.compat);
  setText('[data-pkg-price]', pkg.price);
  setText('[data-pkg-monogram]', pkg.name[0]);

  const install = $('[data-install]', detail);
  if (install) install.dataset.pkgSlug = pkg.slug;

  const featureList = $('[data-pkg-features]', detail);
  if (featureList) {
    featureList.replaceChildren();
    for (const feature of pkg.features) {
      const item = document.createElement('li');
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('class', 'ico');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-check');
      icon.append(use);
      item.append(icon, document.createTextNode(` ${feature}`));
      featureList.append(item);
    }
  }

  const changelog = $('[data-pkg-changelog]', detail);
  if (changelog) {
    changelog.replaceChildren();
    for (const [version, note] of pkg.changelog) {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = version;
      const copy = document.createElement('p');
      copy.textContent = note;
      item.append(label, copy);
      changelog.append(item);
    }
  }

  document.title = `${pkg.name} — Alpha0 Marketplace`;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', `${pkg.name} by ${pkg.author}: ${pkg.blurb}`);

  const status = $('[data-install-status]', detail);
  install?.addEventListener('click', async () => {
    const message =
      `Open Alpha0 → Marketplace and search for “${pkg.slug}”. ` +
      'This preview copies the package ID; it does not download or run anything.';
    try {
      await navigator.clipboard.writeText(pkg.slug);
      if (status) {
        status.textContent = `Package ID “${pkg.slug}” copied. ${message}`;
        status.classList.add('is-ok');
      }
    } catch {
      if (status) {
        status.textContent = message;
        status.classList.add('is-ok');
      }
    }
  });
})();
