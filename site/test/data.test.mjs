import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const repo = new URL('../../', import.meta.url);

const read = (url) => readFile(url, 'utf8');
const json = async (url) => JSON.parse(await read(url));
const exists = async (url) => {
  try {
    await access(url);
    return true;
  } catch {
    return false;
  }
};

const packages = await json(new URL('data/packages.json', root));
const threads = await json(new URL('data/threads.json', root));

test('the package database is complete and consistent', () => {
  assert.ok(packages.length >= 14, `expected at least 14 packages, got ${packages.length}`);
  const slugs = new Set();
  const required = ['slug', 'name', 'author', 'category', 'tags', 'rating', 'reviews', 'downloads', 'version', 'price', 'priceValue', 'blurb', 'description', 'features', 'changelog', 'reviews', 'size', 'updated', 'compat'];
  for (const pkg of packages) {
    assert.ok(!slugs.has(pkg.slug), `duplicate slug ${pkg.slug}`);
    slugs.add(pkg.slug);
    for (const field of required) {
      assert.ok(pkg[field] !== undefined && pkg[field] !== null && pkg[field] !== '', `${pkg.slug}: missing ${field}`);
    }
    assert.ok(pkg.reviews.length >= 2, `${pkg.slug}: needs at least two reviews`);
    assert.ok(pkg.changelog.length >= 1, `${pkg.slug}: needs a changelog`);
    assert.ok(pkg.features.length >= 3, `${pkg.slug}: needs feature bullets`);
    if (pkg.priceValue === 0) assert.equal(pkg.price, 'Free', `${pkg.slug}: price/priceValue mismatch`);
    else assert.equal(pkg.price, `$${pkg.priceValue}`, `${pkg.slug}: price/priceValue mismatch`);
    for (const review of pkg.reviews) {
      assert.ok(review.name && review.when && review.body && review.stars >= 1 && review.stars <= 5, `${pkg.slug}: bad review`);
    }
  }
  const staffPicks = packages.filter((pkg) => pkg.featured);
  assert.equal(staffPicks.length, 3, 'exactly three staff picks');
});

test('the thread database is complete and consistent', () => {
  assert.ok(threads.length >= 12, `expected at least 12 threads, got ${threads.length}`);
  const slugs = new Set();
  const rooms = new Set(['Announcements', 'Show & Tell', 'Help & Troubleshooting', 'Feature Requests', 'Plugins & Nodes', 'Bug Reports']);
  for (const thread of threads) {
    assert.ok(!slugs.has(thread.slug), `duplicate thread slug ${thread.slug}`);
    slugs.add(thread.slug);
    assert.ok(rooms.has(thread.room), `${thread.slug}: unknown room ${thread.room}`);
    assert.ok(thread.op.length >= 1, `${thread.slug}: needs an opening post`);
    assert.ok(thread.replies.length >= 2, `${thread.slug}: needs at least two replies`);
    assert.ok(thread.tags.length >= 1, `${thread.slug}: needs tags`);
    assert.ok(thread.title && thread.author && thread.initials && thread.activity && thread.views && thread.status, `${thread.slug}: missing metadata`);
    for (const reply of thread.replies) {
      assert.ok(reply.author && reply.initials && reply.body && reply.time, `${thread.slug}: bad reply`);
    }
  }
  const roomsUsed = new Set(threads.map((thread) => thread.room));
  assert.equal(roomsUsed.size, 6, 'all six rooms are represented');
});

test('generated data bundles match the database exactly', async () => {
  const window = {};
  new Function('window', await read(new URL('marketplace-data.js', root)))(window);
  assert.deepEqual(window.ALPHA0_PACKAGES, packages);

  const forumWindow = {};
  new Function('window', await read(new URL('forum-data.js', root)))(forumWindow);
  assert.deepEqual(forumWindow.ALPHA0_THREADS, threads);
});

test('marketplace and forum markup cover every database row', async () => {
  const marketplace = await read(new URL('marketplace.html', root));
  for (const pkg of packages) {
    assert.match(marketplace, new RegExp(`data-package="${pkg.slug}"`), `missing card for ${pkg.slug}`);
    assert.match(marketplace, new RegExp(`pkg=${pkg.slug}`), `missing detail link for ${pkg.slug}`);
  }
  assert.match(marketplace, new RegExp(`<b>${packages.length}</b> packages`));
  assert.match(marketplace, /<b>8<\/b> makers/);

  const forum = await read(new URL('forum.html', root));
  for (const thread of threads) {
    assert.match(forum, new RegExp(`forum-thread.html\\?tid=${thread.slug}`), `missing row for ${thread.slug}`);
  }
  assert.match(forum, new RegExp(`<b>${threads.length}</b> live threads`));
  assert.match(forum, /<b>6<\/b> rooms/);
});

test('deployment extras exist and are valid', async () => {
  const sitemap = await read(new URL('sitemap.xml', root));
  for (const page of ['features.html', 'marketplace.html', 'forum-thread.html', 'legal.html']) {
    assert.match(sitemap, new RegExp(`<loc>https://www\\.alpha0\\.studio/${page.replace('.', '\\.')}</loc>`));
  }
  assert.match(sitemap, /<loc>https:\/\/www\.alpha0\.studio\/<\/loc>/);

  const robots = await read(new URL('robots.txt', root));
  assert.match(robots, /Sitemap: https:\/\/www\.alpha0\.studio\/sitemap\.xml/);

  const manifest = await json(new URL('manifest.webmanifest', root));
  assert.equal(manifest.theme_color, '#08090b');
  assert.equal(manifest.display, 'standalone');
  assert.ok(await exists(new URL('assets/icon.png', root)), 'manifest icon missing');

  const notFound = await read(new URL('404.html', root));
  assert.match(notFound, /Nothing renders here\./);
  assert.match(notFound, /id="main"/);

  const sw = await read(new URL('sw.js', root));
  assert.match(sw, /alpha0-v/);
  assert.doesNotMatch(sw, /localhost|127\.0\.0\.1/);
});

test('the new client scripts never call a service and the generator is tracked', async () => {
  for (const file of ['store.js', 'accounts.js', 'search.js', 'forum-data.js', 'forum.js', 'marketplace.js']) {
    const source = await read(new URL(file, root));
    assert.doesNotMatch(source, /https?:\/\/(localhost|127\.0\.0\.1)/, `${file} calls a local service`);
  }
  assert.ok(await exists(new URL('tools/build_site.py', repo)), 'generator should live in the repo');
  assert.ok(await exists(new URL('tools/legal-source.html', repo)), 'legal source should be tracked');
});
