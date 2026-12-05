import { site } from '../data/site.js';
import Logo from './Logo.jsx';

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="footer">
      <div className="container footer-inner">
        <Logo size="lg" />
        <nav className="footer-nav" aria-label="روابط التذييل">
          {site.nav.map((item) => (
            <a key={item.id} href={`#${item.id}`}>
              {item.label}
            </a>
          ))}
        </nav>
        <p className="footer-copy">
          © {year} {site.name} — {site.city}. جميع الحقوق محفوظة.
        </p>
      </div>
    </footer>
  );
}
