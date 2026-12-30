/* Alpha0 accounts: local profiles that live in this browser only.
   No server, no sync, no tracking — the site is static by design.
   A profile powers your forum identity, saved packages and install
   marks. Passwords are hashed (SHA-256, with a portable fallback)
   and never leave the device, because nothing leaves the device. */
(function () {
  'use strict';

  const store = window.ALPHA0_STORE;
  if (!store) return;

  const USERS = 'users';
  const SESSION = 'session';
  const FAILS = 'authfails';
  const AUDIT = 'audit';
  const PALETTE = ['#62d7c2', '#9be9da', '#3eb9a6', '#a9eee2', '#7fe3cf', '#c5c7cf'];
  const FAIL_LIMIT = 5;
  const FAIL_WINDOW = 10 * 60_000;
  const LOCKOUT = 5 * 60_000;
  const SESSION_TTL = 30 * 86_400_000;
  const SESSION_TOUCH = 3_600_000;

  /* Length-independent comparison so password checks do not leak timing. */
  const equal = (left, right) => {
    const a = String(left);
    const b = String(right);
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  };

  /* Brute-force throttle per email: FAIL_LIMIT wrong passwords inside
     FAIL_WINDOW lock sign-in for LOCKOUT. */
  const failRecord = (email) => store.read(FAILS, {})[email] ?? null;
  const lockoutFor = (email) => {
    const record = failRecord(email);
    if (record && record.until > Date.now()) return Math.max(1, Math.ceil((record.until - Date.now()) / 60_000));
    return 0;
  };
  const pruneFails = (email) => {
    const all = store.read(FAILS, {});
    const record = all[email];
    if (!record) return;
    if (record.until && record.until <= Date.now()) {
      delete all[email];
      store.write(FAILS, all);
    } else if (!record.until && Date.now() - record.first > FAIL_WINDOW) {
      delete all[email];
      store.write(FAILS, all);
    }
  };
  const recordFail = (email) => {
    const all = store.read(FAILS, {});
    const record = all[email] ?? { n: 0, first: Date.now(), until: 0 };
    record.n += 1;
    if (record.n >= FAIL_LIMIT) record.until = Date.now() + LOCKOUT;
    all[email] = record;
    store.write(FAILS, all);
    if (record.until) audit('sign-in locked', email);
    return record;
  };
  const clearFails = (email) => {
    const all = store.read(FAILS, {});
    if (all[email]) {
      delete all[email];
      store.write(FAILS, all);
    }
  };

  /* Storage health: private modes and sandboxed frames can block writes.
     Never pretend otherwise — say it plainly. */
  const storageWorks = (() => {
    try {
      window.localStorage.setItem('__a0probe', '1');
      window.localStorage.removeItem('__a0probe');
      return true;
    } catch { return false; }
  })();

  /* Security audit trail: a small ring buffer of what happened on this device. */
  const wipe = (table) => {
    try { localStorage.removeItem(`alpha0.db.${table}`); } catch { /* fine */ }
  };

  const audit = (kind, detail = '') => {
    const list = store.read(AUDIT, []);
    list.unshift({ kind, detail, at: new Date().toISOString() });
    store.write(AUDIT, list.slice(0, 12));
    document.dispatchEvent(new CustomEvent('alpha0:audit'));
  };

  const digest = async (text) => {
    try {
      if (window.crypto && window.crypto.subtle) {
        const bytes = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      }
    } catch {
      /* Fall through to the portable hash below. */
    }
    let hash = 5381;
    for (const char of `alpha0:${text}`) hash = ((hash << 5) + hash + char.charCodeAt(0)) >>> 0;
    return `djb2-${hash.toString(16)}`;
  };

  const slugify = (value) =>
    value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'member';

  const users = () => store.read(USERS, {});
  const session = () => store.read(SESSION, null);

  let expiryAnnounced = false;
  const current = () => {
    if (remoteUser) return remoteUser;
    const active = session();
    if (!active) return null;
    const user = users()[active.uid] ?? null;
    if (!user) return null;
    const age = Date.now() - (active.at || 0);
    if (age > SESSION_TTL) {
      store.write(SESSION, null);
      audit('session expired', user.email);
      if (!expiryAnnounced) {
        expiryAnnounced = true;
        setTimeout(notify, 0);
      }
      return null;
    }
    if (age > SESSION_TOUCH) store.write(SESSION, { ...active, at: Date.now() });
    return user;
  };

  /* Personal tables are namespaced per account: saved.<uid>, installs.<uid>. */
  const table = (name) => {
    const me = remoteUser ?? current();
    return me ? `${name}.${me.id}` : name;
  };

  const menuEl = () => document.querySelector('[data-account-menu]');
  const closeMenu = () => {
    const wrap = document.querySelector('.account-menu-wrap');
    if (!wrap) return;
    wrap.classList.remove('is-open');
    const menu = wrap.querySelector('[data-account-menu]');
    const chip = wrap.querySelector('[data-account-chip]');
    if (menu) menu.hidden = true;
    if (chip) chip.setAttribute('aria-expanded', 'false');
  };

  /* One-time menu wiring: click toggles, outside click and Escape close,
     an auth change repaints the contents. */
  document.addEventListener('click', (event) => {
    const wrap = document.querySelector('.account-menu-wrap');
    if (!wrap) return;
    const chip = wrap.querySelector('[data-account-chip]');
    const menu = wrap.querySelector('[data-account-menu]');
    if (!chip || !menu) return;
    if (chip.contains(event.target)) {
      const opening = menu.hidden;
      menu.hidden = !opening;
      wrap.classList.toggle('is-open', opening);
      chip.setAttribute('aria-expanded', String(opening));
      if (opening) menu.querySelector('.menu-item')?.focus();
    } else if (!menu.contains(event.target)) {
      closeMenu();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeMenu();
      return;
    }
    const menu = document.querySelector('[data-account-menu]');
    if (!menu || menu.hidden) return;
    const items = [...menu.querySelectorAll('.menu-item')];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown'
        ? items[(index + 1 + items.length) % items.length]
        : items[(index - 1 + items.length) % items.length];
      next.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  });

  const paintChip = () => {
    const node = document.querySelector('[data-account-chip]');
    if (!node) return;
    const menu = menuEl();
    const me = current();
    node.replaceChildren();
    node.title = me ? `${me.name} · @${me.handle}` : 'Account';
    node.setAttribute('aria-label', me ? `Account: ${me.name}` : 'Account: sign in');
    node.classList.toggle('is-in', Boolean(me));
    node.classList.toggle('has-label', !me);
    const disc = document.createElement('span');
    disc.className = 'account-avatar';
    if (me && me.avatar) {
      const image = document.createElement('img');
      image.src = me.avatar;
      image.alt = '';
      disc.append(image);
      if (me.color) disc.style.setProperty('--avatar', me.color);
    } else if (me) {
      disc.style.setProperty('--avatar', me.color);
      disc.textContent = me.name.slice(0, 2).toUpperCase();
    } else {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ico');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-user');
      svg.append(use);
      disc.append(svg);
    }
    const label = document.createElement('span');
    label.className = 'account-label';
    label.textContent = me ? me.name : 'Sign in';
    node.append(disc, label);

    /* Dropdown menu: profile management one click away on every page. */
    if (menu) {
      menu.replaceChildren();
      const meNow = current();
      if (meNow) {
        const head = document.createElement('div');
        head.className = 'menu-head';
        const name = document.createElement('strong');
        name.textContent = meNow.name;
        const handle = document.createElement('small');
        handle.textContent = `@${meNow.handle} · ${meNow.tier}`;
        head.append(name, handle);
        const settings = document.createElement('a');
        settings.className = 'menu-item';
        settings.setAttribute('role', 'menuitem');
        settings.href = 'auth.html';
        settings.textContent = 'Account settings';
        const signout = document.createElement('button');
        signout.type = 'button';
        signout.className = 'menu-item menu-signout';
        signout.setAttribute('role', 'menuitem');
        signout.textContent = 'Sign out';
        signout.addEventListener('click', () => {
          closeMenu();
          void signOut();
        });
        menu.append(head, settings, signout);
      } else {
        const head = document.createElement('div');
        head.className = 'menu-head';
        head.append(Object.assign(document.createElement('strong'), { textContent: 'Browsing as a guest' }));
        const signin = document.createElement('a');
        signin.className = 'menu-item';
        signin.setAttribute('role', 'menuitem');
        signin.href = 'auth.html';
        signin.textContent = 'Sign in or create an account';
        menu.append(head, signin);
      }
      node.setAttribute('aria-expanded', 'false');
    }
  };

  /* Toasts: quiet confirmations at the bottom edge. Errors stay inline on
     their form; this is for the "it worked" moments. */
  const toast = (message, kind = 'ok') => {
    let holder = document.querySelector('[data-toasts]');
    if (!holder) {
      holder = document.createElement('div');
      holder.className = 'toasts';
      holder.setAttribute('data-toasts', '');
      holder.setAttribute('aria-live', 'polite');
      document.body.append(holder);
    }
    const node = document.createElement('div');
    node.className = `toast is-${kind}`;
    node.textContent = message;
    holder.append(node);
    requestAnimationFrame(() => node.classList.add('is-in'));
    setTimeout(() => {
      node.classList.remove('is-in');
      setTimeout(() => node.remove(), 300);
    }, 3400);
  };

  const copyText = async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      toast('Copied to the clipboard.', 'ok');
      return true;
    } catch {
      toast('Copy failed — select the code and copy by hand.', 'error');
      return false;
    }
  };

  const notify = () => {
    paintChip();
    document.dispatchEvent(new CustomEvent('alpha0:auth', { detail: current() }));
  };

  /* ---------------- remote server mode ----------------
     When the Alpha0 server answers /api/health, accounts, replies, votes
     and the library live in its SQLite database behind HttpOnly session
     cookies. localStorage stays as a paint mirror so every renderer keeps
     working unchanged. Without a server everything stays device-local. */
  let MODE = 'local';
  let remoteUser = null;
  const api = async (path, options = {}) => {
    const response = await fetch(path, {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      ...options,
    });
    const body = await response.json().catch(() => ({}));
    /* A 401 while we believed we were signed in means the session died on
       the server (revoked, expired, password change elsewhere). Mirror that
       state — but never on the profile-password endpoint, whose 401 simply
       means "wrong current password". */
    if (
      response.status === 401 &&
      remoteUser &&
      path !== '/api/profile/password' &&
      path !== '/api/recovery' &&
      path !== '/api/account' &&
      path !== '/api/profile/email' &&
      !path.startsWith('/api/auth/signin') &&
      !path.startsWith('/api/auth/signup')
    ) {
      remoteUser = null;
      notify();
    }
    return { status: response.status, ok: response.ok, body };
  };
  const remote = {
    savePkg: (slug, on) => void api(`/api/library/saved/${encodeURIComponent(slug)}`, { method: on ? 'PUT' : 'DELETE' }).catch(() => {}),
    installPkg: (slug, on) => void api(`/api/library/installs/${encodeURIComponent(slug)}`, { method: on ? 'PUT' : 'DELETE' }).catch(() => {}),
    toggleVote: (slug, post) => void api(`/api/threads/${encodeURIComponent(slug)}/votes`, { method: 'POST', body: JSON.stringify({ post }) }).catch(() => {}),
    postReply: (slug, reply) => void api(`/api/threads/${encodeURIComponent(slug)}/replies`, { method: 'POST', body: JSON.stringify(reply) }).catch(() => {}),
    fetchReplies: (slug) => api(`/api/threads/${encodeURIComponent(slug)}/replies`).then((out) => (out.ok && out.body.replies) || []).catch(() => []),
    fetchVoteCounts: (slug) => api(`/api/threads/${encodeURIComponent(slug)}/votes`).then((out) => (out.ok && out.body) || { counts: {}, mine: {} }).catch(() => ({ counts: {}, mine: {} })),
    changePassword: (currentPassword, nextPassword) =>
      api('/api/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword, nextPassword }) }),
    recover: (email, code, nextPassword) =>
      api('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email, code, nextPassword }) }),
    regenerateRecovery: (password) =>
      api('/api/recovery', { method: 'POST', body: JSON.stringify({ password }) }),
    revokeSession: (sid) =>
      api('/api/sessions/revoke', { method: 'POST', body: JSON.stringify({ sid }) }),
    changeEmail: (email, password) =>
      api('/api/profile/email', { method: 'POST', body: JSON.stringify({ email, password }) }),
    exportData: async () => {
      const response = await fetch('/api/export', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('export failed');
      return response.blob();
    },
    deleteAccount: (password) =>
      api('/api/account', { method: 'DELETE', body: JSON.stringify({ password }) }),
    revokeOthers: () => api('/api/sessions/revoke-others', { method: 'POST' }),
    sessions: () => api('/api/sessions').then((out) => (out.ok && out.body.sessions) || []).catch(() => []),
    fetchAudit: () => api('/api/audit').then((out) => (out.ok && out.body.audit) || []).catch(() => []),
    syncLibrary: async () => {
      if (MODE !== 'server' || !remoteUser) return;
      const out = await api('/api/library').catch(() => null);
      if (!out || !out.ok) return;
      const savedKey = `saved.${remoteUser.id}`;
      const installsKey = `installs.${remoteUser.id}`;
      const savedMap = {};
      for (const row of out.body.saved ?? []) savedMap[row.slug] = row.at;
      const installMap = {};
      for (const row of out.body.installs ?? []) installMap[row.slug] = row.at;
      store.write(savedKey, savedMap);
      store.write(installsKey, installMap);
    },
  };
  /* Re-validate the session when the tab regains focus so a revoked or
     expired server session is reflected without a reload. */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || MODE !== 'server') return;
    void api('/api/auth/session').then((out) => {
      if (!out.ok || !out.body.user) {
        if (remoteUser) {
          remoteUser = null;
          notify();
        }
      } else if (out.body.user.id !== remoteUser?.id) {
        remoteUser = out.body.user;
        void remote.syncLibrary();
        notify();
      }
    });
  });

  const bootstrapRemote = async () => {
    try {
      const control = new AbortController();
      const timer = setTimeout(() => control.abort(), 2500);
      const health = await fetch('/api/health', { signal: control.signal, headers: { Accept: 'application/json' } }).catch(() => null);
      clearTimeout(timer);
      if (!health || !health.ok) return;
      MODE = 'server';
      const session = await api('/api/auth/session');
      if (session.ok && session.body.user) {
        remoteUser = session.body.user;
        await remote.syncLibrary();
      }
      document.dispatchEvent(new CustomEvent('alpha0:mode', { detail: MODE }));
      notify();
    } catch {
      /* Stay in local mode. */
    }
  };

  const migratePersonal = (uid) => {
    for (const name of ['saved', 'installs']) {
      const guest = store.read(name, null);
      if (!guest) continue;
      const personal = store.read(`${name}.${uid}`, {});
      store.write(`${name}.${uid}`, { ...guest, ...personal });
    }
  };

  const signUp = async ({ name, email, password }) => {
    if (MODE === 'server') {
      const out = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name, email, password }) });
      if (!out.ok) return { ok: false, error: out.body.error ?? 'Could not create the account.' };
      remoteUser = out.body.user;
      await remote.syncLibrary();
      notify();
      return { ok: true, user: remoteUser, recoveryCode: out.body.recoveryCode };
    }
    const cleanName = String(name ?? '').trim();
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    if (cleanName.length < 2) return { ok: false, error: 'Tell us your name — two characters at least.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return { ok: false, error: 'That email does not look right.' };
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(String(password ?? ''))) {
      return { ok: false, error: 'Passwords need eight characters or more, with at least one letter and one number.' };
    }
    const map = users();
    if (Object.values(map).some((user) => user.email === cleanEmail)) {
      return { ok: false, error: 'An account with that email already exists on this device.' };
    }
    let handle = slugify(cleanName);
    const taken = new Set(Object.values(map).map((user) => user.handle));
    let counter = 2;
    while (taken.has(handle)) handle = `${slugify(cleanName)}-${counter++}`;
    const id = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const seed = [...cleanEmail].reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const user = {
      id,
      name: cleanName,
      handle,
      email: cleanEmail,
      hash: await digest(String(password)),
      color: PALETTE[seed % PALETTE.length],
      avatar: null,
      bio: '',
      joined: new Date().toISOString(),
      tier: 'Founding member',
    };
    map[id] = user;
    store.write(USERS, map);
    migratePersonal(id);
    clearFails(cleanEmail);
    store.write(SESSION, { uid: id, at: Date.now() });
    audit('profile created', cleanEmail);
    notify();
    return { ok: true, user };
  };

  const signIn = async ({ email, password }) => {
    if (MODE === 'server') {
      const out = await api('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email, password }) });
      if (!out.ok) return { ok: false, error: out.body.error ?? 'Could not sign in.' };
      remoteUser = out.body.user;
      await remote.syncLibrary();
      notify();
      return { ok: true, user: remoteUser };
    }
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    pruneFails(cleanEmail);
    const locked = lockoutFor(cleanEmail);
    if (locked) {
      return {
        ok: false,
        error: `Too many failed attempts. Sign-in for that email is locked for ${locked} more minute${locked === 1 ? '' : 's'}.`,
      };
    }
    const user = Object.values(users()).find((entry) => entry.email === cleanEmail);
    if (!user) return { ok: false, error: 'No account with that email on this device.' };
    if (!equal(user.hash, await digest(String(password)))) {
      const record = recordFail(cleanEmail);
      audit('failed sign-in', cleanEmail);
      const left = Math.max(0, FAIL_LIMIT - record.n);
      return {
        ok: false,
        error: record.until
          ? `Too many failed attempts. Sign-in is locked for 5 minutes.`
          : `Wrong password. ${left} attempt${left === 1 ? '' : 's'} left before a 5-minute lock.`,
      };
    }
    clearFails(cleanEmail);
    store.write(SESSION, { uid: user.id, at: Date.now() });
    audit('signed in', cleanEmail);
    notify();
    return { ok: true, user };
  };

  const signOut = async () => {
    if (MODE === 'server') {
      await api('/api/auth/signout', { method: 'POST' }).catch(() => {});
      remoteUser = null;
      notify();
      return;
    }
    const me = current();
    if (me) audit('signed out', me.email);
    store.write(SESSION, null);
    notify();
  };

  const update = async (patch) => {
    const me = current();
    if (!me) return { ok: false, error: 'Sign in first.' };
    if (MODE === 'server') {
      const out = await api('/api/profile', { method: 'PATCH', body: JSON.stringify(patch) });
      if (!out.ok) return { ok: false, error: out.body.error ?? 'Could not save the profile.' };
      remoteUser = out.body.user;
      notify();
      return { ok: true, user: remoteUser };
    }
    const map = users();
    const next = { ...me };
    if (patch.name !== undefined) {
      const value = String(patch.name).trim();
      if (value.length >= 2) next.name = value;
    }
    if (patch.bio !== undefined) next.bio = String(patch.bio).slice(0, 280);
    if (patch.color !== undefined && PALETTE.includes(patch.color)) next.color = patch.color;
    if (patch.avatar !== undefined) next.avatar = patch.avatar;
    map[me.id] = next;
    store.write(USERS, map);
    notify();
    return { ok: true, user: next };
  };

  const remove = async (password) => {
    const me = current();
    if (!me) return;
    if (MODE === 'server') {
      const out = await remote.deleteAccount(password).catch(() => ({ ok: false, body: { error: 'Could not reach the server.' } }));
      if (!out.ok) return out.body?.error ?? 'Deletion failed.';
      remoteUser = null;
      store.write(SESSION, null);
      notify();
      toast('Account deleted. Your forum replies stay, anonymized.', 'ok');
      return true;
    }
    const map = users();
    delete map[me.id];
    store.write(USERS, map);
    store.write(SESSION, null);
    notify();
    toast('Profile deleted from this device.', 'ok');
    return true;
  };

  /* ------------------------------------------------------------------ */
  /* Auth page (auth.html): sign up, sign in, profile, activity.         */
  /* ------------------------------------------------------------------ */
  const shrinkAvatar = (file) =>
    new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const image = new Image();
        image.onload = () => {
          const size = 96;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const context = canvas.getContext('2d');
          const scale = Math.max(size / image.width, size / image.height);
          context.drawImage(
            image,
            (size - image.width * scale) / 2,
            (size - image.height * scale) / 2,
            image.width * scale,
            image.height * scale
          );
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        };
        image.onerror = () => resolve(null);
        image.src = String(reader.result);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });

  const initAuthPage = () => {
    const panel = document.querySelector('[data-account-panel]') || document.querySelector('[data-auth-panel]');
    if (!panel) return;

    const signedOut = panel.querySelector('[data-auth-signed-out]');
    const signedIn = panel.querySelector('[data-auth-signed-in]');

    /* Tab switching for the entry card and the account center. */
    const wireTabs = (tabAttr, paneAttr) => {
      const tabs = [...panel.querySelectorAll(`[data-${tabAttr}]`)];
      const activate = (key) => {
        for (const tab of tabs) {
          const on = tab.dataset[tabAttr.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] === key;
          tab.setAttribute('aria-selected', String(on));
        }
        for (const pane of panel.querySelectorAll(`[data-${paneAttr}]`)) {
          pane.hidden = pane.dataset[paneAttr.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] !== key;
        }
      };
      for (const tab of tabs) tab.addEventListener('click', () => activate(tab.dataset[tabAttr.replace(/-([a-z])/g, (_, c) => c.toUpperCase())]));
      return activate;
    };
    wireTabs('auth-tab', 'auth-pane');
    wireTabs('acct-tab', 'acct-pane');

    /* Password visibility toggles. */
    for (const [toggle, input] of [
      ['data-pw-toggle', '[data-pw-input]'],
      ['data-signin-toggle', '[data-signin-pw]'],
      ['data-change-toggle', '[data-pw-new]'],
    ]) {
      const button = panel.querySelector(`[${toggle}]`);
      const field = panel.querySelector(input);
      if (!button || !field) continue;
      button.addEventListener('click', () => {
        const show = field.type === 'password';
        field.type = show ? 'text' : 'password';
        button.textContent = show ? 'Hide' : 'Show';
        button.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} password`);
        field.focus();
      });
    }

    /* Submit buttons show busy state while async work runs. */
    const busy = (button, label, running) => {
      if (!button) return;
      button.disabled = running;
      if (running) {
        button.dataset.label = button.textContent;
        button.textContent = label;
      } else if (button.dataset.label) {
        button.textContent = button.dataset.label;
      }
    };

    /* Say it plainly when this browser refuses storage. */
    const storageNote = panel.querySelector('[data-storage-note]');
    if (!storageWorks) {
      storageNote.hidden = false;
      storageNote.textContent =
        'This browser or preview refuses local storage, so device-local profile details cannot be kept here. Server accounts still work.';
    }

    const paint = () => {
      const me = current();
      signedOut.hidden = Boolean(me);
      signedIn.hidden = !me;
      if (!me) {
        if (recoverPane && !recoverPane.hidden) showRecover(false);
        return;
      }

      const avatar = panel.querySelector('[data-profile-avatar]');
      avatar.replaceChildren();
      if (me.avatar) {
        const image = document.createElement('img');
        image.src = me.avatar;
        image.alt = '';
        avatar.append(image);
      } else {
        avatar.style.setProperty('--avatar', me.color);
        avatar.textContent = me.name.slice(0, 2).toUpperCase();
      }
      panel.querySelector('[data-profile-name]').value = me.name;
      const nameView = panel.querySelector('[data-profile-name-view]');
      if (nameView) nameView.textContent = me.name;
      panel.querySelector('[data-profile-handle]').textContent = `@${me.handle}`;
      panel.querySelector('[data-profile-bio]').value = me.bio ?? '';
      panel.querySelector('[data-profile-meta]').textContent =
        `${me.tier} · joined ${new Date(me.joined).toLocaleDateString(undefined, { year: 'numeric', month: 'short' })}`;
      for (const swatch of panel.querySelectorAll('[data-color]')) {
        swatch.classList.toggle('is-active', swatch.dataset.color === me.color);
      }

      const replies = Object.values(store.read('replies', {})).reduce((acc, list) => acc + list.length, 0);
      const votes = Object.keys(store.read('votes', {})).length;
      const savedList = Object.keys(store.read(table('saved'), {}));
      const installed = Object.keys(store.read(table('installs'), {}));
      const put = (selector, value) => {
        const node = panel.querySelector(selector);
        if (node) node.textContent = String(value);
      };
      put('[data-stat-replies]', replies);
      put('[data-stat-votes]', votes);
      put('[data-stat-saved]', savedList.length);
      put('[data-stat-installed]', installed.length);

      const savedGrid = panel.querySelector('[data-saved-grid]');
      savedGrid.replaceChildren();
      const catalogue = Array.isArray(window.ALPHA0_PACKAGES) ? window.ALPHA0_PACKAGES : [];
      const rows = [
        ...savedList.map((slug) => [catalogue.find((pkg) => pkg.slug === slug), 'Saved']),
        ...installed
          .filter((slug) => !savedList.includes(slug))
          .map((slug) => [catalogue.find((pkg) => pkg.slug === slug), 'Installed']),
      ].filter(([pkg]) => pkg);
      if (!rows.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-note';
        empty.textContent = 'Nothing saved yet. Wander the marketplace and press Save.';
        savedGrid.append(empty);
      } else {
        for (const [pkg, kind] of rows) {
          const link = document.createElement('a');
          link.className = 'saved-package';
          link.href = `marketplace-package.html?pkg=${pkg.slug}`;
          const kindSpan = document.createElement('span');
          kindSpan.className = 'saved-kind';
          kindSpan.textContent = kind;
          const title = document.createElement('h3');
          title.textContent = pkg.name;
          const by = document.createElement('p');
          by.textContent = `by ${pkg.author} · ${pkg.price}`;
          link.append(kindSpan, title, by);
          savedGrid.append(link);
        }
      }
    };

    /* Reply trail: the conversations this profile has posted into. The
       painter fills it on load and again whenever auth state changes. */
    const paintTrail = () => {
      const box = panel.querySelector('[data-recent-replies]');
      if (!box) return;
      const me = current();
      if (!me) return;
      box.replaceChildren();
      const threadsList = Array.isArray(window.ALPHA0_THREADS) ? window.ALPHA0_THREADS : [];
      const mine = [];
      for (const [slug, entries] of Object.entries(store.read('replies', {}))) {
        for (const entry of entries) {
          if (entry.uid === me.id || (!entry.uid && entry.name === me.name)) {
            mine.push({ slug, at: entry.at || '', body: entry.body || '', when: entry.when || '' });
          }
        }
      }
      mine.sort((a, b) => (a.at < b.at ? 1 : -1));
      if (!mine.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-note';
        empty.textContent = 'No replies yet. The forum is one tap away.';
        box.append(empty);
      } else {
        for (const entry of mine.slice(0, 6)) {
          const thread = threadsList.find((item) => item.slug === entry.slug);
          const item = document.createElement('a');
          item.className = 'trail-row';
          item.href = `forum-thread.html?tid=${entry.slug}`;
          const title = document.createElement('h3');
          title.textContent = thread ? thread.title : entry.slug;
          const excerpt = document.createElement('p');
          excerpt.textContent = `${entry.when || 'Saved locally'} — ${entry.body.slice(0, 90)}${entry.body.length > 90 ? '…' : ''}`;
          item.append(title, excerpt);
          box.append(item);
        }
      }
    };
    paintTrail();
    document.addEventListener('alpha0:auth', paintTrail);

    /* Security card: live session + lockout facts and the audit trail. */
    const KINDS = {
      'profile created': 'Profile created',
      'signed in': 'Signed in',
      'signed out': 'Signed out',
      'failed sign-in': 'Failed sign-in attempt',
      'sign-in locked': 'Sign-in locked (too many attempts)',
      'session expired': 'Session expired after 30 idle days',
      'profile updated': 'Profile details changed',
      'profile deleted': 'Profile deleted',
      'reply posted': 'Reply posted',
      'package saved': 'Package saved',
      'package installed': 'Package installed',
    };
    const paintSecurity = () => {
      const serverMode = MODE === 'server';
      const sessionNote = panel.querySelector('[data-sec-session]');
      if (sessionNote) {
        if (serverMode) {
          sessionNote.textContent = current()
            ? 'Signed in on the Alpha0 server. Sessions lapse after 30 idle days and live in an HttpOnly cookie.'
            : 'Signed out of the Alpha0 server. Sessions lapse after 30 idle days.';
        } else {
          const me = current();
          const active = session();
          sessionNote.textContent = me && active
            ? `Signed in. Auto signs out after 30 idle days — last confirmed ${new Date(active.at).toLocaleString()}.`
            : 'Signed out. Sign-in auto-expires after 30 days of inactivity.';
        }
      }
      const passwordsNote = panel.querySelector('[data-sec-passwords]');
      if (passwordsNote) {
        passwordsNote.textContent = serverMode
          ? 'Scrypt-hashed on the Alpha0 server with a per-user salt and compared in constant time. Never stored raw.'
          : 'SHA-256 hashed in this browser. Never stored raw, never sent anywhere — there is no server to send to.';
      }
      const storageNote = panel.querySelector('[data-sec-storage]');
      if (storageNote) {
        storageNote.textContent = serverMode
          ? 'Profiles live in the Alpha0 server database. This browser holds only the session cookie.'
          : 'Profiles live under alpha0.db.* in this browser\'s localStorage. Clearing site data clears them.';
      }
      const lockNote = panel.querySelector('[data-sec-lock]');
      if (lockNote) {
        const email = String(panel.querySelector('[data-signin-form] input[type="email"]')?.value ?? '').trim().toLowerCase();
        const minutes = serverMode || !email ? 0 : lockoutFor(email);
        lockNote.textContent = minutes
          ? `Locked for ${minutes} more minute${minutes === 1 ? '' : 's'} for that email.`
          : 'Five wrong attempts lock sign-in for five minutes. Attempts reset on success.';
      }
      const list = panel.querySelector('[data-audit-list]');
      if (list) {
        list.replaceChildren();
        const entries = serverMode ? [] : store.read(AUDIT, []);
        if (!entries.length) {
          const empty = document.createElement('p');
          empty.className = 'empty-note';
          empty.textContent = 'Nothing logged yet on this device.';
          list.append(empty);
        } else {
          for (const entry of entries.slice(0, 8)) {
            const row = document.createElement('p');
            row.className = 'audit-row';
            const kind = document.createElement('b');
            kind.textContent = KINDS[entry.kind] ?? entry.kind;
            const meta = document.createElement('span');
            const then = new Date(entry.at);
            const elapsed = Date.now() - then.getTime();
            const ago = elapsed < 90_000 ? 'just now' : elapsed < 3_600_000 ? `${Math.round(elapsed / 60_000)} min ago` : then.toLocaleString();
            meta.textContent = `${ago}${entry.detail ? ` · ${entry.detail}` : ''}`;
            row.append(kind, meta);
            list.append(row);
          }
        }
      }
    };
    paintSecurity();
    document.addEventListener('alpha0:auth', paintSecurity);
    document.addEventListener('alpha0:audit', paintSecurity);
    document.addEventListener('alpha0:mode', paintSecurity);
    document.querySelector('[data-signin-form]')?.addEventListener('input', paintSecurity);
    /* Password change is a server capability; hide the form in local mode
       and point at the truth instead. */
    const passwordForm = panel.querySelector('[data-password-form]');
    const serverNote = panel.querySelector('[data-server-note]');
    const paintServerOnly = () => {
      const isServer = MODE === 'server';
      if (passwordForm) passwordForm.hidden = !isServer;
      if (serverNote) {
        serverNote.hidden = isServer;
        serverNote.textContent = 'Password management opens with the Alpha0 server. Device-local profiles have no passwords to change.';
      }
      if (isServer) paintDevices();
    };

    /* Devices pane: live session list from the server. */
    const deviceLabel = (ua) => {
      const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
      const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux|X11/.test(ua) ? 'Linux' : 'Unknown OS';
      return `${browser} · ${os}`;
    };
    const paintDevices = () => {
      if (MODE !== 'server' || !current()) return;
      const list = panel.querySelector('[data-device-list]');
      if (!list) return;
      list.replaceChildren();
      list.append(Object.assign(document.createElement('p'), { className: 'empty-note', textContent: 'Checking devices…' }));
      void remote.sessions().then((sessions) => {
        list.replaceChildren();
        if (!sessions.length) {
          list.append(Object.assign(document.createElement('p'), { className: 'empty-note', textContent: 'No active sessions found.' }));
          return;
        }
        for (const row of sessions) {
          const item = document.createElement('div');
          item.className = 'device-row';
          const icon = document.createElement('span');
          icon.className = 'device-icon';
          icon.textContent = row.current ? 'This device' : 'Device';
          const meta = document.createElement('div');
          meta.className = 'device-meta';
          const strong = document.createElement('strong');
          strong.textContent = deviceLabel(row.ua ?? '');
          const small = document.createElement('small');
          const seen = new Date(row.lastSeen);
          const elapsed = Date.now() - seen.getTime();
          const ago = elapsed < 90_000 ? 'active just now' : elapsed < 3_600_000 ? `active ${Math.max(1, Math.round(elapsed / 60_000))} min ago` : `active ${seen.toLocaleString()}`;
          const days = Math.max(0, Math.round((row.expires - Date.now()) / 86_400_000));
          small.textContent = `${ago} · signed in ${new Date(row.created).toLocaleDateString()}${row.ip ? ` · ${row.ip}` : ''} · expires in ${days} day${days === 1 ? '' : 's'}`;
          meta.append(strong, small);
          if (!row.current && row.sid) {
            const revoke = document.createElement('button');
            revoke.type = 'button';
            revoke.className = 'btn btn-ghost btn-sm device-revoke';
            revoke.textContent = 'Revoke';
            revoke.addEventListener('click', async () => {
              revoke.disabled = true;
              const out = await remote.revokeSession(row.sid).catch(() => ({ ok: false, body: { error: 'Could not reach the server.' } }));
              if (out.ok) {
                toast('That device was signed out.', 'ok');
                paintDevices();
              } else {
                revoke.disabled = false;
                toast(out.body?.error ?? 'Could not revoke that device.', 'error');
              }
            });
            item.append(revoke);
          }
          const badge = document.createElement('span');
          badge.className = 'device-badge';
          badge.textContent = row.current ? 'Current session' : 'Remote';
          item.append(icon, meta, badge);
          list.append(item);
        }
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.className = 'btn btn-outline';
        revoke.textContent = 'Sign out every other device';
        revoke.addEventListener('click', async () => {
          const out = await remote.revokeOthers().catch(() => null);
          revoke.textContent = out?.ok ? 'Revoked.' : 'Could not reach the server.';
          setTimeout(() => { revoke.textContent = 'Sign out every other device'; }, 2400);
          paintDevices();
        });
        list.append(revoke);
      });
    };
    paintServerOnly();
    document.addEventListener('alpha0:mode', paintServerOnly);
    /* Re-list devices whenever auth state changes (recovery, sign-in,
       sign-out) — the list is user-scoped, not just mode-scoped. */
    document.addEventListener('alpha0:auth', paintServerOnly);
    /* Entering the Devices tab re-fetches: sessions may have changed
       seconds ago on another device. */
    panel.addEventListener('click', (event) => {
      if (event.target.closest?.('[data-acct-tab="devices"]')) paintDevices();
    });

    if (passwordForm) {
      passwordForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const output = panel.querySelector('[data-pw-change-status]');
        const submit = passwordForm.querySelector('[data-pw-submit]');
        if (MODE !== 'server') return;
        busy(submit, 'Updating…', true);
        const out = await remote
          .changePassword(
            passwordForm.querySelector('[data-pw-current]').value,
            passwordForm.querySelector('[data-pw-new]').value
          )
          .catch(() => ({ ok: false, body: { error: 'Could not reach the server.' } }));
        busy(submit, '', false);
        output.textContent = out.ok
          ? 'Password updated. Other devices were signed out; this one stays in.'
          : out.body.error ?? 'Could not change the password.';
        output.classList.toggle('is-ok', out.ok);
        output.classList.toggle('is-error', !out.ok);
        if (out.ok) {
          passwordForm.reset();
          if (out.body?.recoveryCode) {
            setRecoveryCode(out.body.recoveryCode);
            toast('New recovery kit generated — the old code is dead.', 'ok');
          }
        }
      });
    }

    const signoutAll = panel.querySelector('[data-signout-all]');
    signoutAll?.addEventListener('click', async () => {
      if (MODE !== 'server') return;
      const out = await remote.revokeOthers().catch(() => null);
      const output = panel.querySelector('[data-pw-change-status]');
      if (output) {
        output.textContent = out?.ok ? 'Other devices signed out.' : 'Could not reach the server.';
        output.classList.toggle('is-ok', Boolean(out?.ok));
      }
    });

    /* Server mode rewrites the honest-to-goodness notes everywhere. */
    document.addEventListener('alpha0:mode', () => {
      if (MODE !== 'server') return;
      const note = panel.querySelector('[data-auth-note]');
      if (note) note.textContent = 'Accounts live on the Alpha0 server: scrypt-hashed passwords, HttpOnly sessions, rate-limited sign-in.';
      const replyNote = document.querySelector('[data-reply-note]');
      if (replyNote) replyNote.textContent = 'Posted to the Alpha0 server and tied to your account.';
      const modeFact = panel.querySelector('[data-mode-fact]');
      if (modeFact) modeFact.textContent = 'Backed by the Alpha0 server · your profile follows you';
      const secFact = panel.querySelector('[data-sec-fact]');
      if (secFact) secFact.textContent = 'Scrypt-hashed passwords · sessions in HttpOnly cookies';
    });

    /* Server audit trail replaces the local ring once the mode settles.
       Guests stay quiet: no audit request until someone actually signs in. */
    const paintAudit = () => {
      if (MODE !== 'server' || !current()) return;
      const list = panel.querySelector('[data-audit-list]');
      if (!list) return;
      void remote.fetchAudit().then((entries) => {
        list.replaceChildren();
        if (!entries.length) {
          const empty = document.createElement('p');
          empty.className = 'empty-note';
          empty.textContent = 'Nothing logged yet on the server.';
          list.append(empty);
          return;
        }
        for (const entry of entries.slice(0, 8)) {
          const row = document.createElement('p');
          row.className = 'audit-row';
          const kind = document.createElement('b');
          kind.textContent = KINDS[entry.kind] ?? entry.kind;
          const meta = document.createElement('span');
          const then = new Date(entry.at);
          const elapsed = Date.now() - then.getTime();
          const ago = elapsed < 90_000 ? 'just now' : elapsed < 3_600_000 ? `${Math.round(elapsed / 60_000)} min ago` : then.toLocaleString();
          meta.textContent = `${ago}${entry.detail ? ` · ${entry.detail}` : ''}`;
          row.append(kind, meta);
          list.append(row);
        }
      });
    };
    document.addEventListener('alpha0:mode', paintAudit);
    document.addEventListener('alpha0:auth', paintAudit);

    /* Password strength meter on the sign-up form. */
    const pwInput = panel.querySelector('[data-pw-input]');
    const meter = panel.querySelector('[data-pw-meter]');
    const note = panel.querySelector('[data-pw-note]');
    if (pwInput && meter && note) {
      const grade = (value) => {
        if (value.length < 8) return [0, 'Minimum 8 characters, with at least one number.'];
        const variety = [/[a-z]/.test(value), /[A-Z]/.test(value), /\d/.test(value), /[^A-Za-z0-9]/.test(value)].filter(Boolean).length;
        const score = Math.min(4, (value.length >= 12 ? 2 : 1) + (variety >= 3 ? 1 : 0) + (variety >= 4 ? 1 : 0));
        return [score, ['Weak', 'Weak', 'Fair', 'Strong', 'Excellent'][score]];
      };
      pwInput.addEventListener('input', () => {
        const [score, label] = grade(pwInput.value);
        meter.dataset.strength = String(score);
        note.textContent = score === 0 ? 'Minimum 8 characters, with at least one number.' : `${label} password.`;
      });
    }

    /* store.js and accounts.js run before the data bundles, so repaint once
       the page has fully loaded and ALPHA0_PACKAGES/THREADS exist. */
    window.addEventListener('load', () => {
      paint();
      paintTrail();
      paintSecurity();
    });

    /* After server auth, prove the session cookie actually stuck —
       embedded previews sometimes refuse cookies; say so instead of
       leaving the user wondering. */
    const verifyCookie = async () => {
      if (MODE !== 'server' || !current()) return true;
      const out = await api('/api/auth/session').catch(() => ({ body: { user: null } }));
      if (out.body && out.body.user) return true;
      const note = panel.querySelector('[data-storage-note]');
      if (note) {
        note.hidden = false;
        note.textContent =
          'The account was created, but this preview is blocking session cookies, so sign-in cannot stick here. Open the preview in its own browser tab (outside the frame) and sign in again — everything will work.';
      }
      return false;
    };

    panel.querySelector('[data-signup-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('[data-signup-submit]');
      const data = new FormData(form);
      const output = panel.querySelector('[data-signup-status]');
      output.classList.remove('is-ok', 'is-error');
      busy(submit, 'Creating account…', true);
      let result;
      try {
        result = await signUp({ name: data.get('name'), email: data.get('email'), password: data.get('password') });
      } catch {
        result = { ok: false, error: 'Could not reach the server. Check the connection and try again.' };
      }
      busy(submit, '', false);
      output.textContent = result.ok
        ? MODE === 'server'
          ? 'Welcome in. This account lives on the Alpha0 server.'
          : 'Welcome in. This profile lives in this browser only.'
        : result.error;
      output.classList.toggle('is-ok', result.ok);
      output.classList.toggle('is-error', !result.ok);
      if (result.ok) {
        if (result.recoveryCode) setRecoveryCode(result.recoveryCode);
        toast('Account created. Save your recovery kit.', 'ok');
        form.reset();
        meter.dataset.strength = '0';
        note.textContent = 'Minimum 8 characters, with at least one number.';
        await verifyCookie();
      }
    });

    panel.querySelector('[data-signin-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('[data-signin-submit]');
      const data = new FormData(form);
      const output = panel.querySelector('[data-signin-status]');
      output.classList.remove('is-ok', 'is-error');
      busy(submit, 'Signing in…', true);
      let result;
      try {
        result = await signIn({ email: data.get('email'), password: data.get('password') });
      } catch {
        result = { ok: false, error: 'Could not reach the server. Check the connection and try again.' };
      }
      busy(submit, '', false);
      output.textContent = result.ok ? `Back online as ${result.user.name}.` : result.error;
      output.classList.toggle('is-ok', result.ok);
      output.classList.toggle('is-error', !result.ok);
      if (result.ok) {
        form.reset();
        await verifyCookie();
      }
    });

    panel.querySelector('[data-profile-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const result = await update({
        name: form.querySelector('[data-profile-name]').value,
        bio: form.querySelector('[data-profile-bio]').value,
      });
      const output = panel.querySelector('[data-profile-status]');
      output.textContent = result.ok
        ? MODE === 'server'
          ? 'Saved to the Alpha0 server.'
          : 'Saved. Still local, still yours.'
        : result.error;
      output.classList.toggle('is-ok', result.ok);
      output.classList.toggle('is-error', !result.ok);
    });

    panel.querySelector('[data-avatar-btn]').addEventListener('click', () => {
      panel.querySelector('[data-avatar-input]').click();
    });
    panel.querySelector('[data-avatar-input]').addEventListener('change', async (event) => {
      const file = event.currentTarget.files && event.currentTarget.files[0];
      if (!file) return;
      const dataUrl = await shrinkAvatar(file);
      if (dataUrl) {
        const result = await update({ avatar: dataUrl });
        const output = panel.querySelector('[data-profile-status]');
        if (output) {
          output.textContent = result.ok ? 'Avatar updated.' : result.error;
          output.classList.toggle('is-ok', result.ok);
          output.classList.toggle('is-error', !result.ok);
        }
      }
    });
    panel.querySelector('[data-avatar-clear]').addEventListener('click', async () => {
      const result = await update({ avatar: null });
      const output = panel.querySelector('[data-profile-status]');
      if (output) {
        output.textContent = result.ok ? 'Avatar removed.' : result.error;
        output.classList.toggle('is-ok', result.ok);
        output.classList.toggle('is-error', !result.ok);
      }
    });

    /* Forgot password: recover pane swap + submit. */
    const recoverPane = panel.querySelector('[data-auth-pane="recover"]');
    const showRecover = (on) => {
      if (!recoverPane) return;
      const signupPane = panel.querySelector('[data-auth-pane="signup"]');
      const signinPane = panel.querySelector('[data-auth-pane="signin"]');
      if (on) {
        recoverPane.hidden = false;
        signupPane.hidden = true;
        signinPane.hidden = true;
        for (const tab of panel.querySelectorAll('[data-auth-tab]')) tab.setAttribute('aria-selected', 'false');
        recoverPane.querySelector('input')?.focus();
        return;
      }
      /* Returning from recovery: land on whichever entry tab was selected. */
      recoverPane.hidden = true;
      const selected = panel.querySelector('[data-auth-tab][aria-selected="true"]');
      const key = selected?.dataset.authTab === 'signin' ? 'signin' : 'signup';
      signupPane.hidden = key !== 'signup';
      signinPane.hidden = key !== 'signin';
    };
    panel.querySelector('[data-recover-link]')?.addEventListener('click', () => showRecover(true));
    panel.querySelector('[data-recover-back]')?.addEventListener('click', () => showRecover(false));
    for (const [toggle, input] of [['data-recover-toggle', '[data-recover-pw]']]) {
      const button = panel.querySelector(`[${toggle}]`);
      const field = panel.querySelector(input);
      if (!button || !field) continue;
      button.addEventListener('click', () => {
        const show = field.type === 'password';
        field.type = show ? 'text' : 'password';
        button.textContent = show ? 'Hide' : 'Show';
        button.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} password`);
        field.focus();
      });
    }
    panel.querySelector('[data-recover-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('[data-recover-submit]');
      const output = panel.querySelector('[data-recover-status]');
      output.classList.remove('is-ok', 'is-error');
      busy(submit, 'Working…', true);
      const out = MODE === 'server'
        ? await remote.recover(form.querySelector('input[type="email"]').value.trim(), form.querySelector('input[name="code"]').value, form.querySelector('[data-recover-pw]').value).catch(() => ({ ok: false, body: { error: 'Could not reach the server.' } }))
        : { ok: false, body: { error: 'Recovery kits live on the Alpha0 server. Device-local profiles have no passwords to recover.' } };
      busy(submit, '', false);
      if (!out.ok) {
        output.textContent = out.body?.error ?? 'Recovery failed.';
        output.classList.add('is-error');
        return;
      }
      remoteUser = out.body.user;
      await remote.syncLibrary().catch(() => {});
      notify();
      output.textContent = 'Password updated — you are signed back in.';
      output.classList.add('is-ok');
      toast('Password updated. Welcome back.', 'ok');
      if (out.body?.recoveryCode) setRecoveryCode(out.body.recoveryCode);
      form.reset();
    });

    /* Email change + data export (server capabilities). */
    const paintEmail = () => {
      const view = panel.querySelector('[data-email-view]');
      const me = current();
      if (view) view.textContent = MODE === 'server' && me ? me.email : 'a device-local profile';
    };
    document.addEventListener('alpha0:mode', paintEmail);
    document.addEventListener('alpha0:auth', paintEmail);
    paintEmail();
    panel.querySelector('[data-email-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('[data-email-submit]');
      const output = panel.querySelector('[data-email-status]');
      output.classList.remove('is-ok', 'is-error');
      busy(submit, 'Working…', true);
      const out = MODE === 'server'
        ? await remote.changeEmail(form.querySelector('[data-email-input]').value.trim(), form.querySelector('[data-email-pw]').value).catch(() => ({ ok: false, body: { error: 'Could not reach the server.' } }))
        : { ok: false, body: { error: 'Device-local profiles have no server email to change.' } };
      busy(submit, '', false);
      if (!out.ok) {
        output.textContent = out.body?.error ?? 'Email change failed.';
        output.classList.add('is-error');
        return;
      }
      remoteUser = out.body.user;
      notify();
      output.textContent = 'Email updated. Use it the next time you sign in.';
      output.classList.add('is-ok');
      toast('Email updated.', 'ok');
      form.reset();
    });
    panel.querySelector('[data-export-btn]')?.addEventListener('click', async () => {
      if (MODE !== 'server') {
        toast('Device-local profiles have nothing on the server to export yet.', 'error');
        return;
      }
      try {
        const blob = await remote.exportData();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'alpha0-account-export.json';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        toast('Export downloaded.', 'ok');
      } catch {
        toast('Export failed — check the connection and try again.', 'error');
      }
    });

    /* Recovery kit: offer after signup, regenerate in Security, copy. */
    const offer = panel.querySelector('[data-recovery-offer]');
    const setRecoveryCode = (code) => {
      if (!code) return;
      for (const node of panel.querySelectorAll('[data-recovery-code], [data-recovery-code-view]')) node.textContent = code;
      if (offer) offer.hidden = false;
    };
    panel.querySelector('[data-recovery-copy]')?.addEventListener('click', () => copyText(panel.querySelector('[data-recovery-code]')?.textContent ?? ''));
    panel.querySelector('[data-recovery-copy2]')?.addEventListener('click', () => copyText(panel.querySelector('[data-recovery-code-view]')?.textContent ?? ''));
    panel.querySelector('[data-recovery-done]')?.addEventListener('click', () => {
      if (offer) offer.hidden = true;
      toast('Good. Keep the kit somewhere safe.', 'ok');
    });
    panel.querySelector('[data-recovery-regen-form]')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = panel.querySelector('[data-recovery-regen]');
      const output = panel.querySelector('[data-recovery-status]');
      output.classList.remove('is-ok', 'is-error');
      busy(submit, 'Working…', true);
      const out = MODE === 'server'
        ? await remote.regenerateRecovery(panel.querySelector('[data-recovery-pw]').value).catch(() => ({ ok: false, body: { error: 'Could not reach the server.' } }))
        : { ok: false, body: { error: 'Recovery kits live on the Alpha0 server. Device-local profiles have no passwords to recover.' } };
      busy(submit, '', false);
      if (!out.ok) {
        output.textContent = out.body?.error ?? 'Could not regenerate the kit.';
        output.classList.add('is-error');
        return;
      }
      setRecoveryCode(out.body.recoveryCode);
      output.textContent = 'Fresh kit generated. The old code is dead — copy the new one now.';
      output.classList.add('is-ok');
      toast('New recovery kit generated.', 'ok');
    });

    for (const swatch of panel.querySelectorAll('[data-color]')) {
      swatch.addEventListener('click', () => update({ color: swatch.dataset.color }));
    }

    panel.querySelector('[data-signout]').addEventListener('click', () => signOut());
    panel.querySelector('[data-delete-account]').addEventListener('click', () => {
      if (MODE === 'server') {
        const password = panel.querySelector('[data-delete-password]')?.value ?? '';
        if (!password) {
          toast('Type your password to confirm account deletion.', 'error');
          panel.querySelector('[data-delete-password]')?.focus();
          return;
        }
        if (!window.confirm('Really delete the account? Sessions end, the library is erased, and forum replies become anonymous. This cannot be undone.')) return;
        void remove(password).then((result) => {
          if (result !== true) toast(String(result), 'error');
        });
        return;
      }
      if (window.confirm('Delete this local profile? Your replies stay; the profile goes.')) void remove();
    });

    document.addEventListener('alpha0:auth', paint);
    paint();
  };

  paintChip();
  initAuthPage();
  document.addEventListener('alpha0:auth', paintChip);
  void bootstrapRemote();

  window.ALPHA0_ACCOUNTS = {
    current,
    table,
    signUp,
    signIn,
    signOut,
    update,
    remove,
    PALETTE,
    lockoutFor,
    audit,
    SESSION_TTL,
    mode: () => MODE,
    remote,
  };
})();
