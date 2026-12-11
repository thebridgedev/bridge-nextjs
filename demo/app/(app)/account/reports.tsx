'use client';
import { bridgeFetch } from '@nebulr-group/bridge-nextjs';
import { useEffect, useState } from 'react';

// Calls the app's own route handler with the person's token (bridgeFetch adds it).
export function Reports() {
  const [answer, setAnswer] = useState<string>('Loading reports…');
  useEffect(() => {
    void bridgeFetch('/api/reports')
      .then(async (response) => setAnswer(response.ok ? JSON.stringify(await response.json()) : `Refused: ${response.status}`))
      .catch(() => setAnswer('Could not load the reports.'));
  }, []);
  return <pre>{answer}</pre>;
}
