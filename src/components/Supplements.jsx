import { useState } from 'react';
import { site, formatPrice, whatsappLink } from '../data/site.js';

export default function Supplements() {
  const [active, setActive] = useState(site.supplementCategories[0]);

  const items =
    active === site.supplementCategories[0]
      ? site.supplements
      : site.supplements.filter((s) => s.category === active);

  return (
    <section id="supplements" className="section">
      <div className="container">
        <header className="section-head" data-reveal>
          <span className="section-kicker">متجر النادي</span>
          <h2 className="section-title">المكملات الغذائية</h2>
          <p className="section-desc">
            مكملات متوفرة للبيع في النادي — تواصل معنا للطلب.
          </p>
        </header>

        <div className="filter-bar" data-reveal role="tablist" aria-label="تصفية المكملات">
          {site.supplementCategories.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={active === c}
              className={`filter-chip ${active === c ? 'filter-chip-active' : ''}`}
              onClick={() => setActive(c)}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="cards-grid products-grid">
          {items.map((p, i) => (
            <article
              key={p.id}
              className="product-card glass"
              data-reveal
              style={{ transitionDelay: `${(i % 4) * 0.07}s` }}
            >
              <div className="card-media product-media">
                <img src={p.image} alt={p.name} loading="lazy" />
                <span className="card-badge">{p.category}</span>
              </div>
              <div className="card-body">
                <h4>{p.name}</h4>
                <p>{p.desc}</p>
                <div className="product-foot">
                  <span className="price">{formatPrice(p.price)}</span>
                  <a
                    className="btn btn-outline btn-sm"
                    href={whatsappLink(`مرحباً، أودّ الاستفسار عن منتج: ${p.name}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    اطلب الآن
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
