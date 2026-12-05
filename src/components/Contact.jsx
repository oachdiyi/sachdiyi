import { site, whatsappLink } from '../data/site.js';

const socialIcons = {
  facebook: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5V11H8.5v3H11v7h2.5z"/></svg>
  ),
  instagram: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.8A3.2 3.2 0 1 0 12 15.2 3.2 3.2 0 0 0 12 8.8zm0-2.1a5.3 5.3 0 1 1 0 10.6 5.3 5.3 0 0 1 0-10.6zm6.8-.3a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0zM12 4.2c-2.5 0-2.8 0-3.8.1a5 5 0 0 0-1.7.3 3.4 3.4 0 0 0-2 2 5 5 0 0 0-.3 1.7c0 1-.1 1.3-.1 3.8s0 2.8.1 3.8a5 5 0 0 0 .3 1.7 3.4 3.4 0 0 0 2 2 5 5 0 0 0 1.7.3c1 .1 1.3.1 3.8.1s2.8 0 3.8-.1a5 5 0 0 0 1.7-.3 3.4 3.4 0 0 0 2-2 5 5 0 0 0 .3-1.7c.1-1 .1-1.3.1-3.8s0-2.8-.1-3.8a5 5 0 0 0-.3-1.7 3.4 3.4 0 0 0-2-2 5 5 0 0 0-1.7-.3c-1-.1-1.3-.1-3.8-.1z"/></svg>
  ),
  tiktok: (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.6 5.8A4.8 4.8 0 0 1 15.4 3h-3v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.8a5.7 5.7 0 0 0-.8-.1 5.6 5.6 0 1 0 5.6 5.6V9.9a7.7 7.7 0 0 0 4.3 1.3v-3a4.7 4.7 0 0 1-3.1-2.4z"/></svg>
  ),
};

export default function Contact() {
  return (
    <section id="contact" className="section section-alt">
      <div className="container">
        <header className="section-head" data-reveal>
          <span className="section-kicker">نحن في انتظارك</span>
          <h2 className="section-title">اتصل بنا</h2>
          <p className="section-desc">تواصل معنا مباشرة </p>
        </header>

        <div className="contact-grid">
          <div className="contact-card glass" data-reveal>
            <h3>رقم الهاتف</h3>
            <a className="contact-phone" href={`tel:${site.phone.tel}`} dir="ltr">
              {site.phone.display}
            </a>
            <div className="contact-actions">
              <a className="btn btn-gold" href={`tel:${site.phone.tel}`}>
                📞 اتصال هاتفي
              </a>
              <a
                className="btn btn-whatsapp"
                href={whatsappLink('مرحباً، أودّ الاستفسار عن نادي خليل جيم.')}
                target="_blank"
                rel="noopener noreferrer"
              >
                💬 واتساب
              </a>
            </div>
          </div>

          <div className="contact-card glass" data-reveal style={{ transitionDelay: '0.12s' }}>
            <h3>تابعنا على</h3>
            <ul className="socials-list">
              {site.socials.map((s) => (
                <li key={s.id}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="social-link"
                    aria-label={s.label}
                  >
                    {socialIcons[s.id] || null}
                    <span>{s.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
