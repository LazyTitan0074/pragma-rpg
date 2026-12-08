import dynamic from 'next/dynamic';

// Fără SSR (12 sep, fix temă REIA): ca index.tsx — randare 100% client-side,
// ca intrarea pe sesiune salvată să nu mai clipească tema default prerenderată.
const BlankTab = dynamic(() => import('../components/BlankTab'), { ssr: false });

export default function BlankPage() {
  return <BlankTab />;
}
