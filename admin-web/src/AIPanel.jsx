import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, Check, Clock3, RefreshCw, Sparkles, TrendingUp, Users } from 'lucide-react'
import { apiRequest } from './api'
import { formatDuration, formatPercent, jobTone, moduleLabel, summarizeModules } from './aiFormat'

function ErrorBanner({ message, onRetry }) {
  if (!message) return null
  return <div className="error-banner" role="alert"><AlertTriangle size={15} /><span>{message}</span>{onRetry && <button type="button" onClick={onRetry}>Réessayer</button>}</div>
}

function LoadingLine({ label = 'Chargement du moteur IA…' }) {
  return <div className="loading-line" role="status"><span className="spinner" /> {label}</div>
}

function EmptyState({ title, text }) {
  return <div className="empty-state"><span className="empty-mark"><Sparkles size={16} /></span><b>{title}</b><p>{text}</p></div>
}

function Metric({ label, value, note }) {
  return <article className="metric-card ai-metric"><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-note">{note}</span></article>
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export default function AIPanel({ tokenUser }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState('')
  const [recomputing, setRecomputing] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/ai/admin/dashboard', { token })
      setData(result?.data || null)
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    return undefined
  }, [tokenUser])

  async function toggleModule(module) {
    const nextEnabled = module.enabled === false
    if (!nextEnabled && !window.confirm(`Désactiver « ${module.label} » ? Les autres modules continuent de fonctionner.`)) return
    setSaving(module.key)
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest(`/ai/admin/modules/${encodeURIComponent(module.key)}`, {
        token,
        method: 'PATCH',
        body: { enabled: nextEnabled },
      })
      setNotice(`${module.label} ${nextEnabled ? 'activé' : 'désactivé'}.`)
      await load()
    } catch (toggleError) {
      setError(toggleError.message)
    } finally {
      setSaving('')
    }
  }

  async function recompute() {
    if (recomputing) return
    setRecomputing(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest('/ai/admin/recompute', { token, method: 'POST', body: {} })
      setNotice('Cache IA recalculé. Les prochains appels utiliseront des données fraîches.')
      await load()
    } catch (recomputeError) {
      setError(recomputeError.message)
    } finally {
      setRecomputing(false)
    }
  }

  if (loading && !data) return <LoadingLine />
  if (!data) return <ErrorBanner message={error || 'Impossible de charger le tableau de bord IA.'} onRetry={load} />

  const metrics = data.metrics || {}
  const modules = Array.isArray(data.modules) ? data.modules : []
  const moduleSummary = summarizeModules(modules)
  const jobs = Array.isArray(data.recentJobs) ? data.recentJobs : []
  const history = Array.isArray(data.recentHistory) ? data.recentHistory : []

  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">INTELLIGENCE</div>
        <h1>AI Intelligence</h1>
        <p>Supervisez les recommandations, les prévisions et les modules IA. Chaque module peut être désactivé sans bloquer GoOn.</p>
      </div>
      <div className="page-heading-actions">
        <button type="button" className="secondary-button" onClick={load} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
        <button type="button" className="primary-button" onClick={recompute} disabled={recomputing}><Sparkles size={15} /> {recomputing ? 'Recalcul…' : 'Recalculer le cache'}</button>
      </div>
    </div>

    {error && <ErrorBanner message={error} onRetry={load} />}
    {notice && <div className="success-notice" role="status"><Check size={14} /> {notice}</div>}

    <div className="metrics-grid ai-kpi-grid">
      <Metric label="Recommandations" value={Number(metrics.recommendations || 0).toLocaleString('fr-FR')} note="Toutes les recommandations enregistrées" />
      <Metric label="Précision estimée" value={formatPercent(metrics.estimatedAccuracy)} note="Acceptées / (acceptées + masquées)" />
      <Metric label="Taux d’acceptation" value={formatPercent(metrics.acceptanceRate)} note="Recommandations acceptées" />
      <Metric label="Taux de clic" value={formatPercent(metrics.clickRate)} note="Recommandations ouvertes" />
      <Metric label="Utilisation" value={Number(metrics.usage || 0).toLocaleString('fr-FR')} note="Volume total calculé" />
      <Metric label="Impact" value={Number(metrics.impact || 0).toLocaleString('fr-FR')} note="Recommandations acceptées" />
      <Metric label="Coût" value={Number(metrics.cost || 0).toLocaleString('fr-FR')} note="Moteur local, aucun appel payant" />
      <Metric label="Erreurs" value={Number(metrics.errors || 0).toLocaleString('fr-FR')} note="Jobs IA en échec" />
      <Metric label="Temps moyen" value={formatDuration(metrics.averageDurationMs)} note="Calcul d’un module" />
    </div>

    <section className="panel ai-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">MODULES</div><h2>Activer ou désactiver un module</h2></div>
        <span className="panel-meta">{moduleSummary.enabled} actif{moduleSummary.enabled > 1 ? 's' : ''} sur {moduleSummary.total}</span>
      </div>
      {modules.length ? <div className="ai-module-list">
        {modules.map((module) => {
          const enabled = module.enabled !== false
          return <div className="ai-module-row" key={module.key}>
            <span className={`ai-module-icon ${enabled ? 'on' : ''}`} aria-hidden="true">{enabled ? <Check size={15} /> : <Clock3 size={15} />}</span>
            <span className="ai-module-copy"><b>{module.label || moduleLabel(module.key, modules)}</b><small>{module.description || module.key}</small></span>
            <span className={`status-tag ${enabled ? 'good' : ''}`}>{enabled ? 'Actif' : 'Inactif'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={`${enabled ? 'Désactiver' : 'Activer'} ${module.label || module.key}`}
              className={`ai-switch ${enabled ? 'on' : ''}`}
              disabled={saving === module.key}
              onClick={() => toggleModule(module)}
            >
              <span />
            </button>
          </div>
        })}
      </div> : <EmptyState title="Aucun module" text="Les modules IA apparaissent après l’initialisation du moteur." />}
      <p className="ai-note">{data.costNote || 'Le moteur est déterministe et local.'} Les modules en échec sont isolés : les autres continuent de fonctionner.</p>
    </section>

    <section className="panel ai-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">EXÉCUTION</div><h2>Derniers jobs IA</h2></div>
        <span className="panel-meta"><Activity size={13} /> {jobs.length} job{jobs.length > 1 ? 's' : ''} récent{jobs.length > 1 ? 's' : ''}</span>
      </div>
      {jobs.length ? <div className="table-scroll"><table>
        <thead><tr><th>JOB</th><th>MODULE</th><th>STATUT</th><th>DURÉE</th><th>ERREUR</th><th>DATE</th></tr></thead>
        <tbody>{jobs.map((job) => <tr key={job._id || `${job.jobKey}-${job.createdAt}`}>
          <td><div className="ai-cell"><b>{job.jobKey || '—'}</b><small>{job.status === 'failed' ? 'À vérifier' : 'Exécution'}</small></div></td>
          <td>{moduleLabel(job.moduleKey, modules)}</td>
          <td><span className={`status-tag ${jobTone(job.status)}`}>{job.status || '—'}</span></td>
          <td>{formatDuration(job.durationMs)}</td>
          <td><span className="ai-truncate" title={job.error || ''}>{job.error || '—'}</span></td>
          <td>{formatDate(job.createdAt)}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title="Aucun job" text="Les calculs apparaissent ici après le premier appel à un module IA." />}
    </section>

    <section className="panel ai-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">HISTORIQUE</div><h2>Décisions et événements récents</h2></div>
        <span className="panel-meta"><TrendingUp size={13} /> {history.length} entrée{history.length > 1 ? 's' : ''}</span>
      </div>
      {history.length ? <div className="table-scroll"><table>
        <thead><tr><th>ACTION</th><th>MODULE</th><th>ACTEUR</th><th>RÉSULTAT</th><th>DURÉE</th><th>DATE</th></tr></thead>
        <tbody>{history.map((row) => <tr key={row._id || `${row.action}-${row.createdAt}`}>
          <td><div className="ai-cell"><b>{row.action || '—'}</b><small>{row.actorType || 'system'}</small></div></td>
          <td>{moduleLabel(row.moduleKey, modules)}</td>
          <td>{row.actorType === 'admin' ? 'Admin' : row.actorType === 'merchant' ? 'Commerçant' : row.actorType === 'user' ? 'Utilisateur' : 'Système'}</td>
          <td><span className="ai-truncate" title={row.outputSummary || ''}>{row.outputSummary || '—'}</span></td>
          <td>{formatDuration(row.durationMs)}</td>
          <td>{formatDate(row.createdAt)}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title="Aucun historique" text="Les décisions importantes du moteur IA seront journalisées ici." />}
    </section>

    <section className="panel ai-panel ai-engine-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">MOTEUR</div><h2>État du calcul</h2></div>
        <span className="panel-meta"><Users size={13} /> {Number(metrics.historyCount || 0).toLocaleString('fr-FR')} événements</span>
      </div>
      <div className="ai-engine-grid">
        <div><span>Exécutions</span><b>{Number(data.engine?.runs || 0).toLocaleString('fr-FR')}</b></div>
        <div><span>Cache</span><b>{Number(data.engine?.cacheHits || 0).toLocaleString('fr-FR')} hits</b></div>
        <div><span>Erreurs</span><b>{Number(data.engine?.errors || 0).toLocaleString('fr-FR')}</b></div>
        <div><span>Jobs terminés</span><b>{Number(metrics.completedJobs || 0).toLocaleString('fr-FR')}</b></div>
      </div>
    </section>
  </>
}
