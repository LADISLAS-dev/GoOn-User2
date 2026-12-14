import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, ArrowRight, Check, Download, FileText,
  RefreshCw, Search, Send, ShieldCheck, Sparkles, Target, Users,
} from 'lucide-react'
import { apiRequest, downloadApiFile } from './api'
import {
  formatDay, formatMoneyMinor, formatNumber, formatPercent, formatSignedPercent,
  healthTone, safeArray, shortDate,
} from './enterpriseFormat'

const TABS = [
  ['analytics', 'Analytics'],
  ['ai', 'AI Copilot'],
  ['goals', 'Goals'],
  ['health', 'Health'],
  ['monitoring', 'Observabilité'],
  ['customer', 'Customer 360'],
]
const PERIODS = [7, 30, 90, 365]
const METRICS = [
  ['revenue', 'Revenu'],
  ['orders', 'Commandes'],
  ['customers', 'Clients'],
  ['retention', 'Rétention'],
  ['health_score', 'Santé'],
  ['rewards', 'Récompenses'],
  ['campaigns', 'Campagnes'],
  ['appointments', 'Rendez-vous'],
]
const EXPORT_FORMATS = [
  ['pdf', 'PDF'],
  ['xls', 'Excel'],
  ['csv', 'CSV'],
  ['json', 'JSON'],
]
const ROI_LABELS = { rewards: 'Récompenses', gamification: 'Gamification', campaigns: 'Campagnes', ai: 'IA' }
const GOAL_STATUS_LABELS = { active: 'Actif', completed: 'Terminé', paused: 'En pause', cancelled: 'Annulé' }
const HEALTH_FACTORS = { growth: 'Croissance', retention: 'Rétention', monetization: 'Monétisation', engagement: 'Engagement', acquisition: 'Acquisition', conversion: 'Conversion', satisfaction: 'Satisfaction', rewards: 'Récompenses' }
const MONITORING_HEALTH = { ok: 'Opérationnel', degraded: 'Dégradé', critical: 'Critique' }
const ALERT_LEVELS = { warning: 'Avertissement', critical: 'Critique', info: 'Information' }
const DATABASE_STATES = { connected: 'Connectée', disconnected: 'Déconnectée' }
const WORKER_LABELS = {
  adminCommunications: 'Communications admin', appointmentReminders: 'Rappels RDV', enterpriseSnapshots: 'Snapshots Enterprise',
  eventDispatcher: 'Événements', integrationMessages: 'Messages intégrations', marketingAutomation: 'Marketing',
  merchantCampaigns: 'Campagnes commerçants', notificationDigest: 'Digest notifications', rewardsMaintenance: 'Maintenance rewards', webhooks: 'Webhooks',
}

function ErrorBanner({ message, onRetry }) {
  if (!message) return null
  return <div className="error-banner" role="alert"><AlertTriangle size={15} /><span>{message}</span>{onRetry && <button type="button" onClick={onRetry}>Réessayer</button>}</div>
}

function Metric({ label, value, note, tone = '' }) {
  return <article className="metric-card enterprise-metric"><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className={`metric-note ${tone}`}>{note}</span></article>
}

function Progress({ value }) {
  const width = Math.max(0, Math.min(100, Number(value) || 0))
  return <span style={{ display: 'block', height: 7, background: '#EEE9F2', borderRadius: 99, overflow: 'hidden' }}><span style={{ display: 'block', width: `${width}%`, height: '100%', background: width >= 100 ? '#157347' : '#8B2FC9', borderRadius: 99 }} /></span>
}

function Empty({ text = 'Aucune donnée disponible.' }) {
  return <p className="ai-note"><ShieldCheck size={13} /> {text}</p>
}

export default function EnterprisePanel({ tokenUser }) {
  const [tab, setTab] = useState('analytics')
  const [days, setDays] = useState(30)
  const [overview, setOverview] = useState(null)
  const [health, setHealth] = useState(null)
  const [goals, setGoals] = useState([])
  const [monitoring, setMonitoring] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [exporting, setExporting] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [customer, setCustomer] = useState(null)
  const [customerLoading, setCustomerLoading] = useState(false)
  const [question, setQuestion] = useState('')
  const [chat, setChat] = useState([])
  const [asking, setAsking] = useState(false)
  const [goalForm, setGoalForm] = useState({ title: '', metric: 'revenue', targetValue: '', deadline: '' })
  const [savingGoal, setSavingGoal] = useState(false)

  async function load(period = days) {
    setLoading(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const results = await Promise.allSettled([
        apiRequest(`/enterprise/admin/overview?days=${period}`, { token }),
        apiRequest(`/enterprise/admin/health?days=${period}`, { token }),
        apiRequest('/enterprise/admin/goals', { token }),
        apiRequest('/enterprise/admin/monitoring', { token }),
      ])
      if (results[0].status === 'rejected') throw results[0].reason
      setOverview(results[0].value?.data || null)
      if (results[1].status === 'fulfilled') setHealth(results[1].value?.data || null)
      if (results[2].status === 'fulfilled') setGoals(safeArray(results[2].value?.data))
      if (results[3].status === 'fulfilled') setMonitoring(results[3].value?.data || null)
      const failed = results.slice(1).filter((result) => result.status === 'rejected')
      if (failed.length) setError(`${failed.length} module(s) secondaire(s) indisponible(s) : ${failed.map((result) => result.reason?.message).filter(Boolean).join(' · ')}`)
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load(days)
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenUser, days])

  const kpis = overview?.kpis || {}
  const top = overview?.top || {}
  const daily = safeArray(overview?.series?.daily)
  const maxDaily = useMemo(() => Math.max(1, ...daily.map((row) => Number(row.revenueMinor) || 0)), [daily])
  const heatSlots = useMemo(() => safeArray(overview?.heatmap?.cells)
    .filter((row) => Number(row.orders) > 0)
    .sort((left, right) => Number(right.orders) - Number(left.orders))
    .slice(0, 8), [overview?.heatmap?.cells])

  async function syncGoals() {
    setSavingGoal(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/enterprise/admin/goals/sync', { token, method: 'POST', body: { days } })
      const goalsResult = await apiRequest('/enterprise/admin/goals', { token })
      setGoals(safeArray(goalsResult?.data))
      setNotice(`${result?.data?.updated || 0} objectif(s) synchronisé(s), ${result?.data?.completed || 0} terminé(s).`)
    } catch (syncError) {
      setError(syncError.message)
    } finally {
      setSavingGoal(false)
    }
  }

  async function createGoal(event) {
    event.preventDefault()
    if (!goalForm.title.trim() || !Number(goalForm.targetValue)) return
    setSavingGoal(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/enterprise/admin/goals', {
        token,
        method: 'POST',
        body: { ...goalForm, targetValue: Number(goalForm.targetValue), deadline: goalForm.deadline || null, unit: goalForm.metric === 'revenue' ? 'minor' : 'number' },
      })
      setGoals((rows) => [result.data, ...rows])
      setGoalForm({ title: '', metric: 'revenue', targetValue: '', deadline: '' })
      setNotice('Objectif créé.')
    } catch (createError) {
      setError(createError.message)
    } finally {
      setSavingGoal(false)
    }
  }

  async function updateGoalStatus(goal, status) {
    setSavingGoal(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest(`/enterprise/admin/goals/${goal._id}`, { token, method: 'PATCH', body: { status } })
      setGoals((rows) => rows.map((row) => row._id === goal._id ? result.data : row))
      setNotice('Objectif mis à jour.')
    } catch (updateError) {
      setError(updateError.message)
    } finally {
      setSavingGoal(false)
    }
  }

  async function askCopilot(event) {
    event?.preventDefault()
    const text = question.trim()
    if (!text || asking) return
    setChat((rows) => [...rows, { role: 'user', text }])
    setQuestion('')
    setAsking(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/enterprise/admin/copilot', { token, method: 'POST', body: { question: text, days } })
      setChat((rows) => [...rows, { role: 'assistant', data: result.data }])
    } catch (askError) {
      setChat((rows) => [...rows, { role: 'assistant', error: askError.message }])
    } finally {
      setAsking(false)
    }
  }

  async function loadCustomer(event) {
    event.preventDefault()
    const id = customerId.trim()
    if (!id) return
    setCustomerLoading(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest(`/enterprise/admin/customers/${encodeURIComponent(id)}/360`, { token })
      setCustomer(result.data)
    } catch (lookupError) {
      setCustomer(null)
      setError(lookupError.message)
    } finally {
      setCustomerLoading(false)
    }
  }

  async function exportReport(format) {
    setExporting(format)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const { blob } = await downloadApiFile(`/enterprise/admin/export?format=${format}&days=${days}`, { token })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `goon-enterprise-${days}j.${format}`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setNotice(`Export ${format.toUpperCase()} téléchargé.`)
    } catch (exportError) {
      setError(exportError.message)
    } finally {
      setExporting('')
    }
  }

  if (loading && !overview) return <div className="loading-line" role="status"><span className="spinner" /> Chargement Enterprise Intelligence…</div>
  if (!overview) return <ErrorBanner message={error || 'Impossible de charger Enterprise Intelligence.'} onRetry={() => load(days)} />

  return <div className="enterprise-page">
    <div className="page-heading">
      <div>
        <div className="eyebrow">ENTERPRISE INTELLIGENCE</div>
        <h1>Enterprise Intelligence</h1>
        <p>Analytics, santé, objectifs, copilote et observabilité de la plateforme.</p>
      </div>
      <div className="page-heading-actions">
        <div className="enterprise-periods" role="group" aria-label="Période Enterprise">
          {PERIODS.map((period) => <button key={period} type="button" className={days === period ? 'primary-button' : 'secondary-button'} onClick={() => setDays(period)}>{period} j</button>)}
        </div>
        <button type="button" className="secondary-button" onClick={() => load(days)} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
      </div>
    </div>

    {error && <ErrorBanner message={error} onRetry={() => load(days)} />}
    {notice && <div className="success-notice" role="status"><Check size={14} /> {notice}</div>}

    <div className="enterprise-tabs" role="tablist" aria-label="Sections Enterprise">
      {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'primary-button' : 'secondary-button'} onClick={() => setTab(id)}>{label}</button>)}
    </div>

    {tab === 'analytics' && <>
      <div className="metrics-grid enterprise-metrics">
        <Metric label="Revenu" value={formatMoneyMinor(kpis.revenueMinor)} note={formatSignedPercent(kpis.revenueGrowthPercent)} tone={healthTone(50 + Number(kpis.revenueGrowthPercent || 0))} />
        <Metric label="MRR" value={formatMoneyMinor(kpis.mrrMinor)} note={`ARR ${formatMoneyMinor(kpis.arrMinor)}`} />
        <Metric label="DAU / MAU" value={`${formatNumber(kpis.dau)} / ${formatNumber(kpis.mau)}`} note="Utilisateurs actifs" />
        <Metric label="Commerces" value={formatNumber(kpis.merchants)} note={`${formatNumber(kpis.newMerchants)} nouveaux · ${formatSignedPercent(kpis.merchantGrowthPercent)}`} />
        <Metric label="Clients" value={formatNumber(kpis.customers)} note={`${formatNumber(kpis.newCustomers)} nouveaux · ${formatSignedPercent(kpis.customerGrowthPercent)}`} />
        <Metric label="Panier moyen" value={formatMoneyMinor(kpis.averageBasketMinor)} note={`${formatNumber(kpis.paidOrders)} commandes payées`} />
        <Metric label="LTV" value={formatMoneyMinor(kpis.lifetimeValueMinor)} note="Revenu par acheteur" />
        <Metric label="Rétention" value={formatPercent(kpis.retentionRate)} note={`Churn ${formatPercent(kpis.churnRate)}`} />
        <Metric label="Repeat purchase" value={formatPercent(kpis.repeatPurchaseRate)} note="Clients avec 2+ commandes" />
        <Metric label="Portée campagnes" value={formatNumber(kpis.campaignReach)} note={`${formatNumber(kpis.rewardRedemptions)} récompenses utilisées`} />
      </div>

      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">EXPORTS</span><h2>Rapports Executive</h2></div><span className="panel-meta">{overview.period?.days} jours</span></div>
        <div className="enterprise-export-actions">
          {EXPORT_FORMATS.map(([format, label]) => <button key={format} type="button" className="secondary-button" disabled={exporting === format} onClick={() => exportReport(format)}><Download size={14} /> {exporting === format ? 'Préparation…' : label}</button>)}
        </div>
        <p className="ai-note"><FileText size={13} /> Les exports utilisent les mêmes agrégats que le dashboard. Les ROI indisponibles sont marqués explicitement.</p>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">ROI</span><h2>Attribution vérifiable</h2></div><span className="panel-meta">Aucune estimation inventée</span></div>
        <div className="enterprise-roi-grid">
          {Object.entries(overview.roi || {}).map(([key, roi]) => {
            const unavailable = roi.value === null || roi.value === undefined
            return <article key={key} className={`enterprise-roi-card${unavailable ? ' is-unavailable' : ''}`}>
              <div className="enterprise-roi-head">
                <span className="enterprise-roi-label">ROI {ROI_LABELS[key] || key}</span>
                <span className={`status-tag ${unavailable ? 'attention' : 'good'}`}>{unavailable ? 'Non attribuable' : 'Vérifié'}</span>
              </div>
              <strong className="enterprise-roi-value">{unavailable ? 'Indisponible' : roi.value}</strong>
              <p className="enterprise-roi-reason">{roi.reason || 'Données non attribuables.'}</p>
            </article>
          })}
        </div>
      </section>

      <div className="enterprise-grid">
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">TENDANCE</span><h2>Revenu quotidien</h2></div><span className="panel-meta">{daily.length} jours</span></div>
          {daily.length ? <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 110 }}>{daily.map((row) => <span key={row.day} title={`${row.day} · ${formatMoneyMinor(row.revenueMinor)}`} style={{ flex: 1, minWidth: 2, height: `${Math.max(2, (Number(row.revenueMinor) / maxDaily) * 100)}%`, background: '#8B2FC9', borderRadius: '2px 2px 0 0' }} />)}</div> : <Empty text="Aucune commande payée sur la période." />}
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">FUNNEL</span><h2>Conversion</h2></div><span className="panel-meta">Comptes → paiement</span></div>
          {safeArray(overview.funnel).map((row) => <div key={row.key} className="enterprise-funnel-row">
            <small>{row.label}</small><Progress value={row.conversionFromStart} /><b style={{ fontSize: 11 }}>{formatNumber(row.value)} · {formatPercent(row.conversionFromStart)}</b>
          </div>)}
        </section>
      </div>

      <div className="enterprise-grid">
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">TOP</span><h2>Catégories</h2></div><span className="panel-meta">{safeArray(top.categories).length}</span></div>
          <div className="table-scroll"><table><thead><tr><th>CATÉGORIE</th><th>QUANTITÉ</th><th>REVENU</th></tr></thead><tbody>{safeArray(top.categories).map((row) => <tr key={row.label}><td>{row.label}</td><td>{formatNumber(row.quantity)}</td><td>{formatMoneyMinor(row.revenueMinor)}</td></tr>)}{!safeArray(top.categories).length && <tr><td colSpan={3}><Empty /></td></tr>}</tbody></table></div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">TOP</span><h2>Commerces</h2></div><span className="panel-meta">{safeArray(top.businesses).length}</span></div>
          <div className="table-scroll"><table><thead><tr><th>COMMERCE</th><th>VILLE</th><th>COMMANDES</th><th>REVENU</th></tr></thead><tbody>{safeArray(top.businesses).map((row) => <tr key={row.companyId}><td>{row.name}</td><td>{row.city || '—'}</td><td>{formatNumber(row.orders)}</td><td>{formatMoneyMinor(row.revenueMinor)}</td></tr>)}{!safeArray(top.businesses).length && <tr><td colSpan={4}><Empty /></td></tr>}</tbody></table></div>
        </section>
      </div>

      <div className="enterprise-grid">
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">TOP</span><h2>Campagnes & récompenses</h2></div></div>
          <div className="table-scroll"><table><thead><tr><th>NOM</th><th>TYPE</th><th>ENVOIS</th><th>ÉCHECS</th></tr></thead><tbody>{safeArray(top.campaigns).slice(0, 6).map((row) => <tr key={`${row.name}-${row.at}`}><td>{row.name}</td><td>{row.channel || '—'}</td><td>{formatNumber(row.sent)}</td><td>{formatNumber(row.failed)}</td></tr>)}{!safeArray(top.campaigns).length && <tr><td colSpan={4}><Empty /></td></tr>}</tbody></table></div>
          <div className="table-scroll" style={{ marginTop: 12 }}><table><thead><tr><th>RÉCOMPENSE</th><th>UTILISATIONS</th><th>CAPACITÉ</th></tr></thead><tbody>{safeArray(top.rewards).slice(0, 6).map((row, index) => <tr key={`${row.title}-${index}`}><td>{row.title}</td><td>{formatNumber(row.redeemed)}</td><td>{row.capacity ?? '—'}</td></tr>)}{!safeArray(top.rewards).length && <tr><td colSpan={3}><Empty /></td></tr>}</tbody></table></div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">ACTIVITÉ</span><h2>Heatmap & villes</h2></div><span className="panel-meta">Créneaux les plus actifs</span></div>
          <div className="enterprise-heat-grid">{heatSlots.map((row) => <div key={`${row.weekday}-${row.hour}`} className="enterprise-heat-card"><small>{row.weekday} {String(row.hour).padStart(2, '0')}h</small><b>{formatNumber(row.orders)}</b></div>)}{!heatSlots.length && <div className="enterprise-span-all"><Empty /></div>}</div>
          <div className="table-scroll"><table><thead><tr><th>VILLE</th><th>COMMERCES</th></tr></thead><tbody>{safeArray(top.cities).map((row) => <tr key={row.city}><td>{row.city}</td><td>{formatNumber(row.merchants)}</td></tr>)}{!safeArray(top.cities).length && <tr><td colSpan={2}><Empty /></td></tr>}</tbody></table></div>
        </section>
      </div>

      <div className="enterprise-grid">
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">PRÉVISIONS</span><h2>Revenu 30 jours</h2></div><span className="panel-meta">Confiance {formatPercent(Number(overview.forecasts?.revenue?.confidence || 0) * 100, 0)}</span></div>
          {safeArray(overview.forecasts?.revenue?.points).length ? <div className="table-scroll"><table><thead><tr><th>JOUR</th><th>PRÉVISION</th><th>BAS</th><th>HAUT</th></tr></thead><tbody>{safeArray(overview.forecasts.revenue.points).slice(0, 10).map((row) => <tr key={row.day}><td className="enterprise-nowrap">{formatDay(row.day)}</td><td>{formatMoneyMinor(row.value)}</td><td>{formatMoneyMinor(row.low)}</td><td>{formatMoneyMinor(row.high)}</td></tr>)}</tbody></table></div> : <Empty />}
          <p className="ai-note">Précision : {overview.forecasts?.accuracy?.reason || 'non disponible'}</p>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">INSIGHTS</span><h2>Badges, missions et IA</h2></div></div>
          <div className="enterprise-tag-list">{safeArray(top.badges).map((row) => <span key={row.key} className="status-tag" title={row.key}>{row.key} · {row.count}</span>)}{!safeArray(top.badges).length && <Empty />}</div>
          <div className="enterprise-insight-list">{safeArray(top.aiSuggestions).slice(0, 5).map((row, index) => <p key={`${row.at}-${index}`} className="enterprise-insight-item"><Sparkles size={12} /> <b>{row.moduleKey}</b> · {row.summary || row.action}</p>)}{!safeArray(top.aiSuggestions).length && <Empty />}</div>
        </section>
      </div>
    </>}

    {tab === 'ai' && <div className="enterprise-grid">
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">COPILOT ADMIN</span><h2>Poser une question</h2></div><span className="status-tag good">Lecture seule</span></div>
        <div className="enterprise-chat">
          {!chat.length && <Empty text="Exemples : « Pourquoi le revenu baisse ? », « Quelles campagnes ont le plus d’échecs ? », « Quel est le score de santé ? »" />}
          {chat.map((message, index) => message.role === 'user'
            ? <div key={index} className="enterprise-chat-bubble is-user">{message.text}</div>
            : <div key={index} className="enterprise-chat-bubble is-assistant">
              {message.error ? <span>{message.error}</span> : <>
                <b>{message.data?.answer}</b>
                <p style={{ margin: '7px 0' }}><strong>Pourquoi :</strong> {message.data?.why}</p>
                {safeArray(message.data?.evidence).length > 0 && <div><strong>Preuves</strong><ul style={{ margin: '4px 0 8px 16px' }}>{safeArray(message.data.evidence).map((row, evidenceIndex) => <li key={evidenceIndex}>{row.label} : {row.value} ({row.source})</li>)}</ul></div>}
                {safeArray(message.data?.proposals).length > 0 && <div><strong>Propositions (aucune exécution automatique)</strong><ul style={{ margin: '4px 0 8px 16px' }}>{safeArray(message.data.proposals).map((row, proposalIndex) => <li key={proposalIndex}>{row.label} — {row.reason} <em>(confirmation requise)</em></li>)}</ul></div>}
                <small>{message.data?.privacy}</small>
              </>}
            </div>)}
          {asking && <div className="loading-line"><span className="spinner" /> Analyse des agrégats…</div>}
        </div>
        <form onSubmit={askCopilot} className="enterprise-inline-form">
          <input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Votre question sur la plateforme" maxLength={500} aria-label="Question au copilote" />
          <button type="submit" className="primary-button" disabled={asking || question.trim().length < 2}><Send size={14} /> Demander</button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">GARDE-FOUS</span><h2>Ce que le copilote fait</h2></div></div>
        <div style={{ display: 'grid', gap: 10 }}>
          <div><b>Il propose</b><p className="ai-note">Des actions sont listées, mais jamais exécutées par la réponse.</p></div>
          <div><b>Il explique</b><p className="ai-note">Chaque réponse contient la raison et les sources utilisées.</p></div>
          <div><b>Il justifie</b><p className="ai-note">Les preuves sont des agrégats vérifiables. Les ROI non mesurés restent indisponibles.</p></div>
          <div><b>Il demande confirmation</b><p className="ai-note">Toute action future passe par un humain. Aucun envoi automatique ici.</p></div>
        </div>
      </section>
    </div>}

    {tab === 'goals' && <div className="enterprise-grid">
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">OBJECTIFS</span><h2>Progression plateforme</h2></div><button type="button" className="secondary-button" onClick={syncGoals} disabled={savingGoal}><RefreshCw size={14} /> Synchroniser</button></div>
        {goals.length ? <div className="table-scroll"><table><thead><tr><th>OBJECTIF</th><th>PROGRESSION</th><th>ÉCHÉANCE</th><th>STATUT</th><th /></tr></thead><tbody>{goals.map((goal) => <tr key={goal._id}>
          <td><div className="enterprise-goal-cell"><b>{goal.title}</b><small>{goal.metric} · cible {formatNumber(goal.targetValue)} · actuel {formatNumber(goal.currentValue)}</small></div></td>
          <td style={{ minWidth: 120 }}><Progress value={goal.progressPercent} /><small>{formatPercent(goal.progressPercent)}</small></td>
          <td className="enterprise-nowrap">{goal.deadline ? formatDay(goal.deadline) : '—'}</td>
          <td><span className={`status-tag ${goal.status === 'completed' ? 'good' : goal.status === 'active' ? '' : 'attention'}`}>{GOAL_STATUS_LABELS[goal.status] || goal.status}</span></td>
          <td><select aria-label={`Statut de ${goal.title}`} value={goal.status} disabled={savingGoal} onChange={(event) => updateGoalStatus(goal, event.target.value)}><option value="active">Actif</option><option value="completed">Terminé</option><option value="paused">Pausé</option><option value="cancelled">Annulé</option></select></td>
        </tr>)}</tbody></table></div> : <Empty text="Aucun objectif. Créez le premier objectif plateforme." />}
      </section>
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">NOUVEAU</span><h2>Créer un objectif</h2></div><Target size={18} /></div>
        <form onSubmit={createGoal} className="enterprise-form">
          <label className="enterprise-field"><span>Titre</span><input value={goalForm.title} onChange={(event) => setGoalForm({ ...goalForm, title: event.target.value })} placeholder="Titre de l’objectif" maxLength={120} required /></label>
          <label className="enterprise-field"><span>Métrique</span><select value={goalForm.metric} onChange={(event) => setGoalForm({ ...goalForm, metric: event.target.value })}>{METRICS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="enterprise-field"><span>Cible</span><input type="number" min="1" step="any" value={goalForm.targetValue} onChange={(event) => setGoalForm({ ...goalForm, targetValue: event.target.value })} placeholder={goalForm.metric === 'revenue' ? 'Cible en centimes' : 'Cible'} required /></label>
          <label className="enterprise-field"><span>Échéance</span><input type="date" value={goalForm.deadline} onChange={(event) => setGoalForm({ ...goalForm, deadline: event.target.value })} /></label>
          <button type="submit" className="primary-button" disabled={savingGoal}><Target size={14} /> Créer</button>
        </form>
        <p className="ai-note">Les objectifs sont synchronisés manuellement. Aucune récompense client n’est créditée automatiquement par cette page.</p>
      </section>
    </div>}

    {tab === 'health' && <div className="enterprise-grid">
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">SANTÉ PLATEFORME</span><h2>Score global</h2></div><span className={`status-tag ${healthTone(health?.platform?.score)}`}>{health?.platform?.grade?.label || '—'}</span></div>
        <strong className="enterprise-score">{health?.platform?.score ?? '—'}<small> / 100</small></strong>
        <p className="ai-note">{health?.platform?.explanation}</p>
        {safeArray(health?.platform?.factors).map((row) => <div key={row.key} className="enterprise-health-row"><small>{HEALTH_FACTORS[row.key] || row.key}</small><Progress value={row.value} /><b style={{ fontSize: 11 }}>{row.value}</b></div>)}
        <div style={{ marginTop: 12 }}>{safeArray(health?.platform?.suggestions).map((row) => <p key={row.factor} style={{ margin: '4px 0', fontSize: 11 }}><ArrowRight size={12} /> {row.text}</p>)}</div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">SANTÉ PAR OBJET</span><h2>Campagnes, récompenses, IA</h2></div></div>
        {safeArray(health?.campaigns).map((row, index) => <div key={`c-${index}`} style={{ marginBottom: 7 }}><div style={{ display: 'flex', justifyContent: 'space-between' }}><small>{row.name}</small><span className={`status-tag ${healthTone(row.score)}`}>{row.score}</span></div><Progress value={row.score} /></div>)}
        {safeArray(health?.rewards).map((row, index) => <div key={`r-${index}`} style={{ marginBottom: 7 }}><div style={{ display: 'flex', justifyContent: 'space-between' }}><small>{row.title}</small><span className={`status-tag ${healthTone(row.score)}`}>{row.score}</span></div><Progress value={row.score} /></div>)}
        {health?.ai && <div style={{ marginTop: 10 }}><div style={{ display: 'flex', justifyContent: 'space-between' }}><b>IA</b><span className={`status-tag ${healthTone(health.ai.score)}`}>{health.ai.score}</span></div><Progress value={health.ai.score} /><p className="ai-note">{health.ai.explanation}</p></div>}
        {!safeArray(health?.campaigns).length && !safeArray(health?.rewards).length && <Empty text="Aucune campagne ou récompense à scorer." />}
      </section>
    </div>}

    {tab === 'monitoring' && <div className="enterprise-grid">
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">OBSERVABILITÉ</span><h2>Alertes et workers</h2></div><span className={`status-tag ${monitoring?.health === 'ok' ? 'good' : 'attention'}`}>{MONITORING_HEALTH[monitoring?.health] || monitoring?.health || '—'}</span></div>
        <div className="enterprise-stat-grid">
          <div><small>Base</small><b>{DATABASE_STATES[monitoring?.database?.state] || monitoring?.database?.state || '—'}</b></div>
          <div><small>Workers arrêtés</small><b>{monitoring?.workers?.down ?? '—'} / {monitoring?.workers?.total ?? '—'}</b></div>
          <div><small>Snapshots frais</small><b>{monitoring?.cache?.fresh ?? 0} / {monitoring?.cache?.snapshots ?? 0}</b></div>
          <div><small>Uptime</small><b>{Math.round(Number(monitoring?.performance?.uptimeSeconds || 0) / 60)} min</b></div>
          <div><small>Mémoire</small><b>{Math.round(Number(monitoring?.performance?.memoryRssBytes || 0) / 1024 / 1024)} Mo</b></div>
        </div>
        {safeArray(monitoring?.alerts).length ? safeArray(monitoring.alerts).map((alert) => <p key={alert.key} className="enterprise-alert-row"><span className={`status-tag ${alert.severity === 'critical' ? 'attention' : 'warning'}`}>{ALERT_LEVELS[alert.severity] || alert.severity}</span> <span>{alert.text}</span></p>) : <p className="ai-note"><ShieldCheck size={13} /> Aucune alerte active.</p>}
        <div className="enterprise-tag-list" style={{ marginTop: 10 }}>{Object.entries(monitoring?.workers?.statuses || {}).map(([key, up]) => <span key={key} className={`status-tag ${up ? 'good' : 'attention'}`} title={key}>{WORKER_LABELS[key] || key}</span>)}</div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">FILES</span><h2>Queue, retry et échecs</h2></div></div>
        <div className="enterprise-stat-grid is-two">
          <div><small>Jobs IA</small><b>{formatNumber(Object.values(monitoring?.queue?.ai?.byStatus || {}).reduce((sum, value) => sum + Number(value), 0))}</b></div>
          <div><small>Workflows</small><b>{formatNumber(Object.values(monitoring?.queue?.workflows?.byStatus || {}).reduce((sum, value) => sum + Number(value), 0))}</b></div>
        </div>
        <p className="eyebrow" style={{ marginTop: 12 }}>ÉCHECS IA</p>
        {safeArray(monitoring?.queue?.ai?.failures).map((row, index) => <p key={index} style={{ margin: '4px 0', fontSize: 11 }}><AlertTriangle size={12} /> {row.moduleKey} · {row.error} <small>{shortDate(row.createdAt)}</small></p>)}
        {!safeArray(monitoring?.queue?.ai?.failures).length && <Empty text="Aucun échec IA sur 24 h." />}
        <p className="eyebrow" style={{ marginTop: 12 }}>ÉCHECS WORKFLOWS</p>
        {safeArray(monitoring?.queue?.workflows?.failures).map((row, index) => <p key={index} style={{ margin: '4px 0', fontSize: 11 }}><AlertTriangle size={12} /> {row.status} · {row.error || 'sans détail'} <small>{shortDate(row.createdAt)}</small></p>)}
        {!safeArray(monitoring?.queue?.workflows?.failures).length && <Empty text="Aucun échec de workflow sur 24 h." />}
      </section>
    </div>}

    {tab === 'monitoring' && <section className="panel">
      <div className="panel-heading"><div><span className="eyebrow">AUDIT & ÉVÉNEMENTS</span><h2>Timeline récente</h2></div><span className="panel-meta">{safeArray(monitoring?.audit?.recent).length} entrées</span></div>
      <div className="table-scroll"><table><thead><tr><th>ACTION</th><th>CIBLE</th><th>ACTEUR</th><th>PORTÉE</th><th>DATE</th></tr></thead><tbody>{safeArray(monitoring?.audit?.recent).map((row, index) => <tr key={index}><td>{row.action}</td><td>{row.entityType} · {row.entityId}</td><td>{row.actorType}</td><td>{row.scope}</td><td>{shortDate(row.createdAt)}</td></tr>)}{!safeArray(monitoring?.audit?.recent).length && <tr><td colSpan={5}><Empty /></td></tr>}</tbody></table></div>
    </section>}

    {tab === 'customer' && <>
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">CUSTOMER 360</span><h2>Rechercher un client</h2></div><Users size={18} /></div>
        <form onSubmit={loadCustomer} className="enterprise-inline-form">
          <input value={customerId} onChange={(event) => setCustomerId(event.target.value)} placeholder="Identifiant utilisateur Mongo (_id)" aria-label="Identifiant utilisateur" />
          <button type="submit" className="primary-button" disabled={customerLoading || !customerId.trim()}><Search size={14} /> {customerLoading ? 'Chargement…' : 'Ouvrir'}</button>
        </form>
        <p className="ai-note">Accès super-admin uniquement. La fiche contient des données personnelles.</p>
      </section>
      {customer && <>
        <div className="metrics-grid">
          <Metric label="Client" value={customer.user?.name || '—'} note={customer.user?.email || ''} />
          <Metric label="LTV" value={formatMoneyMinor(customer.summary?.lifetimeValueMinor)} note={`${formatNumber(customer.summary?.orders)} commandes`} />
          <Metric label="Engagement" value={`${customer.summary?.engagementScore ?? 0}/100`} note={`Segment ${customer.summary?.segment || '—'}`} />
          <Metric label="Risque de départ" value={formatPercent(customer.summary?.churnProbability)} note={customer.summary?.lastOrderAt ? `Dernière commande ${shortDate(customer.summary.lastOrderAt)}` : 'Aucune commande'} />
          <Metric label="Panier moyen" value={formatMoneyMinor(customer.summary?.averageBasketMinor)} note={`${formatNumber(customer.summary?.paidOrders)} payées`} />
          <Metric label="Récompenses" value={formatNumber(customer.summary?.rewardsUsed)} note={`Solde ${formatNumber(customer.summary?.rewardsBalance)} points`} />
          <Metric label="Badges" value={formatNumber(customer.summary?.badges)} note={`${formatNumber(customer.summary?.missions)} missions`} />
          <Metric label="Support" value={formatNumber(customer.summary?.openTickets)} note={`${formatNumber(customer.summary?.feedbackCount)} feedbacks`} />
        </div>
        <div className="enterprise-grid">
          <section className="panel">
            <div className="panel-heading"><div><span className="eyebrow">HISTORIQUE</span><h2>Timeline complète</h2></div><span className="panel-meta">{safeArray(customer.timeline).length}</span></div>
            <div className="table-scroll"><table><thead><tr><th>TYPE</th><th>ÉVÉNEMENT</th><th>MONTANT</th><th>DATE</th></tr></thead><tbody>{safeArray(customer.timeline).slice(0, 60).map((row, index) => <tr key={index}><td>{row.type}</td><td>{row.title}</td><td>{row.amountMinor ? formatMoneyMinor(row.amountMinor) : row.points ? `${row.points} pts` : '—'}</td><td>{shortDate(row.at)}</td></tr>)}</tbody></table></div>
          </section>
          <section className="panel">
            <div className="panel-heading"><div><span className="eyebrow">SUGGESTIONS</span><h2>Recommandations IA</h2></div></div>
            {safeArray(customer.suggestions).map((row) => <div key={row.key} style={{ marginBottom: 9 }}><b>{row.title}</b><p className="ai-note" style={{ margin: '3px 0' }}>{row.body}</p><small>Action proposée : {row.action} · confirmation humaine requise.</small></div>)}
            <p className="eyebrow" style={{ marginTop: 12 }}>PRÉVISIONS</p>
            <p style={{ fontSize: 11 }}>Dépense 90 jours : <b>{formatMoneyMinor(customer.forecasts?.spendNext90DaysMinor)}</b> · confiance {formatPercent(Number(customer.forecasts?.confidence || 0) * 100, 0)}</p>
            <p style={{ fontSize: 11 }}>Score santé : <b>{customer.scores?.health ?? '—'}/100</b></p>
            <p className="ai-note">{customer.privacy}</p>
          </section>
        </div>
      </>}
    </>}
  </div>
}
