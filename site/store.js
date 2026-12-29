/* Alpha0 local store: a tiny localStorage database for preview state.
   Votes, replies, saved packages and install marks persist per browser.
   Nothing leaves the device — the site has no backend by design. */
(function () {
  'use strict';

  const PREFIX = 'alpha0.db.';

  const safe = (fn) => {
    try {
      return fn();
    } catch {
      /* Private mode and sandboxed frames refuse storage; the site still works. */
      return null;
    }
  };

  const read = (table, fallback) => {
    const raw = safe(() => localStorage.getItem(PREFIX + table));
    if (raw == null) return fallback;
    const parsed = safe(() => JSON.parse(raw));
    return parsed == null ? fallback : parsed;
  };

  const write = (table, value) => {
    safe(() => localStorage.setItem(PREFIX + table, JSON.stringify(value)));
    return value;
  };

  /* Table shapes:
     votes     -> { "<threadSlug>#<postId>": 1 }
     replies   -> { "<threadSlug>": [{ name, body, at }] }
     drafts    -> { "<threadSlug>|reply" | "thread": { ... } }
     saved     -> { "<packageSlug>": at }
     installs  -> { "<packageSlug>": at }                                      */
  const store = {
    read,
    write,
    toggle: (table, key) => {
      const table_ = read(table, {});
      if (table_[key]) delete table_[key];
      else table_[key] = Date.now();
      write(table, table_);
      return Boolean(table_[key]);
    },
    has: (table, key) => Boolean(read(table, {})[key]),
    append: (table, key, value) => {
      const table_ = read(table, {});
      const list = Array.isArray(table_[key]) ? table_[key] : [];
      list.push(value);
      table_[key] = list;
      write(table, table_);
      return list;
    },
    trim: (table, key, max) => {
      const table_ = read(table, {});
      if (Array.isArray(table_[key]) && table_[key].length > max) {
        table_[key] = table_[key].slice(-max);
        write(table, table_);
      }
    },
  };

  window.ALPHA0_STORE = store;
})();
