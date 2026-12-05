export default function Logo({ size = 'md', link = true }) {
  const inner = (
    <>
      <span className="logo-text" aria-hidden="true">
        خليل جيم
      </span>
      <svg
        className="logo-flourish"
        viewBox="0 0 160 14"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id="goldStroke" x1="0" y1="0" x2="160" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#8a6a1f" />
            <stop offset="0.5" stopColor="#f0d47a" />
            <stop offset="1" stopColor="#c9a227" />
          </linearGradient>
        </defs>
        <path
          d="M4 9 C 30 2, 55 13, 82 7 S 130 2, 156 8"
          stroke="url(#goldStroke)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M118 4 C 128 9, 140 10, 152 6"
          stroke="url(#goldStroke)"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    </>
  );

  const cls = `logo logo-${size}`;
  if (link) {
    return (
      <a href="#home" className={cls} aria-label="خليل جيم — العودة إلى الرئيسية">
        {inner}
      </a>
    );
  }
  return <div className={cls}>{inner}</div>;
}
