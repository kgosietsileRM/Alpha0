/* Alpha0 search: one field over pages, packages and threads.
   Everything is indexed client-side from the local database bundles. */
(function () {
  'use strict';

  const out = document.querySelector('[data-search-results]');
  const input = document.querySelector('[data-search-input]');
  const count = document.querySelector('[data-search-count]');
  if (!out || !input) return;

  let pages = [];
  try {
    const island = document.getElementById('search-pages');
    if (island) pages = JSON.parse(island.textContent);
  } catch {
    pages = [];
  }

  const packages = Array.isArray(window.ALPHA0_PACKAGES) ? window.ALPHA0_PACKAGES : [];
  const threads = Array.isArray(window.ALPHA0_THREADS) ? window.ALPHA0_THREADS : [];

  const tokenise = (query) => query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (haystacks, tokens) => tokens.every((token) => haystacks.some((stack) => stack.includes(token)));

  const row = (href, kind, title, meta) => {
    const link = document.createElement('a');
    link.className = 'result-row';
    link.href = href;
    const badge = document.createElement('span');
    badge.className = 'result-type';
    badge.textContent = kind;
    const main = document.createElement('span');
    main.className = 'result-main';
    const title_ = document.createElement('h3');
    title_.textContent = title;
    const meta_ = document.createElement('p');
    meta_.textContent = meta;
    main.append(title_, meta_);
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    arrow.setAttribute('class', 'ico');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-arrow');
    arrow.append(use);
    link.append(badge, main, arrow);
    return link;
  };

  const group = (label, items) => {
    if (!items.length) return null;
    const section = document.createElement('section');
    section.className = 'result-group';
    const head = document.createElement('header');
    head.className = 'group-head';
    head.textContent = label;
    section.append(head);
    for (const item of items) section.append(item);
    return section;
  };

  const run = () => {
    const query = input.value.trim();
    const tokens = tokenise(query);
    out.replaceChildren();

    if (!tokens.length) {
      count.textContent = `${pages.length} pages · ${packages.length} packages · ${threads.length} threads in the index.`;
      return;
    }

    const pageHits = pages
      .filter((page) => hits([page.title.toLowerCase(), page.blurb.toLowerCase(), (page.keywords || []).join(' ').toLowerCase(), page.url.toLowerCase()], tokens))
      .map((page) => row(page.url, 'Page', page.title, page.blurb));

    const packageHits = packages
      .filter((pkg) =>
        hits(
          [pkg.name.toLowerCase(), pkg.author.toLowerCase(), pkg.category.toLowerCase(), pkg.blurb.toLowerCase(), pkg.tags.join(' ').toLowerCase()],
          tokens
        )
      )
      .sort((a, b) => {
        const starts = (pkg) => (pkg.name.toLowerCase().startsWith(tokens[0]) ? 0 : 1);
        return starts(a) - starts(b);
      })
      .map((pkg) => row(`marketplace-package.html?pkg=${pkg.slug}`, 'Package', pkg.name, `by ${pkg.author} · ${pkg.category} · ${pkg.price}`));

    const threadHits = threads
      .filter((thread) =>
        hits(
          [
            thread.title.toLowerCase(),
            thread.room.toLowerCase(),
            thread.tags.join(' ').toLowerCase(),
            thread.author.toLowerCase(),
            thread.op.join(' ').toLowerCase(),
            thread.replies.map((reply) => reply.body).join(' ').toLowerCase(),
          ],
          tokens
        )
      )
      .map((thread) => row(`forum-thread.html?tid=${thread.slug}`, 'Thread', thread.title, `${thread.room} · ${thread.replies.length} replies · by ${thread.author}`));

    const total = pageHits.length + packageHits.length + threadHits.length;
    count.textContent = total
      ? `${total} result${total === 1 ? '' : 's'} for “${query}”.`
      : `Nothing for “${query}”. Try fewer words.`;

    for (const section of [
      group('Pages', pageHits),
      group('Packages', packageHits),
      group('Threads', threadHits),
    ]) {
      if (section) out.append(section);
    }
  };

  const form = document.querySelector('[data-search-form]');
  form?.addEventListener('submit', (event) => event.preventDefault());
  /* Debounce typing: the index is small, but this keeps keystrokes cheap. */
  let debounce = null;
  input.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(run, 120);
  });

  /* Keyboard: "/" or Ctrl/Cmd+K focuses the field; Escape clears; the
     arrow keys walk the result rows like a command palette. */
  const rows = () => [...out.querySelectorAll('.result-row')];
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const list = rows();
      if (!list.length) return;
      event.preventDefault();
      const current = list.indexOf(document.activeElement);
      const next = event.key === 'ArrowDown'
        ? Math.min(list.length - 1, current + 1)
        : Math.max(0, current - 1);
      list[current === -1 ? 0 : next].focus();
    } else if (event.key === 'Escape' && input.value) {
      input.value = '';
      run();
    }
  });
  document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === 'k') {
      event.preventDefault();
      input.focus();
      input.select();
    } else if (event.key === '/' && document.activeElement !== input && !/^(input|textarea|select)$/i.test(document.activeElement?.tagName || '')) {
      event.preventDefault();
      input.focus();
    }
  });

  run();

  /* Deep link: /search.html?q=storyboard runs the query on arrival. */
  const initial = new URLSearchParams(window.location.search).get('q');
  if (initial) {
    input.value = initial;
    run();
    input.focus();
  }
})();
