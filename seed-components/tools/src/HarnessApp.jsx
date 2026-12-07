import { Suspense, lazy, useMemo } from 'react';

const componentModules = import.meta.glob('../../components/*/Component.jsx');
const metaModules = import.meta.glob('../../components/*/meta.json', { eager: true });

const SLUG_CONFIG = {
  '01-quiet-navbar': {
    backdrop: '#F3EDE0',
    scale: 1.35,
    widthPx: 980,
    scene: 'cream-article',
  },
  '02-grouped-dropdown-navbar': {
    backdrop: '#E9EEF5',
    scale: 1.35,
    widthPx: 980,
    scene: 'slate-console',
    props: { defaultOpenId: 'platform' },
  },
  '03-floating-pill-navbar': {
    backdrop: '#09090B',
    scale: 1.35,
    widthPx: 1000,
    scene: 'dark-telemetry',
  },
  '04-mobile-drawer-nav': {
    backdrop: '#0E241B',
    scale: 1.35,
    widthPx: 980,
    scene: 'forest-dispatch',
    props: { defaultOpen: true },
  },
  '05-split-hero-proof': {
    backdrop: '#F2ECE0',
    scale: 1.30,
    widthPx: 1060,
    cardFrame: true,
  },
  '06-type-only-centered-hero': {
    backdrop: '#DFDDD8',
    scale: 1.30,
    widthPx: 1060,
    cardFrame: true,
  },
  '07-product-hero-browser': {
    backdrop: '#E5EFEA',
    scale: 1.30,
    widthPx: 1040,
    cardFrame: true,
  },
  '08-dark-grid-code-hero': {
    backdrop: '#08090B',
    scale: 1.30,
    widthPx: 1060,
    cardFrame: true,
  },
  '09-editorial-hero-numerals': {
    backdrop: '#EDE6D4',
    scale: 1.30,
    widthPx: 1060,
    cardFrame: true,
  },
  '10-newsletter-footer': {
    backdrop: '#F2E5DF',
    scale: 1.32,
    widthPx: 1020,
    scene: 'terracotta-editorial',
  },
  '11-minimal-status-footer': {
    backdrop: '#DCE4EE',
    scale: 1.50,
    widthPx: 920,
    scene: 'slate-status',
  },
  '12-giant-wordmark-footer': {
    backdrop: '#1C1B1A',
    scale: 1.32,
    widthPx: 1020,
    scene: 'dark-colophon',
  },
  '13-pricing-toggle-card': {
    backdrop: '#EFE8D5',
    scale: 1.56,
    widthPx: 768,
  },
  '14-testimonial-pull-quote': {
    backdrop: '#EFE8D5',
    scale: 1.78,
    widthPx: 672,
  },
  '15-bento-feature-grid': {
    backdrop: '#E4ECF8',
    scale: 1.35,
    widthPx: 960,
  },
  '16-metric-sparkline-cards': {
    backdrop: '#0B0C0E',
    scale: 1.48,
    widthPx: 940,
    scene: 'dark-metrics-frame',
    cardFrame: true,
  },
  '17-team-member-card': {
    backdrop: '#E0E5DC',
    scale: 2.85,
    widthPx: 384,
  },
  '18-signin-passkey-form': {
    backdrop: '#EDE3EA',
    scale: 2.25,
    widthPx: 448,
  },
  '19-onboarding-stepper': {
    backdrop: '#EFE8D5',
    scale: 2.35,
    widthPx: 512,
  },
  '20-contact-validation-form': {
    backdrop: '#E2E2E2',
    scale: 2.20,
    widthPx: 512,
  },
  '21-command-palette': {
    backdrop: '#0E0F12',
    scale: 2.15,
    widthPx: 576,
    props: { defaultOpen: true },
  },
  '22-toast-stack': {
    backdrop: '#E4E4E7',
    scale: 2.55,
    widthPx: 448,
    props: {
      initialToasts: [
        { id: 't1', tone: 'success', title: 'Release archive verified', detail: 'SHA-256 checksum matched in 14ms.' },
        { id: 't2', tone: 'warning', title: 'Preview queue busy', detail: 'Worker 2 will process your PNG in ~4s.' },
      ],
    },
  },
  '23-faq-accordion': {
    backdrop: '#EFE8D5',
    scale: 1.78,
    widthPx: 672,
    props: { defaultOpenIndex: 0 },
  },
  '24-sortable-table': {
    backdrop: '#E5EFEA',
    scale: 1.65,
    widthPx: 768,
    props: { defaultSortKey: 'latencyMs', defaultSortDir: 'asc' },
  },
};

function getEntries() {
  return Object.entries(metaModules)
    .map(([filePath, mod]) => {
      const match = filePath.match(/\.\.\/\.\.\/components\/([^/]+)\/meta\.json$/);
      const slug = match ? match[1] : filePath;
      return { slug, meta: mod.default ?? mod };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

function QuietScene({ scene }) {
  if (scene === 'cream-article') {
    return (
      <div className="bg-[#FFFDF6] px-10 py-14 text-[#1C1A14]">
        <p className="font-mono text-xs uppercase tracking-widest text-[#686354]">Spring Monograph</p>
        <h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight">
          Notes on calm typography and durable product craft.
        </h2>
        <p className="mt-3 max-w-xl text-base leading-relaxed text-[#5E594B]">
          Each issue documents spacing scales, keyboard navigation patterns, and real layout decisions from small independent teams.
        </p>
      </div>
    );
  }
  if (scene === 'slate-console') {
    return (
      <div className="bg-slate-50 px-10 pb-10 pt-72 text-slate-900">
        <p className="font-mono text-xs uppercase tracking-widest text-blue-700">Regional Control Plane</p>
        <h2 className="mt-2 max-w-lg text-2xl font-bold tracking-tight">
          Inspect cluster health and edge routing rules.
        </h2>
        <p className="mt-2 max-w-lg text-sm text-slate-600">
          Audit streams and regional failover policies stay synchronized across every workspace.
        </p>
      </div>
    );
  }
  if (scene === 'dark-telemetry') {
    return (
      <div className="bg-zinc-950 px-10 pb-12 pt-4 text-zinc-200">
        <div className="mx-auto grid max-w-4xl grid-cols-3 gap-4 border-t border-zinc-800 pt-8">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <p className="font-mono text-xs text-zinc-400">p95 Cold Start</p>
            <p className="mt-1 font-mono text-xl font-semibold text-white">18 ms</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <p className="font-mono text-xs text-zinc-400">Edge Regions</p>
            <p className="mt-1 font-mono text-xl font-semibold text-white">28 active</p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <p className="font-mono text-xs text-zinc-400">30d Uptime</p>
            <p className="mt-1 font-mono text-xl font-semibold text-white">99.98%</p>
          </div>
        </div>
      </div>
    );
  }
  if (scene === 'forest-dispatch') {
    return (
      <div className="bg-[#F7F4EA] px-10 py-16 text-[#143326]">
        <p className="font-mono text-xs uppercase tracking-widest text-[#1B4332]">Autumn Herbarium</p>
        <h2 className="mt-3 max-w-md text-3xl font-semibold tracking-tight">
          Pressed coastal specimens from Hokkaido and Maine.
        </h2>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-[#2D4A3E]">
          Catalogued with field coordinates, elevation notes, and archival paper recipes.
        </p>
      </div>
    );
  }
  if (scene === 'terracotta-editorial') {
    return (
      <div className="bg-[#FFF9F5] px-10 py-12 text-[#291811]">
        <p className="font-mono text-xs uppercase tracking-widest text-[#7C2D12]">Ochre Press · Issue 08</p>
        <h2 className="mt-2 max-w-xl text-3xl font-semibold tracking-tight">
          Small-batch monographs on letterpress binding and ink density.
        </h2>
        <p className="mt-2 max-w-xl text-sm text-[#5C3A2C]">
          Numbered print runs shipped monthly from our studio bindery.
        </p>
      </div>
    );
  }
  if (scene === 'slate-status') {
    return (
      <div className="bg-white px-10 py-12 text-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <h2 className="text-xl font-semibold">Relaymark Network Summary</h2>
          <span className="font-mono text-xs text-emerald-700">99.98% 30d SLA</span>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-4 text-sm">
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="font-mono text-xs text-slate-500">EU-CENTRAL</p>
            <p className="mt-1 font-semibold text-slate-900">Operational · 19ms</p>
          </div>
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="font-mono text-xs text-slate-500">US-EAST</p>
            <p className="mt-1 font-semibold text-slate-900">Operational · 24ms</p>
          </div>
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="font-mono text-xs text-slate-500">AP-SOUTH</p>
            <p className="mt-1 font-semibold text-slate-900">Operational · 31ms</p>
          </div>
        </div>
      </div>
    );
  }
  if (scene === 'dark-colophon') {
    return (
      <div className="bg-[#181817] px-10 py-12 text-stone-200">
        <p className="font-mono text-xs uppercase tracking-widest text-stone-400">Archivum Notes</p>
        <h2 className="mt-2 max-w-xl text-3xl font-semibold tracking-tight text-white">
          Infrastructure documentation written for ten-year maintenance.
        </h2>
        <p className="mt-2 max-w-xl text-sm text-stone-400">
          Plain-text specifications, schema diffs, and immutable release notes.
        </p>
      </div>
    );
  }
  return null;
}

export default function HarnessApp() {
  const entries = useMemo(() => getEntries(), []);
  const params = new URLSearchParams(window.location.search);
  const slug = params.get('slug') || '';
  const current = entries.find((e) => e.slug === slug);

  const LazyComponent = useMemo(() => {
    const loader = componentModules[`../../components/${slug}/Component.jsx`];
    return loader ? lazy(loader) : null;
  }, [slug]);

  if (!current || !LazyComponent) {
    return (
      <main className="mx-auto max-w-4xl p-10">
        <h1 className="text-2xl font-semibold text-stone-900">OneOff Seed Harness (24 Components)</h1>
        <p className="mt-2 text-sm text-stone-600">Open any component preview route below:</p>
        <ul className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {entries.map((entry) => (
            <li key={entry.slug}>
              <a
                href={`?slug=${encodeURIComponent(entry.slug)}`}
                className="flex items-center justify-between rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-900 hover:bg-stone-50"
              >
                <span>{entry.slug}</span>
                <span className="text-xs text-stone-500">{entry.meta.category}</span>
              </a>
            </li>
          ))}
        </ul>
      </main>
    );
  }

  const cfg = SLUG_CONFIG[slug] || { backdrop: '#F5F4EF', scale: 1.5, widthPx: 800, props: {} };
  const props = cfg.props || {};
  const category = current.meta.category;
  const isFooter = category === 'footer';

  return (
    <div
      data-backdrop={cfg.backdrop}
      style={{ backgroundColor: cfg.backdrop }}
      className="flex h-screen w-screen items-center justify-center overflow-hidden"
    >
      <div
        data-scale={cfg.scale}
        style={{
          width: `${cfg.widthPx}px`,
          transform: `scale(${cfg.scale})`,
          transformOrigin: 'center center',
        }}
        className={
          cfg.scene || cfg.cardFrame
            ? 'overflow-hidden rounded-2xl border border-black/15 shadow-[0_20px_60px_rgba(0,0,0,0.12)]'
            : 'flex justify-center'
        }
      >
        {isFooter && cfg.scene && <QuietScene scene={cfg.scene} />}
        {cfg.scene === 'dark-metrics-frame' ? (
          <div className="bg-[#141418] p-10 text-zinc-200">
            <div className="mb-6 flex items-baseline justify-between border-b border-zinc-800 pb-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-widest text-zinc-400">Cluster Telemetry</p>
                <h2 className="mt-1 text-xl font-semibold text-white">Last 24 hours · EU &amp; US edge</h2>
              </div>
              <span className="font-mono text-xs text-emerald-400">28 nodes reporting</span>
            </div>
            <div data-seed-component={slug} className="flex w-full justify-center">
              <Suspense fallback={<div className="p-8 text-sm text-stone-500">Loading component…</div>}>
                <LazyComponent {...props} />
              </Suspense>
            </div>
            <p className="mt-6 border-t border-zinc-800 pt-4 font-mono text-xs text-zinc-400">
              Sampling interval: 60s · Rolling 30-day SLO window
            </p>
          </div>
        ) : (
          <div data-seed-component={slug} className="flex w-full justify-center">
            <Suspense fallback={<div className="p-8 text-sm text-stone-500">Loading component…</div>}>
              <LazyComponent {...props} />
            </Suspense>
          </div>
        )}
        {!isFooter && cfg.scene && cfg.scene !== 'dark-metrics-frame' && <QuietScene scene={cfg.scene} />}
      </div>
    </div>
  );
}
