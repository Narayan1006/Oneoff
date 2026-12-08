import { Link, useLocation } from 'react-router-dom';

const TABS = [
  { to: '/admin/upload', label: 'Upload' },
  { to: '/admin/schedule', label: 'Schedule' },
  { to: '/admin', label: 'Gallery' },
];

export function AdminTabs() {
  const { pathname } = useLocation();

  return (
    <nav aria-label="Admin sections" className="flex items-center gap-6 border-b border-ink pb-3">
      {TABS.map((tab) => {
        const active = pathname === tab.to;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={active ? 'page' : undefined}
            className={`border-b-2 pb-1.5 text-sm font-semibold transition-colors ${
              active
                ? 'border-accent text-ink'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
