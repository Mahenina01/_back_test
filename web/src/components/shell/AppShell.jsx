import React, { useEffect, useState } from 'react';

import { ChevronsLeft, ChevronsRight, Home, Menu, X } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';

import { cx } from '../../lib/format';
import Brand from './Brand';

const COLLAPSE_KEY = 'ui.sidebarCollapsed';

function findCurrent(navGroups, pathname) {
  for (const group of navGroups) {
    for (const item of group.items) {
      if (pathname === item.path || pathname.startsWith(`${item.path}/`)) return { group, item };
    }
  }
  return null;
}

function NavItem({ item, collapsed, onNavigate }) {
  return (
    <NavLink
      to={item.path}
      end={item.end}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) => cx(
        'group relative flex items-center gap-3 rounded-control px-3 py-2 text-body transition-colors',
        collapsed && 'justify-center px-0',
        isActive ? 'bg-brand-soft/70 font-medium text-brand-ink' : 'text-ink-soft hover:bg-surface-muted hover:text-ink',
      )}
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute inset-y-1 left-0 w-[3px] rounded-full bg-brand-strong" aria-hidden="true" />}
          <item.icon className={cx('h-[18px] w-[18px] flex-shrink-0', isActive ? 'text-brand-strong' : '')} strokeWidth={1.75} aria-hidden="true" />
          {!collapsed && <span className="truncate">{item.label}</span>}
          {!collapsed && item.badge ? (
            <span className="num ml-auto rounded-full bg-crit px-1.5 text-[11px] font-medium leading-5 text-ink-inverse">{item.badge}</span>
          ) : null}
          {collapsed && item.badge ? <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-crit" aria-label={`${item.badge} alertes`} /> : null}
        </>
      )}
    </NavLink>
  );
}

function SidebarContent({ navGroups, collapsed, onNavigate, subtitle, sidebarTop, sidebarBottom, onToggleCollapse }) {
  return (
    <div className="flex h-full flex-col">
      <div className={cx('flex h-16 flex-shrink-0 items-center border-b border-line', collapsed ? 'justify-center px-2' : 'px-4')}>
        <Brand subtitle={subtitle} collapsed={collapsed} />
      </div>
      {sidebarTop && !collapsed && <div className="px-3 pt-3">{sidebarTop}</div>}
      <nav aria-label="Navigation principale" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            {!collapsed ? (
              <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">{group.label}</p>
            ) : <div className="mx-3 mb-2 border-t border-line" aria-hidden="true" />}
            <div className="space-y-0.5">
              {group.items.map((item) => <NavItem key={item.path} item={item} collapsed={collapsed} onNavigate={onNavigate} />)}
            </div>
          </div>
        ))}
      </nav>
      {sidebarBottom && <div className="border-t border-line p-3">{sidebarBottom({ collapsed })}</div>}
      {onToggleCollapse && (
        <div className="flex flex-shrink-0 justify-center border-t border-line p-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Déplier le menu' : 'Replier le menu'}
            title={collapsed ? 'Déplier le menu' : 'Replier le menu'}
            className="flex h-8 w-8 items-center justify-center rounded-control text-ink-soft hover:bg-surface-muted hover:text-ink"
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          </button>
        </div>
      )}
    </div>
  );
}

// Structure commune aux plateformes ONLINE et OFFLINE.
// navGroups: [{ label, items: [{ path, label, icon, badge, mobile }] }]
export default function AppShell({
  navGroups, subtitle, topbarContext, topbarActions, sidebarTop, sidebarBottom, banner, children,
}) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const current = findCurrent(navGroups, location.pathname);
  const mobileItems = navGroups.flatMap((group) => group.items).filter((item) => item.mobile).slice(0, 4);

  useEffect(() => { setDrawerOpen(false); }, [location.pathname]);
  useEffect(() => { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => {
    document.title = current ? `${current.item.label} · Smart Incubator` : 'Smart Incubator';
  }, [current]);

  return (
    <div className="min-h-dvh bg-canvas">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">
        Aller au contenu
      </a>

      {/* Sidebar ordinateur (rétractable) */}
      <aside className={cx('fixed inset-y-0 left-0 z-40 hidden border-r border-line bg-surface transition-[width] duration-200 lg:block', collapsed ? 'w-sidebar-collapsed' : 'w-sidebar')}>
        <SidebarContent
          navGroups={navGroups}
          collapsed={collapsed}
          subtitle={subtitle}
          sidebarTop={sidebarTop}
          sidebarBottom={sidebarBottom}
          onToggleCollapse={() => setCollapsed((value) => !value)}
        />
      </aside>

      {/* Tiroir mobile / tablette */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <div className="safe-top absolute inset-y-0 left-0 w-[min(20rem,86vw)] animate-fade-in bg-surface shadow-pop">
            <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Fermer le menu" className="absolute right-3 top-4 rounded-control p-2 text-ink-soft hover:bg-surface-muted">
              <X className="h-5 w-5" />
            </button>
            <SidebarContent navGroups={navGroups} collapsed={false} subtitle={subtitle} sidebarTop={sidebarTop} sidebarBottom={sidebarBottom} onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      <div className={cx('flex min-h-dvh flex-col transition-[padding] duration-200', collapsed ? 'lg:pl-sidebar-collapsed' : 'lg:pl-sidebar')}>
        {/* Header */}
        <header className="safe-top sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
          <div className="flex h-16 items-center gap-3 px-3 sm:px-6">
            <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Ouvrir le menu" className="rounded-control p-2 text-ink-soft hover:bg-surface-muted lg:hidden">
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              {current && (
                <nav aria-label="Fil d'Ariane" className="hidden text-body text-ink-soft sm:block">
                  <ol className="flex min-w-0 items-center gap-2">
                    <li className="flex items-center gap-1.5">
                      <Home className="h-4 w-4 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      {current.group.label}
                    </li>
                    <li aria-hidden="true" className="text-ink-faint">/</li>
                    <li aria-current="page" className="flex min-w-0 items-center gap-1.5 font-medium text-ink">
                      <current.item.icon className="h-4 w-4 flex-shrink-0 text-ink-soft" strokeWidth={1.75} aria-hidden="true" />
                      <span className="truncate">{current.item.label}</span>
                    </li>
                  </ol>
                </nav>
              )}
              <p className="truncate text-body font-semibold text-ink sm:hidden">{current?.item.label ?? 'Smart Incubator'}</p>
              {topbarContext && <div className="hidden sm:block">{topbarContext}</div>}
            </div>
            <div className="flex flex-shrink-0 items-center gap-1 sm:gap-2">{topbarActions}</div>
          </div>
          {topbarContext && <div className="border-t border-line px-3 py-2 sm:hidden">{topbarContext}</div>}
        </header>

        {banner}

        <main id="contenu" className="mx-auto w-full max-w-[1440px] flex-1 px-3 pb-24 pt-5 sm:px-6 sm:pt-8 lg:px-10 lg:pb-10">
          {children ?? <Outlet />}
        </main>
      </div>

      {/* Barre d'onglets mobile : accès direct aux rubriques essentielles */}
      {mobileItems.length > 0 && (
        <nav aria-label="Navigation rapide" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur lg:hidden">
          <ul className="grid" style={{ gridTemplateColumns: `repeat(${mobileItems.length + 1}, minmax(0, 1fr))` }}>
            {mobileItems.map((item) => (
              <li key={item.path}>
                <NavLink
                  to={item.path}
                  className={({ isActive }) => cx('relative flex min-h-[3.5rem] flex-col items-center justify-center gap-0.5 text-[11px] font-medium', isActive ? 'text-ink' : 'text-ink-soft')}
                >
                  {({ isActive }) => (
                    <>
                      <span className={cx('flex h-7 w-12 items-center justify-center rounded-full', isActive && 'bg-brand-soft')}>
                        <item.icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <span className="max-w-full truncate px-1">{item.shortLabel ?? item.label}</span>
                      {item.badge ? <span className="num absolute right-[22%] top-1.5 rounded-full bg-crit px-1 text-[10px] leading-4 text-ink-inverse">{item.badge}</span> : null}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
            <li>
              <button type="button" onClick={() => setDrawerOpen(true)} className="flex min-h-[3.5rem] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink-soft">
                <span className="flex h-7 w-12 items-center justify-center"><Menu className="h-5 w-5" strokeWidth={1.75} /></span>
                Menu
              </button>
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
