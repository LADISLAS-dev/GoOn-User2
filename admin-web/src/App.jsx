import { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import {
  Activity, AlertTriangle, ArrowRight, BatteryFull, Bell, Building2, CalendarDays, Check,
  ChevronDown, ChevronLeft, ChevronRight, CircleDashed, Clock3, CreditCard, FileText, Headset, Heart, Home, LayoutDashboard,
  Eye, LockKeyhole, LogOut, MapPin, MessageCircle, Package, Phone, RefreshCw, Rocket, Search, Send, ShieldCheck, ShoppingBag, SlidersHorizontal,
  UserCog, UserRound, Users, Wifi, X, ArrowUpRight, Plus, Copy, KeyRound, Save, Paperclip, ShoppingCart, Image, Pencil, Trash2, Gift,
  Trophy, Sparkles, Layers, Download,
} from 'lucide-react'
import { API_BASE, apiRequest, downloadApiFile, queryString, uploadAttachment } from './api'
import GamificationPanel from './GamificationPanel'
import AIPanel from './AIPanel'
import GrowthPanel from './GrowthPanel'
import ReferralAdminPanel from './ReferralAdminPanel'
import EnterprisePanel from './EnterprisePanel'
import IntegrationsPanel from './IntegrationsPanel'
import HeaderDecorationPanel from './HeaderDecorationPanel'
import { auth, firebaseConfigured } from './firebase'
import { BUSINESS_EXPERIENCE_SECTION_LABELS } from '../../frontend/utils/businessExperienceLayouts.js'
import { getCompanyCategoryVisual } from '../../frontend/utils/companyCategoryVisual.js'
import { getProductCatalogCategoryId } from '../../frontend/utils/businessTypes.js'
import { formatVehicleRentalPrice, getVehicleRentalCardImage, getVehicleRentalKind, getVehicleRentalVocabulary, isVehicleRentalCompany } from '../../frontend/utils/vehicleRentalPresentation.js'
import './App.css'

const previewMode = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_AUTH === 'true'
const previewUser = previewMode ? {
  uid: 'local-preview',
  email: 'aperçu@goon.local',
  displayName: 'Compte aperçu',
  getIdToken: () => Promise.reject(new Error('Mode aperçu: aucune authentification active')),
} : null

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, available: true },
  { id: 'downloads', label: 'Téléchargements', icon: Download, available: true },
  { id: 'live', label: 'Connectés', icon: Wifi, available: true },
  { id: 'businesses', label: 'Businesses', icon: Building2, available: true },
  { id: 'payments', label: 'Payments', icon: CreditCard, available: true },
  { id: 'catalog', label: 'Catalog', icon: Package, available: true },
  { id: 'rewards', label: 'GoOn Rewards', icon: Gift, available: true },
  { id: 'referrals', label: 'Parrainage & paiements', icon: Gift, available: true },
  { id: 'gamification', label: 'Gamification', icon: Trophy, available: true },
  { id: 'ai', label: 'AI Intelligence', icon: Sparkles, available: true },
  { id: 'growth', label: 'Growth & Launch', icon: Rocket, available: true },
  { id: 'enterprise', label: 'Enterprise Intelligence', icon: Activity, available: true },
  { id: 'integrations', label: 'Integrations', icon: Layers, available: true },
  { id: 'banners', label: 'Home banners', icon: Image, available: true },
  { id: 'decorations', label: 'Header decor', icon: Sparkles, available: true },
  { id: 'support', label: 'Support', icon: Headset, available: true },
  { id: 'audit', label: 'Audit log', icon: FileText, available: true },
  { id: 'users', label: 'User accounts', icon: Users, available: true },
  { id: 'orders', label: 'Orders', icon: ShoppingBag, available: true },
  { id: 'subscriptions', label: 'Subscriptions', icon: Activity, available: true },
  { id: 'moderation', label: 'Moderation', icon: ShieldCheck, available: true },
  { id: 'communications', label: 'Email & Push', icon: Send, available: true },
  { id: 'admins', label: 'Admin team', icon: UserCog, available: true },
]

const unavailableDetails = {
}

function readStoredTimestamp(key) {
  try { return Number(window.localStorage.getItem(key)) || 0 } catch { return 0 }
}

function writeStoredValue(key, value) {
  try { window.localStorage.setItem(key, value) } catch { return false }
  return true
}

function App() {
  const [user, setUser] = useState(previewMode ? previewUser : null)
  const [authReady, setAuthReady] = useState(previewMode || !firebaseConfigured)
  const [access, setAccess] = useState(previewMode ? 'allowed' : firebaseConfigured ? 'checking' : 'signed-out')
  const [accessError, setAccessError] = useState('')
  const [platformDelegation, setPlatformDelegation] = useState(null)
  const [section, setSection] = useState('overview')
  const [businessNavigationId, setBusinessNavigationId] = useState('')
  const [businessVerificationNavigation, setBusinessVerificationNavigation] = useState('')
  const [supportPriorityNavigation, setSupportPriorityNavigation] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [busy, setBusy] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notificationReadAt, setNotificationReadAt] = useState(0)
  const [notificationOpenReadAt, setNotificationOpenReadAt] = useState(0)
  const [notificationError, setNotificationError] = useState('')
  const [supportTicketId, setSupportTicketId] = useState('')
  const [supportTicketNavigation, setSupportTicketNavigation] = useState(0)
  const pageContentRef = useRef(null)

  useEffect(() => {
    if (previewMode || !auth) return undefined
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser)
      setAuthReady(true)
      setAccess(nextUser ? 'checking' : 'signed-out')
      setAccessError('')
      setPlatformDelegation(null)
    })
  }, [])

  useEffect(() => {
    if (pageContentRef.current) pageContentRef.current.scrollTop = 0
    window.scrollTo(0, 0)
  }, [section])

  useEffect(() => {
    if (previewMode) return undefined
    if (!user || !auth) return undefined
    let active = true
    user.getIdToken().then((token) => apiRequest('/admin/access', { token }))
      .then((result) => {
        if (!active) return
        if (result.isSuperAdmin) {
          setPlatformDelegation(null)
          setAccess('allowed')
        } else if (result.delegation?.roleKey) {
          setPlatformDelegation(result.delegation)
          setAccess('delegated')
        } else {
          setPlatformDelegation(null)
          setAccess('denied')
        }
      })
      .catch((error) => {
        if (!active) return
        setAccess('error')
        setAccessError(error.message)
      })
    return () => { active = false }
  }, [user])

  useEffect(() => {
    if (!user || access !== 'allowed' || previewMode) return undefined

    let active = true
    const readKey = `goon-admin-notifications-read:${user.uid}`
    async function loadNotifications() {
      try {
        const token = await tokenFor(user)
        const result = await apiRequest('/admin/notifications', { token })
        if (!active) return

        const nextNotifications = Array.isArray(result.data) ? result.data : []
        const latestAt = nextNotifications.reduce((latest, item) => Math.max(latest, Date.parse(item.createdAt) || 0), 0)
        const storedReadAt = readStoredTimestamp(readKey)
        const readAt = storedReadAt || latestAt || Date.now()

        writeStoredValue(readKey, String(readAt))
        setNotifications(nextNotifications)
        setNotificationReadAt(readAt)
        setNotificationError('')
      } catch (error) {
        if (active) setNotificationError(error.message)
      }
    }

    loadNotifications()
    const interval = window.setInterval(loadNotifications, 30000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [user, access, notificationsOpen])

  useEffect(() => {
    if (!notificationsOpen) return undefined
    function closeOnOutside(event) {
      if (event.target instanceof Element && !event.target.closest('.notification-control')) setNotificationsOpen(false)
    }
    function closeOnEscape(event) {
      if (event.key === 'Escape') setNotificationsOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [notificationsOpen])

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

  const unreadNotificationCount = notifications.filter((item) => isNotificationUnread(item, notificationReadAt)).length
  const openNotificationUnreadCount = notifications.filter((item) => isNotificationUnread(item, notificationOpenReadAt)).length

  if (!authReady || access === 'checking') return <Splash label="Verifying secure access" />
  if (!firebaseConfigured) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} onSubmit={handleLogin} error="Configure the Firebase variables in admin-web/.env.local to enable sign-in." busy={busy} />
  if (!user) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} onSubmit={handleLogin} error={loginError} busy={busy} />
  if (access === 'checking') return <Splash label="Verifying secure access" />
  if (access === 'delegated') return <DelegatedConsole tokenUser={user} delegation={platformDelegation} onLogout={handleLogout} />
  if (access !== 'allowed') return <AccessDenied message={accessError} onLogout={handleLogout} />

  return (
    <div className="console-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" onClick={() => { setWorkspaceMenuOpen(false); setSection('overview') }}>
          <span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span>
          <span className="brand-copy"><strong>goon</strong><small>CONTROL ROOM</small></span>
        </a>
        <div className="workspace-control" onKeyDown={(event) => { if (event.key === 'Escape') setWorkspaceMenuOpen(false) }}>
          <button type="button" className="workspace-switch" aria-expanded={workspaceMenuOpen} aria-controls="workspace-menu" onClick={() => setWorkspaceMenuOpen((open) => !open)}><span className="workspace-dot" /><span><b>GoOn Platform</b><small>Production operations</small></span><ChevronDown size={15} /></button>
          {workspaceMenuOpen && <div className="workspace-menu" id="workspace-menu" role="group" aria-label="Espace actif"><span className="workspace-menu-label">Espace actif</span><div className="workspace-menu-current"><span className="workspace-dot" /><span><b>GoOn Platform</b><small>Production operations</small></span><Check size={14} /></div><p>Aucun autre espace disponible</p></div>}
        </div>
        <div className="nav-caption">PLATFORM</div>
        <nav className="main-nav" aria-label="Primary navigation">
          {navigation.map((item) => {
            const Icon = item.icon
            return <button key={item.id} className={`nav-item ${section === item.id ? 'active' : ''} ${!item.available ? 'locked' : ''}`} onClick={() => { setWorkspaceMenuOpen(false); setSection(item.id) }}>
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
          <div className="topbar-actions"><span className="live-indicator">{previewMode ? 'Preview mode' : <><i /> API connected</>}</span><div className="notification-control" onKeyDown={(event) => { if (event.key === 'Escape') setNotificationsOpen(false) }}>
            <button type="button" className="icon-button" title="Notifications" aria-label={unreadNotificationCount ? `Notifications, ${unreadNotificationCount} non lues` : 'Notifications'} aria-expanded={notificationsOpen} aria-controls="notification-menu" onClick={() => {
              const opening = !notificationsOpen
              if (opening) {
                setNotificationOpenReadAt(notificationReadAt)
                const latestAt = notifications.reduce((latest, item) => Math.max(latest, Date.parse(item.createdAt) || 0), notificationReadAt)
                setNotificationReadAt(latestAt)
                writeStoredValue(`goon-admin-notifications-read:${user.uid}`, String(latestAt))
              }
              setNotificationsOpen(opening)
            }}><Bell size={18} />{unreadNotificationCount > 0 && <span className="notification-badge">{unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}</span>}</button>
            {notificationsOpen && <div className="notification-menu" id="notification-menu" role="dialog" aria-label="Notifications">
              <div className="notification-menu-head">
                <span className="notification-menu-head-icon"><Bell size={17} /></span>
                <span className="notification-menu-head-copy">
                  <b>Activité récente</b>
                  <span>{notifications.length} événement{notifications.length > 1 ? 's' : ''}</span>
                </span>
                <span className={`notification-menu-head-pill ${openNotificationUnreadCount > 0 ? 'has-unread' : ''}`}>
                  {openNotificationUnreadCount > 0 ? `${openNotificationUnreadCount} nouvelle${openNotificationUnreadCount > 1 ? 's' : ''}` : 'À jour'}
                </span>
              </div>
              {notificationError && <p className="notification-error" role="alert"><AlertTriangle size={14} /> Impossible de charger les notifications.</p>}
              {notifications.length ? <div className="notification-list">{notifications.map((item) => {
                const unread = isNotificationUnread(item, notificationOpenReadAt)
                const { Icon, tone } = notificationVisual(item)
                return <button type="button" className={`notification-item ${unread ? 'unread' : ''}`} key={item._id} aria-label={item.ticketId ? `Ouvrir la demande ${item.subject}` : `Ouvrir l’activité : ${describeActivity(item)}`} onClick={() => {
                  setNotificationsOpen(false)
                  if (item.ticketId) {
                    setSupportTicketId(item.ticketId)
                    setSupportTicketNavigation((value) => value + 1)
                    setSection('support')
                  } else {
                    setSection('audit')
                  }
                }}>
                  <span className={`notification-item-icon ${tone}`}><Icon size={17} /></span>
                  <span className="notification-item-body">
                    <span className="notification-item-head">
                      <span className="notification-actor"><b>{item.actorId?.name || item.actorId?.email || 'Utilisateur GoOn'}</b>{unread && <span className="notification-new">Nouveau</span>}</span>
                      <time>{relativeTime(item.createdAt)}</time>
                    </span>
                    <span className="notification-description">{describeActivity(item)}</span>
                    {item.subject && <span className="notification-subject">{item.subject}</span>}
                  </span>
                  <ChevronRight size={15} className="notification-arrow" aria-hidden="true" />
                </button>
              })}</div> : !notificationError && <div className="notification-empty"><span className="notification-empty-icon"><Bell size={19} /></span><b>Aucune activité récente</b><span>Les nouvelles actions de la plateforme apparaîtront ici.</span></div>}
              <div className="notification-menu-foot">
                <button type="button" className="notification-view-all" onClick={() => { setNotificationsOpen(false); setSection('audit') }}>Voir le journal d’activité <ArrowRight size={14} /></button>
              </div>
            </div>}
          </div>
          <div className="top-avatar">{(user.displayName || user.email || 'A').slice(0, 1).toUpperCase()}</div></div>
        </header>
        <div className="page-content" ref={pageContentRef}>
          {section === 'overview' && <OverviewPage tokenUser={user} onReviewBusinesses={() => { setBusinessVerificationNavigation('unverified'); setSection('businesses') }} onReviewModeration={() => setSection('moderation')} onReviewSupport={() => { setSupportPriorityNavigation('urgent'); setSection('support') }} />}
          {section === 'downloads' && <StoreDownloadsPage tokenUser={user} />}
          {section === 'live' && <LiveUsersPage tokenUser={user} />}
          {section === 'businesses' && <BusinessesPage tokenUser={user} initialCompanyId={businessNavigationId} initialVerificationFilter={businessVerificationNavigation} />}
          {section === 'orders' && <OrdersPage tokenUser={user} />}
          {section === 'subscriptions' && <SubscriptionsPage tokenUser={user} />}
          {section === 'rewards' && <RewardsPage tokenUser={user} />}
          {section === 'referrals' && <ReferralAdminPanel tokenUser={user} />}
          {section === 'gamification' && <GamificationPanel tokenUser={user} />}
          {section === 'ai' && <AIPanel tokenUser={user} />}
          {section === 'growth' && <GrowthPanel tokenUser={user} />}
          {section === 'enterprise' && <EnterprisePanel tokenUser={user} />}
          {section === 'integrations' && <IntegrationsPanel tokenUser={user} />}
          {section === 'payments' && <PaymentsPage tokenUser={user} />}
          {section === 'catalog' && <CatalogPage tokenUser={user} />}
          {section === 'banners' && <BannersPage tokenUser={user} />}
          {section === 'decorations' && <HeaderDecorationPanel tokenUser={user} />}
          {section === 'support' && <SupportPage key={supportTicketNavigation} tokenUser={user} initialTicketId={supportTicketId} initialPriority={supportPriorityNavigation} />}
          {section === 'audit' && <AuditPage tokenUser={user} />}
          {section === 'users' && <UsersPage tokenUser={user} onOpenBusiness={(companyId) => { setBusinessNavigationId(companyId); setSection('businesses') }} />}
          {section === 'moderation' && <ModerationPage tokenUser={user} />}
          {section === 'communications' && <CommunicationsPage tokenUser={user} />}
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
  return <main className="auth-screen">
    <div className="auth-brand"><span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span><span className="brand-copy"><strong>goon</strong><small>CONTROL ROOM</small></span></div>
    <section className="auth-intro"><div className="login-kicker"><LockKeyhole size={15} /> SECURE OPERATIONS</div><h1>Operations<br /><em>console.</em></h1><p className="login-lede">A clear view of GoOn, with the controls to keep the platform running.</p><div className="auth-intro-meta"><span>GOON PLATFORM</span><span>RESTRICTED ACCESS</span></div></section>
    <section className="login-panel"><div className="login-panel-heading"><span>ADMINISTRATOR ACCESS</span><h2>Sign in</h2><p>Use your authorized GoOn administrator account.</p></div>
      <form onSubmit={onSubmit} className="login-form"><label>Email address<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@goon.app" required /></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••••••" required /></label>
        {error && <div className="form-error" role="alert"><AlertTriangle size={16} /><span>{error}</span></div>}
        <button className="primary-button login-submit" disabled={busy || !firebaseConfigured}>{busy ? 'Signing in…' : 'Sign in'}<ArrowUpRight size={17} /></button>
      </form><div className="login-foot"><ShieldCheck size={15} /><span>Firebase authentication</span><i /><span>Server-side authorization</span></div>
    </section><div className="auth-bottom">GOON · OPERATIONS CONSOLE <span>v1.0</span></div>
  </main>
}

function AccessDenied({ message, onLogout }) {
  return <main className="auth-screen"><div className="auth-brand"><span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span><span className="brand-copy"><strong>goon</strong><small>CONTROL ROOM</small></span></div><section className="denied-panel"><div className="denied-icon"><ShieldCheck size={25} /></div><p className="login-kicker">ACCESS DENIED</p><h1>Unauthorized<br />account.</h1><p>{message || 'This account is authenticated, but it does not have GoOn Super Admin access.'}</p><button className="secondary-button" onClick={onLogout}><LogOut size={16} /> Sign out</button></section></main>
}

function DelegatedConsole({ tokenUser, delegation, onLogout }) {
  const [companies, setCompanies] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [ordersResult, setOrdersResult] = useState({ companyId: '', items: [], error: '' })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false)

  useEffect(() => {
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest('/admin/delegated/companies', { token }))
      .then((result) => {
        if (!active) return
        const nextCompanies = Array.isArray(result.data) ? result.data : []
        setCompanies(nextCompanies)
        setSelectedId((current) => nextCompanies.some((company) => String(company._id) === String(current)) ? current : String(nextCompanies[0]?._id || ''))
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser])

  useEffect(() => {
    if (delegation?.roleKey !== 'manager' || !selectedId) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/delegated/companies/${encodeURIComponent(selectedId)}/orders?page=1&limit=25`, { token }))
      .then((result) => { if (active) setOrdersResult({ companyId: selectedId, items: Array.isArray(result.data) ? result.data : [], error: '' }) })
      .catch((loadError) => { if (active) setOrdersResult({ companyId: selectedId, items: [], error: loadError.message }) })
    return () => { active = false }
  }, [tokenUser, delegation?.roleKey, selectedId])

  const selectedCompany = companies.find((company) => String(company._id) === String(selectedId)) || null
  const roleLabel = delegation?.roleKey === 'manager' ? 'Manager' : 'Staff'
  const orders = ordersResult.companyId === selectedId ? ordersResult.items : []
  const ordersError = ordersResult.companyId === selectedId ? ordersResult.error : ''
  const ordersLoading = delegation?.roleKey === 'manager' && Boolean(selectedId) && ordersResult.companyId !== selectedId

  return <div className="console-shell delegated-console">
    <main className="main-area">
      <header className="topbar"><div className="delegated-brand"><span className="brand-mark"><img src="/goon-logo.png" alt="GoOn" /></span><span className="brand-copy"><strong>goon</strong><small>BUSINESS ACCESS</small></span><span className="status-tag">{roleLabel}</span></div><div className="topbar-actions"><button type="button" className="secondary-button" onClick={onLogout}><LogOut size={14} /> Sign out</button></div></header>
      <div className="page-content">
        <PageHeading eyebrow="ASSIGNED ACCESS" title="My businesses" description="Only businesses assigned to your account are shown here." />
        {error && <ErrorBanner message={error} />}
        <section className={`panel delegated-workspace ${mobileDetailOpen ? 'mobile-detail-open' : 'mobile-list-open'}`}>
          <aside className="delegated-company-list">
            <div className="delegated-list-heading"><b>Assigned businesses</b><span>{number(companies.length)}</span></div>
            <div className="delegated-company-items">
              {companies.map((company) => <button type="button" className={`delegated-company-item ${String(company._id) === String(selectedId) ? 'selected' : ''}`} key={company._id} onClick={() => { setSelectedId(String(company._id)); setMobileDetailOpen(true) }}>
                <span><b>{company.name}</b><small>{company.businessTypeId || 'Business'}</small></span><ChevronRight size={16} />
              </button>)}
              {loading && <LoadingLine />}
              {!loading && !error && !companies.length && <EmptyState title="No businesses assigned" text="Ask a Super Admin to assign a business to your account." />}
            </div>
          </aside>
          <section className="delegated-company-detail">
            <button type="button" className="mobile-detail-back" onClick={() => setMobileDetailOpen(false)}><ChevronLeft size={16} /> Assigned businesses</button>
            {loading ? <LoadingLine /> : selectedCompany ? <>
              <div className="delegated-company-heading"><div><span className="eyebrow">ASSIGNED BUSINESS</span><h2>{selectedCompany.name}</h2><p>{selectedCompany.businessTypeId || 'Business'}{selectedCompany.location ? ` · ${selectedCompany.location}` : ''}</p></div><StatusTag value={selectedCompany.setupStatus || 'active'} /></div>
              <div className="delegated-company-facts"><span><small>Verification</small><b>{selectedCompany.isVerified ? 'Verified' : 'Pending'}</b></span><span><small>Your role</small><b>{roleLabel}</b></span></div>
              {delegation?.roleKey === 'manager' ? <section className="delegated-orders">
                <div className="delegated-list-heading"><b>Recent sales orders</b><span>{number(orders.length)}</span></div>
                {ordersError && <ErrorBanner message={ordersError} />}
                {ordersLoading ? <LoadingLine /> : orders.length ? <div className="delegated-order-list">{orders.map((order) => <article className="delegated-order-item" key={order._id}><div><b>{order.orderNumber}</b><time>{shortDate(order.createdAt)}</time></div><span>{order.customer?.name || 'Customer'}</span><StatusTag value={order.status} /><strong>{money(order.totalMinor, order.currency)}</strong></article>)}</div> : !ordersError ? <EmptyState title="No recent orders" text="Sales orders for this business will appear here." /> : null}
              </section> : <p className="delegated-readonly-note">Your Staff role can view assigned business information. Sales orders are available to Managers.</p>}
            </> : !error ? <EmptyState title="Select a business" text="Choose an assigned business to see its information." /> : null}
          </section>
        </section>
      </div>
      <footer className="page-footer"><span>GoOn Operations</span><span>Scoped business access · {roleLabel}</span></footer>
    </main>
  </div>
}

async function tokenFor(user) { return user.getIdToken() }

function useReload() {
  const [revision, setRevision] = useState(0)
  return [revision, () => setRevision((value) => value + 1)]
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}

function FilterDropdown({ label, value, options, onChange, disabled = false, className = '' }) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState(null)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const selected = options.find((option) => option.value === value) || options[0]

  function closeMenu(restoreFocus = false) {
    setOpen(false)
    setMenuPosition(null)
    if (restoreFocus) triggerRef.current?.focus()
  }

  function openMenu() {
    if (disabled || !triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const margin = 8
    const width = Math.min(Math.max(rect.width, 220), window.innerWidth - margin * 2)
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
    const below = window.innerHeight - rect.bottom - margin
    const above = rect.top - margin
    const placeAbove = below < 180 && above > below
    const availableHeight = placeAbove ? above : below
    const maxHeight = Math.max(100, Math.min(320, availableHeight))
    const top = placeAbove
      ? Math.max(margin, rect.top - maxHeight - 6)
      : Math.min(window.innerHeight - maxHeight - margin, rect.bottom + 6)
    setMenuPosition({ left, top, width, maxHeight })
    setOpen(true)
  }

  useEffect(() => {
    if (!open || !menuPosition) return undefined
    const selectedOption = menuRef.current?.querySelector('button[aria-selected="true"]:not(:disabled)')
    const firstOption = menuRef.current?.querySelector('button:not(:disabled)')
    ;(selectedOption || firstOption)?.focus()
    function closeOnOutsideClick(event) {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) closeMenu()
    }
    function closeOnEscape(event) {
      if (event.key !== 'Escape') return
      closeMenu(true)
    }
    function closeOnViewportChange() { closeMenu() }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    window.addEventListener('scroll', closeOnViewportChange, true)
    window.addEventListener('resize', closeOnViewportChange)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
      window.removeEventListener('scroll', closeOnViewportChange, true)
      window.removeEventListener('resize', closeOnViewportChange)
    }
  }, [open, menuPosition])

  function handleMenuKeyDown(event) {
    if (event.key === 'Escape') {
      closeMenu(true)
      return
    }
    if (!open && event.target === triggerRef.current && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      openMenu()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = [...(menuRef.current?.querySelectorAll('button:not(:disabled)') || [])]
    if (!buttons.length) return
    const currentIndex = buttons.indexOf(document.activeElement)
    const nextIndex = event.key === 'Home' ? 0
      : event.key === 'End' ? buttons.length - 1
        : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[nextIndex]?.focus()
  }

  return <div className={`filter-dropdown ${className}`.trim()} ref={rootRef} onKeyDown={handleMenuKeyDown}>
    <button ref={triggerRef} type="button" className="filter-dropdown-trigger" disabled={disabled} aria-label={`${label}: ${selected?.label || ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => open ? closeMenu() : openMenu()}>
      <span>{selected?.label || label}</span><ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && menuPosition && createPortal(<div className="filter-dropdown-menu" ref={menuRef} role="listbox" aria-label={label} style={{ position: 'fixed', top: menuPosition.top, left: menuPosition.left, width: menuPosition.width, maxHeight: menuPosition.maxHeight, zIndex: 10000 }}>{options.map((option, index) => <button key={`${String(option.value)}-${index}`} type="button" role="option" disabled={option.disabled} aria-selected={value === option.value} className={value === option.value ? 'selected' : ''} onClick={() => { onChange(option.value); closeMenu(true) }}>
      <span>{option.label}</span>{value === option.value && <Check size={14} aria-hidden="true" />}
    </button>)}</div>, document.body)}
  </div>
}

function MetricCard({ label, value, note, icon: Icon, tone }) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={18} /></div><span className="metric-label">{label}</span><strong className="metric-value">{value ?? '—'}</strong><span className="metric-note">{note}</span></article>
}

function LiveUsersPage({ tokenUser }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(!previewMode)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [detailBase, setDetailBase] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [detailReloadKey, setDetailReloadKey] = useState(0)
  function closeDetail() {
    setDetailBase(null)
    setDetail(null)
    setDetailError('')
    setDetailLoading(false)
  }
  useEffect(() => {
    if (!detailBase) return undefined
    const onKey = (event) => { if (event.key === 'Escape') closeDetail() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailBase])
  useEffect(() => {
    if (previewMode || !detailBase?._id) return undefined
    let active = true
    setDetail(null)
    setDetailLoading(true)
    setDetailError('')
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/users/${detailBase._id}`, { token }))
      .then((result) => { if (active) setDetail(result.data || null) })
      .catch((loadError) => { if (active) setDetailError(String(loadError.message || 'Impossible de charger cette fiche.')) })
      .finally(() => { if (active) setDetailLoading(false) })
    return () => { active = false }
  }, [tokenUser, detailBase, detailReloadKey])
  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    let timer = null
    async function load(initial) {
      if (initial) setLoading(true)
      else setRefreshing(true)
      try {
        const token = await tokenFor(tokenUser)
        const result = await apiRequest('/admin/live-users', { token })
        if (!active) return
        setData(result.data || null)
        setError('')
      } catch (loadError) {
        if (!active) return
        const message = String(loadError.message || '')
        setError(/not found|404/i.test(message) ? 'La route des utilisateurs connectés n’est pas encore déployée sur le backend.' : message)
      } finally {
        if (active) { setLoading(false); setRefreshing(false) }
      }
    }
    load(true)
    timer = window.setInterval(() => load(false), 15000)
    return () => { active = false; window.clearInterval(timer) }
  }, [tokenUser, reloadKey])
  const stats = data?.stats || {}
  const onlineUsers = Array.isArray(data?.onlineUsers) ? data.onlineUsers : []
  const languages = Array.isArray(data?.languages) ? data.languages : []
  const totalUsers = Math.max(1, Number(stats.totalUsers || 0))
  const active24Percent = Math.min(100, Math.round((Number(stats.last24h || 0) / totalUsers) * 100))
  const onlineCount = Number(stats.online || 0)
  const waiting = loading && !data
  const windows = [
    { key: 'online', label: 'Connectés', hint: '5 dernières minutes', value: Number(stats.online || 0), online: true },
    { key: 'hour', label: 'Dernière heure', hint: '60 dernières minutes', value: Number(stats.lastHour || 0) },
    { key: 'day', label: '24 heures', hint: 'Dernières 24 heures', value: Number(stats.last24h || 0) },
    { key: 'week', label: '7 jours', hint: '7 derniers jours', value: Number(stats.last7d || 0) },
    { key: 'month', label: '30 jours', hint: '30 derniers jours', value: Number(stats.last30d || 0) },
  ]
  const term = query.trim().toLowerCase()
  const filteredUsers = term
    ? onlineUsers.filter((user) => `${user.name || ''} ${user.email || ''}`.toLowerCase().includes(term))
    : onlineUsers
  const updated = data?.generatedAt ? new Date(data.generatedAt) : null
  const updatedLabel = updated && !Number.isNaN(updated.getTime())
    ? new Intl.DateTimeFormat('fr-FR', { timeStyle: 'medium' }).format(updated)
    : ''
  const refresh = () => setReloadKey((key) => key + 1)
  return <div className="live-page">
    <PageHeading eyebrow="ACTIVITÉ EN DIRECT" title="Utilisateurs connectés" description="Vue en direct des personnes actives sur GoOn et analyse de l’audience." action={<div className="live-actions"><span className="live-updated"><span className={`live-dot ${refreshing ? 'is-refreshing' : ''}`} />{refreshing ? 'Actualisation…' : updatedLabel ? `Live · ${updatedLabel}` : 'Auto toutes les 15 s'}</span><button className="secondary-button" onClick={refresh} disabled={loading || refreshing}><RefreshCw size={15} /> Actualiser</button></div>} />
    {error && !previewMode && <ErrorBanner message={error} onRetry={refresh} />}
    <section className="live-hero">
      <span className="live-hero-glow" aria-hidden="true" />
      <div className="live-hero-main">
        <span className="live-hero-kicker"><span className="live-pulse-dot" /> En direct · 5 dernières minutes</span>
        <div className="live-hero-number">{waiting ? '…' : previewMode ? '—' : number(onlineCount)}</div>
        <p className="live-hero-label">{onlineCount === 1 ? 'personne connectée maintenant' : 'personnes connectées maintenant'}</p>
      </div>
      <div className="live-hero-stats">
        <div><span>Dernière heure</span><b>{waiting ? '…' : previewMode ? '—' : number(stats.lastHour)}</b></div>
        <div><span>24 heures</span><b>{waiting ? '…' : previewMode ? '—' : number(stats.last24h)}</b></div>
        <div><span>7 jours</span><b>{waiting ? '…' : previewMode ? '—' : number(stats.last7d)}</b></div>
      </div>
    </section>
    <div className="live-layout">
      <section className="panel live-audience-panel">
        <div className="panel-heading"><div><span className="eyebrow">ANALYSE</span><h2>Activité des utilisateurs</h2></div><span className="panel-meta">{waiting ? '…' : `${number(stats.totalUsers)} comptes`}</span></div>
        <div className="live-overview">
          <div className="live-ring-wrap">
            <div className="live-ring" style={{ '--live-pct': `${waiting ? 0 : active24Percent}%` }} role="img" aria-label={`${waiting ? 'Chargement' : `${active24Percent}% des comptes actifs sur 24 heures`}`}>
              <div className="live-ring-inner"><strong>{waiting ? '…' : `${active24Percent}%`}</strong><span>actifs 24 h</span></div>
            </div>
            <div className="live-ring-copy"><b>Comptes actifs</b><span>{waiting ? '…' : `${number(stats.last24h)} sur ${number(stats.totalUsers)}`}</span></div>
          </div>
          <div className="live-window-list">
            {windows.map((item) => {
              const percent = Math.max(0, Math.min(100, Math.round((item.value / totalUsers) * 100)))
              return <div className="live-window" key={item.key}>
                <div className="live-window-head"><span><b>{item.label}</b><small>{item.hint}</small></span><strong>{waiting ? '…' : number(item.value)}<em>{waiting ? '' : `${percent}%`}</em></strong></div>
                <div className="live-track"><span className={item.online ? 'is-online' : ''} style={{ width: `${item.value > 0 ? Math.max(2, percent) : 0}%` }} /></div>
              </div>
            })}
          </div>
        </div>
        <div className="live-mini-grid">
          <div><span>Nouveaux aujourd’hui</span><b>{waiting ? '…' : number(stats.newToday)}</b></div>
          <div><span>Nouveaux 7 jours</span><b>{waiting ? '…' : number(stats.new7d)}</b></div>
          <div><span>Nouveaux 30 jours</span><b>{waiting ? '…' : number(stats.new30d)}</b></div>
          <div><span>Comptes suspendus</span><b>{waiting ? '…' : number(stats.suspendedTotal)}</b></div>
        </div>
        {!!languages.length && <div className="live-languages">
          <span className="live-block-label">Langues actives (30 jours)</span>
          <div className="live-language-chips">
            {languages.map((item) => <span key={item.language}>{String(item.language || 'inconnu').toUpperCase()} <b>{number(item.count)}</b></span>)}
          </div>
        </div>}
      </section>
      <section className="panel live-list-panel">
        <div className="panel-heading"><div><span className="eyebrow">EN DIRECT</span><h2>Personnes connectées</h2></div><span className="live-count-badge"><span className="live-count-dot" />{waiting ? '…' : onlineUsers.length}</span></div>
        <label className="live-search"><Search size={14} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un nom ou un e-mail" aria-label="Rechercher un utilisateur connecté" /></label>
        {waiting ? <LoadingLine /> : filteredUsers.length ? (
          <div className="live-user-list">
            {filteredUsers.map((user) => {
              const initial = (user.name || user.email || '?').slice(0, 1).toUpperCase()
              return <button type="button" className="live-user-row" key={String(user._id)} onClick={() => setDetailBase(user)} aria-label={`Voir les détails de ${user.name || user.email}`}>
                <span className="live-user-avatar">{user.avatar ? <img src={user.avatar} alt="" /> : initial}<i className="live-user-online" aria-hidden="true" /></span>
                <div className="live-user-copy">
                  <b>{user.name || user.email}</b>
                  <span>{user.email}</span>
                  <small>
                    <em>{user.language ? String(user.language).toUpperCase() : '—'}</em>
                    {user.isSuperAdmin ? <em className="is-admin">Super Admin</em> : null}
                    {Number(user.businessCount || 0) > 0 ? <em>{number(user.businessCount)} boutique{Number(user.businessCount) > 1 ? 's' : ''}</em> : null}
                    {user.adminAccessStatus === 'suspended' ? <em className="is-suspended">Suspendu</em> : null}
                  </small>
                </div>
                <span className="live-user-side">
                  <span className="live-user-time"><span className="live-online-dot" /><time dateTime={user.lastActiveAt || undefined} title={shortDate(user.lastActiveAt, true)}>{relativeTime(user.lastActiveAt)}</time></span>
                  <ChevronRight size={14} className="live-user-chevron" aria-hidden="true" />
                </span>
              </button>
            })}
          </div>
        ) : <EmptyState title={onlineUsers.length ? 'Aucun résultat' : 'Personne connectée'} text={onlineUsers.length ? 'Essaie un autre nom ou e-mail.' : 'Aucun utilisateur n’a été actif dans les 5 dernières minutes.'} />}
        <p className="live-note">Un utilisateur est compté connecté quand son application a envoyé une requête dans les 5 dernières minutes. Clique sur une ligne pour voir sa fiche détaillée. Mise à jour automatique toutes les 15 secondes.</p>
      </section>
    </div>
    {detailBase && <div className="live-detail-backdrop" role="presentation" onClick={closeDetail}>
      <section className="live-detail-drawer" role="dialog" aria-modal="true" aria-label={`Détails de ${detailBase.name || detailBase.email || 'l’utilisateur'}`} onClick={(event) => event.stopPropagation()}>
        <header className="live-detail-head">
          <div className="live-detail-identity">
            <span className="live-user-avatar live-detail-avatar">{(detail?.name || detailBase.name || detailBase.email || '?').slice(0, 1).toUpperCase()}<i className="live-user-online" aria-hidden="true" /></span>
            <div>
              <span className="eyebrow">FICHE UTILISATEUR</span>
              <h2>{detail?.name || detailBase.name || 'Compte sans nom'}</h2>
              <p>{detail?.email || detailBase.email}</p>
            </div>
          </div>
          <button type="button" className="live-detail-close" onClick={closeDetail} aria-label="Fermer la fiche"><X size={17} /></button>
        </header>
        <div className="live-detail-tags">
          <em className={`live-detail-tag ${(detail?.adminAccessStatus || detailBase.adminAccessStatus) === 'suspended' ? 'is-suspended' : 'is-active'}`}>{(detail?.adminAccessStatus || detailBase.adminAccessStatus) === 'suspended' ? 'Suspendu' : 'Compte actif'}</em>
          <em className="live-detail-tag is-live"><span className="live-count-dot" />En ligne maintenant</em>
          {detailBase.isSuperAdmin ? <em className="live-detail-tag is-admin">Super Admin</em> : null}
          {detailBase.language ? <em className="live-detail-tag">{String(detailBase.language).toUpperCase()}</em> : null}
        </div>
        {detailError ? <ErrorBanner message={detailError} onRetry={() => setDetailReloadKey((key) => key + 1)} /> : detailLoading || !detail ? <LoadingLine /> : (
          <>
            <div className="live-detail-grid">
              <div><span><Phone size={12} /> Téléphone</span><b>{detail.phone || detailBase.phone || 'Non renseigné'}</b></div>
              <div><span>Langue</span><b>{detail.language ? String(detail.language).toUpperCase() : 'Non renseignée'}</b></div>
              <div><span>Inscrit le</span><b>{shortDate(detail.createdAt)}</b></div>
              <div><span>Dernière activité</span><b>{relativeTime(detail.lastActiveAt)}</b><small>{shortDate(detail.lastActiveAt, true)}</small></div>
            </div>
            <div className="live-detail-stats">
              <div><span>Boutiques liées</span><b>{number(detail.businesses?.length || 0)}</b></div>
              <div><span>Rendez-vous</span><b>{number((detail.statistics?.appointmentsSent || 0) + (detail.statistics?.appointmentsReceived || 0))}</b></div>
              <div><span>Messages</span><b>{number((detail.statistics?.messagesSent || 0) + (detail.statistics?.messagesReceived || 0))}</b></div>
              <div><span>Notifications</span><b>{number(detail.statistics?.notificationsTotal || 0)}</b><small>{number(detail.statistics?.notificationsUnread || 0)} non lue(s)</small></div>
            </div>
            {detail.adminAccessStatus === 'suspended' && <div className="live-detail-alert"><AlertTriangle size={15} /><div><b>Compte suspendu</b><span>{detail.adminAccessReason || 'Aucun motif indiqué.'}</span></div></div>}
            <div className="live-detail-businesses">
              <span className="live-block-label">Boutiques liées</span>
              {detail.businesses?.length ? detail.businesses.slice(0, 8).map((business) => (
                <div className="live-detail-business" key={String(business._id)}>
                  <span><b>{business.name || 'Boutique'}</b><small>{business.accessRole || 'Membre'}{business.isVerified ? ' · Vérifiée' : ''}</small></span>
                  {business.setupStatus ? <em>{business.setupStatus === 'ready' ? 'Prête' : business.setupStatus === 'draft' ? 'Brouillon' : 'Archivée'}</em> : null}
                </div>
              )) : <p className="live-detail-empty">Aucune boutique liée à ce compte.</p>}
            </div>
          </>
        )}
      </section>
    </div>}
  </div>
}

const STORE_DOWNLOAD_SETUP = {
  apple: {
    title: 'App Store Connect',
    subtitle: 'API officielle App Store Connect',
    icon: ShoppingBag,
    vars: [
      { name: 'APP_STORE_ISSUER_ID', hint: 'Issuer ID de la clé API (App Store Connect > Utilisateurs et accès > Intégrations).' },
      { name: 'APP_STORE_KEY_ID', hint: 'Key ID de la clé API.' },
      { name: 'APP_STORE_PRIVATE_KEY', hint: 'Contenu du fichier .p8, son base64, ou utiliser APP_STORE_PRIVATE_KEY_PATH en local.' },
      { name: 'APP_STORE_APP_ID', hint: 'ID numérique de l’app. Par défaut : 6783525610.' },
    ],
    steps: [
      'Dans App Store Connect, ouvre Utilisateurs et accès > Intégrations > API App Store Connect.',
      'Crée une clé avec le rôle Admin. Copie l’Issuer ID, le Key ID et le contenu du fichier .p8.',
      'Ajoute les variables dans le backend, puis redémarre-le.',
      'Actualise cette page. Les premiers rapports arrivent sous 24 à 48 h.',
    ],
  },
  google: {
    title: 'Google Play Console',
    subtitle: 'Rapports Cloud Storage',
    icon: Package,
    vars: [
      { name: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', hint: 'JSON du compte de service, ou utiliser _PATH, ou l’e-mail + la clé privée.' },
      { name: 'GOOGLE_PLAY_REPORTS_BUCKET', hint: 'Bucket des rapports du Play Console (ex. pubsite_prod_rev_…).' },
      { name: 'GOOGLE_PLAY_PACKAGE_NAME', hint: 'Nom du package Android. Par défaut : com.notificationapp.test.' },
    ],
    steps: [
      'Dans Google Cloud, active l’API Cloud Storage et crée une clé de compte de service.',
      'Dans Play Console > Utilisateurs et permissions, invite l’e-mail du compte de service avec l’accès aux rapports en masse.',
      'Ajoute le JSON du compte de service et le bucket des rapports dans le backend, puis redémarre-le.',
      'Vérifie le nom du package. Les rapports Google Play sont mensuels.',
    ],
  },
}

const COUNTRY_ALPHA3 = {
  FRA: 'FR', USA: 'US', CAN: 'CA', BEL: 'BE', CHE: 'CH', GBR: 'GB', DEU: 'DE', ESP: 'ES', ITA: 'IT', PRT: 'PT',
  NLD: 'NL', LUX: 'LU', CIV: 'CI', SEN: 'SN', CMR: 'CM', MLI: 'ML', BFA: 'BF', BEN: 'BJ', TGO: 'TG', GIN: 'GN',
  MAR: 'MA', DZA: 'DZ', TUN: 'TN', COD: 'CD', COG: 'CG', GAB: 'GA', MDG: 'MG', MUS: 'MU', HTI: 'HT', BRA: 'BR',
  IND: 'IN', JPN: 'JP', CHN: 'CN', AUS: 'AU', MEX: 'MX', ARG: 'AR',
}

function countryLabel(value) {
  const raw = String(value || '').trim()
  if (!raw) return 'Inconnu'
  const upper = raw.toUpperCase()
  const region = /^[A-Z]{2}$/.test(upper) ? upper : COUNTRY_ALPHA3[upper] || ''
  if (!region) return raw
  try {
    return new Intl.DisplayNames(['fr'], { type: 'region', fallback: 'code' }).of(region) || raw
  } catch (_) {
    return raw
  }
}

function storeDayValue(day, isApple) {
  return Math.max(0, Number(isApple ? (day.downloads ?? (Number(day.firstTimeDownloads || 0) + Number(day.redownloads || 0))) : day.installs) || 0)
}

function formatShare(value, total) {
  if (!total) return '—'
  const share = (value / total) * 100
  return `${share >= 10 ? Math.round(share) : Math.round(share * 10) / 10}%`
}

function StoreDownloadsPage({ tokenUser }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(!previewMode)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [showGuide, setShowGuide] = useState(false)
  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    setLoading(true)
    setError('')
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/store-downloads?refresh=${reloadKey ? 1 : 0}`, { token }))
      .then((result) => { if (active) setData(result.data) })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, reloadKey])
  const apple = data?.apple || {}
  const google = data?.google || {}
  const refresh = () => setReloadKey((key) => key + 1)
  const friendlyError = /not found|404/i.test(error || '')
    ? 'Route des téléchargements indisponible sur le backend déployé. Déploie le backend avec la route /admin/store-downloads, puis actualise.'
    : error
  const stateOf = (platform) => {
    if (previewMode) return 'not_configured'
    if (loading && !data) return 'loading'
    if (!data) return 'unavailable'
    return platform?.status || 'error'
  }
  const bothConfigured = ['ok', 'pending'].includes(stateOf(apple)) && ['ok', 'pending'].includes(stateOf(google))
  const updated = data?.generatedAt ? new Date(data.generatedAt) : null
  const updatedLabel = updated && !Number.isNaN(updated.getTime())
    ? new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(updated)
    : ''
  const statusLabel = (state) => ({
    ok: 'Connecté', pending: 'En attente', not_configured: 'Non configuré', error: 'Erreur', loading: 'Chargement', unavailable: 'Indisponible',
  }[state] || 'Erreur')
  const statusTone = (state) => (
    state === 'ok' ? 'ok' : state === 'pending' ? 'pending' : state === 'not_configured' || state === 'loading' ? 'idle' : 'danger'
  )
  const renderPill = (state) => <span className={`store-dl-pill ${statusTone(state)}`}><i />{statusLabel(state)}</span>

  const renderStoreCard = (key, platform) => {
    const config = STORE_DOWNLOAD_SETUP[key]
    const Icon = config.icon
    const state = stateOf(platform)
    const isApple = key === 'apple'
    const meta = isApple ? `App ID ${platform.appId || '6783525610'}` : (platform.packageName || 'com.notificationapp.test')
    const days = Array.isArray(platform.daily) ? platform.daily : []
    const lastDay = days[days.length - 1]
    const lastDayValue = lastDay ? storeDayValue(lastDay, isApple) : 0
    const dayValues = days.map((day) => storeDayValue(day, isApple))
    const bestIndex = dayValues.reduce((best, value, index, list) => (value > list[best] ? index : best), 0)
    const bestValue = dayValues[bestIndex] || 0
    const bestDayDate = days[bestIndex]?.date
    const averagePerDay = dayValues.length ? Math.round(dayValues.reduce((sum, value) => sum + value, 0) / dayValues.length) : 0
    const activeDays = dayValues.filter((value) => value > 0).length
    const stateCopy = {
      pending: { title: 'Rapports en cours de préparation', text: platform.message || 'Les données seront disponibles après le traitement par le store.' },
      not_configured: { title: 'Identifiants manquants', text: 'Ajoute les variables du guide ci-dessous, puis actualise.' },
      error: { title: 'Lecture impossible', text: platform.message || 'Vérifie les identifiants et réessaie.' },
      unavailable: { title: 'Service indisponible', text: 'Déploie le backend avec la nouvelle route, puis actualise.' },
    }[state] || { title: 'Aucune donnée', text: 'Aucune donnée disponible pour le moment.' }
    return (
      <article className={`store-dl-card store-dl-${key}`} key={key}>
        <div className="store-dl-card-head">
          <div className="store-dl-identity">
            <span className={`store-dl-icon ${key}`}><Icon size={19} /></span>
            <div><h2>{config.title}</h2><span>{meta}</span></div>
          </div>
          {renderPill(state)}
        </div>
        {state === 'loading' ? (
          <div className="store-dl-skeleton" aria-label="Chargement">
            <i className="store-dl-skeleton-value" /><i className="store-dl-skeleton-line" /><i /><i />
          </div>
        ) : state === 'ok' ? (
          <>
            <div className="store-dl-hero">
              <strong>{previewMode ? '—' : number(isApple ? platform.totalDownloads : platform.totalInstalls)}</strong>
              <div className="store-dl-hero-copy">
                <span>{isApple ? 'téléchargements sur la période' : 'installations sur la période'}</span>
                {lastDay && <small>Dernier jour · {lastDay.date} : <b>{number(lastDayValue)}</b></small>}
              </div>
            </div>
            <div className="store-dl-breakdown">
              {isApple ? (
                <>
                  <div><span>Premiers téléchargements</span><b>{number(platform.firstTimeDownloads)}</b></div>
                  <div><span>Retéléchargements</span><b>{number(platform.redownloads)}</b></div>
                </>
              ) : (
                <>
                  <div><span>Installations utilisateurs</span><b>{number(platform.totalUserInstalls)}</b></div>
                  <div><span>Désinstallations</span><b>{number(platform.totalUninstalls)}</b></div>
                </>
              )}
            </div>
            {days.length > 0 && (
              <div className="store-dl-kpis">
                <div><span>Moyenne / jour</span><b>{number(averagePerDay)}</b></div>
                <div><span>Meilleur jour</span><b>{number(bestValue)}</b><small>{bestDayDate || '—'}</small></div>
                <div><span>Jours actifs</span><b>{number(activeDays)}</b><small>sur {number(days.length)}</small></div>
              </div>
            )}
            {(() => {
              const days = Array.isArray(platform.daily) ? platform.daily : []
              if (!days.length) return null
              const series = days.map((day) => ({
                date: day.date,
                value: Math.max(0, Number(isApple ? (day.downloads ?? (Number(day.firstTimeDownloads || 0) + Number(day.redownloads || 0))) : day.installs) || 0),
              }))
              const maxValue = Math.max(1, ...series.map((item) => item.value))
              const chartTitle = isApple ? 'Téléchargements par jour' : 'Installations par jour'
              return (
                <div className="store-dl-chart">
                  <div className="store-dl-chart-head"><span>{chartTitle}</span><span>Max {number(maxValue)}</span></div>
                  <div className="store-dl-bars" role="img" aria-label={`${chartTitle} : ${series.map((item) => `${item.date} ${number(item.value)}`).join(', ')}`}>
                    {series.map((item) => (
                      <span
                        key={item.date}
                        className={`store-dl-bar ${item.value === 0 ? 'is-zero' : ''}`}
                        style={{ height: `${Math.max(4, Math.round((item.value / maxValue) * 100))}%` }}
                        title={`${item.date} : ${number(item.value)}`}
                      />
                    ))}
                  </div>
                  <div className="store-dl-chart-axis"><span>{series[0].date}</span><span>{series[series.length - 1].date}</span></div>
                </div>
              )
            })()}
            <div className="store-dl-foot">
              {platform.periodStart ? <span><CalendarDays size={12} /> {platform.periodStart} → {platform.periodEnd}</span> : <span>Période indisponible</span>}
              <span>{platform.daily?.length ? `${platform.daily.length} jours` : isApple ? '' : `${platform.reportCount || 0} rapport(s)`}</span>
            </div>
          </>
        ) : (
          <div className={`store-dl-state store-dl-state-${state}`}>
            <span className={`store-dl-state-icon ${statusTone(state)}`}>
              {state === 'pending' ? <Clock3 size={18} /> : state === 'unavailable' ? <Wifi size={18} /> : <AlertTriangle size={18} />}
            </span>
            <b>{stateCopy.title}</b>
            <p>{stateCopy.text}</p>
            {state === 'pending' && (
              <div className="store-dl-timeline">
                <span className="done"><Check size={11} /> Clé API validée</span>
                <span className="done"><Check size={11} /> Demande créée</span>
                <span className="waiting"><Clock3 size={11} /> Rapports sous 24–48 h</span>
              </div>
            )}
          </div>
        )}
      </article>
    )
  }

  const renderGuide = (key, platform) => {
    const config = STORE_DOWNLOAD_SETUP[key]
    const Icon = config.icon
    const state = stateOf(platform)
    const missing = new Set(platform?.missing || [])
    const open = state === 'not_configured' || state === 'error' || state === 'unavailable'
    return (
      <details className="store-dl-guide-card" open={open} key={key}>
        <summary>
          <span className="store-dl-identity">
            <span className={`store-dl-icon ${key}`}><Icon size={18} /></span>
            <span><b>{config.title}</b><small>{config.subtitle}</small></span>
          </span>
          <span className="store-dl-summary-right">{renderPill(state)}<ChevronDown size={15} className="store-dl-chevron" /></span>
        </summary>
        <div className="store-dl-guide-body">
          <div className="store-dl-block">
            <span className="store-dl-label">Variables backend</span>
            <div className="store-dl-vars">
              {config.vars.map((item) => (
                <div className="store-dl-var" key={item.name}>
                  <div className="store-dl-var-head">
                    <code>{item.name}</code>
                    {missing.has(item.name) && <span className="store-dl-missing">Manquant</span>}
                  </div>
                  <p>{item.hint}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="store-dl-block">
            <span className="store-dl-label">Étapes de connexion</span>
            <ol className="store-dl-steps">
              {config.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </div>
        </div>
      </details>
    )
  }

  const showCards = previewMode || loading && !data || Boolean(data)
  const countryPlatforms = [
    { key: 'apple', label: 'App Store', status: stateOf(apple), total: Number(apple.totalDownloads || 0), valueKey: 'downloads', countries: Array.isArray(apple.countries) ? apple.countries : [], note: 'Top territoires sur la période' },
    { key: 'google', label: 'Play Store', status: stateOf(google), total: Number(google.totalInstalls || 0), valueKey: 'installs', countries: Array.isArray(google.countries) ? google.countries : [], note: google.countryMonths ? `Top pays · ${google.countryMonths} dernier(s) mois` : 'Top pays' },
  ]
  const hasCountries = Boolean(data) && countryPlatforms.some((platform) => platform.status === 'ok' && platform.countries.length > 0)

  return <div className="store-dl-page">
    <PageHeading eyebrow="DIFFUSION DE L’APP" title="Téléchargements des stores" description="Statistiques App Store et Google Play via les API officielles." action={<div className="store-dl-actions"><span className="store-dl-updated"><span className="store-dl-update-dot" />{updatedLabel ? `Mis à jour à ${updatedLabel}` : 'Actualisation auto'}</span><button className="secondary-button" onClick={refresh} disabled={loading}><RefreshCw size={15} /> Actualiser</button></div>} />
    {friendlyError && !previewMode && <ErrorBanner message={friendlyError} onRetry={refresh} />}
    {showCards && <div className="store-dl-summary-grid">
      {renderStoreCard('apple', apple)}
      {renderStoreCard('google', google)}
    </div>}
    {hasCountries && (
      <section className="store-dl-countries">
        <div className="store-dl-section-head">
          <div><span className="eyebrow">RÉPARTITION GÉOGRAPHIQUE</span><h2>Top pays et territoires</h2></div>
          <span className="panel-meta">Données fournies par Apple et Google</span>
        </div>
        <div className="store-dl-country-grid">
          {countryPlatforms.filter((platform) => platform.status === 'ok').map((platform) => {
            const maxValue = Math.max(1, ...platform.countries.map((item) => Number(item[platform.valueKey] || 0)))
            return <article className={`store-dl-country-card ${platform.key}`} key={platform.key}>
              <div className="store-dl-country-head">
                <span><b>{platform.label}</b><small>{platform.note}</small></span>
                <strong>{platform.countries.length ? `${number(platform.countries.length)} pays` : '—'}</strong>
              </div>
              {platform.countries.length ? (
                <div className="store-dl-country-list">
                  {platform.countries.slice(0, 8).map((item, index) => {
                    const value = Number(item[platform.valueKey] || 0)
                    return <div className="store-dl-country-row" key={item.country}>
                      <span className="store-dl-country-rank">{index + 1}</span>
                      <span className="store-dl-country-name">{countryLabel(item.country)}</span>
                      <span className="store-dl-country-track"><i style={{ width: `${Math.max(3, Math.round((value / maxValue) * 100))}%` }} /></span>
                      <b>{number(value)}</b>
                      <small>{formatShare(value, platform.total)}</small>
                    </div>
                  })}
                </div>
              ) : <p className="store-dl-country-empty">Aucune donnée par pays pour le moment.</p>}
            </article>
          })}
        </div>
      </section>
    )}
    {bothConfigured && !showGuide && (
      <button type="button" className="store-dl-guide-toggle" onClick={() => setShowGuide(true)}>
        <KeyRound size={14} /> Afficher la configuration des identifiants
      </button>
    )}
    {(!bothConfigured || showGuide) && (
      <section className="store-dl-guide">
        <div className="store-dl-section-head">
          <div><span className="eyebrow">CONFIGURATION</span><h2>Identifiants et étapes de connexion</h2></div>
          <div className="store-dl-guide-actions">
            <span className="panel-meta">Variables d’environnement du backend</span>
            {bothConfigured && <button type="button" className="store-dl-guide-hide" onClick={() => setShowGuide(false)}>Masquer</button>}
          </div>
        </div>
        <div className="store-dl-guide-grid">
          {renderGuide('apple', apple)}
          {renderGuide('google', google)}
        </div>
      </section>
    )}
  </div>
}

function OverviewPage({ tokenUser, onReviewBusinesses, onReviewModeration, onReviewSupport }) {
  const [data, setData] = useState(null)
  const [events, setEvents] = useState([])
  const [support, setSupport] = useState(null)
  const [error, setError] = useState('')
  const [revision, reload] = useReload()
  const [loading, setLoading] = useState(!previewMode)
  const [attentionSelection, setAttentionSelection] = useState('businesses')
  useEffect(() => {
    if (previewMode) return undefined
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
  const attentionTotal = Number(totals.unverifiedCompanies || 0) + Number(totals.pendingReports || 0) + Number(support?.urgent || 0)
  const attentionOptions = [
    { id: 'businesses', label: 'Boutiques à vérifier', description: 'Revoir les dossiers non vérifiés.', count: totals.unverifiedCompanies || 0, icon: Building2, tone: 'amber', onOpen: onReviewBusinesses },
    { id: 'moderation', label: 'Signalements en attente', description: 'Examiner les contenus signalés.', count: totals.pendingReports || 0, icon: ShieldCheck, tone: 'coral', onOpen: onReviewModeration },
    { id: 'support', label: 'Demandes urgentes', description: 'Intervenir dans la file Support.', count: support?.urgent || 0, icon: Headset, tone: 'red', onOpen: onReviewSupport },
  ]
  const selectedAttention = attentionOptions.find((option) => option.id === attentionSelection) || attentionOptions[0]
  return <>
    <PageHeading eyebrow="PLATFORM MONITORING" title="Overview" description="GoOn operational indicators at a glance." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    {error && !previewMode && <ErrorBanner message={error} onRetry={reload} />}
    <div className="metrics-grid">
      <MetricCard label="Users" value={previewMode ? '—' : (loading ? '…' : number(totals.users))} note="Registered accounts" icon={Users} tone="mint" />
      <MetricCard label="Businesses" value={previewMode ? '—' : (loading ? '…' : number(totals.companies))} note="All categories" icon={Building2} tone="blue" />
      <MetricCard label="Appointments" value={previewMode ? '—' : (loading ? '…' : number(totals.appointments))} note="Platform total" icon={Clock3} tone="coral" />
      <MetricCard label="Customers" value={previewMode ? '—' : (loading ? '…' : number(totals.customers))} note="Registered by businesses" icon={ShoppingBag} tone="yellow" />
    </div>
    <section className="attention-panel" aria-labelledby="attention-heading">
      <div className="attention-panel-heading"><div><span className="eyebrow">PRIORITÉS</span><h2 id="attention-heading">À traiter</h2></div><span>{previewMode || loading ? '—' : number(attentionTotal)} en attente</span></div>
      <div className="attention-selection">
        <div className="attention-select"><span>Choisir une file</span><FilterDropdown className="attention-filter" label="Choisir une file" value={attentionSelection} options={attentionOptions.map((option) => ({ value: option.id, label: `${option.label} · ${previewMode ? '—' : loading ? '…' : number(option.count)}` }))} onChange={setAttentionSelection} /></div>
        <div className="attention-selected-row"><span className={`attention-icon ${selectedAttention.tone}`}><selectedAttention.icon size={16} /></span><span className="attention-copy"><b>{selectedAttention.label}</b><small>{selectedAttention.description}</small></span><strong>{previewMode ? '—' : loading ? '…' : number(selectedAttention.count)}</strong><button type="button" className="secondary-button" onClick={selectedAttention.onOpen} disabled={previewMode || loading || !selectedAttention.count}>Ouvrir la file <ArrowUpRight size={14} /></button></div>
      </div>
      {!previewMode && !loading && !attentionTotal && <p className="attention-clear"><Check size={14} /> Aucune action prioritaire en attente.</p>}
    </section>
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

function SubscriptionsPage({ tokenUser }) {
  const [items, setItems] = useState([])
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [actionReason, setActionReason] = useState('')
  const [actionBusyId, setActionBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [revision, reload] = useReload()
  const [graceForm, setGraceForm] = useState(null)

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenUser.getIdToken().then((token) => apiRequest('/admin/subscriptions', { token }))
      .then((result) => { if (active) { setItems(result.data || []); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])

  const query = search.trim().toLowerCase()
  const visibleItems = items.filter((item) => (!status || (status === 'grace' ? item.graceActive : item.status === status))
    && (!query || [item.displayName, item.accountName, item.plan, item.effectivePlan, item.targetType].some((value) => String(value || '').toLowerCase().includes(query))))
  const activeCount = items.filter((item) => item.graceActive || ['active', 'trialing'].includes(item.status)).length
  const endingCount = items.filter((item) => item.cancelAtPeriodEnd).length
  const stripeCount = items.filter((item) => item.stripeManaged).length

  async function saveGrace(event) {
    event.preventDefault()
    if (!graceForm || actionBusyId) return
    if (!window.confirm(`Accorder ${graceForm.plan} pendant ${graceForm.days} jours à ${graceForm.email} ? Aucun paiement ne sera déclenché.`)) return
    setActionBusyId('grace-grant')
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest('/admin/subscriptions/grace', { token, method: 'POST', body: { ...graceForm, days: Number(graceForm.days) } })
      setGraceForm(null)
      setNotice('Période de grâce accordée. Le compte peut accéder à GoOn Pro sans paiement jusqu’à son échéance.')
      setLoading(true)
      reload()
    } catch (actionError) { setError(actionError.message) } finally { setActionBusyId('') }
  }

  async function revokeGrace(item) {
    if (actionBusyId || actionReason.trim().length < 8) return
    if (!window.confirm(`Révoquer la période de grâce de ${item.displayName} ? Son éventuel abonnement payant restera inchangé.`)) return
    setActionBusyId(item.targetId)
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest(`/admin/subscriptions/grace/${encodeURIComponent(item.targetId)}`, { token, method: 'DELETE', body: { reason: actionReason.trim() } })
      setNotice('Période de grâce révoquée.')
      setLoading(true)
      reload()
    } catch (actionError) { setError(actionError.message) } finally { setActionBusyId('') }
  }

  async function changeSubscription(item) {
    const reason = actionReason.trim()
    if (!item.stripeManaged || !['active', 'trialing'].includes(item.status) || reason.length < 8 || actionBusyId) return
    const action = item.cancelAtPeriodEnd ? 'resume' : 'cancel'
    const actionLabel = action === 'cancel' ? 'schedule cancellation at period end for' : 'resume billing for'
    if (!window.confirm(`Confirm ${actionLabel} ${item.displayName}? This change will be logged.`)) return
    setActionBusyId(item.targetId)
    setError('')
    setNotice('')
    let sessionId = ''
    try {
      const token = await tokenUser.getIdToken()
      const session = await apiRequest('/admin/assistance-sessions', {
        token,
        method: 'POST',
        body: { targetType: item.targetType, targetId: item.targetId, reason },
      })
      sessionId = session.data?.id || ''
      const result = await apiRequest(`/admin/subscriptions/${item.targetType}/${item.targetId}/${action}`, {
        token,
        method: 'PATCH',
        assistanceSessionId: sessionId,
      })
      setItems((current) => current.map((entry) => entry.targetId === item.targetId && entry.targetType === item.targetType
        ? { ...entry, ...result.data }
        : entry))
      setNotice(action === 'cancel' ? 'Cancellation scheduled at period end.' : 'Subscription billing resumed.')
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      if (sessionId) {
        try {
          const token = await tokenUser.getIdToken()
          await apiRequest(`/admin/assistance-sessions/${sessionId}`, { token, method: 'DELETE' })
        } catch (cleanupError) {
          setError((current) => current || cleanupError.message)
        }
      }
      setActionBusyId('')
    }
  }

  return <>
    <PageHeading eyebrow="REVENUE OPERATIONS" title="Subscriptions" description="Review account and business plans, billing state, and renewal dates." action={<div className="page-heading-actions"><button className="primary-button" disabled={previewMode || Boolean(actionBusyId)} onClick={() => { setGraceForm({ email: '', plan: 'starter', days: 7, reason: '' }); setError(''); setNotice('') }}><Plus size={15} /> Accorder une période de grâce</button><button className="secondary-button" onClick={reload} disabled={loading || Boolean(actionBusyId)}><RefreshCw size={15} /> Actualiser</button></div>} />
    {graceForm && <form className="catalog-type-editor" onSubmit={saveGrace}>
      <div className="catalog-editor-heading"><b>Accès Pro temporaire sans paiement</b><button type="button" className="icon-button" title="Fermer" aria-label="Fermer la période de grâce" disabled={Boolean(actionBusyId)} onClick={() => setGraceForm(null)}><X size={15} /></button></div>
      <div className="catalog-type-fields">
        <label>E-mail du compte GoOn<input type="email" autoComplete="off" required maxLength={254} value={graceForm.email} onChange={(event) => setGraceForm({ ...graceForm, email: event.target.value })} /></label>
        <label>Formule<FilterDropdown className="grace-plan-select" label="Formule" value={graceForm.plan} options={[{ value: 'starter', label: 'Starter' }, { value: 'growth', label: 'Growth' }, { value: 'business', label: 'Business' }]} onChange={(value) => setGraceForm({ ...graceForm, plan: value })} /></label>
        <label>Durée en jours<input type="number" required min={1} max={90} step={1} value={graceForm.days} onChange={(event) => setGraceForm({ ...graceForm, days: event.target.value })} /></label>
        <label className="grace-reason-field">Motif administratif<input required minLength={8} maxLength={500} value={graceForm.reason} onChange={(event) => setGraceForm({ ...graceForm, reason: event.target.value })} /></label>
      </div>
      <div className="catalog-editor-actions"><span /><button type="button" className="secondary-button" disabled={Boolean(actionBusyId)} onClick={() => setGraceForm(null)}>Annuler</button><button className="primary-button" disabled={Boolean(actionBusyId)}><Save size={15} /> {actionBusyId === 'grace-grant' ? 'En cours…' : 'Accorder l’accès'}</button></div>
    </form>}
    <div className="metrics-grid">
      <MetricCard label="Total subscriptions" value={previewMode ? '—' : loading ? '…' : number(items.length)} note="Business and account plans" icon={Activity} tone="blue" />
      <MetricCard label="Active or trialing" value={previewMode ? '—' : loading ? '…' : number(activeCount)} note="Currently in service" icon={Check} tone="mint" />
      <MetricCard label="Ending at period end" value={previewMode ? '—' : loading ? '…' : number(endingCount)} note="Cancellation scheduled" icon={Clock3} tone="coral" />
      <MetricCard label="Stripe managed" value={previewMode ? '—' : loading ? '…' : number(stripeCount)} note="Provider-managed plans" icon={CreditCard} tone="yellow" />
    </div>
    <section className="panel table-panel">
      <div className="table-toolbar"><div className="table-count"><strong>{previewMode ? '—' : number(visibleItems.length)}</strong> subscriptions</div><div className="module-filters"><label className="module-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search account or plan" /></label><FilterDropdown className="subscription-status-filter" label="Filter by status" value={status} options={[{ value: '', label: 'All statuses' }, { value: 'grace', label: 'Période de grâce' }, { value: 'active', label: 'Active' }, { value: 'trialing', label: 'Trialing' }, { value: 'past_due', label: 'Past due' }, { value: 'cancelled', label: 'Cancelled' }]} onChange={setStatus} /></div></div>
      {error && !previewMode && <ErrorBanner message={error} onRetry={reload} />}
      {notice && <div className="success-notice" role="status">{notice}</div>}
      {previewMode ? <EmptyState title="Preview without data" text="Connect the admin API to review subscriptions." /> : <><label className="subscription-reason">Reason required for a subscription change<input value={actionReason} onChange={(event) => setActionReason(event.target.value)} minLength="8" maxLength="500" placeholder="Explain the requested change" /></label><div className="table-scroll"><table><thead><tr><th>ACCOUNT</th><th>PLAN</th><th>STATUS</th><th>BILLING</th><th>RENEWAL</th><th>PROVIDER</th><th>ACTION</th></tr></thead><tbody>
        {visibleItems.map((item) => <tr key={`${item.targetType}-${item.targetId}`}><td><div className="module-primary-cell"><b>{item.displayName}</b><small>{item.targetType === 'company' ? 'Business' : 'Account'} · {item.accountName}</small></div></td><td><span className="type-label">{humanize(item.graceActive ? item.effectivePlan : item.plan)}</span></td><td>{item.graceActive ? <span className="status-tag good">Période de grâce</span> : <StatusTag value={item.cancelAtPeriodEnd ? 'ending' : item.status} />}</td><td>{item.graceActive ? 'Sans paiement' : humanize(item.billingCycle || '—')}</td><td>{shortDate(item.graceActive ? item.gracePeriod?.endsAt : item.currentPeriodEnd || item.trialEndsAt)}</td><td>{item.stripeManaged ? <span className="status-tag good">Stripe</span> : <span className="status-tag">Manual</span>}</td><td>{item.graceActive ? <button className="secondary-button" disabled={actionReason.trim().length < 8 || Boolean(actionBusyId)} onClick={() => revokeGrace(item)}>{actionBusyId === item.targetId ? 'En cours…' : 'Révoquer la grâce'}</button> : item.stripeManaged && ['active', 'trialing'].includes(item.status) ? <button className="secondary-button" disabled={actionReason.trim().length < 8 || Boolean(actionBusyId)} onClick={() => changeSubscription(item)}>{actionBusyId === item.targetId ? 'Saving…' : item.cancelAtPeriodEnd ? 'Resume' : 'Cancel at period end'}</button> : <span className="table-subtle">No provider action</span>}</td></tr>)}
        {loading && <tr><td colSpan="7"><LoadingLine /></td></tr>}
        {!loading && !error && !visibleItems.length && <tr><td colSpan="7"><EmptyState title="No subscriptions found" text="Adjust the search or status filter." /></td></tr>}
      </tbody></table></div></>}
    </section>
  </>
}

function RewardsPage({ tokenUser }) {
  const [rule, setRule] = useState({ enabled: false, pointsPerMajorUnit: 1, maxPointsPerOrder: 10000 })
  const [analytics, setAnalytics] = useState({ totals: { userCount: 0, availablePoints: 0, lifetimeEarnedPoints: 0, lifetimeSpentPoints: 0 }, accounts: [], transactions: [] })
  const [loading, setLoading] = useState(!previewMode)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, reload] = useReload()
  const exampleRate = Number(rule.pointsPerMajorUnit)
  const exampleCap = Number(rule.maxPointsPerOrder)
  const validExample = Number.isSafeInteger(exampleRate) && exampleRate >= 1 && exampleRate <= 1000 && Number.isSafeInteger(exampleCap) && exampleCap >= 1 && exampleCap <= 10000000

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenUser.getIdToken().then((token) => Promise.all([
      apiRequest('/admin/rewards/rules', { token }),
      apiRequest('/admin/rewards/analytics', { token }),
    ])).then(([ruleResult, analyticsResult]) => {
      if (active) {
        setRule(ruleResult.data)
        setAnalytics(analyticsResult.data)
      }
    }).catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])

  async function saveRule(event) {
    event.preventDefault()
    if (saving || loading) return
    const next = { ...rule, pointsPerMajorUnit: Number(rule.pointsPerMajorUnit), maxPointsPerOrder: Number(rule.maxPointsPerOrder) }
    if (next.enabled && !window.confirm('This enables GoOn-wide points for newly paid eligible orders and online appointments. No points are awarded retroactively. Continue?')) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/admin/rewards/rules/paid_order', { token, method: 'PATCH', body: next })
      setRule(result.data)
      setNotice('GoOn Rewards earning rule saved and audited.')
    } catch (saveError) { setError(saveError.message) }
    finally { setSaving(false) }
  }

  return <>
    <PageHeading eyebrow="LOYALTY PLATFORM" title="GoOn Rewards" description="Configure the first global earn rule. Merchant loyalty balances remain separate." action={<button className="secondary-button" onClick={reload} disabled={loading || saving}><RefreshCw size={15} /> Refresh</button>} />
    {error && !previewMode && <ErrorBanner message={error} onRetry={() => { setError(''); reload() }} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    {previewMode ? <EmptyState title="Preview without data" text="Connect the admin API to configure GoOn Rewards." /> : <form className="catalog-type-editor rewards-rule-editor" onSubmit={saveRule}>
      <div className="catalog-editor-heading"><b>Paid order and appointment earning rule</b><span className={rule.enabled ? 'status-tag good' : 'status-tag'}>{rule.enabled ? 'Enabled' : 'Disabled'}</span></div>
      <p className="rewards-rule-note">Points are added after eligible orders and online appointments are fully paid, excluding order tips and delivery fees. Each payment is processed once. Existing merchant loyalty points are unaffected.</p>
      <div className="catalog-type-fields rewards-rule-fields">
        <div className="rewards-rule-field">
          <label htmlFor="rewards-rate">Earning rate</label>
          <div className="rewards-input-wrap"><input id="rewards-rate" type="number" min="1" max="1000" step="1" required aria-describedby="rewards-rate-help" value={rule.pointsPerMajorUnit} onChange={(event) => setRule({ ...rule, pointsPerMajorUnit: event.target.value })} /><span aria-hidden="true">pts / unit</span></div>
          <p id="rewards-rate-help">Points per currency unit; results round down.</p>
        </div>
        <div className="rewards-rule-field">
          <label htmlFor="rewards-cap">Maximum per payment</label>
          <div className="rewards-input-wrap"><input id="rewards-cap" type="number" min="1" max="10000000" step="1" required aria-describedby="rewards-cap-help" value={rule.maxPointsPerOrder} onChange={(event) => setRule({ ...rule, maxPointsPerOrder: event.target.value })} /><span aria-hidden="true">pts</span></div>
          <p id="rewards-cap-help">Limit for each eligible order or appointment.</p>
        </div>
      </div>
      <div className="rewards-example" aria-live="polite"><span>Example</span><strong>{validExample ? `10 currency units = ${Math.min(10 * exampleRate, exampleCap).toLocaleString('en-US')} points` : 'Enter valid values to see an example.'}</strong><small>Based on the eligible amount, subject to the limit.</small></div>
      <div className="catalog-editor-actions rewards-rule-actions"><label className="catalog-active-toggle"><input type="checkbox" checked={rule.enabled} onChange={(event) => setRule({ ...rule, enabled: event.target.checked })} /> Enable for future eligible payments</label><span /><button className="primary-button" disabled={saving || loading}><Save size={15} /> {saving ? 'Saving…' : 'Save rule'}</button></div>
    </form>}
    <RewardsRecoveryPanel tokenUser={tokenUser} />
    <RewardsClaimsPanel tokenUser={tokenUser} />
    {!previewMode && !loading && <>
      <div className="user-stats-grid" style={{ marginTop: 14 }}>
        <div className="metric-card"><div className="metric-icon good"><Users size={18} /></div><small>WALLET HOLDERS</small><b>{analytics.totals.userCount}</b></div>
        <div className="metric-card"><div className="metric-icon"><Gift size={18} /></div><small>AVAILABLE POINTS</small><b>{analytics.totals.availablePoints}</b></div>
        <div className="metric-card"><div className="metric-icon good"><ArrowUpRight size={18} /></div><small>LIFETIME EARNED</small><b>{analytics.totals.lifetimeEarnedPoints}</b></div>
        <div className="metric-card"><div className="metric-icon"><ShoppingBag size={18} /></div><small>LIFETIME SPENT</small><b>{analytics.totals.lifetimeSpentPoints}</b></div>
      </div>
      <section className="panel table-panel" style={{ marginTop: 14 }}>
        <div className="table-toolbar"><div className="table-count"><strong>{analytics.accounts.length}</strong> wallet holders</div></div>
        <div className="table-scroll"><table><thead><tr><th>USER</th><th>AVAILABLE</th><th>EARNED</th><th>SPENT</th></tr></thead><tbody>
          {analytics.accounts.map((account) => <tr key={String(account.user?._id || account.user?.email)}><td><div className="module-primary-cell"><b>{account.user?.name || 'Unknown user'}</b><small>{account.user?.email || '—'}</small></div></td><td>{account.availablePoints}</td><td>{account.lifetimeEarnedPoints}</td><td>{account.lifetimeSpentPoints}</td></tr>)}
          {!analytics.accounts.length && <tr><td colSpan="4"><span className="table-subtle">No GoOn Rewards wallet activity yet.</span></td></tr>}
        </tbody></table></div>
      </section>
      <section className="panel table-panel" style={{ marginTop: 14 }}>
        <div className="table-toolbar"><div className="table-count"><strong>{analytics.transactions.length}</strong> recent reward transactions</div></div>
        <div className="table-scroll"><table><thead><tr><th>USER</th><th>TYPE</th><th>POINTS</th><th>COMMERCIAL SOURCE</th><th>DATE</th></tr></thead><tbody>
          {analytics.transactions.map((tx) => <tr key={String(tx._id)}><td><div className="module-primary-cell"><b>{tx.user?.name || 'Unknown user'}</b><small>{tx.user?.email || '—'}</small></div></td><td>{tx.type}</td><td>{tx.points}</td><td><div className="module-primary-cell"><b>{tx.order?.company?.name || tx.appointment?.company?.name || tx.sourceType}</b><small>{tx.order?.orderNumber || (tx.appointment ? `Appointment · ${tx.sourceId}` : tx.sourceId)}</small></div></td><td>{tx.createdAt ? new Date(tx.createdAt).toLocaleString() : '—'}</td></tr>)}
          {!analytics.transactions.length && <tr><td colSpan="5"><span className="table-subtle">No GoOn Rewards transactions yet.</span></td></tr>}
        </tbody></table></div>
      </section>
    </>}
  </>
}

const RECOVERY_STATUS_LABELS = { running: 'En cours', completed: 'Terminé', interrupted: 'Interrompu', failed: 'Échoué' }
const RECOVERY_ITEM_LABELS = { credited: 'Attribuée', already_rewarded: 'Déjà attribuée', skipped: 'Ignorée', failed: 'Échouée' }
const RECOVERY_ITEM_FILTERS = [
  { value: '', label: 'Toutes les opérations' },
  { value: 'credited', label: 'Attribuées' },
  { value: 'already_rewarded', label: 'Déjà attribuées' },
  { value: 'skipped', label: 'Ignorées' },
  { value: 'failed', label: 'Échouées' },
]
const RECOVERY_ERROR_LABELS = {
  ALREADY_REWARDED: 'Points déjà attribués', SOURCE_NOT_ELIGIBLE: 'Opération non éligible', SOURCE_NOT_FOUND: 'Source introuvable',
  INVALID_SOURCE: 'Source invalide', USER_NOT_FOUND: 'Utilisateur introuvable', ACCOUNT_ERROR: 'Compte de points indisponible',
  TRANSACTION_ERROR: 'Écriture atomique impossible', DAILY_LIMIT_REACHED: 'Plafond journalier atteint',
  CONCURRENT_MODIFICATION: 'Modification concurrente', DATABASE_ERROR: 'Erreur de base de données', UNKNOWN_ERROR: 'Erreur technique',
}

function RewardsClaimsPanel({ tokenUser }) {
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ claims: [], pagination: { page: 1, pages: 1, total: 0 } })
  const [loading, setLoading] = useState(!previewMode)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState(null)
  const [message, setMessage] = useState('')
  const [addPoints, setAddPoints] = useState(false)
  const [busy, setBusy] = useState('')

  const load = async () => {
    if (previewMode) return
    setLoading(true)
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest(`/admin/rewards/points-claims${queryString({ status, q: search, page, limit: 10 })}`, { token })
      setData(result.data || { claims: [], pagination: { page: 1, pages: 1, total: 0 } })
      setError('')
    } catch (requestError) { setError(requestError.message || 'Impossible de charger les demandes.') } finally { setLoading(false) }
  }

  useEffect(() => { load() }, [status, page])

  const decide = async (action) => {
    if (!selected || busy) return
    setBusy(action)
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest(`/admin/rewards/points-claims/${encodeURIComponent(selected._id)}/resolve`, {
        token, method: 'POST',
        body: { action, addPoints: action === 'resolve' && addPoints, message },
      })
      setNotice(action === 'reject' ? 'Demande refusée et audit enregistré.' : `Demande résolue${result.data?.outcome === 'points_added' ? ', points ajoutés' : ''} et audit enregistré.`)
      setSelected(null); setMessage(''); setAddPoints(false)
      await load()
    } catch (requestError) { setError(requestError.message || 'Impossible de traiter cette demande.') } finally { setBusy('') }
  }

  const openClaim = (claim) => { setSelected(claim); setMessage(''); setAddPoints(false) }
  const pages = Math.max(1, data.pagination?.pages || 1)

  return <section className="panel recovery-panel">
    <div className="table-toolbar"><div className="table-count"><strong>Demandes de vérification</strong> · points manquants</div><button className="secondary-button" onClick={load} disabled={loading}><RefreshCw size={15} /> Actualiser</button></div>
    {error && <ErrorBanner message={error} onRetry={load} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    <div className="catalog-type-fields rewards-rule-fields">
      <div className="rewards-rule-field"><label htmlFor="claims-status">Statut</label><select id="claims-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}><option value="">Tous</option><option value="pending">En attente</option><option value="in_review">En cours</option><option value="resolved">Résolues</option><option value="rejected">Refusées</option></select></div>
      <form className="rewards-rule-field" onSubmit={(event) => { event.preventDefault(); setPage(1); load() }}><label htmlFor="claims-search">Recherche</label><input id="claims-search" type="search" placeholder="Référence ou identifiant" value={search} onChange={(event) => setSearch(event.target.value)} /><button className="secondary-button" type="submit" disabled={loading}>Chercher</button></form>
    </div>
    {loading ? <p className="table-subtle">Chargement…</p> : <div className="table-scroll"><table><thead><tr><th>DATE</th><th>CLIENT</th><th>RÉFÉRENCE</th><th>SOURCE</th><th>STATUT</th><th /></tr></thead><tbody>
      {data.claims.map((claim) => {
        const client = claim.userId?.name || claim.userId?.email || '—'
        return <tr key={String(claim._id)}>
          <td>{shortDate(claim.createdAt, true)}</td>
          <td><div className="module-primary-cell"><b>{client}</b><small>{String(claim.userId?._id || claim.userId || '')}</small></div></td>
          <td>{claim.reference || '—'}</td>
          <td>{claim.sourceType === 'order' ? 'Commande' : 'Rendez-vous'} · {number(claim.amountMinor)} {claim.currency}</td>
          <td><StatusTag value={claim.status} label={claim.status} /></td>
          <td><button className="secondary-button" onClick={() => openClaim(claim)}>Détails</button></td>
        </tr>
      })}
      {!data.claims.length && <tr><td colSpan="6"><span className="table-subtle">Aucune demande.</span></td></tr>}
    </tbody></table></div>}
    <div className="table-toolbar"><span className="table-subtle">{number(data.pagination?.total || 0)} demande(s) · page {page} / {pages}</span><div className="catalog-editor-actions"><button className="secondary-button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button><button className="secondary-button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Suivant</button></div></div>
    {selected && <div className="recovery-preview">
      <div className="recovery-preview-head"><div><b>{selected.reference || 'Demande'} · {selected.sourceType === 'order' ? 'commande' : 'rendez-vous'}</b><small>Créée le {shortDate(selected.createdAt, true)}</small></div><StatusTag value={selected.status} label={selected.status} /></div>
      <p className="rewards-rule-note">Client : {selected.userId?.name || selected.userId?.email || String(selected.userId?._id || selected.userId || '—')} · Montant {number(selected.amountMinor)} {selected.currency}</p>
      {selected.description && <p className="rewards-rule-note">{selected.description}</p>}
      <div className="recovery-last"><span>Historique</span></div>
      <ul className="recovery-list">{(selected.updates || []).map((update, index) => <li key={index}><b>{update.status}</b> · {shortDate(update.at, true)}{update.message ? ` · ${update.message}` : ''}</li>)}{!(selected.updates || []).length && <li className="table-subtle">Aucun historique.</li>}</ul>
      <div className="rewards-rule-field"><label htmlFor="claim-message">Commentaire de décision</label><textarea id="claim-message" rows="3" maxLength="500" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Explique la décision. Ce texte est envoyé au client et conservé dans l’audit." /></div>
      <label className="catalog-active-toggle"><input type="checkbox" checked={addPoints} onChange={(event) => setAddPoints(event.target.checked)} /> Ajouter les points avec le moteur Rewards (calcul serveur)</label>
      <div className="catalog-editor-actions"><button className="secondary-button" onClick={() => setSelected(null)}>Fermer</button><button className="secondary-button" disabled={!!busy} onClick={() => decide('reject')}>{busy === 'reject' ? 'Refus…' : 'Rejeter'}</button><button className="primary-button" disabled={!!busy} onClick={() => decide('resolve')}>{busy === 'resolve' ? 'Traitement…' : 'Résoudre'}</button></div>
    </div>}
  </section>
}

function RewardsRecoveryPanel({ tokenUser }) {
  const [history, setHistory] = useState({ runs: [], totals: { runs: 0, creditedPoints: 0, credited: 0, scanned: 0, failed: 0 }, lastRun: null, pagination: { page: 1, pages: 1, total: 0 } })
  const [historyPage, setHistoryPage] = useState(1)
  const [loadingHistory, setLoadingHistory] = useState(!previewMode)
  const [historyError, setHistoryError] = useState('')
  const [sinceDays, setSinceDays] = useState('30')
  const [limit, setLimit] = useState('50')
  const [preview, setPreview] = useState(null)
  const [previewError, setPreviewError] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [runBusy, setRunBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)
  const [detail, setDetail] = useState(null)
  const [detailBusy, setDetailBusy] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [detailStatus, setDetailStatus] = useState('')

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    setLoadingHistory(true)
    tokenUser.getIdToken().then((token) => apiRequest(`/admin/rewards/recovery/runs${queryString({ page: historyPage, limit: 10 })}`, { token }))
      .then((result) => { if (active) { setHistory(result.data); setHistoryError('') } })
      .catch((loadError) => { if (active) setHistoryError(loadError.message) })
      .finally(() => { if (active) setLoadingHistory(false) })
    return () => { active = false }
  }, [tokenUser, historyPage, reloadKey])

  const previewExpired = Boolean(preview && new Date(preview.expiresAt).getTime() <= now)

  function changeParam(setter) {
    return (event) => {
      setter(event.target.value)
      // A preview is bound to its parameters: any change invalidates it locally.
      if (preview) { setPreview(null); setNotice('Paramètres modifiés : lance un nouvel aperçu.') }
    }
  }

  async function loadPreview(event) {
    event.preventDefault()
    if (previewBusy || runBusy) return
    setPreviewBusy(true)
    setPreviewError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/admin/rewards/recovery/preview', { token, method: 'POST', body: { sinceDays: Number(sinceDays), limit: Number(limit) } })
      setPreview(result.data)
    } catch (error) { setPreviewError(error.message) } finally { setPreviewBusy(false) }
  }

  async function applyRecovery() {
    if (!preview || previewExpired || runBusy) return
    if (!window.confirm(`Attribuer jusqu’à ${number(preview.totalPoints)} points sur ${number(preview.operationCount)} opération(s) ? La récupération utilise l’aperçu affiché et ne peut pas être rejouée.`)) return
    setRunBusy(true)
    setPreviewError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/admin/rewards/recovery/run', { token, method: 'POST', body: { previewId: preview.previewId } })
      const data = result.data
      setNotice(`Récupération ${String(RECOVERY_STATUS_LABELS[data.status] || data.status).toLowerCase()} : ${number(data.creditedPoints)} point(s) attribué(s), ${number(data.credited)} réussite(s), ${number(data.failed)} échec(s).`)
      setPreview(null)
      setHistoryPage(1)
      setReloadKey((value) => value + 1)
    } catch (error) {
      setPreviewError(error.message)
      if (/aperçu/i.test(error.message)) setPreview(null)
    } finally { setRunBusy(false) }
  }

  async function openRun(runId, status = '') {
    setDetailBusy(true)
    setDetailError('')
    setDetailStatus(status)
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest(`/admin/rewards/recovery/runs/${encodeURIComponent(runId)}${queryString({ page: 1, limit: 10, status })}`, { token })
      setDetail(result.data)
    } catch (error) { setDetailError(error.message) } finally { setDetailBusy(false) }
  }

  async function loadDetailPage(page, status = detailStatus) {
    if (!detail) return
    setDetailBusy(true)
    setDetailError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest(`/admin/rewards/recovery/runs/${encodeURIComponent(detail.runId)}${queryString({ page, limit: 10, status })}`, { token })
      setDetail(result.data)
      setDetailStatus(status)
    } catch (error) { setDetailError(error.message) } finally { setDetailBusy(false) }
  }

  const totals = history.totals || { runs: 0, creditedPoints: 0, scanned: 0, failed: 0 }
  const lastRun = history.lastRun

  return <section className="panel recovery-panel">
    <div className="table-toolbar"><div className="table-count"><strong>Récupération de points</strong> · opérations payées sans points</div><button className="secondary-button" onClick={() => setReloadKey((value) => value + 1)} disabled={loadingHistory || runBusy}><RefreshCw size={15} /> Actualiser</button></div>
    {historyError && <ErrorBanner message={historyError} onRetry={() => setReloadKey((value) => value + 1)} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    <form className="catalog-type-editor recovery-editor" onSubmit={loadPreview}>
      <div className="catalog-editor-heading"><b>Aperçu obligatoire</b><span className="status-tag attention">Aucun point crédité</span></div>
      <p className="rewards-rule-note">L’aperçu lit les commandes et rendez-vous payés sans points. Il ne modifie aucun solde. La récupération utilise ensuite l’identifiant généré par le serveur.</p>
      <div className="catalog-type-fields rewards-rule-fields">
        <div className="rewards-rule-field"><label htmlFor="recovery-days">Période rétroactive</label><div className="rewards-input-wrap"><input id="recovery-days" type="number" min="1" max="90" step="1" required value={sinceDays} onChange={changeParam(setSinceDays)} /><span aria-hidden="true">jours</span></div><p>De 1 à 90 jours.</p></div>
        <div className="rewards-rule-field"><label htmlFor="recovery-limit">Limite d’opérations</label><div className="rewards-input-wrap"><input id="recovery-limit" type="number" min="1" max="200" step="1" required value={limit} onChange={changeParam(setLimit)} /><span aria-hidden="true">opérations</span></div><p>De 1 à 200 par exécution.</p></div>
      </div>
      <div className="catalog-editor-actions rewards-rule-actions"><span /><button className="primary-button" disabled={previewBusy || runBusy}><Eye size={15} /> {previewBusy ? 'Analyse…' : 'Lancer l’aperçu'}</button></div>
    </form>
    {previewError && <div className="form-error" role="alert"><AlertTriangle size={16} /><span>{previewError}</span></div>}
    {!previewMode && <><div className="user-stats-grid recovery-metrics">
      <div className="metric-card"><div className="metric-icon"><Clock3 size={18} /></div><small>RÉCUPÉRATIONS</small><b>{number(totals.runs)}</b></div>
      <div className="metric-card"><div className="metric-icon good"><Gift size={18} /></div><small>POINTS RÉCUPÉRÉS</small><b>{number(totals.creditedPoints)}</b></div>
      <div className="metric-card"><div className="metric-icon"><Search size={18} /></div><small>OPÉRATIONS EXAMINÉES</small><b>{number(totals.scanned)}</b></div>
      <div className="metric-card"><div className="metric-icon"><AlertTriangle size={18} /></div><small>OPÉRATIONS ÉCHOUÉES</small><b>{number(totals.failed)}</b></div>
    </div>
    <div className="recovery-last"><span>Dernière exécution</span>{lastRun ? <><b>{shortDate(lastRun.startedAt, true)}</b><StatusTag value={lastRun.status} label={RECOVERY_STATUS_LABELS[lastRun.status] || lastRun.status} /></> : <span className="table-subtle">Aucune exécution</span>}</div>

    {preview && <div className="recovery-preview">
      <div className="recovery-preview-head">
        <div><b>{number(preview.operationCount)} opération(s) · {number(preview.totalPoints)} point(s)</b><small>Aperçu {String(preview.previewId).slice(0, 12)}…</small></div>
        <span className={previewExpired ? 'status-tag attention' : 'status-tag good'}>{previewExpired ? 'Aperçu expiré' : `Expire à ${shortDate(preview.expiresAt, true)}`}</span>
      </div>
      {preview.ruleEnabled === false && <p className="recovery-warning"><AlertTriangle size={15} /> La règle d’attribution est désactivée : aucune opération ne sera créditée.</p>}
      {preview.hasMore && <p className="recovery-warning"><AlertTriangle size={15} /> La limite est atteinte. D’autres opérations peuvent rester à traiter après celle-ci.</p>}
      {preview.operationCount ? <div className="table-scroll"><table><thead><tr><th>TYPE</th><th>IDENTIFIANT SOURCE</th><th>POINTS CALCULÉS</th><th>DATE</th></tr></thead><tbody>
        {preview.candidates.map((candidate) => <tr key={`${candidate.kind}-${candidate.sourceId}`}><td><span className="type-label">{candidate.kind === 'order' ? 'Commande' : 'Rendez-vous'}</span></td><td><span className="table-subtle">{candidate.sourceId}</span></td><td>{number(candidate.points)}</td><td>{shortDate(candidate.createdAt, true)}</td></tr>)}
      </tbody></table></div> : <div className="recovery-empty">Aucune opération récupérable sur cette période.</div>}
      <div className="recovery-confirm">
        <p>{previewExpired ? 'Cet aperçu a expiré. Lance un nouvel aperçu pour continuer.' : 'Cette action crédite les points affichés uniquement. Un nouvel aperçu est nécessaire pour une autre exécution.'}</p>
        <button className="primary-button" onClick={applyRecovery} disabled={previewExpired || runBusy || !preview.operationCount}><Check size={15} /> {runBusy ? 'Récupération…' : 'Confirmer la récupération'}</button>
      </div>
    </div>}

    <div className="table-toolbar recovery-history-head"><div className="table-count"><strong>{number(history.pagination.total)}</strong> exécution(s)</div></div>
    <div className="table-scroll"><table><thead><tr><th>EXÉCUTION</th><th>ADMINISTRATEUR</th><th>DATE</th><th>PÉRIODE</th><th>OPÉRATIONS</th><th>POINTS</th><th>SUCCÈS</th><th>ÉCHECS</th><th>ÉTAT</th><th /></tr></thead><tbody>
      {(history.runs || []).map((run) => <tr key={run.runId}><td><span className="type-label" title={run.runId}>{String(run.runId).slice(0, 8)}…</span></td><td><span className="table-subtle">{String(run.actorId || '').slice(0, 8)}…</span></td><td>{shortDate(run.startedAt, true)}</td><td>{number(run.sinceDays)} j · {number(run.limit)} max</td><td>{number(run.summary?.credited)}/{number(run.summary?.recoverable)}</td><td>{number(run.summary?.creditedPoints)}</td><td>{number(run.summary?.credited)}</td><td>{number(run.summary?.failed)}</td><td><StatusTag value={run.status} label={RECOVERY_STATUS_LABELS[run.status] || run.status} /></td><td><button className="secondary-button" onClick={() => openRun(run.runId)} disabled={detailBusy}>Détails</button></td></tr>)}
      {loadingHistory && <tr><td colSpan="10"><LoadingLine /></td></tr>}
      {!loadingHistory && !historyError && !(history.runs || []).length && <tr><td colSpan="10"><EmptyState title="Aucune récupération" text="Lance un aperçu pour préparer la première récupération." /></td></tr>}
    </tbody></table></div>
    {(history.pagination.pages || 1) > 1 && <div className="recovery-pager"><button className="secondary-button" onClick={() => setHistoryPage((page) => Math.max(1, page - 1))} disabled={historyPage <= 1 || loadingHistory}><ChevronLeft size={15} /> Précédent</button><span>Page {historyPage} sur {history.pagination.pages}</span><button className="secondary-button" onClick={() => setHistoryPage((page) => Math.min(history.pagination.pages, page + 1))} disabled={historyPage >= history.pagination.pages || loadingHistory}>Suivant <ChevronRight size={15} /></button></div>}

    {detailError && <ErrorBanner message={detailError} onRetry={() => openRun(detail?.runId || '')} />}
    {detail && <div className="recovery-detail">
      <div className="recovery-preview-head"><div><b>Exécution {String(detail.runId).slice(0, 8)}…</b><small>{shortDate(detail.startedAt, true)} · {number(detail.sinceDays)} jours · statut {RECOVERY_STATUS_LABELS[detail.status] || detail.status}</small></div><button className="icon-button" aria-label="Fermer" title="Fermer" onClick={() => setDetail(null)}><X size={15} /></button></div>
      <div className="recovery-summary"><span>Examinées <b>{number(detail.summary?.scanned)}</b></span><span>Récupérables <b>{number(detail.summary?.recoverable)}</b></span><span>Attribuées <b>{number(detail.summary?.credited)}</b></span><span>Déjà attribuées <b>{number(detail.summary?.alreadyRewarded)}</b></span><span>Ignorées <b>{number(detail.summary?.skipped)}</b></span><span>Échouées <b>{number(detail.summary?.failed)}</b></span><span>Points <b>{number(detail.summary?.creditedPoints)}</b></span></div>
      {detail.summary?.errors && Object.keys(detail.summary.errors).length > 0 && <p className="recovery-warning"><AlertTriangle size={15} /> {Object.entries(detail.summary.errors).map(([code, count]) => `${RECOVERY_ERROR_LABELS[code] || 'Erreur'} : ${number(count)}`).join(' · ')}</p>}
      <div className="module-filters"><FilterDropdown label="Filtrer par statut" value={detailStatus} options={RECOVERY_ITEM_FILTERS} onChange={(value) => loadDetailPage(1, value)} /></div>
      <div className="table-scroll"><table><thead><tr><th>TYPE</th><th>SOURCE</th><th>CALCULÉS</th><th>ATTRIBUÉS</th><th>STATUT</th><th>CAUSE</th><th>DATE</th><th>CLÉ D’IDEMPOTENCE</th></tr></thead><tbody>
        {(detail.items || []).map((item) => <tr key={`${item.idempotencyKey}-${item.at}`}><td><span className="type-label">{item.kind === 'order' ? 'Commande' : 'Rendez-vous'}</span></td><td><span className="table-subtle">{item.sourceId}</span></td><td>{number(item.pointsCalculated)}</td><td>{number(item.pointsCredited)}</td><td><StatusTag value={item.status === 'credited' ? 'active' : item.status === 'already_rewarded' ? 'pending' : 'neutral'} label={RECOVERY_ITEM_LABELS[item.status] || item.status} /></td><td>{item.errorCode ? (RECOVERY_ERROR_LABELS[item.errorCode] || item.errorCode) : '—'}</td><td>{shortDate(item.at, true)}</td><td><span className="table-subtle">{item.idempotencyKey}</span></td></tr>)}
        {detailBusy && <tr><td colSpan="8"><LoadingLine /></td></tr>}
        {!detailBusy && !(detail.items || []).length && <tr><td colSpan="8"><span className="table-subtle">Aucune opération pour ce filtre.</span></td></tr>}
      </tbody></table></div>
      {(detail.pagination?.pages || 1) > 1 && <div className="recovery-pager"><button className="secondary-button" onClick={() => loadDetailPage(detail.pagination.page - 1)} disabled={detail.pagination.page <= 1 || detailBusy}><ChevronLeft size={15} /> Précédent</button><span>Page {detail.pagination.page} sur {detail.pagination.pages} · {number(detail.pagination.total)} opération(s)</span><button className="secondary-button" onClick={() => loadDetailPage(detail.pagination.page + 1)} disabled={detail.pagination.page >= detail.pagination.pages || detailBusy}>Suivant <ChevronRight size={15} /></button></div>}
    </div>}
    </>}
  </section>
}

function BannersPage({ tokenUser }) {
  const [banners, setBanners] = useState([])
  const [draft, setDraft] = useState(null)
  const [loading, setLoading] = useState(!previewMode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, reload] = useReload()

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenUser.getIdToken().then((token) => apiRequest('/admin/banners', { token }))
      .then((result) => { if (active) { setBanners(result.data || []); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])

  function editBanner(item) {
    setError('')
    setNotice('')
    setDraft({ _id: item?._id || '', title: item?.title || '', subtitle: item?.subtitle || '', description: item?.description || '', price: item?.price || '', ctaLabel: item?.ctaLabel || 'Découvrir', ctaUrl: item?.ctaUrl || '', mediaUrl: item?.mediaUrl || '', mediaType: item?.mediaType || 'none', durationDays: item?.durationDays ?? 7, bg: item?.bg?.length >= 2 ? item.bg.slice(0, 2) : ['#2d1b69', '#7b2fbe'], isActive: item?.isActive !== false, sortOrder: item?.sortOrder ?? 0, displayOptions: Object.fromEntries(['title', 'subtitle', 'price', 'button', 'media'].map((field) => [field, item?.displayOptions?.[field] !== false])) })
  }

  async function uploadMedia(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await uploadAttachment('/admin/communications/media', { token, file, fieldName: 'media' })
      const media = result.data
      const mediaUrl = media.url.startsWith('/') ? `${API_BASE}${media.url}` : media.url
      setDraft((current) => current && ({ ...current, mediaUrl, mediaType: media.mediaType }))
    } catch (uploadError) { setError(uploadError.message) } finally { setBusy(false); event.target.value = '' }
  }

  async function saveBanner(event) {
    event.preventDefault()
    if (!draft || busy) return
    setBusy(true)
    setError('')
    try {
      const { _id, ...body } = draft
      const token = await tokenUser.getIdToken()
      await apiRequest(_id ? `/admin/banners/${encodeURIComponent(_id)}` : '/admin/banners', { token, method: _id ? 'PATCH' : 'POST', body })
      setDraft(null)
      setNotice(_id ? 'Publicité modifiée.' : 'Publicité ajoutée.')
      setLoading(true)
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setBusy(false) }
  }

  async function deleteBanner(item) {
    if (busy || !window.confirm(`Supprimer la publicité « ${item.title} » ?`)) return
    setBusy(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest(`/admin/banners/${encodeURIComponent(item._id)}`, { token, method: 'DELETE' })
      if (draft?._id === item._id) setDraft(null)
      setNotice('Publicité supprimée.')
      setLoading(true)
      reload()
    } catch (deleteError) { setError(deleteError.message) } finally { setBusy(false) }
  }

  return <>
    <PageHeading eyebrow="ACCUEIL" title="Publicités de l’accueil" description="Gérez les bannières du carrousel." action={<div className="page-heading-actions"><button className="primary-button" onClick={() => editBanner(null)} disabled={previewMode || busy}><Plus size={15} /> Ajouter</button><button className="secondary-button" onClick={() => { setLoading(true); reload() }} disabled={previewMode || loading || busy}><RefreshCw size={15} /> Actualiser</button></div>} />
    {error && <ErrorBanner message={error} onRetry={() => setError('')} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    {draft && <form className="catalog-type-editor banner-admin-editor" onSubmit={saveBanner}>
      <div className="catalog-editor-heading"><b>{draft._id ? 'Modifier la publicité' : 'Nouvelle publicité'}</b><button type="button" className="icon-button" aria-label="Fermer" title="Fermer" disabled={busy} onClick={() => setDraft(null)}><X size={15} /></button></div>
      <div className="catalog-type-fields banner-admin-fields">
        <label>Titre<input required maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        <label>Sous-titre<input maxLength={180} value={draft.subtitle} onChange={(event) => setDraft({ ...draft, subtitle: event.target.value })} /></label>
        <label>Prix<input maxLength={80} value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} /></label>
        <label>Ordre d’affichage<input type="number" min="0" max="10000" step="1" required value={draft.sortOrder} onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value })} /></label>
        <label>Durée de publication (jours)<input type="number" min="1" max="90" step="1" required value={draft.durationDays} onChange={(event) => setDraft({ ...draft, durationDays: event.target.value })} /></label>
        <label>Texte du bouton<input maxLength={40} value={draft.ctaLabel} onChange={(event) => setDraft({ ...draft, ctaLabel: event.target.value })} /></label>
        <label>Lien du détail<input type="url" maxLength={500} value={draft.ctaUrl} onChange={(event) => setDraft({ ...draft, ctaUrl: event.target.value })} /></label>
        <label>Image ou vidéo<input type="file" accept="image/*,video/*" disabled={busy} onChange={uploadMedia} /></label>
        <label>URL du média<input value={draft.mediaUrl} onChange={(event) => setDraft({ ...draft, mediaUrl: event.target.value })} /></label>
        <label>Type de média<FilterDropdown label="Type de média" value={draft.mediaType} options={[{ value: 'none', label: 'Aucun' }, { value: 'image', label: 'Image' }, { value: 'video', label: 'Vidéo' }]} onChange={(value) => setDraft({ ...draft, mediaType: value })} /></label>
        <div className="banner-admin-colors"><label>Fond<input type="color" value={/^#[0-9a-f]{6}$/i.test(draft.bg[0]) ? draft.bg[0] : '#2d1b69'} onChange={(event) => setDraft({ ...draft, bg: [event.target.value, draft.bg[1]] })} /></label><label>Accent<input type="color" value={/^#[0-9a-f]{6}$/i.test(draft.bg[1]) ? draft.bg[1] : '#7b2fbe'} onChange={(event) => setDraft({ ...draft, bg: [draft.bg[0], event.target.value] })} /></label></div>
        <label className="banner-admin-description">Description<textarea maxLength={3000} rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
      </div>
      <div className="banner-admin-preview-section">
        <fieldset className="catalog-module-picker banner-admin-visibility">
          <legend>Éléments de l’aperçu</legend>
          {[['title', 'Titre'], ['subtitle', 'Sous-titre'], ['price', 'Prix'], ['button', 'Bouton'], ['media', 'Image ou vidéo']].map(([field, label]) => <label key={field}><input type="checkbox" checked={draft.displayOptions[field]} onChange={(event) => setDraft({ ...draft, displayOptions: { ...draft.displayOptions, [field]: event.target.checked } })} /> {label}</label>)}
        </fieldset>
        <div className="banner-admin-preview-wrap">
          <h3>Aperçu</h3>
          <div className="banner-admin-preview" style={{ backgroundColor: draft.bg[0], '--banner-accent': draft.bg[1] }}>
            {draft.displayOptions.media && draft.mediaUrl && draft.mediaType === 'image' ? <img className="banner-admin-preview-media" src={resolvePreviewImage(draft.mediaUrl)} alt="Média publicitaire" /> : null}
            {draft.displayOptions.media && draft.mediaUrl && draft.mediaType === 'video' ? <video className="banner-admin-preview-media" src={resolvePreviewImage(draft.mediaUrl)} muted autoPlay loop playsInline /> : null}
            {draft.displayOptions.media && draft.mediaUrl && draft.mediaType !== 'none' ? <div className="banner-admin-preview-overlay" /> : null}
            <div className="banner-admin-preview-content">
              {(draft.displayOptions.title && draft.title) || (draft.displayOptions.subtitle && draft.subtitle) ? <div className="banner-admin-preview-text">{draft.displayOptions.title && draft.title ? <b>{draft.title}</b> : null}{draft.displayOptions.subtitle && draft.subtitle ? <span>{draft.subtitle}</span> : null}</div> : null}
              <div className="banner-admin-preview-bottom">{draft.displayOptions.price && draft.price ? <span className="banner-admin-preview-price">{draft.price}</span> : null}{draft.displayOptions.button ? <span className="banner-admin-preview-button">{draft.ctaLabel || 'Découvrir'} <ArrowRight size={15} /></span> : null}</div>
            </div>
          </div>
        </div>
      </div>
      <div className="catalog-editor-actions"><label className="catalog-active-toggle"><input type="checkbox" checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} /> Visible dans l’accueil</label><span /><button type="button" className="secondary-button" disabled={busy} onClick={() => setDraft(null)}>Annuler</button><button className="primary-button" disabled={busy}><Save size={15} /> {busy ? 'En cours…' : 'Enregistrer'}</button></div>
    </form>}
    <section className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>PUBLICITÉ</th><th>MÉDIA</th><th>STATUT</th><th>ORDRE</th><th>EXPIRATION</th><th>PROPRIÉTAIRE</th><th>ACTIONS</th></tr></thead><tbody>
      {banners.map((item) => <tr key={item._id}><td><div className="module-primary-cell"><b>{item.title}</b><small>{item.subtitle || '—'}</small></div></td><td>{item.mediaType === 'none' ? 'Aucun' : item.mediaType === 'video' ? 'Vidéo' : 'Image'}</td><td><StatusTag value={item.isActive ? 'active' : 'inactive'} /></td><td>{item.sortOrder ?? 0}</td><td>{item.expiresAt ? new Date(item.expiresAt).toLocaleDateString('fr-FR') : '—'}</td><td>{item.ownerId?.name || item.ownerId?.email || '—'}</td><td><div className="catalog-row-actions"><button type="button" className="icon-button" title="Modifier" aria-label={`Modifier ${item.title}`} disabled={busy} onClick={() => editBanner(item)}><Pencil size={15} /></button><button type="button" className="icon-button" title="Supprimer" aria-label={`Supprimer ${item.title}`} disabled={busy} onClick={() => deleteBanner(item)}><Trash2 size={15} /></button></div></td></tr>)}
      {loading && <tr><td colSpan="6"><LoadingLine /></td></tr>}
      {!loading && !banners.length && <tr><td colSpan="6">Aucune publicité.</td></tr>}
    </tbody></table></div></section>
  </>
}

function CatalogPage({ tokenUser }) {
  const [catalog, setCatalog] = useState({ businessTypes: [], businessModules: [] })
  const [view, setView] = useState('businessTypes')
  const [search, setSearch] = useState('')
  const [typeDraft, setTypeDraft] = useState(null)
  const [savingKey, setSavingKey] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [revision, reload] = useReload()

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenUser.getIdToken().then((token) => apiRequest('/admin/catalog', { token }))
      .then((result) => { if (active) { setCatalog(result.data || { businessTypes: [], businessModules: [] }); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision])

  const list = catalog[view] || []
  const query = search.trim().toLowerCase()
  const visibleItems = list.filter((item) => [item.key, item.labels?.fr, item.labels?.en, item.screen].some((value) => String(value || '').toLowerCase().includes(query)))
  const businessTypeView = view === 'businessTypes'

  function startTypeEdit(item = null) {
    setError('')
    setNotice('')
    setTypeDraft(item ? {
      originalKey: item.key,
      key: item.key,
      labels: { fr: item.labels?.fr || '', en: item.labels?.en || '' },
      icon: item.icon || '',
      moduleKeys: item.moduleKeys || [],
      sortOrder: item.sortOrder ?? 100,
      active: item.active !== false,
    } : { originalKey: '', key: '', labels: { fr: '', en: '' }, icon: '🏷️', moduleKeys: [], sortOrder: 100, active: true })
  }

  async function saveBusinessType(event) {
    event.preventDefault()
    if (!typeDraft || savingKey) return
    setSavingKey(typeDraft.originalKey || 'new-type')
    setError('')
    setNotice('')
    const body = {
      key: typeDraft.key.trim(),
      labels: { fr: typeDraft.labels.fr.trim(), en: typeDraft.labels.en.trim() },
      icon: typeDraft.icon.trim(),
      moduleKeys: typeDraft.moduleKeys,
      sortOrder: Number(typeDraft.sortOrder),
      active: typeDraft.active,
    }
    try {
      const token = await tokenUser.getIdToken()
      const path = typeDraft.originalKey ? `/admin/business-types/${encodeURIComponent(typeDraft.originalKey)}` : '/admin/business-types'
      const result = await apiRequest(path, { token, method: typeDraft.originalKey ? 'PATCH' : 'POST', body })
      setCatalog((current) => ({
        ...current,
        businessTypes: typeDraft.originalKey
          ? current.businessTypes.map((item) => item.key === typeDraft.originalKey ? result.data : item)
          : [...current.businessTypes, result.data].sort((a, b) => (a.sortOrder - b.sortOrder) || a.key.localeCompare(b.key)),
      }))
      setTypeDraft(null)
      setNotice(typeDraft.originalKey ? 'Business type saved and audit logged.' : 'Business type created and audit logged.')
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSavingKey('')
    }
  }

  async function toggleCatalogEntry(item, isBusinessType) {
    if (item.mandatory || savingKey) return
    const nextActive = !item.active
    setSavingKey(item.key)
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      const path = isBusinessType ? `/admin/business-types/${encodeURIComponent(item.key)}` : `/admin/business-modules/${encodeURIComponent(item.key)}`
      const body = isBusinessType
        ? { labels: item.labels, icon: item.icon, moduleKeys: item.moduleKeys || [], active: nextActive, sortOrder: item.sortOrder ?? 100 }
        : { active: nextActive }
      const result = await apiRequest(path, { token, method: 'PATCH', body })
      const collection = isBusinessType ? 'businessTypes' : 'businessModules'
      setCatalog((current) => ({ ...current, [collection]: current[collection].map((entry) => entry.key === item.key ? result.data : entry) }))
      setNotice(`${isBusinessType ? 'Business type' : 'Module'} ${nextActive ? 'enabled' : 'disabled'} and audit logged.`)
    } catch (toggleError) {
      setError(toggleError.message)
    } finally {
      setSavingKey('')
    }
  }

  return <>
    <PageHeading eyebrow="PLATFORM CONFIGURATION" title="Catalog" description="Manage business categories and the modules available across GoOn." action={<div className="page-heading-actions"><button className="primary-button" onClick={() => startTypeEdit()} disabled={previewMode}><Plus size={15} /> New business type</button><button className="secondary-button" onClick={reload} disabled={loading}><RefreshCw size={15} /> Actualiser</button></div>} />
    <div className="metrics-grid">
      <MetricCard label="Business types" value={previewMode ? '—' : loading ? '…' : number(catalog.businessTypes.length)} note="Configured categories" icon={Building2} tone="mint" />
      <MetricCard label="Active types" value={previewMode ? '—' : loading ? '…' : number(catalog.businessTypes.filter((item) => item.active).length)} note="Available for onboarding" icon={Check} tone="blue" />
      <MetricCard label="Modules" value={previewMode ? '—' : loading ? '…' : number(catalog.businessModules.length)} note="Platform capabilities" icon={Package} tone="coral" />
      <MetricCard label="Required modules" value={previewMode ? '—' : loading ? '…' : number(catalog.businessModules.filter((item) => item.mandatory).length)} note="Always enabled" icon={LockKeyhole} tone="yellow" />
    </div>
    <section className="panel table-panel">
      <div className="table-toolbar"><div className="module-tabs" role="tablist" aria-label="Catalog view"><button type="button" role="tab" aria-selected={businessTypeView} className={businessTypeView ? 'active' : ''} onClick={() => setView('businessTypes')}>Business types</button><button type="button" role="tab" aria-selected={!businessTypeView} className={!businessTypeView ? 'active' : ''} onClick={() => setView('businessModules')}>Modules</button></div><label className="module-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search catalog" /></label></div>
      {error && !previewMode && <ErrorBanner message={error} onRetry={reload} />}
      {notice && <div className="success-notice" role="status">{notice}</div>}
      {typeDraft && businessTypeView && <form className="catalog-type-editor" onSubmit={saveBusinessType}>
        <div className="catalog-editor-heading"><b>{typeDraft.originalKey ? 'Edit business type' : 'Create business type'}</b><button type="button" className="icon-button" aria-label="Close editor" onClick={() => setTypeDraft(null)}><X size={14} /></button></div>
        <div className="catalog-type-fields"><label>Key<input value={typeDraft.key} disabled={Boolean(typeDraft.originalKey)} pattern="[a-z0-9][a-z0-9_-]{0,47}" maxLength="48" onChange={(event) => setTypeDraft((draft) => ({ ...draft, key: event.target.value }))} required /></label><label>French label<input value={typeDraft.labels.fr} maxLength="100" onChange={(event) => setTypeDraft((draft) => ({ ...draft, labels: { ...draft.labels, fr: event.target.value } }))} required /></label><label>English label<input value={typeDraft.labels.en} maxLength="100" onChange={(event) => setTypeDraft((draft) => ({ ...draft, labels: { ...draft.labels, en: event.target.value } }))} required /></label><label>Icon<input value={typeDraft.icon} maxLength="12" onChange={(event) => setTypeDraft((draft) => ({ ...draft, icon: event.target.value }))} required /></label><label>Sort order<input type="number" min="0" max="10000" step="1" value={typeDraft.sortOrder} onChange={(event) => setTypeDraft((draft) => ({ ...draft, sortOrder: event.target.value }))} required /></label></div>
        <fieldset className="catalog-module-picker"><legend>Default modules</legend>{catalog.businessModules.map((module) => <label key={module.key}><input type="checkbox" checked={typeDraft.moduleKeys.includes(module.key)} onChange={(event) => setTypeDraft((draft) => ({ ...draft, moduleKeys: event.target.checked ? [...draft.moduleKeys, module.key] : draft.moduleKeys.filter((key) => key !== module.key) }))} /><span>{module.labels?.fr || module.labels?.en || module.key}</span></label>)}</fieldset>
        <div className="catalog-editor-actions"><label className="catalog-active-toggle"><input type="checkbox" checked={typeDraft.active} onChange={(event) => setTypeDraft((draft) => ({ ...draft, active: event.target.checked }))} /> Available for onboarding</label><span /><button type="button" className="secondary-button" onClick={() => setTypeDraft(null)}>Cancel</button><button className="primary-button" disabled={Boolean(savingKey)}>{savingKey ? 'Saving…' : 'Save business type'}</button></div>
      </form>}
      {previewMode ? <EmptyState title="Preview without data" text="Connect the admin API to inspect catalog settings." /> : <div className="table-scroll"><table><thead>{businessTypeView ? <tr><th>BUSINESS TYPE</th><th>KEY</th><th>DEFAULT MODULES</th><th>STATUS</th><th>ORDER</th><th>MANAGE</th></tr> : <tr><th>MODULE</th><th>KEY</th><th>SCREEN</th><th>AVAILABILITY</th><th>REQUIRED</th><th>MANAGE</th></tr>}</thead><tbody>
        {visibleItems.map((item) => businessTypeView
          ? <tr key={item.key}><td><div className="module-entity"><span className="module-emoji">{item.icon}</span><div className="module-primary-cell"><b>{item.labels?.fr || item.labels?.en || item.key}</b><small>{item.labels?.en || item.labels?.fr}</small></div></div></td><td><code>{item.key}</code></td><td>{(item.moduleKeys || []).length ? item.moduleKeys.map(humanize).join(' · ') : '—'}</td><td><StatusTag value={item.active ? 'active' : 'inactive'} /></td><td>{number(item.sortOrder)}</td><td><div className="catalog-row-actions"><button type="button" className="secondary-button" onClick={() => startTypeEdit(item)}>Modifier</button><label className="catalog-active-toggle"><input type="checkbox" checked={item.active} disabled={Boolean(savingKey)} onChange={() => toggleCatalogEntry(item, true)} /><span>{item.active ? 'Active' : 'Inactive'}</span></label></div></td></tr>
          : <tr key={item.key}><td><div className="module-entity"><span className="module-emoji">{item.icon}</span><div className="module-primary-cell"><b>{item.labels?.fr || item.labels?.en || item.key}</b><small>{item.labels?.en || item.labels?.fr}</small></div></div></td><td><code>{item.key}</code></td><td>{humanize(item.screen)}</td><td><StatusTag value={item.active ? 'active' : 'inactive'} /></td><td>{item.mandatory ? 'Required' : 'Optional'}</td><td><label className="catalog-active-toggle"><input type="checkbox" checked={item.active} disabled={item.mandatory || Boolean(savingKey)} onChange={() => toggleCatalogEntry(item, false)} /><span>{item.mandatory ? 'Required' : item.active ? 'Enabled' : 'Disabled'}</span></label></td></tr>)}
        {loading && <tr><td colSpan="6"><LoadingLine /></td></tr>}
        {!loading && !error && !visibleItems.length && <tr><td colSpan="6"><EmptyState title="No catalog entries found" text="Try another search." /></td></tr>}
      </tbody></table></div>}
    </section>
  </>
}

const SUPPORT_STATUS_LABELS = { new: 'Nouveau', open: 'Ouvert', awaiting_support: 'À traiter', awaiting_requester: 'En attente utilisateur', resolved: 'Résolu', closed: 'Clôturé' }
const SUPPORT_CATEGORY_LABELS = { account: 'Compte', order: 'Commande', payment: 'Paiement', refund: 'Remboursement', store: 'Boutique', products: 'Produits', services: 'Services', business_profile: 'Profil entreprise', technical: 'Technique', general: 'Général' }
const SUPPORT_REQUESTER_LABELS = { client: 'Client', professional: 'Professionnel' }

function SupportPage({ tokenUser, initialTicketId = '' }) {
  const [tickets, setTickets] = useState([])
  const [selectedId, setSelectedId] = useState(initialTicketId)
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(initialTicketId))
  const [status, setStatus] = useState('')
  const [requesterType, setRequesterType] = useState('')
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState('')
  const [assignedTo, setAssignedTo] = useState('')
  const [agents, setAgents] = useState([])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, pages: 1 })
  const [replyDraft, setReplyDraft] = useState({ ticketId: '', body: '', files: [] })
  const [pendingAttachmentUpload, setPendingAttachmentUpload] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(!previewMode)
  const [revision, reload] = useReload()

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenUser.getIdToken().then((token) => apiRequest('/admin/support/filters', { token }))
      .then((result) => { if (active) setAgents(result.data?.agents || []) })
      .catch((loadError) => { if (active) setError(loadError.message) })
    return () => { active = false }
  }, [tokenUser])

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenUser.getIdToken().then((token) => apiRequest(`/admin/support/tickets${queryString({ page: pagination.page, limit: pagination.limit, status, requesterType, category, priority, assignedTo, q: query })}`, { token }))
      .then((result) => { if (active) { setTickets(result.data || []); setPagination(result.pagination || { page: 1, limit: 25, total: 0, pages: 1 }); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, status, requesterType, category, priority, assignedTo, query, pagination.page, pagination.limit, revision])

  const selectedTicket = tickets.find((ticket) => String(ticket._id) === String(selectedId)) || tickets[0] || null
  const reply = replyDraft.ticketId === selectedTicket?._id ? replyDraft.body : ''
  const replyAttachments = replyDraft.ticketId === selectedTicket?._id ? replyDraft.files : []
  const urgentCount = tickets.filter((ticket) => ticket.priority === 'urgent' && !['resolved', 'closed'].includes(ticket.status)).length

  function setReply(body) {
    setReplyDraft((current) => ({
      ticketId: selectedTicket?._id || '',
      body,
      files: current.ticketId === selectedTicket?._id ? current.files : [],
    }))
  }

  function setReplyAttachments(files) {
    setReplyDraft((current) => {
      const sameTicket = current.ticketId === selectedTicket?._id
      return {
        ticketId: selectedTicket?._id || '',
        body: sameTicket ? current.body : '',
        files: typeof files === 'function' ? files(sameTicket ? current.files : []) : files,
      }
    })
  }

  function submitTicketSearch(event) {
    event.preventDefault()
    setPagination((current) => ({ ...current, page: 1 }))
    setQuery(search.trim())
  }

  function updateTicketFilter(setter, value) {
    setter(value)
    setPagination((current) => ({ ...current, page: 1 }))
  }

  function applyTicketUpdate(ticket) {
    setTickets((current) => current.map((item) => item._id === ticket._id ? ticket : item))
    setSelectedId(ticket._id)
  }

  function selectReplyAttachments(fileList) {
    const files = Array.from(fileList || [])
    const allowedTypes = new Set(['application/pdf', 'text/plain', 'image/avif', 'image/gif', 'image/jpeg', 'image/png', 'image/webp'])
    if (files.length > 5) {
      setError('Maximum cinq pièces jointes par réponse.')
      return
    }
    const invalidFile = files.find((file) => !allowedTypes.has(file.type) || file.size > 10 * 1024 * 1024)
    if (invalidFile) {
      setError(`${invalidFile.name} : seuls les fichiers PDF, TXT et images de 10 Mo maximum sont acceptés.`)
      return
    }
    setError('')
    setReplyAttachments(files)
  }

  async function updateTicket(patch, successMessage) {
    if (!selectedTicket || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/support/tickets/${selectedTicket._id}`, { token, method: 'PATCH', body: patch })
      applyTicketUpdate(result.data)
      setNotice(successMessage)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy(false)
    }
  }

  async function sendReply(event) {
    event.preventDefault()
    if (!selectedTicket || busy || pendingAttachmentUpload || !reply.trim() || selectedTicket.status === 'closed') return
    const filesToUpload = replyAttachments
    setBusy(true)
    setError('')
    setNotice('')
    let replySent = false
    let uploadedCount = 0
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/support/tickets/${selectedTicket._id}/messages`, { token, method: 'POST', body: { body: reply.trim() } })
      replySent = true
      applyTicketUpdate(result.data)
      setReply('')
      setReplyAttachments([])
      const messageId = result.data.messages?.at(-1)?._id
      if (filesToUpload.length && !messageId) throw new Error('La réponse est envoyée, mais son identifiant est indisponible pour les pièces jointes.')
      if (filesToUpload.length) {
        const pending = { ticketId: selectedTicket._id, ticketSubject: selectedTicket.subject, messageId, files: filesToUpload }
        setPendingAttachmentUpload(pending)
        for (const file of filesToUpload) {
          await uploadAttachment(`/admin/support/tickets/${pending.ticketId}/messages/${pending.messageId}/attachments`, { token, file })
          uploadedCount += 1
          setPendingAttachmentUpload({ ...pending, files: filesToUpload.slice(uploadedCount) })
        }
        setPendingAttachmentUpload(null)
      }
      if (filesToUpload.length) {
        const refreshed = await apiRequest(`/admin/support/tickets/${selectedTicket._id}`, { token })
        applyTicketUpdate(refreshed.data)
      }
      setNotice(filesToUpload.length ? 'Réponse et pièces jointes envoyées et journalisées.' : 'Réponse envoyée et journalisée.')
    } catch (actionError) {
      if (replySent) {
        setNotice(uploadedCount < filesToUpload.length
          ? `Réponse envoyée. ${filesToUpload.length - uploadedCount} pièce(s) jointe(s) n’ont pas été transférées.`
          : 'Réponse et pièces jointes envoyées, mais le fil n’a pas pu être actualisé.')
      }
      setError(actionError.message)
    } finally {
      setBusy(false)
    }
  }

  async function retryPendingAttachments() {
    if (!pendingAttachmentUpload || busy) return
    const pending = pendingAttachmentUpload
    setBusy(true)
    setError('')
    setNotice('')
    let uploadedCount = 0
    try {
      const token = await tokenFor(tokenUser)
      for (const file of pending.files) {
        await uploadAttachment(`/admin/support/tickets/${pending.ticketId}/messages/${pending.messageId}/attachments`, { token, file })
        uploadedCount += 1
        setPendingAttachmentUpload({ ...pending, files: pending.files.slice(uploadedCount) })
      }
      setPendingAttachmentUpload(null)
      const refreshed = await apiRequest(`/admin/support/tickets/${pending.ticketId}`, { token })
      setTickets((current) => current.map((ticket) => ticket._id === pending.ticketId ? refreshed.data : ticket))
      setNotice('Toutes les pièces jointes restantes ont été envoyées.')
    } catch (actionError) {
      if (uploadedCount === pending.files.length) setPendingAttachmentUpload(null)
      setError(actionError.message)
      if (uploadedCount === pending.files.length) setNotice('Pièces jointes envoyées, mais le fil n’a pas pu être actualisé.')
    } finally {
      setBusy(false)
    }
  }

  async function downloadAttachment(message, attachment) {
    if (!selectedTicket || previewMode) return
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const path = `/admin/support/tickets/${selectedTicket._id}/messages/${message._id}/attachments/${attachment._id}/download`
      const result = await downloadApiFile(path, { token })
      const objectUrl = URL.createObjectURL(result.blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = attachment.name || 'piece-jointe'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000)
    } catch (downloadError) {
      setError(downloadError.message)
    }
  }

  const lastMessageFromSupport = selectedTicket?.messages?.at(-1)?.authorType === 'support'
  function canTransitionTo(nextStatus) {
    if (!selectedTicket) return false
    if (selectedTicket.status === 'closed' && nextStatus !== 'open') return false
    if (nextStatus === 'closed' && selectedTicket.status !== 'resolved') return false
    if (nextStatus === 'awaiting_requester' && !lastMessageFromSupport) return false
    return true
  }

  return <>
    <PageHeading eyebrow="CUSTOMER CARE" title="Support" description="Review incoming requests and their conversation history." action={<button className="secondary-button" onClick={reload} disabled={loading}><RefreshCw size={15} /> Actualiser</button>} />
    <div className="support-summary"><span>{loading ? '…' : number(pagination.total)} tickets</span><span>{number(tickets.filter((ticket) => ticket.status === 'new').length)} nouveaux sur cette page</span><span>{number(urgentCount)} urgents sur cette page</span></div>
    {error && !previewMode && <ErrorBanner message={error} onRetry={reload} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    {pendingAttachmentUpload && <div className="support-upload-retry" role="status"><span>{pendingAttachmentUpload.files.length} pièce(s) jointe(s) restent à envoyer pour « {pendingAttachmentUpload.ticketSubject} ».</span><button type="button" className="secondary-button" onClick={retryPendingAttachments} disabled={busy}><RefreshCw size={14} /> Réessayer l’envoi</button></div>}
    <section className={`panel support-workspace ${mobileDetailOpen ? 'mobile-detail-open' : 'mobile-list-open'}`}>
      <aside className="support-list-panel">
        <div className="support-toolbar">
          <FilterDropdown label="Filter tickets by status" value={status} options={[{ value: '', label: 'All statuses' }, { value: 'new', label: 'New' }, { value: 'open', label: 'Open' }, { value: 'awaiting_support', label: 'Awaiting support' }, { value: 'awaiting_requester', label: 'Awaiting requester' }, { value: 'resolved', label: 'Resolved' }, { value: 'closed', label: 'Closed' }]} onChange={(value) => updateTicketFilter(setStatus, value)} />
          <FilterDropdown label="Filter by category" value={category} options={[{ value: '', label: 'All categories' }, { value: 'account', label: 'Account' }, { value: 'order', label: 'Order' }, { value: 'payment', label: 'Payment' }, { value: 'refund', label: 'Refund' }, { value: 'store', label: 'Store' }, { value: 'products', label: 'Products' }, { value: 'services', label: 'Services' }, { value: 'business_profile', label: 'Business profile' }, { value: 'technical', label: 'Technical' }, { value: 'general', label: 'General' }]} onChange={(value) => updateTicketFilter(setCategory, value)} />
          <FilterDropdown label="Filter by priority" value={priority} options={[{ value: '', label: 'All priorities' }, { value: 'urgent', label: 'Urgent' }, { value: 'high', label: 'High' }, { value: 'normal', label: 'Normal' }, { value: 'low', label: 'Low' }]} onChange={(value) => updateTicketFilter(setPriority, value)} />
          <FilterDropdown label="Filter by requester" value={requesterType} options={[{ value: '', label: 'Everyone' }, { value: 'client', label: 'Customers' }, { value: 'professional', label: 'Businesses' }]} onChange={(value) => updateTicketFilter(setRequesterType, value)} />
          <FilterDropdown label="Filter by assignment" value={assignedTo} options={[{ value: '', label: 'All assignees' }, { value: 'unassigned', label: 'Unassigned' }, ...agents.map((agent) => ({ value: agent._id, label: agent.name || agent.email }))]} onChange={(value) => updateTicketFilter(setAssignedTo, value)} />
          <form className="support-search" onSubmit={submitTicketSearch}><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search subject or reference" aria-label="Search support tickets" /><button type="submit" aria-label="Search tickets"><ArrowUpRight size={13} /></button></form>
        </div>
        <div className="support-ticket-list">
          {tickets.map((ticket) => <button type="button" className={`support-ticket-item ${selectedTicket?._id === ticket._id ? 'selected' : ''}`} key={ticket._id} onClick={() => { setSelectedId(ticket._id); setMobileDetailOpen(true); setNotice(''); setError(''); setReply('') }}><div className="support-ticket-top"><StatusTag value={ticket.status} label={SUPPORT_STATUS_LABELS[ticket.status]} /><span className={`support-priority ${ticket.priority}`}>{humanize(ticket.priority)}</span><time>{relativeTime(ticket.lastActivityAt || ticket.updatedAt)}</time></div><b>{ticket.subject}</b><small>{ticket.requesterId?.name || ticket.requesterId?.email || 'Utilisateur'} · {ticket.companyId?.name || humanize(ticket.requesterType)}</small></button>)}
          {loading && <LoadingLine />}
          {!loading && !error && !tickets.length && <EmptyState title={previewMode ? 'Preview without data' : 'No support tickets'} text={previewMode ? 'Connect the admin API to load the support queue.' : 'Tickets matching these filters will appear here.'} />}
        </div>
        <div className="support-ticket-pagination"><span>{pagination.total ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} sur ${number(pagination.total)}` : '0 ticket'}</span><div><button type="button" className="secondary-button" aria-label="Tickets précédents" disabled={loading || pagination.page <= 1} onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}><ChevronDown size={13} /></button><small>Page {pagination.page} / {Math.max(1, pagination.pages)}</small><button type="button" className="secondary-button next-page-button" aria-label="Tickets suivants" disabled={loading || pagination.page >= pagination.pages} onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}><ChevronDown size={13} /></button></div></div>
      </aside>
      <div className="support-detail-panel">
        {selectedTicket ? <>
          <button type="button" className="mobile-detail-back support-detail-back" onClick={() => setMobileDetailOpen(false)}><ChevronLeft size={16} /> Liste des tickets</button>
          <div className="support-detail-heading"><div className="support-detail-heading-copy"><span className="eyebrow">{SUPPORT_CATEGORY_LABELS[selectedTicket.category] || humanize(selectedTicket.category)} · {SUPPORT_REQUESTER_LABELS[selectedTicket.requesterType] || humanize(selectedTicket.requesterType)}</span><h2>{selectedTicket.subject}</h2><p>{selectedTicket.requesterId?.name || selectedTicket.requesterId?.email || 'Utilisateur'}{selectedTicket.companyId?.name ? ` · ${selectedTicket.companyId.name}` : ''}</p></div><StatusTag value={selectedTicket.status} label={SUPPORT_STATUS_LABELS[selectedTicket.status]} /></div>
          <div className="support-ticket-controls"><label>Statut<FilterDropdown label="Statut" value={selectedTicket.status} disabled={busy} options={[[ 'new', 'Nouveau' ], [ 'open', 'Ouvert' ], [ 'awaiting_support', 'À traiter' ], [ 'awaiting_requester', 'En attente utilisateur' ], [ 'resolved', 'Résolu' ], [ 'closed', 'Clôturé' ]].map(([value, optionLabel]) => ({ value, label: optionLabel, disabled: !canTransitionTo(value) }))} onChange={(nextStatus) => { if (nextStatus === 'closed' && !window.confirm('Clôturer cette demande résolue ?')) return; updateTicket({ status: nextStatus }, 'Statut mis à jour et journalisé.') }} /></label><label>Priorité<FilterDropdown label="Priorité" value={selectedTicket.priority} disabled={busy} options={[[ 'low', 'Basse' ], [ 'normal', 'Normale' ], [ 'high', 'Haute' ], [ 'urgent', 'Urgente' ]].map(([value, optionLabel]) => ({ value, label: optionLabel }))} onChange={(value) => updateTicket({ priority: value }, 'Priorité mise à jour.')} /></label><button type="button" className="secondary-button" disabled={busy} onClick={() => updateTicket({ assignToMe: true }, 'Ticket assigné à votre compte.')}>Me l’assigner</button></div>
          <div className="support-conversation">{(selectedTicket.messages || []).map((message) => <article className={`support-message ${message.authorType === 'support' ? 'from-support' : ''}`} key={message._id}><div><b>{message.authorType === 'support' ? 'GoOn Support' : message.authorType === 'professional' ? 'Business' : 'Customer'}</b><time>{shortDate(message.createdAt, true)}</time></div><p>{message.body}</p>{message.attachments?.length > 0 && <div className="support-attachments">{message.attachments.map((file) => <button type="button" className="support-attachment" key={file._id} onClick={() => downloadAttachment(message, file)}><FileText size={13} /><span>{file.name}</span><ArrowUpRight size={12} /></button>)}</div>}</article>)}{!selectedTicket.messages?.length && <EmptyState title="No messages yet" text="The conversation will appear here." />}</div>
                  {selectedTicket.status === 'closed' ? <div className="support-readonly"><LockKeyhole size={14} /> Cette demande est clôturée. Rouvrez-la pour poursuivre l’échange.</div> : <form className="support-reply-form" onSubmit={sendReply}><label htmlFor="support-reply">Réponse au demandeur</label><textarea id="support-reply" value={reply} onChange={(event) => setReply(event.target.value)} minLength="1" maxLength="5000" rows="3" placeholder="Rédige une réponse claire et utile…" required /><div className="support-reply-attachments"><label className={`support-file-picker ${busy ? 'disabled' : ''}`} htmlFor="support-reply-files"><Paperclip size={14} /> Joindre des fichiers<input id="support-reply-files" type="file" accept=".pdf,.txt,image/avif,image/gif,image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(event) => { selectReplyAttachments(event.target.files); event.target.value = '' }} /></label><span>{replyAttachments.length}/5 fichiers · 10 Mo max chacun</span></div>{replyAttachments.length > 0 && <div className="support-selected-files">{replyAttachments.map((file, index) => <span className="support-selected-file" key={`${file.name}-${file.size}-${index}`}><FileText size={12} /><span className="support-selected-file-name">{file.name}</span><button type="button" aria-label={`Retirer ${file.name}`} onClick={() => setReplyAttachments((current) => current.filter((_, fileIndex) => fileIndex !== index))} disabled={busy}><X size={12} /></button></span>)}</div>}<div><span>{reply.length}/5000</span><button className="primary-button" disabled={busy || Boolean(pendingAttachmentUpload) || !reply.trim()}><Send size={14} />{busy ? 'Envoi…' : 'Envoyer la réponse'}</button></div></form>}
        </> : <div className="ticket-empty"><Headset size={28} /><h2>{previewMode ? 'Support preview' : 'Select a ticket'}</h2><p>{previewMode ? 'Connect the admin API to view support requests.' : 'Ticket details and conversation history will appear here.'}</p></div>}
      </div>
    </section>
  </>
}

const BUSINESS_WEEK_DAYS = [
  { key: 'mon', label: 'Lun' },
  { key: 'tue', label: 'Mar' },
  { key: 'wed', label: 'Mer' },
  { key: 'thu', label: 'Jeu' },
  { key: 'fri', label: 'Ven' },
  { key: 'sat', label: 'Sam' },
  { key: 'sun', label: 'Dim' },
]
const BUSINESS_TIME_OPTIONS = Array.from({ length: 48 }, (_, index) => `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`)

function emptyBusinessHours() {
  return Object.fromEntries(BUSINESS_WEEK_DAYS.map((day) => [day.key, { open: '', close: '' }]))
}

function parseBusinessOpeningHours(value) {
  const text = String(value || '').trim()
  if (!text) return emptyBusinessHours()
  const grouped = text.match(/^(.+?) · (\d{2}:\d{2})-(\d{2}:\d{2})$/)
  const schedule = emptyBusinessHours()
  if (grouped) {
    const labels = grouped[1].split(',').map((label) => label.trim())
    const days = labels.map((label) => BUSINESS_WEEK_DAYS.find((day) => day.label === label)?.key)
    if (days.some((day) => !day) || new Set(days).size !== days.length) return null
    if (!BUSINESS_TIME_OPTIONS.includes(grouped[2]) || !BUSINESS_TIME_OPTIONS.includes(grouped[3])) return null
    days.forEach((day) => { schedule[day] = { open: grouped[2], close: grouped[3] } })
    return schedule
  }

  const seenDays = new Set()
  const entries = text.split(';').map((entry) => entry.trim()).filter(Boolean)
  if (!entries.length) return null
  for (const entry of entries) {
    const match = entry.match(/^(Lun|Mar|Mer|Jeu|Ven|Sam|Dim)\s+(Fermé|(\d{2}:\d{2})-(\d{2}:\d{2}))$/)
    if (!match) return null
    const day = BUSINESS_WEEK_DAYS.find((item) => item.label === match[1])
    if (!day || seenDays.has(day.key)) return null
    seenDays.add(day.key)
    if (match[2] !== 'Fermé') {
      if (!BUSINESS_TIME_OPTIONS.includes(match[3]) || !BUSINESS_TIME_OPTIONS.includes(match[4])) return null
      schedule[day.key] = { open: match[3], close: match[4] }
    }
  }
  return schedule
}

function formatBusinessOpeningHours(schedule) {
  const openDays = BUSINESS_WEEK_DAYS.filter((day) => schedule[day.key]?.open && schedule[day.key]?.close)
  if (!openDays.length) return ''
  return BUSINESS_WEEK_DAYS.map((day) => {
    const hours = schedule[day.key]
    return `${day.label} ${hours?.open && hours?.close ? `${hours.open}-${hours.close}` : 'Fermé'}`
  }).join('; ')
}

function BusinessesPage({ tokenUser, initialCompanyId = '' }) {
  const [items, setItems] = useState([])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [listBusinessTypeId, setListBusinessTypeId] = useState('')
  const [setupFilter, setSetupFilter] = useState('')
  const [verificationFilter, setVerificationFilter] = useState('')
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, pages: 1 })
  const [selectedCompanyId, setSelectedCompanyId] = useState(initialCompanyId)
  const [selectedCompany, setSelectedCompany] = useState(null)
  const [savedCompany, setSavedCompany] = useState(null)
  const selectedCompanyDirtyRef = useRef(false)
  const [openingHoursMode, setOpeningHoursMode] = useState('schedule')
  const [hoursDraft, setHoursDraft] = useState(emptyBusinessHours)
  const [businessTypes, setBusinessTypes] = useState([])
  const [categoryKey, setCategoryKey] = useState('')
  const [archiveConfirmation, setArchiveConfirmation] = useState('')
  const [businessReason, setBusinessReason] = useState('')
  const [assistanceSession, setAssistanceSession] = useState(null)
  const assistanceSessionRef = useRef(null)
  const [sessionBusy, setSessionBusy] = useState(false)
  const [sessionNow, setSessionNow] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [detailLoading, setDetailLoading] = useState(!previewMode && Boolean(initialCompanyId))
  const [saving, setSaving] = useState(false)
  const [revision, reload] = useReload()
  const reloadRef = useRef(reload)
  function applyCompanySnapshot(company) {
    const parsedHours = parseBusinessOpeningHours(company.openingHours)
    setSelectedCompany(company)
    setSavedCompany(company)
    setOpeningHoursMode(company.openingHours && !parsedHours ? 'note' : 'schedule')
    setHoursDraft(parsedHours || emptyBusinessHours())
    setCategoryKey(company.businessTypeId || company.categoryId || '')
  }
  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/businesses${queryString({ q: query, page: pagination.page, limit: pagination.limit, businessTypeId: listBusinessTypeId, setupStatus: setupFilter, verification: verificationFilter })}`, { token }))
      .then((result) => { if (active) { setItems(result.data || []); setPagination(result.pagination || { page: 1, limit: 25, total: 0, pages: 1 }); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, query, listBusinessTypeId, setupFilter, verificationFilter, pagination.page, pagination.limit, revision])
  useEffect(() => { reloadRef.current = reload }, [reload])
  useEffect(() => {
    if (previewMode) return undefined
    const interval = window.setInterval(() => reloadRef.current(), 30000)
    return () => window.clearInterval(interval)
  }, [])
  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest('/admin/catalog', { token }))
      .then((result) => { if (active) setBusinessTypes((result.data?.businessTypes || []).filter((item) => item.active !== false)) })
      .catch((loadError) => { if (active) setError(loadError.message) })
    return () => { active = false }
  }, [tokenUser])
  useEffect(() => {
    if (previewMode) return undefined
    if (!selectedCompanyId) {
      return undefined
    }
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/companies/${selectedCompanyId}`, { token }))
      .then((result) => { if (active) { applyCompanySnapshot(result); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setDetailLoading(false) })
    return () => { active = false }
  }, [tokenUser, selectedCompanyId])
  useEffect(() => {
    if (previewMode || !selectedCompanyId) return undefined
    let active = true
    let requestPending = false
    const refreshSelectedCompany = async () => {
      if (requestPending || selectedCompanyDirtyRef.current) return
      requestPending = true
      try {
        const token = await tokenFor(tokenUser)
        const company = await apiRequest(`/companies/${selectedCompanyId}`, { token })
        if (active && !selectedCompanyDirtyRef.current) applyCompanySnapshot(company)
      } catch {
        // Keep the last successfully loaded snapshot during a transient refresh failure.
      } finally {
        requestPending = false
      }
    }
    const interval = window.setInterval(refreshSelectedCompany, 15000)
    return () => { active = false; window.clearInterval(interval) }
  }, [tokenUser, selectedCompanyId])
  useEffect(() => {
    if (!assistanceSession) return undefined
    const interval = window.setInterval(() => setSessionNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [assistanceSession])
  useEffect(() => () => {
    const activeSession = assistanceSessionRef.current
    if (!activeSession) return
    tokenFor(tokenUser)
      .then((token) => apiRequest(`/admin/assistance-sessions/${activeSession.id}`, { token, method: 'DELETE' }))
      .catch(() => {})
  }, [tokenUser])
  function submitSearch(event) { event.preventDefault(); setPagination((current) => ({ ...current, page: 1 })); setQuery(search.trim()) }
  function updateField(field, value) {
    setSelectedCompany((current) => current ? { ...current, [field]: value } : current)
  }
  function updateHoursDraft(nextDraft) {
    setHoursDraft(nextDraft)
    updateField('openingHours', formatBusinessOpeningHours(nextDraft))
  }
  function changeOpeningHoursMode(nextMode) {
    if (nextMode === openingHoursMode) return
    if (nextMode === 'schedule') {
      const parsed = parseBusinessOpeningHours(selectedCompany?.openingHours)
      if (selectedCompany?.openingHours && !parsed && !window.confirm('Remplacer la note actuelle par des créneaux horaires ?')) return
      const nextDraft = parsed || emptyBusinessHours()
      setHoursDraft(nextDraft)
      updateField('openingHours', formatBusinessOpeningHours(nextDraft))
    }
    setOpeningHoursMode(nextMode)
  }
  function discardBusinessChanges() {
    if (!savedCompany) return
    setSelectedCompany(savedCompany)
    const parsedHours = parseBusinessOpeningHours(savedCompany.openingHours)
    setOpeningHoursMode(savedCompany.openingHours && !parsedHours ? 'note' : 'schedule')
    setHoursDraft(parsedHours || emptyBusinessHours())
  }
  const sessionActive = Boolean(assistanceSession && assistanceSession.companyId === selectedCompanyId && Date.parse(assistanceSession.expiresAt) > sessionNow)
  const editableFields = ['name', 'description', 'email', 'phone', 'website', 'location', 'openingHours']
  const hasUnsavedChanges = Boolean(selectedCompany && savedCompany && editableFields.some((field) => String(selectedCompany[field] || '') !== String(savedCompany[field] || '')))
  useEffect(() => { selectedCompanyDirtyRef.current = hasUnsavedChanges }, [hasUnsavedChanges])
  const remainingSessionSeconds = assistanceSession ? Math.max(0, Math.ceil((Date.parse(assistanceSession.expiresAt) - sessionNow) / 1000)) : 0
  const remainingSessionLabel = `${Math.floor(remainingSessionSeconds / 60)}:${String(remainingSessionSeconds % 60).padStart(2, '0')}`
  async function startAssistance(event) {
    event.preventDefault()
    if (!selectedCompanyId || sessionBusy || businessReason.trim().length < 8) return
    setSessionBusy(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest('/admin/assistance-sessions', {
        token,
        method: 'POST',
        body: { companyId: selectedCompanyId, reason: businessReason.trim() },
      })
      assistanceSessionRef.current = result.data
      setAssistanceSession(result.data)
      setSessionNow(Date.now())
    } catch (sessionError) { setError(sessionError.message) } finally { setSessionBusy(false) }
  }
  async function endAssistance() {
    if (!assistanceSession || sessionBusy) return true
    setSessionBusy(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`/admin/assistance-sessions/${assistanceSession.id}`, { token, method: 'DELETE' })
      assistanceSessionRef.current = null
      setAssistanceSession(null)
      setBusinessReason('')
      return true
    } catch (sessionError) {
      setError(sessionError.message)
      return false
    } finally { setSessionBusy(false) }
  }
  async function selectBusiness(companyId) {
    if (companyId === selectedCompanyId || sessionBusy || saving) return
    if (hasUnsavedChanges && !window.confirm('Abandonner les modifications non enregistrées ?')) return
    if (assistanceSession && !await endAssistance()) return
    setDetailLoading(!previewMode)
    setSelectedCompanyId(companyId)
    setSelectedCompany(null)
    setError('')
    setBusinessReason('')
    setArchiveConfirmation('')
    setNotice('')
  }
  async function saveBusiness(event) {
    event.preventDefault()
    if (!selectedCompany || saving || !sessionActive || !hasUnsavedChanges) return
    if (!window.confirm(`Enregistrer les modifications de ${selectedCompany.name} ?`)) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/companies/${selectedCompany._id}`, {
        token,
        method: 'PATCH',
        assistanceSessionId: assistanceSession.id,
        body: {
          name: selectedCompany.name,
          description: selectedCompany.description || '',
          phone: selectedCompany.phone || '',
          email: selectedCompany.email || '',
          website: selectedCompany.website || '',
          location: selectedCompany.location || '',
          openingHours: selectedCompany.openingHours || '',
        },
      })
      setSelectedCompany((current) => ({ ...current, ...result }))
      setSavedCompany((current) => ({ ...current, ...result }))
      setNotice('Modifications enregistrées et journalisées.')
      reload()
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving(false)
    }
  }
  async function transferCategory(event) {
    event.preventDefault()
    if (!selectedCompany || !sessionActive || saving || hasUnsavedChanges || !categoryKey) return
    const target = businessTypes.find((item) => item.key === categoryKey)
    const label = target?.labels?.fr || target?.labels?.en || categoryKey
    if (!window.confirm(`Transférer « ${selectedCompany.name} » vers « ${label} » ?`)) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/businesses/${selectedCompany._id}/category`, {
        token,
        method: 'PATCH',
        assistanceSessionId: assistanceSession.id,
        body: { categoryKey },
      })
      setSelectedCompany((current) => ({ ...current, ...result.data }))
      setNotice(result.unchanged ? 'La boutique est déjà dans cette catégorie.' : 'Catégorie modifiée et intervention journalisée.')
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving(false) }
  }
  async function changeArchiveState() {
    if (!selectedCompany || !sessionActive || saving || hasUnsavedChanges || archiveConfirmation !== selectedCompany.name) return
    const archive = !selectedCompany.archive?.archivedAt
    const action = archive ? 'Archiver' : 'Restaurer'
    if (!window.confirm(`${action} « ${selectedCompany.name} » ?`)) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/businesses/${selectedCompany._id}/archive`, {
        token,
        method: 'PATCH',
        assistanceSessionId: assistanceSession.id,
        body: { archive, confirmationName: archiveConfirmation },
      })
      setSelectedCompany((current) => ({ ...current, ...result.data }))
      setArchiveConfirmation('')
      setNotice(archive ? 'Boutique archivée et intervention journalisée.' : 'Boutique restaurée et intervention journalisée.')
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving(false) }
  }
  const isArchived = Boolean(selectedCompany?.archive?.archivedAt)
  const isVerified = Boolean(selectedCompany?.isVerified)
  const invalidHoursDays = BUSINESS_WEEK_DAYS.filter((day) => {
    const hours = hoursDraft[day.key] || {}
    return Boolean(hours.open || hours.close) && (!hours.open || !hours.close || hours.open >= hours.close)
  })
  const invalidHoursRange = invalidHoursDays.length > 0
  const openDayCount = BUSINESS_WEEK_DAYS.filter((day) => hoursDraft[day.key]?.open && hoursDraft[day.key]?.close).length
  return <>
    <PageHeading eyebrow="PARTNER NETWORK" title="Businesses" description="Search and manage businesses registered on the platform." action={<button className="secondary-button" onClick={() => { if (!hasUnsavedChanges || window.confirm('Abandonner les modifications non enregistrées ?')) reload() }} disabled={loading}><RefreshCw className={loading ? 'refresh-icon is-refreshing' : 'refresh-icon'} size={15} /> Actualiser</button>} />
    <section className="panel table-panel business-admin-panel">
      <div className="table-toolbar business-table-toolbar">
        <div className="table-count"><strong>{loading ? '—' : number(pagination.total)}</strong> businesses</div>
        <div className="business-list-filters">
          <FilterDropdown label="Filter by business type" value={listBusinessTypeId} options={[{ value: '', label: 'All business types' }, ...businessTypes.map((type) => ({ value: type.key, label: type.labels?.fr || type.labels?.en || type.key }))]} onChange={(value) => { setListBusinessTypeId(value); setPagination((current) => ({ ...current, page: 1 })) }} />
          <FilterDropdown label="Filter by setup status" value={setupFilter} options={[{ value: '', label: 'All setup statuses' }, { value: 'draft', label: 'Draft' }, { value: 'ready', label: 'Ready' }, { value: 'archived', label: 'Archived' }]} onChange={(value) => { setSetupFilter(value); setPagination((current) => ({ ...current, page: 1 })) }} />
          <FilterDropdown label="Filter by verification" value={verificationFilter} options={[{ value: '', label: 'All verification' }, { value: 'verified', label: 'Verified' }, { value: 'unverified', label: 'Needs review' }]} onChange={(value) => { setVerificationFilter(value); setPagination((current) => ({ ...current, page: 1 })) }} />
          <form className="search-form" onSubmit={submitSearch}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search businesses" /><button aria-label="Search"><ArrowUpRight size={15} /></button></form>
        </div>
      </div>
      {error && <ErrorBanner message={error} onRetry={reload} />}
      {notice && <div className="success-notice business-notice" role="status">{notice}</div>}
      <div className="table-scroll"><table><thead><tr><th>BUSINESS</th><th>ACTIVITY</th><th>SETUP</th><th>VERIFICATION</th><th>CREATED</th></tr></thead><tbody>
        {items.map((company) => <tr key={company._id} className={selectedCompanyId === company._id ? 'selected-business-row' : ''}><td><button type="button" className="business-open-button" onClick={() => selectBusiness(company._id)} disabled={sessionBusy || saving} aria-label={`Ouvrir ${company.name || 'la boutique'}`}><span className="entity-cell"><span className="entity-avatar">{(company.name || 'E').slice(0, 1).toUpperCase()}</span><span><b>{company.name || 'Sans nom'}</b><small>{company.ownerId?.name || 'Propriétaire non renseigné'}</small></span></span></button></td><td><span className="type-label">{businessTypes.find((type) => type.key === (company.businessTypeId || company.categoryId))?.labels?.fr || company.businessTypeId || company.categoryId || 'Non définie'}</span></td><td><StatusTag value={company.setupStatus || 'incomplete'} /></td><td><span className={`verify-state ${company.isVerified ? 'verified' : ''}`}><i />{company.isVerified ? 'Vérifiée' : 'À vérifier'}</span></td><td className="date-cell">{shortDate(company.createdAt)}</td></tr>)}
        {!loading && !items.length && <tr><td colSpan="5"><EmptyState title="Aucune entreprise trouvée" text={query || listBusinessTypeId || setupFilter || verificationFilter ? 'Modifie ou efface les filtres pour élargir les résultats.' : 'Les inscriptions apparaîtront ici.'} /></td></tr>}
        {loading && <tr><td colSpan="5"><LoadingLine /></td></tr>}
      </tbody></table></div><div className="table-pagination business-pagination"><div><b>{pagination.total ? (pagination.page - 1) * pagination.limit + 1 : 0}–{Math.min(pagination.page * pagination.limit, pagination.total)}</b> sur {number(pagination.total)} boutiques</div><div className="pagination-controls"><button className="secondary-button" disabled={pagination.page <= 1 || loading} onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}>Précédent</button><span>Page {pagination.page} / {Math.max(1, pagination.pages)}</span><button className="secondary-button" disabled={pagination.page >= pagination.pages || loading} onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}>Suivant</button></div><small>Sélectionne une boutique pour la gérer</small></div>
      {selectedCompanyId && <div className="business-admin-detail">
        {detailLoading ? <LoadingLine /> : selectedCompany ? <>
          <div className="business-workbench">
          <div className="business-admin-main">
          <div className="business-admin-heading"><div><span className="eyebrow">GESTION DE BOUTIQUE</span><h2>{selectedCompany.name}</h2><p>{selectedCompany.ownerId?.name || 'Propriétaire non renseigné'} · {selectedCompany.isSuperAdmin ? 'Accès Super Admin' : 'Accès propriétaire'}</p></div><button type="button" className="icon-button" disabled={sessionBusy || saving} onClick={async () => { if (hasUnsavedChanges && !window.confirm('Abandonner les modifications non enregistrées ?')) return; if (!assistanceSession || await endAssistance()) { setSelectedCompanyId(''); setSelectedCompany(null); setSavedCompany(null) } }} aria-label="Fermer la fiche"><X size={16} /></button></div>
          {assistanceSession ? <div className={`assistance-banner ${sessionActive ? 'active' : 'expired'}`} role="status"><div><b>{sessionActive ? `Assistance active · ${remainingSessionLabel} restantes` : 'Assistance expirée'}</b><span>{sessionActive ? `Expiration ${shortDate(assistanceSession.expiresAt, true)}` : 'Terminez cette session avant d’en démarrer une autre.'}</span></div><button type="button" className="secondary-button" disabled={sessionBusy || saving} onClick={endAssistance}>Terminer</button></div> : <><div className="business-readonly-note"><LockKeyhole size={14} /><span>Lecture seule. Démarrez une session d’assistance pour modifier cette boutique.</span></div><form className="assistance-start" onSubmit={startAssistance}><label>Motif d’intervention<input value={businessReason} onChange={(event) => setBusinessReason(event.target.value)} minLength="8" maxLength="500" required placeholder="Décris la demande ou le problème traité" /></label><button className="secondary-button" disabled={sessionBusy || businessReason.trim().length < 8}>{sessionBusy ? 'Démarrage…' : 'Démarrer l’assistance'}</button></form></>}
          <div className="business-verification-control"><div><StatusTag value={isVerified ? 'verified' : 'pending'} /><span>{isVerified ? 'Boutique vérifiée par GoOn.' : 'Vérifie la boutique avant de lui attribuer le statut vérifié. Cette action ne la publie pas.'}</span></div><button type="button" className={isVerified ? 'danger-button' : 'secondary-button'} disabled={!sessionActive || saving || isArchived} onClick={async () => { const next = !isVerified; if (!window.confirm(`${next ? 'Marquer' : 'Retirer la vérification de'} « ${selectedCompany.name} » ${next ? 'comme vérifiée' : ''} ?`)) return; setSaving(true); setError(''); setNotice(''); try { const token = await tokenFor(tokenUser); const result = await apiRequest(`/admin/businesses/${selectedCompany._id}/verification`, { token, method: 'PATCH', assistanceSessionId: assistanceSession.id, body: { isVerified: next } }); setSelectedCompany((current) => ({ ...current, ...result.data })); setNotice(result.unchanged ? 'La boutique possède déjà ce statut.' : next ? 'Boutique vérifiée et action journalisée.' : 'Vérification retirée et action journalisée.'); reload() } catch (verificationError) { setError(verificationError.message) } finally { setSaving(false) } }}>{saving ? 'Enregistrement…' : isVerified ? 'Retirer la vérification' : 'Marquer comme vérifiée'}</button></div>
          <form className="business-category-transfer" onSubmit={transferCategory}>
            <label>Catégorie d’activité<FilterDropdown className="business-category-select" label="Catégorie d’activité" value={categoryKey} disabled={!sessionActive || saving || isArchived || !businessTypes.length} options={[...(!businessTypes.some((item) => item.key === categoryKey) ? [{ value: categoryKey, label: categoryKey || 'Choisir une catégorie' }] : []), ...businessTypes.map((item) => ({ value: item.key, label: item.labels?.fr || item.labels?.en || item.key }))]} onChange={setCategoryKey} /></label>
            <button type="submit" className="secondary-button" disabled={!sessionActive || saving || hasUnsavedChanges || isArchived || !categoryKey || categoryKey === (selectedCompany.businessTypeId || selectedCompany.categoryId)}>{saving ? 'Enregistrement…' : 'Transférer la catégorie'}</button>
          </form>
          <form className="business-admin-form" onSubmit={saveBusiness}>
            <fieldset disabled={!sessionActive || saving || isArchived}>
            <label>Nom<input value={selectedCompany.name || ''} onChange={(event) => updateField('name', event.target.value)} required maxLength="120" /></label>
            <label>Description<textarea value={selectedCompany.description || ''} onChange={(event) => updateField('description', event.target.value)} rows="2" maxLength="2000" placeholder="Présente l’activité et les services de la boutique." /><span className="business-field-count">{(selectedCompany.description || '').length}/2000 caractères</span></label>
            <div className="business-admin-fields"><label>E-mail<input type="email" value={selectedCompany.email || ''} onChange={(event) => updateField('email', event.target.value)} maxLength="160" /></label><label>Téléphone<input value={selectedCompany.phone || ''} onChange={(event) => updateField('phone', event.target.value)} maxLength="40" /></label></div>
            <div className="business-admin-fields"><label>Site web<input value={selectedCompany.website || ''} onChange={(event) => updateField('website', event.target.value)} maxLength="200" /></label><label>Adresse<input value={selectedCompany.location || ''} onChange={(event) => updateField('location', event.target.value)} maxLength="300" /></label></div>
            <section className="business-hours-editor" aria-label="Horaires d’ouverture">
              <div className="business-hours-heading"><b>Horaires d’ouverture</b><div className="business-hours-modes" role="group" aria-label="Mode de saisie des horaires"><button type="button" className={openingHoursMode === 'schedule' ? 'active' : ''} aria-pressed={openingHoursMode === 'schedule'} onClick={() => changeOpeningHoursMode('schedule')}>Créneaux</button><button type="button" className={openingHoursMode === 'note' ? 'active' : ''} aria-pressed={openingHoursMode === 'note'} onClick={() => changeOpeningHoursMode('note')}>Note libre</button></div></div>
              {openingHoursMode === 'schedule' ? <>
                <div className="business-weekly-schedule" role="group" aria-label="Horaires par jour">{BUSINESS_WEEK_DAYS.map((day) => {
                  const hours = hoursDraft[day.key] || { open: '', close: '' }
                  const dayOpen = Boolean(hours.open && hours.close)
                  return <div className={`business-hours-day ${dayOpen ? 'open' : ''}`} key={day.key}>
                    <label className="business-hours-day-toggle"><input type="checkbox" checked={dayOpen} onChange={(event) => updateHoursDraft({ ...hoursDraft, [day.key]: event.target.checked ? { open: '09:00', close: '17:00' } : { open: '', close: '' } })} /><b>{day.label}</b></label>
                    {dayOpen ? <div className="business-day-times"><FilterDropdown className="business-time-select" label={`Ouverture ${day.label}`} value={hours.open} disabled={!sessionActive || saving || isArchived} options={BUSINESS_TIME_OPTIONS.map((time) => ({ value: time, label: time }))} onChange={(value) => updateHoursDraft({ ...hoursDraft, [day.key]: { ...hours, open: value } })} /><span>à</span><FilterDropdown className="business-time-select" label={`Fermeture ${day.label}`} value={hours.close} disabled={!sessionActive || saving || isArchived} options={BUSINESS_TIME_OPTIONS.map((time) => ({ value: time, label: time }))} onChange={(value) => updateHoursDraft({ ...hoursDraft, [day.key]: { ...hours, close: value } })} /></div> : <span className="business-hours-closed">Fermé</span>}
                  </div>
                })}</div>
                <div className={`business-hours-help ${invalidHoursRange ? 'invalid' : ''}`}>{invalidHoursRange ? `Corrige les horaires de ${invalidHoursDays.map((day) => day.label).join(', ')}.` : openDayCount ? `${openDayCount} jour${openDayCount > 1 ? 's' : ''} ouvert${openDayCount > 1 ? 's' : ''} · fermé par défaut les autres jours.` : 'Sélectionne les jours d’ouverture.'}</div>
              </> : <label className="business-hours-note"><span>Note sur les horaires</span><textarea value={selectedCompany.openingHours || ''} onChange={(event) => updateField('openingHours', event.target.value)} rows="2" maxLength="180" placeholder="Ajoute une précision non représentée par les créneaux." /><small>{(selectedCompany.openingHours || '').length}/180 caractères</small></label>}
            </section>
            <div className="business-admin-actions"><span>{hasUnsavedChanges ? 'Modifications en attente · journalisées à l’enregistrement.' : sessionActive ? 'Aucune modification en attente.' : 'Session d’assistance requise pour modifier le profil.'}</span><button className="primary-button" disabled={saving || !sessionActive || !hasUnsavedChanges || invalidHoursRange}><Save size={14} />{saving ? 'Enregistrement…' : hasUnsavedChanges ? 'Enregistrer les modifications' : 'Aucune modification'}</button></div>
            </fieldset>
          </form>
          {hasUnsavedChanges && <div className="business-unsaved-notice" role="status"><span>Modifications non enregistrées</span><button type="button" className="secondary-button" onClick={discardBusinessChanges} disabled={saving}>Annuler</button></div>}
          <div className="business-danger-zone">
            <div><b>{isArchived ? 'Boutique archivée' : 'Archiver la boutique'}</b><p>{isArchived ? 'Restaure la boutique pour la modifier.' : 'Retire la boutique de la publication sans effacer son historique.'}</p></div>
            <div className="business-delete-controls"><input value={archiveConfirmation} onChange={(event) => setArchiveConfirmation(event.target.value)} disabled={!sessionActive || saving || hasUnsavedChanges} aria-label="Nom exact de la boutique pour confirmation" placeholder="Nom exact de la boutique" /><button type="button" className="danger-button" disabled={!sessionActive || saving || hasUnsavedChanges || archiveConfirmation !== selectedCompany.name} onClick={changeArchiveState}>{saving ? 'Enregistrement…' : isArchived ? 'Restaurer' : 'Archiver'}</button></div>
          </div>
          </div>
          <BusinessPhonePreview key={`${selectedCompany._id}:${selectedCompany.businessTypeId || ''}`} company={selectedCompany} businessTypes={businessTypes} />
          </div>
        </> : null}
      </div>}
    </section>
  </>
}

function resolvePreviewImage(value) {
  const image = String(value || '').trim()
  if (!image) return ''
  if (/^https?:\/\//i.test(image)) {
    if (!image.includes('/uploads/')) return image
    try { return `${API_BASE}${new URL(image).pathname}${new URL(image).search}` } catch { return image }
  }
  return `${API_BASE}${image.startsWith('/') ? image : `/${image}`}`
}

function BusinessPhonePreview({ company, businessTypes }) {
  const [selectedSection, setSelectedSection] = useState('')
  const [catalogResult, setCatalogResult] = useState({ key: '', items: [], error: '' })
  const [catalogSearch, setCatalogSearch] = useState('')
  const [catalogCategory, setCatalogCategory] = useState('')
  const [catalogSort, setCatalogSort] = useState('popular')
  const [catalogFiltersOpen, setCatalogFiltersOpen] = useState(false)
  const [retailView, setRetailView] = useState('home')
  const [selectedCatalogItemId, setSelectedCatalogItemId] = useState('')
  const [previewCartCount, setPreviewCartCount] = useState(0)
  const [previewCartOpen, setPreviewCartOpen] = useState(false)
  const [fulfillmentType, setFulfillmentType] = useState('dine_in')
  const [rentalSearch, setRentalSearch] = useState('')
  const [rentalShowAll, setRentalShowAll] = useState(false)
  const [rentalFiltersOpen, setRentalFiltersOpen] = useState(false)
  const [rentalPriceFilter, setRentalPriceFilter] = useState('all')
  const [savedRentalIds, setSavedRentalIds] = useState([])
  const [selectedRentalServiceId, setSelectedRentalServiceId] = useState('')
  const [activeBottomTab, setActiveBottomTab] = useState('home')
  const categoryIds = [company.categoryId, ...(Array.isArray(company.categoryIds) ? company.categoryIds : []), company.businessTypeId]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
  const allServices = Array.isArray(company.services) ? company.services : []
  const services = allServices.slice(0, 6)
  const primaryCategoryId = categoryIds[0] || ''
  const isRestaurant = categoryIds.includes('2')
  const isRetail = Boolean(getProductCatalogCategoryId(categoryIds))
  const experienceLayout = company.businessExperience?.layoutId || 'professional'
  const publicSections = Array.isArray(company.businessExperience?.sections) ? company.businessExperience.sections : []
  const canBook = Array.isArray(company.enabledModules)
    ? company.enabledModules.some((module) => module.key === 'appointments' && module.enabled !== false)
    : !isRetail
  const supported = new Set([
    ...(!isRetail ? ['services'] : []),
    'gallery',
    ...(isRestaurant ? ['menu'] : []),
    ...(isRetail ? ['products'] : []),
    ...(canBook ? ['booking'] : []),
    ...(Number(company.appreciationSummary?.total || 0) > 0 ? ['testimonials'] : []),
    ...(company.location || company.openingHours ? ['location'] : []),
    ...(company.phone || company.email || company.website ? ['contact'] : []),
  ])
  const defaultSections = isRestaurant ? ['menu', 'booking', 'gallery'] : isRetail ? ['products', 'gallery'] : ['services', 'booking', 'gallery']
  const configuredSections = publicSections.length ? publicSections.map((section) => section.key) : defaultSections
  const sections = [...new Set(configuredSections)].filter((section) => supported.has(section))
  const labels = Object.fromEntries(publicSections.map((section) => [section.key, section.title]))
  const sectionLabels = Object.fromEntries(Object.entries(BUSINESS_EXPERIENCE_SECTION_LABELS).map(([key, label]) => [key, label.fr]))
  const navItems = sections.map((key) => ({ key, title: labels[key] || sectionLabels[key] || key }))
  const defaultSection = isRestaurant ? 'menu' : isRetail ? 'products' : sections.includes('services') ? 'services' : sections[0] || 'services'
  const activeSection = sections.includes(selectedSection) ? selectedSection : defaultSection
  const isPublished = company.setupStatus === 'ready' || Boolean(company.profileValidatedAt)
  const isArchived = Boolean(company.archive?.archivedAt)
  const coverImage = company.carouselImages?.[0] || (isRestaurant || isRetail ? company.backgroundImage || company.galleryImages?.[0] : '') || ''
  const categoryOptions = businessTypes.map((item) => ({
    id: String(item.key || item.id || ''),
    label: item.labels?.fr || item.labels?.en || item.label || '',
    icon: item.icon || '🏢',
  }))
  const businessTypeLabel = categoryOptions.find((item) => item.id === primaryCategoryId)?.label || ''
  const isVehicleRental = isVehicleRentalCompany(company, allServices, businessTypeLabel)
  const rentalKind = getVehicleRentalKind(company, allServices)
  const rentalVocabulary = getVehicleRentalVocabulary(rentalKind)
  const visual = getCompanyCategoryVisual(
    primaryCategoryId,
    categoryOptions,
    'GoOn',
    company.designPresetId,
    experienceLayout,
  )
  const businessLabel = visual.label
  const previewStyle = {
    '--phone-accent': visual.accent,
    '--phone-background': visual.background,
    '--phone-shape': visual.shape,
    '--phone-text': visual.text,
    '--phone-muted': visual.muted,
    '--phone-layout': visual.layout,
  }

  useEffect(() => {
    if (!['menu', 'products'].includes(activeSection) || !isPublished || isArchived || (!isRestaurant && !isRetail)) return undefined
    let active = true
    let requestPending = false
    const loadCatalog = async () => {
      if (requestPending) return
      requestPending = true
      const path = isRestaurant
        ? `/products/public/company/${company._id}`
        : `/products/public/retail/company/${company._id}`
      try {
        const result = await apiRequest(`${path}?page=1&limit=100`)
        if (active) setCatalogResult({ key: activeSection, items: result.data || [], error: '' })
      } catch (error) {
        if (active) setCatalogResult({ key: activeSection, items: [], error: error.message })
      } finally {
        requestPending = false
      }
    }
    loadCatalog()
    const interval = window.setInterval(loadCatalog, 15000)
    return () => { active = false; window.clearInterval(interval) }
  }, [company._id, activeSection, isPublished, isArchived, isRestaurant, isRetail])

  const showCatalog = ['menu', 'products'].includes(activeSection)
  const catalogLoading = showCatalog && isPublished && !isArchived && (isRestaurant || isRetail) && catalogResult.key !== activeSection
  const catalogItems = catalogResult.key === activeSection ? catalogResult.items : []
  const catalogCategories = [...new Set(catalogItems.map((item) => String(item.category || '').trim()).filter(Boolean))]
  const catalogNeedle = catalogSearch.trim().toLocaleLowerCase()
  const matchingCatalogItems = catalogItems.filter((item) => (
    (!catalogCategory || String(item.category || '').trim() === catalogCategory)
    && (!catalogNeedle || `${item.name || ''} ${item.description || ''} ${item.category || ''}`.toLocaleLowerCase().includes(catalogNeedle))
  ))
  const filteredCatalogItems = [...matchingCatalogItems].sort((left, right) => catalogSort === 'price'
    ? Number(left.priceMinor || 0) - Number(right.priceMinor || 0)
    : Number(right.likesCount || 0) - Number(left.likesCount || 0))
  const featuredCatalogItem = catalogItems.find((item) => item.isFeatured && item.isAvailable !== false)
    || catalogItems.find((item) => item.isAvailable !== false)
    || catalogItems[0]
  const selectedCatalogItem = catalogItems.find((item) => String(item._id) === selectedCatalogItemId)
  const gallery = [...new Set([...(company.carouselImages || []), ...(company.galleryImages || [])].filter(Boolean))].slice(0, 6)
  const previewTitle = labels[activeSection] || sectionLabels[activeSection] || activeSection
  const rentalServices = allServices.filter((service) => {
    const text = `${service.brand || ''} ${service.name || ''} ${service.description || ''} ${service.vehicleType || ''} ${service.category || ''}`.toLocaleLowerCase()
    const hasPrice = Number.isFinite(Number(service.price)) && Number(service.price) > 0
    return (!rentalSearch.trim() || text.includes(rentalSearch.trim().toLocaleLowerCase()))
      && (rentalPriceFilter === 'all' || (rentalPriceFilter === 'priced' ? hasPrice : !hasPrice))
  })
  const rentalServiceKey = (service, index) => String(service?._id || service?.id || service?.name || `vehicle-${index}`)
  const selectedRentalService = allServices.find((service, index) => rentalServiceKey(service, index) === selectedRentalServiceId)

  function renderVehicleRentalPreview() {
    const featuredService = rentalServices[0]
    const moreServices = rentalServices.slice(1, 4)
    const location = company.location || company.address || company.city || ''
    const openService = (service) => setSelectedRentalServiceId(rentalServiceKey(service, allServices.indexOf(service)))
    if (selectedRentalService) {
      const serviceIndex = allServices.indexOf(selectedRentalService)
      return <div className="business-phone-rental business-phone-rental-detail">
        <button type="button" className="business-phone-rental-back" onClick={() => setSelectedRentalServiceId('')}><ChevronLeft size={13} /> Back to vehicles</button>
        <img className="business-phone-rental-detail-image" src={resolvePreviewImage(getVehicleRentalCardImage(selectedRentalService, serviceIndex, rentalKind))} alt="" />
        <div className="business-phone-rental-detail-copy">
          <span>{location || 'Location details available from the business'}</span>
          <h2>{[selectedRentalService.brand, selectedRentalService.name].filter(Boolean).join(' ') || 'Vehicle'}</h2>
          <b>{formatVehicleRentalPrice(selectedRentalService)}</b>
          <p>{selectedRentalService.description || 'Details available from the business.'}</p>
          <button type="button" className="business-phone-rental-details">Choose a date and send request</button>
        </div>
      </div>
    }
    return <div className="business-phone-rental">
      {rentalShowAll ? <div className="business-phone-rental-explore-heading"><button type="button" onClick={() => setRentalShowAll(false)}><ChevronLeft size={14} /></button><span><b>Explore {rentalVocabulary.plural}</b><small>{rentalServices.length} listings</small></span></div> : <div className="business-phone-rental-intro"><h2>{rentalVocabulary.find}</h2><p>{company.description || `${allServices.length} rental offer${allServices.length === 1 ? '' : 's'}`}</p></div>}
      <div className="business-phone-rental-search">
        <div><Search size={14} /><input value={rentalSearch} onChange={(event) => setRentalSearch(event.target.value)} placeholder={rentalVocabulary.search} aria-label={rentalVocabulary.search} /></div>
        <button type="button" aria-label="Filters" aria-expanded={rentalFiltersOpen} onClick={() => setRentalFiltersOpen((current) => !current)}><SlidersHorizontal size={15} /></button>
      </div>
      {rentalFiltersOpen && <div className="business-phone-rental-filters" role="group" aria-label="Filter by price">
        {[['all', 'All prices'], ['priced', 'Price listed'], ['request', 'Price on request']].map(([value, label]) => <button key={value} type="button" className={rentalPriceFilter === value ? 'active' : ''} onClick={() => setRentalPriceFilter(value)}>{label}</button>)}
      </div>}
      {!rentalShowAll && <div className="business-phone-pickup">
        <MapPin size={16} />
        <span><small>PICK-UP LOCATION</small><b>{location || 'Confirm pick-up location with the company'}</b></span>
        <ChevronRight size={16} />
      </div>}
      {rentalShowAll ? <div className="business-phone-rental-all-list">{rentalServices.map((service) => {
        const serviceIndex = allServices.indexOf(service)
        return <button type="button" className="business-phone-rental-more-item" key={rentalServiceKey(service, serviceIndex)} onClick={() => openService(service)}>
          <img src={resolvePreviewImage(getVehicleRentalCardImage(service, serviceIndex, rentalKind))} alt="" />
          <span><b>{[service.brand, service.name].filter(Boolean).join(' ') || 'Vehicle'}</b><small>{service.description || 'View vehicle details'}</small></span>
          <strong>{formatVehicleRentalPrice(service)}</strong>
        </button>
      })}{!rentalServices.length && <p className="business-phone-rental-empty">No vehicles match these filters.</p>}</div> : <>
      <div className="business-phone-rental-heading"><h3>{rentalVocabulary.featured}</h3><button type="button" onClick={() => setRentalShowAll(true)}>See All <ChevronRight size={13} /></button></div>
      {featuredService ? <article className="business-phone-rental-featured">
        <div className="business-phone-rental-image-wrap">
          <img src={resolvePreviewImage(getVehicleRentalCardImage(featuredService, 0, rentalKind))} alt="" />
          <button type="button" aria-label="Save vehicle preview" aria-pressed={savedRentalIds.includes(rentalServiceKey(featuredService, 0))} onClick={() => setSavedRentalIds((current) => current.includes(rentalServiceKey(featuredService, 0)) ? current.filter((id) => id !== rentalServiceKey(featuredService, 0)) : [...current, rentalServiceKey(featuredService, 0)])}><Heart size={16} fill={savedRentalIds.includes(rentalServiceKey(featuredService, 0)) ? 'currentColor' : 'none'} /></button>
        </div>
        <div className="business-phone-rental-info">
          {location && <div className="business-phone-rental-address"><MapPin size={11} /><span>{location}</span></div>}
          <div className="business-phone-rental-title"><b>{[featuredService.brand, featuredService.name].filter(Boolean).join(' ') || 'Vehicle'}</b><strong>{formatVehicleRentalPrice(featuredService)}</strong></div>
          {featuredService.description && <p>{featuredService.description}</p>}
          <button type="button" className="business-phone-rental-details" onClick={() => openService(featuredService)}>View details</button>
        </div>
      </article> : <p className="business-phone-rental-empty">No vehicles listed yet.</p>}
      {moreServices.length > 0 && <>
        <div className="business-phone-rental-heading business-phone-rental-heading-more"><h3>More {rentalVocabulary.plural}</h3><button type="button" onClick={() => setRentalShowAll(true)}>See All <ChevronRight size={13} /></button></div>
        <div className="business-phone-rental-more">{moreServices.map((service) => {
          const serviceIndex = allServices.indexOf(service)
          return <button type="button" key={rentalServiceKey(service, serviceIndex)} onClick={() => openService(service)}>
            <img src={resolvePreviewImage(getVehicleRentalCardImage(service, serviceIndex, rentalKind))} alt="" />
            <span><b>{[service.brand, service.name].filter(Boolean).join(' ') || 'Vehicle'}</b><small>{formatVehicleRentalPrice(service)}</small></span>
          </button>
        })}</div>
      </>}
      </>}
    </div>
  }

  function renderCatalogDetail(item) {
    if (!item) return null
    const image = resolvePreviewImage(item.imageUrl || item.image)
    return <div className="business-phone-catalog-detail">
      <button type="button" className="business-phone-catalog-back" onClick={() => setSelectedCatalogItemId('')}><ChevronLeft size={13} /> Back to {isRestaurant ? 'menu' : 'shop'}</button>
      {image ? <img className="business-phone-catalog-detail-image" src={image} alt="" /> : <div className="business-phone-catalog-detail-placeholder">{visual.icon}</div>}
      <div className="business-phone-catalog-detail-copy">
        <small>{item.category || businessLabel}</small>
        <h2>{item.name || 'Item'}</h2>
        <strong>{item.priceMinor != null ? money(item.priceMinor, item.currency) : 'Price on request'}</strong>
        <p>{item.description || 'Details available from the business.'}</p>
        {item.prepTimeMinutes ? <small>Preparation · {item.prepTimeMinutes} min</small> : null}
        <button type="button" onClick={() => { setPreviewCartCount((count) => count + 1); setSelectedCatalogItemId('') }}>{isRestaurant ? 'Add to order' : 'Add to cart'}</button>
      </div>
    </div>
  }

  function renderRestaurantPreview() {
    if (!isPublished || isArchived) return <p className="business-phone-catalog-empty">The menu is hidden until this restaurant is published.</p>
    if (catalogLoading) return <p className="business-phone-catalog-empty">Loading menu…</p>
    if (catalogResult.error) return <p className="business-phone-catalog-empty">The menu is temporarily unavailable.</p>
    if (selectedCatalogItem) return renderCatalogDetail(selectedCatalogItem)
    if (previewCartOpen) return <div className="business-phone-catalog-empty-state"><h3>Your order · {previewCartCount}</h3><p>This preview does not submit real orders.</p><button type="button" onClick={() => setPreviewCartOpen(false)}>Continue browsing</button></div>

    const offerItem = featuredCatalogItem
    const offerImage = resolvePreviewImage(offerItem?.imageUrl || coverImage)
    return <div className="business-phone-restaurant">
      <div className="business-phone-menu-header">
        <div><MapPin size={12} /><span>{company.location || 'Address not provided'}</span></div>
        <button type="button" onClick={() => setPreviewCartOpen(true)}><ShoppingCart size={13} /><small>{previewCartCount}</small></button>
      </div>
      <div className="business-phone-fulfillment">
        {['dine_in', 'takeaway'].map((type) => <button key={type} type="button" className={fulfillmentType === type ? 'active' : ''} onClick={() => setFulfillmentType(type)}>{type === 'dine_in' ? 'Eat in' : 'Take away'}</button>)}
      </div>
      {offerItem ? <button type="button" className="business-phone-menu-featured" onClick={() => setSelectedCatalogItemId(String(offerItem._id))}>
        {offerImage ? <img src={offerImage} alt="" /> : null}<span>Chef’s pick</span><b>{offerItem.name}</b>
      </button> : null}
      <div className="business-phone-menu-search"><Search size={12} /><input value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} placeholder="Search dishes" aria-label="Search dishes" /><button type="button" aria-label="Menu filters" aria-expanded={catalogFiltersOpen} onClick={() => setCatalogFiltersOpen((open) => !open)}><SlidersHorizontal size={13} /></button></div>
      {catalogFiltersOpen && <div className="business-phone-menu-sort"><button type="button" className={catalogSort === 'popular' ? 'active' : ''} onClick={() => setCatalogSort('popular')}>Popular</button><button type="button" className={catalogSort === 'price' ? 'active' : ''} onClick={() => setCatalogSort('price')}>Price: low to high</button></div>}
      <div className="business-phone-catalog-categories">
        {['', ...catalogCategories].map((category) => <button type="button" key={category || 'all'} className={catalogCategory === category ? 'active' : ''} onClick={() => setCatalogCategory(category)}>{category || 'For you'}</button>)}
      </div>
      {filteredCatalogItems.length ? <div className="business-phone-menu-grid">{filteredCatalogItems.map((item) => <article className="business-phone-menu-dish" key={item._id}>
        <button type="button" className="business-phone-menu-dish-main" onClick={() => setSelectedCatalogItemId(String(item._id))}>
          {item.imageUrl ? <img src={resolvePreviewImage(item.imageUrl)} alt="" /> : <span className="business-phone-menu-placeholder">🍽️</span>}
          {item.badge && <small className="business-phone-menu-badge">{item.badge === 'offer' ? 'Offer' : item.badge}</small>}
          <span className="business-phone-menu-dish-copy"><b>{item.name}</b><small>{item.prepTimeMinutes ? `${item.prepTimeMinutes} min` : ''}{item.calories ? ` · ${item.calories} kcal` : ''}</small><strong>{item.priceMinor != null ? money(item.priceMinor, item.currency) : 'Price on request'}</strong></span>
        </button>
        <button type="button" className="business-phone-menu-add" aria-label={`Add ${item.name}`} onClick={() => setPreviewCartCount((count) => count + 1)}>+</button>
      </article>)}</div> : <p className="business-phone-catalog-empty">{catalogItems.length ? 'No dishes in this category.' : 'The menu will be available soon.'}</p>}
    </div>
  }

  function renderRetailPreview() {
    if (!isPublished || isArchived) return <p className="business-phone-catalog-empty">The shop is not published yet.</p>
    if (catalogLoading) return <p className="business-phone-catalog-empty">Loading products…</p>
    if (catalogResult.error) return <p className="business-phone-catalog-empty">Unable to load the shop.</p>
    if (selectedCatalogItem) return renderCatalogDetail(selectedCatalogItem)

    const retailCover = resolvePreviewImage(coverImage)
    return <div className="business-phone-retail">
      <div className="business-phone-retail-header"><span>{visual.icon}</span><div><small>{businessLabel}</small><b>{company.name}</b></div><button type="button" onClick={() => setPreviewCartOpen(true)}><ShoppingCart size={13} /><small>{previewCartCount}</small></button></div>
      {previewCartOpen ? <div className="business-phone-catalog-empty-state"><h3>My cart · {previewCartCount}</h3><p>This preview does not submit real orders.</p><button type="button" onClick={() => setPreviewCartOpen(false)}>Continue shopping</button></div> : <>
        <div className="business-phone-retail-cover" style={retailCover ? { backgroundImage: `linear-gradient(180deg, #100c1666, #100c16b8), url("${retailCover}")` } : undefined}>
          <small>{businessLabel}</small><b>{retailView === 'home' ? `Discover ${company.name || 'the shop'}` : 'Explore products'}</b><span>{company.description || 'Technology for everyday life'}</span>
          <button type="button" onClick={() => setRetailView('explore')}>Explore the shop <ArrowUpRight size={11} /></button>
        </div>
        <div className="business-phone-retail-tabs"><button type="button" className={retailView === 'home' ? 'active' : ''} onClick={() => setRetailView('home')}><Home size={12} /> Home</button><button type="button" className={retailView === 'explore' ? 'active' : ''} onClick={() => setRetailView('explore')}><Search size={12} /> Explore</button></div>
        <div className="business-phone-retail-search"><Search size={12} /><input value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} placeholder="Search products" aria-label="Search products" /></div>
        {retailView === 'home' && featuredCatalogItem ? <div className="business-phone-retail-featured"><div><b>Featured</b><button type="button" onClick={() => { setCatalogCategory(''); setCatalogSearch(''); setRetailView('explore') }}>View all ›</button></div>
          <button type="button" className="business-phone-retail-featured-card" onClick={() => setSelectedCatalogItemId(String(featuredCatalogItem._id))}>
            {featuredCatalogItem.imageUrl ? <img src={resolvePreviewImage(featuredCatalogItem.imageUrl)} alt="" /> : <span>{visual.icon}</span>}
            <section><b>{featuredCatalogItem.name}</b><strong>{featuredCatalogItem.priceMinor != null ? money(featuredCatalogItem.priceMinor, featuredCatalogItem.currency) : 'Price on request'}</strong><small>{featuredCatalogItem.category || ''}</small></section>
          </button>
        </div> : null}
        {catalogCategories.length ? <div className="business-phone-catalog-categories">{['', ...catalogCategories].map((category) => <button type="button" key={category || 'all'} className={catalogCategory === category ? 'active' : ''} onClick={() => setCatalogCategory(category)}>{category || 'All'}</button>)}</div> : null}
        {filteredCatalogItems.length ? <><h3 className="business-phone-retail-products-title">{retailView === 'home' ? 'Our products' : 'Explore products'}</h3><div className="business-phone-retail-grid">{(retailView === 'home' ? filteredCatalogItems.slice(0, 4) : filteredCatalogItems).map((item) => <button type="button" key={item._id} onClick={() => setSelectedCatalogItemId(String(item._id))}>
          {item.imageUrl ? <img src={resolvePreviewImage(item.imageUrl)} alt="" /> : <span>{visual.icon}</span>}
          <b>{item.name}</b><small>{item.description || item.category || ''}</small><strong>{item.priceMinor != null ? money(item.priceMinor, item.currency) : 'Price on request'}</strong>
        </button>)}</div></> : <p className="business-phone-catalog-empty">{catalogItems.length ? 'No products match your search.' : 'Products will appear here when available.'}</p>}
      </>}
    </div>
  }

  function renderBottomTabPreview() {
    const pages = {
      bookings: ['Bookings', `Your requests with ${company.name || 'this business'} will appear here.`],
      messages: ['Messages', `Your conversations with ${company.name || 'this business'} will appear here.`],
      profile: ['Profile', 'Sign in to manage your GoOn profile.'],
    }
    const [title, description] = pages[activeBottomTab] || pages.bookings
    return <div className="business-phone-app-page"><h2>{title}</h2><p>{description}</p><button type="button" onClick={() => setActiveBottomTab('home')}>Return to Home</button></div>
  }

  function renderPreviewSection() {
    if (activeSection === 'services') {
      return services.length
        ? <div className={`business-phone-items business-phone-items--${experienceLayout}`}>{services.map((service, index) => {
          const image = resolvePreviewImage(service.image || service.imageUrl)
          const price = Number(service.price)
          return <article className="business-phone-item" key={service._id || index}>
            {image ? <img className="business-phone-service-image" src={image} alt="" /> : <span className="business-phone-service-icon">{visual.icon}</span>}
            <div className="business-phone-service-copy"><b>{service.name || service.title || 'Service'}</b><p>{service.description || 'Détails disponibles auprès de la boutique.'}</p>
              <span>{Number.isFinite(price) && price > 0 ? `${price.toLocaleString('fr-FR')} $` : 'Sur demande'}</span>
            </div>
          </article>
        })}</div>
        : <p>Aucun service enregistré pour cette boutique.</p>
    }
    if (showCatalog) {
      if (!isPublished || isArchived) return <p>Le catalogue est masqué tant que la boutique n’est pas publiée.</p>
      if (catalogLoading) return <p>Chargement du catalogue…</p>
      if (catalogResult.error) return <p>Catalogue indisponible dans cet aperçu.</p>
      return catalogItems.length
        ? <div className={`business-phone-items business-phone-items--${experienceLayout}`}>{catalogItems.map((item) => <article className="business-phone-item" key={item._id}>
          {item.imageUrl || item.image ? <img className="business-phone-service-image" src={resolvePreviewImage(item.imageUrl || item.image)} alt="" /> : null}
          <div className="business-phone-service-copy"><b>{item.name}</b><p>{item.description || item.category || ''}</p>{item.priceMinor != null && <span>{money(item.priceMinor, item.currency)}</span>}</div>
        </article>)}</div>
        : <p>Aucun article public dans ce catalogue.</p>
    }
    if (activeSection === 'gallery') {
      return gallery.length
        ? <div className="business-phone-gallery">{gallery.map((image, index) => <img src={resolvePreviewImage(image)} alt={`${company.name} ${index + 1}`} key={`${image}-${index}`} />)}</div>
        : <p>Aucune photo disponible.</p>
    }
    if (activeSection === 'location') return <div className="business-phone-fact"><MapPin size={14} /><span>{company.location || 'Adresse non renseignée'}{company.openingHours ? ` · ${company.openingHours}` : ''}</span></div>
    if (activeSection === 'contact') return <div className="business-phone-facts">{company.phone && <span>{company.phone}</span>}{company.email && <span>{company.email}</span>}{company.website && <span>{company.website}</span>}</div>
    if (activeSection === 'booking') return <><p>Parcours de réservation configuré dans l’application GoOn.</p><button className="business-phone-cta" disabled>Choisir un service</button></>
    if (activeSection === 'testimonials') return <p>{company.appreciationSummary?.total || 0} avis client</p>
    return <p>Cette section est définie par la configuration de la boutique.</p>
  }

  return <aside className="business-phone-preview" aria-label="Aperçu mobile de la boutique">
    <div className="business-phone-preview-heading"><span><Eye size={14} /> APERÇU CLIENT</span><small>{isArchived ? 'Archivée' : isPublished ? 'Publique' : 'Brouillon'}</small></div>
    <div className="business-phone-frame"><div className="business-phone-screen" style={previewStyle}>
      <div className="business-phone-status"><span className="business-phone-time">9:41</span><i className="business-phone-dynamic-island" /><span className="business-phone-system-icons"><span>••••</span><Wifi size={12} /><BatteryFull size={14} /></span></div>
      <div className="business-phone-toolbar" style={{ backgroundColor: visual.accent, color: '#FFFFFF' }}>
        <button type="button" aria-label="Back preview"><ChevronLeft size={17} /></button>
        <span>{company.name || 'GoOn'}</span>
        <button type="button" className="business-phone-followers" aria-label="Followers"><Heart size={15} /><small>{company.followersCount || company.followerCount || 0}</small></button>
        <button type="button" aria-label="Share preview"><ArrowUpRight size={16} /></button>
      </div>
      {activeBottomTab !== 'home' ? renderBottomTabPreview() : isVehicleRental ? <div className="business-phone-rental-scroll">{renderVehicleRentalPreview()}</div> : isRestaurant && activeSection === 'menu' ? <div className="business-phone-catalog-scroll">{renderRestaurantPreview()}</div> : isRetail && activeSection === 'products' ? <div className="business-phone-catalog-scroll">{renderRetailPreview()}</div> : <div className="business-phone-scroll">
        <div className={`business-phone-hero business-phone-hero--${visual.layout} ${coverImage ? 'has-cover' : 'category-cover'}`} style={coverImage ? { backgroundImage: `linear-gradient(180deg, #10251c18, #10251ca8), url("${resolvePreviewImage(coverImage)}")` } : undefined}>
          {coverImage ? <span className="business-phone-photo-badge">{visual.icon} {businessLabel}</span> : <span className="business-phone-cover-shape" />}
          <div className="business-phone-hero-copy"><b>{company.name}</b>{!coverImage && <span>{businessLabel}</span>}</div>
          {!coverImage && <span className="business-phone-cover-icon">{visual.icon}</span>}
        </div>
        {company.description && <p className="business-phone-description">{company.description}</p>}
        <nav className="business-phone-nav" aria-label="Navigation de la boutique">
          {navItems.map((item) => <button className={activeSection === item.key ? 'active' : ''} key={item.key} onClick={() => setSelectedSection(item.key)}>{item.title}</button>)}
        </nav>
        <div className="business-phone-content business-phone-section"><span className="business-phone-kicker">{businessLabel}</span><h3>{previewTitle}</h3>
          {renderPreviewSection()}
        </div>
      </div>}
      <nav className="business-phone-bottom-nav" aria-label="App navigation preview">
        <button type="button" className={activeBottomTab === 'home' ? 'active' : ''} onClick={() => setActiveBottomTab('home')}><Home size={14} /><small>Home</small></button>
        <button type="button" className={activeBottomTab === 'bookings' ? 'active' : ''} onClick={() => setActiveBottomTab('bookings')}><CalendarDays size={14} /><small>Bookings</small></button>
        <button type="button" className={activeBottomTab === 'messages' ? 'active' : ''} onClick={() => setActiveBottomTab('messages')}><MessageCircle size={14} /><small>Messages</small></button>
        <button type="button" className={activeBottomTab === 'profile' ? 'active' : ''} onClick={() => setActiveBottomTab('profile')}><UserRound size={14} /><small>Profile</small></button>
      </nav>
    </div></div>
    <p className="business-phone-note">Aperçu navigable · actions métier non exécutées depuis ce téléphone.</p>
  </aside>
}

const ORDER_STATUS_LABELS = { draft: 'Brouillon', confirmed: 'Confirmée', ready: 'Prête', fulfilled: 'Servie', cancelled: 'Annulée' }
const ORDER_CHANNEL_LABELS = { pro: 'Espace Pro', restaurant_app: 'Restaurant', retail_app: 'Boutique en ligne' }

function OrdersPage({ tokenUser }) {
  const [orders, setOrders] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [reason, setReason] = useState('')
  const [session, setSession] = useState(null)
  const sessionRef = useRef(null)
  const [sessionNow, setSessionNow] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [busy, setBusy] = useState(false)
  const [revision, reload] = useReload()

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])
  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/orders${queryString({ page: 1, limit: 50, status, q: query })}`, { token }))
      .then((result) => {
        if (!active) return
        const nextOrders = result.data || []
        setOrders(nextOrders)
        setSelectedId((current) => nextOrders.some((order) => order._id === current) ? current : nextOrders[0]?._id || '')
        setError('')
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, query, status, revision])
  useEffect(() => {
    if (!session) return undefined
    const interval = window.setInterval(() => setSessionNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [session])
  useEffect(() => () => {
    const currentSession = sessionRef.current
    if (!currentSession) return
    tokenFor(tokenUser)
      .then((token) => apiRequest(`/admin/assistance-sessions/${currentSession.id}`, { token, method: 'DELETE' }))
      .catch(() => {})
  }, [tokenUser])

  const selectedOrder = orders.find((order) => order._id === selectedId) || null
  const orderCompanyId = selectedOrder?.companyId?._id || selectedOrder?.companyId || ''
  const sessionActive = Boolean(session && String(session.companyId) === String(orderCompanyId) && Date.parse(session.expiresAt) > sessionNow)
  const sessionCompanyMatches = Boolean(session && String(session.companyId) === String(orderCompanyId))
  const actionsByStatus = {
    draft: ['confirm', 'cancel'],
    confirmed: ['ready', 'fulfill', 'cancel'],
    ready: ['fulfill', 'cancel'],
    fulfilled: [],
    cancelled: [],
  }
  const actionLabels = { confirm: 'Confirmer', ready: 'Marquer prête', fulfill: 'Marquer servie', cancel: 'Annuler' }

  async function endSession() {
    if (!session || busy) return true
    setBusy(true)
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`/admin/assistance-sessions/${session.id}`, { token, method: 'DELETE' })
      sessionRef.current = null
      setSession(null)
      setReason('')
      return true
    } catch (sessionError) {
      setError(sessionError.message)
      return false
    } finally { setBusy(false) }
  }

  async function startSession(event) {
    event.preventDefault()
    if (!selectedOrder || busy || reason.trim().length < 8) return
    if (session && !await endSession()) return
    setBusy(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest('/admin/assistance-sessions', {
        token,
        method: 'POST',
        body: { companyId: String(orderCompanyId), reason: reason.trim() },
      })
      sessionRef.current = result.data
      setSession(result.data)
      setSessionNow(Date.parse(result.data.expiresAt) - 15 * 60 * 1000)
    } catch (sessionError) { setError(sessionError.message) } finally { setBusy(false) }
  }

  async function changeOrderStatus(action) {
    if (!selectedOrder || !sessionActive || busy) return
    const confirmation = action === 'cancel'
      ? `Annuler la commande ${selectedOrder.orderNumber} ? Le stock sera rétabli et un paiement autorisé sera libéré.`
      : action === 'confirm' && ['stripe', 'paypal'].includes(selectedOrder.paymentMethod)
        ? `Confirmer ${selectedOrder.orderNumber} et tenter la capture du paiement ?`
        : `${actionLabels[action]} la commande ${selectedOrder.orderNumber} ?`
    if (!window.confirm(confirmation)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/sales-orders/${selectedOrder._id}/${action}`, {
        token,
        method: 'POST',
        assistanceSessionId: session.id,
      })
      setOrders((current) => current.map((order) => order._id === result.data._id ? { ...order, ...result.data } : order))
      setNotice(`Commande ${selectedOrder.orderNumber} : ${actionLabels[action].toLowerCase()} avec succès.`)
      reload()
    } catch (transitionError) { setError(transitionError.message) } finally { setBusy(false) }
  }

  function chooseOrder(order) {
    if (busy) return
    if (session && String(session.companyId) !== String(order.companyId?._id || order.companyId)) {
      endSession().then((ended) => { if (ended) { setSelectedId(order._id); setMobileDetailOpen(true); setNotice(''); setError('') } })
      return
    }
    setSelectedId(order._id)
    setMobileDetailOpen(true)
    setNotice('')
    setError('')
  }

  return <>
    <PageHeading eyebrow="ORDER OPERATIONS" title="Orders" description="Review orders and apply store workflow transitions." action={<button className="secondary-button" onClick={reload} disabled={loading}><RefreshCw className={loading ? 'refresh-icon is-refreshing' : 'refresh-icon'} size={15} /> Actualiser</button>} />
    {error && <ErrorBanner message={error} onRetry={reload} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    <section className={`panel orders-workspace ${mobileDetailOpen ? 'mobile-detail-open' : 'mobile-list-open'}`}>
      <aside className="orders-list-panel">
        <div className="user-list-heading"><b>Commandes</b><small>{orders.length} affichées</small></div>
        <label className="user-search"><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="N° commande, client ou e-mail" aria-label="Rechercher une commande" /></label>
        <div className="queue-filter"><FilterDropdown className="order-status-filter" label="Filtrer les commandes" value={status} options={[{ value: 'all', label: 'Tous les statuts' }, { value: 'draft', label: 'Brouillon' }, { value: 'confirmed', label: 'Confirmée' }, { value: 'ready', label: 'Prête' }, { value: 'fulfilled', label: 'Servie' }, { value: 'cancelled', label: 'Annulée' }]} onChange={setStatus} /></div>
        <div className="orders-list">{orders.map((order) => <button type="button" className={`orders-list-item ${selectedId === order._id ? 'selected' : ''}`} key={order._id} onClick={() => chooseOrder(order)}>
          <div><b>{order.orderNumber}</b><time>{relativeTime(order.createdAt)}</time></div><strong>{order.companyId?.name || 'Boutique'}</strong><small>{order.customer?.name || order.customerId?.name || 'Client'} · {money(order.totalMinor, order.currency)}</small><StatusTag value={order.status} label={ORDER_STATUS_LABELS[order.status]} />
        </button>)}{loading && <LoadingLine />}{!loading && !orders.length && <EmptyState title="Aucune commande" text="Aucune commande ne correspond à ces filtres." />}</div>
      </aside>
      <div className="order-detail-panel">
        <button type="button" className="mobile-detail-back" onClick={() => setMobileDetailOpen(false)}><ChevronLeft size={16} /> Liste des commandes</button>
        {selectedOrder ? <>
          <div className="order-detail-heading"><div><span className="eyebrow">{ORDER_CHANNEL_LABELS[selectedOrder.channel] || humanize(selectedOrder.channel || 'Commande')} · {String(selectedOrder._id).slice(-8).toUpperCase()}</span><h2>{selectedOrder.orderNumber}</h2><p>{selectedOrder.companyId?.name || 'Boutique'} · {selectedOrder.customer?.name || selectedOrder.customerId?.name || 'Client'}</p></div><StatusTag value={selectedOrder.status} label={ORDER_STATUS_LABELS[selectedOrder.status]} /></div>
          <div className="order-meta-grid"><div><small>Paiement</small><b>{humanize(selectedOrder.paymentMethod)} · {humanize(selectedOrder.paymentStatus)}</b></div><div><small>Mode</small><b>{humanize(selectedOrder.fulfillmentType)}</b></div><div><small>Total</small><b>{money(selectedOrder.totalMinor, selectedOrder.currency)}</b></div></div>
          <div className="order-lines">{(selectedOrder.lines || []).map((line) => <div className="order-line" key={line._id || `${line.productId}-${line.productName}`}><span><b>{line.quantity} × {line.productName}</b><small>{[line.size, line.color].filter(Boolean).join(' · ') || line.sku}</small></span><b>{money(line.lineTotalMinor, selectedOrder.currency)}</b></div>)}</div>
          {sessionActive ? <div className="assistance-banner"><div><b>Assistance active · {selectedOrder.companyId?.name || 'Boutique'}</b><span>Motif : {session.reason} · jusqu’à {shortDate(session.expiresAt, true)}</span></div><button className="secondary-button" disabled={busy} onClick={endSession}>Terminer</button></div> : <form className="assistance-start" onSubmit={startSession}><label>Motif d’intervention sur la boutique<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={8} maxLength={500} required placeholder="Décris le problème à résoudre" /></label><button className="secondary-button" disabled={busy || reason.trim().length < 8}>{sessionCompanyMatches ? 'Renouveler la session' : 'Démarrer l’assistance'}</button></form>}
          <div className="order-actions"><b>Actions autorisées</b><div>{(actionsByStatus[selectedOrder.status] || []).map((action) => <button type="button" className={action === 'cancel' ? 'danger-button' : 'secondary-button'} key={action} disabled={!sessionActive || busy} onClick={() => changeOrderStatus(action)}>{busy ? 'Enregistrement…' : actionLabels[action]}</button>)}{!(actionsByStatus[selectedOrder.status] || []).length && <span>Cette commande ne peut plus être modifiée.</span>}</div></div>
        </> : <div className="ticket-empty"><ShoppingBag size={28} /><h2>Sélectionne une commande</h2><p>Le détail et les actions métier apparaîtront ici.</p></div>}
      </div>
    </section>
  </>
}

function PaymentsPage({ tokenUser }) {
  const [items, setItems] = useState([])
  const [totals, setTotals] = useState([])
  const [summary, setSummary] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 1 })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [method, setMethod] = useState('')
  const [status, setStatus] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selected, setSelected] = useState(null)
  const [revision, reload] = useReload()

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])
  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/restaurant-payments${queryString({ page: pagination.page, limit: pagination.limit, search: query, method, status, dateFrom, dateTo })}`, { token }))
      .then((result) => { if (active) { setItems(result.data || []); setTotals(result.totalsByCurrency || []); setSummary(result.summary || []); setPagination(result.pagination || { page: 1, limit: 50, total: 0, pages: 1 }); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision, pagination.page, pagination.limit, query, method, status, dateFrom, dateTo])

  const captured = summary.filter((entry) => entry.status === 'captured')
  const refunded = summary.filter((entry) => entry.status === 'refunded')
  const primaryCurrency = totals[0]?.currency || captured[0]?.currency || 'USD'
  const capturedAmount = captured.filter((entry) => entry.currency === primaryCurrency).reduce((sum, entry) => sum + entry.amountMinor, 0)
  const refundedAmount = refunded.filter((entry) => entry.currency === primaryCurrency).reduce((sum, entry) => sum + entry.amountMinor, 0)
  const trendMap = new Map()
  items.forEach((payment) => {
    if (payment.currency !== primaryCurrency || payment.status !== 'captured') return
    const date = new Date(payment.receivedAt || payment.createdAt)
    if (Number.isNaN(date.getTime())) return
    const key = date.toISOString().slice(0, 10)
    trendMap.set(key, (trendMap.get(key) || 0) + Number(payment.amountMinor || 0))
  })
  const trend = [...trendMap.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-14)
  const trendMax = Math.max(1, ...trend.map(([, value]) => value))

  function exportPayments() {
    const rows = [['Commande', 'Boutique', 'Méthode', 'Opérateur', 'Date', 'Statut', 'Montant', 'Devise'], ...items.map((payment) => [
      payment.salesOrderId?.orderNumber || String(payment.salesOrderId?._id || payment._id),
      payment.companyId?.name || '', payment.method || '', payment.recordedBy?.name || payment.recordedBy?.email || 'Système',
      payment.receivedAt || payment.createdAt || '', payment.status || '', payment.amountMinor || 0, payment.currency || '',
    ])]
    const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `goon-payments-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  function resetFilters() {
    setSearch('')
    setMethod('')
    setStatus('')
    setDateFrom('')
    setDateTo('')
    setPagination((current) => ({ ...current, page: 1 }))
  }

  function changePage(page) {
    setPagination((current) => ({ ...current, page }))
  }

  return <>
    <PageHeading eyebrow="FINANCIAL CONTROL" title="Payments" description="Audit every payment recorded against an order, without exposing provider secrets." action={<div className="page-heading-actions"><button className="secondary-button" onClick={exportPayments} disabled={loading || !items.length}><FileText size={15} /> Exporter CSV</button><button className="secondary-button" onClick={reload} disabled={loading}><RefreshCw className={loading ? 'refresh-icon is-refreshing' : 'refresh-icon'} size={15} /> Actualiser</button></div>} />
    <div className="payment-summary">
      <article className="panel payment-kpi"><div className="payment-kpi-icon"><ShieldCheck size={17} /></div><div><span className="eyebrow">Capturé</span><strong>{money(capturedAmount, primaryCurrency)}</strong><small>{number(captured.reduce((sum, entry) => sum + entry.count, 0))} paiements confirmés</small></div></article>
      <article className="panel payment-kpi"><div className="payment-kpi-icon neutral"><ArrowUpRight size={17} /></div><div><span className="eyebrow">Remboursé</span><strong>{money(refundedAmount, primaryCurrency)}</strong><small>{number(refunded.reduce((sum, entry) => sum + entry.count, 0))} paiements annulés</small></div></article>
      <article className="panel payment-kpi"><div className="payment-kpi-icon neutral"><CreditCard size={17} /></div><div><span className="eyebrow">Volume filtré</span><strong>{number(pagination.total)}</strong><small>{totals.length ? totals.map((entry) => entry.currency).join(' · ') : 'Toutes devises'}</small></div></article>
    </div>
    <section className="panel payment-flow">
      <header><div><span className="eyebrow">CASH FLOW</span><h2>Flux capturé</h2></div><span>{primaryCurrency} · dernières dates chargées</span></header>
      <div className="payment-chart" aria-label="Évolution des paiements capturés">
        {trend.length ? trend.map(([key, value]) => <div className="payment-chart-column" key={key} title={`${shortDate(key)} · ${money(value, primaryCurrency)}`}>
          <div className="payment-chart-track"><span style={{ height: `${Math.max(8, (value / trendMax) * 100)}%` }} /></div>
          <small>{new Date(`${key}T12:00:00`).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}</small>
        </div>) : <div className="payment-chart-empty">Aucun encaissement capturé sur cette sélection.</div>}
      </div>
    </section>
    <section className="panel payment-workspace">
      <div className="payment-toolbar">
        <label className="payment-search"><Search size={14} /><input value={search} onChange={(event) => { setPagination((current) => ({ ...current, page: 1 })); setSearch(event.target.value) }} placeholder="Commande, boutique, référence ou opérateur" /></label>
        <FilterDropdown className="payment-method-filter" label="Filtrer par méthode" value={method} options={[{ value: '', label: 'Toutes méthodes' }, { value: 'cash', label: 'Espèces' }, { value: 'bank_transfer', label: 'Virement' }, { value: 'card_manual', label: 'Carte' }, { value: 'mobile_money_manual', label: 'Mobile money' }, { value: 'stripe', label: 'Stripe' }, { value: 'paypal', label: 'PayPal' }, { value: 'other', label: 'Autre' }]} onChange={(value) => { setPagination((current) => ({ ...current, page: 1 })); setMethod(value) }} />
        <FilterDropdown className="payment-status-filter" label="Filtrer par statut" value={status} options={[{ value: '', label: 'Tous les statuts' }, { value: 'captured', label: 'Capturé' }, { value: 'refunded', label: 'Remboursé' }]} onChange={(value) => { setPagination((current) => ({ ...current, page: 1 })); setStatus(value) }} />
        <label className="payment-date"><span>Du</span><input type="date" value={dateFrom} onChange={(event) => { setPagination((current) => ({ ...current, page: 1 })); setDateFrom(event.target.value) }} /></label>
        <label className="payment-date"><span>Au</span><input type="date" value={dateTo} onChange={(event) => { setPagination((current) => ({ ...current, page: 1 })); setDateTo(event.target.value) }} /></label>
        {(search || method || status || dateFrom || dateTo) && <button className="clear-filter-button" onClick={resetFilters}><X size={13} /> Effacer</button>}
      </div>
      {error && <ErrorBanner message={error} onRetry={reload} />}
      <div className="payment-table-layout">
        <div className="table-scroll">
          <table className="payment-table"><thead><tr><th>COMMANDE</th><th>BOUTIQUE</th><th>MÉTHODE</th><th>OPÉRATEUR</th><th>DATE</th><th>STATUT</th><th>MONTANT</th></tr></thead><tbody>
            {items.map((payment) => <tr key={payment._id} className={selected?._id === payment._id ? 'active-row' : ''} onClick={() => setSelected(payment)}>
              <td><b className="order-ref">{payment.salesOrderId?.orderNumber || String(payment.salesOrderId?._id || payment._id).slice(-8).toUpperCase()}</b>{payment.reference && <small className="payment-reference">Réf. {payment.reference}</small>}</td>
              <td><b>{payment.companyId?.name || 'Entreprise supprimée'}</b><small className="payment-subtext">{humanize(payment.salesOrderId?.channel || 'direct')}</small></td>
              <td><span className="type-label">{humanize(payment.method || 'other')}</span></td>
              <td><b>{payment.recordedBy?.name || payment.recordedBy?.email || 'Système'}</b></td>
              <td className="date-cell">{shortDate(payment.receivedAt || payment.createdAt, true)}</td>
                           <td><StatusTag value={payment.status} /></td>
              <td className="payment-amount"><b>{money(payment.amountMinor, payment.currency)}</b></td>
            </tr>)}
            {loading && <tr><td colSpan="7"><LoadingLine /></td></tr>}
            {!loading && !items.length && <tr><td colSpan="7"><EmptyState title="Aucun paiement" text="Modifie les filtres ou vérifie qu’une commande a enregistré un encaissement." /></td></tr>}
          </tbody></table>
        </div>
        {selected && <aside className="payment-detail">
          <div className="payment-detail-heading"><div><span className="eyebrow">TRANSACTION</span><h3>{selected.salesOrderId?.orderNumber || String(selected._id).slice(-8).toUpperCase()}</h3></div><button className="icon-button" aria-label="Fermer le détail" onClick={() => setSelected(null)}><X size={15} /></button></div>
          <div className="payment-detail-amount"><small>Montant</small><strong>{money(selected.amountMinor, selected.currency)}</strong><StatusTag value={selected.status} /></div>
          <dl className="payment-detail-list"><div><dt>Boutique</dt><dd>{selected.companyId?.name || '—'}</dd></div><div><dt>Commande</dt><dd>{selected.salesOrderId?.orderNumber || '—'}</dd></div><div><dt>Méthode</dt><dd>{humanize(selected.method)}</dd></div><div><dt>Référence</dt><dd>{selected.reference || 'Aucune'}</dd></div><div><dt>Transaction</dt><dd>{selected.providerTransactionId || 'Non fournie'}</dd></div><div><dt>Enregistrée par</dt><dd>{selected.recordedBy?.name || selected.recordedBy?.email || 'Système'}</dd></div><div><dt>Reçue le</dt><dd>{shortDate(selected.receivedAt || selected.createdAt, true)}</dd></div></dl>
          <div className="payment-readonly"><LockKeyhole size={14} /><div><b>Opération contrôlée</b><p>Les remboursements ne sont pas déclenchés depuis cet écran. Utilise l’assistance de la commande concernée pour agir via le fournisseur.</p></div></div>
        </aside>}
      </div>
      <div className="table-pagination"><div><b>{number(pagination.total)}</b> transactions au total</div><div className="pagination-controls"><button className="secondary-button" disabled={pagination.page <= 1 || loading} onClick={() => changePage(pagination.page - 1)}>Précédent</button><span>Page {pagination.page} / {Math.max(1, pagination.pages)}</span><button className="secondary-button" disabled={pagination.page >= pagination.pages || loading} onClick={() => changePage(pagination.page + 1)}>Suivant</button></div></div>
    </section>
  </>
}

function AuditPage({ tokenUser }) {
  const [items, setItems] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 1 })
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [revision, reload] = useReload()
  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/audit-logs${queryString({ page: pagination.page, limit: pagination.limit, q: query })}`, { token }))
      .then((result) => { if (active) { setItems(result.data || []); setPagination(result.pagination || { page: 1, limit: 50, total: 0, pages: 1 }); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, revision, query, pagination.page, pagination.limit])

  function submitSearch(event) {
    event.preventDefault()
    setPagination((current) => ({ ...current, page: 1 }))
    setQuery(search.trim())
  }

  return <>
    <PageHeading eyebrow="SECURITY & COMPLIANCE" title="Audit log" description="History of administrative actions across the platform." action={<button className="secondary-button" onClick={reload} disabled={loading}><RefreshCw size={15} /> Refresh</button>} />
    <section className="panel table-panel"><div className="table-toolbar audit-toolbar"><div className="table-count"><strong>{loading ? '—' : number(pagination.total)}</strong> événements plateforme</div><form className="search-form" onSubmit={submitSearch}><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Action, administrateur, boutique ou motif" aria-label="Rechercher dans le journal" /><button type="submit" aria-label="Rechercher"><ArrowUpRight size={14} /></button></form><span className="readonly-label"><LockKeyhole size={13} /> Journal en lecture seule</span></div>{error && <ErrorBanner message={error} onRetry={reload} />}
      <div className="table-scroll"><table><thead><tr><th>ACTION</th><th>ADMINISTRATEUR</th><th>OBJET</th><th>CHAMPS MODIFIÉS</th><th>MOTIF</th><th>HORODATAGE</th></tr></thead><tbody>
        {items.map((item) => <tr key={item._id}><td><span className="audit-action"><Activity size={14} />{humanize(item.action)}</span></td><td>{item.actorId?.name || item.actorId?.email || 'Administrateur'}</td><td><span className="type-label">{item.entityType || 'plateforme'}{item.entityId ? ` · ${String(item.entityId).slice(-8)}` : ''}</span></td><td className="changed-fields">{item.changedFields?.join(', ') || '—'}</td><td className="audit-reason" title={item.reason || ''}>{item.reason || '—'}</td><td className="date-cell">{shortDate(item.createdAt, true)}</td></tr>)}
        {loading && <tr><td colSpan="6"><LoadingLine /></td></tr>}{!loading && !error && !items.length && <tr><td colSpan="6"><EmptyState title="Aucun événement enregistré" text={query ? 'Aucun résultat ne correspond à cette recherche.' : 'Les événements plateforme apparaîtront ici.'} /></td></tr>}
      </tbody></table></div><div className="table-pagination"><span>Page {pagination.page} sur {Math.max(1, pagination.pages)} · Journal immuable</span><div className="pagination-controls"><button className="secondary-button" disabled={pagination.page <= 1 || loading} onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}>Précédent</button><span>{pagination.total ? `${number((pagination.page - 1) * pagination.limit + 1)}–${number(Math.min(pagination.page * pagination.limit, pagination.total))} sur ${number(pagination.total)}` : '0 événement'}</span><button className="secondary-button" disabled={pagination.page >= pagination.pages || loading} onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}>Suivant</button></div></div>
    </section>
  </>
}

function UnavailablePage({ title, description }) {
  return <><PageHeading eyebrow="MODULE PLATEFORME" title={title} description="Ce module est prévu dans la console GoOn Operations." /><section className="unavailable-panel"><div className="unavailable-icon"><CircleDashed size={23} /></div><div><span className="eyebrow">API À CONNECTER</span><h2>Gestion non disponible</h2><p>{description}</p></div><span className="module-status">EN ATTENTE</span></section></>
}

function ErrorBanner({ message, onRetry }) { return <div className="error-banner"><AlertTriangle size={16} /><span>{message}</span>{onRetry && <button onClick={onRetry} title="Réessayer" aria-label="Réessayer"><RefreshCw size={15} /></button>}</div> }
function LoadingLine() { return <div className="loading-line"><span className="spinner small" />Chargement des données…</div> }
function EmptyState({ title, text }) { return <div className="empty-state"><span className="empty-mark"><X size={15} /></span><b>{title}</b><p>{text}</p></div> }
function StatusTag({ value, label }) {
  const normalized = String(value || '').toLowerCase()
  const state = ['active', 'verified', 'complete', 'completed', 'resolved', 'closed'].includes(normalized) ? 'good' : ['new', 'urgent', 'incomplete', 'pending', 'awaiting_support', 'interrupted', 'expired'].includes(normalized) ? 'attention' : 'neutral'
  return <span className={`status-tag ${state}`}><i />{label || humanize(value || 'inconnu')}</span>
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
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `il y a ${hours} h`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'hier' : `il y a ${days} j`
}
function notificationVisual(item) {
  const domain = String(item.action || '').split('.')[0]
  const visuals = {
    delegation: { Icon: UserCog, tone: 'purple' },
    communication: { Icon: Send, tone: 'blue' },
    banner: { Icon: Image, tone: 'amber' },
    header_decoration: { Icon: Image, tone: 'amber' },
    support_ticket: { Icon: Headset, tone: 'rose' },
    moderation: { Icon: ShieldCheck, tone: 'rose' },
    rewards: { Icon: Gift, tone: 'green' },
    loyalty: { Icon: Gift, tone: 'green' },
    gamification: { Icon: Gift, tone: 'green' },
    subscription: { Icon: CreditCard, tone: 'blue' },
    sales_order: { Icon: ShoppingBag, tone: 'blue' },
    order: { Icon: ShoppingBag, tone: 'blue' },
    user: { Icon: Users, tone: 'purple' },
    employee: { Icon: Users, tone: 'purple' },
    role: { Icon: Users, tone: 'purple' },
  }
  return visuals[domain] || { Icon: Activity, tone: 'slate' }
}
function describeActivity(item) {
  const parts = String(item.action || '').split('.')
  const domain = parts[0]
  const rawVerb = parts[parts.length - 1] || ''
  if (domain === 'support_ticket') {
    if (item.status === 'awaiting_support') return 'a répondu à une demande de support'
    return item.status === 'new' ? 'a ouvert une demande de support' : 'a mis à jour une demande de support'
  }
  const isAttempt = rawVerb.endsWith('_attempt')
  const verb = isAttempt ? rawVerb.slice(0, -'_attempt'.length) : rawVerb
  const phrases = {
    accept_invite: 'a accepté une invitation pour',
    add: 'a ajouté',
    archive: 'a archivé',
    cancel: 'a annulé',
    confirm: 'a confirmé',
    create: 'a créé',
    delete: 'a supprimé',
    fulfill: 'a traité',
    grace_grant: 'a accordé une période de grâce pour',
    grace_revoke: 'a retiré une période de grâce pour',
    grant: 'a accordé',
    invite: 'a invité',
    invite_revoke: 'a annulé une invitation pour',
    issue: 'a émis',
    movement: 'a enregistré un mouvement pour',
    payment: 'a enregistré un paiement pour',
    receive: 'a réceptionné',
    reject: 'a refusé',
    reply: 'a répondu à',
    resume: 'a réactivé',
    revoke: 'a révoqué',
    seed: 'a initialisé',
    send: 'a envoyé',
    setup_link: 'a généré un lien sécurisé pour',
    update: 'a modifié',
  }
  const attemptPhrases = {
    archive: 'a tenté d’archiver',
    cancel: 'a tenté d’annuler',
    confirm: 'a tenté de confirmer',
    create: 'a tenté de créer',
    delete: 'a tenté de supprimer',
    fulfill: 'a tenté de traiter',
    grace_grant: 'a tenté d’accorder une période de grâce pour',
    grace_revoke: 'a tenté de retirer une période de grâce pour',
    grant: 'a tenté d’accorder',
    revoke: 'a tenté de révoquer',
    send: 'a tenté d’envoyer',
    update: 'a tenté de modifier',
  }
  const entities = {
    platform_delegation: 'un accès délégué',
    communication_campaign: 'une campagne de communication',
    banner: 'une bannière',
    header_decoration: 'une décoration d’en-tête',
    support_ticket: 'une demande de support',
    rewards_rule: 'une règle de récompenses',
    rewards_account: 'un compte de récompenses',
    rewards_transaction: 'une transaction de récompenses',
    rewards_point_claim: 'une demande de points',
    loyalty_reward_offer: 'une offre de récompense',
    loyalty_reward_redemption: 'une utilisation de récompense',
    gamification_season: 'une saison de gamification',
    gamification_level: 'un niveau',
    gamification_badge: 'un badge',
    gamification_mission: 'une mission',
    gamification_challenge: 'un défi',
    gamification_bonus: 'un bonus',
    merchant_campaign: 'une campagne marchand',
    company: 'une entreprise',
    customer: 'un client',
    user: 'un utilisateur',
    role: 'un rôle',
    employee: 'un employé',
    employee_invitation: 'une invitation d’équipe',
    sales_order: 'une commande',
    subscription: 'un abonnement',
    product: 'un produit',
    marketplace_listing: 'une annonce',
    team_call_room: 'une salle d’appel',
  }
  const phrase = (isAttempt && attemptPhrases[verb]) || phrases[verb] || (isAttempt ? `a tenté de ${humanize(verb).toLowerCase()}` : humanize(verb).toLowerCase())
  const entity = entities[item.entityType] || humanize(item.entityType).toLowerCase()
  return `${phrase} ${entity}`.trim()
}
function isNotificationUnread(item, readAt) {
  return (item.action === 'support_ticket.reply' && item.status === 'awaiting_support')
    || Date.parse(item.createdAt) > readAt
}
function money(amountMinor, currency) {
  if (amountMinor === undefined || amountMinor === null || !currency) return '—'
  try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(Number(amountMinor) / 100) }
  catch { return `${(Number(amountMinor) / 100).toLocaleString('fr-FR')} ${currency}` }
}
function humanize(value) { return String(value || '').replace(/[._-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) }

export default App

function CommunicationsPage({ tokenUser }) {
  const [channel, setChannel] = useState('email')
  const [audience, setAudience] = useState('all')
  const [search, setSearch] = useState('')
  const [selectedRecipient, setSelectedRecipient] = useState(null)
  const [audienceInfo, setAudienceInfo] = useState({ count: null, matches: [] })
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [media, setMedia] = useState(null)
  const [mediaUploading, setMediaUploading] = useState(false)
  const [campaigns, setCampaigns] = useState([])
  const [selectedCampaign, setSelectedCampaign] = useState(null)
  const [campaignDetailLoading, setCampaignDetailLoading] = useState(false)
  const [audienceLoading, setAudienceLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    const loadCampaigns = async () => {
      try {
        const token = await tokenFor(tokenUser)
        const result = await apiRequest('/admin/communications', { token })
        if (active) setCampaigns(Array.isArray(result.data) ? result.data : [])
      } catch (loadError) {
        if (active) setError(loadError.message)
      }
    }
    loadCampaigns()
    const interval = window.setInterval(loadCampaigns, 5000)
    return () => { active = false; window.clearInterval(interval) }
  }, [tokenUser])

  useEffect(() => {
    if (previewMode) return undefined
    const timer = window.setTimeout(async () => {
      setAudienceLoading(true)
      try {
        const token = await tokenFor(tokenUser)
        const result = await apiRequest(`/admin/communications/audience${queryString({
          channel,
          audience,
          q: audience === 'individual' ? search.trim() : '',
          recipientId: audience === 'individual' ? selectedRecipient?.id : '',
        })}`, { token })
        setAudienceInfo(result.data || { count: null, matches: [] })
      } catch (loadError) {
        setError(loadError.message)
      } finally {
        setAudienceLoading(false)
      }
    }, 250)
    return () => window.clearTimeout(timer)
  }, [tokenUser, channel, audience, search, selectedRecipient?.id])

  function changeAudience(value) {
    setAudience(value)
    setSelectedRecipient(null)
    setSearch('')
  }

  async function uploadCampaignMedia(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setMediaUploading(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await uploadAttachment('/admin/communications/media', { token, file, fieldName: 'media' })
      setMedia(result.data || null)
    } catch (uploadError) {
      setError(uploadError.message)
    } finally {
      setMediaUploading(false)
    }
  }

  async function openCampaign(campaign) {
    setCampaignDetailLoading(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/communications/${campaign._id}`, { token })
      setSelectedCampaign(result.data)
    } catch (detailError) {
      setError(detailError.message)
    } finally {
      setCampaignDetailLoading(false)
    }
  }

  async function sendCampaign(event) {
    event.preventDefault()
    if (sending || !title.trim() || !message.trim() || !audienceInfo.count) return
    const channelLabel = channel === 'email' ? 'e-mail' : 'notification push'
    const targetLabel = audience === 'individual' ? selectedRecipient?.email : `${audienceInfo.count} comptes`
    if (!window.confirm(`Envoyer ${channelLabel} à ${targetLabel} ? Cette action ne peut pas être annulée.`)) return
    setSending(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest('/admin/communications', {
        token,
        method: 'POST',
        body: {
          channel,
          audience,
          ...(audience === 'individual' ? { recipientId: selectedRecipient?.id } : {}),
          title: title.trim(),
          message: message.trim(),
          mediaUrl: media?.url || '',
          mediaType: media?.mediaType || 'none',
        },
      })
      setNotice(`Campagne ${result.data?._id || ''} mise en file pour ${result.data?.totalRecipients || audienceInfo.count} compte(s).`)
      setSelectedCampaign(result.data || null)
      setMedia(null)
      const refreshed = await apiRequest('/admin/communications', { token })
      setCampaigns(Array.isArray(refreshed.data) ? refreshed.data : [])
    } catch (sendError) {
      setError(sendError.message)
    } finally {
      setSending(false)
    }
  }

  const audienceLabel = audience === 'all' ? 'Tous les comptes' : audience === 'users' ? 'Comptes User' : audience === 'professionals' ? 'Comptes Pro' : 'Compte individuel'
  const countLabel = audienceLoading ? 'Calcul…' : audienceInfo.count === null ? 'Recherche requise' : `${audienceInfo.count} destinataire${audienceInfo.count === 1 ? '' : 's'}`

  if (selectedCampaign) return <>
    <PageHeading eyebrow="HISTORIQUE DE COMMUNICATION" title={selectedCampaign.title} description="Contenu et livraison de la campagne envoyée." action={<button type="button" className="secondary-button" onClick={() => setSelectedCampaign(null)}><ChevronLeft size={15} /> Retour aux campagnes</button>} />
    {notice && <div className="success-notice" role="status">{notice}</div>}
    <section className="panel communication-detail-page">
      <div className="communication-detail-toolbar"><StatusTag value={selectedCampaign.status} /><span>{new Date(selectedCampaign.createdAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</span><b>{selectedCampaign.channel === 'email' ? 'E-mail' : 'Push + inbox'}</b></div>
      <div className="communication-detail-audience"><Users size={15} /><span>{selectedCampaign.audience === 'all' ? 'Tous les comptes' : selectedCampaign.audience === 'users' ? 'Comptes User' : selectedCampaign.audience === 'professionals' ? 'Comptes Pro' : 'Compte individuel'}</span><strong>{selectedCampaign.totalRecipients} destinataires</strong></div>
      <div className="communication-detail-message"><h2>{selectedCampaign.title}</h2><p>{selectedCampaign.message}</p></div>
      {selectedCampaign.mediaUrl && selectedCampaign.mediaType === 'image' ? <img className="communication-detail-media" src={resolvePreviewImage(selectedCampaign.mediaUrl)} alt="Média de campagne" /> : null}
      {selectedCampaign.mediaUrl && selectedCampaign.mediaType === 'video' ? <video className="communication-detail-media" src={resolvePreviewImage(selectedCampaign.mediaUrl)} controls playsInline /> : null}
      <div className="communication-detail-stats"><div><small>Traités</small><b>{selectedCampaign.processedRecipients}/{selectedCampaign.totalRecipients}</b></div><div><small>Inbox créée</small><b>{selectedCampaign.deliveredCount}</b></div><div><small>Push échoués</small><b>{selectedCampaign.pushFailedCount || 0}</b></div><div><small>Ignorés / échecs</small><b>{(selectedCampaign.skippedCount || 0) + (selectedCampaign.failedCount || 0)}</b></div></div>
      {selectedCampaign.lastError ? <p className="communication-campaign-error">{selectedCampaign.lastError}</p> : null}
    </section>
  </>

  return <>
    <PageHeading eyebrow="DIRECT COMMUNICATIONS" title="Email & Push" description="Send a platform update to all members, a user/pro audience, or one account." />
    {error && <ErrorBanner message={error} onRetry={() => setError('')} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    <div className="communications-layout">
      <section className="panel communications-composer">
        <div className="panel-heading"><div><span className="eyebrow">NOUVELLE CAMPAGNE</span><h2>Composer un message</h2></div><span className="panel-meta">Envoi confirmé manuellement</span></div>
        <form onSubmit={sendCampaign}>
          <div className="communications-fields">
            <label>Canal<FilterDropdown label="Canal" value={channel} options={[{ value: 'email', label: 'E-mail' }, { value: 'push', label: 'Notification push + inbox GoOn' }]} onChange={(value) => { setChannel(value); setAudienceInfo({ count: null, matches: [] }) }} /></label>
            <label>Audience<FilterDropdown label="Audience" value={audience} options={[{ value: 'all', label: 'Tous les comptes' }, { value: 'users', label: 'Comptes User uniquement' }, { value: 'professionals', label: 'Comptes Pro (propriétaires et équipes)' }, { value: 'individual', label: 'Un compte précis' }]} onChange={changeAudience} /></label>
          </div>
          {audience === 'individual' ? <div className="communication-recipient-picker">
            <label>Rechercher un compte<input value={search} onChange={(event) => { setSearch(event.target.value); setSelectedRecipient(null) }} placeholder="Nom ou adresse e-mail" autoComplete="off" /></label>
            {selectedRecipient ? <div className="communication-selected-recipient"><span><b>{selectedRecipient.name}</b><small>{selectedRecipient.email}</small></span><button type="button" onClick={() => setSelectedRecipient(null)}>Changer</button></div> : search.trim().length >= 2 ? <div className="communication-recipient-results">{audienceInfo.matches.map((recipient) => <button type="button" key={recipient.id} onClick={() => setSelectedRecipient(recipient)}><b>{recipient.name}</b><small>{recipient.email}</small></button>)}{!audienceLoading && !audienceInfo.matches.length && <span>Aucun compte correspondant.</span>}</div> : <small>Saisis au moins 2 caractères pour rechercher un destinataire.</small>}
          </div> : null}
          <div className="communication-audience-summary"><Users size={15} /><span>{audienceLabel}</span><b>{countLabel}</b></div>
          <label>{channel === 'email' ? 'Objet de l’e-mail' : 'Titre de la notification'}<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required placeholder={channel === 'email' ? 'Information importante pour les membres GoOn' : 'Actualité GoOn'} /></label>
          <label>Message<textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={5000} rows={6} required placeholder="Rédige l’information à transmettre…" /><small>{message.length}/5000</small></label>
          <div className="communication-media-field"><label>Visuel de la campagne (facultatif)<input type="file" accept="image/*,video/*" onChange={uploadCampaignMedia} disabled={mediaUploading || sending} /></label>{mediaUploading ? <small>Envoi du média…</small> : null}{media ? <div className="communication-media-preview">{media.mediaType === 'image' ? <img src={resolvePreviewImage(media.url)} alt="Média de campagne" /> : <video src={resolvePreviewImage(media.url)} controls playsInline />}<span>{media.mediaType === 'video' ? 'Vidéo jointe' : 'Image jointe'}</span><button type="button" onClick={() => setMedia(null)} aria-label="Retirer le média">Retirer</button></div> : null}</div>
          {channel === 'email' ? <p className="communication-config-note">La livraison e-mail nécessite `RESEND_API_KEY` et `EMAIL_FROM` ; pour un média stocké localement, configure aussi `PUBLIC_API_URL`.</p> : <p className="communication-config-note">Les notifications respectent les préférences générales et l’option digest de chaque compte.</p>}
          <div className="communication-submit"><span>Les adresses des destinataires ne sont jamais visibles entre elles.</span><button className="primary-button" disabled={sending || mediaUploading || audienceLoading || !audienceInfo.count || !title.trim() || !message.trim() || (audience === 'individual' && !selectedRecipient)}><Send size={14} />{sending ? 'Mise en file…' : 'Confirmer l’envoi'}</button></div>
        </form>
      </section>
      <section className="panel communications-history">
        <div className="panel-heading"><div><span className="eyebrow">ACTIVITÉ</span><h2>Campagnes récentes</h2></div><span className="panel-meta">Actualisation automatique</span></div>
        <div className="communications-campaign-list">{campaigns.map((campaign) => <article key={campaign._id}>
          <button type="button" className="communication-campaign-open" onClick={() => openCampaign(campaign)} disabled={campaignDetailLoading}><span><b>{campaign.title}</b><small>{campaign.channel === 'email' ? 'E-mail' : 'Push'} · {campaign.audience === 'all' ? 'Tous' : campaign.audience === 'users' ? 'User' : campaign.audience === 'professionals' ? 'Pro' : 'Individuel'} · {new Date(campaign.createdAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}{campaign.mediaType && campaign.mediaType !== 'none' ? ` · ${campaign.mediaType === 'video' ? 'Vidéo' : 'Image'}` : ''}</small></span><ChevronRight size={15} /></button>
          <StatusTag value={campaign.status} />
          <small>{campaign.processedRecipients}/{campaign.totalRecipients} traités · {campaign.deliveredCount} inbox · {campaign.skippedCount || 0} ignorés · {campaign.pushFailedCount || 0} push échoués · {campaign.failedCount} échecs</small>
          {campaign.lastError ? <small className="communication-campaign-error">{campaign.lastError}</small> : null}
        </article>)}{!campaigns.length && <EmptyState title="Aucune campagne" text="Les messages envoyés apparaîtront ici avec leur progression." />}</div>
      </section>
    </div>
  </>
}

const ACCOUNT_STATUS_LABELS = { active: 'Actif', suspended: 'Suspendu' }

function UsersPage({ tokenUser, onOpenBusiness }) {
  const [users, setUsers] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 30, total: 0, pages: 1 })
  const [selectedId, setSelectedId] = useState('')
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
  const [loadedUser, setSelectedUser] = useState(null)
  const selectedUser = loadedUser?._id === selectedId ? loadedUser : null
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [accessFilter, setAccessFilter] = useState('all')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [saving, setSaving] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [businessSearch, setBusinessSearch] = useState('')
  const [businessScope, setBusinessScope] = useState('all')
  const [selectedStatistic, setSelectedStatistic] = useState('')
  const [activityItems, setActivityItems] = useState([])
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState('')
  const [activitySearch, setActivitySearch] = useState('')
  const [activityFilter, setActivityFilter] = useState('all')
  const [expandedActivityId, setExpandedActivityId] = useState('')
  const [revision, reload] = useReload()

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/users${queryString({ page: pagination.page, limit: pagination.limit, q: query, status: accessFilter === 'all' ? '' : accessFilter })}`, { token }))
      .then((result) => {
        if (!active) return
        const nextUsers = result.data || []
        setUsers(nextUsers)
        setPagination(result.pagination || { page: 1, limit: 30, total: nextUsers.length, pages: 1 })
        setError('')
        setSelectedId((current) => nextUsers.some((item) => item._id === current) ? current : nextUsers[0]?._id || '')
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, query, accessFilter, revision, pagination.page, pagination.limit])

  useEffect(() => {
    if (previewMode) return undefined
    if (!selectedId) {
      return undefined
    }
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/users/${selectedId}`, { token }))
      .then((result) => { if (active) { setSelectedUser(result.data); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
    return () => { active = false }
  }, [tokenUser, selectedId, revision])

  useEffect(() => {
    if (previewMode || !selectedId || !selectedStatistic || selectedStatistic === 'businesses') return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/users/${selectedId}/activity${queryString({ type: selectedStatistic })}`, { token }))
      .then((result) => { if (active) setActivityItems(Array.isArray(result.data) ? result.data : []) })
      .catch((loadError) => { if (active) setActivityError(loadError.message) })
      .finally(() => { if (active) setActivityLoading(false) })
    return () => { active = false }
  }, [tokenUser, selectedId, selectedStatistic, revision])

  function toggleStatistic(statisticKey) {
    const nextStatistic = selectedStatistic === statisticKey ? '' : statisticKey
    setSelectedStatistic(nextStatistic)
    setActivityItems([])
    setActivityLoading(Boolean(nextStatistic && nextStatistic !== 'businesses'))
    setActivityError('')
    setActivitySearch('')
    setActivityFilter('all')
    setExpandedActivityId('')
  }

  async function updateAccess(status) {
    if (!selectedUser || saving || reason.trim().length < 8) return
    const action = status === 'suspended' ? 'Suspend' : 'Reactivate'
    if (!window.confirm(`${action} access for ${selectedUser.name || selectedUser.email}?`)) return
    setSaving(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/users/${selectedUser._id}/access`, {
        token,
        method: 'PATCH',
        body: { status, reason: reason.trim() },
      })
      setSelectedUser((current) => ({ ...current, ...result.data }))
      setReason('')
      reload()
    } catch (saveError) {
      setError(saveError.message)
      reload()
    } finally {
      setSaving(false)
    }
  }

  async function copyUserId() {
    if (!selectedUser?._id) return
    try {
      await navigator.clipboard.writeText(selectedUser._id)
      setNotice('Identifiant du compte copié.')
      setError('')
    } catch {
      setError('Impossible d’accéder au presse-papiers dans ce navigateur.')
    }
  }

  async function sendUserPasswordReset() {
    if (!auth || !selectedUser?.email || resetBusy) return
    if (!window.confirm(`Envoyer un e-mail de réinitialisation à ${selectedUser.email} ?`)) return
    setResetBusy(true)
    setError('')
    setNotice('')
    try {
      await sendPasswordResetEmail(auth, selectedUser.email)
      setNotice(`E-mail de réinitialisation envoyé à ${selectedUser.email}.`)
    } catch (resetError) {
      setError(resetError.code === 'auth/user-not-found'
        ? 'Aucun compte Firebase ne correspond à cette adresse e-mail.'
        : resetError.message)
    } finally {
      setResetBusy(false)
    }
  }

  const isSuspended = selectedUser?.adminAccessStatus === 'suspended'
  const detailLoading = Boolean(selectedId && !selectedUser && !error)
  const visibleBusinesses = (selectedUser?.businesses || []).filter((business) => {
    const matchesScope = businessScope === 'all'
      || (businessScope === 'owner' ? business.accessRole === 'Owner' : business.accessRole !== 'Owner')
    const query = businessSearch.trim().toLowerCase()
    const matchesSearch = !query || [business.name, business.businessTypeId, business.accessRole].some((value) => String(value || '').toLowerCase().includes(query))
    return matchesScope && matchesSearch
  })
  const statistics = selectedUser?.statistics || {}
  const appointmentsSent = Number(statistics.appointmentsSent) || 0
  const appointmentsReceived = Number(statistics.appointmentsReceived) || 0
  const messagesSent = Number(statistics.messagesSent) || 0
  const messagesReceived = Number(statistics.messagesReceived) || 0
  const notificationsTotal = Number(statistics.notificationsTotal) || 0
  const notificationsUnread = Number(statistics.notificationsUnread) || 0
  const ownerBusinessCount = (selectedUser?.businesses || []).filter((business) => business.accessRole === 'Owner').length
  const verifiedBusinessCount = (selectedUser?.businesses || []).filter((business) => business.isVerified).length
  const userStatistics = [
    { key: 'businesses', label: 'Boutiques liées', value: selectedUser?.businesses?.length || 0, note: 'Propriétaire ou équipe', icon: Building2, tone: 'mint' },
    { key: 'appointments', label: 'Rendez-vous', value: appointmentsSent + appointmentsReceived, note: `${number(appointmentsSent)} envoyés · ${number(appointmentsReceived)} reçus`, icon: CalendarDays, tone: 'blue' },
    { key: 'messages', label: 'Messages', value: messagesSent + messagesReceived, note: `${number(messagesSent)} envoyés · ${number(messagesReceived)} reçus`, icon: MessageCircle, tone: 'violet' },
    { key: 'notifications', label: 'Notifications', value: notificationsTotal, note: `${number(notificationsUnread)} non lues`, icon: Bell, tone: 'rose' },
  ]
  const activityStatuses = [...new Set(activityItems.map((item) => String(item.status || '').trim()).filter(Boolean))]
  const activityQuery = activitySearch.trim().toLowerCase()
  const visibleActivityItems = activityItems.filter((item) => {
    const searchableText = [item.companyName, item.title, item.type, item.status, item.text, item.message].join(' ').toLowerCase()
    const matchesSearch = !activityQuery || searchableText.includes(activityQuery)
    let matchesFilter = true
    if (selectedStatistic === 'appointments') {
      if (activityFilter === 'sent' || activityFilter === 'received') matchesFilter = item.direction === activityFilter
      else if (activityFilter.startsWith('status:')) matchesFilter = item.status === activityFilter.slice(7)
    } else if (selectedStatistic === 'notifications') {
      if (activityFilter === 'unread') matchesFilter = !item.read
      else if (activityFilter === 'read') matchesFilter = Boolean(item.read)
    }
    return matchesSearch && matchesFilter
  })
  return <>
    <PageHeading eyebrow="ACCOUNT MANAGEMENT" title="User accounts" description="Review account access and linked businesses." action={<button className="secondary-button" onClick={() => { setLoading(true); reload() }} disabled={loading} aria-busy={loading}><RefreshCw className={loading ? 'refresh-icon is-refreshing' : 'refresh-icon'} size={15} /> Actualiser</button>} />
    {error && <ErrorBanner message={error} onRetry={() => { setLoading(true); reload() }} />}
    <section className={`panel user-workspace ${mobileDetailOpen ? 'mobile-detail-open' : 'mobile-list-open'}`}>
      <aside className="user-list-panel">
        <div className="user-list-heading"><b>Accounts</b><small>{number(pagination.total)} au total</small></div>
        <div className="user-list-filters"><label className="user-search"><Search size={14} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPagination((current) => ({ ...current, page: 1 })) }} placeholder="Search name or email" aria-label="Search users" /></label><FilterDropdown className="user-access-filter" label="Filtrer les comptes par accès" value={accessFilter} options={[{ value: 'all', label: 'Tous les comptes' }, { value: 'active', label: 'Actifs' }, { value: 'suspended', label: 'Suspendus' }]} onChange={(value) => { setAccessFilter(value); setPagination((current) => ({ ...current, page: 1 })) }} /></div>
        <div className="user-list">
          {users.map((item) => <button type="button" className={`user-list-item ${selectedId === item._id ? 'selected' : ''}`} key={item._id} onClick={() => { setSelectedId(item._id); setMobileDetailOpen(true); setSelectedUser(null); setReason(''); setSelectedStatistic(''); setActivityItems([]); setActivityLoading(false); setActivityError(''); setActivitySearch(''); setActivityFilter('all'); setExpandedActivityId('') }}>
            <span className="user-list-avatar">{(item.name || item.email || 'U').slice(0, 1).toUpperCase()}</span>
            <span className="user-list-copy"><b>{item.name || 'Compte sans nom'}</b><small>{item.email}</small><small>{item.businessCount} boutiques · vu {relativeTime(item.lastActiveAt)}</small></span>
            <StatusTag value={item.adminAccessStatus || 'active'} label={ACCOUNT_STATUS_LABELS[item.adminAccessStatus || 'active']} />
          </button>)}
          {loading && <LoadingLine />}
          {!loading && !users.length && <EmptyState title="Aucun compte trouvé" text="Essaie une autre recherche." />}
        </div>
        <div className="user-pagination"><span>{pagination.total ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} sur ${number(pagination.total)}` : '0 compte'}</span><div><button type="button" className="secondary-button" aria-label="Page précédente" disabled={loading || pagination.page <= 1} onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}>Précédent</button><span>Page {pagination.page} / {Math.max(1, pagination.pages)}</span><button type="button" className="secondary-button" aria-label="Page suivante" disabled={loading || pagination.page >= pagination.pages} onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}>Suivant</button></div></div>
      </aside>
      <div className="user-detail-panel">
        <button type="button" className="mobile-detail-back" onClick={() => setMobileDetailOpen(false)}><ChevronLeft size={16} /> Liste des comptes</button>
        {detailLoading ? <LoadingLine /> : selectedUser ? <>
          <div className="user-detail-head">
            <span className="user-detail-avatar">{(selectedUser.name || selectedUser.email || 'U').slice(0, 1).toUpperCase()}</span>
            <div className="user-detail-copy"><h2>{selectedUser.name || 'Compte sans nom'}</h2><p>{selectedUser.email}</p></div>
            <StatusTag value={selectedUser.adminAccessStatus || 'active'} label={ACCOUNT_STATUS_LABELS[selectedUser.adminAccessStatus || 'active']} />
          </div>
          <div className="user-detail-tools"><button type="button" className="secondary-button" onClick={copyUserId}><Copy size={14} /> Copier l’ID</button><button type="button" className="secondary-button" onClick={sendUserPasswordReset} disabled={!firebaseConfigured || !selectedUser.email || resetBusy}><KeyRound size={14} />{resetBusy ? 'Envoi…' : 'Réinitialiser le mot de passe'}</button></div>
          {notice && <div className="success-notice user-notice" role="status">{notice}</div>}
          <div className="user-facts"><span>Créé {shortDate(selectedUser.createdAt)}</span><span>Dernière activité {relativeTime(selectedUser.lastActiveAt)}</span></div>
          <section className="user-stats" aria-label="Statistiques d’utilisation du compte">
            <div className="user-section-heading"><b>Statistiques d’utilisation</b><span>Activité enregistrée</span></div>
            <div className="user-stats-grid">
              {userStatistics.map(({ key, label, value, note, icon: Icon, tone }) => <button type="button" className={`user-stat-card ${selectedStatistic === key ? 'selected' : ''}`} key={key} onClick={() => toggleStatistic(key)} aria-expanded={selectedStatistic === key} aria-controls="user-stat-details">
                <span className={`user-stat-icon ${tone}`}><Icon size={15} strokeWidth={1.8} /></span>
                <span className="user-stat-main"><strong>{number(value)}</strong><small>{label}</small></span>
                <span className="user-stat-note">{note}</span>
              </button>)}
            </div>
          </section>
          {selectedStatistic && <section className="user-stat-detail" id="user-stat-details" aria-live="polite">
            <div className="user-stat-detail-header">
              <div><b>{userStatistics.find((item) => item.key === selectedStatistic)?.label}</b><small>{selectedStatistic === 'businesses' ? 'Répartition des boutiques liées' : '50 éléments récents maximum'}</small></div>
              <button type="button" className="user-stat-close" onClick={() => toggleStatistic(selectedStatistic)} aria-label="Fermer le détail"><X size={14} /></button>
            </div>
            {selectedStatistic === 'businesses' ? <div className="user-stat-summary">
              <span><strong>{number(ownerBusinessCount)}</strong><small>Propriétaire</small></span>
              <span><strong>{number(Math.max(0, (selectedUser.businesses?.length || 0) - ownerBusinessCount))}</strong><small>Équipe</small></span>
              <span><strong>{number(verifiedBusinessCount)}</strong><small>Vérifiées</small></span>
              <p>Les boutiques ci-dessous peuvent être ouvertes pour gérer leur fiche.</p>
            </div> : activityLoading ? <LoadingLine /> : activityError ? <p className="user-business-empty">{activityError}</p> : activityItems.length ? <div>
              <div className="user-stat-activity-tools">
                <label className="user-stat-search"><Search size={13} /><input value={activitySearch} onChange={(event) => setActivitySearch(event.target.value)} placeholder={selectedStatistic === 'notifications' ? 'Filtrer les notifications' : 'Filtrer par boutique'} aria-label="Filtrer les détails de statistique" /></label>
                {selectedStatistic === 'appointments' && <FilterDropdown className="activity-filter-select" label="Filtrer les rendez-vous" value={activityFilter} options={[{ value: 'all', label: 'Tous' }, { value: 'sent', label: 'Envoyés' }, { value: 'received', label: 'Reçus' }, ...activityStatuses.map((status) => ({ value: `status:${status}`, label: humanize(status) }))]} onChange={setActivityFilter} />}
                {selectedStatistic === 'notifications' && <FilterDropdown className="activity-filter-select" label="Filtrer les notifications" value={activityFilter} options={[{ value: 'all', label: 'Toutes' }, { value: 'unread', label: 'Non lues' }, { value: 'read', label: 'Lues' }]} onChange={setActivityFilter} />}
              </div>
              <p className="user-stat-results">{number(visibleActivityItems.length)} sur {number(activityItems.length)} éléments</p>
              {visibleActivityItems.length ? <div className="user-stat-detail-list">
              {visibleActivityItems.map((item) => {
                const isAppointment = selectedStatistic === 'appointments'
                const isMessage = selectedStatistic === 'messages'
                const businessId = String(item.companyId || '').trim()
                const detailId = String(item._id || `${item.companyId}-${item.createdAt || item.lastActivityAt}`)
                const expanded = expandedActivityId === detailId
                const title = isAppointment || isMessage ? item.companyName : item.title
                const details = isAppointment
                  ? `Envoyé par ${item.senderName} · reçu par ${item.receiverName} · ${relativeTime(item.createdAt)}`
                  : isMessage
                    ? `Envoyé par ${item.senderName} · reçu par ${item.receiverName} · ${relativeTime(item.createdAt)}`
                    : `${item.type || 'Notification'} · ${relativeTime(item.createdAt)}`
                const services = [
                  ...(item.serviceSelections || []).map((service) => service.name),
                  ...(item.serviceSelection?.name ? [item.serviceSelection.name] : []),
                ].filter(Boolean).join(', ')
                const requestedDate = item.date && !Number.isNaN(Date.parse(item.date))
                  ? new Date(item.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
                  : item.date || 'Non précisée'
                return <div className="user-stat-activity-item" key={detailId}>
                  <div className="user-stat-detail-row">
                    <span className="user-stat-detail-copy"><b>{title || 'Boutique inconnue'}</b><small>{details}</small></span>
                    <span className="user-stat-detail-actions">
                      {isAppointment && <StatusTag value={item.status || 'pending'} />}
                      {selectedStatistic === 'notifications' && <span className={`status-tag ${item.read ? 'good' : 'attention'}`}>{item.read ? 'Lue' : 'Non lue'}</span>}
                      <button type="button" className="user-stat-detail-toggle" onClick={() => setExpandedActivityId((current) => current === detailId ? '' : detailId)} aria-label={expanded ? 'Masquer les détails' : 'Lire les détails'} aria-expanded={expanded}><Eye size={14} /></button>
                      {businessId && <button type="button" className="user-stat-open-business" onClick={() => onOpenBusiness?.(businessId)} aria-label={`Gérer la boutique ${item.companyName || title}`}><ArrowUpRight size={14} /></button>}
                    </span>
                  </div>
                  {expanded && <div className="user-stat-record-detail">
                    {isMessage ? <>
                      <div className="user-stat-record-facts">
                        <span><small>Boutique</small><b>{item.companyName || 'Boutique inconnue'}</b></span>
                        <span><small>Envoyé par</small><b>{item.senderName || 'Utilisateur inconnu'}</b></span>
                        <span><small>Reçu par</small><b>{item.receiverName || 'Utilisateur inconnu'}</b></span>
                      </div>
                      <p>{item.text || 'Message sans texte.'}</p>
                      {item.attachmentName && <small>Pièce jointe : {item.attachmentName}{item.attachmentMime ? ` · ${item.attachmentMime}` : ''}</small>}
                    </> : isAppointment ? <>
                      <p>{item.message || 'Aucune demande écrite.'}</p>
                      <div className="user-stat-record-facts">
                        <span><small>Boutique</small><b>{item.companyName || 'Boutique inconnue'}</b></span>
                        <span><small>Envoyé par</small><b>{item.senderName || 'Utilisateur inconnu'}</b></span>
                        <span><small>Reçu par</small><b>{item.receiverName || 'Utilisateur inconnu'}</b></span>
                        <span><small>Date demandée</small><b>{requestedDate}</b></span>
                        <span><small>Prestation</small><b>{services || 'Non précisée'}</b></span>
                        <span><small>Paiement</small><b>{humanize(item.paymentStatus || 'Non renseigné')}{item.totalMinor != null ? ` · ${money(item.totalMinor, item.currency)}` : ''}</b></span>
                      </div>
                    </> : <p>{item.message || 'Aucun texte supplémentaire.'}</p>}
                  </div>}
                </div>
              })}
              </div> : <p className="user-business-empty">Aucun résultat pour ces filtres.</p>}
            </div> : <p className="user-business-empty">Aucune activité enregistrée.</p>}
          </section>}
          <section className="user-businesses"><div className="user-section-heading"><b>Boutiques liées</b><span>{selectedUser.businesses?.length || 0}</span></div>
            {selectedUser.businesses?.length ? <>
              <div className="user-business-tools"><label className="user-business-search"><Search size={13} /><input value={businessSearch} onChange={(event) => setBusinessSearch(event.target.value)} placeholder="Filtrer les boutiques" aria-label="Filtrer les boutiques liées" /></label><div className="user-business-scope" role="group" aria-label="Filtrer par rôle"><button type="button" className={businessScope === 'all' ? 'active' : ''} aria-pressed={businessScope === 'all'} onClick={() => setBusinessScope('all')}>Toutes</button><button type="button" className={businessScope === 'owner' ? 'active' : ''} aria-pressed={businessScope === 'owner'} onClick={() => setBusinessScope('owner')}>Propriétaire</button><button type="button" className={businessScope === 'team' ? 'active' : ''} aria-pressed={businessScope === 'team'} onClick={() => setBusinessScope('team')}>Équipe</button></div></div>
              {visibleBusinesses.length ? visibleBusinesses.map((business) => <button type="button" className="user-business-row" key={business._id} onClick={() => onOpenBusiness?.(business._id)} aria-label={`Ouvrir la boutique ${business.name}`}><span className="user-business-copy"><b>{business.name}</b><small>{business.businessTypeId || 'Activité non définie'} · {business.accessRole}</small></span><span className="user-business-badges"><span className={`status-tag ${business.isVerified ? 'good' : 'attention'}`}>{business.isVerified ? 'Vérifiée' : 'À vérifier'}</span><StatusTag value={business.setupStatus || 'incomplete'} /></span><ArrowUpRight size={14} /></button>) : <p className="user-business-empty">Aucune boutique ne correspond à ces filtres.</p>}
            </> : <p className="user-business-empty">Aucune boutique associée.</p>}
          </section>
          <section className="user-access-section">
            <div className="user-section-heading"><b>Accès au compte</b><span>{isSuspended ? 'Suspendu' : 'Actif'}</span></div>
            {isSuspended && selectedUser.adminAccessReason && <p className="user-access-reason">Motif précédent : {selectedUser.adminAccessReason}</p>}
            <label className="user-reason-field"><span>Motif obligatoire · 8 caractères minimum</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows="2" placeholder="Décris la demande ou le problème traité…" /></label>
            <div className="user-access-actions"><span>Action journalisée sous le compte administrateur.</span>{isSuspended
              ? <button className="secondary-button" disabled={saving || reason.trim().length < 8} onClick={() => updateAccess('active')}>{saving ? 'Enregistrement…' : 'Réactiver le compte'}</button>
              : <button className="danger-button" disabled={saving || reason.trim().length < 8 || selectedUser.isCurrentAdmin} onClick={() => updateAccess('suspended')}>{saving ? 'Enregistrement…' : 'Suspendre l’accès'}</button>}</div>
            {selectedUser.isCurrentAdmin && <small className="user-self-note">Ton propre compte ne peut pas être suspendu ici.</small>}
          </section>
        </> : <div className="user-detail-empty"><Users size={28} /><h2>Sélectionne un compte</h2><p>Les boutiques liées et les actions d’accès apparaîtront ici.</p></div>}
      </div>
    </section>
  </>
}

function ModerationPage({ tokenUser }) {
  const [reports, setReports] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [status, setStatus] = useState('pending')
  const [reviewNote, setReviewNote] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [saving, setSaving] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  const [revision, reload] = useReload()

  useEffect(() => {
    if (previewMode) return undefined
    let active = true
    tokenFor(tokenUser).then((token) => apiRequest(`/admin/moderation/reports${queryString({ page: 1, limit: 50, status })}`, { token }))
      .then((result) => {
        if (!active) return
        const nextReports = result.data || []
        setReports(nextReports)
        setPendingCount(result.pendingCount || 0)
        setSelectedId((current) => nextReports.some((report) => report._id === current) ? current : nextReports[0]?._id || '')
        setError('')
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, status, revision])

  const selectedReport = reports.find((report) => report._id === selectedId) || null
  async function decideReport(nextStatus) {
    if (!selectedReport || saving || reviewNote.trim().length < 8) return
    const action = nextStatus === 'reviewed' ? 'Marquer comme traité' : 'Écarter le signalement'
    if (!window.confirm(`${action} ? La décision sera inscrite au journal admin.`)) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`/admin/moderation/reports/${selectedReport._id}`, {
        token,
        method: 'PATCH',
        body: { status: nextStatus, reviewNote: reviewNote.trim() },
      })
      setReviewNote('')
      setNotice(nextStatus === 'reviewed' ? 'Signalement traité et journalisé.' : 'Signalement écarté et journalisé.')
      reload()
    } catch (decisionError) {
      setError(decisionError.message)
    } finally { setSaving(false) }
  }

  return <>
    <PageHeading eyebrow="TRUST & SAFETY" title="Moderation" description="Review reports and record a reasoned decision." action={<button className="secondary-button" onClick={reload} disabled={loading}><RefreshCw size={15} /> Actualiser</button>} />
    {error && !previewMode && <ErrorBanner message={error} onRetry={reload} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    <section className="panel moderation-workspace">
      <aside className="moderation-list-panel">
        <div className="user-list-heading"><b>Signalements</b><small>{pendingCount} en attente</small></div>
        <div className="queue-filter"><FilterDropdown className="moderation-status-filter" label="Filtrer les signalements" value={status} options={[{ value: 'pending', label: 'En attente' }, { value: 'reviewed', label: 'Traités' }, { value: 'dismissed', label: 'Écartés' }, { value: 'all', label: 'Tous' }]} onChange={setStatus} /></div>
        <div className="moderation-list">
          {reports.map((report) => <button type="button" className={`moderation-item ${selectedId === report._id ? 'selected' : ''}`} key={report._id} onClick={() => { setSelectedId(report._id); setReviewNote('') }}>
            <div className="moderation-item-top"><StatusTag value={report.status} /><time>{relativeTime(report.createdAt)}</time></div>
            <b>{report.reason}</b><small>{report.targetType} · {String(report.targetId).slice(-8)}</small>
            <small>Par {report.reporterId?.name || report.reporterId?.email || 'Utilisateur inconnu'}</small>
          </button>)}
          {loading && <LoadingLine />}
          {!loading && !reports.length && <EmptyState title={previewMode ? 'Aperçu sans données' : 'Aucun signalement'} text={previewMode ? 'Les signalements apparaîtront lorsque l’API sera connectée.' : 'Aucun élément ne correspond à ce filtre.'} />}
        </div>
      </aside>
      <div className="moderation-detail">
        {selectedReport ? <>
          <div className="moderation-detail-head"><div><span className="eyebrow">SIGNALEMENT · {String(selectedReport._id).slice(-8).toUpperCase()}</span><h2>{selectedReport.reason}</h2><p>{selectedReport.targetType} · {selectedReport.targetId}</p></div><StatusTag value={selectedReport.status} /></div>
          <div className="moderation-reporter"><span>Signalé par</span><b>{selectedReport.reporterId?.name || selectedReport.reporterId?.email || 'Utilisateur inconnu'}</b><time>{shortDate(selectedReport.createdAt, true)}</time></div>
          <section className="moderation-content"><b>Détails du signalement</b><p>{selectedReport.details || 'Aucun détail ajouté.'}</p><small>La décision modifie le statut du signalement; elle ne supprime pas automatiquement le contenu.</small></section>
          {selectedReport.status === 'pending' ? <div className="moderation-decision"><label>Note de décision · obligatoire<textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} minLength="8" maxLength="500" rows="3" placeholder="Explique la décision de modération…" /></label><div><button className="secondary-button" disabled={saving} onClick={() => decideReport('dismissed')}>{saving ? 'Enregistrement…' : 'Écarter'}</button><button className="primary-button" disabled={saving} onClick={() => decideReport('reviewed')}>{saving ? 'Enregistrement…' : 'Marquer comme traité'}</button></div></div> : <section className="moderation-content"><b>Décision</b><p>{selectedReport.reviewNote || 'Aucune note.'}</p><small>{selectedReport.reviewedBy?.name || selectedReport.reviewedBy?.email || 'Administrateur'} · {shortDate(selectedReport.reviewedAt, true)}</small></section>}
        </> : <div className="ticket-empty"><ShieldCheck size={28} /><h2>{previewMode ? 'Aucun signalement à afficher' : 'Sélectionne un signalement'}</h2><p>{previewMode ? 'Connecte l’API admin pour consulter les signalements.' : 'Le motif et le contenu du signalement apparaîtront ici.'}</p></div>}
      </div>
    </section>
  </>
}

function AdminsPage({ tokenUser }) {
  const [delegations, setDelegations] = useState([])
  const [companies, setCompanies] = useState([])
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [roleKey, setRoleKey] = useState('manager')
  const [selectedCompanyIds, setSelectedCompanyIds] = useState([])
  const [companySearch, setCompanySearch] = useState('')
  const [setupPending, setSetupPending] = useState(null)
  const [teamQuery, setTeamQuery] = useState('')
  const [teamFilter, setTeamFilter] = useState('all')
  const [editingId, setEditingId] = useState('')
  const [editName, setEditName] = useState('')
  const [editRoleKey, setEditRoleKey] = useState('manager')
  const [editCompanyIds, setEditCompanyIds] = useState([])
  const [editSearch, setEditSearch] = useState('')
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [editNotice, setEditNotice] = useState('')
  const [editSetupLink, setEditSetupLink] = useState('')
  const [editSetupBusy, setEditSetupBusy] = useState(false)
  const [confirmRevokeId, setConfirmRevokeId] = useState('')
  const [loading, setLoading] = useState(!previewMode)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [setupLink, setSetupLink] = useState('')
  const [revision, reload] = useReload()

  useEffect(() => {
    if (previewMode) return undefined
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

  useEffect(() => {
    if (!editingId) return undefined
    const onKey = (event) => { if (event.key === 'Escape') closeDelegationEditor() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editingId, editSaving, editSetupBusy])

  function toggleCompany(companyId) {
    setSelectedCompanyIds((current) => current.includes(companyId)
      ? current.filter((id) => id !== companyId)
      : [...current, companyId])
  }

  async function createDelegation(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    setSetupLink('')
    setSetupPending(null)
    const targetEmail = email.trim().toLowerCase()
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest('/admin/delegations', {
        token,
        method: 'POST',
        body: { name: name.trim(), email: email.trim(), roleKey, companyIds: selectedCompanyIds },
      })
      const resetLink = result.setup?.resetLink || ''
      setSetupLink(resetLink)
      if (resetLink) {
        setNotice('Compte créé. Le lien sécurisé permet de définir son mot de passe.')
      } else if (result.setup?.pending) {
        setSetupPending({ email: targetEmail, message: result.setup.message || `Invitation enregistrée pour ${targetEmail}.` })
        setNotice('Invitation enregistrée. L’accès s’activera à la première connexion de la personne.')
      } else {
        setNotice('Compte GoOn existant relié aux entreprises sélectionnées.')
      }
      setName('')
      setEmail('')
      setSelectedCompanyIds([])
      setCompanySearch('')
      reload()
    } catch (saveError) { setError(saveError.message) } finally { setSaving(false) }
  }

  function delegationCompanyIds(delegation) {
    return (delegation?.companyIds || []).map((company) => String(company?._id || company))
  }

  async function updateDelegation(delegation, patch, fromDrawer = false) {
    const setLocalError = fromDrawer ? setEditError : setError
    const setLocalNotice = fromDrawer ? setEditNotice : setNotice
    setSaving(true)
    setLocalError('')
    setLocalNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/delegations/${delegation._id}`, { token, method: 'PATCH', body: patch })
      const message = patch.status === 'suspended'
        ? 'Accès suspendu immédiatement.'
        : patch.status === 'revoked'
          ? 'Accès révoqué définitivement.'
          : patch.status === 'active'
            ? 'Accès réactivé.'
            : 'Accès délégué mis à jour et journalisé.'
      setLocalNotice(message)
      if (result.data) setDelegations((current) => current.map((item) => (item._id === delegation._id ? { ...item, ...result.data } : item)))
      reload()
    } catch (saveError) {
      setLocalError(saveError.message)
    } finally {
      setSaving(false)
      setConfirmRevokeId('')
    }
  }

  function openDelegationEditor(delegation) {
    setEditingId(String(delegation._id))
    setEditName(delegation.name || '')
    setEditRoleKey(delegation.roleKey === 'staff' ? 'staff' : 'manager')
    setEditCompanyIds(delegationCompanyIds(delegation))
    setEditSearch('')
    setEditError('')
    setEditNotice('')
    setEditSetupLink('')
    setConfirmRevokeId('')
  }

  function closeDelegationEditor() {
    if (editSaving || editSetupBusy) return
    setEditingId('')
    setEditError('')
    setEditNotice('')
    setEditSetupLink('')
    setConfirmRevokeId('')
  }

  function toggleEditCompany(companyId) {
    setEditCompanyIds((current) => current.includes(companyId) ? current.filter((id) => id !== companyId) : [...current, companyId])
  }

  async function saveDelegationEdits(event) {
    event.preventDefault()
    const delegation = delegations.find((item) => String(item._id) === editingId)
    if (!delegation || editSaving) return
    if (!editName.trim()) { setEditError('Saisissez un nom valide.'); return }
    if (!editCompanyIds.length) { setEditError('Sélectionnez au moins une entreprise.'); return }
    setEditSaving(true)
    setEditError('')
    setEditNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/delegations/${delegation._id}`, { token, method: 'PATCH', body: { name: editName.trim(), roleKey: editRoleKey, companyIds: editCompanyIds } })
      if (result.data) setDelegations((current) => current.map((item) => (item._id === delegation._id ? { ...item, ...result.data } : item)))
      setEditNotice('Modifications enregistrées.')
      setConfirmRevokeId('')
      reload()
    } catch (saveError) { setEditError(saveError.message) } finally { setEditSaving(false) }
  }

  async function generateSetupLink(delegation) {
    if (!delegation || editSetupBusy) return
    setEditSetupBusy(true)
    setEditError('')
    setEditNotice('')
    setEditSetupLink('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/admin/delegations/${delegation._id}/setup-link`, { token, method: 'POST', body: {} })
      setEditSetupLink(result.setup?.resetLink || '')
      if (result.data) setDelegations((current) => current.map((item) => (item._id === delegation._id ? { ...item, ...result.data } : item)))
      setEditNotice('Lien de configuration généré. Envoie-le à la personne pour qu’elle définisse son mot de passe.')
      reload()
    } catch (setupError) { setEditError(setupError.message) } finally { setEditSetupBusy(false) }
  }

  const activeDelegations = delegations.filter((delegation) => delegation.status === 'active' && !delegation.pendingActivation)
  const pendingCount = delegations.filter((delegation) => delegation.status === 'active' && delegation.pendingActivation).length
  const activeCount = activeDelegations.length
  const suspendedCount = delegations.filter((delegation) => delegation.status === 'suspended').length
  const revokedCount = delegations.filter((delegation) => delegation.status === 'revoked').length
  const coveredBusinesses = new Set(activeDelegations.flatMap((delegation) => delegationCompanyIds(delegation))).size
  const companyTerm = companySearch.trim().toLowerCase()
  const filteredCompanies = companyTerm ? companies.filter((company) => String(company.name || '').toLowerCase().includes(companyTerm)) : companies
  const visibleCompanyIds = filteredCompanies.map((company) => String(company._id))
  const allVisibleSelected = visibleCompanyIds.length > 0 && visibleCompanyIds.every((id) => selectedCompanyIds.map(String).includes(id))
  const teamTerm = teamQuery.trim().toLowerCase()
  const teamFilters = [
    { key: 'all', label: 'All', count: delegations.length },
    { key: 'active', label: 'Active', count: activeCount },
    { key: 'pending', label: 'Pending', count: pendingCount },
    { key: 'suspended', label: 'Suspended', count: suspendedCount },
    { key: 'revoked', label: 'Revoked', count: revokedCount },
  ]
  const filteredDelegations = delegations.filter((delegation) => {
    const isPending = delegation.status === 'active' && Boolean(delegation.pendingActivation)
    if (teamFilter === 'active' && (delegation.status !== 'active' || isPending)) return false
    if (teamFilter === 'pending' && !isPending) return false
    if (teamFilter === 'suspended' && delegation.status !== 'suspended') return false
    if (teamFilter === 'revoked' && delegation.status !== 'revoked') return false
    if (teamTerm && !`${delegation.name || ''} ${delegation.email || ''}`.toLowerCase().includes(teamTerm)) return false
    return true
  })
  const editingDelegation = delegations.find((delegation) => String(delegation._id) === editingId) || null
  const editTerm = editSearch.trim().toLowerCase()
  const editFilteredCompanies = editTerm ? companies.filter((company) => String(company.name || '').toLowerCase().includes(editTerm)) : companies
  const editVisibleIds = editFilteredCompanies.map((company) => String(company._id))
  const editAllVisibleSelected = editVisibleIds.length > 0 && editVisibleIds.every((id) => editCompanyIds.includes(id))

  function selectVisibleCompanies() {
    setSelectedCompanyIds((current) => [...new Set([...current, ...visibleCompanyIds])])
  }

  function selectEditVisibleCompanies() {
    setEditCompanyIds((current) => [...new Set([...current, ...editVisibleIds])])
  }

  return <div className="admins-page">
    <PageHeading eyebrow="TEAM & ACCESS" title="Admin team" description="Create accounts and grant each person access only to selected businesses." action={<button className="secondary-button" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
    {error && <ErrorBanner message={error} onRetry={reload} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    {setupLink && <div className="error-banner setup-banner"><LockKeyhole size={16} /><span>Account created. Send this secure link to the new administrator to set a password.</span><a href={setupLink} target="_blank" rel="noreferrer">Open link</a><button type="button" className="admins-setup-close" onClick={() => setSetupLink('')} aria-label="Fermer le lien"><X size={14} /></button></div>}
    {setupPending && <div className="admins-info-banner"><Clock3 size={16} /><div><b>Invitation en attente</b><span>{setupPending.message}</span></div><button type="button" className="admins-mini-button" onClick={() => setSetupPending(null)}>Masquer</button></div>}

    <div className="admins-summary">
      <article className="admins-summary-card">
        <span className="admins-summary-icon purple"><UserCog size={18} /></span>
        <div>
          <span>Delegated accounts</span>
          <strong>{loading ? '—' : number(delegations.length)}</strong>
          <small>{loading ? 'Loading…' : `${number(activeCount)} active${pendingCount ? ` · ${number(pendingCount)} pending` : ''} · ${number(suspendedCount)} suspended${revokedCount ? ` · ${number(revokedCount)} revoked` : ''}`}</small>
        </div>
      </article>
      <article className="admins-summary-card">
        <span className="admins-summary-icon green"><ShieldCheck size={18} /></span>
        <div>
          <span>Businesses covered</span>
          <strong>{loading ? '—' : number(coveredBusinesses)}</strong>
          <small>Assigned across active team members</small>
        </div>
      </article>
      <article className="admins-summary-card">
        <span className="admins-summary-icon blue"><Building2 size={18} /></span>
        <div>
          <span>Available businesses</span>
          <strong>{loading ? '—' : number(companies.length)}</strong>
          <small>{selectedCompanyIds.length ? `${number(selectedCompanyIds.length)} selected for the next account` : 'Select businesses for the next account'}</small>
        </div>
      </article>
    </div>

    <section className="panel admins-create-panel">
      <div className="panel-heading admins-panel-heading">
        <div>
          <span className="eyebrow">NEW ACCESS</span>
          <h2>Create an administrator account</h2>
          <p>The account gets access only to the businesses you select.</p>
        </div>
        <span className="admins-pill">Limited businesses</span>
      </div>
      <form className="delegation-form" onSubmit={createDelegation}>
        <div className="delegation-fields">
          <label>Full name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="First and last name" required /></label>
          <label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="person@company.com" required /></label>
          <label>Operational role<FilterDropdown className="delegation-role-select" label="Operational role" value={roleKey} options={[{ value: 'manager', label: 'Manager — extended access' }, { value: 'staff', label: 'Staff — limited access' }]} onChange={setRoleKey} /></label>
        </div>
        <div className="company-picker">
          <div className="company-picker-head">
            <div className="company-picker-title"><b>Authorized businesses</b><span>{selectedCompanyIds.length} selected</span></div>
            <div className="company-picker-tools">
              <label className="admins-company-search"><Search size={14} aria-hidden="true" /><input type="search" value={companySearch} onChange={(event) => setCompanySearch(event.target.value)} placeholder="Search a business" aria-label="Search businesses" /></label>
              <button type="button" className="admins-mini-button" onClick={selectVisibleCompanies} disabled={!filteredCompanies.length || allVisibleSelected}>Select all</button>
              <button type="button" className="admins-mini-button" onClick={() => setSelectedCompanyIds([])} disabled={!selectedCompanyIds.length}>Clear</button>
            </div>
          </div>
          <div className="company-picker-grid">
            {filteredCompanies.map((company) => <label className={`company-check ${selectedCompanyIds.includes(company._id) ? 'selected' : ''}`} key={company._id}><input type="checkbox" checked={selectedCompanyIds.includes(company._id)} onChange={() => toggleCompany(company._id)} /><span className="entity-avatar">{(company.name || 'E').slice(0, 1).toUpperCase()}</span><span className="company-check-copy"><b>{company.name}</b><small>{company.businessTypeId || 'Activité non définie'}</small></span><span className="company-check-mark"><Check size={13} /></span></label>)}
            {!loading && !companies.length && <EmptyState title="Aucun type d’activité" text="Les types configurés apparaîtront ici." />}
            {!loading && companies.length > 0 && !filteredCompanies.length && <EmptyState title="No business found" text="Try another business name." />}
          </div>
        </div>
        <div className="delegation-submit"><span>{roleKey === 'manager' ? 'Manager: assigned business details and sales orders.' : 'Staff: assigned business details only; no sales orders.'}</span><button className="primary-button" disabled={saving || !name.trim() || !email.trim() || !selectedCompanyIds.length}><UserCog size={15} /> Create access</button></div>
      </form>
    </section>

    <section className="panel table-panel admins-table-panel">
      <div className="admins-team-head">
        <div>
          <span className="eyebrow">TEAM DIRECTORY</span>
          <h2>Delegated accounts</h2>
          <p>Each person sees only the selected businesses. Open an account to edit its role, businesses, or access.</p>
        </div>
        <div className="admins-team-meta">
          <span className="admins-count-pill"><strong>{loading ? '—' : number(delegations.length)}</strong> accounts</span>
          <span className="readonly-label"><ShieldCheck size={13} /> Business-scoped access</span>
        </div>
      </div>
      <div className="admins-team-toolbar">
        <div className="admins-filter-tabs" role="tablist" aria-label="Filter delegated accounts">
          {teamFilters.map((filter) => <button type="button" role="tab" aria-selected={teamFilter === filter.key} className={teamFilter === filter.key ? 'active' : ''} key={filter.key} onClick={() => setTeamFilter(filter.key)}>{filter.label}<span>{loading ? '—' : number(filter.count)}</span></button>)}
        </div>
        <label className="admins-directory-search"><Search size={14} aria-hidden="true" /><input type="search" value={teamQuery} onChange={(event) => setTeamQuery(event.target.value)} placeholder="Search a name or an email" aria-label="Search delegated accounts" /></label>
      </div>
      <div className="table-scroll"><table><thead><tr><th>Administrator</th><th>Role</th><th>Authorized businesses</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {filteredDelegations.map((delegation) => <tr key={delegation._id}>
          <td><div className="entity-cell"><span className="entity-avatar">{(delegation.name || delegation.email || 'A').slice(0, 1).toUpperCase()}</span><span><b>{delegation.name}</b><small>{delegation.email}</small></span></div></td>
          <td><span className={`type-label admins-role-tag ${delegation.roleKey === 'staff' ? 'is-staff' : 'is-manager'}`}>{delegation.roleKey === 'staff' ? 'Staff' : 'Manager'}</span></td>
          <td><div className="company-chips">{delegation.companyIds?.length ? delegation.companyIds.map((company) => <span key={company._id || company}>{company.name || String(company)}</span>) : <span>Not assigned</span>}</div></td>
          <td><div className="admins-status-cell"><StatusTag value={delegation.status} />{delegation.status === 'active' && delegation.pendingActivation ? <span className="admins-pending-tag"><Clock3 size={11} /> Pending</span> : null}</div></td>
          <td><div className="row-actions">
            <button type="button" className="secondary-button admins-edit-button" disabled={saving} onClick={() => openDelegationEditor(delegation)}><Pencil size={13} /> Manage</button>
            {delegation.status === 'active' ? <button type="button" className="secondary-button" disabled={saving} onClick={() => updateDelegation(delegation, { status: 'suspended', companyIds: delegationCompanyIds(delegation) })}>Suspend</button> : delegation.status === 'suspended' ? <button type="button" className="secondary-button" disabled={saving} onClick={() => updateDelegation(delegation, { status: 'active', companyIds: delegationCompanyIds(delegation) })}>Activate</button> : null}
          </div></td>
        </tr>)}
        {loading && <tr><td colSpan="5"><LoadingLine /></td></tr>}
        {!loading && !delegations.length && <tr><td colSpan="5"><EmptyState title="No delegated accounts" text="Create the first account and assign its businesses." /></td></tr>}
        {!loading && delegations.length > 0 && !filteredDelegations.length && <tr><td colSpan="5"><EmptyState title="No account found" text="Try another search or filter." /></td></tr>}
      </tbody></table></div>
    </section>

    {editingDelegation && <div className="admins-drawer-backdrop" role="presentation" onClick={closeDelegationEditor}>
      <aside className="admins-drawer" role="dialog" aria-modal="true" aria-label={`Gérer ${editingDelegation.name || editingDelegation.email || 'le compte délégué'}`} onClick={(event) => event.stopPropagation()}>
        <header className="admins-drawer-head">
          <div className="admins-drawer-identity">
            <span className="admins-drawer-avatar">{(editingDelegation.name || editingDelegation.email || 'A').slice(0, 1).toUpperCase()}</span>
            <div>
              <span className="eyebrow">DELEGATED ACCOUNT</span>
              <h2>{editingDelegation.name || 'Compte sans nom'}</h2>
              <p>{editingDelegation.email}</p>
            </div>
          </div>
          <button type="button" className="admins-drawer-close" onClick={closeDelegationEditor} aria-label="Fermer la fiche"><X size={17} /></button>
        </header>
        <div className="admins-drawer-tags">
          <StatusTag value={editingDelegation.status} />
          {editingDelegation.status === 'active' && editingDelegation.pendingActivation ? <span className="admins-pending-tag"><Clock3 size={11} /> Pending</span> : null}
          <span className="admins-drawer-tag">{editingDelegation.roleKey === 'staff' ? 'Staff — limited access' : 'Manager — extended access'}</span>
        </div>
        {editingDelegation.status === 'active' && editingDelegation.pendingActivation && <div className="admins-drawer-info"><Clock3 size={15} /><div><b>Invitation en attente de première connexion</b><span>La personne doit utiliser ou créer son compte GoOn avec {editingDelegation.email}. L’accès s’activera automatiquement à sa première connexion.</span></div></div>}
        {editError && <div className="admins-drawer-error" role="alert"><AlertTriangle size={15} /><span>{editError}</span></div>}
        {editNotice && <div className="admins-drawer-notice" role="status"><Check size={15} /><span>{editNotice}</span></div>}
        {editSetupLink && <div className="admins-drawer-link"><span>Secure setup link</span><div><a href={editSetupLink} target="_blank" rel="noreferrer">Open link</a><button type="button" className="admins-mini-button" onClick={() => { if (navigator.clipboard?.writeText) navigator.clipboard.writeText(editSetupLink).then(() => setEditNotice('Lien copié dans le presse-papiers.')).catch(() => {}) }}>Copy</button></div></div>}
        <form className="admins-drawer-form" onSubmit={saveDelegationEdits}>
          <div className="admins-drawer-section">
            <span className="admins-drawer-section-title">Account information</span>
            <div className="admins-drawer-fields">
              <label>Full name<input value={editName} onChange={(event) => setEditName(event.target.value)} maxLength={120} required /></label>
              <label>Email address<input type="email" value={editingDelegation.email || ''} readOnly disabled /></label>
            </div>
          </div>
          <div className="admins-drawer-section">
            <span className="admins-drawer-section-title">Operational role</span>
            <FilterDropdown label="Operational role" value={editRoleKey} options={[{ value: 'manager', label: 'Manager — extended access' }, { value: 'staff', label: 'Staff — limited access' }]} onChange={setEditRoleKey} />
            <p className="admins-drawer-hint">{editRoleKey === 'manager' ? 'Manager: assigned business details and sales orders.' : 'Staff: assigned business details only; no sales orders.'}</p>
          </div>
          <div className="admins-drawer-section">
            <span className="admins-drawer-section-title">Business access</span>
            <div className="company-picker">
              <div className="company-picker-head">
                <div className="company-picker-title"><b>Authorized businesses</b><span>{editCompanyIds.length} selected</span></div>
                <div className="company-picker-tools">
                  <label className="admins-company-search"><Search size={14} aria-hidden="true" /><input type="search" value={editSearch} onChange={(event) => setEditSearch(event.target.value)} placeholder="Search a business" aria-label="Search businesses" /></label>
                  <button type="button" className="admins-mini-button" onClick={selectEditVisibleCompanies} disabled={!editFilteredCompanies.length || editAllVisibleSelected}>Select all</button>
                  <button type="button" className="admins-mini-button" onClick={() => setEditCompanyIds([])} disabled={!editCompanyIds.length}>Clear</button>
                </div>
              </div>
              <div className="company-picker-grid">
                {editFilteredCompanies.map((company) => {
                  const companyId = String(company._id)
                  const selected = editCompanyIds.includes(companyId)
                  return <label className={`company-check ${selected ? 'selected' : ''}`} key={company._id}><input type="checkbox" checked={selected} onChange={() => toggleEditCompany(companyId)} /><span className="entity-avatar">{(company.name || 'E').slice(0, 1).toUpperCase()}</span><span className="company-check-copy"><b>{company.name}</b><small>{company.businessTypeId || 'Activité non définie'}</small></span><span className="company-check-mark"><Check size={13} /></span></label>
                })}
                {!editFilteredCompanies.length && <EmptyState title={companies.length ? 'No business found' : 'Aucune entreprise disponible'} text={companies.length ? 'Try another business name.' : 'Les entreprises apparaîtront ici.'} />}
              </div>
            </div>
          </div>
          <div className="admins-drawer-save"><button type="submit" className="primary-button" disabled={editSaving || saving || !editName.trim() || !editCompanyIds.length}><Save size={14} />{editSaving ? 'Saving…' : 'Save changes'}</button></div>
        </form>
        <div className="admins-drawer-actions">
          <span className="admins-drawer-section-title">Access controls</span>
          <div className="admins-drawer-action-row">
            {editingDelegation.status === 'active' ? <button type="button" className="secondary-button" disabled={saving || editSaving} onClick={() => updateDelegation(editingDelegation, { status: 'suspended', companyIds: delegationCompanyIds(editingDelegation) }, true)}><LockKeyhole size={14} /> Suspend access</button> : <button type="button" className="secondary-button" disabled={saving || editSaving} onClick={() => updateDelegation(editingDelegation, { status: 'active', companyIds: delegationCompanyIds(editingDelegation) }, true)}><Check size={14} /> Reactivate access</button>}
            {editingDelegation.status !== 'revoked' && (confirmRevokeId === editingDelegation._id ? <>
              <button type="button" className="danger-button" disabled={saving || editSaving} onClick={() => updateDelegation(editingDelegation, { status: 'revoked', companyIds: delegationCompanyIds(editingDelegation) }, true)}><Trash2 size={14} /> Confirm revoke</button>
              <button type="button" className="admins-mini-button" onClick={() => setConfirmRevokeId('')}>Cancel</button>
            </> : <button type="button" className="danger-outline-button" disabled={saving || editSaving} onClick={() => setConfirmRevokeId(editingDelegation._id)}><Trash2 size={14} /> Revoke access</button>)}
          </div>
          <button type="button" className="admins-link-button" disabled={editSetupBusy || saving || editSaving || editingDelegation.status === 'revoked'} onClick={() => generateSetupLink(editingDelegation)}><KeyRound size={14} />{editSetupBusy ? 'Preparing secure link…' : editingDelegation.pendingActivation ? 'Prepare account & secure link' : 'Generate secure password link'}</button>
          <p className="admins-drawer-hint">Le lien sécurisé permet à la personne de définir son mot de passe sans partager d’identifiants.</p>
        </div>
      </aside>
    </div>}
  </div>
}
