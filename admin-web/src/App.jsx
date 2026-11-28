import { useEffect, useState, useRef } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import {
  Activity, AlertTriangle, Bell, Building2, Check,
  ChevronDown, CircleDashed, Clock3, CreditCard, FileText, Headset, LayoutDashboard,
  LockKeyhole, LogOut, Package, RefreshCw, Search, Send, ShieldCheck, ShoppingBag,
  SlidersHorizontal, UserCog, Users, X, ArrowUpRight,
} from 'lucide-react'
import { apiRequest, queryString } from './api'
import { auth, firebaseConfigured } from './firebase'
import './App.css'

const previewMode = import.meta.env.VITE_PREVIEW_AUTH === 'true'
const previewUser = previewMode ? {
  uid: 'local-preview',
  email: 'aperçu@goon.local',
  displayName: 'Compte aperçu',
  getIdToken: () => Promise.reject(new Error('Mode aperçu: aucune authentification active')),
} : null

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, available: true },
  { id: 'businesses', label: 'Businesses', icon: Building2, available: true },
  { id: 'payments', label: 'Payments', icon: CreditCard, available: true },
  { id: 'catalog', label: 'Catalog', icon: Package, available: true },
  { id: 'support', label: 'Support', icon: Headset, available: true },
  { id: 'audit', label: 'Audit log', icon: FileText, available: true },
  { id: 'users', label: 'User accounts', icon: Users, available: false },
  { id: 'orders', label: 'Orders', icon: ShoppingBag, available: false },
  { id: 'subscriptions', label: 'Subscriptions', icon: Activity, available: false },
  { id: 'moderation', label: 'Moderation', icon: ShieldCheck, available: false },
  { id: 'admins', label: 'Admin team', icon: UserCog, available: true },
]

const unavailableDetails = {
  users: ['User accounts', 'The current API exposes only a total user count, not a user management list or suspension actions.'],
  orders: ['Orders', 'No platform order management or refund API is available in the current backend.'],
  subscriptions: ['Subscriptions', 'No admin API is available to view, change or cancel company subscriptions.'],
  moderation: ['Moderation', 'Users can create reports, but no admin moderation queue is available yet.'],
}

function App() {
  const [user, setUser] = useState(previewMode ? previewUser : null)
  const [authReady, setAuthReady] = useState(previewMode || !firebaseConfigured)
  const [access, setAccess] = useState(previewMode ? 'allowed' : firebaseConfigured ? 'checking' : 'signed-out')
  const [accessError, setAccessError] = useState('')
  const [section, setSection] = useState('overview')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (previewMode || !auth) return undefined
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser)
      setAuthReady(true)
      setAccess(nextUser ? 'checking' : 'signed-out')
      setAccessError('')
    })
  }, [])

  useEffect(() => {
    if (previewMode) return undefined
    if (!user || !auth) return undefined
    let active = true
    user.getIdToken().then((token) => apiRequest('/admin/access', { token }))
      .then((result) => {
        if (!active) return
        setAccess(result.isSuperAdmin ? 'allowed' : 'denied')
      })
      .catch((error) => {
        if (!active) return
        setAccess('error')
        setAccessError(error.message)
      })
    return () => { active = false }
  }, [user])

  async function handleLogin(event) {
    event.preventDefault()
    if (!auth) return
    setBusy(true)
    setLoginError('')
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch (error) {
      setLoginError(error.code === 'auth/invalid-credential' ? 'Invalid email address or password.' : error.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    if (auth) await signOut(auth)
    setSection('overview')
  }

  if (!authReady || access === 'checking') return <Splash label="Verifying secure access" />
  if (!firebaseConfigured) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} onSubmit={handleLogin} error="Configure the Firebase variables in admin-web/.env.local to enable sign-in." busy={busy} />
  if (!user) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} onSubmit={handleLogin} error={loginError} busy={busy} />
  if (access === 'checking') return <Splash label="Verifying secure access" />
  if (access !== 'allowed') return <AccessDenied message={accessError} onLogout={handleLogout} />

  return (
    <div className="console-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" onClick={() => setSection('overview')}>
          <span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span>
          <span className="brand-copy"><strong>goon</strong><small>CONTROL ROOM</small></span>
        </a>
        <div className="workspace-switch"><span className="workspace-dot" /><span><b>GoOn Platform</b><small>Production operations</small></span><ChevronDown size={15} /></div>
        <div className="nav-caption">PLATFORM</div>
        <nav className="main-nav" aria-label="Primary navigation">
          {navigation.map((item) => {
            const Icon = item.icon
            return <button key={item.id} className={`nav-item ${section === item.id ? 'active' : ''} ${!item.available ? 'locked' : ''}`} onClick={() => setSection(item.id)}>
              <Icon size={17} strokeWidth={1.8} /><span>{item.label}</span>{!item.available && <span className="nav-soon">API</span>}
            </button>
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="secure-note"><LockKeyhole size={15} /><span>Server-side access verified</span></div>
          <button className="profile-row" onClick={handleLogout} title="Sign out">
            <span className="avatar">{(user.displayName || user.email || 'A').slice(0, 1).toUpperCase()}</span>
            <span className="profile-copy"><b>{user.displayName || 'Administrator'}</b><small>{user.email}</small></span>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>GoOn</span><span className="crumb-slash">/</span><b>{navigation.find((item) => item.id === section)?.label}</b></div>
          <div className="topbar-actions"><span className="live-indicator">{previewMode ? 'Preview mode' : <><i /> API connected</>}</span><button className="icon-button" title="Notifications" aria-label="Notifications"><Bell size={18} /><i className="notification-dot" /></button>
          <div className="top-avatar">{(user.displayName || user.email || 'A').slice(0, 1).toUpperCase()}</div></div>
        </header>
        <div className="page-content">
          {section === 'overview' && <OverviewPage tokenUser={user} />}
          {section === 'businesses' && <BusinessesPage tokenUser={user} />}
          {section === 'payments' && <PaymentsPage tokenUser={user} />}
          {section === 'catalog' && <CatalogPage tokenUser={user} />}
          {section === 'support' && <SupportPage tokenUser={user} />}
          {section === 'audit' && <AuditPage tokenUser={user} />}
          {section === 'admins' && <AdminsPage tokenUser={user} />}
          {unavailableDetails[section] && <UnavailablePage title={unavailableDetails[section][0]} description={unavailableDetails[section][1]} />}
        </div>
        <footer className="page-footer"><span>GoOn Operations</span><span>Platform administration · Restricted access</span></footer>
      </main>
    </div>
  )
}

function Splash({ label }) {
  return <main className="auth-screen"><div className="auth-brand"><span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span><span className="brand-copy"><strong>goon</strong><small>CONTROL ROOM</small></span></div><div className="auth-loading"><span className="spinner" />{label}</div></main>
}

function LoginScreen({ email, setEmail, password, setPassword, onSubmit, error, busy }) {
  return <main className="auth-screen"><div className="auth-orbit orbit-one" /><div className="auth-orbit orbit-two" />
    <div className="auth-brand"><span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span><span className="brand-copy"><strong>goon</strong><small>CONTROL ROOM</small></span></div>
    <section className="login-panel"><div className="login-kicker"><LockKeyhole size={15} /> SECURE SPACE</div><h1>Operations<br /><em>console.</em></h1><p className="login-lede">Access restricted to the GoOn administration team.</p>
      <form onSubmit={onSubmit} className="login-form"><label>Email address<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@goon.app" required /></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••••••" required /></label>
        {error && <div className="form-error"><AlertTriangle size={16} /><span>{error}</span></div>}
        <button className="primary-button login-submit" disabled={busy || !firebaseConfigured}>{busy ? 'Signing in…' : 'Sign in'}<ArrowUpRight size={17} /></button>
      </form><div className="login-foot"><ShieldCheck size={15} /> Firebase authentication · Server-side authorization</div>
    </section><div className="auth-bottom">GOON · OPERATIONS CONSOLE <span>v1.0</span></div>
  </main>
}

function AccessDenied({ message, onLogout }) {
  return <main className="auth-screen"><div className="auth-brand"><span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span><span className="brand-copy"><strong>goon</strong><small>CONTROL ROOM</small></span></div><section className="denied-panel"><div className="denied-icon"><ShieldCheck size={25} /></div><p className="login-kicker">ACCESS DENIED</p><h1>Unauthorized<br />account.</h1><p>{message || 'This account is authenticated, but it does not have GoOn Super Admin access.'}</p><button className="secondary-button" onClick={onLogout}><LogOut size={16} /> Sign out</button></section></main>
}

async function tokenFor(user) { return user.getIdToken() }

function useReload() {
  const [revision, setRevision] = useState(0)
  return [revision, () => setRevision((value) => value + 1)]
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}

function MetricCard({ label, value, note, icon: Icon, tone }) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={18} /></div><span className="metric-label">{label}</span><strong className="metric-value">{value ?? '—'}</strong><span className="metric-note">{note}</span></article>
}

function OverviewPage({ tokenUser }) {
  const [data, setData] = useState(null)
  const [events, setEvents] = useState([])
  const [support, setSupport] = useState(null)
  const [error, setError] = useState('')
  const [revision, reload] = useReload()
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => Promise.all([
      apiRequest('/admin/overview', { token }),
      apiRequest('/admin/audit-logs?page=1&limit=6', { token }),
      apiRequest('/admin/support/summary', { token }),
    ])).then(([overview, audit, supportResult]) => {
      if (!active) return
      setData(overview.data)
      setEvents(audit.data || [])
      setSupport(supportResult.data)
      setError('')
    }).catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])
  const totals = data?.totals || {}
  return <>
    <PageHeading eyebrow="PLATFORM MONITORING" title="Overview" description="GoOn operational indicators at a glance." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    {error && !previewMode && <ErrorBanner message={error} onRetry={reload} />}
    <div className="metrics-grid">
      <MetricCard label="Users" value={previewMode ? '—' : (loading ? '…' : number(totals.users))} note="Registered accounts" icon={Users} tone="mint" />
      <MetricCard label="Businesses" value={previewMode ? '—' : (loading ? '…' : number(totals.companies))} note="All categories" icon={Building2} tone="blue" />
      <MetricCard label="Appointments" value={previewMode ? '—' : (loading ? '…' : number(totals.appointments))} note="Platform total" icon={Clock3} tone="coral" />
      <MetricCard label="Customers" value={previewMode ? '—' : (loading ? '…' : number(totals.customers))} note="Registered by businesses" icon={ShoppingBag} tone="yellow" />
    </div>
    <div className="overview-grid">
      <section className="panel distribution-panel"><div className="panel-heading"><div><span className="eyebrow">DISTRIBUTION</span><h2>Businesses by activity</h2></div><span className="panel-meta">{data?.companiesByType?.length || 0} categories</span></div>
        {loading ? <LoadingLine /> : data?.companiesByType?.length ? <div className="distribution-list">{data.companiesByType.map((item, index) => {
          const max = Math.max(...data.companiesByType.map((entry) => entry.count), 1)
          return <div className="distribution-row" key={item.key}><span className="category-icon">{item.icon}</span><span className="distribution-name">{item.label}</span><span className="distribution-track"><i style={{ width: `${Math.max(3, (item.count / max) * 100)}%`, animationDelay: `${index * 70}ms` }} /></span><b>{number(item.count)}</b></div>
        })}</div> : <EmptyState title="No category data" text="Category data will appear here once businesses use it." />}
        <div className="distribution-foot"><span><i className="legend-dot" />Active categories</span><span>{previewMode ? '—' : number(totals.activeBusinessTypes)} active types · {previewMode ? '—' : number(totals.activeModules)} modules</span></div>
      </section>
      <section className="panel pulse-panel"><div className="panel-heading"><div><span className="eyebrow">SUPPORT QUEUE</span><h2>Requests to follow</h2></div><Headset size={18} className="subtle-icon" /></div>
        <div className="support-stat-main"><strong>{previewMode ? '—' : (loading ? '—' : number(support?.awaitingSupport))}</strong><span>waiting for the team</span></div>
        <div className="support-stat-row"><span><CircleDashed size={15} />New requests</span><b>{previewMode ? '—' : (loading ? '—' : number(support?.newTickets))}</b></div>
        <div className="support-stat-row"><span><Clock3 size={15} />Waiting for requester</span><b>{previewMode ? '—' : (loading ? '—' : number(support?.awaitingRequester))}</b></div>
        <div className="urgent-strip"><AlertTriangle size={15} /><span>Urgent priority</span><b>{previewMode ? '—' : (loading ? '—' : number(support?.urgent))}</b></div>
      </section>
    </div>
    <section className="panel activity-panel"><div className="panel-heading"><div><span className="eyebrow">TRACEABILITY</span><h2>Recent admin activity</h2></div><span className="panel-meta">Platform log</span></div>
      {loading ? <LoadingLine /> : events.length ? <div className="activity-list">{events.map((event) => <div className="activity-row" key={event._id}><span className="activity-symbol"><Activity size={15} /></span><span className="activity-copy"><b>{humanize(event.action)}</b><small>{event.actorId?.name || event.actorId?.email || 'Administrator'} · {event.entityType || 'platform'} {event.entityId ? `· ${String(event.entityId).slice(-8)}` : ''}</small></span><time>{relativeTime(event.createdAt)}</time></div>)}</div> : <EmptyState title="No activity recorded" text="Administrative actions will appear here." />}
    </section>
  </>
}

function BusinessesPage({ tokenUser }) {
  const [items, setItems] = useState([])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [pagination, setPagination] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, reload] = useReload()
  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/businesses${queryString({ q: query, page: 1, limit: 25 })}`, { token }))
      .then((result) => { if (active) { setItems(result.data || []); setPagination(result.pagination); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, query, revision])
  function submitSearch(event) { event.preventDefault(); setQuery(search.trim()) }
  return <>
    <PageHeading eyebrow="PARTNER NETWORK" title="Businesses" description="Search and review businesses registered on the platform." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{loading ? '—' : number(pagination?.total)}</strong> businesses</div><form className="search-form" onSubmit={submitSearch}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search for a business" /><button aria-label="Search"><ArrowUpRight size={15} /></button></form></div>
      {error && <ErrorBanner message={error} onRetry={reload} />}
      <div className="table-scroll"><table><thead><tr><th>BUSINESS</th><th>ACTIVITY</th><th>SETUP</th><th>VERIFICATION</th><th>CREATED</th></tr></thead><tbody>
        {items.map((company) => <tr key={company._id}><td><div className="entity-cell"><span className="entity-avatar">{(company.name || 'E').slice(0, 1).toUpperCase()}</span><span><b>{company.name || 'Sans nom'}</b><small>{company.ownerId?.name || 'Propriétaire non renseigné'}</small></span></div></td><td><span className="type-label">{company.businessTypeId || company.categoryId || 'Non définie'}</span></td><td><StatusTag value={company.setupStatus || 'incomplete'} /></td><td><span className={`verify-state ${company.isVerified ? 'verified' : ''}`}><i />{company.isVerified ? 'Vérifiée' : 'À vérifier'}</span></td><td className="date-cell">{shortDate(company.createdAt)}</td></tr>)}
        {!loading && !items.length && <tr><td colSpan="5"><EmptyState title="Aucune entreprise trouvée" text={query ? 'Modifie ta recherche et réessaie.' : 'Les inscriptions apparaîtront ici.'} /></td></tr>}
        {loading && <tr><td colSpan="5"><LoadingLine /></td></tr>}
      </tbody></table></div><div className="table-foot">Affichage de {items.length} sur {number(pagination?.total)} entreprises · Consultation seule</div>
    </section>
  </>
}

function PaymentsPage({ tokenUser }) {
  const [items, setItems] = useState([])
  const [totals, setTotals] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, reload] = useReload()
  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest('/admin/restaurant-payments?page=1&limit=50', { token }))
      .then((result) => { if (active) { setItems(result.data || []); setTotals(result.totalsByCurrency || []); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])
  return <>
    <PageHeading eyebrow="FINANCIAL FLOW" title="Restaurant payments" description="Manual payments recorded on business orders." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    <div className="payment-summary">{totals.map((entry) => <article className="panel payment-total" key={entry.currency}><span className="eyebrow">{entry.currency || 'Unknown currency'}</span><strong>{money(entry.amountMinor, entry.currency)}</strong><span>{number(entry.count)} recorded payments</span></article>)}{!loading && !totals.length && <article className="panel payment-total"><span className="eyebrow">RECORDED VOLUME</span><strong>{number(items.length)}</strong><span>Payments on the loaded page</span></article>}</div>
    <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{loading ? '—' : number(items.length)}</strong> paiements récents</div><span className="readonly-label"><LockKeyhole size={13} /> Lecture seule</span></div>{error && <ErrorBanner message={error} onRetry={reload} />}
      <div className="table-scroll"><table><thead><tr><th>COMMANDE</th><th>ENTREPRISE</th><th>MÉTHODE</th><th>ENREGISTRÉ PAR</th><th>DATE</th><th>MONTANT</th></tr></thead><tbody>
        {items.map((payment) => <tr key={payment._id}><td><b className="order-ref">{payment.salesOrderId?.orderNumber || String(payment.salesOrderId?._id || payment.salesOrderId || '—').slice(-8)}</b></td><td>{payment.companyId?.name || 'Entreprise'}</td><td><span className="type-label">{humanize(payment.method || 'other')}</span></td><td>{payment.recordedBy?.name || payment.recordedBy?.email || '—'}</td><td className="date-cell">{shortDate(payment.receivedAt || payment.createdAt)}</td><td><b>{money(payment.amountMinor, payment.currency)}</b></td></tr>)}
        {loading && <tr><td colSpan="6"><LoadingLine /></td></tr>}{!loading && !items.length && <tr><td colSpan="6"><EmptyState title="Aucun paiement trouvé" text="Les paiements restaurant enregistrés apparaîtront ici." /></td></tr>}
      </tbody></table></div><div className="table-foot">Les remboursements et paiements en ligne ne sont pas gérés par cette route.</div>
    </section>
  </>
}

function CatalogPage({ tokenUser }) {
  const [catalog, setCatalog] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState('')
  const [revision, reload] = useReload()
  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest('/admin/catalog', { token }))
      .then((result) => { if (active) { setCatalog(result.data); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])
  async function toggleModule(module) {
    setSaving(module.key)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`/admin/business-modules/${encodeURIComponent(module.key)}`, { token, method: 'PATCH', body: { active: !module.active } })
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving('') }
  }
  return <>
    <PageHeading eyebrow="PRODUCT CONFIGURATION" title="Platform catalog" description="Manage business types and modules available to companies." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    {error && <ErrorBanner message={error} onRetry={reload} />}
    <section className="panel catalog-panel"><div className="panel-heading"><div><span className="eyebrow">STRUCTURE</span><h2>Types d’activité</h2></div><span className="panel-meta">{catalog?.businessTypes?.length || 0} configurés</span></div>
      {loading ? <LoadingLine /> : <div className="type-grid">{(catalog?.businessTypes || []).map((type) => <article className="type-card" key={type._id || type.key}><span className="type-card-icon">{type.icon || '◈'}</span><div><b>{type.labels?.fr || type.labels?.en || type.name || type.key}</b><small>{type.key}</small></div><StatusTag value={type.active ? 'active' : 'inactive'} /></article>)}{!catalog?.businessTypes?.length && <EmptyState title="Aucun type d’activité" text="Les types configurés apparaîtront ici." />}</div>}
    </section>
    <section className="panel catalog-panel"><div className="panel-heading"><div><span className="eyebrow">FONCTIONNALITÉS</span><h2>Modules plateforme</h2></div><span className="panel-meta">{catalog?.businessModules?.length || 0} configurés</span></div>
      {loading ? <LoadingLine /> : <div className="module-list">{(catalog?.businessModules || []).map((module) => <div className="module-row" key={module._id || module.key}><span className={`module-indicator ${module.active ? 'on' : ''}`}><Check size={13} /></span><span className="module-copy"><b>{humanize(module.key || module.name)}</b><small>{module.description || module.key}</small></span>{module.mandatory && <span className="mandatory-tag">OBLIGATOIRE</span>}<button className={`switch ${module.active ? 'on' : ''}`} disabled={module.mandatory || saving === module.key} onClick={() => toggleModule(module)} aria-label={`${module.active ? 'Désactiver' : 'Activer'} ${module.key}`} aria-pressed={Boolean(module.active)}><i /></button></div>)}{!catalog?.businessModules?.length && <EmptyState title="Aucun module configuré" text="Les modules apparaîtront ici." />}</div>}
    </section>
  </>
}

function SupportPage({ tokenUser }) {
  const [status, setStatus] = useState('')
  const [tickets, setTickets] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [ticket, setTicket] = useState(null)
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [revision, reload] = useReload()
  const selectedTicketRef = useRef('')
  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/support/tickets${queryString({ page: 1, limit: 30, status })}`, { token }))
      .then((result) => { if (active) { setTickets(result.data || []); setError(''); if (!selectedTicketRef.current && result.data?.[0]) { selectedTicketRef.current = result.data[0]._id; setSelectedId(result.data[0]._id) } } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, status, revision])
  useEffect(() => {
    if (!selectedId) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/support/tickets/${selectedId}`, { token }))
      .then((result) => { if (active) { setTicket(result.data); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
    return () => { active = false }
  }, [tokenUser, selectedId, revision])
  async function updateTicket(patch) {
    if (!ticket) return
    setSaving(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/support/tickets/${ticket._id}`, { token, method: 'PATCH', body: patch })
      setTicket(result.data)
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving(false) }
  }
  async function sendReply(event) {
    event.preventDefault()
    if (!reply.trim() || !ticket) return
    setSaving(true)
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/support/tickets/${ticket._id}/messages`, { token, method: 'POST', body: { body: reply.trim() } })
      setTicket(result.data)
      setReply('')
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving(false) }
  }
  const messages = ticket?.messages || []
  return <>
    <PageHeading eyebrow="RELATION CLIENT" title="Centre de support" description="Traite les demandes GoOn User et GoOn Professionnel." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Actualiser</button>} />
    {error && <ErrorBanner message={error} onRetry={reload} />}
    <section className="support-workspace panel">
      <aside className="ticket-queue"><div className="queue-toolbar"><span><b>Demandes</b><small>{tickets.length} affichées</small></span><SlidersHorizontal size={16} /></div>
        <div className="queue-filter"><select value={status} onChange={(event) => { setStatus(event.target.value); selectedTicketRef.current = ''; setSelectedId(''); setTicket(null) }} aria-label="Filtrer par statut"><option value="">Tous les statuts</option><option value="new">Nouvelles</option><option value="open">Ouvertes</option><option value="awaiting_support">En attente support</option><option value="awaiting_requester">En attente demandeur</option><option value="resolved">Résolues</option><option value="closed">Clôturées</option></select></div>
        <div className="ticket-list">{tickets.map((item) => <button key={item._id} className={`ticket-item ${selectedId === item._id ? 'selected' : ''}`} onClick={() => { selectedTicketRef.current = item._id; setSelectedId(item._id); setTicket(null) }}><div className="ticket-item-top"><span className={`priority-mark ${item.priority || 'normal'}`} /><time>{relativeTime(item.lastActivityAt)}</time></div><b>{item.subject}</b><small>{item.requester?.name || item.requesterId?.name || 'Demandeur'} · {item.company?.name || item.companyId?.name || item.userType || 'GoOn'}</small><StatusTag value={item.status} /></button>)}{loading && <LoadingLine />}{!loading && !tickets.length && <EmptyState title="Aucun ticket" text="Aucune demande ne correspond à ce filtre." />}</div>
      </aside>
      <div className="ticket-detail">{ticket ? <><div className="ticket-detail-head"><div><span className="ticket-id">DEMANDE · {String(ticket._id).slice(-8).toUpperCase()}</span><h2>{ticket.subject}</h2><p>{ticket.requester?.name || ticket.requesterId?.name || 'Demandeur'} · {ticket.requester?.email || ticket.requesterId?.email || 'E-mail non renseigné'}</p></div><div className="ticket-actions"><select value={ticket.status} onChange={(event) => updateTicket({ status: event.target.value })} disabled={saving} aria-label="Statut du ticket"><option value="new">Nouveau</option><option value="open">Ouvert</option><option value="awaiting_support">En attente support</option><option value="awaiting_requester">En attente demandeur</option><option value="resolved">Résolu</option><option value="closed">Clôturé</option></select><select value={ticket.priority || 'normal'} onChange={(event) => updateTicket({ priority: event.target.value })} disabled={saving} aria-label="Priorité"><option value="low">Basse</option><option value="normal">Normale</option><option value="high">Haute</option><option value="urgent">Urgente</option></select></div></div>
        <div className="ticket-thread">{messages.length ? messages.map((message, index) => <article className={`thread-message ${message.isInternal ? 'internal' : ''}`} key={message._id || index}><div className="thread-avatar">{(message.author?.name || message.sender?.name || 'G').slice(0, 1).toUpperCase()}</div><div><div className="thread-meta"><b>{message.author?.name || message.sender?.name || (message.isInternal ? 'Équipe GoOn' : 'Demandeur')}</b><time>{shortDate(message.createdAt)}</time>{message.isInternal && <span>INTERNE</span>}</div><p>{message.message || message.body || message.content || ''}</p></div></article>) : <EmptyState title="Pas encore de messages" text="Les réponses apparaîtront dans ce fil." />}</div>
        <form className="reply-form" onSubmit={sendReply}><textarea value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Écrire une réponse au demandeur…" rows="3" /><div><span>Réponse visible par le demandeur</span><button className="primary-button" disabled={saving || !reply.trim()}><Send size={15} /> Envoyer</button></div></form>
      </> : <div className="ticket-empty"><Headset size={28} /><h2>Sélectionne une demande</h2><p>Choisis un ticket dans la file pour consulter l’échange et répondre.</p></div>}</div>
    </section>
  </>
}

function AuditPage({ tokenUser }) {
  const [items, setItems] = useState([])
  const [pagination, setPagination] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, reload] = useReload()
  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest('/admin/audit-logs?page=1&limit=50', { token }))
      .then((result) => { if (active) { setItems(result.data || []); setPagination(result.pagination); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])
  return <>
    <PageHeading eyebrow="SECURITY & COMPLIANCE" title="Audit log" description="History of administrative actions across the platform." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{loading ? '—' : number(pagination?.total)}</strong> événements plateforme</div><span className="readonly-label"><LockKeyhole size={13} /> Journal en lecture seule</span></div>{error && <ErrorBanner message={error} onRetry={reload} />}
      <div className="table-scroll"><table><thead><tr><th>ACTION</th><th>ADMINISTRATEUR</th><th>OBJET</th><th>CHAMPS MODIFIÉS</th><th>HORODATAGE</th></tr></thead><tbody>
        {items.map((item) => <tr key={item._id}><td><span className="audit-action"><Activity size={14} />{humanize(item.action)}</span></td><td>{item.actorId?.name || item.actorId?.email || 'Administrateur'}</td><td><span className="type-label">{item.entityType || 'plateforme'}{item.entityId ? ` · ${String(item.entityId).slice(-8)}` : ''}</span></td><td className="changed-fields">{item.changedFields?.join(', ') || '—'}</td><td className="date-cell">{shortDate(item.createdAt, true)}</td></tr>)}
        {loading && <tr><td colSpan="5"><LoadingLine /></td></tr>}{!loading && !items.length && <tr><td colSpan="5"><EmptyState title="Aucun événement enregistré" text="Les événements plateforme apparaîtront ici." /></td></tr>}
      </tbody></table></div><div className="table-foot">Page 1 sur {pagination?.pages || 1} · Les événements ne peuvent pas être modifiés depuis la console.</div>
    </section>
  </>
}

function UnavailablePage({ title, description }) {
  return <><PageHeading eyebrow="MODULE PLATEFORME" title={title} description="Ce module est prévu dans la console GoOn Operations." /><section className="unavailable-panel"><div className="unavailable-icon"><CircleDashed size={23} /></div><div><span className="eyebrow">API À CONNECTER</span><h2>Gestion non disponible</h2><p>{description}</p></div><span className="module-status">EN ATTENTE</span></section></>
}

function ErrorBanner({ message, onRetry }) { return <div className="error-banner"><AlertTriangle size={16} /><span>{message}</span>{onRetry && <button onClick={onRetry} title="Réessayer" aria-label="Réessayer"><RefreshCw size={15} /></button>}</div> }
function LoadingLine() { return <div className="loading-line"><span className="spinner small" />Chargement des données…</div> }
function EmptyState({ title, text }) { return <div className="empty-state"><span className="empty-mark"><X size={15} /></span><b>{title}</b><p>{text}</p></div> }
function StatusTag({ value }) {
  const normalized = String(value || '').toLowerCase()
  const state = ['active', 'verified', 'complete', 'resolved', 'closed'].includes(normalized) ? 'good' : ['new', 'urgent', 'incomplete', 'pending', 'awaiting_support'].includes(normalized) ? 'attention' : 'neutral'
  return <span className={`status-tag ${state}`}><i />{humanize(value || 'inconnu')}</span>
}
function number(value) { return Number(value || 0).toLocaleString('fr-FR') }
function shortDate(value, withTime = false) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('fr-FR', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date)
}
function relativeTime(value) {
  if (!value) return '—'
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime())
  const minutes = Math.floor(elapsed / 60000)
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `il y a ${hours} h`
  return `il y a ${Math.floor(hours / 24)} j`
}
function money(amountMinor, currency) {
  if (amountMinor === undefined || amountMinor === null || !currency) return '—'
  try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(Number(amountMinor) / 100) }
  catch { return `${(Number(amountMinor) / 100).toLocaleString('fr-FR')} ${currency}` }
}
function humanize(value) { return String(value || '').replace(/[._-]+/g, ' ').replace(/\\b\\w/g, (letter) => letter.toUpperCase()) }

export default App

function AdminsPage({ tokenUser }) {
  const [delegations, setDelegations] = useState([])
  const [companies, setCompanies] = useState([])
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [roleKey, setRoleKey] = useState('manager')
  const [selectedCompanyIds, setSelectedCompanyIds] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [setupLink, setSetupLink] = useState('')
  const [revision, reload] = useReload()

  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => Promise.all([
      apiRequest('/admin/delegations', { token }),
      apiRequest('/admin/businesses?page=1&limit=100', { token }),
    ])).then(([delegationResult, businessResult]) => {
      if (!active) return
      setDelegations(delegationResult.data || [])
      setCompanies(businessResult.data || [])
      setError('')
    }).catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])

  function toggleCompany(companyId) {
    setSelectedCompanyIds((current) => current.includes(companyId)
      ? current.filter((id) => id !== companyId)
      : [...current, companyId])
  }

  async function createDelegation(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setSetupLink('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest('/admin/delegations', {
        token,
        method: 'POST',
        body: { name: name.trim(), email: email.trim(), roleKey, companyIds: selectedCompanyIds },
      })
      setSetupLink(result.setup?.resetLink || '')
      setName('')
      setEmail('')
      setSelectedCompanyIds([])
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving(false) }
  }

  async function updateDelegation(delegation, patch) {
    setSaving(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`/admin/delegations/${delegation._id}`, { token, method: 'PATCH', body: patch })
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving(false) }
  }

  return <>
    <PageHeading eyebrow="TEAM & ACCESS" title="Admin team" description="Create accounts and grant each person access only to selected businesses." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    {error && <ErrorBanner message={error} onRetry={reload} />}
    {setupLink && <div className="error-banner setup-banner"><LockKeyhole size={16} /><span>Account created. Send this secure link to the new administrator to set a password.</span><a href={setupLink} target="_blank" rel="noreferrer">Open link</a></div>}

    <section className="panel catalog-panel">
      <div className="panel-heading"><div><span className="eyebrow">NEW ACCESS</span><h2>Create an administrator account</h2></div><span className="panel-meta">Limited businesses</span></div>
      <form className="delegation-form" onSubmit={createDelegation}>
        <div className="delegation-fields">
          <label>Full name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="First and last name" required /></label>
          <label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="person@company.com" required /></label>
          <label>Operational role<select value={roleKey} onChange={(event) => setRoleKey(event.target.value)}><option value="manager">Manager — extended access</option><option value="staff">Staff — limited access</option></select></label>
        </div>
        <div className="company-picker">
          <div className="company-picker-head"><b>Authorized businesses</b><span>{selectedCompanyIds.length} selected</span></div>
          <div className="company-picker-grid">
            {companies.map((company) => <label className={`company-check ${selectedCompanyIds.includes(company._id) ? 'selected' : ''}`} key={company._id}><input type="checkbox" checked={selectedCompanyIds.includes(company._id)} onChange={() => toggleCompany(company._id)} /><span className="entity-avatar">{(company.name || 'E').slice(0, 1).toUpperCase()}</span><span><b>{company.name}</b><small>{company.businessTypeId || 'Activity not set'}</small></span><Check size={14} /></label>)}
            {!loading && !companies.length && <EmptyState title="No businesses available" text="Businesses will appear here after loading." />}
          </div>
        </div>
        <div className="delegation-submit"><span>The account receives access only to the selected businesses.</span><button className="primary-button" disabled={saving || !name.trim() || !email.trim() || !selectedCompanyIds.length}><UserCog size={15} /> Create access</button></div>
      </form>
    </section>

    <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{loading ? '—' : delegations.length}</strong> delegated accounts</div><span className="readonly-label"><ShieldCheck size={13} /> Super Admin access</span></div>
      <div className="table-scroll"><table><thead><tr><th>ADMINISTRATOR</th><th>ROLE</th><th>AUTHORIZED BUSINESSES</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>
        {delegations.map((delegation) => <tr key={delegation._id}><td><div className="entity-cell"><span className="entity-avatar">{(delegation.name || delegation.email || 'A').slice(0, 1).toUpperCase()}</span><span><b>{delegation.name}</b><small>{delegation.email}</small></span></div></td><td><span className="type-label">{delegation.roleKey === 'staff' ? 'Staff' : 'Manager'}</span></td><td><div className="company-chips">{delegation.companyIds?.length ? delegation.companyIds.map((company) => <span key={company._id}>{company.name}</span>) : <span>Not assigned</span>}</div></td><td><StatusTag value={delegation.status} /></td><td><div className="row-actions">{delegation.status !== 'active' ? <button className="secondary-button" disabled={saving} onClick={() => updateDelegation(delegation, { status: 'active', companyIds: delegation.companyIds.map((company) => company._id) })}>Activate</button> : <button className="secondary-button" disabled={saving} onClick={() => updateDelegation(delegation, { status: 'suspended', companyIds: delegation.companyIds.map((company) => company._id) })}>Suspend</button>}<button className="danger-button" disabled={saving || delegation.status === 'revoked'} onClick={() => updateDelegation(delegation, { status: 'revoked', companyIds: delegation.companyIds.map((company) => company._id) })}>Revoke</button></div></td></tr>)}
        {loading && <tr><td colSpan="5"><LoadingLine /></td></tr>}{!loading && !delegations.length && <tr><td colSpan="5"><EmptyState title="No delegated accounts" text="Create the first account and assign its businesses." /></td></tr>}
      </tbody></table></div>
    </section>
  </>
}
