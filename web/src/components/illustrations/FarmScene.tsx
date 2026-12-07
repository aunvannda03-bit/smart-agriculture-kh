// Hand-built landscape: rice paddies with sugar palms (ត្នោត), an icon of the Cambodian countryside.
// Wide 4:1 canvas anchored bottom-right, so the sun and palms stay visible from phone to desktop.
// Pure SVG: zero network cost on slow connections, crisp on any screen.
const PALMS = [
  { x: 430, h: 58, s: 0.85 }, { x: 470, h: 74, s: 1 }, { x: 560, h: 50, s: 0.75 },
  { x: 700, h: 80, s: 1.1 }, { x: 742, h: 60, s: 0.85 }, { x: 150, h: 64, s: 0.95 }, { x: 186, h: 48, s: 0.75 },
];

export function FarmScene({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 800 200" className={className} aria-hidden preserveAspectRatio="xMaxYMax slice">
      <defs>
        <linearGradient id="fs-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FCE7A8" />
          <stop offset="1" stopColor="#E0A526" />
        </linearGradient>
        <linearGradient id="fs-water" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#BFE5CD" stopOpacity=".55" />
          <stop offset="1" stopColor="#E3F4E9" stopOpacity=".2" />
        </linearGradient>
      </defs>
      <circle cx="630" cy="78" r="46" fill="#FCE7A8" opacity=".12" />
      <circle cx="630" cy="78" r="28" fill="url(#fs-sun)" opacity=".95" />
      <path d="M0 122 C80 100 160 108 240 114 S380 96 470 104 620 92 700 102 800 110 800 110 V200 H0Z" fill="#5DBB87" opacity=".35" />
      {PALMS.map((p, i) => (
        <g key={i} transform={`translate(${p.x} ${130 - p.h})`}>
          <path d={`M0 0 Q1.5 ${p.h / 2} 0 ${p.h}`} stroke="#0F3D2A" strokeWidth={2.4 * p.s} fill="none" />
          <g fill="#0F3D2A" transform={`scale(${p.s})`}>
            <circle r="9" />
            {[0, 40, 80, 120, 160, 200, 240, 280, 320].map((a) => (
              <path key={a} d="M0 0 L16 -3 L16 3Z" transform={`rotate(${a})`} />
            ))}
          </g>
        </g>
      ))}
      <path d="M0 132 C160 122 330 128 480 130 S720 124 800 128 V200 H0Z" fill="#2E9E64" />
      <path d="M0 132 C160 122 330 128 480 130 S720 124 800 128 V138 C680 134 540 140 380 136 S100 140 0 142Z" fill="url(#fs-water)" />
      <path d="M0 152 C200 144 400 150 600 148 S780 146 800 148 V200 H0Z" fill="#1F8352" />
      <path d="M0 174 C240 166 440 172 640 168 S780 168 800 170 V200 H0Z" fill="#1A6A45" />
      <g stroke="#8FD0A9" strokeWidth="1.4" strokeLinecap="round" opacity=".75">
        {Array.from({ length: 44 }).map((_, i) => (
          <path key={i} d={`M${10 + i * 18} 160 l-2 -6 M${10 + i * 18} 160 l2 -6`} />
        ))}
      </g>
      <g stroke="#5DBB87" strokeWidth="1.4" strokeLinecap="round" opacity=".65">
        {Array.from({ length: 36 }).map((_, i) => (
          <path key={i} d={`M${20 + i * 22} 184 l-3 -8 M${20 + i * 22} 184 l3 -8 M${20 + i * 22} 184 v-9`} />
        ))}
      </g>
    </svg>
  );
}
