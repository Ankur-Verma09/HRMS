'use client';
import { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  BriefcaseBusiness,
  ContactRound,
  Building2,
  Plus,
  Search,
  Download,
  X,
  ChevronRight,
  Link2,
  Check,
  CalendarDays,
  ArrowUpRight,
  ClipboardList,
  Menu,
  Lock,
  Eye,
} from 'lucide-react';
import {
  blockStatuses,
  candidateStatuses,
  contractExtendOptions,
  jdEmploymentTypes,
  salaryTypes,
  stages,
} from './model';
import { MAX_RESUME_BYTES } from './resume-utils';

type Row = Record<string, any>;

const config: Row = {
  employees: {
    label: 'Employees',
    single: 'employee',
    icon: Users,
    description: 'The people behind VCS.',
    statuses: ['Active', 'On leave', 'Exited'],
  },
  candidates: {
    label: 'Candidates',
    single: 'candidate',
    icon: ContactRound,
    description: 'One profile. Every opportunity.',
    statuses: [...candidateStatuses],
  },
  jds: {
    label: 'Job descriptions',
    single: 'JD',
    icon: BriefcaseBusiness,
    description: 'Partner requirements, all in one place.',
    statuses: ['Open', 'On hold', 'Closed'],
  },
  partners: {
    label: 'Partners',
    single: 'partner',
    icon: Building2,
    description: 'Build stronger hiring partnerships.',
    statuses: ['Active', 'Inactive'],
  },
  applications: {
    label: 'Applications',
    single: 'application',
    icon: Link2,
    description: 'Track each candidate’s journey against each JD.',
    statuses: stages,
  },
  blocks: {
    label: 'Candidate locks',
    single: 'lock',
    icon: Lock,
    description: 'Block candidates and track selection outcomes.',
    statuses: [...blockStatuses],
  },
};

const initials = (s: string) =>
  (s || '?')
    .split(' ')
    .map((x) => x[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
const short = (s: string) => s?.slice(0, 12);
const date = (s: string) =>
  s
    ? new Date(s.length === 10 ? s + 'T12:00:00' : s).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

function readCsrfCookie() {
  if (typeof document === 'undefined') return '';
  for (const name of ['__Host-vcs_people_csrf', 'vcs_people_csrf']) {
    const part = document.cookie
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(name + '='));
    if (part) return part.slice(name.length + 1);
  }
  return '';
}

let cachedCsrfToken = '';

async function getCsrfToken() {
  const token = readCsrfCookie();
  if (token) {
    cachedCsrfToken = token;
    return token;
  }
  if (cachedCsrfToken) return cachedCsrfToken;
  try {
    const r = await fetch('/auth/session');
    if (r.ok) {
      const d = (await r.json()) as { csrfToken?: string };
      cachedCsrfToken = d.csrfToken || '';
      return cachedCsrfToken;
    }
  } catch {}
  return '';
}

function formatMonthlySalary(r: Row) {
  if (!r.salaryMin && !r.salaryMax) return '';
  const cur = r.salaryCurrency || 'INR';
  if (r.salaryType === 'Range' && r.salaryMin && r.salaryMax) {
    return `${cur} ${r.salaryMin}–${r.salaryMax}/mo`;
  }
  return `${cur} ${r.salaryMin || r.salaryMax}/mo`;
}

function parseExpectedMonthlyInr(raw: string): number | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const numMatch = s.replaceAll(',', '').match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const val = Number(numMatch[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const alreadyMonthly = /\/\s*mo|per\s*month|\bmonth(ly)?\b|\bpm\b/i.test(s);
  if (alreadyMonthly) {
    if (/\bk\b/i.test(s) && val < 1000) return Math.round(val * 1000);
    if (/lakh|lac|\bl\b/i.test(s) && val < 100) return Math.round(val * 100000);
    return Math.round(val);
  }
  // Treat value as total annual package and convert to monthly.
  if (/lpa|lakh|lac|\bl\b/i.test(s) || val < 100) {
    return Math.round((val * 100000) / 12);
  }
  if (/\bk\b/i.test(s) && val < 1000) {
    return Math.round((val * 1000) / 12);
  }
  return Math.round(val / 12);
}

function formatExpectedMonthly(raw: string): string {
  const monthly = parseExpectedMonthlyInr(raw);
  if (monthly !== null) {
    return `₹${monthly.toLocaleString('en-IN')}/mo`;
  }
  return (raw || '').trim();
}

function isImmediateJoiner(r: Row): boolean {
  return /immediate|0\s*day|now|ready/i.test(String(r.noticePeriod || ''));
}

export default function Portal({
  userName,
  userRole = 'partner',
  partnerId = null,
  initialData,
  initialEtag,
}: {
  userName: string;
  userRole?: string;
  partnerId?: string | null;
  initialData?: {
    records: Row[];
    applications: Row[];
    blocks: Row[];
  };
  initialEtag?: string;
}) {
  const isAdmin = userRole === 'admin';
  const isHr = userRole === 'hr';
  const isPartner = userRole === 'partner';

  const [loggingOut, setLoggingOut] = useState(false);
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [view, setView] = useState('overview');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [salaryFilter, setSalaryFilter] = useState('All');
  const [activityCandidate, setActivityCandidate] = useState<Row | null>(null);
  const [data, setData] = useState<{
    records: Row[];
    applications: Row[];
    blocks: Row[];
  }>(initialData || { records: [], applications: [], blocks: [] });
  const [loading, setLoading] = useState(!initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [modal, setModal] = useState<Row | null>(null);
  const [form, setForm] = useState<Row>({});
  const [saving, setSaving] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [previewResume, setPreviewResume] = useState<{
    id: string;
    filename: string;
    updatedAt?: string;
  } | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const etagRef = useRef<string>(initialEtag || '');
  const lastLoadedRef = useRef<number>(initialData ? Date.now() : 0);
  const inFlightRef = useRef<boolean>(false);
  const modalOpenRef = useRef<boolean>(false);
  const previewCacheRef = useRef<Map<string, string>>(new Map());
  modalOpenRef.current = Boolean(modal || previewResume);

  async function load(background = false) {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    let redirecting = false;
    if (!background) {
      if (!data.records.length && !initialData) setLoading(true);
      else setRefreshing(true);
      setError('');
    }
    try {
      const headers: Record<string, string> = {};
      if (etagRef.current) headers['If-None-Match'] = etagRef.current;
      const r = await fetch('/api/data', {
        cache: 'no-store',
        headers,
        signal: AbortSignal.timeout(15000),
      });
      if (r.status === 401) {
        redirecting = true;
        window.location.replace('/auth/login');
        return;
      }
      if (r.status === 304) {
        lastLoadedRef.current = Date.now();
        return;
      }
      if (!r.ok) {
        if (!background) {
          throw Error('Unable to load records. Please refresh or sign in again.');
        }
        return;
      }
      const nextEtag = r.headers.get('etag');
      if (nextEtag) etagRef.current = nextEtag;
      const payload = (await r.json()) as {
        records?: Row[];
        applications?: Row[];
        blocks?: Row[];
      };
      lastLoadedRef.current = Date.now();
      setData({
        records: payload.records || [],
        applications: payload.applications || [],
        blocks: payload.blocks || [],
      });
    } catch (e: any) {
      if (!background) setError(e.message);
    } finally {
      inFlightRef.current = false;
      if (!redirecting && !background) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  async function signOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError('');
    try {
      const csrf = await getCsrfToken();
      const r = await fetch('/auth/logout', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: csrf ? { 'X-CSRF-Token': csrf } : {},
      });
      if (!r.ok) throw Error('Logout failed. Please try again.');
      const body = (await r.json().catch(() => ({}))) as { logoutUrl?: string };
      window.location.replace(body.logoutUrl || '/signed-out');
    } catch {
      setLoggingOut(false);
      setError('Unable to log out. Check your connection and try again.');
    }
  }

  useEffect(() => {
    if (!initialData) {
      load(false);
    }
    const maybeBackgroundRefresh = () => {
      if (
        document.visibilityState === 'visible' &&
        !modalOpenRef.current &&
        Date.now() - lastLoadedRef.current > 30_000
      ) {
        load(true);
      }
    };
    const timer = setInterval(maybeBackgroundRefresh, 60_000);
    document.addEventListener('visibilitychange', maybeBackgroundRefresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', maybeBackgroundRefresh);
      for (const url of previewCacheRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      previewCacheRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!previewResume || !/\.pdf$/i.test(previewResume.filename)) {
      setPreviewUrl('');
      setPreviewError('');
      setPreviewLoading(false);
      return;
    }
    const cacheKey = `${previewResume.id}:${previewResume.updatedAt || ''}`;
    const cached = previewCacheRef.current.get(cacheKey);
    if (cached) {
      setPreviewUrl(cached);
      setPreviewError('');
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError('');
    setPreviewUrl('');
    fetch(
      '/api/resume?id=' + encodeURIComponent(previewResume.id) + '&preview=1',
      { signal: AbortSignal.timeout(15000) },
    )
      .then(async (r) => {
        if (r.status === 401) {
          window.location.replace('/auth/login');
          return null;
        }
        if (!r.ok) {
          const err = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Unable to load resume preview.');
        }
        return r.blob();
      })
      .then((blob) => {
        if (!blob || cancelled) return;
        const url = URL.createObjectURL(blob);
        previewCacheRef.current.set(cacheKey, url);
        setPreviewUrl(url);
      })
      .catch((e: any) => {
        if (!cancelled) setPreviewError(e.message || 'Unable to load resume preview.');
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [previewResume]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!modal) return;
    const previous = document.activeElement as HTMLElement;
    const dialog = document.querySelector('[role="dialog"]')!;
    const elements = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]',
        ),
      );
    elements()[0]?.focus();
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setModal(null);
      if (e.key === 'Tab') {
        const items = elements(),
          first = items[0],
          last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', f);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', f);
      document.body.style.overflow = '';
      previous?.focus();
    };
  }, [modal, saving]);

  const records = (k: string) => data.records.filter((r) => r.kind === k);
  const find = (id: string) => data.records.find((r) => r.id === id);
  const blocksForCandidate = (candidateId: string) =>
    data.blocks.filter((b) => b.candidateId === candidateId);
  const myBlockForCandidate = (candidateId: string) =>
    data.blocks.find(
      (b) => b.candidateId === candidateId && (!partnerId || b.partnerId === partnerId),
    );

  const navigate = (k: string) => {
    setView(k);
    setQuery('');
    setFilter('All');
    setSalaryFilter('All');
    setMobile(false);
  };

  function open(kind: string, row?: Row, preset: Row = {}) {
    setResumeFile(null);
    const defaults: Row =
      kind === 'jds'
        ? {
            status: 'Open',
            employmentType: 'Full-time',
            contractExtendable: 'No',
            salaryType: 'Fixed',
            salaryCurrency: 'INR',
            ...(isPartner && partnerId ? { partnerId } : {}),
          }
        : kind === 'employees'
          ? { status: 'Active', partnerIds: [] }
          : kind === 'blocks'
            ? {
                status: 'Blocked',
                ...(isPartner && partnerId ? { partnerId } : {}),
              }
            : { status: config[kind].statuses[0] };

    const nextForm = row ? { ...defaults, ...row } : { ...defaults, ...preset };
    if (kind === 'blocks' && nextForm.candidateId && !nextForm.jdId) {
      const linkedApp = data.applications.find(
        (a) => a.candidateId === nextForm.candidateId,
      );
      if (linkedApp?.jdId) {
        nextForm.jdId = linkedApp.jdId;
      }
    }
    setForm(nextForm);
    setModal({ kind, id: row?.id });
    setError('');
  }

  async function releaseBlock() {
    if (saving || !modal || modal.kind !== 'blocks') return;
    setSaving(true);
    setError('');
    try {
      const csrf = await getCsrfToken();
      const r = await fetch('/api/data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        },
        body: JSON.stringify({
          kind: 'blocks',
          action: 'release',
          data: {
            candidateId: form.candidateId,
            partnerId: form.partnerId || '',
          },
        }),
      });
      const result = (await r.json()) as Row;
      if (!r.ok) throw Error(result.error || 'Could not release block.');
      setModal(null);
      setToast('Candidate lock released');
      await load();
    } catch (e: any) {
      setError(e.message || 'Could not release block.');
    } finally {
      setSaving(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    let profileSaved = false;
    try {
      const csrf = await getCsrfToken();
      const r = await fetch('/api/data', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        },
        body: JSON.stringify({ ...modal, data: form }),
      });
      const result = (await r.json()) as Row;
      if (!r.ok) throw Error(result.error);
      profileSaved = true;
      if (modal?.kind === 'candidates' && resumeFile && (isAdmin || isHr)) {
        setModal({ ...modal, id: result.id });
        const upload = await fetch('/api/resume?id=' + encodeURIComponent(result.id), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Resume-Filename': encodeURIComponent(resumeFile.name),
            ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          },
          body: resumeFile,
        });
        const fileResult = (await upload.json()) as Row;
        if (!upload.ok) throw Error(fileResult.error || 'Resume upload failed.');
      }
      setModal(null);
      setResumeFile(null);
      setToast(
        modal?.kind === 'blocks'
          ? 'Candidate lock updated'
          : result.employeeId
            ? 'Candidate marked as Hired and added to Employees'
            : resumeFile
              ? 'Candidate and resume saved'
              : modal?.id
                ? 'Changes saved'
                : 'Record created with a unique ID',
      );
      await load();
    } catch (e: any) {
      setError(
        (profileSaved
          ? 'Profile saved, but resume upload failed. Your selected file is kept for retry. '
          : '') + e.message,
      );
    } finally {
      setSaving(false);
    }
  }

  const navItems = isAdmin
    ? ['employees', 'candidates', 'jds', 'applications', 'partners']
    : isHr ? ['candidates', 'jds', 'applications', 'employees'] : ['candidates', 'jds', 'applications'];

  const canCreateInView = (v: string) => {
    if (isAdmin) return true;
    if (isHr) return v === 'overview' || v === 'candidates' || v === 'applications';
    return v === 'overview' || v === 'jds' || v === 'applications';
  };

  const matchesSalaryFilter = (r: Row) => {
    if (view !== 'candidates' || salaryFilter === 'All') return true;
    const monthly = parseExpectedMonthlyInr(r.expectedCtc || '');
    if (monthly === null) return false;
    if (salaryFilter === '0-50000') return monthly <= 50000;
    if (salaryFilter === '50000-100000') return monthly > 50000 && monthly <= 100000;
    if (salaryFilter === '100000-200000') return monthly > 100000 && monthly <= 200000;
    if (salaryFilter === '200000+') return monthly > 200000;
    return true;
  };

  const candidateSortRank = (r: Row) => {
    if (r.status === 'Rejected' || r.status === 'Unavailable') return 2;
    if (isImmediateJoiner(r)) return 0;
    return 1;
  };

  const visible = (view === 'applications' ? data.applications : records(view))
    .filter(
      (r) =>
        (filter === 'All' || r.status === filter) &&
        matchesSalaryFilter(r) &&
        Object.values({
          ...r,
          candidate: find(r.candidateId)?.name,
          jd: find(r.jdId)?.name,
          partner: find(r.partnerId)?.name,
        })
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      view === 'candidates' ? candidateSortRank(a) - candidateSortRank(b) : 0,
    );

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const pending = data.applications.filter(
    (r) =>
      r.followUpDate &&
      r.followUpDate <= today &&
      !['Joined', 'Rejected', 'Withdrawn'].includes(r.status),
  );

  function exportCsv() {
    const rows = visible.map((r) => ({
      ...r,
      partner: find(r.partnerId)?.name || '',
      partners: Array.isArray(r.partnerIds)
        ? r.partnerIds.map((pid: string) => find(pid)?.name || pid).join('; ')
        : '',
      candidate: find(r.candidateId)?.name || '',
      jd: find(r.jdId)?.name || '',
      resumeDownloads:
        isAdmin && r.resume ? String(r.resume.downloadCount ?? 0) : '',
    }));
    if (!rows.length) return;
    const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    const esc = (s: any) =>
      '"' +
      String(typeof s === 'object' && s !== null ? JSON.stringify(s) : s ?? '')
        .replace(/^[=+@\-\t\r]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const blob = new Blob(
      [
        '\uFEFF' +
          [
            keys.map(esc).join(','),
            ...rows.map((r) => keys.map((k) => esc((r as Row)[k])).join(',')),
          ].join('\r\n'),
      ],
      { type: 'text/csv;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = 'vcs-' + view + '.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const readOnlyModal = Boolean(
    (isPartner && modal && ['candidates', 'employees', 'partners'].includes(modal.kind)) ||
      (isHr && modal && ['employees', 'partners', 'jds'].includes(modal.kind)),
  );

  const isFieldDisabled = (key: string) =>
    readOnlyModal ||
    (!!modal?.id && ['candidateId', 'jdId'].includes(key) && modal?.kind === 'applications');

  const field = (
    key: string,
    label: string,
    type = 'text',
    options?: Row[],
    required = false,
  ) => (
    <label key={key} className={type === 'textarea' ? 'field full' : 'field'}>
      {label}
      {required && <span className="required"> *</span>}
      {type === 'select' ? (
        <select
          value={form[key] || ''}
          required={required}
          disabled={isFieldDisabled(key)}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        >
          <option value="">Select {label.toLowerCase()}</option>
          {options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : type === 'textarea' ? (
        <textarea
          rows={key === 'description' ? 10 : 3}
          required={required}
          disabled={isFieldDisabled(key)}
          placeholder={
            key === 'description'
              ? 'Paste the complete job description here — responsibilities, qualifications and requirements.'
              : 'Add useful context…'
          }
          value={form[key] || ''}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        />
      ) : (
        <input
          type={type}
          min={type === 'number' ? 0 : undefined}
          step={key === 'experience' ? '0.1' : undefined}
          required={required}
          disabled={isFieldDisabled(key)}
          maxLength={500}
          value={form[key] || ''}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        />
      )}
    </label>
  );

  const choices = (k: string) =>
    records(k).map((r) => ({
      value: r.id,
      label: k === 'jds' ? r.name : r.name + ' · ' + short(r.id),
    }));

  const badge = (s: string, tone?: string) => {
    const key = tone || s;
    return (
      <span
        className={
          'badge ' +
          (['Active', 'Available', 'Open', 'Joined', 'Selected', 'Hired'].includes(key)
            ? 'green'
            : ['Interview', 'Offered', 'Submitted', 'Screening', 'Blocked'].includes(key)
              ? 'blue'
              : ['Rejected', 'Exited', 'Closed', 'Withdrawn', 'Inactive'].includes(key)
                ? 'gray'
                : 'amber')
        }
      >
        {s}
      </span>
    );
  };

  const totalDownloads = records('candidates').reduce(
    (sum, c) => sum + Number(c.resume?.downloadCount || 0),
    0,
  );

  return (
    <div className="shell">
      <aside className={'sidebar ' + (mobile ? 'show' : '')}>
        <a className="brand" href="/">
          <span className="brandmark">
            vcs<span>•</span>
          </span>
          <span className="brandlabel">PEOPLE HUB</span>
        </a>
        <div className="workspace">
          <span className="workspace-icon">V</span>
          <div>
            <strong>VCS workspace</strong>
            <small>
              {isAdmin ? 'Admin portal' : isHr ? 'HR portal' : 'Partner portal'}
            </small>
          </div>
          <span className="live-dot" />
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav>
          <button
            className={view === 'overview' ? 'active' : ''}
            onClick={() => navigate('overview')}
          >
            <LayoutDashboard size={19} />
            Overview
          </button>
          {navItems.map((k) => {
            const Icon = config[k].icon;
            return (
              <button
                key={k}
                className={view === k ? 'active' : ''}
                onClick={() => navigate(k)}
              >
                <Icon size={19} />
                {config[k].label}
                <span className="nav-count">
                  {k === 'applications' ? data.applications.length : records(k).length}
                </span>
              </button>
            );
          })}
        </nav>
        <div className="sidebar-note">
          <Link2 size={20} />
          <strong>
            One candidate,
            <br />
            many possibilities.
          </strong>
          <p>
            {isAdmin
              ? 'Track partner candidate locks, resume downloads, and multi-partner hires.'
              : 'Browse all candidate resumes, block candidates, and manage your JDs.'}
          </p>
        </div>
        <div className="profile">
          <span className="avatar">{initials(userName)}</span>
          <div>
            <strong title={userName}>{userName.split('@')[0]}</strong>
            <button
              type="button"
              className="text-button"
              onClick={signOut}
              disabled={loggingOut}
              style={{ padding: 0, fontSize: 'inherit' }}
            >
              {loggingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
          <span className="owner">
            {isAdmin ? 'Admin' : isHr ? 'HR' : 'Partner'}
          </span>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-toggle"
              aria-label="Toggle navigation"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={20} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>{view === 'overview' ? 'Overview' : config[view].label}</strong>
          </div>
          <div className="private" style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="secondary"
              style={{ padding: '4px 10px', fontSize: '12px' }}
              onClick={() => load(false)}
              disabled={refreshing || loading}
            >
              {refreshing || loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="secondary"
              style={{ padding: '4px 10px', fontSize: '12px' }}
              onClick={signOut}
              disabled={loggingOut}
            >
              {loggingOut ? 'Signing out…' : 'Sign out'}
            </button>
            <span className="live-dot" />
            {isAdmin
              ? 'Admin workspace'
              : isHr
                ? 'HR workspace'
                : 'Confidential partner workspace'}
          </div>
        </header>

        <main className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">VCS PEOPLE HUB</div>
              <h1>
                {view === 'overview'
                  ? 'Good people. Great possibilities.'
                  : config[view].label}
              </h1>
              <p>
                {view === 'overview'
                  ? 'A clear view of your people and your next great hire.'
                  : config[view].description}
              </p>
            </div>
            {canCreateInView(view) && (
              <button
                className="primary"
                onClick={() =>
                  open(
                    view === 'overview'
                      ? isAdmin || isHr
                        ? 'candidates'
                        : 'jds'
                      : view,
                  )
                }
              >
                <Plus size={18} />
                {view === 'overview'
                  ? isAdmin || isHr
                    ? 'Add candidate'
                    : 'Add JD'
                  : view === 'applications'
                    ? 'Link candidate'
                    : 'Add ' + config[view].single}
              </button>
            )}
          </div>

          {error && !modal && (
            <div className="error" role="alert">
              {error}
              <button onClick={() => load(false)}>Retry</button>
            </div>
          )}

          {loading ? (
            <div className="loading">Loading your workspace…</div>
          ) : view === 'overview' ? (
            <>
              <div className="stats">
                {(isAdmin
                  ? [
                      {
                        kind: 'employees',
                        label: 'Active employees',
                        value: records('employees').filter((r) => r.status === 'Active')
                          .length,
                        note: 'Your team, together',
                        icon: Users,
                      },
                      {
                        kind: 'candidates',
                        label: 'Candidate pool',
                        value: records('candidates').length,
                        note: `${totalDownloads} resume downloads`,
                        icon: ContactRound,
                      },
                      {
                        kind: 'jds',
                        label: 'Open JDs',
                        value: records('jds').filter((r) => r.status === 'Open').length,
                        note: `${data.blocks.filter((b) => b.status === 'Blocked').length} blocked · ${data.blocks.filter((b) => b.status === 'Selected').length} selected`,
                        icon: BriefcaseBusiness,
                      },
                      {
                        kind: 'partners',
                        label: 'Active partners',
                        value: records('partners').filter((r) => r.status === 'Active')
                          .length,
                        note: 'Relationships that grow',
                        icon: Building2,
                      },
                    ]
                  : [
                      {
                        kind: 'candidates',
                        label: 'Candidate pool',
                        value: records('candidates').length,
                        note: isPartner ? 'Candidates submitted to your JDs' : 'Candidate profiles',
                        icon: ContactRound,
                      },
                      {
                        kind: 'candidates',
                        label: 'Your locked candidates',
                        value: data.blocks.filter((b) => b.status === 'Blocked').length,
                        note: `${data.blocks.filter((b) => b.status === 'Selected').length} selected · ${data.blocks.filter((b) => b.status === 'On hold').length} on hold · ${data.blocks.filter((b) => b.status === 'Rejected').length} rejected`,
                        icon: Lock,
                      },
                      {
                        kind: 'jds',
                        label: 'Your open JDs',
                        value: records('jds').filter((r) => r.status === 'Open').length,
                        note: 'Your active requirements',
                        icon: BriefcaseBusiness,
                      },
                      {
                        kind: 'applications',
                        label: 'Your applications',
                        value: data.applications.length,
                        note: 'Submissions for your JDs',
                        icon: Link2,
                      },
                    ]
                ).map((s, idx) => (
                  <button
                    className="stat"
                    key={s.kind + '-' + idx}
                    onClick={() => navigate(s.kind)}
                  >
                    <div>
                      <span>{s.label}</span>
                      <s.icon size={20} />
                    </div>
                    <strong>{s.value.toString().padStart(2, '0')}</strong>
                    <small>{s.note}</small>
                  </button>
                ))}
              </div>

              <div className="overview-grid">
                <section className="panel pipeline">
                  <div className="panel-heading">
                    <div>
                      <h2>Recruitment at a glance</h2>
                      <p>Every application, one step closer.</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => navigate('applications')}
                    >
                      View applications
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                  <div className="pipeline-stages">
                    {['Sourced', 'Submitted', 'Screening', 'Interview', 'Offered', 'Joined'].map(
                      (s, i) => (
                        <div key={s}>
                          <span className={'stage-line stage-' + i} />
                          <strong>
                            {data.applications.filter((r) => r.status === s).length}
                          </strong>
                          <span>{s}</span>
                        </div>
                      ),
                    )}
                  </div>
                  <div className="pipeline-foot">
                    <Link2 size={16} />
                    <span>{data.applications.length} linked applications</span>
                    <button onClick={() => open('applications')}>Link a candidate</button>
                  </div>
                </section>

                <section className="panel followups">
                  <div className="panel-heading">
                    <div>
                      <h2>On your radar</h2>
                      <p>Follow-ups due today or earlier</p>
                    </div>
                    <CalendarDays size={20} />
                  </div>
                  {pending.length ? (
                    pending.slice(0, 4).map((r) => (
                      <button
                        className="follow-row"
                        key={r.id}
                        onClick={() => open('applications', r)}
                      >
                        <span className="avatar">
                          {initials(find(r.candidateId)?.name || '?')}
                        </span>
                        <span>
                          <strong>{find(r.candidateId)?.name}</strong>
                          <small>
                            {find(r.jdId)?.name} · {date(r.followUpDate)}
                          </small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))
                  ) : (
                    <div className="quiet">
                      <span className="round-icon">
                        <Check size={22} />
                      </span>
                      <strong>You’re all caught up</strong>
                      <p>Application follow-ups will appear here.</p>
                    </div>
                  )}
                </section>
              </div>

              {!isHr && (
                <section className="panel" style={{ marginBottom: '20px' }}>
                  <div className="panel-heading">
                    <div>
                      <h2>{isAdmin ? 'Partner candidate locks' : 'Your candidate locks'}</h2>
                    <p>
                      {isAdmin
                        ? 'Candidates blocked, selected, rejected, or held by partners.'
                        : 'Candidates you have locked and their current status.'}
                    </p>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => navigate('candidates')}
                  >
                    View candidates
                    <ArrowUpRight size={16} />
                  </button>
                </div>
                {data.blocks.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Candidate</th>
                          {isAdmin && <th>Partner</th>}
                          <th>Linked JD</th>
                          <th>Lock status</th>
                          <th>Updated</th>
                          <th>Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.blocks.slice(0, 8).map((b) => (
                          <tr key={b.id}>
                            <td>
                              <button
                                className="record-name"
                                onClick={() => {
                                  const cand = find(b.candidateId);
                                  if (cand) open('candidates', cand);
                                }}
                              >
                                <span className="avatar">
                                  {initials(find(b.candidateId)?.name || '?')}
                                </span>
                                <span>
                                  <strong>{find(b.candidateId)?.name || short(b.candidateId)}</strong>
                                  <small>{find(b.candidateId)?.skills || ''}</small>
                                </span>
                              </button>
                            </td>
                            {isAdmin && <td>{find(b.partnerId)?.name || short(b.partnerId)}</td>}
                            <td>{b.jdId ? find(b.jdId)?.name || short(b.jdId) : '—'}</td>
                            <td>{badge(b.status)}</td>
                            <td>{date(b.updatedAt)}</td>
                            <td>
                              <button
                                type="button"
                                aria-label="Edit lock"
                                className="icon-button"
                                onClick={() => open('blocks', b)}
                              >
                                <ChevronRight size={18} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="quiet">
                    <strong>No candidate locks yet</strong>
                    <p>Partner candidate locks will appear here as soon as a candidate is blocked.</p>
                  </div>
                )}
                </section>
              )}

              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      {records('jds').length
                        ? 'Recent job descriptions'
                        : 'Your workspace starts here'}
                    </h2>
                    <p>
                      {records('jds').length
                        ? 'The latest requirements.'
                        : 'A simple path from a requirement to your next hire.'}
                    </p>
                  </div>
                  <button className="text-button" onClick={() => navigate('jds')}>
                    View all JDs
                    <ArrowUpRight size={16} />
                  </button>
                </div>
                {records('jds').length ? (
                  <div className="jd-grid">
                    {records('jds')
                      .slice(0, 3)
                      .map((r) => (
                        <button
                          className="jd-card"
                          key={r.id}
                          onClick={() => open('jds', r)}
                        >
                          <div>
                            {badge(r.status)}
                            <small>{r.workMode || ''}</small>
                          </div>
                          <h3>{r.name}</h3>
                          <p>
                            {find(r.partnerId)?.name} ·{' '}
                            {r.employmentType || 'Full-time'} ·{' '}
                            {formatMonthlySalary(r) || r.location || 'Details inside'}
                          </p>
                          <span>
                            {data.applications.filter((a) => a.jdId === r.id).length}{' '}
                            linked candidates
                          </span>
                        </button>
                      ))}
                  </div>
                ) : (
                  <div className="start-grid">
                    {[
                      ...(isAdmin
                        ? [
                            {
                              kind: 'partners',
                              icon: Building2,
                              title: 'Add a partner',
                              text: 'Save the company and your point of contact.',
                            },
                          ]
                        : []),
                      {
                        kind: 'jds',
                        icon: ClipboardList,
                        title: 'Paste a job description',
                        text: 'Add employment type, contract terms, hours & monthly salary.',
                      },
                      {
                        kind: 'candidates',
                        icon: ContactRound,
                        title: 'Review & lock candidates',
                        text: 'View resumes and block candidates for your roles.',
                      },
                    ].map((s) => (
                      <button
                        className="start-card"
                        key={s.kind}
                        onClick={() =>
                          s.kind === 'candidates' && isPartner
                            ? navigate('candidates')
                            : open(s.kind)
                        }
                      >
                        <span className="square-icon">
                          <s.icon size={22} />
                        </span>
                        <h3>{s.title}</h3>
                        <p>{s.text}</p>
                        <span className="start-action">
                          Get started <Plus size={15} />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
              <div className="footer-note">
                <span className="live-dot" /> A little more organised. A lot more
                possible.<span>VCS · People Hub</span>
              </div>
            </>
          ) : (
            <section className="panel records-panel">
              <div className="toolbar">
                <div className="search">
                  <Search size={18} />
                  <input
                    aria-label="Search records"
                    placeholder={
                      'Search ' +
                      config[view].label.toLowerCase() +
                      ', IDs, skills…'
                    }
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option>All</option>
                  {config[view].statuses.map((s: string) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                {view === 'candidates' && (
                  <select
                    aria-label="Filter by monthly salary range"
                    value={salaryFilter}
                    onChange={(e) => setSalaryFilter(e.target.value)}
                  >
                    <option value="All">All salaries (/mo)</option>
                    <option value="0-50000">Up to ₹50,000/mo</option>
                    <option value="50000-100000">₹50,000 – ₹1,00,000/mo</option>
                    <option value="100000-200000">₹1,00,000 – ₹2,00,000/mo</option>
                    <option value="200000+">Above ₹2,00,000/mo</option>
                  </select>
                )}
                <button
                  className="secondary"
                  onClick={exportCsv}
                  disabled={!visible.length}
                >
                  <Download size={16} />
                  Export CSV
                </button>
              </div>
              <div className="list-caption">
                {visible.length} {config[view].label.toLowerCase()}
                <span>Click a record to view or edit details</span>
              </div>
              {visible.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>
                          {view === 'jds'
                            ? 'Job description'
                            : view === 'applications'
                              ? 'Candidate'
                              : 'Name'}
                        </th>
                        <th>
                          {view === 'employees'
                            ? isAdmin
                              ? 'Partners & Dept'
                              : 'Department'
                            : view === 'jds'
                              ? 'Terms & salary'
                              : view === 'applications'
                                ? 'Job description'
                                : view === 'partners'
                                  ? 'Contact person'
                                  : 'Resume & expected salary'}
                        </th>
                        <th>
                          {view === 'applications'
                            ? 'Follow-up'
                            : view === 'jds'
                              ? 'Location & hours'
                              : view === 'candidates'
                                ? isAdmin
                                  ? 'Partner locks'
                                  : 'Your lock'
                                : 'Contact'}
                        </th>
                        <th>Status</th>
                        <th>
                          {view === 'candidates'
                            ? isAdmin
                              ? 'Downloads'
                              : 'Action'
                            : 'Updated'}
                        </th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((r) => {
                        const candBlocks =
                          view === 'candidates' ? blocksForCandidate(r.id) : [];
                        const myBlock =
                          view === 'candidates' ? myBlockForCandidate(r.id) : null;
                        return (
                          <tr key={r.id}>
                            <td>
                              <button
                                className="record-name"
                                onClick={() => open(view, r)}
                              >
                                <span className="avatar">
                                  {initials(
                                    view === 'applications'
                                      ? find(r.candidateId)?.name || '?'
                                      : r.name,
                                  )}
                                </span>
                                <span>
                                  <strong>
                                    {view === 'applications'
                                      ? find(r.candidateId)?.name
                                      : r.name}
                                  </strong>
                                  {view !== 'jds' && (
                                    <small title={r.id}>{short(r.id)}…</small>
                                  )}
                                </span>
                              </button>
                            </td>
                            <td>
                              {view === 'employees' ? (
                                <>
                                  {isAdmin && Array.isArray(r.partnerIds) && r.partnerIds.length
                                    ? r.partnerIds
                                        .map((pid: string) => find(pid)?.name || short(pid))
                                        .join(', ')
                                    : r.department || '—'}
                                  <small>{r.designation || r.department}</small>
                                </>
                              ) : view === 'jds' ? (
                                <>
                                  {r.employmentType || 'Full-time'}
                                  {r.contractDuration ? ` · ${r.contractDuration}` : ''}
                                  <small>{formatMonthlySalary(r) || find(r.partnerId)?.name || '—'}</small>
                                </>
                              ) : view === 'applications' ? (
                                (() => {
                                  const appCand = find(r.candidateId);
                                  return (
                                    <>
                                      {find(r.jdId)?.name}
                                      <small>{find(find(r.jdId)?.partnerId)?.name}</small>
                                      {appCand?.resume && (
                                        <small style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                                          <button
                                            type="button"
                                            className="text-button"
                                            style={{ padding: 0, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                            onClick={() =>
                                              setPreviewResume({
                                                id: appCand.id,
                                                filename: appCand.resume.filename,
                                                updatedAt: appCand.resume.updatedAt,
                                              })
                                            }
                                          >
                                            <Eye size={14} />
                                            View resume
                                          </button>
                                          {(isAdmin || isHr || isPartner) && (
                                            <a
                                              href={'/api/resume?id=' + encodeURIComponent(appCand.id)}
                                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'underline' }}
                                            >
                                              <Download size={14} />
                                              Download
                                            </a>
                                          )}
                                        </small>
                                      )}
                                    </>
                                  );
                                })()
                              ) : view === 'partners' ? (
                                r.contactPerson || '—'
                              ) : (
                                <>
                                  {formatExpectedMonthly(r.expectedCtc) || 'Expected salary: —'}
                                  {isImmediateJoiner(r) && (
                                    <span style={{ marginLeft: '6px' }}>{badge('Immediate joiner', 'Active')}</span>
                                  )}
                                  <small style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    {r.resume ? (
                                      <>
                                        <button
                                          type="button"
                                          className="text-button"
                                          style={{ padding: 0, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                          onClick={() =>
                                            setPreviewResume({
                                              id: r.id,
                                              filename: r.resume.filename,
                                              updatedAt: r.resume.updatedAt,
                                            })
                                          }
                                        >
                                          <Eye size={14} />
                                          Preview: {r.resume.filename}
                                        </button>
                                        {(isAdmin || isHr || isPartner) && (
                                          <a
                                            href={'/api/resume?id=' + encodeURIComponent(r.id)}
                                            aria-label={'Download ' + r.resume.filename}
                                            title="Download resume"
                                            style={{ display: 'inline-flex', alignItems: 'center' }}
                                          >
                                            <Download size={14} />
                                          </a>
                                        )}
                                      </>
                                    ) : r.resumeUrl && /^https?:\/\//.test(r.resumeUrl) ? (
                                      <a
                                        href={r.resumeUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'underline' }}
                                      >
                                        <Eye size={14} />
                                        View resume link
                                      </a>
                                    ) : (
                                      'No resume attached'
                                    )}
                                    {isAdmin && r.ownerName ? ` · Owner: ${r.ownerName}` : ''}
                                  </small>
                                </>
                              )}
                            </td>
                            <td>
                              {view === 'applications' ? (
                                date(r.followUpDate)
                              ) : view === 'jds' ? (
                                <>
                                  {r.location || r.workMode || '—'}
                                  <small>{r.workingHours || r.workMode}</small>
                                </>
                              ) : view === 'candidates' ? (
                                isAdmin ? (
                                  candBlocks.length ? (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                      {candBlocks.map((b) => (
                                        <span key={b.id} title={b.notes || b.status}>
                                          {badge(
                                            `${find(b.partnerId)?.name || 'Partner'}: ${b.status}`,
                                            b.status,
                                          )}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <small>No locks</small>
                                  )
                                ) : myBlock ? (
                                  badge(myBlock.status)
                                ) : (
                                  <small>Not locked</small>
                                )
                              ) : (
                                <>
                                  {r.email || '—'}
                                  <small>{r.phone}</small>
                                </>
                              )}
                            </td>
                            <td>{badge(r.status)}</td>
                            <td>
                              {view === 'candidates' ? (
                                isAdmin ? (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    {r.resume && (
                                      <>
                                        <button
                                          type="button"
                                          className="secondary"
                                          style={{ padding: '4px 8px', fontSize: '12px' }}
                                          onClick={() =>
                                            setPreviewResume({
                                              id: r.id,
                                              filename: r.resume.filename,
                                              updatedAt: r.resume.updatedAt,
                                            })
                                          }
                                        >
                                          <Eye size={14} />
                                          View
                                        </button>
                                        <button
                                          type="button"
                                          className="secondary"
                                          style={{ padding: '4px 8px', fontSize: '12px' }}
                                          title="View download & preview activity"
                                          onClick={() => setActivityCandidate(r)}
                                        >
                                          <Download size={14} />
                                          {r.resume.downloadCount ?? 0}
                                        </button>
                                      </>
                                    )}
                                    {!r.resume && <small>—</small>}
                                  </div>
                                ) : isHr ? (
                                  r.resume ? (
                                    <button
                                      type="button"
                                      className="secondary"
                                      style={{ padding: '4px 8px', fontSize: '12px' }}
                                      onClick={() =>
                                        setPreviewResume({
                                          id: r.id,
                                          filename: r.resume.filename,
                                        })
                                      }
                                    >
                                      <Eye size={14} />
                                      View
                                    </button>
                                  ) : (
                                    <small>—</small>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    className="secondary"
                                    style={{ padding: '6px 10px', fontSize: '12px' }}
                                    onClick={() =>
                                      open(
                                        'blocks',
                                        myBlock || undefined,
                                        myBlock
                                          ? {}
                                          : { candidateId: r.id, status: 'Blocked' },
                                      )
                                    }
                                  >
                                    <Lock size={14} />
                                    {myBlock ? 'Update lock' : 'Block'}
                                  </button>
                                )
                              ) : (
                                date(r.updatedAt)
                              )}
                            </td>
                            <td>
                              <button
                                aria-label={'Edit ' + (r.name || 'record')}
                                className="icon-button"
                                onClick={() => open(view, r)}
                              >
                                <ChevronRight size={18} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty">
                  <span className="round-icon">
                    <Search size={28} />
                  </span>
                  <h2>
                    {query || filter !== 'All'
                      ? 'No matching records'
                      : 'A fresh start for your ' + config[view].label.toLowerCase()}
                  </h2>
                  <p>
                    {query || filter !== 'All'
                      ? 'Try another search or status filter.'
                      : 'No records found yet.'}
                  </p>
                  {canCreateInView(view) && (
                    <button className="primary" onClick={() => open(view)}>
                      <Plus size={17} />
                      {view === 'applications'
                        ? 'Link candidate'
                        : 'Add ' + config[view].single}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
        </div>
      )}

      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setModal(null);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">{config[modal.kind].label}</div>
                <h2 id="dialog-title">
                  {modal.id
                    ? readOnlyModal
                      ? 'View ' + config[modal.kind].single
                      : 'View & edit ' + config[modal.kind].single
                    : modal.kind === 'applications'
                      ? 'Link candidate to a JD'
                      : modal.kind === 'blocks'
                        ? 'Lock candidate'
                        : 'New ' + config[modal.kind].single}
                </h2>
              </div>
              <button
                className="icon-button"
                aria-label="Close dialog"
                disabled={saving}
                onClick={() => setModal(null)}
              >
                <X size={22} />
              </button>
            </div>

            <div className="id-note">
              {modal.id ? (
                <>
                  <span>UNIQUE ID</span>
                  <code>{modal.id}</code>
                  {isAdmin && modal.kind === 'candidates' && form.ownerName && (
                    <span style={{ marginLeft: 'auto' }}>
                      OWNER: <strong>{form.ownerName}</strong>
                      {form.ownerEmail ? ` (${form.ownerEmail})` : ''}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <Link2 size={16} />A unique ID is assigned automatically when you save.
                </>
              )}
            </div>

            <form onSubmit={save}>
              <div className="form-grid">
                {modal.kind === 'blocks' ? (
                  <>
                    {field(
                      'candidateId',
                      'Candidate',
                      'select',
                      choices('candidates'),
                      true,
                    )}
                    {isAdmin &&
                      field('partnerId', 'Partner', 'select', choices('partners'), true)}
                    {field(
                      'status',
                      'Lock status',
                      'select',
                      blockStatuses.map((s) => ({ value: s, label: s })),
                      true,
                    )}
                    {field('jdId', 'Linked JD (optional)', 'select', choices('jds'))}
                    {field('notes', 'Lock notes', 'textarea')}
                  </>
                ) : modal.kind === 'applications' ? (
                  <>
                    {field(
                      'candidateId',
                      'Candidate',
                      'select',
                      choices('candidates'),
                      true,
                    )}
                    {field('jdId', 'Job description', 'select', choices('jds'), true)}
                    {field(
                      'status',
                      'Hiring stage',
                      'select',
                      stages.map((s) => ({ value: s, label: s })),
                      true,
                    )}
                    {field(
                      'interviewDate',
                      'Interview date & time (IST)',
                      'datetime-local',
                    )}
                    {field('followUpDate', 'Follow-up date', 'date')}
                    {(() => {
                      const appCand = form.candidateId ? find(form.candidateId) : null;
                      if (!appCand?.resume) return null;
                      return (
                        <div className="field full resume-upload">
                          <span>Candidate resume</span>
                          <div className="resume-current">
                            <div>
                              <strong>{appCand.resume.filename}</strong>
                              <small>
                                {(appCand.resume.originalSize / 1024).toFixed(1)} KB
                              </small>
                            </div>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() =>
                                  setPreviewResume({
                                    id: appCand.id,
                                    filename: appCand.resume.filename,
                                    updatedAt: appCand.resume.updatedAt,
                                  })
                                }
                              >
                                <Eye size={16} />
                                View resume
                              </button>
                              {(isAdmin || isHr || isPartner) && (
                                <a
                                  className="secondary"
                                  href={'/api/resume?id=' + encodeURIComponent(appCand.id)}
                                >
                                  <Download size={16} />
                                  Download resume
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                    {field('notes', 'Application notes', 'textarea')}
                  </>
                ) : (
                  <>
                    {field(
                      'name',
                      modal.kind === 'jds'
                        ? 'Job title'
                        : modal.kind === 'partners'
                          ? 'Partner / company name'
                          : 'Full name',
                      'text',
                      undefined,
                      true,
                    )}
                    {field(
                      'status',
                      'Status',
                      'select',
                      config[modal.kind].statuses.map((s: string) => ({
                        value: s,
                        label: s,
                      })),
                      true,
                    )}
                    {modal.kind === 'partners' &&
                      field('contactPerson', 'Contact person')}
                    {modal.kind !== 'jds' && (
                      <>
                        {field('email', modal.kind === 'partners' ? 'Partner login email' : 'Email', 'email')}{modal.kind === 'partners' && <p className="form-hint full">Use the email this partner signs in to VCS with. Enable People Hub access in the VCS portal. Partners can only see their own JDs and candidates submitted to them.</p>}
                        {field('phone', 'Phone', 'tel')}
                      </>
                    )}
                    {field('location', 'Location')}

                    {modal.kind === 'employees' && (
                      <>
                        {field('designation', 'Designation')}
                        {field('department', 'Department')}
                        {field('joiningDate', 'Joining date', 'date')}
                        {field('manager', 'Reporting manager')}
                        {field(
                          'employmentType',
                          'Employment type',
                          'select',
                          ['Full-time', 'Part-time', 'Contract', 'Intern'].map((s) => ({
                            value: s,
                            label: s,
                          })),
                        )}
                        {isAdmin && (
                          <div className="field full">
                            <span>Associated partners (one employee can link to multiple)</span>
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: '10px',
                                marginTop: '6px',
                              }}
                            >
                              {records('partners').length ? (
                                records('partners').map((p) => {
                                  const checked =
                                    Array.isArray(form.partnerIds) &&
                                    form.partnerIds.includes(p.id);
                                  return (
                                    <label
                                      key={p.id}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '6px 10px',
                                        border: '1px solid currentColor',
                                        borderRadius: '8px',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          const current = Array.isArray(form.partnerIds)
                                            ? form.partnerIds
                                            : [];
                                          const next = e.target.checked
                                            ? [...current, p.id]
                                            : current.filter((x: string) => x !== p.id);
                                          setForm({ ...form, partnerIds: next });
                                        }}
                                      />
                                      <span>{p.name}</span>
                                    </label>
                                  );
                                })
                              ) : (
                                <small>No partners created yet.</small>
                              )}
                            </div>
                          </div>
                        )}
                      </>
                    )}

                    {modal.kind === 'candidates' && (
                      <>
                        {field('skills', 'Skills (comma separated)')}
                        {field('experience', 'Experience (years)', 'number')}
                        {field('currentCtc', 'Current CTC (e.g. ₹8 LPA)')}
                        {field('expectedCtc', 'Expected CTC (e.g. ₹10 LPA)')}
                        {field('noticePeriod', 'Notice period')}
                        {field('source', 'Source / referred by')}
                        <div className="field full resume-upload">
                          <span>Resume attachment</span>
                          <p>
                            PDF, DOC or DOCX · Up to 3 MB. Lossless storage compression
                            preserves the original file.
                          </p>
                          {form.resume && (
                            <div className="resume-current">
                              <div>
                                <strong>{form.resume.filename}</strong>
                                <small>
                                  {(form.resume.originalSize / 1024).toFixed(1)} KB original
                                  · {(form.resume.storedSize / 1024).toFixed(1)} KB stored
                                  {isAdmin
                                    ? ` · ${form.resume.downloadCount ?? 0} downloads`
                                    : ''}
                                </small>
                              </div>
                              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={() =>
                                    setPreviewResume({
                                      id: modal.id,
                                      filename: form.resume.filename,
                                      updatedAt: form.resume.updatedAt,
                                    })
                                  }
                                >
                                  <Eye size={16} />
                                  Preview resume
                                </button>
                                {(isAdmin || isHr || isPartner) && (
                                  <a
                                    className="secondary"
                                    href={'/api/resume?id=' + encodeURIComponent(modal.id)}
                                  >
                                    <Download size={16} />
                                    Download resume
                                  </a>
                                )}
                              </div>
                            </div>
                          )}
                          {!form.resume &&
                            form.resumeUrl &&
                            /^https?:\/\//.test(form.resumeUrl) && (
                              <a
                                className="text-button"
                                href={form.resumeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Open existing resume link
                              </a>
                            )}
                          {(isAdmin || isHr) && (
                            <>
                              <label className="file-picker">
                                {form.resume ? 'Replace resume' : 'Attach resume'}
                                <input
                                  aria-label={
                                    form.resume ? 'Replace resume' : 'Attach resume'
                                  }
                                  type="file"
                                  accept=".pdf,.doc,.docx"
                                  disabled={saving}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] || null;
                                    if (
                                      f &&
                                      (f.size > MAX_RESUME_BYTES ||
                                        !f.size ||
                                        !/\.(pdf|docx?)$/i.test(f.name))
                                    ) {
                                      setError(
                                        'Choose a non-empty PDF, DOC or DOCX file up to 3 MB.',
                                      );
                                      e.target.value = '';
                                      setResumeFile(null);
                                      return;
                                    }
                                    setError('');
                                    setResumeFile(f);
                                  }}
                                />
                              </label>
                              {resumeFile && (
                                <div className="file-selected">
                                  <Check size={16} />
                                  <span>
                                    {resumeFile.name} ·{' '}
                                    {(resumeFile.size / 1024).toFixed(1)} KB
                                  </span>
                                  <button
                                    type="button"
                                    className="text-button"
                                    onClick={() => {
                                      setResumeFile(null);
                                      const input =
                                        document.querySelector<HTMLInputElement>(
                                          '.file-picker input',
                                        );
                                      if (input) input.value = '';
                                    }}
                                  >
                                    Remove selection
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </>
                    )}

                    {modal.kind === 'partners' && field('website', 'Website')}

                    {modal.kind === 'jds' && (
                      <>
                        <p className="form-hint full">Open JDs appear on the public VCS careers page. Keep private information in Internal notes. Closed and on-hold JDs are not listed.</p>
                        {isPartner && <p className="form-hint full">Partner: <strong>{find(partnerId || '')?.name || 'Your partner account'}</strong>. This JD is automatically assigned to your organisation.</p>}
                        {isAdmin &&
                          field(
                            'partnerId',
                            'Partner',
                            'select',
                            choices('partners'),
                            true,
                          )}
                        {isAdmin && !records('partners').length && (
                          <p className="form-hint full">
                            Add a partner from the Partners page before saving a JD.
                          </p>
                        )}
                        {field('partnerReference', 'Partner’s JD reference')}
                        {field(
                          'employmentType',
                          'Employment type',
                          'select',
                          jdEmploymentTypes.map((s) => ({ value: s, label: s })),
                          true,
                        )}
                        {field(
                          'contractDuration',
                          'Contract duration (e.g. 6 months)',
                        )}
                        {field(
                          'contractExtendable',
                          'Can contract be extended?',
                          'select',
                          contractExtendOptions.map((s) => ({ value: s, label: s })),
                        )}
                        {field('workingHours', 'Working hours (e.g. 9:30 AM – 6:30 PM)')}
                        {field(
                          'salaryType',
                          'Offered salary / month',
                          'select',
                          salaryTypes.map((s) => ({ value: s, label: s })),
                        )}
                        {field(
                          'salaryMin',
                          form.salaryType === 'Range'
                            ? 'Min monthly salary (INR)'
                            : 'Fixed monthly salary (INR)',
                          'number',
                        )}
                        {form.salaryType === 'Range' &&
                          field('salaryMax', 'Max monthly salary (INR)', 'number')}
                        {field(
                          'workMode',
                          'Work mode',
                          'select',
                          ['On-site', 'Hybrid', 'Remote'].map((s) => ({
                            value: s,
                            label: s,
                          })),
                        )}
                        {field('experience', 'Experience required (years)')}
                        {field('skills', 'Required skills')}
                        {field('openings', 'Number of openings', 'number')}
                        {field(
                          'priority',
                          'Priority',
                          'select',
                          ['Normal', 'High', 'Urgent'].map((s) => ({
                            value: s,
                            label: s,
                          })),
                        )}
                        {field('deadline', 'Target closing date', 'date')}
                        {field(
                          'description',
                          'Job description — paste the complete JD',
                          'textarea',
                          undefined,
                          true,
                        )}
                      </>
                    )}
                    {field('notes', 'Internal notes', 'textarea')}
                  </>
                )}
              </div>

              {error && (
                <div className="error" role="alert">
                  {error}
                </div>
              )}

              {modal.id && modal.kind === 'candidates' && !isHr && (
                <div className="linked-section">
                  <div className="panel-heading">
                    <h3>{isAdmin ? 'Partner locks' : 'Your candidate lock'}</h3>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        const existing = isPartner ? myBlockForCandidate(modal.id) : null;
                        open(
                          'blocks',
                          existing || undefined,
                          existing ? {} : { candidateId: modal.id, status: 'Blocked' },
                        );
                      }}
                    >
                      <Lock size={15} />
                      {isPartner && myBlockForCandidate(modal.id)
                        ? 'Update lock'
                        : 'Block candidate'}
                    </button>
                  </div>
                  {blocksForCandidate(modal.id).length ? (
                    blocksForCandidate(modal.id).map((b) => (
                      <button
                        type="button"
                        key={b.id}
                        className="linked-row"
                        onClick={() => open('blocks', b)}
                      >
                        <span>
                          {find(b.partnerId)?.name || 'Partner'}
                          {b.jdId ? ` · ${find(b.jdId)?.name || short(b.jdId)}` : ''}
                        </span>
                        {badge(b.status)}
                        <ChevronRight size={16} />
                      </button>
                    ))
                  ) : (
                    <p className="form-hint">No partner locks on this candidate yet.</p>
                  )}
                </div>
              )}

              {modal.id && ['candidates', 'jds'].includes(modal.kind) && (
                <div className="linked-section">
                  <div className="panel-heading">
                    <h3>Linked applications</h3>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() =>
                        open(
                          'applications',
                          undefined,
                          modal.kind === 'candidates'
                            ? { candidateId: modal.id }
                            : { jdId: modal.id },
                        )
                      }
                    >
                      <Plus size={16} />
                      Link {modal.kind === 'candidates' ? 'JD' : 'candidate'}
                    </button>
                  </div>
                  {data.applications
                    .filter((a) =>
                      modal.kind === 'candidates'
                        ? a.candidateId === modal.id
                        : a.jdId === modal.id,
                    )
                    .map((a) => (
                      <button
                        type="button"
                        key={a.id}
                        className="linked-row"
                        onClick={() => open('applications', a)}
                      >
                        <span>
                          {find(
                            modal.kind === 'candidates' ? a.jdId : a.candidateId,
                          )?.name}
                        </span>
                        {badge(a.status)}
                        <ChevronRight size={16} />
                      </button>
                    ))}
                </div>
              )}

              <div className="form-actions">
                {modal.kind === 'blocks' && modal.id && (
                  <button
                    type="button"
                    className="secondary"
                    style={{ marginRight: 'auto' }}
                    disabled={saving}
                    onClick={releaseBlock}
                  >
                    Release block
                  </button>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={() => setModal(null)}
                >
                  {readOnlyModal ? 'Close' : 'Cancel'}
                </button>
                {!readOnlyModal && (
                  <button className="primary" disabled={saving}>
                    {saving
                      ? 'Saving…'
                      : modal.id
                        ? 'Save changes'
                        : 'Create ' + config[modal.kind].single}
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
      )}

      {previewResume && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 120 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPreviewResume(null);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="resume-preview-title"
            style={{ maxWidth: '920px', width: '95vw' }}
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">RESUME PREVIEW</div>
                <h2 id="resume-preview-title">{previewResume.filename}</h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <a
                  className="secondary"
                  href={'/api/resume?id=' + encodeURIComponent(previewResume.id)}
                >
                  <Download size={16} />
                  Download
                </a>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Close preview"
                  onClick={() => setPreviewResume(null)}
                >
                  <X size={22} />
                </button>
              </div>
            </div>
            <div style={{ padding: '0 24px 24px' }}>
              {/\.pdf$/i.test(previewResume.filename) ? (
                previewLoading ? (
                  <div className="loading">Loading resume preview…</div>
                ) : previewError ? (
                  <div className="error" role="alert">
                    {previewError}
                  </div>
                ) : previewUrl ? (
                  <iframe
                    title={previewResume.filename}
                    src={previewUrl + '#toolbar=0&navpanes=0'}
                    style={{
                      width: '100%',
                      height: '72vh',
                      border: '1px solid #e0e7e2',
                      borderRadius: '8px',
                      background: '#f8faf9',
                    }}
                  />
                ) : null
              ) : (
                <div className="quiet" style={{ padding: '32px' }}>
                  <strong>Inline preview is supported for PDF files</strong>
                  <p>
                    This resume is a Word document ({previewResume.filename}). Use Download below to open it locally.
                  </p>
                  <a
                    className="primary"
                    style={{ marginTop: '12px' }}
                    href={'/api/resume?id=' + encodeURIComponent(previewResume.id)}
                  >
                    <Download size={16} />
                    Download resume
                  </a>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {activityCandidate && activityCandidate.resume && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 120 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setActivityCandidate(null);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="resume-activity-title"
            style={{ maxWidth: '640px', width: '95vw' }}
          >
            <div className="modal-heading">
              <div>
                <div className="eyebrow">RESUME ACTIVITY</div>
                <h2 id="resume-activity-title">
                  {activityCandidate.name} · {activityCandidate.resume.filename}
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close activity"
                onClick={() => setActivityCandidate(null)}
              >
                <X size={22} />
              </button>
            </div>
            <div style={{ padding: '0 24px 24px' }}>
              <div style={{ display: 'flex', gap: '12px', marginBottom: '16px', flexWrap: 'wrap' }}>
                <span className="badge blue">
                  Downloads: {activityCandidate.resume.downloadCount ?? 0}
                </span>
                <span className="badge green">
                  Views: {activityCandidate.resume.viewCount ?? 0}
                </span>
              </div>
              {(() => {
                const logs = (activityCandidate.resume.activityLogs || []) as Row[];
                const downloads = logs.filter((l) => l.action !== 'view');
                const views = logs.filter((l) => l.action === 'view');
                return (
                  <div style={{ display: 'grid', gap: '16px' }}>
                    <div>
                      <h3 style={{ margin: '0 0 8px', fontSize: '14px' }}>
                        Downloaded by ({downloads.length})
                      </h3>
                      {downloads.length ? (
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>User</th>
                                <th>Role</th>
                                <th>Date</th>
                              </tr>
                            </thead>
                            <tbody>
                              {downloads.map((l, idx) => (
                                <tr key={'dl-' + idx}>
                                  <td>{l.userEmail || '—'}</td>
                                  <td>{l.userRole || '—'}</td>
                                  <td>{date(l.downloadedAt)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <small>No downloads recorded yet.</small>
                      )}
                    </div>
                    <div>
                      <h3 style={{ margin: '0 0 8px', fontSize: '14px' }}>
                        Viewed by ({views.length})
                      </h3>
                      {views.length ? (
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>User</th>
                                <th>Role</th>
                                <th>Date</th>
                              </tr>
                            </thead>
                            <tbody>
                              {views.map((l, idx) => (
                                <tr key={'vw-' + idx}>
                                  <td>{l.userEmail || '—'}</td>
                                  <td>{l.userRole || '—'}</td>
                                  <td>{date(l.downloadedAt)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <small>No views recorded yet.</small>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
