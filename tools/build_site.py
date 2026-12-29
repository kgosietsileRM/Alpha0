from __future__ import annotations

import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'site'
OLD = Path('/tmp/old-index.html').read_text()


def balanced(src: str, start_marker: str) -> str:
    """Return a div/section block starting at start_marker, balancing tags of the same name."""
    start = src.index(start_marker)
    stripped = start_marker.lstrip()
    tag = 'svg' if stripped.startswith('<svg') else 'section' if stripped.startswith('<section') else 'div'
    pattern = re.compile(rf'<{tag}\b|</{tag}>', re.I)
    depth = 0
    for m in pattern.finditer(src, start):
        if m.group(0).lower().startswith(f'<{tag}'):
            depth += 1
        else:
            depth -= 1
            if depth == 0:
                return src[start:m.end()]
    raise ValueError(start_marker)


def between(src: str, start: str, end: str) -> str:
    a = src.index(start) + len(start)
    b = src.index(end, a)
    return src[a:b]


def inner_wrap(section: str) -> str:
    """Strip the outer <section> and its single .wrap, keeping content."""
    body = balanced(section, '<section')
    body = body[body.index('>') + 1 : body.rindex('</section>')]
    body = body.strip()
    # Remove the first <div class="wrap ..."> wrapper and its matching close.
    m = re.search(r'<div class="wrap[^"]*">', body)
    if m:
        start = m.start()
        block = balanced(body[start:], m.group(0))
        body = (body[:start] + block[len(m.group(0)) : -len('</div>')] + body[start + len(block) :]).strip()
    return body


# ---------------------------------------------------------------------------
# Fragments reused from the previous single-page marketing site
# ---------------------------------------------------------------------------
sprite = balanced(OLD, '<svg class="sprite"')
sprite = sprite.replace('</svg>', """      <symbol id="i-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></symbol>
      <symbol id="i-message" viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4Z" /><path d="M8 9h8M8 12h5" /></symbol>
      <symbol id="i-star" viewBox="0 0 24 24"><path d="m12 3 2.7 5.9 6.3.7-4.7 4.4 1.3 6.2L12 17l-5.6 3.2 1.3-6.2L3 9.6l6.3-.7Z" /></symbol>
      <symbol id="i-send" viewBox="0 0 24 24"><path d="m3 11 18-8-8 18-2-8Z" /><path d="M11 13 21 3" /></symbol>
      <symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" /></symbol>
    </svg>""", 1)
hero_stage = balanced(OLD, '<div class="hero-stage">')
cards4 = balanced(OLD, '<div class="cards-4">')

features_section = balanced(OLD, '<section class="section section-alt" id="features">')
features_inner = inner_wrap(features_section)
feature_rows = re.findall(r'<div class="feature-row[^"]*">', features_inner)
# Keep the rows in order by walking balanced blocks.
feature_blocks = []
cursor = 0
while True:
    m = re.search(r'<div class="feature-row[^"]*">', features_inner[cursor:])
    if not m:
        break
    start = cursor + m.start()
    feature_blocks.append(balanced(features_inner[start:], m.group(0)))
    cursor = start + len(feature_blocks[-1])
def swap_feature_art(rows: str) -> str:
    images = [
        ('studio', 'Artist workspace with the Sunset Run timeline, layers and inspector.', 'Alpha0 · Artist'),
        ('home', 'Alpha0 home screen with project creation and recent projects.', 'Alpha0 · Home'),
        ('writer', 'Writer workspace with script, storyboard and planning views.', 'Alpha0 · Writer'),
    ]
    out, cursor, idx = [], 0, 0
    marker = '<div class="feature-art">'
    while marker in rows[cursor:]:
        start = cursor + rows[cursor:].index(marker)
        block = balanced(rows[start:], marker)
        name, alt, label = images[idx % len(images)]
        shot = (
            '<div class="feature-art"><figure class="feature-shot">'
            f'<img src="./assets/shots/{name}.webp" alt="{alt}" loading="lazy" width="1600" height="1000" />'
            f'<figcaption>{label}</figcaption>'
            '</figure></div>'
        )
        out.append(rows[cursor:start])
        out.append(shot)
        cursor = start + len(block)
        idx += 1
    out.append(rows[cursor:])
    return ''.join(out)


features_rows_html = swap_feature_art('\n'.join(feature_blocks))
export_strip = balanced(features_inner, '<div class="export-strip">')
export_note = re.search(r'<p class="footnote">.*?</p>', features_inner, re.S).group(0)

platforms_section = balanced(OLD, '<section class="section" id="platforms">')
platforms_inner = inner_wrap(platforms_section)
platform_grid = balanced(platforms_inner, '<div class="platform-grid">')
platform_note = re.search(r'<p class="footnote" data-download-note>.*?</p>', platforms_inner, re.S).group(0)

pricing_inner = inner_wrap(balanced(OLD, '<section class="section section-alt" id="pricing">'))
licensing_inner = inner_wrap(balanced(OLD, '<section class="section" id="licensing">'))
faq_inner = inner_wrap(balanced(OLD, '<section class="section section-alt" id="faq">'))

# Turn the pricing / licensing section heads into the page H1.
pricing_inner = pricing_inner.replace(
    '<h2>Buy it once. Or subscribe and never think about versions.</h2>',
    '<h1>Buy it once. Or subscribe and never think about versions.</h1>',
)
pricing_inner = pricing_inner.replace(
    '<div class="pricing-grid">',
    '<h2 class="sr-only">Plans and prices</h2>\n          <div class="pricing-grid" id="plans">',
    1,
)
licensing_inner = licensing_inner.replace(
    '<h2>Buy once. Activate on the devices you actually use.</h2>',
    '<h1>Buy once. Activate on the devices you actually use.</h1>',
)
licensing_inner = licensing_inner.replace(
    '<ol class="steps">',
    '<h2 class="sr-only">How activation works</h2>\n          <ol class="steps">',
    1,
)
faq_inner = faq_inner.replace('<h2>The short answers.</h2>', '<h1>The short answers.</h1>')
faq_inner = faq_inner.replace('href="#students"', 'href="pricing.html#students"')

# ---------------------------------------------------------------------------
# Marketplace catalogue
# ---------------------------------------------------------------------------
packages = json.loads((Path(__file__).resolve().parent.parent / 'site' / 'data' / 'packages.json').read_text())

# ---------------------------------------------------------------------------
# Shared chrome
# ---------------------------------------------------------------------------
NAV_ITEMS = [
    ('features.html', 'Features'),
    ('platforms.html', 'Platforms'),
    ('pricing.html', 'Pricing'),
    ('licensing.html', 'Licensing'),
    ('marketplace.html', 'Marketplace'),
    ('forum.html', 'Forum'),
    ('faq.html', 'FAQ'),
]

THEME = '#08090b'
PAGE_CHARS = {
    'features.html': 'lyra',
    'platforms.html': 'vane',
    'pricing.html': 'silas',
    'licensing.html': 'silas',
    'faq.html': 'aris',
    'marketplace.html': 'aris',
    'forum.html': 'lyra',
    'auth.html': 'vane',
    'search.html': 'nix',
}


def page_character(active: str) -> str:
    name = PAGE_CHARS.get(active)
    if not name:
        return ''
    return (
        '\n        <div class="page-char" aria-hidden="true" data-parallax="0.06">'
        f'<img src="./assets/characters/{name}.webp?v=20270107" alt="" width="500" height="1130" />'
        '</div>'
    )


def with_character(body: str, active: str) -> str:
    char = page_character(active)
    if not char:
        return body
    match = re.search(r'<section class="page-hero[^"]*">', body)
    if match:
        tag = match.group(0)
        return body.replace(tag, tag + char, 1)
    match = re.search(r'<section class="section page-section[^>]*>', body)
    if match:
        tag = match.group(0)
        return body.replace(tag, tag + char, 1)
    return body


def footer() -> str:
    return f'''    </main>

    <footer class="site-footer">
      <div class="wrap footer-grid">
        <div class="footer-brand">
          <a class="brand" href="index.html" aria-label="Alpha0 home">
            <img src="./assets/mark.svg?v=20270107" alt="" width="22" height="22" />
            <span>Alpha0</span>
          </a>
          <p class="footer-blurb">A local-first studio for animation, writing and everything between.</p>
          <p class="footer-meta">Version <span data-version>0.1.0</span> · Preview build</p>
        </div>
        <nav class="footer-col" aria-label="Product">
          <h2>Product</h2>
          <a href="features.html">Features</a>
          <a href="platforms.html">Platforms</a>
          <a href="pricing.html">Pricing</a>
          <a href="licensing.html">Licensing</a>
        </nav>
        <nav class="footer-col" aria-label="Community">
          <h2>Community</h2>
          <a href="marketplace.html">Marketplace</a>
          <a href="forum.html">Forum</a>
          <a href="forum.html#guidelines">Guidelines</a>
          <a href="marketplace-package.html?pkg=essential-motion">Featured package</a>
        </nav>
        <nav class="footer-col" aria-label="Resources">
          <h2>Resources</h2>
          <a href="faq.html">FAQ</a>
          <a href="search.html">Search</a>
          <a href="https://github.com/kgosietsileRM/Alpha0" target="_blank" rel="noopener">Source code</a>
          <a href="https://github.com/kgosietsileRM/Alpha0/tree/main/docs" target="_blank" rel="noopener">Documentation</a>
          <a href="https://github.com/kgosietsileRM/Alpha0/issues" target="_blank" rel="noopener">Report an issue</a>
        </nav>
        <nav class="footer-col" aria-label="Contact">
          <h2>Contact</h2>
          <a href="auth.html">Account</a>
          <a href="mailto:hello@alpha0.studio">hello@alpha0.studio</a>
          <a href="mailto:support@alpha0.studio">Support</a>
          <a href="mailto:education@alpha0.studio">Education</a>
          <a href="legal.html">Legal</a>
        </nav>
      </div>
      <div class="wrap footer-bottom">
        <p>© <span data-year>2026</span> Alpha0 Studio. Built for the long way home.</p>
        <div class="footer-links">
          <a href="legal.html#privacy">Privacy</a>
          <a href="legal.html#terms">Terms</a>
          <a href="#top">Back to top <svg class="ico"><use href="#i-arrow" /></svg></a>
        </div>
      </div>
    </footer>

    <script src="./site.config.js?v=20270107"></script>
    <script src="./main.js?v=20270107" type="module"></script>
{extra_scripts}  </body>
</html>
'''


def page(title: str, description: str, active: str, body: str, scripts: str = '') -> str:
    global extra_scripts
    extra_scripts = scripts
    generated = head(title, description).replace(
        '{chr(10).join', ''  # guard against accidental literal formatting
    )
    # Rebuild head with active nav because head() needs the active page.
    generated = _head_with_nav(title, description, active)
    return generated + body + footer()


CANONICAL_ORIGIN = 'https://www.alpha0.studio'


def _structured_data(active: str) -> str:
    if active == 'index.html':
        catalog = json.loads((Path(__file__).resolve().parent.parent / 'pricing' / 'catalog.json').read_text())
        offers = []
        for plan in catalog['plans']:
            price = plan['prices'].get('annual') or plan['prices'].get('monthly')
            offers.append({'@type': 'Offer', 'name': plan['name'], 'price': price, 'priceCurrency': 'USD'})
        data = {
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'Organization',
                    'name': 'Alpha0 Studio',
                    'url': CANONICAL_ORIGIN + '/',
                    'email': 'hello@alpha0.studio',
                },
                {
                    '@type': 'SoftwareApplication',
                    'name': 'Alpha0',
                    'applicationCategory': 'MultimediaApplication',
                    'operatingSystem': 'macOS, Windows, Linux, iOS, Android',
                    'url': CANONICAL_ORIGIN + '/',
                    'description': 'A local-first creative studio for animation, compositing, writing and node-driven effects.',
                    'offers': offers,
                },
            ],
        }
    elif active == 'faq.html':
        questions = [re.sub(r'<[^>]+>', '', block).strip() for block in re.findall(r'<summary>(.*?)<svg', faq_inner, re.S)]
        answers = [re.sub(r'<[^>]+>', '', a).strip() for a in re.findall(r'</summary><p>(.*?)</p>', faq_inner, re.S)]
        data = {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            'mainEntity': [
                {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': answers[i] if i < len(answers) else ''}}
                for i, q in enumerate(questions)
            ],
        }
    elif active == 'marketplace.html':
        data = {
            '@context': 'https://schema.org',
            '@type': 'ItemList',
            'name': 'Alpha0 package index',
            'itemListElement': [
                {'@type': 'ListItem', 'position': i + 1, 'name': p['name'], 'url': f"{CANONICAL_ORIGIN}/marketplace-package.html?pkg={p['slug']}"}
                for i, p in enumerate(packages)
            ],
        }
    else:
        return ''
    return '    <script type="application/ld+json">' + json.dumps(data, ensure_ascii=False).replace('</', '<\\/') + '</script>\n'


def _head_with_nav(title: str, description: str, active: str) -> str:
    def nav_link(href, label):
        current = ' aria-current="page"' if active == href else ''
        return f'          <a href="{href}"{current}>{label}</a>'
    links = '\n'.join(nav_link(href, label) for href, label in NAV_ITEMS)
    canonical = CANONICAL_ORIGIN + ('/' if active == 'index.html' else '/' + active)
    ld_json = _structured_data(active)
    return f'''<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
    <meta name="description" content="{description}" />
    <meta name="theme-color" content="{THEME}" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self' 'sha256-qOhFsq0QMV2REqNwk5hGH5bZE9SkX6gt6yeyKdYPv+U='; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; media-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'"
    />
    <meta name="referrer" content="strict-origin-when-cross-origin" />
    <meta property="og:title" content="{title}" />
    <meta property="og:description" content="{description}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Alpha0" />
    <meta property="og:url" content="{canonical}" />
    <meta property="og:image" content="./assets/icon.png?v=20270107" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="canonical" href="{canonical}" />
    <link rel="icon" href="./assets/favicon.svg?v=20270107" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="./assets/icon.png?v=20270107" />
    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="preload" href="./assets/fonts/barlow-condensed-latin-800-normal.woff2?v=20270107" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="./assets/fonts/barlow-semi-condensed-latin-400-normal.woff2?v=20270107" as="font" type="font/woff2" crossorigin />
    {ld_json}
    <script>document.documentElement.classList.add("js")</script>
    <link rel="stylesheet" href="./styles.css?v=20270107" />
    <link rel="stylesheet" href="./site.css?v=20270107" />
    <link rel="stylesheet" href="./cinematic.css?v=20270107" />
  </head>
  <body id="top" class="cinematic" data-page="{active}">
    <a class="skip" href="#main">Skip to content</a>
    <div class="scroll-progress" aria-hidden="true"><i data-progress></i></div>

    {sprite}

    <header class="site-header" data-header>
      <div class="wrap header-inner">
        <a class="brand" href="index.html" aria-label="Alpha0 home">
          <img src="./assets/mark.svg?v=20270107" alt="" width="22" height="22" />
          <span>Alpha0</span>
          <em class="brand-stage" data-release-chip>Preview</em>
        </a>
        <nav class="nav" id="site-nav" aria-label="Main">
{links}
          <a class="nav-mobile" href="legal.html">Legal</a>
        </nav>
        <div class="header-actions">
          <a class="btn btn-ghost btn-sm header-legal" href="legal.html"{' aria-current="page"' if active == 'legal.html' else ''}>Legal</a>
          <a class="header-search" href="search.html" aria-label="Search Alpha0">
            <svg class="ico"><use href="#i-search" /></svg>
          </a>
          <span class="account-menu-wrap">
            <button class="account-chip" type="button" data-account-chip aria-haspopup="true" aria-expanded="false" aria-label="Account: sign in">
              <span class="account-avatar"><svg class="ico"><use href="#i-user" /></svg></span>
              <span class="account-label">Sign in</span>
            </button>
            <div class="account-menu" data-account-menu role="menu" hidden></div>
          </span>
          <a class="btn btn-primary btn-sm" href="pricing.html#plans">
            <svg class="ico"><use href="#i-download" /></svg>
            Get Alpha0
          </a>
          <button class="nav-toggle" type="button" aria-label="Menu" aria-expanded="false" aria-controls="site-nav" data-nav-toggle>
            <span></span><span></span>
          </button>
        </div>
      </div>
    </header>

    <main id="main">
'''


extra_scripts = ''

# ---------------------------------------------------------------------------
# Shared dialog
# ---------------------------------------------------------------------------
GET_DIALOG = '''    <dialog class="dialog" id="get-dialog" aria-labelledby="get-title">
      <div class="dialog-head">
        <div>
          <p class="eyebrow">Alpha0 preview</p>
          <h2 id="get-title">Get the studio</h2>
        </div>
        <button class="dialog-close" type="button" aria-label="Close">×</button>
      </div>
      <div class="download-list" data-download-list>
        <div class="download-row"><span><b>macOS</b><small>Apple silicon &amp; Intel · 13+</small></span><button class="btn btn-ghost btn-sm" type="button" data-notify="macOS">Notify me</button></div>
        <div class="download-row"><span><b>Windows</b><small>Windows 10 &amp; 11 · x64</small></span><button class="btn btn-ghost btn-sm" type="button" data-notify="Windows">Notify me</button></div>
        <div class="download-row"><span><b>Linux</b><small>AppImage · .deb · .rpm</small></span><button class="btn btn-ghost btn-sm" type="button" data-notify="Linux">Notify me</button></div>
        <div class="download-row"><span><b>iOS &amp; iPadOS</b><small>iOS 17+ · App Store at launch</small></span><button class="btn btn-ghost btn-sm" type="button" data-notify="iOS">Notify me</button></div>
        <div class="download-row"><span><b>Android</b><small>Android 12+ · Play Store at launch</small></span><button class="btn btn-ghost btn-sm" type="button" data-notify="Android">Notify me</button></div>
      </div>
      <p class="dialog-note">Signed installers are being prepared. Notify me opens a pre-filled email; no account or payment is needed. Existing owners get their download links by email.</p>
      <div class="dialog-actions">
        <a class="btn btn-outline" href="pricing.html#plans">See pricing <svg class="ico"><use href="#i-arrow" /></svg></a>
        <a class="btn btn-ghost" href="platforms.html">Platform details</a>
      </div>
    </dialog>
'''

# ---------------------------------------------------------------------------
# Home
# ---------------------------------------------------------------------------
home_body = '''      <section class="hero hero-home" id="home">
        <div class="hero-aurora" aria-hidden="true"></div>
        <div class="wrap hero-shell">
          <div class="hero-copy">
            <p class="eyebrow" data-reveal><span class="dot"></span> One license · five platforms</p>
            <h1 data-reveal>Every frame.<br />Every word.<br /><span class="hero-accent">One file.</span></h1>
            <p class="lede" data-reveal>The local-first studio for animation, writing and everything between.</p>
            <div class="hero-cta" data-reveal>
              <a class="btn btn-primary btn-lg" href="pricing.html#plans">Start the 3-month trial</a>
              <a class="btn btn-outline btn-lg" href="#inside">See the studio <svg class="ico"><use href="#i-arrow" /></svg></a>
            </div>
            <p class="micro" data-reveal><span>3-month trial for Personal &amp; Studio · no card · offline</span></p>
          </div>

          <div class="hero-stage2">
            <div class="hero-char" aria-hidden="true" data-parallax="0.12">
              <img src="./assets/characters/nix.webp?v=20270107" alt="" width="500" height="1130" />
            </div>
            <figure class="app-window" data-tilt data-parallax="0.04">
              <div class="app-window-screen">
                <img src="./assets/shots/studio.webp" alt="The Alpha0 Artist workspace showing the Sunset Run project, timeline, layers and inspector." width="1600" height="1000" />
              </div>
              <figcaption><span>Artist</span><span>Sunset Run.a0</span><span>24 fps</span></figcaption>
            </figure>
            <div class="glass-chip chip-a"><span class="chip-dot"></span> Local-first</div>
            <div class="glass-chip chip-b">90 days free</div>
            <div class="glass-chip chip-c">One key · five platforms</div>
          </div>
        </div>

        <div class="wrap hero-foot2">
          <a class="scroll-cue" href="#inside"><i></i> Scroll to enter</a>
          <p>macOS · Windows · Linux · iOS · Android</p>
          <p>Preview · v0.1.0</p>
        </div>
      </section>

      <section class="section section-showcase" id="inside">
        <div class="wrap">
          <header class="section-head split-head" data-reveal>
            <div>
              <p class="eyebrow">01 · The studio</p>
              <h2>Four rooms.<br />One file.</h2>
            </div>
            <p class="section-lede">Draw. Time. Write. Build. The same document, the same undo.</p>
          </header>

          <div class="shot-wall">
            <figure class="shot-main" data-parallax="0.03" data-reveal>
              <img src="./assets/shots/studio.webp" alt="Alpha0 Artist workspace with a real animation project open." loading="lazy" width="1600" height="1000" />
              <figcaption><span>01</span> Artist · everything in time</figcaption>
            </figure>
            <div class="shot-stack">
              <figure data-reveal>
                <img src="./assets/shots/home.webp" alt="Alpha0 home screen with project creation and recent projects." loading="lazy" width="1440" height="900" />
                <figcaption><span>02</span> Home · start clean</figcaption>
              </figure>
              <figure data-reveal>
                <img src="./assets/shots/writer.webp" alt="Alpha0 Writer workspace with a script, storyboard and planning views." loading="lazy" width="1600" height="1000" />
                <figcaption><span>03</span> Writer · the same file</figcaption>
              </figure>
            </div>
          </div>

          <nav class="room-line" aria-label="Workspaces" data-reveal>
            <a href="features.html#workspaces">Artist</a>
            <a href="features.html#workspaces">Writer</a>
            <a href="marketplace.html">Marketplace</a>
            <a href="features.html#workspaces">Developer</a>
          </nav>
        </div>
      </section>

      <section class="section section-keep" id="keep">
        <div class="wrap keep-grid">
          <div class="keep-title" data-reveal>
            <p class="eyebrow">02 · Ownership</p>
            <h2>Built<br />to keep.</h2>
          </div>
          <div class="keep-facts">
            <article data-reveal><span>01</span><div><h3>Local-first</h3><p>Your files never leave the device.</p></div></article>
            <article data-reveal><span>02</span><div><h3>One key</h3><p>Five platforms. No second purchase.</p></div></article>
            <article data-reveal><span>03</span><div><h3>Own it</h3><p>Perpetual license. Your work keeps working.</p></div></article>
          </div>
        </div>
      </section>

      <section class="section section-worlds" aria-labelledby="worlds-title">
        <div class="wrap">
          <h2 class="sr-only" id="worlds-title">Marketplace and forum</h2>
          <div class="worlds-grid">
            <a class="world" href="marketplace.html" data-reveal>
              <span class="world-num">01</span>
              <div><h3>Marketplace</h3><p>Tools from people who use them.</p></div>
              <span class="world-go">Browse <svg class="ico"><use href="#i-arrow" /></svg></span>
            </a>
            <a class="world" href="forum.html" data-reveal>
              <span class="world-num">02</span>
              <div><h3>Forum</h3><p>Show it. Ask. Argue politely.</p></div>
              <span class="world-go">Enter <svg class="ico"><use href="#i-arrow" /></svg></span>
            </a>
          </div>
        </div>
      </section>

      <section class="section-final" aria-labelledby="final-title">
        <div class="final-glow" aria-hidden="true"></div>
        <div class="final-char" aria-hidden="true" data-parallax="0.08">
          <img src="./assets/characters/silas.webp?v=20270107" alt="" loading="lazy" width="530" height="1130" />
        </div>
        <div class="wrap final-inner">
          <p class="eyebrow" data-reveal>03 · Begin</p>
          <h2 id="final-title" data-reveal>Make it<br /><em>move.</em></h2>
          <p class="final-lede" data-reveal>Three months. Every tool. No card.</p>
          <div class="final-actions" data-reveal>
            <a class="btn btn-primary btn-lg" href="pricing.html#plans">Start the trial <svg class="ico"><use href="#i-arrow" /></svg></a>
            <a class="btn btn-outline btn-lg" href="features.html">See what it does</a>
          </div>
          <p class="final-note">3-month trial for Personal &amp; Studio · keep every project you make.</p>
        </div>
      </section>
'''

# ---------------------------------------------------------------------------
# Features
# ---------------------------------------------------------------------------
features_body = f'''      <section class="page-hero">
        <div class="wrap page-hero-grid">
          <div>
            <p class="eyebrow">Features · the whole pipeline</p>
            <h1>From the first sketch to the last export.</h1>
            <p class="lede">
              Timing, compositing, drawing, writing and node graphs in one document. No round-tripping, no
              “final_final_v3” folder, no tab pretending to be an application.
            </p>
            <div class="page-actions">
              <a class="btn btn-primary" href="pricing.html#plans">Start the 3-month trial</a>
              <a class="btn btn-outline" href="platforms.html">See the platforms <svg class="ico"><use href="#i-arrow" /></svg></a>
            </div>
          </div>
          <aside class="page-meta" aria-label="At a glance">
            <div><span>Workspaces</span><b>4</b></div>
            <div><span>Platforms</span><b>5</b></div>
            <div><span>Project format</span><b>.a0</b></div>
            <div><span>Offline editing</span><b>Always</b></div>
          </aside>
        </div>
      </section>

      <section class="section" id="workspaces">
        <div class="wrap">
          <header class="section-head split-head">
            <div>
              <p class="eyebrow">01 · Workspaces</p>
              <h2>Move between drawing, timing, writing and logic without leaving the file.</h2>
            </div>
            <p class="section-lede">
              A project is a single <code>.a0</code> file. Switch workspace from the header; every mode shares
              the same scene, assets, theme and undo history.
            </p>
          </header>
          {cards4}
        </div>
      </section>

      <section class="section section-alt" id="craft">
        <div class="wrap">
          <header class="section-head split-head">
            <div>
              <p class="eyebrow">02 · Craft</p>
              <h2>Built for the whole pipeline.</h2>
            </div>
            <p class="section-lede">Three passes through the same document: time it, take it apart, write it down.</p>
          </header>
          {features_rows_html}
          {export_strip}
          {export_note}
        </div>
      </section>

      <section class="section" id="engine">
        <div class="wrap">
          <header class="section-head split-head">
            <div>
              <p class="eyebrow">03 · The engine</p>
              <h2>Native where it counts. Local by default.</h2>
            </div>
            <p class="section-lede">
              Tauri and Rust handle the window, the media engine and the filesystem. Alpha0 is not Electron
              with a dark theme; it is a desktop application that happens to look calm.
            </p>
          </header>
          <div class="engine-grid">
            <article class="engine-card"><span class="card-icon"><svg class="ico"><use href="#i-lock" /></svg></span><h3>Your files stay put</h3><p>Projects, renders and autosaves live on your disk. The app does not upload a project unless you explicitly share a review link.</p></article>
            <article class="engine-card"><span class="card-icon"><svg class="ico"><use href="#i-code" /></svg></span><h3>Readable by design</h3><p>Package manifests and project metadata are plain, versioned formats. Inspect what a plugin can do before it runs.</p></article>
            <article class="engine-card"><span class="card-icon"><svg class="ico"><use href="#i-refresh" /></svg></span><h3>Graceful offline</h3><p>Activation needs a connection once. After that the signed license works offline, with a quiet check-in window.</p></article>
          </div>
          <p class="section-link"><a class="text-link" href="licensing.html">How licensing works <svg class="ico"><use href="#i-arrow" /></svg></a></p>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>One file. Every discipline.</h2><p>Try the whole studio for three months.</p></div>
          <a class="btn btn-primary btn-lg" href="pricing.html#plans">Start the trial</a>
        </div>
      </section>
'''

# ---------------------------------------------------------------------------
# Platforms
# ---------------------------------------------------------------------------
platforms_body = f'''      <section class="page-hero">
        <div class="wrap page-hero-grid">
          <div>
            <p class="eyebrow">Platforms · one license, every screen</p>
            <h1>Native on five platforms.</h1>
            <p class="lede">
              Alpha0 is built with Tauri and Rust, not a browser tab pretending to be an app. Buy one license
              and activate it on the platforms you use — the same project opens everywhere.
            </p>
            <div class="page-actions">
              <a class="btn btn-primary" href="#downloads">Download <svg class="ico"><use href="#i-download" /></svg></a>
              <a class="btn btn-outline" href="pricing.html#plans">One key, all five</a>
            </div>
          </div>
          <aside class="page-meta" aria-label="Platform coverage">
            <div><span>Desktop</span><b>macOS · Windows · Linux</b></div>
            <div><span>Mobile</span><b>iOS · iPadOS · Android</b></div>
            <div><span>Project format</span><b>Same everywhere</b></div>
            <div><span>License</span><b>One key</b></div>
          </aside>
        </div>
      </section>

      <section class="section" id="downloads">
        <div class="wrap">
          <header class="section-head split-head">
            <div>
              <p class="eyebrow">Downloads</p>
              <h2>Choose your platform.</h2>
            </div>
            <p class="section-lede">Signed installers and store builds are being prepared. Reserve launch pricing and we will email your key and links the day they ship.</p>
          </header>
          {platform_grid}
          {platform_note}
        </div>
      </section>

      <section class="section section-alt" id="requirements">
        <div class="wrap">
          <header class="section-head split-head">
            <div>
              <p class="eyebrow">System requirements</p>
              <h2>What you need to run it.</h2>
            </div>
            <p class="section-lede">The studio is deliberately modest: a recent OS, 8 GB of memory and room for your media. GPU acceleration is used when it is available, never required.</p>
          </header>
          <div class="requirements-table" role="region" aria-label="System requirements" tabindex="0">
            <table>
              <thead><tr><th scope="col">Platform</th><th scope="col">Minimum OS</th><th scope="col">Architecture</th><th scope="col">Notes</th></tr></thead>
              <tbody>
                <tr><th scope="row">macOS</th><td>macOS 13 Ventura</td><td>Apple silicon &amp; Intel</td><td>.dmg · notarised</td></tr>
                <tr><th scope="row">Windows</th><td>Windows 10 22H2</td><td>x64</td><td>.msi · per-user install</td></tr>
                <tr><th scope="row">Linux</th><td>glibc 2.35</td><td>x64 &amp; arm64</td><td>AppImage · .deb · .rpm</td></tr>
                <tr><th scope="row">iOS &amp; iPadOS</th><td>iOS 17</td><td>Device &amp; simulator</td><td>App Store at launch</td></tr>
                <tr><th scope="row">Android</th><td>Android 12</td><td>arm64</td><td>Play Store at launch</td></tr>
              </tbody>
            </table>
          </div>
          <div class="engine-grid compact-grid">
            <article class="engine-card"><span class="card-icon"><svg class="ico"><use href="#i-device" /></svg></span><h3>8 GB memory</h3><p>16 GB recommended for 4K compositing and long audio beds.</p></article>
            <article class="engine-card"><span class="card-icon"><svg class="ico"><use href="#i-layers" /></svg></span><h3>2 GB free disk</h3><p>Before media and caches. Projects can live on an external drive.</p></article>
            <article class="engine-card"><span class="card-icon"><svg class="ico"><use href="#i-cloud" /></svg></span><h3>No always-online</h3><p>A connection is needed once for activation, not while you work.</p></article>
          </div>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>One key. Every screen.</h2><p>Start on the machine in front of you; activate the rest when you need them.</p></div>
          <a class="btn btn-primary btn-lg" href="pricing.html#plans">See pricing</a>
        </div>
      </section>
{GET_DIALOG}'''

# ---------------------------------------------------------------------------
# Pricing
# ---------------------------------------------------------------------------
pricing_body = f'''      <section class="section page-section" id="pricing">
        <div class="wrap">
          {pricing_inner}
          <div class="pricing-help">
            <div><p class="eyebrow">Need a hand?</p><h3>Not sure which plan fits?</h3><p>Tell us what you make and how many machines you use. We will answer with a straight recommendation, not a sales sequence.</p></div>
            <div class="pricing-help-actions"><a class="btn btn-outline" href="mailto:hello@alpha0.studio?subject=Pricing%20question">Ask a question</a><a class="btn btn-ghost" href="faq.html">Read the FAQ <svg class="ico"><use href="#i-arrow" /></svg></a></div>
          </div>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>Start with the trial.</h2><p>Three months, no card. Keep every project you make.</p></div>
          <a class="btn btn-primary btn-lg" href="mailto:hello@alpha0.studio?subject=Alpha0%20trial">Request a key</a>
        </div>
      </section>

    <dialog class="dialog" id="buy-dialog" aria-labelledby="buy-title">
      <div class="dialog-head">
        <div><p class="eyebrow" data-summary-mode>Annual subscription</p><h2 id="buy-title" data-summary-title>Personal</h2></div>
        <button class="dialog-close" type="button" aria-label="Close">×</button>
      </div>
      <dl class="order-summary">
        <div><dt>Plan</dt><dd data-summary-plan>Personal</dd></div>
        <div><dt>Billing</dt><dd data-summary-billing>Annual</dd></div>
        <div><dt>Seats</dt><dd data-summary-seats>1</dd></div>
        <div><dt>Devices</dt><dd data-summary-devices>2 devices</dd></div>
        <div class="order-total"><dt>Due today</dt><dd data-summary-total>$35</dd></div>
      </dl>
      <p class="dialog-note" data-summary-note>All five platforms, two activated devices and every export format. Taxes are calculated at checkout.</p>
      <p class="dialog-fine" data-summary-includes>All updates while active, Developer tools and priority support. Cancel any time.</p>
      <div class="dialog-actions">
        <a class="btn btn-primary" href="mailto:hello@alpha0.studio?subject=Alpha0%20order" data-order-link>Continue to checkout <svg class="ico"><use href="#i-arrow" /></svg></a>
        <button class="btn btn-ghost" type="button" data-get>Start the free trial instead</button>
      </div>
      <output class="dialog-status" data-dialog-status aria-live="polite"></output>
      <p class="dialog-fine">Pre-launch orders are reserved by email. No payment is taken until your key and installer are ready.</p>
    </dialog>

{GET_DIALOG}'''

# ---------------------------------------------------------------------------
# Licensing
# ---------------------------------------------------------------------------
licensing_body = f'''      <section class="section page-section" id="licensing">
        <div class="wrap">
          {licensing_inner}
          <div class="pricing-help">
            <div><p class="eyebrow">Questions about a key?</p><h3>We answer these personally.</h3><p>Lost device slot, a move between machines, a school purchase order — write to us and a human will sort it out.</p></div>
            <div class="pricing-help-actions"><a class="btn btn-outline" href="mailto:support@alpha0.studio?subject=Licensing%20question">Contact support</a><a class="btn btn-ghost" href="faq.html">Read the FAQ <svg class="ico"><use href="#i-arrow" /></svg></a></div>
          </div>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>Buy once. Work offline.</h2><p>Activate on the devices you actually use.</p></div>
          <a class="btn btn-primary btn-lg" href="pricing.html#plans">See license options</a>
        </div>
      </section>
'''

# ---------------------------------------------------------------------------
# FAQ
# ---------------------------------------------------------------------------
faq_body = f'''      <section class="section page-section" id="faq">
        <div class="wrap faq-wrap">
          {faq_inner}
          <div class="faq-extra">
            <h2 class="faq-extra-title">Community &amp; marketplace</h2>
            <div class="faq">
              <details><summary>Is the marketplace open?<svg class="ico chev"><use href="#i-chevron" /></svg></summary><p>The package catalogue is a preview: every package page is real, but installing is local and publishing opens with accounts. In this release, Alpha0 installs packages you already have on disk — nothing executes outside the sandbox.</p></details>
              <details><summary>Can I post in the forum?<svg class="ico chev"><use href="#i-chevron" /></svg></summary><p>Reading is open. Posting, reactions and moderation tools open with the community launch; the composer on a thread saves a draft locally so you do not lose a long answer.</p></details>
              <details><summary>How do I submit a package?<svg class="ico chev"><use href="#i-chevron" /></svg></summary><p>Build a validated <code>.a0x</code> package in the Developer workspace, then email <a href="mailto:hello@alpha0.studio?subject=Marketplace%20submission">hello@alpha0.studio</a> with the package and a short description. We review permissions before anything is listed.</p></details>
            </div>
          </div>
          <p class="section-link"><a class="text-link" href="licensing.html">Read how licensing works <svg class="ico"><use href="#i-arrow" /></svg></a></p>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>Still curious?</h2><p>Try the studio for three months and see for yourself.</p></div>
          <a class="btn btn-primary btn-lg" href="pricing.html#plans">Start the trial</a>
        </div>
      </section>
'''

# ---------------------------------------------------------------------------
# Marketplace
# ---------------------------------------------------------------------------
def package_card(p: dict, idx: int) -> str:
    badge = f'<span class="package-badge">{p["badge"]}</span>' if p['badge'] else ''
    return f'''<article class="package-card" data-package-card data-package="{p['slug']}" data-category="{p['category']}" data-title="{html.escape(p['name'])}" data-tags="{html.escape(' '.join(p['tags']))}" data-price="{p['priceValue']}" data-rating="{p['rating']}" data-downloads="{p['downloads']}">
              <a class="package-hit" href="marketplace-package.html?pkg={p['slug']}">
                <header class="package-top"><span class="package-num">{idx:02d}</span>{badge}<span class="package-rating"><svg class="ico"><use href="#i-star" /></svg> {p['rating']}</span></header>
                <span class="package-monogram" aria-hidden="true">{p['name'][0]}</span>
                <h3>{p['name']}</h3>
                <p class="package-author">by {p['author']}</p>
                <p class="package-blurb">{p['blurb']}</p>
                <footer class="package-foot"><span class="package-cat">{p['category']}</span><span class="package-price">{p['price']}</span></footer>
              </a>
            </article>'''


package_cards = '\n'.join(package_card(p, i + 1) for i, p in enumerate(packages))

category_labels = {'Color': 'Colour', 'Rigs': 'Rigs', 'Pipeline': 'Pipeline'}
category_chips = '\n'.join(
    f'              <button class="chip" type="button" data-filter="{html.escape(cat)}" aria-pressed="false">{category_labels.get(cat, cat)}</button>'
    for cat in sorted({p['category'] for p in packages})
)
featured = [pkg for pkg in packages if pkg.get('featured')]
featured_cards = '\n'.join(
    f'''<a class="featured-package" href="marketplace-package.html?pkg={p['slug']}">
              <span class="featured-package-kicker">{p['category']} · {p['price']}</span>
              <h3>{p['name']}</h3>
              <p>{p['blurb']}</p>
              <span class="featured-package-meta">by {p['author']} · {p['rating']} <svg class="ico"><use href="#i-star" /></svg> · {p['downloads']} installs</span>
            </a>''' for p in featured
)
featured_cards = '\n'.join(
    f'''<a class="featured-package" href="marketplace-package.html?pkg={p['slug']}">
              <span class="featured-package-kicker">{p['category']} · {p['price']}</span>
              <h3>{p['name']}</h3>
              <p>{p['blurb']}</p>
              <span class="featured-package-meta">by {p['author']} · {p['rating']} <svg class="ico"><use href="#i-star" /></svg> · {p['downloads']} installs</span>
            </a>''' for p in featured
)

marketplace_body = f'''      <section class="page-hero marketplace-hero">
        <div class="wrap">
          <div class="marketplace-hero-top">
            <div>
              <p class="eyebrow">Marketplace · preview catalogue</p>
              <h1>The package index.</h1>
              <p class="lede">Curves, rigs, type benches, sound beds and delivery presets — built by people who use Alpha0 every day. Browse the catalogue; installs are local until accounts open.</p>
            </div>
            <div class="marketplace-stamp" aria-hidden="true"><span>{len(packages):02d}</span><small>packages<br />in this preview</small></div>
          </div>
          <form class="catalog-search" role="search" data-catalog-search>
            <label class="sr-only" for="package-search">Search packages</label>
            <svg class="ico" aria-hidden="true"><use href="#i-search" /></svg>
            <input id="package-search" type="search" name="q" placeholder="Search by name, maker or tag…" autocomplete="off" data-package-search />
            <button class="btn btn-primary btn-sm" type="submit">Search</button>
          </form>
          <div class="marketplace-stats">
            <span><b>{len(packages)}</b> packages</span><span><b>{len({p['author'] for p in packages})}</b> makers</span><span><b>{len({p['category'] for p in packages})}</b> categories</span><span><b>100%</b> permission-reviewed</span>
          </div>
        </div>
      </section>

      <section class="section" id="staff-picks">
        <div class="wrap">
          <header class="section-head split-head">
            <div><p class="eyebrow">01 · Staff picks</p><h2>Start with these.</h2></div>
            <p class="section-lede">Three packages we reach for first: a motion kit, a board page and a type bench. All three install locally and keep their graphs editable.</p>
          </header>
          <div class="featured-grid">
            {featured_cards}
          </div>
        </div>
      </section>

      <section class="section section-alt" id="catalogue">
        <div class="wrap">
          <header class="section-head split-head">
            <div><p class="eyebrow">02 · The catalogue</p><h2>All packages.</h2></div>
            <p class="section-lede">Filter by discipline or search for a tool. Prices are one-time; free packages stay free. No package can phone home or read a project it was not given.</p>
          </header>
          <div class="catalog-bar">
            <div class="filter-chips" role="group" aria-label="Filter by category">
              <button class="chip is-active" type="button" data-filter="all" aria-pressed="true">All</button>
{category_chips}
            </div>
            <div class="catalog-sort">
              <label for="catalog-sort">Sort by</label>
              <select id="catalog-sort" data-package-sort>
                <option value="featured">Featured</option>
                <option value="rating">Highest rated</option>
                <option value="downloads">Most installed</option>
                <option value="price">Price: low to high</option>
              </select>
            </div>
          </div>
          <p class="catalog-count" aria-live="polite"><span data-result-count>{len(packages)}</span> packages</p>
          <div class="package-grid" data-catalog>
{package_cards}
          </div>
          <div class="empty-state" data-empty hidden>
            <span class="card-icon"><svg class="ico"><use href="#i-search" /></svg></span>
            <h3>No packages match that.</h3>
            <p>Try a shorter search, a different spelling, or clear the category filter.</p>
            <button class="btn btn-outline btn-sm" type="button" data-clear-filters>Clear filters</button>
          </div>
          <aside class="marketplace-callout">
            <div><p class="eyebrow">Make something useful</p><h3>Publish a package.</h3><p>Build a validated <code>.a0x</code> package in the Developer workspace. We review permissions and version history before a listing goes live.</p></div>
            <a class="btn btn-primary" href="mailto:hello@alpha0.studio?subject=Marketplace%20submission">Submit a package <svg class="ico"><use href="#i-arrow" /></svg></a>
          </aside>
        </div>
      </section>
'''

# Package detail static values (first package); JS fills the rest from the query.
p0 = packages[0]
p0_features = '\n'.join(f'                <li><svg class="ico"><use href="#i-check" /></svg> {f}</li>' for f in p0['features'])
p0_changelog = '\n'.join(f'                <li><span>{v}</span><p>{d}</p></li>' for v, d in p0['changelog'])
related = [packages[1], packages[2], packages[3]]
related_cards = '\n'.join(
    f'''<a class="related-package" href="marketplace-package.html?pkg={p['slug']}"><span class="related-cat">{p['category']}</span><h3>{p['name']}</h3><p>by {p['author']}</p><span class="related-price">{p['price']}</span></a>''' for p in related
)

package_detail_body = f'''      <nav class="breadcrumb wrap" aria-label="Breadcrumb">
        <a href="marketplace.html">Marketplace</a><span aria-hidden="true">/</span><a href="marketplace.html" data-pkg-category>{p0['category']}</a><span aria-hidden="true">/</span><span data-pkg-name>{p0['name']}</span>
      </nav>

      <section class="package-detail">
        <div class="wrap detail-grid">
          <article class="detail-main">
            <header class="detail-head">
              <div class="detail-title">
                <p class="eyebrow" data-pkg-eyebrow>{p0['category']} · {p0['compat']}</p>
                <h1 data-pkg-title>{p0['name']}</h1>
                <p class="detail-byline">by <a href="marketplace.html" data-pkg-author>{p0['author']}</a> · updated <span data-pkg-updated>{p0['updated']}</span></p>
              </div>
              <span class="package-monogram detail-monogram" aria-hidden="true" data-pkg-monogram>{p0['name'][0]}</span>
            </header>
            <p class="detail-lede" data-pkg-blurb>{p0['blurb']}</p>
            <div class="detail-meta">
              <span><svg class="ico"><use href="#i-star" /></svg> <b data-pkg-rating>{p0['rating']}</b> · <span data-pkg-reviews>{len(p0['reviews'])}</span> reviews</span>
              <span><svg class="ico"><use href="#i-download" /></svg> <b data-pkg-downloads>{p0['downloads']}</b> installs</span>
              <span><svg class="ico"><use href="#i-layers" /></svg> v<span data-pkg-version>{p0['version']}</span></span>
            </div>

            <section class="detail-section" id="overview">
              <h2>Overview</h2>
              <p data-pkg-description>{p0['description']}</p>
              <ul class="ticks detail-ticks" data-pkg-features>{p0_features}</ul>
            </section>

            <section class="detail-section" id="changelog">
              <h2>Version history</h2>
              <ul class="changelog" data-pkg-changelog>{p0_changelog}</ul>
            </section>

            <section class="detail-section" id="reviews">
              <h2>Reviews</h2>
              <div class="review-grid" data-pkg-reviews-grid>
                <article class="review-card"><div class="review-top"><span class="avatar" style="--avatar:#62d7c2">AR</span><span><b>Ada R.</b><small>2 weeks ago</small></span><span class="review-stars">★★★★★</span></div><p>“The curve search alone saved me an afternoon. Everything is legible, and I can pull the graph apart when a shot needs something stranger.”</p></article>
                <article class="review-card"><div class="review-top"><span class="avatar" style="--avatar:#9be9da">KM</span><span><b>Kai M.</b><small>1 month ago</small></span><span class="review-stars">★★★★★</span></div><p>“Installed offline, read the manifest, nothing surprising. This is how a plugin should behave.”</p></article>
                <article class="review-card"><div class="review-top"><span class="avatar" style="--avatar:#3eb9a6">JS</span><span><b>June S.</b><small>1 month ago</small></span><span class="review-stars">★★★★☆</span></div><p>“Wish there were a few more staging guides for wide shots, but the ones here are excellent. Would buy again.”</p></article>
              </div>
            </section>
          </article>

          <aside class="detail-side">
            <div class="install-panel">
              <p class="eyebrow">Install</p>
              <div class="install-price"><span data-pkg-price>{p0['price']}</span><small>one-time · {p0['size']}</small></div>
              <button class="btn btn-primary btn-block" type="button" data-install data-pkg-slug="{p0['slug']}">
                <svg class="ico"><use href="#i-download" /></svg> <span data-install-label>Get this package</span>
              </button>
              <button class="btn btn-outline btn-block" type="button" data-save aria-pressed="false">
                <svg class="ico"><use href="#i-star" /></svg> <span data-save-label>Save</span>
              </button>
              <output class="install-status" data-install-status aria-live="polite">Copies the package ID so you can find it in Alpha0 → Marketplace. This preview does not download or run anything.</output>
              <dl class="install-facts">
                <div><dt>Version</dt><dd data-pkg-version>{p0['version']}</dd></div>
                <div><dt>Updated</dt><dd data-pkg-updated>{p0['updated']}</dd></div>
                <div><dt>Size</dt><dd data-pkg-size>{p0['size']}</dd></div>
                <div><dt>Compatibility</dt><dd data-pkg-compat>{p0['compat']}</dd></div>
              </dl>
            </div>
            <div class="permission-panel">
              <p class="eyebrow">Permissions</p>
              <ul class="permission-list">
                <li><svg class="ico"><use href="#i-check" /></svg> Read the active project</li>
                <li><svg class="ico"><use href="#i-check" /></svg> Add nodes and panels</li>
                <li><svg class="ico"><use href="#i-lock" /></svg> No network access</li>
                <li><svg class="ico"><use href="#i-lock" /></svg> No files outside the project</li>
              </ul>
              <p class="permission-note">Declared in <code>manifest.json</code>; enforced by the sandbox. Review it before installing.</p>
            </div>
            <div class="maker-panel">
              <p class="eyebrow">Maker</p>
              <div class="maker-row"><span class="avatar" style="--avatar:#a9eee2">{p0['author'][0]}</span><div><b>{p0['author']}</b><small>{sum(1 for q in packages if q['author'] == p0['author'])} package{'s' if sum(1 for q in packages if q['author'] == p0['author']) != 1 else ''} in the index</small></div></div>
              <a class="text-link" href="mailto:hello@alpha0.studio?subject=Package%20question">Contact the maker <svg class="ico"><use href="#i-arrow" /></svg></a>
            </div>
          </aside>
        </div>
      </section>

      <section class="section section-alt" id="related">
        <div class="wrap">
          <header class="section-head split-head"><div><p class="eyebrow">Keep looking</p><h2>Related packages.</h2></div><p class="section-lede">Same discipline, different angle.</p></header>
          <div class="related-grid" data-pkg-related>{related_cards}</div>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>Build your own.</h2><p>The Developer workspace exports validated <code>.a0x</code> packages.</p></div>
          <a class="btn btn-primary btn-lg" href="features.html#workspaces">See the workspace</a>
        </div>
      </section>
'''

# ---------------------------------------------------------------------------
# Forum
# ---------------------------------------------------------------------------
forum_categories = [
    ('Announcements', 'Release notes, preview invites and things we broke on purpose.', '1 thread', 'i-spark', '#62d7c2'),
    ('Show &amp; Tell', 'Finished frames, works in progress and the honest process notes.', '2 threads', 'i-clapper', '#62d7c2'),
    ('Help &amp; Troubleshooting', 'A real answer from someone who has hit the same wall.', '2 threads', 'i-message', '#62d7c2'),
    ('Feature Requests', 'What should the next build do? Argue politely.', '1 thread', 'i-spark', '#62d7c2'),
    ('Plugins &amp; Nodes', 'Packages, graphs, manifests and the strange thing you made.', '1 thread', 'i-nodes', '#62d7c2'),
    ('Bug Reports', 'Reproducible steps, version numbers and no shame.', '1 thread', 'i-shield', '#62d7c2'),
]
forum_category_cards = '\n'.join(
    f'''<a class="category-card" href="forum.html#latest"><span class="category-icon" style="--cat:{color}"><svg class="ico"><use href="#{icon}" /></svg></span><span class="category-copy"><h3>{name}</h3><p>{desc}</p></span><span class="category-count">{count}</span></a>'''
    for name, desc, count, icon, color in forum_categories
)

threads_db = json.loads((Path(__file__).resolve().parent.parent / 'site' / 'data' / 'threads.json').read_text())

room_counts = {}
for t in threads_db:
    room_counts[t['room']] = room_counts.get(t['room'], 0) + 1

thread_rows = '\n'.join(
    f'''<a class="thread-row" href="forum-thread.html?tid={t['slug']}" data-thread data-title="{html.escape(t['title'])}" data-category="{html.escape(t['room'])}" data-tid="{t['slug']}">
              <span class="avatar" style="--avatar:{t['color']}">{t['initials']}</span>
              <span class="thread-main"><span class="thread-cat">{html.escape(t['room'])}</span><span class="thread-title">{html.escape(t['title'])}</span><span class="thread-by">by {t['author']} · {t['activity']}</span></span>
              <span class="thread-stats"><b>{len(t['replies'])}</b><small>replies</small></span>
              <span class="thread-stats"><b>{t['views'] if t['views'] < 1000 else f"{t['views'] / 1000:.1f}k"}</b><small>views</small></span>
            </a>''' for t in threads_db
)

forum_body = f'''      <section class="page-hero forum-hero">
        <div class="wrap">
          <div class="forum-hero-top">
            <div>
              <p class="eyebrow">Forum · community preview</p>
              <h1>Make it. Show it. Ask.</h1>
              <p class="lede">A place for critique, troubleshooting and the small discoveries that never make it into a manual. The threads below are a working sample; reading is open, posting opens with the community launch.</p>
            </div>
            <div class="forum-stamp" aria-hidden="true"><span>{len(threads_db):02d}</span><small>live threads<br />in this preview</small></div>
          </div>
          <div class="forum-hero-actions">
            <form class="forum-search" role="search" data-forum-search>
              <label class="sr-only" for="forum-query">Search discussions</label>
              <svg class="ico" aria-hidden="true"><use href="#i-search" /></svg>
              <input id="forum-query" type="search" placeholder="Search discussions, tags, people…" autocomplete="off" data-thread-search />
              <button class="btn btn-outline btn-sm" type="submit">Search</button>
            </form>
            <button class="btn btn-primary" type="button" data-new-thread>
              <svg class="ico"><use href="#i-plus" /></svg> Start a thread
            </button>
          </div>
          <div class="forum-stats">
            <span><b>{len(threads_db)}</b> live threads</span><span><b>{len(room_counts)}</b> rooms</span><span><b>{sum(len(t['replies']) for t in threads_db) + len(threads_db)}</b> posts</span><span><b>0</b> accounts required</span>
          </div>
        </div>
      </section>

      <section class="section" id="categories">
        <div class="wrap">
          <header class="section-head split-head">
            <div><p class="eyebrow">01 · Find your room</p><h2>Six places to start.</h2></div>
            <p class="section-lede">Pick the room that matches the question. If you are not sure, Help is always a safe default — nobody minds.</p>
          </header>
          <div class="category-grid">{forum_category_cards}</div>
        </div>
      </section>

      <section class="section section-alt" id="latest">
        <div class="wrap">
          <header class="section-head split-head">
            <div><p class="eyebrow">02 · Latest</p><h2>What people are talking about.</h2></div>
            <p class="section-lede" data-thread-status aria-live="polite">Showing the latest across every room.</p>
          </header>
          <div class="thread-list" data-thread-list>
{thread_rows}
          </div>
          <div class="empty-state" data-thread-empty hidden>
            <span class="card-icon"><svg class="ico"><use href="#i-search" /></svg></span>
            <h3>Nothing matches that search.</h3>
            <p>Try a shorter phrase, or clear the search to see every room.</p>
            <button class="btn btn-outline btn-sm" type="button" data-clear-thread-search>Clear search</button>
          </div>
          <p class="section-link"><a class="text-link" href="forum-thread.html">Open a sample thread <svg class="ico"><use href="#i-arrow" /></svg></a></p>
        </div>
      </section>

      <section class="section" id="guidelines">
        <div class="wrap">
          <header class="section-head split-head">
            <div><p class="eyebrow">03 · House rules</p><h2>Be useful. Be specific. Be kind.</h2></div>
            <p class="section-lede">Four rules, no manifesto. They apply to critique, bug reports and the marketplace.</p>
          </header>
          <ol class="guideline-grid">
            <li><span class="step-num">1</span><h3>Critique the work, not the person.</h3><p>Say what you see, what you would try, and why. “This is bad” is not a note.</p></li>
            <li><span class="step-num">2</span><h3>Show your steps.</h3><p>Version, platform, what you expected and what happened. A short screen recording beats a paragraph.</p></li>
            <li><span class="step-num">3</span><h3>Search before you post.</h3><p>Somebody has probably hit the same wall. Add to the thread instead of starting a twin.</p></li>
            <li><span class="step-num">4</span><h3>No piracy, no scraped assets.</h3><p>Share work you have the right to share. Credit references and collaborators.</p></li>
          </ol>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>Bring the strange thing.</h2><p>The forum is better with work in progress.</p></div>
          <button class="btn btn-primary btn-lg" type="button" data-new-thread>Start a thread</button>
        </div>
      </section>

    <dialog class="dialog" id="new-thread-dialog" aria-labelledby="new-thread-title">
      <div class="dialog-head">
        <div><p class="eyebrow">New thread</p><h2 id="new-thread-title">What are you working on?</h2></div>
        <button class="dialog-close" type="button" aria-label="Close">×</button>
      </div>
      <form class="thread-form" data-thread-form>
        <label>Room<select name="category" data-thread-category><option>Help &amp; Troubleshooting</option><option>Show &amp; Tell</option><option>Feature Requests</option><option>Plugins &amp; Nodes</option><option>Bug Reports</option></select></label>
        <label>Title<input name="title" type="text" required maxlength="120" placeholder="A short, specific title" /></label>
        <label>Post<textarea name="body" rows="5" required placeholder="What are you trying to do, and what happened?"></textarea></label>
        <div class="thread-form-actions"><button class="btn btn-primary" type="submit">Save draft</button><button class="btn btn-ghost" type="button" data-close-dialog>Cancel</button></div>
        <output class="form-status" data-thread-form-status aria-live="polite">Posting opens with accounts. Drafts save in this browser.</output>
      </form>
    </dialog>
'''

default_thread = threads_db[0]

thread_op_html = '\n'.join(f'                <p>{para}</p>' for para in default_thread['op'])
reply_html = '\n'.join(
    f'''<article class="post" data-post-id="{i}"><header class="post-head"><span class="avatar" style="--avatar:{r['color']}">{r['initials']}</span><div><b>{r['author']}</b><small>{r['role']} · {r['time']}</small></div><span class="post-vote"><button type="button" data-vote aria-label="Upvote post">▲</button><span data-votes>{2 + (i * 3) % 7}</span></span></header><div class="post-body"><p>{r['body']}</p></div><footer class="post-foot"><button class="text-button" type="button" data-reply-to="{r['author']}">Reply</button><span>Report</span></footer></article>'''
    for i, r in enumerate(default_thread['replies'])
)
thread_code_block = (
    f'<pre class="code-block"><code>{default_thread["op_code"]}</code></pre>' if default_thread.get('op_code') else ''
)
thread_outro = f'<p>{default_thread["op_outro"]}</p>' if default_thread.get('op_outro') else ''
thread_tags = ''.join(f'<span class="tag">{html.escape(tag)}</span>' for tag in default_thread['tags'])
related_threads = [t for t in threads_db if t['slug'] != default_thread['slug']][:3]
related_thread_links = '\n'.join(
    f"""              <a class="related-thread" href="forum-thread.html?tid={t['slug']}">{html.escape(t['title'])}</a>"""
    for t in related_threads
)

thread_detail_body = f'''      <nav class="breadcrumb wrap" aria-label="Breadcrumb">
        <a href="forum.html">Forum</a><span aria-hidden="true">/</span><a href="forum.html#latest" data-t-room>{html.escape(default_thread['room'])}</a><span aria-hidden="true">/</span><span data-t-crumb>{html.escape(default_thread['title'][:28])}</span>
      </nav>

      <section class="thread-detail">
        <div class="wrap detail-grid thread-grid">
          <article class="thread-main-col">
            <header class="thread-head">
              <p class="eyebrow" data-t-eyebrow>{html.escape(default_thread['room'])} · {html.escape(default_thread['status'])}</p>
              <h1 data-t-title>{html.escape(default_thread['title'])}</h1>
              <div class="thread-byline"><span class="avatar" style="--avatar:{default_thread['color']}">{default_thread['initials']}</span><span data-t-byline>{default_thread['author']} · {default_thread['activity']} ago · {default_thread['views']} views</span><span class="thread-tags" data-t-tags>{thread_tags}</span></div>
            </header>

            <article class="post post-op" data-op-post>
              <div class="post-body" data-t-op>
{thread_op_html}
{thread_code_block}
{thread_outro}
              </div>
              <footer class="post-foot"><button class="text-button" type="button" data-reply-to="{default_thread['author']}">Reply</button><span>Report</span></footer>
            </article>

            <div class="post-divider"><span data-t-reply-count>{len(default_thread['replies'])} replies</span></div>
            <div class="post-list" data-post-list>
{reply_html}
            </div>

            <form class="reply-composer" data-reply-form>
              <h2>Add a reply</h2>
              <p class="reply-identity" data-reply-identity aria-live="polite"></p>
              <button class="reply-target" type="button" data-reply-target aria-label="Clear reply target" hidden></button>
              <label class="sr-only" for="reply-name">Your name</label>
              <input id="reply-name" type="text" name="name" placeholder="Your name" autocomplete="nickname" />
              <label class="sr-only" for="reply-body">Your reply</label>
              <textarea id="reply-body" name="body" rows="5" required placeholder="Share the fix, the steps, or the thing you tried that did not work…" data-reply-body></textarea>
              <div class="reply-actions"><button class="btn btn-primary" type="submit">Post reply</button><span class="reply-note" data-reply-note>Replies save to this browser's local database; posting opens with accounts.</span></div>
              <output class="form-status" data-reply-status aria-live="polite"></output>
            </form>
          </article>

          <aside class="detail-side thread-side">
            <div class="thread-facts">
              <p class="eyebrow">Thread</p>
              <dl data-t-facts><div><dt>Room</dt><dd>{html.escape(default_thread['room'])}</dd></div><div><dt>Started</dt><dd>{default_thread['activity']} ago</dd></div><div><dt>Replies</dt><dd>{len(default_thread['replies'])}</dd></div><div><dt>Views</dt><dd>{default_thread['views']}</dd></div><div><dt>Status</dt><dd>{html.escape(default_thread['status'])}</dd></div></dl>
            </div>
            <div class="permission-panel">
              <p class="eyebrow">Before you post</p>
              <ul class="permission-list"><li><svg class="ico"><use href="#i-check" /></svg> Version and platform</li><li><svg class="ico"><use href="#i-check" /></svg> Steps to reproduce</li><li><svg class="ico"><use href="#i-check" /></svg> What you already tried</li></ul>
              <p class="permission-note">A minimal project file helps more than a video of the whole screen.</p>
            </div>
            <div class="maker-panel">
              <p class="eyebrow">Related threads</p>
              <div data-t-related>
{related_thread_links}
              </div>
            </div>
          </aside>
        </div>
      </section>

      <section class="cta-band">
        <div class="wrap cta-inner">
          <img src="./assets/mark.svg?v=20270107" alt="" width="44" height="44" />
          <div><h2>Ask the next question.</h2><p>Somebody here has hit the same wall.</p></div>
          <a class="btn btn-primary btn-lg" href="forum.html#latest">Back to the forum</a>
        </div>
      </section>
'''

# Legal (rebuild chrome, keep the agreement copy)
# ---------------------------------------------------------------------------
old_legal = (Path(__file__).resolve().parent / 'legal-source.html').read_text()
legal_title = re.search(r'<title>(.*?)</title>', old_legal, re.S).group(1)
legal_desc = re.search(r'<meta name="description" content="(.*?)"', old_legal, re.S).group(1)
legal_main = between(old_legal, '<main class="legal" id="main">', '</main>').strip()
legal_body = f'<div class="legal">\n{legal_main}\n    </div>\n'

# ---------------------------------------------------------------------------
# Account (local profiles) and search
# ---------------------------------------------------------------------------
auth_body = f'''      <section class="page-hero auth-hero">
        <div class="wrap">
          <p class="eyebrow">Account</p>
          <h1>Your work. Your name.</h1>
          <p class="lede">One profile for the forum, the marketplace and your library — wherever Alpha0 runs, the same you.</p>
          <div class="hero-facts">
            <span data-mode-fact>Local-first · nothing leaves your device</span>
            <span data-sec-fact>Passwords hashed, never stored raw</span>
            <span>Delete anytime, for real</span>
          </div>
        </div>
      </section>

      <section class="section page-section">
        <div class="wrap">

          <div class="account-shell" data-account-panel>
            <div class="auth-card auth-entry" data-auth-signed-out>
          <p class="storage-note" data-storage-note hidden></p>
              <div class="auth-tabs" role="tablist" aria-label="Sign in or create an account">
                <button type="button" role="tab" aria-selected="true" aria-controls="pane-signup" data-auth-tab="signup">Create account</button>
                <button type="button" role="tab" aria-selected="false" aria-controls="pane-signin" data-auth-tab="signin">Sign in</button>
              </div>

              <div class="auth-pane" id="pane-signup" role="tabpanel" data-auth-pane="signup">
                <form data-signup-form novalidate>
                  <label>Display name
                    <input type="text" name="name" required minlength="2" maxlength="40" placeholder="Kosi" autocomplete="name" />
                    <small class="field-note">Two characters minimum — this is how the forum knows you.</small>
                  </label>
                  <label>Email
                    <input type="email" name="email" required placeholder="you@studio.com" autocomplete="email" inputmode="email" />
                  </label>
                  <label>Password
                    <span class="pw-wrap">
                      <input type="password" name="password" required minlength="8" placeholder="8+ characters, one number" autocomplete="new-password" data-pw-input />
                      <button type="button" class="pw-toggle" data-pw-toggle aria-label="Show password">Show</button>
                    </span>
                  </label>
                  <span class="pw-meter" data-pw-meter data-strength="0" aria-live="polite">
                    <span class="pw-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                    <span class="pw-note" data-pw-note>Minimum 8 characters, with at least one number.</span>
                  </span>
                  <button class="btn btn-primary btn-block" type="submit" data-signup-submit>Create account</button>
                  <output class="form-status" data-signup-status aria-live="polite"></output>
                </form>
              </div>

              <div class="auth-pane" id="pane-signin" role="tabpanel" data-auth-pane="signin" hidden>
                <form data-signin-form novalidate>
                  <label>Email
                    <input type="email" name="email" required placeholder="you@studio.com" autocomplete="email" inputmode="email" />
                  </label>
                  <label>Password
                    <span class="pw-wrap">
                      <input type="password" name="password" required minlength="8" placeholder="Your password" autocomplete="current-password" data-signin-pw />
                      <button type="button" class="pw-toggle" data-signin-toggle aria-label="Show password">Show</button>
                    </span>
                  </label>
                  <button class="btn btn-primary btn-block" type="submit" data-signin-submit>Sign in</button>
                  <output class="form-status" data-signin-status aria-live="polite"></output>
                  <p class="auth-note" data-auth-note>No verification email by design — this preview has no mail server and no backend.</p>
                </form>
                <p class="form-foot"><button type="button" class="linklike" data-recover-link>Forgot password?</button></p>
              </div>

              <div class="auth-pane" id="pane-recover" role="tabpanel" data-auth-pane="recover" hidden>
                <form data-recover-form novalidate>
                  <label>Email
                    <input type="email" name="email" required placeholder="you@studio.com" autocomplete="email" inputmode="email" />
                  </label>
                  <label>Recovery code
                    <input type="text" name="code" required placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" class="mono-input" />
                    <small class="field-note">The 16-character code from your recovery kit — shown once when you signed up.</small>
                  </label>
                  <label>New password
                    <span class="pw-wrap">
                      <input type="password" name="next" required minlength="8" placeholder="8+ characters, one number" autocomplete="new-password" data-recover-pw />
                      <button type="button" class="pw-toggle" data-recover-toggle aria-label="Show password">Show</button>
                    </span>
                  </label>
                  <button class="btn btn-primary btn-block" type="submit" data-recover-submit>Recover account</button>
                  <output class="form-status" data-recover-status aria-live="polite"></output>
                  <p class="form-foot"><button type="button" class="linklike" data-recover-back>Back to sign in</button></p>
                </form>
              </div>
            </div>

            <div class="account-center" data-auth-signed-in hidden>
              <aside class="recovery-offer" data-recovery-offer hidden>
                <div>
                  <strong>Save your recovery kit now</strong>
                  <p>If you ever forget your password, this code is the only way back in. It is shown once and stored only as a hash.</p>
                  <code class="recovery-code" data-recovery-code>—</code>
                </div>
                <div class="recovery-actions">
                  <button class="btn btn-outline btn-sm" type="button" data-recovery-copy>Copy code</button>
                  <button class="btn btn-ghost btn-sm" type="button" data-recovery-done>I saved it</button>
                </div>
              </aside>
              <header class="account-head">
                <span class="avatar profile-avatar" data-profile-avatar></span>
                <div class="profile-id">
                  <h2 data-profile-name-view></h2>
                  <p><span data-profile-handle></span> · <span data-profile-meta></span></p>
                </div>
                <button class="btn btn-ghost" type="button" data-signout>Sign out</button>
              </header>

              <nav class="account-tabs" role="tablist" aria-label="Account sections">
                <button type="button" role="tab" aria-selected="true" data-acct-tab="profile">Profile</button>
                <button type="button" role="tab" aria-selected="false" data-acct-tab="security">Security</button>
                <button type="button" role="tab" aria-selected="false" data-acct-tab="devices">Devices</button>
              </nav>

              <div class="acct-pane acct-grid" data-acct-pane="profile">
                <form class="auth-card profile-form" data-profile-form>
                  <label>Display name
                    <input type="text" data-profile-name maxlength="40" autocomplete="name" />
                  </label>
                  <label>Bio
                    <textarea data-profile-bio rows="3" maxlength="280" placeholder="What do you make?"></textarea>
                  </label>
                  <fieldset class="color-row">
                    <legend>Accent</legend>
                    <button type="button" class="swatch" data-color="#62d7c2" aria-label="Mint accent"></button>
                    <button type="button" class="swatch" data-color="#9be9da" aria-label="Frost accent"></button>
                    <button type="button" class="swatch" data-color="#3eb9a6" aria-label="Sea accent"></button>
                    <button type="button" class="swatch" data-color="#a9eee2" aria-label="Ice accent"></button>
                    <button type="button" class="swatch" data-color="#7fe3cf" aria-label="Spear accent"></button>
                    <button type="button" class="swatch" data-color="#c5c7cf" aria-label="Steel accent"></button>
                  </fieldset>
                  <div class="avatar-row">
                    <button class="btn btn-outline" type="button" data-avatar-btn>Upload avatar</button>
                    <button class="btn btn-ghost" type="button" data-avatar-clear>Remove</button>
                    <input type="file" accept="image/*" data-avatar-input hidden aria-label="Avatar image" />
                  </div>
                  <div class="save-line">
                    <button class="btn btn-primary" type="submit" data-profile-submit>Save profile</button>
                    <output class="form-status" data-profile-status aria-live="polite"></output>
                  </div>
                </form>
                <aside class="acct-side">
                  <dl class="activity-stats">
                    <div><dt>Replies written</dt><dd data-stat-replies>0</dd></div>
                    <div><dt>Votes cast</dt><dd data-stat-votes>0</dd></div>
                    <div><dt>Saved packages</dt><dd data-stat-saved>0</dd></div>
                    <div><dt>Installed</dt><dd data-stat-installed>0</dd></div>
                  </dl>
                  <h3 class="trail-head">Saved &amp; installed</h3>
                  <div class="saved-grid" data-saved-grid></div>
                  <h3 class="trail-head">Reply trail</h3>
                  <div class="recent-replies" data-recent-replies></div>
                  <div class="auth-card account-details">
                    <h3 class="pane-title">Account &amp; data</h3>
                    <p class="pane-sub">Signed in as <strong data-email-view>—</strong></p>
                    <form class="email-form" data-email-form>
                      <label>New email<input type="email" data-email-input autocomplete="email" placeholder="you@studio.com" required /></label>
                      <label>Confirm with password<input type="password" data-email-pw autocomplete="current-password" placeholder="Your password" required /></label>
                      <div class="pw-change-actions">
                        <button class="btn btn-outline" type="submit" data-email-submit>Update email</button>
                        <button class="btn btn-outline" type="button" data-export-btn>Download my data</button>
                      </div>
                      <output class="form-status" data-email-status aria-live="polite"></output>
                    </form>
                    <p class="auth-note">Export is a JSON file with your profile, replies, votes, library and audit trail.</p>
                  </div>
                </aside>
              </div>

              <div class="acct-pane" data-acct-pane="security" hidden>
                <div class="acct-grid">
                  <div class="auth-card">
                    <h3 class="pane-title">Change password</h3>
                    <form class="pw-change-form" data-password-form>
                      <label>Current password<input type="password" data-pw-current autocomplete="current-password" required /></label>
                      <label>New password<span class="pw-wrap"><input type="password" data-pw-new autocomplete="new-password" required minlength="8" placeholder="8+ characters, one number" data-pw-change-input /><button type="button" class="pw-toggle" data-change-toggle aria-label="Show password">Show</button></span></label>
                      <div class="pw-change-actions">
                        <button class="btn btn-primary" type="submit" data-pw-submit>Update password</button>
                        <button class="btn btn-outline" type="button" data-signout-all>Sign out other devices</button>
                      </div>
                      <output class="form-status" data-pw-change-status aria-live="polite"></output>
                    </form>
                    <p class="auth-note" data-server-note>Changing your password signs out every other device and keeps this one.</p>
                  </div>
                  <div class="auth-card">
                    <h3 class="pane-title">Recovery kit</h3>
                    <p class="pane-sub">Forgot your password? This 16-character code is the only way back in. Stored hashed, shown once, replaceable with your password.</p>
                    <p><code class="recovery-code" data-recovery-code-view>—</code></p>
                    <form class="regen-form" data-recovery-regen-form>
                      <label>Confirm with your current password
                        <input type="password" data-recovery-pw autocomplete="current-password" required placeholder="Your password" />
                      </label>
                      <div class="pw-change-actions">
                        <button class="btn btn-outline" type="submit" data-recovery-regen>Regenerate code</button>
                        <button class="btn btn-ghost" type="button" data-recovery-copy2>Copy code</button>
                      </div>
                      <output class="form-status" data-recovery-status aria-live="polite"></output>
                    </form>
                  </div>
                  <div class="auth-card">
                    <h3 class="pane-title">How this account is protected</h3>
                    <dl class="security-facts">
                      <div><dt>Session</dt><dd data-sec-session>Auto signs out after 30 days of inactivity.</dd></div>
                      <div><dt>Passwords</dt><dd data-sec-passwords>SHA-256 hashed in this browser. Never stored raw, never sent anywhere.</dd></div>
                      <div><dt>Brute force</dt><dd data-sec-lock>Five wrong attempts lock sign-in for five minutes.</dd></div>
                      <div><dt>Recovery</dt><dd data-sec-recovery>Forgot-password recovery uses your saved 16-character kit code. It is hashed at rest and single-use.</dd></div>
                      <div><dt>Storage</dt><dd data-sec-storage>Profiles live under alpha0.db.* in this browser's localStorage. Clearing site data clears them.</dd></div>
                    </dl>
                  </div>
                </div>
                <h3 class="trail-head">Recent security activity</h3>
                <div class="audit-list" data-audit-list></div>
              </div>

              <div class="acct-pane" data-acct-pane="devices" hidden>
                <div class="auth-card">
                  <h3 class="pane-title">Devices signed in</h3>
                  <p class="pane-sub">Sessions live on the Alpha0 server. Signing out elsewhere revokes that device instantly.</p>
                  <div class="device-list" data-device-list></div>
                </div>
              </div>

              <footer class="danger-zone">
                <div class="danger-form">
                  <label class="danger-label">Your password<input type="password" data-delete-password autocomplete="current-password" placeholder="Type your password to confirm" /></label>
                  <button class="btn btn-ghost" type="button" data-delete-account>Delete account</button>
                </div>
                <p class="auth-note">Deleting removes the account, its sessions and library. Forum replies stay but show as by “Deleted member”.</p>
              </footer>
            </div>
          </div>
        </div>
      </section>
'''

search_body = f'''      <section class="page-hero search-hero">
        <div class="wrap">
          <p class="eyebrow">Search · everything</p>
          <h1>Find it. Fast.</h1>
          <p class="lede">One field over every page, package and thread in this preview. The index is built in your browser, from the local database.</p>
          <form class="search-form" role="search" data-search-form>
            <label class="sr-only" for="site-search">Search Alpha0</label>
            <svg class="ico" aria-hidden="true"><use href="#i-search" /></svg>
            <input id="site-search" type="search" placeholder="Easing, holds, pricing, Room Tone…" autocomplete="off" data-search-input />
          </form>
          <p class="search-hint">Press <kbd>/</kbd> or <kbd>Ctrl K</kbd> to search · <kbd>↑</kbd><kbd>↓</kbd> to browse results</p>
          <p class="search-count" data-search-count aria-live="polite"></p>
        </div>
      </section>

      <section class="section page-section" id="results">
        <div class="wrap">
          <div class="search-results" data-search-results></div>
          <div class="browse-line">
            <p class="eyebrow">Or wander</p>
            <nav class="room-line" aria-label="Browse">
              <a href="marketplace.html">Marketplace</a>
              <a href="forum.html">Forum</a>
              <a href="features.html">Features</a>
              <a href="pricing.html">Pricing</a>
              <a href="faq.html">FAQ</a>
            </nav>
          </div>
        </div>
      </section>

    <script type="application/json" id="search-pages">__SEARCH_PAGES__</script>
'''

# ---------------------------------------------------------------------------
# Write pages
# ---------------------------------------------------------------------------
pages = {
    'index.html': (
        'Alpha0 — every frame, every word, one file',
        'Alpha0 is a local-first creative studio for animation, compositing, writing and node-driven effects. One license unlocks macOS, iOS, Android, Windows and Linux.',
        'index.html',
        home_body,
        '',
    ),
    'features.html': (
        'Features — Alpha0, one file from sketch to export',
        'Timing, compositing, illustration, writing and node graphs in one local-first document. Explore the four Alpha0 workspaces.',
        'features.html',
        features_body,
        '',
    ),
    'platforms.html': (
        'Platforms — Alpha0 for macOS, Windows, Linux, iOS and Android',
        'One license, five native platforms. System requirements and download details for Alpha0.',
        'platforms.html',
        platforms_body,
        '',
    ),
    'pricing.html': (
        'Pricing — buy Alpha0 once or subscribe',
        'Personal, Studio and Studio Team pricing with a 3-month trial, perpetual licenses and a 24-month student program.',
        'pricing.html',
        pricing_body,
        '',
    ),
    'licensing.html': (
        'Licensing — how Alpha0 activation works',
        'One key, device fingerprints, offline activation and a license that does not hold your work hostage.',
        'licensing.html',
        licensing_body,
        '',
    ),
    'faq.html': (
        'FAQ — Alpha0',
        'Answers about the Alpha0 trial, licenses, offline work, refunds, the student program, the marketplace and the forum.',
        'faq.html',
        faq_body,
        '',
    ),
    'marketplace.html': (
        'Marketplace — packages for Alpha0',
        'Browse animation, effects, audio, writing, rigging, colour, pipeline and typography packages for Alpha0.',
        'marketplace.html',
        marketplace_body,
        '    <script src="./store.js?v=20270107"></script>\n    <script src="./marketplace-data.js?v=20270107"></script>\n    <script src="./marketplace.js?v=20270107"></script>\n',
    ),
    'marketplace-package.html': (
        'Essential Motion — Alpha0 Marketplace',
        'Essential Motion by Peach Labs: easing curves, staging presets and timeline behaviours for Alpha0.',
        'marketplace.html',
        package_detail_body,
        '    <script src="./store.js?v=20270107"></script>\n    <script src="./marketplace-data.js?v=20270107"></script>\n    <script src="./marketplace.js?v=20270107"></script>\n',
    ),
    'forum.html': (
        'Forum — Alpha0',
        'Show your work, ask for help and argue politely about the next build in the Alpha0 community forum.',
        'forum.html',
        forum_body,
        '    <script src="./store.js?v=20270107"></script>\n    <script src="./forum-data.js?v=20270107"></script>\n    <script src="./forum.js?v=20270107"></script>\n',
    ),
    'forum-thread.html': (
        'Timeline holds drift when I retime a nested comp — Alpha0 Forum',
        'A sample Alpha0 forum thread about timeline holds and nested comp retiming, with a workaround.',
        'forum.html',
        thread_detail_body,
        '    <script src="./store.js?v=20270107"></script>\n    <script src="./forum-data.js?v=20270107"></script>\n    <script src="./forum.js?v=20270107"></script>\n',
    ),
    'auth.html': (
        'Account — Alpha0',
        'Create a local Alpha0 profile: your name, avatar, saved packages and forum identity. Lives in this browser only.',
        'auth.html',
        auth_body,
        '    <script src="./marketplace-data.js?v=20270107"></script>\n    <script src="./forum-data.js?v=20270107"></script>\n',
    ),
    'search.html': (
        'Search — Alpha0',
        'Search every Alpha0 page, marketplace package and forum thread from one field.',
        'search.html',
        search_body,
        '    <script src="./marketplace-data.js?v=20270107"></script>\n    <script src="./forum-data.js?v=20270107"></script>\n    <script src="./search.js?v=20270107"></script>\n',
    ),
    'legal.html': (
        legal_title,
        legal_desc,
        'legal.html',
        legal_body,
        '    <script src="./legal.js" defer></script>\n',
    ),
}

# Fill the search index island with the real page list.
SEARCH_PAGES = [
    {'url': 'index.html', 'title': 'Home', 'blurb': 'Every frame. Every word. One file. The local-first studio for animation, writing and everything between.', 'keywords': ['alpha0', 'studio', 'a0', 'local-first', 'animation', 'writing']},
    {'url': 'features.html', 'title': 'Features', 'blurb': 'Artist, Writer, Marketplace and Developer workspaces in one .a0 file.', 'keywords': ['artist', 'writer', 'marketplace', 'developer', 'workspaces', 'nodes']},
    {'url': 'platforms.html', 'title': 'Platforms', 'blurb': 'Alpha0 on macOS, Windows, Linux, iOS and Android. One license, five platforms.', 'keywords': ['macos', 'windows', 'linux', 'ios', 'android', 'ipad', 'download']},
    {'url': 'pricing.html', 'title': 'Pricing', 'blurb': 'Personal, Studio and Studio Team plans with a 3-month trial and perpetual licenses.', 'keywords': ['personal', 'studio', 'team', 'trial', 'students', 'perpetual', 'price']},
    {'url': 'licensing.html', 'title': 'Licensing', 'blurb': 'Device fingerprints, offline activation and a license that does not hold your work hostage.', 'keywords': ['offline', 'activation', 'device', 'fingerprint', 'license', 'drm']},
    {'url': 'faq.html', 'title': 'FAQ', 'blurb': 'Trial, licenses, offline work, refunds, the student program, the marketplace and the forum.', 'keywords': ['trial', 'refund', 'student', 'offline', 'questions']},
    {'url': 'marketplace.html', 'title': 'Marketplace', 'blurb': 'The package index: animation, effects, audio, writer, rigs, colour and pipeline packages.', 'keywords': ['packages', 'effects', 'audio', 'rigs', 'colour', 'pipeline', 'storyboard']},
    {'url': 'forum.html', 'title': 'Forum', 'blurb': 'Show your work, ask for help and argue politely about the next build.', 'keywords': ['threads', 'rooms', 'community', 'help', 'show']},
    {'url': 'forum-thread.html', 'title': 'Sample thread', 'blurb': 'Timeline holds drift when I retime a nested comp — with a workaround.', 'keywords': ['timeline', 'drift', 'retime', 'nested', 'comp']},
    {'url': 'auth.html', 'title': 'Account', 'blurb': 'Create a local profile: name, avatar, saved packages and forum identity.', 'keywords': ['profile', 'signup', 'signin', 'avatar', 'saved', 'identity', 'guest']},
    {'url': 'legal.html', 'title': 'Legal', 'blurb': 'Terms, privacy and the Alpha0 license, without the nonsense.', 'keywords': ['terms', 'privacy', 'license', 'refund policy']},
]
search_body = search_body.replace('__SEARCH_PAGES__', json.dumps(SEARCH_PAGES, ensure_ascii=False))
pages['search.html'] = (pages['search.html'][0], pages['search.html'][1], pages['search.html'][2], search_body, pages['search.html'][4])

BASE_SCRIPTS = (
    '    <script src="./store.js?v=20270107"></script>\n'
    '    <script src="./accounts.js?v=20270107"></script>\n'
)

for name, (title, desc, active, body, scripts) in pages.items():
    global _scripts
    _scripts = scripts
    # footer() reads the current module-level extra_scripts; base scripts first.
    extra_scripts = BASE_SCRIPTS + scripts.replace('    <script src="./store.js?v=20270107"></script>\n', '')
    (ROOT / name).write_text(_head_with_nav(title, desc, active) + with_character(body, active) + footer())

# Marketplace data used by both catalogue and detail pages.
(ROOT / 'marketplace-data.js').write_text(
    '/* Generated from site/data/packages.json by tools/build_site.py. Plain data only; no framework. */\n'
    'window.ALPHA0_PACKAGES = '
    + json.dumps(packages, ensure_ascii=False, indent=2)
    + ';\n'
)

# Forum database used by the thread detail page.
(ROOT / 'forum-data.js').write_text(
    '/* Generated from site/data/threads.json by tools/build_site.py. Plain data only; no framework. */\n'
    'window.ALPHA0_THREADS = '
    + json.dumps(threads_db, ensure_ascii=False, indent=2)
    + ';\n'
)

# ---------------------------------------------------------------------------
# Deployment extras: sitemap, robots, web manifest, 404, service worker.
# ---------------------------------------------------------------------------
page_names = list(pages.keys())
sitemap_url = lambda name: f"{CANONICAL_ORIGIN}/{name if name != 'index.html' else ''}"
(ROOT / 'sitemap.xml').write_text(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + '\n'.join('  <url><loc>' + sitemap_url(name) + '</loc><changefreq>weekly</changefreq></url>' for name in page_names)
    + '\n</urlset>\n'
)

(ROOT / 'robots.txt').write_text('User-agent: *\nAllow: /\n\nSitemap: ' + CANONICAL_ORIGIN + '/sitemap.xml\n')

(ROOT / 'manifest.webmanifest').write_text(json.dumps({
    'name': 'Alpha0 — every frame, every word, one file',
    'short_name': 'Alpha0',
    'description': 'A local-first creative studio for animation, writing and everything between.',
    'start_url': './index.html',
    'scope': './',
    'display': 'standalone',
    'background_color': '#050608',
    'theme_color': THEME,
    'icons': [{'src': './assets/icon.png?v=20270107', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'}],
}, indent=2) + '\n')

not_found_body = '''      <section class="section page-section" id="not-found">
        <div class="wrap">
          <header class="section-head">
            <p class="eyebrow">404 · Off the timeline</p>
            <h1>Nothing renders here.</h1>
            <p class="section-lede">The page you asked for is not in this project. Try one of the rooms below.</p>
          </header>
          <nav class="room-line" aria-label="Where next">
            <a href="index.html">Home</a>
            <a href="features.html">Features</a>
            <a href="marketplace.html">Marketplace</a>
            <a href="forum.html">Forum</a>
          </nav>
        </div>
      </section>'''
extra_scripts = ''
(ROOT / '404.html').write_text(
    _head_with_nav('Page not found — Alpha0', 'This Alpha0 page does not exist. Head back to the studio, the marketplace or the forum.', '404.html')
    + with_character(not_found_body, '404.html')
    + footer()
)

SW_SOURCE = """
self.addEventListener('install', (event) => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('sw.js')) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: url.pathname.endsWith('.html') });
      const network = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
"""
(ROOT / 'sw.js').write_text('/* Alpha0 preview service worker: offline-friendly, versioned cache. */\nconst CACHE = \'alpha0-v20270107\';\n\n' + SW_SOURCE)

print('built', len(pages), 'pages + deployment extras')
