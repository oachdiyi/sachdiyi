import { site, formatPrice, whatsappLink } from '../data/site.js';

export default function Pricing() {
  return (
    <section id="pricing" className="section section-alt">
      <div className="container">
        <header className="section-head" data-reveal>
          <span className="section-kicker">استثمار في نفسك</span>
          <h2 className="section-title">الأسعار والاشتراكات</h2>
          <p className="section-desc">أسعار اشتراكات الرجال </p>
        </header>

        <div className="pricing-grid">
          {site.pricing.men.map((plan, i) => (
            <article
              key={plan.id}
              className={`price-card glass ${plan.featured ? 'price-card-featured' : ''}`}
              data-reveal
              style={{ transitionDelay: `${i * 0.12}s` }}
            >
              {plan.featured && <span className="featured-ribbon">الأكثر طلباً</span>}
              <h3>{plan.title}</h3>
              <p className="price-line">
                <span className="price-value">{formatPrice(plan.price)}</span>
                <span className="price-period">/ {plan.period}</span>
              </p>
              <ul className="price-features">
                {plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <a
                className={`btn ${plan.featured ? 'btn-gold' : 'btn-outline'} btn-block`}
                href={whatsappLink(`مرحباً، أودّ الاشتراك في: ${plan.title} — ${formatPrice(plan.price)}`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                اشترك عبر واتساب
              </a>
            </article>
          ))}

          <article className="price-card price-card-note glass" data-reveal>
            <h3>اشتراكات النساء</h3>
            <p>{site.pricing.womenNote}</p>
            <a className="btn btn-ghost btn-block" href="#contact">
              تواصل معنا
            </a>
          </article>
        </div>
      </div>
    </section>
  );
}
