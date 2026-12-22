import React from 'react';

export default function SwiggyLogo({ size = 38, inverted = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill={inverted ? '#FFFFFF' : '#FC8019'} />
      <path
        d="M32 11C22.6 11 15 18.4 15 27.6C15 38.7 28.4 51.1 30.8 53.2C31.5 53.8 32.5 53.8 33.2 53.2C35.6 51.1 49 38.7 49 27.6C49 18.4 41.4 11 32 11Z"
        fill={inverted ? '#FC8019' : '#FFFFFF'}
      />
      <path
        d="M37.5 23.4C37.5 21.1 35.1 19.6 32.1 19.6C28.8 19.6 26.5 21.2 26.5 23.6C26.5 26 28.4 27 32.2 27.8C36.5 28.7 39.2 30.1 39.2 33.5C39.2 37.1 36.1 39.4 31.8 39.4C27.2 39.4 24.4 37.1 24.2 33.5H27.8C28 35.4 29.4 36.6 31.9 36.6C34.2 36.6 35.6 35.5 35.6 33.7C35.6 32 34.4 31.2 30.7 30.4C26.4 29.4 23 27.9 23 23.8C23 19.8 26.6 16.9 32.1 16.9C37.3 16.9 40.8 19.4 41 23.4H37.5Z"
        fill={inverted ? '#FFFFFF' : '#FC8019'}
      />
    </svg>
  );
}
