'use client';
import { usePathname } from 'next/navigation';
import { Suspense, useEffect } from 'react';

// The page says when it is ready, as in Bridge's own demo: the smoke test waits for html[data-ready], never for a time.
// The smoke test's own, so in its own Suspense boundary (it reads the path, which cacheComponents allows only inside one).
function Mark() {
  const pathname = usePathname();
  useEffect(() => {
    document.documentElement.setAttribute('data-ready', pathname);
    return () => document.documentElement.removeAttribute('data-ready');
  }, [pathname]);
  return null;
}

export function ReadyMark() {
  return (
    <Suspense fallback={null}>
      <Mark />
    </Suspense>
  );
}
