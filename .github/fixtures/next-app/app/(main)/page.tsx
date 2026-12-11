import Link from 'next/link';

export default function Home() {
  return (
    <>
      <h1 data-testid="home">Home</h1>
      <Link href="/account">Account</Link>
    </>
  );
}
