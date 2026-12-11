import '@nebulr-group/bridge-nextjs/styles';
import type { ReactNode } from 'react';
import { ReadyMark } from './ready-mark';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ReadyMark />
        {children}
      </body>
    </html>
  );
}
