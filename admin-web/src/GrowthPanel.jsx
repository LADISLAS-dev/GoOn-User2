import { useEffect, useMemo, useState } from 'react'
import { Activity, AlertTriangle, Check, ChevronRight, Megaphone, RefreshCw, Rocket, ShieldCheck, Users } from 'lucide-react'
import { apiRequest } from './api'
import {
  aarrrRows,
  comparisonTone,
  feedbackTone,
  flagCounts,
  formatMoneyMinor,
  formatPercent,
} from './growthFormat'

const PERIODS = [7, 30, 90]
const FLAG_LABELS = {
  growth_onboarding: 'Onboarding utilisateur',
  growth_merchant_onboarding: 'Onboarding commerçant',
  growth_help: 'Centre d’aide',
  growth_referrals: 'Parrainage',
  growth_marketing: 'Marketing automation',
  growth_feedback: 'Feedback',
}
const FEEDBACK_STATUS_LABELS = {
  all: 'Tous',
  new: 'Nouveau',
  reviewing: 'En revue',
  planned: 'Prévu',
  resolved: 'Résolu',
  closed: 'Fermé',
}
const AUDIENCE_LABELS = {
  all: 'Tous',
  users: 'Utilisateurs',
  professionals: 'Professionnels',
  admins: 'Admins',
  user: 'Utilisateur',
  merchant: 'Commerçant',
  company: 'Commerce',
}
const COHORT_LABELS = { launch: 'Lancement', merchant: 'Commerçant', power: 'Power user' }
const FEEDBACK_TYPE_LABELS = { suggestion: 'Suggestion', bug: 'Anomalie', vote: 'Vote', nps: 'NPS', rating: 'Note' }

function ErrorBanner({ message, onRetry }) {
  if (!message) return null
  return <div className="error-banner" role="alert"><AlertTriangle size={15} /><span>{message}</span>{onRetry && <button type="button" onClick={onRetry}>Réessayer</button>}</div>
}

function LoadingLine({ label = 'Chargement de la plateforme Growth…' }) {
  return <div className="loading-line" role="status"><span className="spinner" /> {label}</div>
}

function EmptyState({ title, text }) {
  return <div className="empty-state"><span className="empty-mark"><Rocket size={16} /></span><b>{title}</b><p>{text}</p></div>
}

function Metric({ label, value, note }) {
  return <article className="metric-card"><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-note">{note}</span></article>
}

function dateLabel(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function comparisonLabel(value) {
  if (value === null || value === undefined || value === '') return 'Pas de comparaison'
  const number = Number(value)
  if (!Number.isFinite(number)) return 'Pas de comparaison'
  return `${number > 0 ? '+' : ''}${formatPercent(number)} vs période précédente`
}

function growthValue(row) {
  if (row?.unit === '%') return formatPercent(row.value)
  if (row?.unit === 'minor') return formatMoneyMinor(row.value)
  return Number(row?.value || 0).toLocaleString('fr-FR')
}

function workerLabel(key) {
  const labels = {
    eventDispatcher: 'Événements',
    appointmentReminders: 'Rappels RDV',
    notificationDigest: 'Digest notifications',
    adminCommunications: 'Communications',
    rewardsMaintenance: 'Maintenance Rewards',
    merchantCampaigns: 'Campagnes commerçant',
    marketingAutomation: 'Marketing automation',
    enterpriseSnapshots: 'Snapshots Enterprise',
    integrationMessages: 'Messages Integrations',
    webhooks: 'Webhooks',
  }
  return labels[key] || key
}

function FeedbackRow({ row, onStatus }) {
  return <tr>
    <td><div className="growth-feedback-type"><b>{FEEDBACK_TYPE_LABELS[row.type] || row.type}</b><small>{AUDIENCE_LABELS[row.audience] || row.audience} · {row.featureKey || 'général'}</small></div></td>
    <td><span className="growth-feedback-message" title={row.message || ''}>{row.message || row.title || '—'}</span></td>
    <td className="growth-nowrap">{row.score === null || row.score === undefined ? '—' : `${row.score}/10`}</td>
    <td><span className={`status-tag ${feedbackTone(row.status)}`}>{FEEDBACK_STATUS_LABELS[row.status] || row.status}</span></td>
    <td className="growth-nowrap">{dateLabel(row.createdAt)}</td>
    <td><select className="growth-status-select" value={row.status} aria-label={`Statut du feedback ${row._id}`} onChange={(event) => onStatus(row, event.target.value)}>
      <option value="new">Nouveau</option>
      <option value="reviewing">En revue</option>
      <option value="planned">Prévu</option>
      <option value="resolved">Résolu</option>
      <option value="closed">Fermé</option>
    </select></td>
  </tr>
}

export default function GrowthPanel({ tokenUser }) {
  const [days, setDays] = useState(30)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState('')
  const [feedbackFilter, setFeedbackFilter] = useState('all')
  const [announcement, setAnnouncement] = useState({ title: '', body: '', audience: 'all', severity: 'info' })
  const [betaEmail, setBetaEmail] = useState('')
  const [betaCohort, setBetaCohort] = useState('launch')

  async function load(period = days) {
    setLoading(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const to = new Date()
      const from = new Date(to.getTime() - period * 24 * 60 * 60 * 1000)
      const query = `?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`
      const [bi, observability, flags, announcements, beta, feedback, referrals, changes] = await Promise.all([
        apiRequest(`/growth/admin/bi${query}`, { token }),
        apiRequest('/growth/admin/observability', { token }),
        apiRequest('/growth/admin/flags', { token }),
        apiRequest('/growth/admin/announcements', { token }),
        apiRequest('/growth/admin/beta-testers', { token }),
        apiRequest('/growth/admin/feedback?limit=100', { token }),
        apiRequest('/growth/admin/referrals', { token }),
        apiRequest('/growth/admin/system-changes?limit=25', { token }),
      ])
      setData({
        bi: bi?.data || null,
        observability: observability?.data || null,
        flags: Array.isArray(flags?.data) ? flags.data : [],
        announcements: Array.isArray(announcements?.data) ? announcements.data : [],
        beta: Array.isArray(beta?.data) ? beta.data : [],
        feedback: Array.isArray(feedback?.data?.data) ? feedback.data.data : [],
        referrals: referrals?.data || { codes: [], referrals: [] },
        changes: Array.isArray(changes?.data) ? changes.data : [],
      })
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(days)
    return undefined
  }, [tokenUser, days])

  async function withToken(action, successMessage) {
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      await action(token)
      if (successMessage) setNotice(successMessage)
    } catch (actionError) {
      setError(actionError.message)
    }
  }

  async function toggleFlag(flag) {
    setSaving(`flag:${flag.key}`)
    await withToken(async (token) => {
      const result = await apiRequest(`/growth/admin/flags/${encodeURIComponent(flag.key)}`, {
        token,
        method: 'PATCH',
        body: { enabled: !flag.enabled },
      })
      setData((current) => ({ ...current, flags: current.flags.map((row) => row.key === flag.key ? result.data : row) }))
    }, `${flag.label || flag.key} ${flag.enabled ? 'désactivé' : 'activé'}.`)
    setSaving('')
  }

  async function setRollout(flag, value) {
    setSaving(`rollout:${flag.key}`)
    await withToken(async (token) => {
      const result = await apiRequest(`/growth/admin/flags/${encodeURIComponent(flag.key)}`, {
        token, method: 'PATCH', body: { rolloutPercent: Number(value) },
      })
      setData((current) => ({ ...current, flags: current.flags.map((row) => row.key === flag.key ? result.data : row) }))
    }, `Déploiement de ${flag.label || flag.key} mis à jour.`)
    setSaving('')
  }

  async function publishAnnouncement(event) {
    event.preventDefault()
    if (!announcement.title.trim() || !announcement.body.trim()) return
    setSaving('announcement')
    await withToken(async (token) => {
      const result = await apiRequest('/growth/admin/announcements', {
        token,
        method: 'POST',
        body: { ...announcement, published: true },
      })
      setData((current) => ({ ...current, announcements: [result.data, ...current.announcements] }))
      setAnnouncement({ title: '', body: '', audience: 'all', severity: 'info' })
    }, 'Annonce publiée.')
    setSaving('')
  }

  async function toggleAnnouncement(row) {
    setSaving(`announcement:${row._id}`)
    await withToken(async (token) => {
      const result = await apiRequest(`/growth/admin/announcements/${row._id}`, {
        token, method: 'PATCH', body: { published: !row.published },
      })
      setData((current) => ({ ...current, announcements: current.announcements.map((item) => item._id === row._id ? result.data : item) }))
    }, row.published ? 'Annonce retirée.' : 'Annonce publiée.')
    setSaving('')
  }

  async function addBeta(event) {
    event.preventDefault()
    if (!betaEmail.trim()) return
    setSaving('beta')
    await withToken(async (token) => {
      const result = await apiRequest('/growth/admin/beta-testers', {
        token, method: 'POST', body: { email: betaEmail.trim(), cohort: betaCohort },
      })
      setData((current) => ({ ...current, beta: [result.data, ...current.beta.filter((item) => item._id !== result.data._id)] }))
      setBetaEmail('')
    }, 'Bêta-testeur ajouté.')
    setSaving('')
  }

  async function updateFeedback(row, status) {
    setSaving(`feedback:${row._id}`)
    await withToken(async (token) => {
      const result = await apiRequest(`/growth/admin/feedback/${row._id}`, { token, method: 'PATCH', body: { status } })
      setData((current) => ({ ...current, feedback: current.feedback.map((item) => item._id === row._id ? result.data : item) }))
    }, 'Statut du feedback mis à jour.')
    setSaving('')
  }

  async function seedDefaults() {
    setSaving('defaults')
    await withToken(async (token) => {
      await apiRequest('/growth/admin/defaults', { token, method: 'POST', body: {} })
      await load(days)
    }, 'FAQ et feature flags initialisés.')
    setSaving('')
  }

  const filteredFeedback = useMemo(() => {
    const rows = data?.feedback || []
    return feedbackFilter === 'all' ? rows : rows.filter((row) => row.status === feedbackFilter)
  }, [data?.feedback, feedbackFilter])
  const counts = flagCounts(data?.flags)
  const bi = data?.bi
  const current = bi?.current || {}
  const previous = bi?.previous || {}
  const obs = data?.observability
  const funnel = bi?.funnel || {}

  if (loading && !data) return <LoadingLine />
  if (!data) return <ErrorBanner message={error || 'Impossible de charger la plateforme Growth.'} onRetry={() => load(days)} />

  return <div className="growth-page">
    <div className="page-heading">
      <div>
        <div className="eyebrow">GROWTH & LAUNCH</div>
        <h1>Growth & Launch</h1>
        <p>Pilotez l’activation, la rétention, les invitations, le marketing et les contrôles de lancement.</p>
      </div>
      <div className="page-heading-actions">
        <div className="growth-periods" role="group" aria-label="Période d’analyse">
          {PERIODS.map((period) => <button key={period} type="button" className={days === period ? 'primary-button' : 'secondary-button'} onClick={() => setDays(period)}>{period} j</button>)}
        </div>
        <button type="button" className="secondary-button" onClick={() => load(days)} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
        <button type="button" className="secondary-button" onClick={seedDefaults} disabled={saving === 'defaults'}><Rocket size={15} /> Initialiser</button>
      </div>
    </div>

    {error && <ErrorBanner message={error} onRetry={() => load(days)} />}
    {notice && <div className="success-notice" role="status"><Check size={14} /> {notice}</div>}

    <div className="metrics-grid growth-metrics">
      <Metric label="Utilisateurs" value={Number(current.users || 0).toLocaleString('fr-FR')} note={`${Number(current.newUsers || 0).toLocaleString('fr-FR')} nouveaux · ${comparisonLabel(bi?.comparisons?.newUsers)}`} />
      <Metric label="Actifs" value={Number(current.activeUsers || 0).toLocaleString('fr-FR')} note={comparisonLabel(bi?.comparisons?.activeUsers)} />
      <Metric label="Commerces" value={Number(current.companies || 0).toLocaleString('fr-FR')} note={`${Number(current.newCompanies || 0).toLocaleString('fr-FR')} nouveaux · ${comparisonLabel(bi?.comparisons?.newCompanies)}`} />
      <Metric label="Revenus" value={formatMoneyMinor(current.revenueMinor)} note={`${Number(current.paidOrders || 0).toLocaleString('fr-FR')} commandes payées · ${comparisonLabel(bi?.comparisons?.revenueMinor)}`} />
      <Metric label="NPS" value={current.nps === null || current.nps === undefined ? '—' : `${current.nps}`} note={`${Number(current.feedback || 0).toLocaleString('fr-FR')} retours sur la période`} />
      <Metric label="Parrainages" value={Number(current.referrals || 0).toLocaleString('fr-FR')} note={`${Number(current.referralsRewarded || 0).toLocaleString('fr-FR')} récompensés`} />
      <Metric label="Onboarding" value={`${Number(current.onboardedUsers || 0).toLocaleString('fr-FR')} / ${Number(current.users || 0).toLocaleString('fr-FR')}`} note="Utilisateurs avec parcours terminé" />
      <Metric label="Bêta-testeurs" value={Number(current.betaTesters || 0).toLocaleString('fr-FR')} note={`${Number(current.aiJobs || 0).toLocaleString('fr-FR')} jobs IA · ${Number(current.aiRecommendations || 0).toLocaleString('fr-FR')} recommandations`} />
    </div>

    <section className="panel">
      <div className="panel-heading"><div><span className="eyebrow">AARRR</span><h2>Acquisition, activation, rétention, recommandation, revenus</h2></div><span className="panel-meta">{bi?.range?.days || days} jours · comparaison incluse</span></div>
      <div className="growth-aarrr">
        {aarrrRows(bi?.aarrr).map((row) => <article key={row.key} className="metric-card growth-aarrr-card">
          <span className="metric-label">{row.label}</span>
          <strong className="metric-value">{growthValue(row)}</strong>
          <span className="metric-note">{row.description}</span>
          <span className={`status-tag ${comparisonTone(row.comparison)}`}>{comparisonLabel(row.comparison)}</span>
        </article>)}
      </div>
      <div style={{ marginTop: 16 }}>
        <div className="panel-heading"><div><span className="eyebrow">FUNNEL</span><h3>Du compte à la première commande payée</h3></div><span className="panel-meta">{Number(funnel.users || 0).toLocaleString('fr-FR')} comptes</span></div>
        {[
          ['Comptes', funnel.users],
          ['Onboarding terminé', funnel.onboardedUsers],
          ['Commerces', funnel.merchants],
          ['Commerce prêt', funnel.onboardedMerchants],
          ['Commandes payées', funnel.paidOrders],
        ].map(([label, value]) => {
          const max = Math.max(1, Number(funnel.users || 0))
          const width = Math.min(100, Math.round((Number(value || 0) / max) * 100))
          return <div key={label} className="growth-funnel-row">
            <small>{label}</small>
            <span className="growth-funnel-track"><span style={{ width: `${width}%` }} /></span>
            <b>{Number(value || 0).toLocaleString('fr-FR')}</b>
          </div>
        })}
      </div>
    </section>

    <div className="growth-grid">
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">CONTRÔLE</span><h2>Feature flags</h2></div><span className="panel-meta">{counts.enabled}/{counts.total} actifs</span></div>
        {data.flags.length ? <div className="ai-module-list growth-flag-list">{data.flags.map((flag) => <div className="ai-module-row growth-flag-row" key={flag.key}>
          <span className={`ai-module-icon ${flag.enabled ? 'on' : ''}`} aria-hidden="true">{flag.enabled ? <Check size={15} /> : <Activity size={15} />}</span>
          <span className="ai-module-copy"><b>{FLAG_LABELS[flag.key] || flag.label || flag.key}</b><small>{flag.description || flag.key} · {AUDIENCE_LABELS[flag.audience] || flag.audience}</small></span>
          <select className="growth-rollout-select" value={flag.rolloutPercent} aria-label={`Déploiement ${flag.label || flag.key}`} onChange={(event) => setRollout(flag, event.target.value)} disabled={saving === `rollout:${flag.key}`}>
            {[0, 25, 50, 75, 100].map((value) => <option key={value} value={value}>{value} %</option>)}
          </select>
          <button type="button" role="switch" aria-checked={flag.enabled === true} aria-label={`${flag.enabled ? 'Désactiver' : 'Activer'} ${flag.label || flag.key}`} className={`ai-switch ${flag.enabled ? 'on' : ''}`} disabled={saving === `flag:${flag.key}`} onClick={() => toggleFlag(flag)}><span /></button>
        </div>)}</div> : <EmptyState title="Aucun flag" text="Initialisez la plateforme pour créer les flags de lancement." />}
      </section>

      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">OBSERVABILITÉ</span><h2>SLO et santé</h2></div><span className={`status-tag ${obs?.alerts?.length ? 'attention' : 'good'}`}>{obs?.alerts?.length ? `${obs.alerts.length} alerte(s)` : 'Nominal'}</span></div>
        <div className="growth-stat-grid">
          <div><small>Disponibilité cible</small><b>{formatPercent(obs?.slo?.availabilityTarget || 99.9)}</b></div>
          <div><small>Taux d’erreur mesuré</small><b>{formatPercent(obs?.slo?.measuredErrorRate)}</b></div>
          <div><small>Requêtes</small><b>{Number(obs?.requests || 0).toLocaleString('fr-FR')}</b></div>
          <div><small>Erreurs serveur</small><b>{Number(obs?.serverErrors || 0).toLocaleString('fr-FR')}</b></div>
          <div><small>Mémoire</small><b>{Math.round(Number(obs?.memoryRssBytes || 0) / 1024 / 1024)} Mo</b></div>
          <div><small>Uptime</small><b>{Math.round(Number(obs?.uptimeSeconds || 0) / 60)} min</b></div>
        </div>
        <div className="growth-section"><span className="eyebrow">WORKERS</span><div className="growth-tag-list">{Object.entries(obs?.workers || {}).map(([key, up]) => <span key={key} className={`status-tag ${up ? 'good' : 'attention'}`}>{workerLabel(key)}</span>)}</div></div>
        {obs?.alerts?.length ? <div className="growth-alert-list">{obs.alerts.map((alert) => <p key={alert.key}><span className={`status-tag ${alert.severity === 'critical' ? 'attention' : 'warning'}`}>{alert.severity === 'critical' ? 'Critique' : 'Avertissement'}</span> {alert.message}</p>)}</div> : <p className="ai-note"><ShieldCheck size={13} /> Aucune alerte active. Les workers sont suivis par le health check.</p>}
      </section>
    </div>

    <div className="growth-grid">
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">ANNONCES</span><h2>Messages système</h2></div><span className="panel-meta">{data.announcements.length} annonce(s)</span></div>
        <form onSubmit={publishAnnouncement} className="growth-form">
          <input value={announcement.title} onChange={(event) => setAnnouncement({ ...announcement, title: event.target.value })} placeholder="Titre de l’annonce" maxLength={160} required />
          <textarea value={announcement.body} onChange={(event) => setAnnouncement({ ...announcement, body: event.target.value })} placeholder="Message affiché aux comptes concernés" rows={3} maxLength={5000} required />
          <div className="growth-form-actions">
            <select value={announcement.audience} onChange={(event) => setAnnouncement({ ...announcement, audience: event.target.value })}><option value="all">Tous</option><option value="users">Utilisateurs</option><option value="professionals">Professionnels</option><option value="admins">Admins</option></select>
            <select value={announcement.severity} onChange={(event) => setAnnouncement({ ...announcement, severity: event.target.value })}><option value="info">Info</option><option value="success">Succès</option><option value="warning">Alerte</option><option value="critical">Critique</option></select>
            <button type="submit" className="primary-button" disabled={saving === 'announcement'}><Megaphone size={14} /> Publier</button>
          </div>
        </form>
        <div className={`table-scroll growth-table growth-table-announcements${data.announcements.length ? '' : ' is-empty'}`}><table><thead><tr><th>TITRE</th><th>AUDIENCE</th><th>STATUT</th><th>DATE</th><th /></tr></thead><tbody>{data.announcements.slice(0, 10).map((row) => <tr key={row._id}><td>{row.title}</td><td>{AUDIENCE_LABELS[row.audience] || row.audience}</td><td><span className={`status-tag ${row.published ? 'good' : ''}`}>{row.published ? 'Publiée' : 'Brouillon'}</span></td><td className="growth-nowrap">{dateLabel(row.startsAt)}</td><td><button type="button" className="secondary-button growth-nowrap" onClick={() => toggleAnnouncement(row)}>{row.published ? 'Retirer' : 'Publier'}</button></td></tr>)}{!data.announcements.length && <tr><td colSpan={5}><EmptyState title="Aucune annonce" text="Créez un message pour informer les comptes." /></td></tr>}</tbody></table></div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">BÊTA</span><h2>Bêta-testeurs</h2></div><span className="panel-meta">{data.beta.length} inscrit(s)</span></div>
        <form onSubmit={addBeta} className="growth-inline-form"><input type="email" value={betaEmail} onChange={(event) => setBetaEmail(event.target.value)} placeholder="email@exemple.com" required /><select value={betaCohort} onChange={(event) => setBetaCohort(event.target.value)}><option value="launch">Lancement</option><option value="merchant">Commerçant</option><option value="power">Power user</option></select><button className="primary-button" type="submit" disabled={saving === 'beta'}>Ajouter</button></form>
        <div className={`table-scroll growth-table growth-table-beta${data.beta.length ? '' : ' is-empty'}`}><table><thead><tr><th>EMAIL</th><th>COHORTE</th><th>STATUT</th><th>DATE</th></tr></thead><tbody>{data.beta.slice(0, 15).map((row) => <tr key={row._id}><td>{row.email}</td><td>{COHORT_LABELS[row.cohort] || row.cohort}</td><td><span className={`status-tag ${row.status === 'active' ? 'good' : ''}`}>{row.status === 'active' ? 'Actif' : row.status}</span></td><td className="growth-nowrap">{dateLabel(row.createdAt)}</td></tr>)}{!data.beta.length && <tr><td colSpan={4}><EmptyState title="Aucun bêta-testeur" text="Ajoutez les premiers comptes de lancement." /></td></tr>}</tbody></table></div>
      </section>
    </div>

    <section className="panel">
      <div className="panel-heading"><div><span className="eyebrow">RETOURS</span><h2>Feedback, NPS et votes</h2></div><span className="panel-meta">{filteredFeedback.length} / {data.feedback.length}</span></div>
      <div className="growth-filters">{['all', 'new', 'reviewing', 'planned', 'resolved', 'closed'].map((status) => <button key={status} type="button" className={feedbackFilter === status ? 'primary-button' : 'secondary-button'} onClick={() => setFeedbackFilter(status)}>{FEEDBACK_STATUS_LABELS[status]}</button>)}</div>
      {filteredFeedback.length ? <div className="table-scroll growth-table growth-table-feedback"><table><thead><tr><th>TYPE</th><th>MESSAGE</th><th>NOTE</th><th>STATUT</th><th>DATE</th><th>ACTION</th></tr></thead><tbody>{filteredFeedback.map((row) => <FeedbackRow key={row._id} row={row} onStatus={updateFeedback} />)}</tbody></table></div> : <EmptyState title="Aucun feedback" text="Les notes, suggestions et signalements apparaîtront ici." />}
    </section>

    <div className="growth-grid">
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">PARRAINAGE</span><h2>Codes et conversions</h2></div><span className="panel-meta">{current.referrals || 0} sur la période</span></div>
        <div className="growth-stat-grid is-three"><div><small>Total</small><b>{data.referrals.referrals?.length || 0}</b></div><div><small>Récompensés</small><b>{current.referralsRewarded || 0}</b></div><div><small>Codes</small><b>{data.referrals.codes?.length || 0}</b></div></div>
        <div className={`table-scroll growth-table growth-table-referrals${data.referrals.codes?.length ? '' : ' is-empty'}`}><table><thead><tr><th>CODE</th><th>TYPE</th><th>USAGES</th><th>STATUT</th></tr></thead><tbody>{(data.referrals.codes || []).slice(0, 10).map((row) => <tr key={row._id}><td><b>{row.code}</b></td><td>{AUDIENCE_LABELS[row.ownerType] || row.ownerType}</td><td>{row.uses}/{row.maxUses}</td><td><span className={`status-tag ${row.status === 'active' ? 'good' : ''}`}>{row.status === 'active' ? 'Actif' : row.status}</span></td></tr>)}{!data.referrals.codes?.length && <tr><td colSpan={4}><EmptyState title="Aucun code" text="Les commerçants et utilisateurs peuvent créer leurs invitations." /></td></tr>}</tbody></table></div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">JOURNAL</span><h2>Changements de configuration</h2></div><span className="panel-meta"><Users size={13} /> {data.changes.length} entrée(s)</span></div>
        {data.changes.length ? <div className="growth-journal-list">{data.changes.slice(0, 12).map((row) => <div className="growth-journal-row" key={row._id}>
          <div className="growth-journal-cell"><b>{row.action}</b><small>{row.area}</small></div>
          <code title={row.target || ''}>{row.target || '—'}</code>
          <time>{dateLabel(row.createdAt)}</time>
        </div>)}</div> : <EmptyState title="Aucun changement" text="Les activations et annonces seront journalisées." />}
      </section>
    </div>

    <section className="panel">
      <div className="panel-heading"><div><span className="eyebrow">PÉRIODE PRÉCÉDENTE</span><h2>Comparaisons</h2></div><span className="panel-meta">{bi?.range ? `${dateLabel(bi.range.from)} → ${dateLabel(bi.range.to)}` : '—'}</span></div>
      <div className="growth-comparison-grid">
        <div className="growth-comparison"><small>Nouveaux utilisateurs</small><b>{previous.newUsers ?? '—'} → {current.newUsers ?? '—'}</b></div>
        <div className="growth-comparison"><small>Actifs</small><b>{previous.activeUsers ?? '—'} → {current.activeUsers ?? '—'}</b></div>
        <div className="growth-comparison"><small>Nouveaux commerces</small><b>{previous.newCompanies ?? '—'} → {current.newCompanies ?? '—'}</b></div>
        <div className="growth-comparison"><small>Commandes payées</small><b>{previous.paidOrders ?? '—'} → {current.paidOrders ?? '—'}</b></div>
        <div className="growth-comparison"><small>Revenus</small><b>{formatMoneyMinor(previous.revenueMinor)} → {formatMoneyMinor(current.revenueMinor)}</b></div>
      </div>
      <p className="ai-note"><ChevronRight size={13} /> Les comparaisons utilisent la même durée juste avant la période sélectionnée.</p>
    </section>
  </div>
}
