"use client";

import React, { useState } from "react";

interface SealBadgeProps {
  size?: number;
  className?: string;
}

export function SealBadge({ size = 28, className = "" }: SealBadgeProps) {
  const [imgError, setImgError] = useState(false);

  if (!imgError) {
    return (
      <img
        src="/seal-sensommarnatt.png"
        alt="Sigill"
        width={size}
        height={size}
        onError={() => setImgError(true)}
        className={className}
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          objectFit: "cover",
          border: "1px solid var(--line-strong)",
          display: "inline-block",
          flexShrink: 0,
        }}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      aria-label="Sigill"
      style={{ display: "inline-block", flexShrink: 0 }}
    >
      <circle cx="32" cy="32" r="30" fill="#131c2b" stroke="#d9be82" strokeWidth="2" />
      <circle cx="43" cy="20" r="6" fill="#f3dfa2" />
      <path d="M6 44 Q32 39 58 44 L58 58 Q32 62 6 58 Z" fill="#1d3547" />
      <path d="M12 56 Q16 40 13 31 M20 57 Q22 44 25 36 M28 57 Q29 47 27 40" stroke="#0b0f17" strokeWidth="2" fill="none" />
    </svg>
  );
}
