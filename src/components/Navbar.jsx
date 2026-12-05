import { useEffect, useState } from 'react';
import { site } from '../data/site.js';
import Logo from './Logo.jsx';

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('menu-open', open);
    return () => document.body.classList.remove('menu-open');
  }, [open]);

  const close = () => setOpen(false);

  return (
    <header className={`navbar ${scrolled ? 'navbar-scrolled' : ''}`}>
      <nav className="navbar-inner container" aria-label="التنقل الرئيسي">
        <Logo size="md" />

        <button
          type="button"
          className={`nav-toggle ${open ? 'nav-toggle-open' : ''}`}
          aria-label={open ? 'إغلاق القائمة' : 'فتح القائمة'}
          aria-expanded={open}
          aria-controls="nav-menu"
          onClick={() => setOpen((v) => !v)}
        >
          <span />
          <span />
          <span />
        </button>

        <ul id="nav-menu" className={`nav-menu ${open ? 'nav-menu-open' : ''}`}>
          {site.nav.map((item) => (
            <li key={item.id}>
              <a href={`#${item.id}`} onClick={close}>
                {item.label}
              </a>
            </li>
          ))}
          <li className="nav-cta-item">
            <a className="btn btn-gold btn-sm" href="#contact" onClick={close}>
              اشترك الآن
            </a>
          </li>
        </ul>
      </nav>
    </header>
  );
}
