import { site } from '../data/site.js';

export default function Programs() {
  return (
    <section id="programs" className="section section-alt">
      <div className="container">
        <header className="section-head" data-reveal>
          <span className="section-kicker">برامجنا</span>
          <h2 className="section-title">البرامج</h2>
          <p className="section-desc">
            برامج تدريب وتغذية — سيتم إضافتها قريباً
          </p>
        </header>

        <h3 className="subsection-title" data-reveal>
          برامج التغذية
        </h3>
        <div className="cards-grid">
          {site.dietPrograms.map((p, i) => (
            <article
              key={p.id}
              className="program-card glass"
              data-reveal
              style={{ transitionDelay: `${i * 0.08}s` }}
            >
              <div className="card-media">
                <img src={p.image} alt={p.title} loading="lazy" />
                <span className="card-badge">{p.status}</span>
              </div>
              <div className="card-body">
                <h4>{p.title}</h4>
                <p>{p.desc}</p>
              </div>
            </article>
          ))}
        </div>

        <h3 className="subsection-title" data-reveal>
          برامج التدريب
        </h3>
        <div className="cards-grid">
          {site.trainingPrograms.map((p, i) => (
            <article
              key={p.id}
              className="program-card glass"
              data-reveal
              style={{ transitionDelay: `${i * 0.08}s` }}
            >
              <div className="card-media">
                <img src={p.image} alt={p.title} loading="lazy" />
              </div>
              <div className="card-body">
                <h4>{p.title}</h4>
                <p>{p.desc}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
