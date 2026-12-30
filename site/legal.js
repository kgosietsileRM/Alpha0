for (const element of document.querySelectorAll('[data-year]')) {
  element.textContent = String(new Date().getFullYear());
}


// Highlight the legal section that owns the viewport.
const tocLinks = [...document.querySelectorAll('.legal-toc a[href^="#"]')];
const tocSections = tocLinks
  .map((link) => document.querySelector(link.getAttribute('href')))
  .filter(Boolean);
if (tocSections.length && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        for (const link of tocLinks) {
          if (link.getAttribute('href') === `#${entry.target.id}`) link.setAttribute('aria-current', 'true');
          else link.removeAttribute('aria-current');
        }
      }
    },
    { rootMargin: '-28% 0px -58% 0px', threshold: 0 }
  );
  for (const section of tocSections) observer.observe(section);
}
