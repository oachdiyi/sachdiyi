import { site } from '../data/site.js';
import Logo from './Logo.jsx';

export default function Hero() {
  return (
    <section id="home" className="hero">
      <div className="hero-bg" role="img" aria-label="صورة خلفية لقاعة تدريب رياضي" />
      <div className="hero-overlay" />
      <div className="hero-content container">
        <div className="hero-logo hero-anim" style={{ animationDelay: '0.1s' }}>
          <Logo size="xl" link={false} />
        </div>
        <h1 className="hero-title hero-anim" style={{ animationDelay: '0.25s' }}>
          {site.heroTitle}
        </h1>
        <p className="hero-tagline hero-anim" style={{ animationDelay: '0.4s' }}>
          {site.tagline}
        </p>
        <p className="hero-subtitle hero-anim" style={{ animationDelay: '0.55s' }}>
          {site.heroSubtitle}
        </p>
        <div className="hero-actions hero-anim" style={{ animationDelay: '0.7s' }}>
          <a href="#programs" className="btn btn-gold btn-lg">
            اكتشف النادي
          </a>
          <a href="#contact" className="btn btn-ghost btn-lg">
            تواصل معنا
          </a>
        </div>
      </div>
      <div className="hero-scroll-hint" aria-hidden="true">
        <span />
      </div>
    </section>
  );
}
