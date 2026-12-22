import React, { useState } from 'react';

const FALLBACK_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260">
      <rect width="400" height="260" fill="#fff3e8"/>
      <circle cx="200" cy="120" r="52" fill="#ffd5b0"/>
      <text x="200" y="132" text-anchor="middle" font-size="34" font-family="Arial" fill="#fc8019">🍽</text>
      <text x="200" y="205" text-anchor="middle" font-size="16" font-weight="700" font-family="Arial" fill="#9a3412">AajKyaKhaoge</text>
    </svg>`
  );

export default function SafeImage({ src, alt, className, style }) {
  const [failed, setFailed] = useState(false);
  return (
    <img
      src={!src || failed ? FALLBACK_SVG : src}
      alt={alt || 'Food'}
      className={className}
      style={style}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
