import type { ReactNode, SVGProps } from 'react';

const Icon = ({ children, ...p }: SVGProps<SVGSVGElement> & { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {children}
  </svg>
);

export const CameraIcon = () => (
  <Icon>
    <path d="M3.5 7.5h4l1.6-2.4h5.8l1.6 2.4h4v11h-17z" />
    <circle cx="12" cy="12.8" r="3.4" />
  </Icon>
);
export const ViewIcon = () => (
  <Icon>
    <path d="M2.8 12S6.2 6 12 6s9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z" />
    <circle cx="12" cy="12" r="2.5" />
  </Icon>
);
export const BookIcon = () => (
  <Icon>
    <path d="M3 6.2l6-2 6 2 6-2v13.6l-6 2-6-2-6 2z" />
    <path d="M9 4.2v13.6M15 6.2v13.6" />
  </Icon>
);
export const RadioIcon = () => (
  <Icon>
    <path d="M3.5 9h17v10h-17zM7 9l9.5-4.6" />
    <circle cx="8.4" cy="14" r="2.4" />
    <path d="M13.4 12.4h4.4M13.4 15.6h4.4" />
  </Icon>
);
export const MutedIcon = () => (
  <Icon>
    <path d="M3.5 9h17v10h-17zM7 9l9.5-4.6" />
    <path d="M5 21L19.5 6.5" />
  </Icon>
);
export const HelpIcon = () => (
  <Icon>
    <path d="M8.6 9.2a3.4 3.4 0 1 1 4.7 3.2c-.9.4-1.3 1-1.3 2v.6" />
    <path d="M12 18.4v.1" strokeWidth="2.2" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
export const CraneIcon = ({ size = 22 }: { size?: number }) => (
  <Icon width={size} height={size} strokeWidth="1.4">
    <path d="M2.5 15.5L9 11l3-7 2 8.4 7.5-4.6-6 8.7-3.7 2.5-3.6-3z" />
    <path d="M9 11l2.8 8M14 12.4L11.8 19" />
  </Icon>
);
export const Arrow = ({ turn }: { turn: number }) => (
  <Icon width="26" height="26" strokeWidth="2" style={{ transform: `rotate(${turn}deg)` }}>
    <path d="M5.5 14.5L12 8l6.5 6.5" />
  </Icon>
);
