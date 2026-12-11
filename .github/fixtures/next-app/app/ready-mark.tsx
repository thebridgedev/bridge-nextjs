'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

// The page says when it is ready, as in Bridge's own demo: the smoke test waits for html[data-ready], never for a time.
export function ReadyMark() {
  const pathname = usePathname();
  useEffect(() => {
    document.documentElement.setAttribute('data-ready', pathname);
    return () => document.documentElement.removeAttribute('data-ready');
  }, [pathname]);
  return null;
}
