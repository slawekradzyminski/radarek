export const LinkIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
    <path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
  </svg>
);

export const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" style={filled ? { fill: 'currentColor' } : undefined}>
    <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" />
  </svg>
);

export const BellIcon = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" strokeLinejoin="round" style={on ? { fill: 'currentColor' } : undefined} />
    <path d="M10 21h4" strokeLinecap="round" />
  </svg>
);

export const ChevronIcon = ({ up }: { up?: boolean }) => (
  <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true">
    <path d={up ? 'm5 15 7-7 7 7' : 'm5 9 7 7 7-7'} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const CloseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const WarnIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3 2 20h20Z" />
    <path d="M12 10v4M12 17h.01" />
  </svg>
);

export const SunIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" strokeLinecap="round" />
  </svg>
);

export const MoonIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" strokeLinejoin="round" />
  </svg>
);

export const SearchIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

export const BrandMark = () => (
  <svg className="brand__mark" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2.5" />
    <circle cx="16" cy="16" r="8" fill="none" stroke="currentColor" strokeWidth="2" opacity=".45" />
    <path d="M16 16 27 9" stroke="#E4572E" strokeWidth="2.5" strokeLinecap="round" />
    <circle cx="16" cy="16" r="2.5" fill="#E4572E" />
  </svg>
);

export const DoneIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="card__done">
    <path d="m4 12.5 5.5 5.5L20 6.5" />
  </svg>
);
