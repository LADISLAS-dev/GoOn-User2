import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, Copy, KeyRound, Layers, Plus, RefreshCw, RotateCcw, ShieldCheck, Webhook,
} from 'lucide-react'
import { apiRequest } from './api'
import { applicationTone, deliveryTone } from './integrationFormat.js'

const TABS = [
  { id: 'overview', label: 'Vue d’ensemble' },
  { id: 'applications', label: 'Applications' },
  { id: 'webhooks', label: 'Webhooks' },
  { id: 'connectors', label: 'Connecteurs' },
  { id: 'logs', label: 'Journaux' },
]

function dateLabel(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function Metric({ label, value, note }) {
  return <article className="metric-card"><span className="metric-label">{label}</span><strong className="metric-value">{value ?? '—'}</strong><span className="metric-note">{note}</span></article>
}

function ErrorBanner({ message, onRetry }) {
  if (!message) return null
  return <div className="error-banner" role="alert"><AlertTriangle size={15} /><span>{message}</span>{onRetry && <button type="button" onClick={onRetry}>Réessayer</button>}</div>
}

function Empty({ title, text }) {
  return <div className="empty-state"><span className="empty-mark"><Layers size={16} /></span><b>{title}</b><p>{text}</p></div>
}

export default function IntegrationsPanel({ tokenUser }) {
  const [tab, setTab] = useState('overview')
  const [data, setData] = useState({ overview: null, applications: [], catalog: null, webhooks: [], deliveries: [], connectors: null, errors: null, logs: [] })
  const [selectedAppId, setSelectedAppId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState('')
  const [appForm, setAppForm] = useState({ name: '', companyId: '', website: '', scopes: ['companies:read', 'customers:read', 'orders:read'], rateLimitPerMinute: 60, monthlyQuota: 100000 })
  const [keyForm, setKeyForm] = useState({ name: 'Production', expiresAt: '', scopes: [] })
  const [webhookForm, setWebhookForm] = useState({ url: '', events: ['order.created', 'order.paid'], description: '' })

  const selectedApp = useMemo(
    () => data.applications.find((app) => String(app._id) === String(selectedAppId)) || null,
    [data.applications, selectedAppId],
  )

  async function load() {
    setLoading(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const [overview, applications, catalog, webhooks, deliveries, connectors, errors, logs] = await Promise.all([
        apiRequest('/integrations/admin/overview', { token }),
        apiRequest('/integrations/admin/applications', { token }),
        apiRequest('/integrations/catalog', { token }),
        apiRequest('/integrations/admin/webhooks', { token }),
        apiRequest('/integrations/admin/deliveries?limit=100', { token }),
        apiRequest('/integrations/admin/connectors', { token }),
        apiRequest('/integrations/admin/errors?limit=50', { token }),
        apiRequest('/integrations/admin/logs?limit=100', { token }),
      ])
      const apps = Array.isArray(applications?.data) ? applications.data : []
      setData({
        overview: overview?.data || null,
        applications: apps,
        catalog: catalog?.data || null,
        webhooks: Array.isArray(webhooks?.data) ? webhooks.data : [],
        deliveries: Array.isArray(deliveries?.data) ? deliveries.data : [],
        connectors: connectors?.data || null,
        errors: errors?.data || null,
        logs: Array.isArray(logs?.data) ? logs.data : [],
      })
      setSelectedAppId((current) => apps.some((app) => String(app._id) === String(current)) ? current : String(apps[0]?._id || ''))
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [tokenUser])

  useEffect(() => {
    if (!selectedAppId) return undefined
    let active = true
    tokenUser.getIdToken()
      .then((token) => apiRequest(`/integrations/admin/applications/${selectedAppId}`, { token }))
      .then((result) => {
        if (!active) return
        const detail = result?.data || {}
        setData((current) => ({
          ...current,
          applications: current.applications.map((app) => String(app._id) === String(selectedAppId)
            ? { ...app, keys: detail.keys || [], webhooks: detail.webhooks || app.webhooks }
            : app),
        }))
      })
      .catch(() => {})
    return () => { active = false }
  }, [selectedAppId, tokenUser])

  async function action(label, callback, successMessage) {
    setBusy(label)
    setError('')
    setNotice('')
    setSecret('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await callback(token)
      if (successMessage) setNotice(successMessage)
      return result
    } catch (actionError) {
      setError(actionError.message)
      return null
    } finally {
      setBusy('')
    }
  }

  async function createApplication(event) {
    event.preventDefault()
    const result = await action('app', (token) => apiRequest('/integrations/admin/applications', {
      token,
      method: 'POST',
      body: { ...appForm, rateLimitPerMinute: Number(appForm.rateLimitPerMinute), monthlyQuota: Number(appForm.monthlyQuota) },
    }), 'Application créée.')
    if (!result) return
    setAppForm({ name: '', companyId: '', website: '', scopes: ['companies:read', 'customers:read', 'orders:read'], rateLimitPerMinute: 60, monthlyQuota: 100000 })
    await load()
    setSelectedAppId(String(result.data?._id || ''))
  }

  async function createKey(event) {
    event.preventDefault()
    if (!selectedApp) return
    const result = await action('key', (token) => apiRequest(`/integrations/admin/applications/${selectedApp._id}/keys`, {
      token,
      method: 'POST',
      body: { name: keyForm.name, expiresAt: keyForm.expiresAt || null, scopes: keyForm.scopes.length ? keyForm.scopes : selectedApp.scopes },
    }), 'Clé créée. Copiez-la maintenant.')
    if (!result) return
    setSecret(result.data?.rawKey || '')
    await load()
  }

  async function rotateKey(keyId) {
    if (!selectedApp) return
    const result = await action(`rotate:${keyId}`, (token) => apiRequest(`/integrations/admin/applications/${selectedApp._id}/keys/${keyId}/rotate`, { token, method: 'POST' }), 'Clé renouvelée. L’ancienne clé est révoquée.')
    if (result) setSecret(result.data?.rawKey || '')
    await load()
  }

  async function revokeKey(keyId) {
    if (!selectedApp) return
    await action(`revoke:${keyId}`, (token) => apiRequest(`/integrations/admin/applications/${selectedApp._id}/keys/${keyId}/revoke`, { token, method: 'POST' }), 'Clé révoquée.')
    await load()
  }

  async function createWebhook(event) {
    event.preventDefault()
    if (!selectedApp) return
    const result = await action('webhook', (token) => apiRequest(`/integrations/admin/applications/${selectedApp._id}/webhooks`, {
      token,
      method: 'POST',
      body: webhookForm,
    }), 'Webhook créé. Copiez le secret maintenant.')
    if (!result) return
    setSecret(result.data?.secret || '')
    setWebhookForm({ url: '', events: ['order.created', 'order.paid'], description: '' })
    await load()
  }

  async function rotateWebhook(webhookId) {
    const result = await action(`webhook-rotate:${webhookId}`, (token) => apiRequest(`/integrations/admin/webhooks/${webhookId}/rotate`, { token, method: 'POST' }), 'Secret du webhook renouvelé.')
    if (result) setSecret(result.data?.secret || '')
    await load()
  }

  async function replayDelivery(deliveryId) {
    await action(`replay:${deliveryId}`, (token) => apiRequest(`/integrations/admin/deliveries/${deliveryId}/replay`, { token, method: 'POST' }), 'Livraison rejouée.')
    await load()
  }

  async function toggleWebhookStatus(webhook) {
    await action(`webhook-status:${webhook._id}`, (token) => apiRequest(`/integrations/admin/webhooks/${webhook._id}`, {
      token,
      method: 'PATCH',
      body: { status: webhook.status === 'active' ? 'paused' : 'active' },
    }), webhook.status === 'active' ? 'Webhook mis en pause.' : 'Webhook réactivé.')
    await load()
  }

  function toggleScope(key, scopes, setter) {
    setter(scopes.includes(key) ? scopes.filter((value) => value !== key) : [...scopes, key])
  }

  const appDeliveries = data.deliveries.filter((row) => !selectedApp || String(row.applicationId) === String(selectedApp._id))
  const appWebhooks = data.webhooks.filter((row) => !selectedApp || String(row.applicationId) === String(selectedApp._id))

  return <>
    <div className="page-heading">
      <div><div className="eyebrow">ECOSYSTEM OPERATIONS</div><h1>Integrations</h1><p>Applications, clés API, webhooks, connecteurs et erreurs.</p></div>
      <button className="secondary-button" onClick={load} disabled={loading || Boolean(busy)}><RefreshCw size={15} /> Actualiser</button>
    </div>
    {error && <ErrorBanner message={error} onRetry={load} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    {secret && <div className="success-notice" role="status"><b>Secret à copier maintenant :</b> <code>{secret}</code> <button type="button" className="secondary-button" onClick={() => navigator.clipboard?.writeText(secret)}><Copy size={13} /> Copier</button></div>}

    <div className="module-tabs" role="tablist" aria-label="Sections Intégrations">
      {TABS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>{item.label}</button>)}
    </div>

    {loading ? <div className="loading-line" role="status"><span className="spinner" /> Chargement des intégrations…</div> : <>
      {tab === 'overview' && <>
        <div className="metrics-grid">
          <Metric label="Applications" value={data.overview?.applications || 0} note="Applications développeur" />
          <Metric label="Clés actives" value={data.overview?.activeKeys || 0} note="Clés API utilisables" />
          <Metric label="Requêtes API" value={data.overview?.api?.requests || 0} note={`${data.overview?.api?.errorRate || 0}% d’erreurs`} />
          <Metric label="Webhooks livrés" value={data.overview?.webhooks?.delivered || 0} note={`${data.overview?.webhooks?.dead || 0} en échec définitif`} />
        </div>
        <div className="overview-grid integration-overview">
          <section className="panel"><div className="panel-heading"><div><span className="eyebrow">API</span><h2>Latence et erreurs</h2></div><ShieldCheck size={18} /></div>
            <div className="support-stat-row"><span>Latence moyenne</span><b>{data.overview?.api?.averageLatencyMs || 0} ms</b></div>
            <div className="support-stat-row"><span>Tentatives webhook</span><b>{data.overview?.webhooks?.attempts || 0}</b></div>
            <div className="support-stat-row"><span>Latence webhook</span><b>{data.overview?.webhooks?.averageDurationMs || 0} ms</b></div>
            <div className="urgent-strip"><AlertTriangle size={15} /><span>Livraisons mortes</span><b>{data.overview?.webhooks?.dead || 0}</b></div>
          </section>
          <section className="panel"><div className="panel-heading"><div><span className="eyebrow">MESSAGES</span><h2>E-mail et SMS</h2></div><Webhook size={18} /></div>
            {(data.overview?.messages || []).length ? <div className="distribution-list">{data.overview.messages.map((row) => <div className="distribution-row" key={`${row.channel}-${row.provider}-${row.status}`}><span className="distribution-name">{row.channel} · {row.provider}</span><b>{row.status}</b><span>{row.total}</span></div>)}</div> : <Empty title="Aucun message" text="Les envois e-mail et SMS apparaîtront ici." />}
          </section>
        </div>
        {data.errors && (data.errors.webhooks?.length || data.errors.api?.length) > 0 && <section className="panel"><div className="panel-heading"><div><span className="eyebrow">ERREURS RÉCENTES</span><h2>À examiner</h2></div></div>
          <div className="table-scroll"><table><thead><tr><th>TYPE</th><th>CIBLE</th><th>STATUT</th><th>ERREUR</th><th>DATE</th></tr></thead><tbody>
            {data.errors.webhooks.map((row) => <tr key={row._id}><td>Webhook</td><td>{row.eventType}</td><td><span className="status-tag bad">{row.status}</span></td><td>{row.lastError || `HTTP ${row.responseStatus || '—'}`}</td><td>{dateLabel(row.updatedAt)}</td></tr>)}
            {data.errors.api.map((row) => <tr key={row._id}><td>API</td><td>{row.method} {row.path}</td><td><span className="status-tag bad">{row.status}</span></td><td>{row.errorCode || 'Erreur API'}</td><td>{dateLabel(row.createdAt)}</td></tr>)}
          </tbody></table></div>
        </section>}
      </>}

      {tab === 'applications' && <>
        <form className="catalog-type-editor" onSubmit={createApplication}>
          <div className="catalog-editor-heading"><b>Nouvelle application développeur</b><span className="panel-meta">Clé liée à une seule entreprise</span></div>
          <div className="catalog-type-fields">
            <label>Nom<input required minLength="2" maxLength="80" value={appForm.name} onChange={(event) => setAppForm({ ...appForm, name: event.target.value })} /></label>
            <label>Identifiant entreprise<input required value={appForm.companyId} onChange={(event) => setAppForm({ ...appForm, companyId: event.target.value })} placeholder="ObjectId MongoDB" /></label>
            <label>Site web<input type="url" value={appForm.website} onChange={(event) => setAppForm({ ...appForm, website: event.target.value })} placeholder="https://exemple.com" /></label>
            <label>Quota mensuel<input type="number" min="100" value={appForm.monthlyQuota} onChange={(event) => setAppForm({ ...appForm, monthlyQuota: event.target.value })} /></label>
          </div>
          <div className="catalog-type-fields integration-scopes"><span className="eyebrow">SCOPES</span>{Object.entries(data.catalog?.scopes || {}).map(([key, label]) => <label key={key} className="scope-check"><input type="checkbox" checked={appForm.scopes.includes(key)} onChange={() => toggleScope(key, appForm.scopes, (scopes) => setAppForm({ ...appForm, scopes }))} /> <span>{key}</span><small>{label}</small></label>)}</div>
          <div className="catalog-editor-actions"><span /><button className="primary-button" disabled={Boolean(busy)}><Plus size={15} /> {busy === 'app' ? 'Création…' : 'Créer l’application'}</button></div>
        </form>
        <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{data.applications.length}</strong> applications</div></div>
          <div className="table-scroll"><table><thead><tr><th>APPLICATION</th><th>ENTREPRISE</th><th>ENVIRONNEMENT</th><th>CLÉS</th><th>WEBHOOKS</th><th>STATUT</th></tr></thead><tbody>
            {data.applications.map((app) => <tr key={app._id} onClick={() => setSelectedAppId(String(app._id))} className={String(app._id) === String(selectedAppId) ? 'selected-row' : ''}><td><div className="module-primary-cell"><b>{app.name}</b><small>{app.slug}</small></div></td><td>{String(app.companyId).slice(-8)}</td><td>{app.environment}</td><td>{app.keyCount}</td><td>{app.webhookCount}</td><td><span className={`status-tag ${applicationTone(app.status)}`}>{app.status}</span></td></tr>)}
            {!data.applications.length && <tr><td colSpan="6"><Empty title="Aucune application" text="Créez une application pour générer une clé API." /></td></tr>}
          </tbody></table></div>
        </section>
        {selectedApp && <section className="panel"><div className="panel-heading"><div><span className="eyebrow">CLÉS API</span><h2>{selectedApp.name}</h2></div><KeyRound size={18} /></div>
          <form className="catalog-type-fields" onSubmit={createKey}><label>Nom de la clé<input value={keyForm.name} onChange={(event) => setKeyForm({ ...keyForm, name: event.target.value })} /></label><label>Expiration<input type="datetime-local" value={keyForm.expiresAt} onChange={(event) => setKeyForm({ ...keyForm, expiresAt: event.target.value })} /></label><button className="primary-button" disabled={Boolean(busy)}><Plus size={15} /> Créer une clé</button></form>
          <div className="table-scroll"><table><thead><tr><th>NOM</th><th>PRÉFIXE</th><th>SCOPES</th><th>EXPIRE</th><th>DERNIER USAGE</th><th>STATUT</th><th>ACTION</th></tr></thead><tbody>
            {(data.applications.find((app) => String(app._id) === String(selectedApp._id))?.keys || []).map((key) => <tr key={key._id}><td>{key.name}</td><td><code>{key.prefix}…{key.last4}</code></td><td>{key.scopes?.length || 0}</td><td>{dateLabel(key.expiresAt)}</td><td>{dateLabel(key.lastUsedAt)}</td><td><span className={`status-tag ${key.status === 'active' ? 'good' : 'bad'}`}>{key.status}</span></td><td>{key.status === 'active' && <><button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={() => rotateKey(key._id)}><RefreshCw size={13} /> Rotation</button> <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={() => revokeKey(key._id)}>Révoquer</button></>}</td></tr>)}
          </tbody></table></div>
        </section>}
      </>}

      {tab === 'webhooks' && <>
        <form className="catalog-type-editor" onSubmit={createWebhook}>
          <div className="catalog-editor-heading"><b>Nouveau webhook</b><span className="panel-meta">{selectedApp ? selectedApp.name : 'Sélectionnez une application'}</span></div>
          <div className="catalog-type-fields"><label>URL HTTPS<input required type="url" value={webhookForm.url} onChange={(event) => setWebhookForm({ ...webhookForm, url: event.target.value })} placeholder="https://exemple.com/webhooks/goon" /></label><label>Description<input value={webhookForm.description} onChange={(event) => setWebhookForm({ ...webhookForm, description: event.target.value })} /></label></div>
          <div className="catalog-type-fields integration-scopes"><span className="eyebrow">ÉVÉNEMENTS</span>{(data.catalog?.events || []).map((event) => <label key={event} className="scope-check"><input type="checkbox" checked={webhookForm.events.includes(event)} onChange={() => toggleScope(event, webhookForm.events, (events) => setWebhookForm({ ...webhookForm, events }))} /> <span>{event}</span></label>)}</div>
          <div className="catalog-editor-actions"><span /><button className="primary-button" disabled={Boolean(busy) || !selectedApp}><Webhook size={15} /> Créer le webhook</button></div>
        </form>
        <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{appWebhooks.length}</strong> webhooks</div></div>
          <div className="table-scroll"><table><thead><tr><th>URL</th><th>ÉVÉNEMENTS</th><th>STATUT</th><th>DERNIER ENVOI</th><th>ÉCHECS</th><th>ACTIONS</th></tr></thead><tbody>
            {appWebhooks.map((row) => <tr key={row._id}><td><code>{row.url}</code></td><td>{row.events?.length || 0}</td><td><span className={`status-tag ${row.status === 'active' ? 'good' : 'bad'}`}>{row.status}</span></td><td>{dateLabel(row.lastDeliveryAt)}</td><td>{row.failureCount || 0}</td><td><button className="secondary-button" disabled={Boolean(busy)} onClick={() => toggleWebhookStatus(row)}>{row.status === 'active' ? 'Pause' : 'Activer'}</button> <button className="secondary-button" disabled={Boolean(busy)} onClick={() => rotateWebhook(row._id)}>Rotation secret</button></td></tr>)}
            {!appWebhooks.length && <tr><td colSpan="6"><Empty title="Aucun webhook" text="Ajoutez une URL pour recevoir les événements." /></td></tr>}
          </tbody></table></div>
        </section>
        <section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">HISTORIQUE</span><h2>Livraisons</h2></div><span className="panel-meta">{appDeliveries.length} récentes</span></div>
          <div className="table-scroll"><table><thead><tr><th>ÉVÉNEMENT</th><th>STATUT</th><th>TENTATIVES</th><th>HTTP</th><th>DURÉE</th><th>DATE</th><th>ACTION</th></tr></thead><tbody>
            {appDeliveries.map((row) => <tr key={row._id}><td>{row.eventType}</td><td><span className={`status-tag ${deliveryTone(row.status)}`}>{row.status}</span></td><td>{row.attempts}/{row.maxAttempts}</td><td>{row.responseStatus || '—'}</td><td>{row.durationMs || 0} ms</td><td>{dateLabel(row.createdAt)}</td><td><button className="secondary-button" disabled={Boolean(busy)} onClick={() => replayDelivery(row._id)}><RotateCcw size={13} /> Rejouer</button></td></tr>)}
            {!appDeliveries.length && <tr><td colSpan="7"><Empty title="Aucune livraison" text="Les tentatives de webhook apparaîtront ici." /></td></tr>}
          </tbody></table></div>
        </section>
      </>}

      {tab === 'connectors' && <>
        <div className="metrics-grid">
          {(data.catalog?.connectors || []).reduce((acc, connector) => {
            const existing = acc.find((row) => row.category === connector.category)
            if (existing) existing.total += 1
            else acc.push({ category: connector.category, total: 1 })
            return acc
          }, []).map((row) => <Metric key={row.category} label={row.category.toUpperCase()} value={row.total} note="Connecteurs disponibles" />)}
          <Metric label="Installations" value={data.connectors?.installations?.length || 0} note="Toutes entreprises" />
        </div>
        <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{data.connectors?.installations?.length || 0}</strong> installations</div></div>
          <div className="table-scroll"><table><thead><tr><th>CONNECTEUR</th><th>CATÉGORIE</th><th>ENTREPRISE</th><th>VERSION</th><th>STATUT</th><th>DERNIER TEST</th><th>DERNIÈRE SYNC</th></tr></thead><tbody>
            {(data.connectors?.installations || []).map((row) => <tr key={row._id}><td>{row.connectorKey}</td><td>{row.category}</td><td>{String(row.companyId).slice(-8)}</td><td>{row.version}</td><td><span className={`status-tag ${row.enabled ? 'good' : 'bad'}`}>{row.status}</span></td><td>{dateLabel(row.lastTestAt)}</td><td>{dateLabel(row.lastSyncAt)}</td></tr>)}
            {!(data.connectors?.installations || []).length && <tr><td colSpan="7"><Empty title="Aucun connecteur installé" text="Les commerçants peuvent installer un connecteur depuis leur espace." /></td></tr>}
          </tbody></table></div>
        </section>
        <section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">SYNCHRONISATIONS</span><h2>Dernières exécutions</h2></div></div>
          <div className="table-scroll"><table><thead><tr><th>CONNECTEUR</th><th>CATÉGORIE</th><th>STATUT</th><th>LUS</th><th>ÉCRITS</th><th>CONFLITS</th><th>DATE</th></tr></thead><tbody>
            {(data.connectors?.syncs || []).map((row) => <tr key={row._id}><td>{row.connectorKey}</td><td>{row.category}</td><td><span className={`status-tag ${row.status === 'success' ? 'good' : row.status === 'failed' ? 'bad' : ''}`}>{row.status}</span></td><td>{row.itemsRead}</td><td>{row.itemsWritten}</td><td>{row.conflicts}</td><td>{dateLabel(row.createdAt)}</td></tr>)}
          </tbody></table></div>
        </section>
      </>}

      {tab === 'logs' && <section className="panel table-panel"><div className="table-toolbar"><div className="table-count"><strong>{data.logs.length}</strong> journaux</div></div>
        <div className="table-scroll"><table><thead><tr><th>NIVEAU</th><th>ACTION</th><th>MESSAGE</th><th>APPLICATION</th><th>DATE</th></tr></thead><tbody>
          {data.logs.map((row) => <tr key={row._id}><td><span className={`status-tag ${row.level === 'error' ? 'bad' : 'good'}`}>{row.level}</span></td><td>{row.action}</td><td>{row.message || '—'}</td><td>{row.applicationId ? String(row.applicationId).slice(-8) : '—'}</td><td>{dateLabel(row.createdAt)}</td></tr>)}
          {!data.logs.length && <tr><td colSpan="5"><Empty title="Aucun journal" text="Les actions d’intégration seront tracées ici." /></td></tr>}
        </tbody></table></div>
      </section>}
    </>}
  </>
}
