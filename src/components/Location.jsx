import { site, mapsLink, mapsEmbedSrc } from '../data/site.js';

export default function Location() {
  return (
    <section id="location" className="section">
      <div className="container">
        <header className="section-head" data-reveal>
          <span className="section-kicker">أين تجدنا</span>
          <h2 className="section-title">موقعنا</h2>
          <p className="section-desc">{site.address}</p>
        </header>

        <div className="location-grid">
          <div className="map-frame glass" data-reveal>
            <iframe
              title="خريطة موقع خليل جيم"
              src={mapsEmbedSrc()}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
          <div className="location-info glass" data-reveal style={{ transitionDelay: '0.12s' }}>
            <h3>العنوان</h3>
            <p>{site.address}</p>
            <p className="coords-note">
              الإحداثيات: {site.coords.lat}, {site.coords.lng} (تجريبية — placeholder)
            </p>
            <a
              className="btn btn-gold btn-block"
              href={mapsLink()}
              target="_blank"
              rel="noopener noreferrer"
            >
              افتح الاتجاهات في Google Maps
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
