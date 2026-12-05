import { site } from '../data/site.js';

function HoursCard({ data, delay }) {
  return (
    <article className="hours-card glass" data-reveal style={{ transitionDelay: delay }}>
      <div className="hours-card-head">
        <h3>{data.label}</h3>
        <span className="hours-badge">أوقات العمل</span>
      </div>
      <p className="hours-days">{data.days}</p>
      <p className="hours-time">
        <span>{data.from}</span>
        <span className="hours-dash">–</span>
        <span>{data.to}</span>
      </p>
      {data.closedDays.length > 0 && (
        <ul className="hours-closed">
          {data.closedDays.map((d) => (
            <li key={d} className="closed-chip">
              {d}: مغلق
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export default function Hours() {
  return (
    <section id="hours" className="section">
      <div className="container">
        <header className="section-head" data-reveal>
          <span className="section-kicker">جدولنا الأسبوعي</span>
          <h2 className="section-title">أوقات العمل</h2>
          <p className="section-desc">أوقات مخصصة للرجال وأوقات مخصصة للنساء </p>
        </header>
        <div className="hours-grid">
          <HoursCard data={site.hours.men} delay="0s" />
          <HoursCard data={site.hours.women} delay="0.12s" />
        </div>
      </div>
    </section>
  );
}
