/* Forum: a local database of threads, live search, and a reply flow that
   persists to the browser's store. Reading is open; posting opens with the
   community launch — until then every vote and reply stays on this device. */
(function () {
  'use strict';

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  const store = window.ALPHA0_STORE;
  const accounts = window.ALPHA0_ACCOUNTS;
  const MODE = () => accounts?.mode?.() ?? 'local';
  const remote = () => accounts?.remote;
  const threads = Array.isArray(window.ALPHA0_THREADS) ? window.ALPHA0_THREADS : [];
  const byslug = new Map(threads.map((thread) => [thread.slug, thread]));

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
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };

  const escape_ = (value) => {
    const span = document.createElement('span');
    span.textContent = value;
    return span;
  };

  /* ------------------------------------------------------------------ */
  /* Thread search                                                       */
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
          ? `Showing ${visible} of ${rows.length} live threads for “${search.value.trim()}”.`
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
  /* New thread dialog                                                   */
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

    if (store) store.append('drafts', 'thread', { title, body, category, saved: new Date().toISOString() });
    toast($('[data-thread-form-status]', threadForm), 'Draft saved to this browser. Posting opens with accounts.');
    close(threadDialog);
    if (status) status.textContent = 'Your draft is saved. Sign-in and posting open with the community launch.';
  });

  /* ------------------------------------------------------------------ */
  /* Thread detail: render from the database by ?tid=                    */
  /* ------------------------------------------------------------------ */
  const postList = $('[data-post-list]');
  const detail = $('.thread-detail');
  if (!postList || !detail || !threads.length) return;

  const params = new URLSearchParams(window.location.search);
  const thread = byslug.get(params.get('tid')) || threads[0];
  const slug = thread.slug;

  const setText = (selector, value) => {
    for (const node of $$(selector, detail)) node.textContent = value;
  };

  const number_ = (value) => (value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value));

  const renderThread = () => {
    document.title = `${thread.title} — Alpha0 Forum`;
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', `${thread.title}: a live Alpha0 forum thread in ${thread.room}.`);

    setText('[data-t-room]', thread.room);
    setText('[data-t-crumb]', thread.title.length > 28 ? `${thread.title.slice(0, 28)}…` : thread.title);
    setText('[data-t-eyebrow]', `${thread.room} · ${thread.status}`);
    setText('[data-t-title]', thread.title);
    setText('[data-t-byline]', `${thread.author} · ${thread.activity} ago · ${number_(thread.views)} views`);

    const tags = $('[data-t-tags]', detail);
    if (tags) {
      tags.replaceChildren();
      for (const tag of thread.tags) {
        const item = document.createElement('span');
        item.className = 'tag';
        item.textContent = tag;
        tags.append(item);
      }
    }

    const opBody = $('[data-t-op]', detail);
    if (opBody) {
      opBody.replaceChildren();
      for (const paragraph of thread.op) {
        const node = document.createElement('p');
        node.textContent = paragraph;
        opBody.append(node);
      }
      if (thread.op_code) {
        const pre = document.createElement('pre');
        pre.className = 'code-block';
        const code = document.createElement('code');
        code.textContent = thread.op_code;
        pre.append(code);
        opBody.append(pre);
      }
      if (thread.op_outro) {
        const node = document.createElement('p');
        node.textContent = thread.op_outro;
        opBody.append(node);
      }
      const opVote = $('[data-op-post] [data-votes]');
      if (opVote) opVote.textContent = String(Math.max(1, Math.round(thread.views / 90)));
    }

    const facts = $('[data-t-facts]', detail);
    if (facts) {
      facts.replaceChildren();
      const entries = [
        ['Room', thread.room],
        ['Started', `${thread.activity} ago`],
        ['Replies', String(thread.replies.length + (store ? ((store.read('replies', {})[slug] || []).length) : 0))],
        ['Views', number_(thread.views)],
        ['Status', thread.status],
      ];
      for (const [term, description] of entries) {
        const wrap = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = term;
        dd.textContent = description;
        wrap.append(dt, dd);
        facts.append(wrap);
      }
    }

    const related = $('[data-t-related]', detail);
    if (related) {
      related.replaceChildren();
      const others = threads.filter((item) => item.slug !== slug);
      const sameRoomFirst = [...others].sort((a, b) => (b.room === thread.room) - (a.room === thread.room));
      for (const item of sameRoomFirst.slice(0, 3)) {
        const link = document.createElement('a');
        link.className = 'related-thread';
        link.href = `forum-thread.html?tid=${item.slug}`;
        link.textContent = item.title;
        related.append(link);
      }
    }

    renderReplies();
    if (MODE() === 'server') renderServerReplies();
    else renderStoredReplies();
    bindVotes();
    updateReplyCount();
  };

  /* Posts -------------------------------------------------------------- */
  const postKey = (index) => `${slug}#${index}`;

  const PALETTE = ['#62d7c2', '#9be9da', '#3eb9a6', '#a9eee2', '#7fe3cf', '#c5c7cf'];
  const colorFor = (name) => {
    let sum = 0;
    for (const char of String(name || '')) sum = (sum + char.charCodeAt(0)) % 997;
    return PALETTE[sum % PALETTE.length];
  };

  const buildPost = (reply, index) => {
    const article = document.createElement('article');
    article.className = 'post';
    article.dataset.postId = String(index);

    const header = document.createElement('header');
    header.className = 'post-head';

    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.style.setProperty('--avatar', reply.color || colorFor(reply.author));
    avatar.textContent = reply.initials || reply.author.slice(0, 2).toUpperCase();

    const person = document.createElement('div');
    const personName = document.createElement('b');
    personName.textContent = reply.author;
    const meta = document.createElement('small');
    meta.textContent = `${reply.role || 'Member'} · ${reply.time}`;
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
    voteCount.textContent = String(reply.votes ?? 1);
    vote.append(voteButton, voteCount);

    header.append(avatar, person, vote);

    const bodyWrap = document.createElement('div');
    bodyWrap.className = 'post-body';
    if (reply.replyTo) {
      const note = document.createElement('p');
      note.className = 'reply-note';
      note.textContent = `↳ replying to @${reply.replyTo}`;
      bodyWrap.append(note);
    }
    const paragraph = document.createElement('p');
    paragraph.textContent = reply.body;
    bodyWrap.append(paragraph);

    const footer = document.createElement('footer');
    footer.className = 'post-foot';
    const replyButton = document.createElement('button');
    replyButton.type = 'button';
    replyButton.className = 'text-button';
    replyButton.dataset.replyTo = reply.author;
    replyButton.textContent = 'Reply';
    const report = document.createElement('span');
    report.textContent = 'Report';
    footer.append(replyButton, report);

    if (reply.replyTo) article.classList.add('is-nested');
    article.append(header, bodyWrap, footer);
    return article;
  };

  const renderReplies = () => {
    postList.replaceChildren();
    thread.replies.forEach((reply, index) => {
      postList.append(buildPost(reply, index));
    });
  };

  const renderStoredReplies = () => {
    if (!store) return;
    const stored = store.read('replies', {})[slug] || [];
    stored.forEach((entry, index) => {
      postList.append(
        buildPost(
          {
            author: entry.name,
            role: entry.uid ? `${accounts?.current()?.tier ?? 'Member'} · you` : 'You · local',
            time: entry.when,
            body: entry.body,
            votes: 1,
            color: entry.color,
            replyTo: entry.replyTo,
          },
          `local-${index}`
        )
      );
    });
  };

  /* Votes -------------------------------------------------------------- */
  const bindVotes = () => {
    for (const counter of $$('[data-votes]', detail)) counter.dataset.base = counter.textContent;

    const applyState = (button, voted) => {
      const count = button.parentElement?.querySelector('[data-votes]');
      if (voted && count) count.textContent = String(Number(count.dataset.base) + 1);
      if (!voted && count && button.classList.contains('is-voted')) {
        count.textContent = count.dataset.base;
      }
      button.classList.toggle('is-voted', voted);
      button.setAttribute('aria-pressed', String(voted));
    };

    /* Server-mode votes: one vote per user, counted on the server. */
    if (MODE() === 'server') {
      void remote().fetchVoteCounts(slug).then(({ counts, mine }) => {
        for (const button of $$('[data-vote]', detail)) {
          const postId = button.closest('[data-post-id]')?.dataset.postId ?? 'op';
          applyState(button, Boolean(mine[postId]));
          const count = button.parentElement?.querySelector('[data-votes]');
          if (count) count.textContent = String(Number(count.dataset.base) + Number(counts[postId] ?? 0));
          button.addEventListener('click', () => {
            const nowVoted = !button.classList.contains('is-voted');
            applyState(button, nowVoted);
            remote().toggleVote(slug, postId);
          });
        }
      });
      return;
    }

    for (const button of $$('[data-vote]', detail)) {
      const postId = button.closest('[data-post-id]')?.dataset.postId ?? 'op';
      const key = postKey(postId);
      const voted = store ? store.has('votes', key) : false;
      if (voted) applyState(button, true);

      button.addEventListener('click', () => {
        const nowVoted = store ? store.toggle('votes', key) : !button.classList.contains('is-voted');
        applyState(button, nowVoted);
      });
    }
  };

  const updateReplyCount = () => {
    const divider = $('.post-divider span');
    if (!divider) return;
    const stored = MODE() === 'server'
      ? Number(divider.dataset.serverCount || 0)
      : store ? (store.read('replies', {})[slug] || []).length : 0;
    divider.textContent = `${thread.replies.length + stored} replies`;
  };

  /* Server replies: the conversation stored in the Alpha0 database. */
  const renderServerReplies = () => {
    void remote().fetchReplies(slug).then((rows) => {
      rows.forEach((row, index) => {
        const then = new Date(row.at);
        const elapsed = Date.now() - then.getTime();
        const when = elapsed < 90_000 ? 'just now' : elapsed < 3_600_000 ? `${Math.round(elapsed / 60_000)} min ago` : then.toLocaleString();
        postList.append(
          buildPost(
            {
              author: row.name,
              role: row.mine ? 'You · synced' : 'Member · synced',
              time: when,
              body: row.body,
              votes: 1,
              color: row.color,
              replyTo: row.replyTo,
            },
            `srv-${index}`
          )
        );
      });
      const divider = $('.post-divider span');
      if (divider) divider.dataset.serverCount = String(rows.length);
      updateReplyCount();
    });
  };

  /* Reply composer ------------------------------------------------------ */
  const replyForm = $('[data-reply-form]');
  const replyBody = $('[data-reply-body]');
  const replyName = $('#reply-name');
  const identity = $('[data-reply-identity]');
  const targetChip = $('[data-reply-target]');
  let replyTarget = null;

  const paintIdentity = () => {
    if (!identity) return;
    const me = accounts?.current();
    identity.replaceChildren();
    if (me) {
      const label = document.createElement('span');
      label.textContent = `Posting as ${me.name} (@${me.handle})`;
      const badge = document.createElement('span');
      badge.className = 'identity-badge';
      badge.textContent = me.tier;
      identity.append(label, badge);
    } else {
      const label = document.createElement('span');
      label.textContent = 'Posting as a guest — replies stay in this browser. ';
      const link = document.createElement('a');
      link.href = 'auth.html';
      link.textContent = 'Create a profile';
      identity.append(label, link);
    }
    if (replyName) replyName.hidden = Boolean(accounts?.current());
  };
  paintIdentity();
  document.addEventListener('alpha0:auth', paintIdentity);

  const setReplyTarget = (author) => {
    replyTarget = author;
    if (!targetChip) return;
    targetChip.hidden = !author;
    if (author) {
      targetChip.replaceChildren();
      targetChip.append(document.createTextNode(`↳ replying to @${author}`));
      const clear = document.createElement('span');
      clear.className = 'reply-target-clear';
      clear.textContent = ' ×';
      targetChip.append(clear);
    }
  };
  targetChip?.addEventListener('click', () => setReplyTarget(null));

  for (const button of $$('[data-reply-to]', detail)) {
    button.addEventListener('click', () => {
      const author = button.dataset.replyTo;
      setReplyTarget(author);
      if (!replyBody) return;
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
    const me = accounts?.current();
    const name = me ? me.name : (replyName?.value.trim() || 'You').slice(0, 40);
    const when = 'just now';
    const replyTo = replyTarget || undefined;

    const article = buildPost(
      {
        author: name,
        role: me ? `${me.tier} · you` : 'You · local',
        time: when,
        body,
        votes: 1,
        color: me?.color,
        replyTo,
      },
      `local-new`
    );
    postList.append(article);
    setReplyTarget(null);
    bindVotes();
    // Restore base counters for the new post.
    const newCounter = article.querySelector('[data-votes]');
    if (newCounter) newCounter.dataset.base = newCounter.textContent;

    if (MODE() === 'server' && me) remote().postReply(slug, { body, replyTo: replyTarget || null });
    if (store) {
      store.append('replies', slug, {
        name,
        handle: me?.handle,
        uid: me?.id,
        color: me?.color,
        body,
        replyTo,
        at: new Date().toISOString(),
        when,
      });
      store.trim('replies', slug, 50);
      store.append('drafts', `${slug}|reply`, { body, saved: new Date().toISOString() });
    }

    updateReplyCount();
    toast(
      $('[data-reply-status]', replyForm),
      MODE() === 'server'
        ? 'Reply posted to the Alpha0 server and synced to your account.'
        : 'Reply saved to this browser’s local database. Posting opens with accounts.'
    );
    replyForm.reset();
    article.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
  });

  /* Render once per mode: the server probe settles after first paint, so
     re-render exactly once when the mode flips to 'server' — never twice,
     or vote handlers would bind twice and toggle votes off again. */
  let renderedMode = null;
  const renderForMode = () => {
    const mode = MODE();
    if (renderedMode === mode) return;
    renderedMode = mode;
    renderThread();
  };
  renderForMode();
  document.addEventListener('alpha0:mode', renderForMode);
})();
