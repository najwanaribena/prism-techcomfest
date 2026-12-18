'use client';

import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import logoManifest from '../data/institutionLogos.json';

const LOGOS = logoManifest as Record<string, string>;

// Bump when logo files change or a bad response got cached: the 18 Dec 2026 image shipped without
// public/, and Cloudflare/browsers kept the HTML fallback under the 1-year immutable logo headers.
const ASSET_VERSION = '2';

interface InstitutionLogoProps {
  code?: string | null;
  name?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<InstitutionLogoProps['size']>, string> = {
  xs: 'h-5 w-5 rounded',
  sm: 'h-7 w-7 rounded-md',
  md: 'h-9 w-9 rounded-lg',
  lg: 'h-12 w-12 rounded-xl',
};

const ICON_CLASSES: Record<NonNullable<InstitutionLogoProps['size']>, string> = {
  xs: 'h-3 w-3',
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
  lg: 'h-5 w-5',
};

export function InstitutionLogo({
  code,
  name,
  size = 'sm',
  className,
}: InstitutionLogoProps) {
  const [failed, setFailed] = useState(false);
  const src = code && LOGOS[code] ? `${LOGOS[code]}?v=${ASSET_VERSION}` : undefined;

  if (!src || failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center border border-border bg-muted/60 text-muted-foreground',
          SIZE_CLASSES[size],
          className
        )}
      >
        <Building2 className={ICON_CLASSES[size]} />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden border border-border/70 bg-white p-0.5',
        SIZE_CLASSES[size],
        className
      )}
    >
      <img
        src={src}
        alt={name ? `Logo ${name}` : 'Logo instansi'}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </span>
  );
}
