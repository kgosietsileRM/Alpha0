/* Marketplace: filtering, sorting and the package detail view.
   Data lives in marketplace-data.js; this file never fetches a service. */
(function () {
  'use strict';

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  const store = window.ALPHA0_STORE;
  const accounts = window.ALPHA0_ACCOUNTS;
  const ptable = (name) => (accounts && accounts.current() ? accounts.table(name) : name);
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

  const paintFlags = () => {
    if (!store) return;
    for (const card of document.querySelectorAll('[data-package-card]')) {
      card.querySelectorAll('.package-flag').forEach((node) => node.remove());
      const slug = card.dataset.package;
      const top = card.querySelector('.package-top');
      if (!top) continue;
      if (store.has(ptable('installs'), slug)) {
        const flag = document.createElement('span');
        flag.className = 'package-flag is-installed';
        flag.textContent = 'Installed';
        top.append(flag);
      } else if (store.has(ptable('saved'), slug)) {
        const flag = document.createElement('span');
        flag.className = 'package-flag';
        flag.textContent = 'Saved';
        top.append(flag);
      }
    }
  };
  paintFlags();
  document.addEventListener('alpha0:auth', paintFlags);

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
  setText('[data-pkg-reviews]', String(Array.isArray(pkg.reviews) ? pkg.reviews.length : pkg.reviews));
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

  /* Reviews from the package database. */
  const reviewGrid = $('[data-pkg-reviews-grid]', detail);
  if (reviewGrid && Array.isArray(pkg.reviews)) {
    reviewGrid.replaceChildren();
    const palette = ['#62d7c2', '#9be9da', '#3eb9a6', '#a9eee2', '#7fe3cf'];
    pkg.reviews.forEach((review, index) => {
      const card = document.createElement('article');
      card.className = 'review-card';
      const top = document.createElement('div');
      top.className = 'review-top';
      const avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.style.setProperty('--avatar', palette[index % palette.length]);
      avatar.textContent = review.name.slice(0, 2).toUpperCase();
      const who = document.createElement('span');
      const name = document.createElement('b');
      name.textContent = review.name;
      const when = document.createElement('small');
      when.textContent = review.when;
      who.append(name, when);
      const stars = document.createElement('span');
      stars.className = 'review-stars';
      stars.textContent = '★'.repeat(review.stars) + '☆'.repeat(5 - review.stars);
      top.append(avatar, who, stars);
      const body = document.createElement('p');
      body.textContent = `“${review.body}”`;
      card.append(top, body);
      reviewGrid.append(card);
    });
  }

  /* Related packages: same discipline first, then the rest of the index. */
  const relatedGrid = $('[data-pkg-related]', detail);
  if (relatedGrid) {
    relatedGrid.replaceChildren();
    const others = catalogue.filter((item) => item.slug !== pkg.slug);
    const related = [
      ...others.filter((item) => item.category === pkg.category),
      ...others.filter((item) => item.category !== pkg.category),
    ].slice(0, 3);
    for (const item of related) {
      const link = document.createElement('a');
      link.className = 'related-package';
      link.href = `marketplace-package.html?pkg=${item.slug}`;
      const cat = document.createElement('span');
      cat.className = 'related-cat';
      cat.textContent = item.category;
      const title = document.createElement('h3');
      title.textContent = item.name;
      const by = document.createElement('p');
      by.textContent = `by ${item.author}`;
      const price = document.createElement('span');
      price.className = 'related-price';
      price.textContent = item.price;
      link.append(cat, title, by, price);
      relatedGrid.append(link);
    }
  }

  document.title = `${pkg.name} — Alpha0 Marketplace`;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', `${pkg.name} by ${pkg.author}: ${pkg.blurb}`);

  /* Install + save: persistent, local, honest. */
  const status = $('[data-install-status]', detail);
  const syncInstall = () => {
    const installed = store ? store.has(ptable('installs'), pkg.slug) : false;
    install?.classList.toggle('is-installed', installed);
    const label = install?.querySelector('[data-install-label]');
    if (label) label.textContent = installed ? 'Installed · open in Alpha0' : 'Get this package';
    if (status && installed) {
      status.textContent = `Marked installed in this browser. In the app: Marketplace → search “${pkg.slug}”.`;
      status.classList.add('is-ok');
    }
  };

  install?.addEventListener('click', async () => {
    if (store ? store.has('installs', pkg.slug) : false) {
      const me = accounts?.current();
      const message =
        `Open Alpha0 → Marketplace and search for “${pkg.slug}”. ` +
        'This preview copies the package ID; it does not download or run anything.' +
        (me ? '' : ' Create a profile on the Account page to keep install marks across visits.');
      try {
        await navigator.clipboard.writeText(pkg.slug);
        if (status) {
          status.textContent = `Package ID “${pkg.slug}” copied. ${message}`;
          status.classList.add('is-ok');
        }
      } catch {
        if (status) status.textContent = message;
      }
      return;
    }
    store?.write(ptable('installs'), { ...store.read(ptable('installs'), {}), [pkg.slug]: Date.now() });
    accounts?.remote?.installPkg(pkg.slug, true);
    syncInstall();
    if (status) status.classList.add('is-ok');
  });
  syncInstall();

  /* Save-to-collection toggle next to install. */
  const save = $('[data-save]', detail);
  if (save) {
    const syncSave = () => {
      const saved = store ? store.has(ptable('saved'), pkg.slug) : false;
      save.classList.toggle('is-saved', saved);
      save.setAttribute('aria-pressed', String(saved));
      const label = save.querySelector('[data-save-label]');
      if (label) label.textContent = saved ? 'Saved' : 'Save';
    };
    save.addEventListener('click', () => {
      const on = !store.has(ptable('saved'), pkg.slug);
      store?.toggle(ptable('saved'), pkg.slug);
      accounts?.remote?.savePkg(pkg.slug, on);
      syncSave();
    });
    syncSave();
  }
})();
