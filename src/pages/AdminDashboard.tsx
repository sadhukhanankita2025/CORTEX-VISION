import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity, BarChart3, CalendarDays, ChevronLeft, ChevronRight, ClipboardList,
  FileText, LayoutDashboard, LogOut, Menu, Search, Settings, ShieldCheck,
  Stethoscope, Users, X
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { User } from '../types';
import {
  AdminAccount, AdminAccountDetails, AdminActivity, AdminAnalytics, AdminOverview,
  AdminPage, AdminProfile, AdminReportSummary, adminService
} from '../services/adminService';

type AdminSection = 'overview' | 'patients' | 'predictions' | 'reports' | 'analytics' | 'activity' | 'settings';

interface AdminDashboardProps {
  user: User;
  adminError?: string;
  onLogout: () => void;
  onViewReport: (reportId: string, isPrediction?: boolean) => void;
}

const sections: Array<{ id: AdminSection; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'patients', label: 'Accounts', icon: Users },
  { id: 'predictions', label: 'Prediction History', icon: Activity },
  { id: 'reports', label: 'Medical Reports', icon: FileText },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'activity', label: 'Activity Logs', icon: ClipboardList },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const chartColors = ['#0891b2', '#4f46e5', '#d97706', '#059669'];
const classifications = ['Glioma', 'Meningioma', 'Pituitary', 'No Tumor'];
const formatDate = (value?: string | null) => value
  ? new Date(value).toLocaleString()
  : 'Not available';

function PageControls({
  page,
  total,
  pageSize,
  onPageChange,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
      <span className="text-slate-500 dark:text-slate-400">
        {total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}` : 'No records'}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded-lg border border-slate-200 p-1.5 text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          aria-label="Previous page"
        ><ChevronLeft className="h-4 w-4" /></button>
        <span className="min-w-16 text-center text-slate-600 dark:text-slate-300">Page {page} / {totalPages}</span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="rounded-lg border border-slate-200 p-1.5 text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          aria-label="Next page"
        ><ChevronRight className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return <div className="px-4 py-12 text-center text-sm text-slate-500 dark:text-slate-400">{message}</div>;
}

function LoadingRows({ count = 5 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading records" className="space-y-3 p-4">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3 animate-pulse border-b border-slate-100 pb-3 last:border-0 dark:border-slate-800">
          <div className="h-9 w-9 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="flex-1 space-y-2"><div className="h-3 w-1/3 rounded bg-slate-200 dark:bg-slate-800" /><div className="h-2.5 w-2/3 rounded bg-slate-100 dark:bg-slate-800/60" /></div>
          <div className="h-7 w-20 rounded-lg bg-slate-100 dark:bg-slate-800/60" />
        </div>
      ))}
    </div>
  );
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ user, adminError, onLogout, onViewReport }) => {
  const [section, setSection] = useState<AdminSection>('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [profile, setProfile] = useState<AdminProfile | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [accounts, setAccounts] = useState<AdminPage<AdminAccount> | null>(null);
  const [predictions, setPredictions] = useState<AdminPage<AdminReportSummary> | null>(null);
  const [reports, setReports] = useState<AdminPage<AdminReportSummary> | null>(null);
  const [activity, setActivity] = useState<AdminPage<AdminActivity> | null>(null);
  const [accountDetails, setAccountDetails] = useState<AdminAccountDetails | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [loading, setLoading] = useState(false);
  const [accountLoading, setAccountLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [classification, setClassification] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [chartRange, setChartRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [now, setNow] = useState(new Date());
  const [profileName, setProfileName] = useState(user.name);
  const [hospitalName, setHospitalName] = useState(user.hospitalName);
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([adminService.getProfile(), adminService.getOverview(), adminService.getAnalytics()])
      .then(([nextProfile, nextOverview, nextAnalytics]) => {
        if (!active) return;
        setProfile(nextProfile);
        setOverview(nextOverview);
        setAnalytics(nextAnalytics);
        setProfileName(nextProfile.admin.name);
        setHospitalName(nextProfile.admin.hospitalName);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Dashboard data could not be loaded.');
      });
    return () => { active = false; };
  }, [user.id]);

  useEffect(() => {
    let active = true;
    setPage(1);
    setSearch('');
    setClassification('');
    setStartDate('');
    setEndDate('');
    setError('');
    return () => { active = false; };
  }, [section]);

  useEffect(() => {
    if (section === 'overview' || section === 'settings') return;
    let active = true;
    setLoading(true);
    setError('');
    const params = { q: search, page, pageSize: 10, startDate, endDate };
    const load = section === 'patients'
      ? adminService.getAccounts(params).then((value) => { if (active) setAccounts(value); })
      : section === 'predictions'
        ? adminService.getPredictions({ ...params, classification }).then((value) => { if (active) setPredictions(value); })
        : section === 'reports'
          ? adminService.getReports({ ...params, classification }).then((value) => { if (active) setReports(value); })
          : adminService.getActivity({ page, pageSize: 15, startDate, endDate }).then((value) => { if (active) setActivity(value); });
    load.catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'The requested records could not be loaded.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [section, search, classification, page, startDate, endDate]);

  useEffect(() => {
    if (!selectedAccountId) {
      setAccountDetails(null);
      return;
    }
    let active = true;
    setAccountLoading(true);
    adminService.getAccount(selectedAccountId)
      .then((value) => { if (active) setAccountDetails(value); })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Account details could not be loaded.');
      })
      .finally(() => { if (active) setAccountLoading(false); });
    return () => { active = false; };
  }, [selectedAccountId]);

  const stats = overview?.statistics;
  const statisticCards = [
    { label: 'Registered accounts', count: stats?.clinic_accounts, Icon: Users, color: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400' },
    { label: 'Tumor predictions', count: stats?.predictions, Icon: Activity, color: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400' },
    { label: 'MRI scans analyzed', count: stats?.scans, Icon: Stethoscope, color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
    { label: 'Reports generated', count: stats?.reports, Icon: FileText, color: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
    { label: 'Glioma', count: stats?.glioma, Icon: Activity, color: 'bg-rose-500/10 text-rose-600 dark:text-rose-400' },
    { label: 'Meningioma', count: stats?.meningioma, Icon: Activity, color: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
    { label: 'Pituitary', count: stats?.pituitary, Icon: Activity, color: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
    { label: 'No Tumor', count: stats?.no_tumor, Icon: ShieldCheck, color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  ];
  const chartData = useMemo(() => {
    if (!analytics) return [];
    if (chartRange === 'daily') return analytics.dailyPredictions;
    if (chartRange === 'weekly') return analytics.weeklyPredictions;
    return analytics.monthlyPredictions;
  }, [analytics, chartRange]);

  const changeSection = (next: AdminSection) => {
    setSection(next);
    setMenuOpen(false);
  };

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setSavingProfile(true);
    try {
      const updated = await adminService.updateProfile(profileName, hospitalName);
      setProfile((current) => current ? { ...current, admin: updated } : current);
      setNotice('Administrator profile updated.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Profile could not be saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setSavingPassword(true);
    try {
      await adminService.updatePassword(currentPassword, newPassword, confirmPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Password changed. Other active sessions were signed out.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Password could not be changed.');
    } finally {
      setSavingPassword(false);
    }
  };

  const title = sections.find((item) => item.id === section)?.label || 'Overview';
  const showTableFilters = ['patients', 'predictions', 'reports'].includes(section);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:flex">
      {menuOpen && (
        <button
          type="button"
          aria-label="Close admin menu"
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
        />
      )}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-900 lg:translate-x-0 ${menuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-20 items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-700 dark:text-cyan-300"><Stethoscope className="h-5 w-5" /></div>
            <div>
              <p className="font-black tracking-tight">CORTEX <span className="text-cyan-600 dark:text-cyan-400">VISION</span></p>
              <p className="text-[10px] font-mono uppercase tracking-widest text-slate-500">Clinic Admin</p>
            </div>
          </div>
          <button type="button" className="rounded-lg p-2 text-slate-500 lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-4" aria-label="Admin dashboard navigation">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              onClick={() => changeSection(id)}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold transition ${section === id ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/20 dark:bg-cyan-400 dark:text-slate-950' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="mb-3 truncate px-2">
            <p className="truncate text-sm font-bold">{profile?.admin.name || user.name}</p>
            <p className="truncate text-xs text-slate-500">{profile?.admin.email || user.email}</p>
          </div>
          <button type="button" onClick={onLogout} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400">
            <LogOut className="h-4 w-4" /> Logout
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 lg:ml-72">
        <header className="sticky top-0 z-20 flex min-h-20 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setMenuOpen(true)} className="rounded-xl border border-slate-200 p-2 text-slate-600 dark:border-slate-800 dark:text-slate-300 lg:hidden" aria-label="Open dashboard menu"><Menu className="h-5 w-5" /></button>
            <div className="min-w-0">
              <p className="truncate text-lg font-extrabold">{title}</p>
              <p className="hidden text-xs text-slate-500 sm:block">Brain Tumor Clinic Management</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold">{now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</p>
            <p className="font-mono text-[11px] text-slate-500">{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</p>
          </div>
        </header>

        <div className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-7">
          {adminError && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{adminError}</div>}
          {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300"><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="Dismiss error"><X className="h-4 w-4" /></button></div>}
          {notice && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</div>}

          {section === 'overview' && (
            <>
              <section className="flex flex-col justify-between gap-3 rounded-2xl border border-cyan-500/20 bg-white p-5 shadow-lg shadow-cyan-500/5 dark:bg-slate-900 sm:flex-row sm:items-center sm:p-6">
                <div>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Welcome, Admin</p>
                  <h1 className="mt-1 text-2xl font-black tracking-tight">{profile?.admin.name || user.name}</h1>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{profile?.admin.email || user.email} <span className="mx-1 text-slate-300">·</span> ADMIN</p>
                  <p className="mt-1 text-xs text-slate-500">{profile?.admin.hospitalName || 'Clinic administrator'} · Last login: {formatDate(profile?.lastLoginAt)}</p>
                </div>
                <div className="flex items-center gap-2 self-start rounded-xl bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-800 dark:text-cyan-300 sm:self-center">
                  <ShieldCheck className="h-4 w-4" /> Secure administrator session
                </div>
              </section>

              <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {statisticCards.map(({ label, count, Icon, color }) => (
                  <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-lg shadow-blue-900/5 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
                      <span className={`rounded-xl p-2 ${color}`}><Icon className="h-4 w-4" /></span>
                    </div>
                    <p className="mt-3 text-2xl font-black">{count === undefined ? '—' : count.toLocaleString()}</p>
                  </div>
                ))}
              </section>

              <section className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div><h2 className="font-bold">Prediction activity</h2><p className="text-xs text-slate-500">Database records by period</p></div>
                    <select value={chartRange} onChange={(event) => setChartRange(event.target.value as typeof chartRange)} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                      <option value="daily">Daily · 30 days</option><option value="weekly">Weekly · 12 weeks</option><option value="monthly">Monthly · 12 months</option>
                    </select>
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(value: string) => value.slice(5)} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="count" stroke="#0891b2" strokeWidth={3} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2"><h2 className="font-bold">Classification distribution</h2><p className="text-xs text-slate-500">All saved brain tumor predictions</p></div>
                  {analytics?.classifications.length ? (
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={analytics.classifications} dataKey="count" nameKey="classification" innerRadius={55} outerRadius={90} paddingAngle={3}>
                            {analytics.classifications.map((entry, index) => <Cell key={entry.classification} fill={chartColors[index % chartColors.length]} />)}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <EmptyState message="No classification records yet." />}
                  <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-[11px]">
                    {classifications.map((item, index) => <span key={item} className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ backgroundColor: chartColors[index] }} />{item}</span>)}
                  </div>
                </div>
              </section>

              <section className="grid gap-5 xl:grid-cols-2">
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-800">
                    <div><h2 className="font-bold">Recent account registrations</h2><p className="text-xs text-slate-500">User and clinic staff accounts; not patient registrations</p></div>
                    <button onClick={() => changeSection('patients')} className="text-xs font-semibold text-cyan-700 dark:text-cyan-400">View all</button>
                  </div>
                  {overview?.recentAccounts.length ? overview.recentAccounts.map((account) => (
                    <div key={account.id} className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 last:border-0 dark:border-slate-800/70">
                      <div className="min-w-0"><p className="truncate text-sm font-semibold">{account.name}</p><p className="truncate text-xs text-slate-500">{account.email} · {account.role}</p></div>
                      <time className="shrink-0 text-[11px] text-slate-500">{new Date(account.createdAt).toLocaleDateString()}</time>
                    </div>
                  )) : <EmptyState message="No accounts are registered yet." />}
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex items-center justify-between"><div><h2 className="font-bold">Monthly activity</h2><p className="text-xs text-slate-500">Reports and account registrations</p></div><CalendarDays className="h-5 w-5 text-cyan-600 dark:text-cyan-400" /></div>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics?.monthlyReports.map((item) => ({
                        date: item.date,
                        reports: item.count,
                        accounts: analytics.monthlyRegistrations.find((registration) => registration.date === item.date)?.count || 0,
                      })) || []}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(value: string) => value.slice(0, 7)} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Bar dataKey="reports" fill="#0891b2" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="accounts" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-center text-[11px] text-slate-500">Report records · Accounts</p>
                </div>
              </section>
              <p className="text-xs text-slate-500">
                Distinct patient IDs recorded in reports: {stats?.reported_patients ?? '—'}. The current database has no patient registration table.
              </p>
            </>
          )}

          {showTableFilters && (
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-md dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center">
              <label className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={section === 'patients' ? 'Search name, email or account ID…' : 'Search patient, classification or report ID…'} className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950" />
              </label>
              {section !== 'patients' && (
                <select value={classification} onChange={(event) => { setClassification(event.target.value); setPage(1); }} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950">
                  <option value="">All classifications</option>{classifications.map((item) => <option key={item}>{item}</option>)}
                </select>
              )}
              <label className="flex items-center gap-2 text-xs text-slate-500"><span>From</span><input aria-label="Filter from date" type="date" value={startDate} onChange={(event) => { setStartDate(event.target.value); setPage(1); }} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" /></label>
              <label className="flex items-center gap-2 text-xs text-slate-500"><span>To</span><input aria-label="Filter to date" type="date" value={endDate} onChange={(event) => { setEndDate(event.target.value); setPage(1); }} className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" /></label>
            </div>
          )}

          {section === 'patients' && (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 p-4 dark:border-slate-800"><h2 className="font-bold">Registered accounts</h2><p className="mt-1 text-xs text-slate-500">User and clinic staff accounts are shown here. Patient details remain attached to report records.</p></div>
              {loading ? <LoadingRows /> : accounts?.items.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950"><tr><th className="px-4 py-3">Account</th><th className="px-4 py-3">Role / clinic</th><th className="px-4 py-3">Registered</th><th className="px-4 py-3">Predictions</th><th className="px-4 py-3">Latest report</th><th className="px-4 py-3">Action</th></tr></thead>
                    <tbody>{accounts.items.map((account) => (
                      <tr key={account.id} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="px-4 py-3"><p className="font-semibold">{account.name}</p><p className="text-xs text-slate-500">{account.email}</p><p className="font-mono text-[10px] text-slate-400">{account.id}</p></td>
                        <td className="px-4 py-3">{account.role}<p className="text-xs text-slate-500">{account.hospitalName || 'Clinic not provided'}</p></td>
                        <td className="px-4 py-3 text-xs">{new Date(account.createdAt).toLocaleDateString()}</td>
                        <td className="px-4 py-3">{account.totalPredictions}</td>
                        <td className="px-4 py-3 text-xs">{formatDate(account.latestReportAt)}</td>
                        <td className="px-4 py-3"><button onClick={() => setSelectedAccountId(account.id)} className="rounded-lg border border-cyan-500/30 px-3 py-1.5 text-xs font-semibold text-cyan-700 hover:bg-cyan-500/10 dark:text-cyan-300">Profile & history</button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <EmptyState message="No accounts match these filters." />}
              {accounts && <PageControls page={page} total={accounts.total} pageSize={accounts.pageSize} onPageChange={setPage} />}
            </section>
          )}

          {(section === 'predictions' || section === 'reports') && (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 p-4 dark:border-slate-800"><h2 className="font-bold">{section === 'predictions' ? 'Brain tumor prediction history' : 'Generated medical reports'}</h2><p className="mt-1 text-xs text-slate-500">Records from the existing PostgreSQL reports table. Stored MRI images are loaded only when opening a record.</p></div>
              {loading ? <LoadingRows /> : (section === 'predictions' ? predictions?.items : reports?.items)?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950"><tr><th className="px-4 py-3">Prediction / patient</th><th className="px-4 py-3">Classification</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Confidence</th><th className="px-4 py-3">MRI</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead>
                    <tbody>{(section === 'predictions' ? predictions?.items : reports?.items)?.map((record) => (
                      <tr key={record.id} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="px-4 py-3"><p className="font-mono text-xs font-semibold">{record.id}</p><p className="mt-1 text-xs">{record.patientName || 'Patient not provided'}{record.patientId ? ` · ${record.patientId}` : ''}</p><p className="text-[11px] text-slate-500">{record.accountName || ''}</p></td>
                        <td className="px-4 py-3"><span className="rounded-full bg-cyan-500/10 px-2.5 py-1 text-xs font-semibold text-cyan-800 dark:text-cyan-300">{record.predictionClass || record.result}</span></td>
                        <td className="px-4 py-3 text-xs">{new Date(record.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-3">{typeof record.confidence === 'number' ? `${record.confidence.toFixed(1)}%` : '—'}</td>
                        <td className="px-4 py-3 text-xs">{record.mriAvailable ? 'Available' : 'Not stored'}</td>
                        <td className="px-4 py-3 text-xs">{record.status || 'Generated'}</td>
                        <td className="px-4 py-3"><button onClick={() => onViewReport(record.id, section === 'predictions')} className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 dark:bg-cyan-400 dark:text-slate-950">View / PDF</button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <EmptyState message={`No ${section === 'predictions' ? 'predictions' : 'reports'} match these filters.`} />}
              {(section === 'predictions' ? predictions : reports) && (
                <PageControls
                  page={page}
                  total={(section === 'predictions' ? predictions : reports)?.total || 0}
                  pageSize={(section === 'predictions' ? predictions : reports)?.pageSize || 10}
                  onPageChange={setPage}
                />
              )}
            </section>
          )}

          {section === 'analytics' && (
            <section className="grid gap-5 xl:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-bold">Patient classification totals</h2><p className="mb-4 text-xs text-slate-500">Actual saved predictions by model class</p>
                <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={analytics?.classifications || []}><CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} /><XAxis dataKey="classification" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#0891b2" radius={[5, 5, 0, 0]}>{analytics?.classifications.map((entry, index) => <Cell key={entry.classification} fill={chartColors[index % chartColors.length]} />)}</Bar></BarChart></ResponsiveContainer></div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-bold">Monthly reports and account registrations</h2><p className="mb-4 text-xs text-slate-500">Report generation and clinic account creation by month</p>
                <div className="h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={analytics?.monthlyReports.map((item) => ({ date: item.date, reports: item.count, accounts: analytics.monthlyRegistrations.find((value) => value.date === item.date)?.count || 0 })) || []}><CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} /><XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(value: string) => value.slice(0, 7)} /><YAxis allowDecimals={false} /><Tooltip /><Line dataKey="reports" stroke="#0891b2" strokeWidth={3} /><Line dataKey="accounts" stroke="#4f46e5" strokeWidth={3} /></LineChart></ResponsiveContainer></div>
              </div>
              <p className="text-xs text-slate-500 xl:col-span-2">Patient registration trends are not available in the current schema; the registration line represents clinic user accounts.</p>
            </section>
          )}

          {section === 'activity' && (
            <>
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <label className="flex items-center gap-2 text-xs text-slate-500"><span>From</span><input type="date" value={startDate} onChange={(event) => { setStartDate(event.target.value); setPage(1); }} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
                <label className="flex items-center gap-2 text-xs text-slate-500"><span>To</span><input type="date" value={endDate} onChange={(event) => { setEndDate(event.target.value); setPage(1); }} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
                <span className="text-xs text-slate-500">Application actions by users, administrators, and guests</span>
              </div>
              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-900">
                {loading ? <LoadingRows /> : activity?.items.length ? <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950"><tr><th className="px-4 py-3">Activity</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">Date and time</th><th className="px-4 py-3">IP address</th><th className="px-4 py-3">Status</th></tr></thead>
                  <tbody>{activity.items.map((item) => <tr key={item.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-4 py-3"><p className="font-semibold">{item.action.replaceAll('.', ' ')}</p><p className="font-mono text-[10px] text-slate-500">{item.resourceId || ''}</p></td><td className="px-4 py-3"><p>{item.actorName}</p><p className="text-xs text-slate-500">{item.actorEmail}</p><p className="text-[10px] uppercase tracking-wide text-cyan-700 dark:text-cyan-400">{item.actorRole}</p></td><td className="px-4 py-3 text-xs">{new Date(item.createdAt).toLocaleString()}</td><td className="px-4 py-3 font-mono text-xs">{item.ipAddress || 'Unavailable'}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs ${item.status === 'success' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>{item.status}</span></td>
                  </tr>)}</tbody>
                </table></div> : <EmptyState message="No application activity has been recorded yet." />}
                {activity && <PageControls page={page} total={activity.total} pageSize={activity.pageSize} onPageChange={setPage} />}
              </section>
            </>
          )}

          {section === 'settings' && (
            <div className="max-w-3xl space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900 sm:p-7">
                <div className="mb-5"><h2 className="font-bold">Administrator profile</h2><p className="mt-1 text-xs text-slate-500">Update your display name and clinic. Login email and role are managed outside the dashboard.</p></div>
                <form onSubmit={saveProfile} className="space-y-4">
                  <label className="block"><span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">Name</span><input value={profileName} onChange={(event) => setProfileName(event.target.value)} maxLength={120} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>
                  <label className="block"><span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">Hospital / clinic</span><input value={hospitalName} onChange={(event) => setHospitalName(event.target.value)} maxLength={160} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>
                  <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-950"><p><strong>Email:</strong> {profile?.admin.email || user.email}</p><p className="mt-1"><strong>Role:</strong> ADMIN</p><p className="mt-1"><strong>Last login:</strong> {formatDate(profile?.lastLoginAt)}</p></div>
                  <button disabled={savingProfile} className="rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-cyan-500 disabled:opacity-50 dark:bg-cyan-400 dark:text-slate-950">{savingProfile ? 'Saving…' : 'Save profile'}</button>
                </form>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900 sm:p-7">
                <div className="mb-5"><h2 className="font-bold">Change password</h2><p className="mt-1 text-xs text-slate-500">Use your current password to set a new password of at least 12 characters. Other active sessions will be signed out.</p></div>
                <form onSubmit={changePassword} className="space-y-4">
                  <label className="block"><span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">Current password</span><input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} maxLength={128} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>
                  <label className="block"><span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">New password</span><input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={12} maxLength={128} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>
                  <label className="block"><span className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">Confirm new password</span><input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={12} maxLength={128} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950" /></label>
                  <button disabled={savingPassword} className="rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-cyan-500 disabled:opacity-50 dark:bg-cyan-400 dark:text-slate-950">{savingPassword ? 'Changing…' : 'Change password'}</button>
                </form>
              </section>
            </div>
          )}
        </div>
      </main>

      {selectedAccountId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedAccountId(''); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="account-details-title" className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-800">
              <div><h2 id="account-details-title" className="font-bold">Clinic account profile & prediction history</h2><p className="text-xs text-slate-500">Administrative access is audit logged.</p></div>
              <button onClick={() => setSelectedAccountId('')} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close account details"><X className="h-5 w-5" /></button>
            </div>
            <div className="max-h-[75vh] overflow-y-auto p-4 sm:p-6">
              {accountLoading ? <EmptyState message="Loading account details…" /> : accountDetails ? <>
                <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-950 sm:grid-cols-2">
                  <p><strong>Name:</strong> {accountDetails.account.name}</p><p><strong>Role:</strong> {accountDetails.account.role}</p><p><strong>Email:</strong> {accountDetails.account.email}</p><p><strong>Registered:</strong> {new Date(accountDetails.account.createdAt).toLocaleString()}</p><p className="sm:col-span-2"><strong>Clinic:</strong> {accountDetails.account.hospitalName || 'Not provided'}</p>
                </div>
                <h3 className="mb-2 mt-5 font-bold">Prediction history ({accountDetails.predictions.length})</h3>
                {accountDetails.predictions.length ? <div className="space-y-2">{accountDetails.predictions.map((item) => <div key={item.id} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800 sm:flex-row sm:items-center"><div><p className="font-mono text-xs">{item.id}</p><p className="mt-1 text-sm font-semibold">{item.predictionClass} · {item.patientName || 'Patient not provided'}</p><p className="text-xs text-slate-500">{new Date(item.createdAt).toLocaleString()} · {item.mriAvailable ? 'MRI stored' : 'MRI not stored'}</p></div><button onClick={() => onViewReport(item.id, true)} className="rounded-lg bg-cyan-600 px-3 py-2 text-xs font-bold text-white dark:bg-cyan-400 dark:text-slate-950">Open report</button></div>)}</div> : <EmptyState message="No brain tumor predictions are linked to this account." />}
              </> : <EmptyState message="No account details are available." />}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
