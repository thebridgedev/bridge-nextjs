import Link from 'next/link';

export default function Home() {
  return (
    <>
      <h1>Bridge on Next.js</h1>
      <p>
        A public page, rendered on the server. <Link href="/account">Your account</Link> needs you to sign in.
      </p>
    </>
  );
}
