import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import {
  LayoutDashboard, PlusCircle, CalendarDays, List, Menu, FileDown,
  ExternalLink, X, Tag, Repeat, Target, Database, Moon, Sun, HandCoins,
  StickyNote, Shield, UserCircle2, PiggyBank, Users, LifeBuoy, Wallet, Trophy, Sparkles, FileSearch,
} from 'lucide-react';
import OfflineIndicator from './OfflineIndicator';
import AlertsBell from './AlertsBell';
import LanguageSwitcher from './LanguageSwitcher';
import { Button } from '@/components/ui/button';
import InfoBanner from './InfoBanner';
import Fab from './Fab';
import { PhoneSmsProvider } from '@/hooks/usePhoneSms';
import { useMyEditRequestAlerts } from '@/hooks/useEditRequests';


const mainNavCfg = [
  { path: '/', key: 'dashboard', icon: LayoutDashboard },
  { path: '/calendar', key: 'calendar', icon: CalendarDays },
  { path: '/transactions', key: 'transactions', icon: List },
  { path: '/export', key: 'export', icon: FileDown },
];


const moreNavCfg = [
  { path: '/capture', key: 'capture.title', icon: FileSearch, translatedKey: true },
  { path: '/accounts', key: 'accounts', icon: Wallet, fallback: 'Accounts' },
  { path: '/goals', key: 'goals', icon: Trophy, fallback: 'Goals' },
  { path: '/savings', key: 'savings', icon: PiggyBank },
  { path: '/loans', key: 'loans', icon: HandCoins },
  { path: '/notes', key: 'notes', icon: StickyNote },
  { path: '/categories', key: 'categories', icon: Tag },
  { path: '/recurring', key: 'recurring', icon: Repeat },
  { path: '/budgets', key: 'budgets', icon: Target },
  { path: '/backup', key: 'backup', icon: Database },
  { path: '/profile', key: 'profile', icon: UserCircle2 },
];

const assistanceNavCfg = [
  { path: '/ai', key: 'cungaAi', icon: Sparkles, fallback: 'CungaCash AI' },
  { path: '/assist', key: 'assist', icon: LifeBuoy, fallback: 'CungaCash Assist' },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { isSuperAdmin, isAdmin } = useAuth();
  const { theme, toggle } = useTheme();
  const { t } = useTranslation();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  useMyEditRequestAlerts();

  const baseMain = mainNavCfg.map(i => ({ ...i, label: t(`nav.${i.key}`) }));
  const mainNav = isAdmin
    ? [...baseMain, { path: '/team', key: 'team', label: (t as any)('nav.team', { defaultValue: 'Team' }), icon: Users }]
    : baseMain;
  const moreNav = moreNavCfg.map(i => ({ ...i, label: 'translatedKey' in i ? t(i.key) : (i as any).fallback ? ((t as any)(`nav.${i.key}`, { defaultValue: (i as any).fallback })) : t(`nav.${i.key}`) }));
  const assistanceNav = assistanceNavCfg.map(i => ({ ...i, label: (i as any).fallback ? ((t as any)(`nav.${i.key}`, { defaultValue: (i as any).fallback })) : t(`nav.${i.key}`) }));
  const extras: any[] = [];
  if (isSuperAdmin) extras.push({ path: '/admin', key: 'superAdmin', label: t('nav.superAdmin'), icon: Shield });
  const moreNavWithAdmin = [...moreNav, ...extras];
  const allNav = [...mainNav, ...moreNavWithAdmin, ...assistanceNav, { path: '/add', key: 'add', label: t('nav.add'), icon: PlusCircle }];

  const currentLabel = allNav.find((i) => i.path === location.pathname)?.label ?? 'CungaCash';

  return (
    <PhoneSmsProvider><div className="flex h-[100dvh] overflow-hidden bg-background">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-56 xl:w-60 bg-sidebar text-sidebar-foreground border-r border-sidebar-border">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-sidebar-border">
          <img src="/icon-192.png" alt="CungaCash" className="w-9 h-9 rounded-lg" />
          <span className="text-lg font-bold text-sidebar-accent-foreground">CungaCash</span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/80">{t('nav.main')}</p>
          {mainNav.map((item) => {
            const active = location.pathname === item.path;
            return (
              <Link key={item.path} to={item.path} aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ${
                  active ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground'
                }`}>
                <item.icon className="w-[18px] h-[18px]" />{item.label}
              </Link>
            );
          })}

          <p className="px-3 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/80">{t('nav.manage')}</p>
          {moreNavWithAdmin.map((item) => {
            const active = location.pathname === item.path;
            return (
              <Link key={item.path} to={item.path} aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ${
                  active ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground'
                }`}>
                <item.icon className="w-[18px] h-[18px]" />{item.label}
              </Link>
            );
          })}

          <p className="px-3 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/80">{(t as any)('nav.assistance', { defaultValue: 'Assistance' })}</p>
          {assistanceNav.map((item) => {
            const active = location.pathname === item.path;
            return (
              <Link key={item.path} to={item.path} aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ${
                  active ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground'
                }`}>
                <item.icon className="w-[18px] h-[18px]" />{item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-sidebar-border space-y-1">
          <a href="https://rossets.rw" target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-3 px-3 py-2 rounded-lg text-xs text-sidebar-foreground/80 hover:text-sidebar-foreground hover:bg-sidebar-accent/40 transition-colors">
            <ExternalLink className="w-3.5 h-3.5" /><span>{t('common.developedBy')} <strong>rossets.rw</strong></span>
          </a>
        </div>
      </aside>

      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-foreground/30 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} />
          <aside className="mobile-drawer fixed inset-y-0 left-0 z-50 flex flex-col w-72 max-w-[calc(100%-2rem)] bg-sidebar text-sidebar-foreground shadow-2xl lg:hidden">
            <div className="flex items-center justify-between p-5 border-b border-sidebar-border">
              <div className="flex items-center gap-3">
                <img src="/icon-192.png" alt="CungaCash" className="w-8 h-8 rounded-lg" />
                <span className="font-bold text-sidebar-accent-foreground">CungaCash</span>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="text-sidebar-foreground"><X className="w-5 h-5" /></Button>
            </div>
            <nav className="min-h-0 flex-1 p-3 space-y-0.5 overflow-y-auto">
              <p className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/80">{t('nav.manage')}</p>
              {moreNavWithAdmin.map((item) => {
                const active = location.pathname === item.path;
                return (
                  <Link key={item.path} to={item.path} onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors ${
                      active ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent/60'
                    }`}>
                    <item.icon className="w-5 h-5" />{item.label}
                  </Link>
                );
              })}
              <p className="px-3 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/80">{(t as any)('nav.assistance', { defaultValue: 'Assistance' })}</p>
              {assistanceNav.map((item) => {
                const active = location.pathname === item.path;
                return (
                  <Link key={item.path} to={item.path} onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors ${
                      active ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent/60'
                    }`}>
                    <item.icon className="w-5 h-5" />{item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="shrink-0 p-3 border-t border-sidebar-border">
              <a href="https://rossets.rw" target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-xs text-sidebar-foreground/80 hover:text-sidebar-foreground transition-colors">
                <ExternalLink className="w-3.5 h-3.5" /><span>{t('common.developedBy')} <strong>rossets.rw</strong></span>
              </a>
            </div>
          </aside>
        </>
      )}

      {/* Main content */}
      <main className="min-w-0 flex-1 flex flex-col overflow-hidden">
        <OfflineIndicator />
        <InfoBanner />
        <header className="platform-header sticky top-0 z-30 flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-3 px-3 sm:px-6 py-3 bg-background border-b border-border shrink-0">
          <Button variant="ghost" size="icon" className="lg:hidden shrink-0" aria-label={t("nav.manage")} onClick={() => setMobileOpen(true)}>
            <Menu className="w-5 h-5" />
          </Button>
          <h1 className="text-base sm:text-lg font-semibold truncate flex-1">{currentLabel}</h1>
          <Button
            variant="ghost" size="icon"
            onClick={toggle}
            aria-label={theme === 'dark' ? t('common.lightMode') : t('common.darkMode')}
            title={theme === 'dark' ? t('common.lightMode') : t('common.darkMode')}
            className="shrink-0 text-muted-foreground"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </Button>
          <LanguageSwitcher />
          <AlertsBell />
          <Link to="/profile" className="shrink-0 flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted transition-colors" aria-label="Profile">
            <UserCircle2 className="w-6 h-6 text-muted-foreground" />
          </Link>
        </header>
        <div className="platform-content flex-1 min-w-0 overflow-y-auto p-4 sm:p-5 xl:p-6 animate-fade-in"><div className="mx-auto w-full max-w-[1600px]">{children}</div></div>

        {/* Mobile bottom nav */}
        <nav className="mobile-bottom-nav lg:hidden flex border-t bg-card shrink-0 safe-bottom">
          {mainNav.map((item) => {
            const active = location.pathname === item.path;
            return (
              <Link key={item.path} to={item.path} aria-current={active ? "page" : undefined}
                className={`min-w-0 flex-1 flex flex-col items-center justify-center gap-1 px-1 py-2.5 text-[10px] leading-4 text-center break-words font-medium transition-colors ${
                  active ? 'text-primary' : 'text-muted-foreground'
                }`}>
                <item.icon className={`w-5 h-5 ${active ? 'scale-110' : ''} transition-transform`} />{item.label}
              </Link>
            );
          })}
        </nav>
        <Fab />
      </main>

    </div></PhoneSmsProvider>
  );
}
