/* Forum: local search, a draft composer and a preview reply flow.
   There is no account system or server here; nothing is posted anywhere. */
(function () {
  'use strict';

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

  const scrollBehavior = () =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth';

  const toast = (output, message) => {
    if (!output) return;
    output.textContent = message;
    output.classList.add('is-ok');
  };

  const open = (dialog) => {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };

  const close = (dialog) => {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };

  const saveDraft = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* Private mode and sandboxed frames can refuse storage. */
    }
  };

  /* ------------------------------------------------------------------ */
  /* Thread search                                                      */
  /* ------------------------------------------------------------------ */
  const search = $('[data-thread-search]');
  const rows = $$('[data-thread]');
  const status = $('[data-thread-status]');
  const empty = $('[data-thread-empty]');
  const clear = $('[data-clear-thread-search]');

  if (search && rows.length) {
    const apply = () => {
      const query = search.value.toLowerCase().trim();
      let visible = 0;
      for (const row of rows) {
        const haystack = `${row.dataset.title} ${row.dataset.category} ${row.textContent}`.toLowerCase();
        const show = !query || haystack.includes(query);
        row.hidden = !show;
        if (show) visible += 1;
      }
      if (status) {
        status.textContent = query
          ? `Showing ${visible} of ${rows.length} recent threads for “${search.value.trim()}”.`
          : 'Showing the latest across every room.';
      }
      if (empty) empty.hidden = visible !== 0;
    };

    search.addEventListener('input', apply);
    $('[data-forum-search]')?.addEventListener('submit', (event) => {
      event.preventDefault();
      apply();
    });
    clear?.addEventListener('click', () => {
      search.value = '';
      apply();
      search.focus();
    });
    apply();
  }

  /* ------------------------------------------------------------------ */
  /* New thread dialog                                                  */
  /* ------------------------------------------------------------------ */
  const threadDialog = $('#new-thread-dialog');
  for (const button of $$('[data-new-thread]')) {
    button.addEventListener('click', () => open(threadDialog));
  }

  const threadForm = $('[data-thread-form]');
  threadForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(threadForm);
    const title = String(data.get('title') ?? '').trim();
    const body = String(data.get('body') ?? '').trim();
    const category = String(data.get('category') ?? 'Help & Troubleshooting');
    if (!title || !body) return;

    saveDraft('alpha0-thread-draft', { title, body, category, saved: new Date().toISOString() });
    toast($('[data-thread-form-status]', threadForm), 'Draft saved in this browser. Posting opens with accounts.');
    close(threadDialog);
    if (status) status.textContent = 'Your draft is saved. Sign-in and posting open with the community launch.';
  });

  /* ------------------------------------------------------------------ */
  /* Thread detail: votes, replies and reply-to                          */
  /* ------------------------------------------------------------------ */
  const postList = $('[data-post-list]');
  if (!postList) return;

  for (const button of $$('[data-vote]')) {
    button.addEventListener('click', () => {
      const voted = button.classList.toggle('is-voted');
      const count = button.parentElement?.querySelector('[data-votes]');
      if (count) count.textContent = String(Math.max(0, Number(count.textContent) + (voted ? 1 : -1)));
      button.setAttribute('aria-pressed', String(voted));
    });
  }

  const replyForm = $('[data-reply-form]');
  const replyBody = $('[data-reply-body]');
  const replyName = $('#reply-name');

  for (const button of $$('[data-reply-to]')) {
    button.addEventListener('click', () => {
      if (!replyBody) return;
      const author = button.dataset.replyTo;
      if (!replyBody.value.includes(`@${author}`)) {
        replyBody.value = `@${author} ${replyBody.value}`.trim();
      }
      replyBody.focus();
      replyBody.setSelectionRange(replyBody.value.length, replyBody.value.length);
      replyBody.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    });
  }

  replyForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const body = replyBody?.value.trim() ?? '';
    if (!body) {
      replyBody?.focus();
      return;
    }
    const name = (replyName?.value.trim() || 'You').slice(0, 40);

    const article = document.createElement('article');
    article.className = 'post';

    const header = document.createElement('header');
    header.className = 'post-head';

    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.style.setProperty('--avatar', '#62d7c2');
    avatar.textContent = name.slice(0, 2).toUpperCase();

    const person = document.createElement('div');
    const personName = document.createElement('b');
    personName.textContent = name;
    const meta = document.createElement('small');
    meta.textContent = 'Member · just now';
    person.append(personName, meta);

    const vote = document.createElement('span');
    vote.className = 'post-vote';
    const voteButton = document.createElement('button');
    voteButton.type = 'button';
    voteButton.dataset.vote = '';
    voteButton.setAttribute('aria-label', 'Upvote post');
    voteButton.textContent = '▲';
    const voteCount = document.createElement('span');
    voteCount.dataset.votes = '';
    voteCount.textContent = '1';
    vote.append(voteButton, voteCount);

    header.append(avatar, person, vote);

    const bodyWrap = document.createElement('div');
    bodyWrap.className = 'post-body';
    const paragraph = document.createElement('p');
    paragraph.textContent = body;
    bodyWrap.append(paragraph);

    const footer = document.createElement('footer');
    footer.className = 'post-foot';
    const reply = document.createElement('button');
    reply.type = 'button';
    reply.className = 'text-button';
    reply.dataset.replyTo = name;
    reply.textContent = 'Reply';
    const report = document.createElement('span');
    report.textContent = 'Report';
    footer.append(reply, report);

    article.append(header, bodyWrap, footer);
    postList.append(article);

    voteButton.addEventListener('click', () => {
      const voted = voteButton.classList.toggle('is-voted');
      voteCount.textContent = String(Math.max(0, Number(voteCount.textContent) + (voted ? 1 : -1)));
      voteButton.setAttribute('aria-pressed', String(voted));
    });
    reply.addEventListener('click', () => {
      if (!replyBody) return;
      replyBody.value = `@${name} ${replyBody.value}`.trim();
      replyBody.focus();
    });

    const divider = $('.post-divider span');
    if (divider) divider.textContent = `${postList.children.length} replies`;
    toast($('[data-reply-status]', replyForm), 'Reply added locally for this preview. Sign-in and posting open with the community launch.');
    saveDraft('alpha0-reply-draft', { thread: document.title, body, saved: new Date().toISOString() });
    replyForm.reset();
    article.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
  });
})();
