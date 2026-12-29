"use client";

import { useState } from "react";

export function ProductImage({ src, alt, name, className = "" }: { src: string | null; alt: string; name: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const frame = `aspect-square w-full overflow-hidden rounded-lg bg-background ${className}`;
  if (!src || !/^https?:\/\//i.test(src) || failed === src) {
    return (
      <div className={`${frame} flex items-center justify-center border border-border p-4 text-center text-label text-muted`}>
        <span className="line-clamp-2 break-words">{name}</span>
      </div>
    );
  }
  // Kernel images are absolute public URLs that may live on a private development host.
  return (
    <img
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailed(src);
      }}
      src={src}
      alt={alt}
      onError={() => setFailed(src)}
      className={`${frame} object-cover`}
    />
  );
}
