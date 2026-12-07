// Custom farm icons drawn to match lucide's 24px / 2px-stroke style.
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 24): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
});

export function CowIcon({ size, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M6 4c0 2 1 3.5 3 3.5M18 4c0 2-1 3.5-3 3.5" />
      <path d="M8.5 8 4 9.5 7.5 11.5M15.5 8 20 9.5l-3.5 2" />
      <path d="M8 8.5c0-1 1.5-1.5 4-1.5s4 .5 4 1.5V14H8z" />
      <rect x="7.5" y="13.5" width="9" height="6.5" rx="3.2" />
      <path d="M10.5 17h.01M13.5 17h.01" />
    </svg>
  );
}

export function RiceIcon({ size, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 21V9" />
      <path d="M12 9c0-3 1.5-5 4-6 .5 3-1 5.5-4 6Z" />
      <path d="M12 13c-3 0-5-1.5-6-4 3-.5 5.5 1 6 4Z" />
      <path d="M12 16.5c2.5 0 4.5-1.2 5.5-3.5-2.8-.4-5 .9-5.5 3.5Z" />
      <path d="M7 21h10" />
    </svg>
  );
}

export function PlantDoctorIcon({ size, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M11 20c-4.5 0-7-3-7-8 5 0 7 3 7 8Z" />
      <path d="M11 20V12" />
      <circle cx="17" cy="9" r="3" />
      <path d="m19.2 11.2 2.3 2.3" />
      <path d="M13 3.5c1.5.5 2.5 1.6 3 3" />
    </svg>
  );
}

export function AnimalCareIcon({ size, ...p }: P) {
  return (
    <svg {...base(size)} {...p}>
      <path d="M12 20s-7-4.2-7-9.5A3.8 3.8 0 0 1 12 8.3a3.8 3.8 0 0 1 7 2.2C19 15.8 12 20 12 20Z" />
      <path d="M12 11v4M10 13h4" />
    </svg>
  );
}
