import React from 'react';

interface GreatLogoProps {
  className?: string;
}

export const GreatLogo: React.FC<GreatLogoProps> = ({ className = 'w-9 h-9' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect width="64" height="64" rx="16" fill="#00A19C" fillOpacity="0.16" />
    <rect
      x="1.5"
      y="1.5"
      width="61"
      height="61"
      rx="14.5"
      stroke="#00A19C"
      strokeOpacity="0.5"
      strokeWidth="2"
    />
    <path
      d="M32 10C32 10 17 26.5 17 37.5C17 45.7843 23.7157 52.5 32 52.5C40.2843 52.5 47 45.7843 47 37.5C47 26.5 32 10 32 10Z"
      fill="#00A19C"
      fillOpacity="0.22"
      stroke="#2EC4B6"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
    <path
      d="M21.5 39L27.5 33L32.5 37.5L42.5 26.5"
      stroke="#FFFFFF"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="42.5" cy="26.5" r="2.75" fill="#2EC4B6" />
  </svg>
);
