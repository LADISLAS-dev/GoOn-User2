import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import {
  Activity, ArrowRight, Bell, Building2, ChevronDown, Gift, LayoutDashboard, LogOut,
  Menu, Send, Sparkles, Star, Trophy, Users, X, LockKeyhole, ShieldCheck, AlertTriangle,
  Rocket, TrendingUp, GitBranch,
} from 'lucide-react'
import { auth, firebaseConfigured } from './firebase'
import { apiRequest, merchantPath, tokenFor } from './api'
import { LoadingLine, EmptyState, ErrorBanner } from './components/ui'
import { number } from './format'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))
const CustomersPage = lazy(() => import('./pages/CustomersPage'))
const RewardsPage = lazy(() => import('./pages/RewardsPage'))
const CampaignsPage = lazy(() => import('./pages/CampaignsPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const ReviewsPage = lazy(() => import('./pages/ReviewsPage'))
const GamificationPage = lazy(() => import('./pages/GamificationPage'))
const InsightsPage = lazy(() => import('./pages/InsightsPage'))
const AIPage = lazy(() => import('./pages/AIPage'))
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'))
const GrowthPage = lazy(() => import('./pages/GrowthPage'))
const EnterprisePage = lazy(() => import('./pages/EnterprisePage'))

const previewMode = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_AUTH === 'true'
const previewUser = previewMode ? {
  uid: 'merchant-preview',
  email: 'apercu@goon.local',
  displayName: 'Compte aperçu',
  getIdToken: () => Promise.resolve('preview-token'),
} : null

const navigation = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'onboarding', label: 'Lancement', icon: Rocket },
  { id: 'growth', label: 'Croissance', icon: TrendingUp },
  { id: 'enterprise', label: 'Business Intelligence', icon: GitBranch },
  { id: 'analytics', label: 'Analytics', icon: Activity },
  { id: 'ai', label: 'IA', icon: Sparkles },
  { id: 'customers', label: 'Clients', icon: Users },
  { id: 'gamification', label: 'Gamification', icon: Trophy },
  { id: 'rewards', label: 'Récompenses', icon: Gift },
  { id: 'campaigns', label: 'Campagnes', icon: Send },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'reviews', label: 'Avis', icon: Star },
  { id: 'insights', label: 'Assistant', icon: Sparkles },
]

const pages = {
  dashboard: DashboardPage,
  onboarding: OnboardingPage,
  growth: GrowthPage,
  enterprise: EnterprisePage,
  analytics: AnalyticsPage,
  ai: AIPage,
  customers: CustomersPage,
  rewards: RewardsPage,
  campaigns: CampaignsPage,
  notifications: NotificationsPage,
  reviews: ReviewsPage,
  gamification: GamificationPage,
  insights: InsightsPage,
}

function App() {
  const [user, setUser] = useState(previewUser)
  const [authReady, setAuthReady] = useState(previewMode || !firebaseConfigured)
  const [companies, setCompanies] = useState([])
  const [companyId, setCompanyId] = useState('')
  const [section, setSection] = useState('dashboard')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [busy, setBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [unread, setUnread] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (previewMode || !auth) return undefined
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser)
      setAuthReady(true)
      setLoginError('')
    })
  }, [])

  useEffect(() => {
    if (!user) { setCompanies([]); return undefined }
    let active = true
    setLoading(true)
    tokenFor(user)
      .then((token) => apiRequest('/merchant/companies', { token }))
      .then((result) => {
        if (!active) return
        const nextCompanies = Array.isArray(result.data) ? result.data : []
        setCompanies(nextCompanies)
        const stored = window.localStorage.getItem(`goon-merchant-company:${user.uid}`)
        const nextId = nextCompanies.some((company) => String(company._id) === String(stored))
          ? stored
          : String(nextCompanies[0]?._id || '')
        setCompanyId(nextId)
        setError('')
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [user, reloadKey])

  const company = useMemo(
    () => companies.find((item) => String(item._id) === String(companyId)) || null,
    [companies, companyId],
  )

  useEffect(() => {
    if (!company || section !== 'notifications' || previewMode) return
    let active = true
    tokenFor(user).then((token) => apiRequest(merchantPath(company._id, '/notifications?unread=1&limit=1'), { token }))
      .then((result) => { if (active) setUnread(Number(result.unreadCount || 0)) })
      .catch(() => {})
    return () => { active = false }
  }, [company, section, user])

  useEffect(() => {
    if (!user || !company || previewMode) return undefined
    let active = true
    const load = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const token = await tokenFor(user)
        const result = await apiRequest(merchantPath(company._id, '/notifications?unread=1&limit=1'), { token })
        if (active) setUnread(Number(result.unreadCount || 0))
      } catch { /* count is decorative */ }
    }
    load()
    const interval = window.setInterval(load, 60000)
    return () => { active = false; window.clearInterval(interval) }
  }, [user, company])

  useEffect(() => {
    setMenuOpen(false)
    document.querySelector('.page-content')?.scrollTo({ top: 0 })
    window.scrollTo({ top: 0 })
  }, [section])

  function chooseCompany(value) {
    setCompanyId(value)
    if (user) window.localStorage.setItem(`goon-merchant-company:${user.uid}`, value)
  }

  async function handleLogin(event) {
    event.preventDefault()
    if (!auth) return
    setBusy(true)
    setLoginError('')
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch (loginFailure) {
      setLoginError(loginFailure.code === 'auth/invalid-credential' ? 'Adresse e-mail ou mot de passe invalide.' : loginFailure.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    if (auth) await signOut(auth)
    setUser(null)
    setSection('dashboard')
  }

  if (!authReady) return <Splash />
  if (!firebaseConfigured && !previewMode) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} onSubmit={handleLogin} error="La configuration Firebase publique est absente." busy={busy} disabled />
  if (!user) return <LoginScreen email={email} setEmail={setEmail} password={password} setPassword={setPassword} onSubmit={handleLogin} error={loginError} busy={busy} />

  const ActivePage = pages[section] || DashboardPage

  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Navigation commerçant">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">g</span>
        <span className="brand-copy"><strong>goon</strong><small>MERCHANT SUITE</small></span>
        <button type="button" className="icon-button sidebar-close" aria-label="Fermer le menu" onClick={() => setMenuOpen(false)}><X size={17} /></button>
      </div>

      <label className="company-switch">
        <span className="company-switch-label">Entreprise</span>
        <span className="company-select">
          <Building2 size={15} aria-hidden="true" />
          <select value={companyId} aria-label="Choisir une entreprise" onChange={(event) => chooseCompany(event.target.value)} disabled={!companies.length}>
            {companies.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
            {!companies.length && <option value="">Aucune entreprise</option>}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </span>
      </label>

      <nav className="main-nav">
        <span className="nav-caption">PILOTAGE</span>
        {navigation.map((item) => {
          const Icon = item.icon
          return <button key={item.id} type="button" className={`nav-item ${section === item.id ? 'active' : ''}`} aria-current={section === item.id ? 'page' : undefined} onClick={() => setSection(item.id)}>
            <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
            <span>{item.label}</span>
            {item.id === 'notifications' && unread > 0 && <span className="nav-badge">{unread > 9 ? '9+' : unread}</span>}
          </button>
        })}
      </nav>

      <div className="sidebar-bottom">
        <div className="secure-note"><LockKeyhole size={14} aria-hidden="true" /><span>Accès vérifié côté serveur</span></div>
        <button type="button" className="profile-row" onClick={handleLogout} title="Se déconnecter">
          <span className="avatar">{(user.displayName || user.email || 'M').slice(0, 1).toUpperCase()}</span>
          <span className="profile-copy"><b>{user.displayName || 'Commerçant'}</b><small>{user.email}</small></span>
          <LogOut size={15} aria-hidden="true" />
        </button>
      </div>
    </aside>

    {menuOpen && <button type="button" className="sidebar-scrim" aria-label="Fermer le menu" onClick={() => setMenuOpen(false)} />}

    <main className="main-area">
      <header className="topbar">
        <button type="button" className="icon-button menu-button" aria-label="Ouvrir le menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={18} /></button>
        <div className="breadcrumbs"><span>GoOn</span><span aria-hidden="true">/</span><b>{navigation.find((item) => item.id === section)?.label}</b></div>
        <div className="topbar-actions">
          {company && <span className="company-chip"><Building2 size={14} aria-hidden="true" />{company.name}</span>}
          <button type="button" className="icon-button notification-button" aria-label={unread ? `Notifications, ${unread} non lues` : 'Notifications'} onClick={() => setSection('notifications')}>
            <Bell size={17} aria-hidden="true" />
            {unread > 0 && <span className="notification-dot" />}
          </button>
          <span className="top-avatar" aria-hidden="true">{(user.displayName || user.email || 'M').slice(0, 1).toUpperCase()}</span>
        </div>
      </header>

      <div className="page-content">
        {previewMode && <div className="success-banner" role="status"><ShieldCheck size={16} /><span>Mode aperçu · données de démonstration. Aucune donnée réelle n’est affichée.</span></div>}
        {error && <ErrorBanner message={error} onRetry={() => setReloadKey((value) => value + 1)} />}
        {loading && <LoadingLine label="Chargement de vos entreprises…" />}
        {!loading && !company && !error && <EmptyState
          icon={Building2}
          title="Aucune entreprise associée"
          text="Créez votre entreprise dans l’application GoOn, ou demandez à son propriétaire de vous ajouter à l’équipe."
        />}
        {company && <Suspense fallback={<LoadingLine />}>
          <ActivePage key={`${company._id}-${section}`} tokenUser={user} company={company} onNavigate={setSection} />
        </Suspense>}
      </div>

      <footer className="page-footer">
        <span>GoOn Merchant Suite</span>
        <span>Données de votre entreprise · {number(companies.length)} établissement{companies.length > 1 ? 's' : ''}</span>
      </footer>
    </main>
  </div>
}

function Splash() {
  return <main className="auth-screen"><div className="auth-brand"><span className="brand-mark">g</span><span className="brand-copy"><strong>goon</strong><small>MERCHANT SUITE</small></span></div><div className="auth-loading"><span className="spinner" aria-hidden="true" />Vérification de l’accès…</div></main>
}

function LoginScreen({ email, setEmail, password, setPassword, onSubmit, error, busy, disabled = false }) {
  return <main className="auth-screen">
    <div className="auth-brand"><span className="brand-mark">g</span><span className="brand-copy"><strong>goon</strong><small>MERCHANT SUITE</small></span></div>
    <section className="auth-intro">
      <div className="login-kicker"><ShieldCheck size={15} aria-hidden="true" /> ESPACE PROFESSIONNEL</div>
      <h1>Pilotez votre<br /><em>entreprise.</em></h1>
      <p className="login-lede">Ventes, clients, récompenses et campagnes. Un seul espace, conçu pour décider vite.</p>
      <div className="auth-intro-meta"><span>GOON MERCHANT</span><span>ACCÈS SÉCURISÉ</span></div>
    </section>
    <section className="login-panel">
      <div className="login-panel-heading"><span>CONNEXION COMMERÇANT</span><h2>Se connecter</h2><p>Utilisez votre compte GoOn professionnel.</p></div>
      <form onSubmit={onSubmit} className="login-form">
        <label>Adresse e-mail<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="vous@entreprise.com" required /></label>
        <label>Mot de passe<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••••••" required /></label>
        {error && <div className="form-error" role="alert"><AlertTriangle size={16} /><span>{error}</span></div>}
        <button className="primary-button login-submit" disabled={busy || disabled}>{busy ? 'Connexion…' : 'Se connecter'}<ArrowRight size={17} /></button>
      </form>
      <div className="login-foot"><ShieldCheck size={15} aria-hidden="true" /><span>Authentification Firebase</span><i /><span>Autorisation serveur</span></div>
    </section>
    <div className="auth-bottom">GOON · MERCHANT SUITE <span>v1.0</span></div>
  </main>
}

export default App
