import { Wordmark } from './Wordmark';

const linkClass = 'site-footer-link';

const REPO_URL = 'https://github.com/0xMinomus/tweakbon';

const projectLinks = [
  { label: 'Docs', href: `${REPO_URL}#readme` },
  { label: 'Privacy', href: `${REPO_URL}/blob/master/docs/privacy.md` },
  { label: 'Report an issue', href: `${REPO_URL}/issues/new/choose` },
  { label: 'GitHub', href: REPO_URL },
];

export function SiteFooter() {
  return (
    <footer className="site-footer anim-reveal">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <Wordmark className="wordmark site-footer-wordmark" />
          <p>Drop your photo into any twibbon frame. Everything stays on your device.</p>
        </div>

        <nav aria-label="Site links" className="site-footer-col">
          <h2 className="site-footer-heading">Site</h2>
          <a href="#top" className={linkClass}>Home</a>
          <a href="#alur" className={linkClass}>How it works</a>
        </nav>

        <nav aria-label="Project links" className="site-footer-col">
          <h2 className="site-footer-heading">Project</h2>
          {projectLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noreferrer noopener"
              className={linkClass}
            >
              {link.label}
            </a>
          ))}
        </nav>
      </div>

      <div className="site-footer-bottom">
        <span>TWEAKBON 2026</span>
        <span>Built for fast, no-fuss twibbons.</span>
      </div>
    </footer>
  );
}
