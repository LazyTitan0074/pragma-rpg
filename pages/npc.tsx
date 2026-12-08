import dynamic from 'next/dynamic';

// Fără SSR (12 sep, fix temă REIA): ca index.tsx — aceeași cauză ca /blank.
const NpcModeTab = dynamic(() => import('../components/NpcModeTab'), { ssr: false });

export default function NpcPage() {
  return <NpcModeTab />;
}
