import '@nebulr-group/bridge-nextjs/styles';
import type { ReactNode } from 'react';

export const metadata = { title: 'Bridge on Next.js' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
