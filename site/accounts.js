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
  const PALETTE = ['#62d7c2', '#9be9da', '#3eb9a6', '#a9eee2', '#7fe3cf', '#c5c7cf'];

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

  const current = () => {
    const active = session();
    if (!active) return null;
    return users()[active.uid] ?? null;
  };

  /* Personal tables are namespaced per account: saved.<uid>, installs.<uid>. */
  const table = (name) => {
    const me = current();
    return me ? `${name}.${me.id}` : name;
  };

  const paintChip = () => {
    const node = document.querySelector('[data-account-chip]');
    if (!node) return;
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
    node.append(disc);
    if (!me) {
      const label = document.createElement('span');
      label.className = 'account-label';
      label.textContent = 'Sign in';
      node.append(label);
    }
  };

  const notify = () => {
    paintChip();
    document.dispatchEvent(new CustomEvent('alpha0:auth', { detail: current() }));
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
    const cleanName = String(name ?? '').trim();
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    if (cleanName.length < 2) return { ok: false, error: 'Tell us your name — two characters at least.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return { ok: false, error: 'That email does not look right.' };
    if (String(password ?? '').length < 8) return { ok: false, error: 'Passwords need eight characters or more.' };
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
    store.write(SESSION, { uid: id, at: Date.now() });
    notify();
    return { ok: true, user };
  };

  const signIn = async ({ email, password }) => {
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const user = Object.values(users()).find((entry) => entry.email === cleanEmail);
    if (!user) return { ok: false, error: 'No account with that email on this device.' };
    if (user.hash !== (await digest(String(password)))) return { ok: false, error: 'Wrong password. Try again.' };
    store.write(SESSION, { uid: user.id, at: Date.now() });
    notify();
    return { ok: true, user };
  };

  const signOut = () => {
    store.write(SESSION, null);
    notify();
  };

  const update = (patch) => {
    const me = current();
    if (!me) return { ok: false, error: 'Sign in first.' };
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

  const remove = () => {
    const me = current();
    if (!me) return;
    const map = users();
    delete map[me.id];
    store.write(USERS, map);
    store.write(SESSION, null);
    notify();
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
    const panel = document.querySelector('[data-auth-panel]');
    if (!panel) return;

    const signedOut = panel.querySelector('[data-auth-signed-out]');
    const signedIn = panel.querySelector('[data-auth-signed-in]');

    const paint = () => {
      const me = current();
      signedOut.hidden = Boolean(me);
      signedIn.hidden = !me;
      if (!me) return;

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
    /* store.js and accounts.js run before the data bundles, so repaint once
       the page has fully loaded and ALPHA0_PACKAGES/THREADS exist. */
    window.addEventListener('load', () => {
      paint();
      paintTrail();
    });

    panel.querySelector('[data-signup-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const result = await signUp({ name: data.get('name'), email: data.get('email'), password: data.get('password') });
      const output = panel.querySelector('[data-signup-status]');
      output.textContent = result.ok ? 'Welcome in. This profile lives in this browser only.' : result.error;
      output.classList.toggle('is-ok', result.ok);
      if (result.ok) form.reset();
    });

    panel.querySelector('[data-signin-form]').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const result = await signIn({ email: data.get('email'), password: data.get('password') });
      const output = panel.querySelector('[data-signin-status]');
      output.textContent = result.ok ? `Back online as ${result.user.name}.` : result.error;
      output.classList.toggle('is-ok', result.ok);
      if (result.ok) form.reset();
    });

    panel.querySelector('[data-profile-form]').addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const result = update({
        name: form.querySelector('[data-profile-name]').value,
        bio: form.querySelector('[data-profile-bio]').value,
      });
      const output = panel.querySelector('[data-profile-status]');
      output.textContent = result.ok ? 'Saved. Still local, still yours.' : result.error;
      output.classList.toggle('is-ok', result.ok);
    });

    panel.querySelector('[data-avatar-input]').addEventListener('change', async (event) => {
      const file = event.currentTarget.files && event.currentTarget.files[0];
      if (!file) return;
      const dataUrl = await shrinkAvatar(file);
      if (dataUrl) update({ avatar: dataUrl });
    });
    panel.querySelector('[data-avatar-clear]').addEventListener('click', () => update({ avatar: null }));

    for (const swatch of panel.querySelectorAll('[data-color]')) {
      swatch.addEventListener('click', () => update({ color: swatch.dataset.color }));
    }

    panel.querySelector('[data-signout]').addEventListener('click', () => signOut());
    panel.querySelector('[data-delete-account]').addEventListener('click', () => {
      if (window.confirm('Delete this local profile? Your replies stay; the profile goes.')) remove();
    });

    document.addEventListener('alpha0:auth', paint);
    paint();
  };

  paintChip();
  initAuthPage();
  document.addEventListener('alpha0:auth', paintChip);

  window.ALPHA0_ACCOUNTS = { current, table, signUp, signIn, signOut, update, remove, PALETTE };
})();
