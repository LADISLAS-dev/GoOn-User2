import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, ArrowRight, BarChart3, Check, Copy, Download, FileJson, FileSpreadsheet,
  HelpCircle, Mail, Megaphone, MessageSquare, RefreshCw, Send, Share2, Sparkles,
  Upload, Users, Wallet, XCircle,
} from 'lucide-react'
import { API_BASE, apiRequest, tokenFor } from '../api'
import { money, number } from '../format'
import { Badge, EmptyState, ErrorBanner, Field, LoadingLine, PageHeading, Panel, ProgressBar, StatCard, Toolbar } from '../components/ui'
import {
  automationTypeLabel, canSendAutomation, channelLabel, exportFilename, formatChange,
  formatDate, formatPercent, progressPercent, shareLink, sortedAutomations, statusLabel, statusTone,
} from '../growthFormat'

const TABS = [
  { key: 'overview', label: 'Vue d’ensemble', icon: BarChart3 },
  { key: 'marketing', label: 'Marketing', icon: Megaphone },
  { key: 'data', label: 'Import / Export', icon: FileSpreadsheet },
  { key: 'referrals', label: 'Parrainage', icon: Share2 },
  { key: 'help', label: 'Aide & Feedback', icon: HelpCircle },
]

const AUTOMATION_TYPES = ['inactive', 'birthday', 'vip', 'abandoned_cart', 'lunch', 'weekend', 'new_customer', 'custom']
const AUDIENCES = [
  ['all', 'Tous les clients'], ['new', 'Nouveaux clients'], ['loyal', 'Clients fidèles'],
  ['inactive', 'Clients inactifs'], ['gold', 'Gold'], ['platinum', 'Platinum'], ['rewards', 'Rewards'],
]
const CHANNELS = [['push', 'Notification push'], ['email', 'E-mail'], ['sms', 'SMS']]
const EMPTY_AUTOMATION = {
  name: '', type: 'inactive', channel: 'push', audience: 'inactive',
  title: '', body: '', scheduledAt: '',
}
const EXPORT_ENTITIES = ['customers', 'products', 'services', 'orders', 'rewards', 'campaigns', 'analytics', 'crm']
const EXPORT_FORMATS = ['csv', 'json', 'xls', 'pdf']

function toLocalInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function tabButtonClass(active) {
  return active ? 'primary-button' : 'secondary-button'
}

export default function GrowthPage({ tokenUser, company, onNavigate }) {
  const [tab, setTab] = useState('overview')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [bi, setBi] = useState(null)
  const [onboarding, setOnboarding] = useState(null)
  const [automations, setAutomations] = useState([])
  const [referrals, setReferrals] = useState(null)
  const [helpArticles, setHelpArticles] = useState([])
  const [helpQuery, setHelpQuery] = useState('')
  const [expandedArticle, setExpandedArticle] = useState('')
  const [form, setForm] = useState(EMPTY_AUTOMATION)
  const [editingId, setEditingId] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState('')
  const [saving, setSaving] = useState(false)
  const [referralForm, setReferralForm] = useState({ maxUses: 10, rewardPoints: 200, inviteeRewardPoints: 100, rewardDescription: 'Invitation GoOn' })
  const [referralBusy, setReferralBusy] = useState(false)
  const [exportEntity, setExportEntity] = useState('customers')
  const [exportFormat, setExportFormat] = useState('csv')
  const [importEntity, setImportEntity] = useState('products')
  const [importFormat, setImportFormat] = useState('csv')
  const [importContent, setImportContent] = useState('')
  const [importResult, setImportResult] = useState(null)
  const [feedback, setFeedback] = useState({ type: 'nps', score: 9, title: '', message: '' })
  const [feedbackBusy, setFeedbackBusy] = useState(false)

  const base = `/growth/merchant/${encodeURIComponent(company._id)}`
  const currency = company.currency || 'USD'

  useEffect(() => {
    if (tab === 'marketing') {
      let active = true
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest(`${base}/automations`, { token }))
        .then((result) => { if (active) { setAutomations(sortedAutomations(result.data)); setError('') } })
        .catch((loadError) => { if (active) setError(loadError.message) })
        .finally(() => { if (active) setLoading(false) })
      return () => { active = false }
    }
    if (tab === 'referrals') {
      let active = true
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest(`${base}/referrals`, { token }))
        .then((result) => { if (active) { setReferrals(result.data); setError('') } })
        .catch((loadError) => { if (active) setError(loadError.message) })
        .finally(() => { if (active) setLoading(false) })
      return () => { active = false }
    }
    if (tab === 'help') {
      let active = true
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest('/growth/help?audience=merchant', { token }))
        .then((result) => { if (active) { setHelpArticles(Array.isArray(result.data) ? result.data : []); setError('') } })
        .catch((loadError) => { if (active) setError(loadError.message) })
        .finally(() => { if (active) setLoading(false) })
      return () => { active = false }
    }
    let active = true
    setLoading(true)
    tokenFor(tokenUser)
      .then((token) => Promise.all([
        apiRequest(`${base}/bi`, { token }),
        apiRequest(`${base}/onboarding`, { token }),
      ]))
      .then(([biResult, onboardingResult]) => {
        if (!active) return
        setBi(biResult.data)
        setOnboarding(onboardingResult.data)
        setError('')
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tab, tokenUser, base, revision])

  const filteredArticles = useMemo(() => {
    const query = helpQuery.trim().toLowerCase()
    if (!query) return helpArticles
    return helpArticles.filter((article) => `${article.title} ${article.summary} ${article.body}`.toLowerCase().includes(query))
  }, [helpArticles, helpQuery])

  function openCreate() {
    setForm(EMPTY_AUTOMATION)
    setEditingId('')
    setFormError('')
    setTab('marketing')
  }

  function openEdit(row) {
    setForm({
      name: row.name || '',
      type: row.type || 'custom',
      channel: row.channel || 'push',
      audience: row.audience || 'all',
      title: row.title || '',
      body: row.body || '',
      scheduledAt: toLocalInput(row.scheduledAt),
    })
    setEditingId(row._id)
    setFormError('')
    setTab('marketing')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function saveAutomation(event) {
    event.preventDefault()
    if (saving) return
    if (!form.name.trim() || !form.title.trim() || !form.body.trim()) {
      setFormError('Renseignez le nom, le titre et le message.')
      return
    }
    setSaving(true)
    setFormError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const body = {
        ...form,
        name: form.name.trim(),
        title: form.title.trim(),
        body: form.body.trim(),
        scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
      }
      const result = await apiRequest(editingId ? `${base}/automations/${encodeURIComponent(editingId)}` : `${base}/automations`, {
        token,
        method: editingId ? 'PATCH' : 'POST',
        body,
      })
      setAutomations((rows) => sortedAutomations([result.data, ...rows.filter((row) => row._id !== result.data?._id)]))
      setForm(EMPTY_AUTOMATION)
      setEditingId('')
      setNotice('Automatisation enregistrée en brouillon. Elle ne part pas avant votre approbation.')
      setRevision((value) => value + 1)
    } catch (saveError) {
      setFormError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  async function automationAction(row, action) {
    if (busy) return
    const labels = {
      approve: `Approuver « ${row.name} » ? Vous pourrez encore l’annuler avant l’envoi.`,
      send: `Envoyer « ${row.name} » maintenant ? Cette action est définitive.`,
      cancel: `Annuler « ${row.name} » ? Aucun message ne sera envoyé.`,
    }
    if (!window.confirm(labels[action])) return
    setBusy(`${action}:${row._id}`)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`${base}/automations/${encodeURIComponent(row._id)}/${action}`, { token, method: 'POST' })
      if (action === 'send') {
        setNotice(`Envoi terminé : ${number(result.data?.sent || 0)} message(s), ${number(result.data?.failed || 0)} échec(s).`)
      } else if (action === 'approve') {
        setNotice('Campagne approuvée. Elle reste modifiable jusqu’à l’envoi ou l’annulation.')
      } else {
        setNotice('Campagne annulée. Aucun message ne sera envoyé.')
      }
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  async function exportData() {
    if (busy) return
    setBusy('export')
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const response = await fetch(`${API_BASE}${base}/export?entity=${encodeURIComponent(exportEntity)}&format=${encodeURIComponent(exportFormat)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        throw new Error(payload.error || `Export impossible (${response.status})`)
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = exportFilename(exportEntity, exportFormat)
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setNotice(`Export ${exportEntity} prêt (${response.headers.get('X-GoOn-Rows') || '—'} ligne(s)).`)
    } catch (exportError) {
      setError(exportError.message)
    } finally {
      setBusy('')
    }
  }

  async function readImportFile(event) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      setImportContent(text)
      setImportFormat(file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv')
      setImportResult(null)
      setNotice(`Fichier « ${file.name} » chargé. Vérifiez le type de données puis importez.`)
    } catch {
      setError('Impossible de lire ce fichier.')
    }
  }

  async function importData(event) {
    event.preventDefault()
    if (!importContent.trim()) {
      setError('Choisissez un fichier CSV ou JSON.')
      return
    }
    setBusy('import')
    setError('')
    setNotice('')
    setImportResult(null)
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`${base}/import`, {
        token,
        method: 'POST',
        body: { entity: importEntity, format: importFormat, content: importContent },
      })
      setImportResult(result.data)
      setNotice(`Import terminé : ${number(result.data?.imported || 0)} ligne(s).`)
    } catch (importError) {
      setError(importError.message)
    } finally {
      setBusy('')
    }
  }

  async function createReferral(event) {
    event.preventDefault()
    if (referralBusy) return
    setReferralBusy(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`${base}/referrals`, { token, method: 'POST', body: referralForm })
      setNotice('Code de parrainage créé.')
      setRevision((value) => value + 1)
    } catch (referralError) {
      setError(referralError.message)
    } finally {
      setReferralBusy(false)
    }
  }

  async function revokeReferral(code) {
    if (referralBusy || !window.confirm(`Révoquer le code ${code.code} ?`)) return
    setReferralBusy(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`${base}/referrals/${encodeURIComponent(code._id)}/revoke`, { token, method: 'POST' })
      setNotice('Code révoqué.')
      setRevision((value) => value + 1)
    } catch (revokeError) {
      setError(revokeError.message)
    } finally {
      setReferralBusy(false)
    }
  }

  async function copyCode(code) {
    const link = shareLink(code.code)
    try {
      await navigator.clipboard.writeText(link)
      setNotice('Lien de parrainage copié.')
    } catch {
      setNotice(`Lien : ${link}`)
    }
  }

  async function sendFeedback(event) {
    event.preventDefault()
    if (feedbackBusy) return
    if (!feedback.message.trim() && feedback.type !== 'nps') {
      setError('Écrivez un message.')
      return
    }
    setFeedbackBusy(true)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`${base}/feedback`, {
        token,
        method: 'POST',
        body: { ...feedback, message: feedback.message.trim(), title: feedback.title.trim(), score: feedback.type === 'nps' ? Number(feedback.score) : null },
      })
      setFeedback({ type: 'nps', score: 9, title: '', message: '' })
      setNotice('Merci. Votre retour est enregistré pour l’équipe GoOn.')
    } catch (feedbackError) {
      setError(feedbackError.message)
    } finally {
      setFeedbackBusy(false)
    }
  }

  return <>
    <PageHeading
      eyebrow="CROISSANCE"
      title="Lancer et développer"
      description="Mesurez vos progrès, préparez des messages validés et gardez vos données exportables."
      action={<div className="page-heading-actions">
        <button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
        <button type="button" className="primary-button" onClick={openCreate}><PlusIcon /> Nouvelle automatisation</button>
      </div>}
    />

    <Toolbar className="growth-tabs">
      {TABS.map((item) => {
        const Icon = item.icon
        return <button key={item.key} type="button" className={tabButtonClass(tab === item.key)} onClick={() => setTab(item.key)}>
          <Icon size={15} /> {item.label}
        </button>
      })}
    </Toolbar>

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status"><Check size={16} /><span>{notice}</span></div>}
    {loading && <LoadingLine label="Chargement des données de croissance…" />}

    {tab === 'overview' && !loading && bi && <>
      <div className="metric-grid">
        <StatCard label="Clients" value={number(bi.current?.customers)} note={`${number(bi.current?.newCustomers)} nouveau(x) sur la période`} icon={Users} tone="brand" />
        <StatCard label="Commandes" value={number(bi.current?.orders)} note={`Période précédente : ${number(bi.previous?.orders)}`} icon={BarChart3} tone="info" trend={bi.comparisons?.orders} />
        <StatCard label="Revenu payé" value={money(bi.current?.revenueMinor, currency)} note={`Période précédente : ${money(bi.previous?.revenueMinor, currency)}`} icon={Wallet} tone="good" trend={bi.comparisons?.revenueMinor} />
        <StatCard label="Récompenses" value={number(bi.current?.rewards)} note="Offres créées" icon={Sparkles} tone="warning" />
        <StatCard label="Campagnes" value={number(bi.current?.campaigns)} note="Créées sur la période" icon={Megaphone} tone="neutral" />
      </div>

      <div className="split-grid">
        <Panel eyebrow="COMPARAISONS" title="La période en un regard">
          <div className="detail-grid">
            <div className="detail-item"><small>Commandes</small><b>{formatChange(bi.comparisons?.orders)}</b></div>
            <div className="detail-item"><small>Revenu</small><b>{formatChange(bi.comparisons?.revenueMinor)}</b></div>
            <div className="detail-item"><small>Nouveaux clients</small><b>{number(bi.current?.newCustomers)}</b></div>
            <div className="detail-item"><small>Période</small><b>{number(bi.range?.days)} jours</b></div>
          </div>
          <p className="table-subtle">Les comparaisons portent sur la période précédente de même durée.</p>
        </Panel>
        <Panel eyebrow="LANCEMENT" title="Checklist du commerce" action={<Badge tone={onboarding?.complete ? 'good' : 'info'}>{progressPercent(onboarding?.progress)} %</Badge>}>
          <ProgressBar value={progressPercent(onboarding?.progress)} label="Progression du lancement" />
          <p className="table-subtle" style={{ marginTop: 12 }}>{onboarding?.complete ? 'Votre commerce a terminé la checklist de lancement.' : 'Des étapes restent à compléter pour un lancement complet.'}</p>
          <button type="button" className="secondary-button" onClick={() => onNavigate?.('onboarding')}>Ouvrir la checklist <ArrowRight size={14} /></button>
        </Panel>
      </div>
    </>}

    {tab === 'marketing' && !loading && <>
      <div className="split-grid">
        <Panel eyebrow="BROUILLON" title={editingId ? 'Modifier l’automatisation' : 'Créer une automatisation'} action={<Badge tone="warning">Validation manuelle</Badge>}>
          <form onSubmit={saveAutomation} className="form-grid">
            <Field label="Nom" required><input value={form.name} maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Relancer les clients inactifs" /></Field>
            <Field label="Type">
              <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
                {AUTOMATION_TYPES.map((type) => <option key={type} value={type}>{automationTypeLabel(type)}</option>)}
              </select>
            </Field>
            <Field label="Canal">
              <select value={form.channel} onChange={(event) => setForm({ ...form, channel: event.target.value })}>
                {CHANNELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="Audience">
              <select value={form.audience} onChange={(event) => setForm({ ...form, audience: event.target.value })}>
                {AUDIENCES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="Titre" required><input value={form.title} maxLength={120} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Une attention pour vous" /></Field>
            <Field label="Message" required hint={`${form.body.length}/2000`}><textarea value={form.body} maxLength={2000} onChange={(event) => setForm({ ...form, body: event.target.value })} placeholder="Écrivez un message court et utile." /></Field>
            <Field label="Programmation" hint="Laissez vide pour garder en brouillon. Aucun envoi sans approbation."><input type="datetime-local" value={form.scheduledAt} onChange={(event) => setForm({ ...form, scheduledAt: event.target.value })} /></Field>
            {formError && <div className="form-error" role="alert"><AlertTriangle size={15} />{formError}</div>}
            <div className="inline-actions">
              <button type="submit" className="primary-button" disabled={saving}><Check size={15} /> {saving ? 'Enregistrement…' : 'Enregistrer le brouillon'}</button>
              {editingId && <button type="button" className="secondary-button" onClick={() => { setEditingId(''); setForm(EMPTY_AUTOMATION); setFormError('') }}>Annuler la modification</button>}
            </div>
          </form>
        </Panel>

        <Panel eyebrow="APERÇU" title="Ce que verra le client">
          <div style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 16, background: 'var(--paper)' }}>
            <div className="inline-actions"><Badge tone="brand">{channelLabel(form.channel)}</Badge><Badge>{automationTypeLabel(form.type)}</Badge></div>
            <h3 style={{ margin: '12px 0 6px' }}>{form.title || 'Titre de votre message'}</h3>
            <p className="table-subtle" style={{ whiteSpace: 'pre-wrap' }}>{form.body || 'Votre message apparaîtra ici. Relisez-le avant l’approbation.'}</p>
            <p className="table-subtle" style={{ marginTop: 12 }}>Audience : <b>{AUDIENCES.find(([value]) => value === form.audience)?.[1]}</b></p>
          </div>
          <p className="table-subtle" style={{ marginTop: 12 }}><ShieldCheck size={14} aria-hidden="true" /> Le bouton Envoyer apparaît uniquement après approbation. Le canal SMS nécessite un fournisseur configuré (Twilio, Vonage ou MessageBird) et l’opt-in du client.</p>
        </Panel>
      </div>

      <Panel eyebrow="AUTOMATISATIONS" title="Vos campagnes programmées" action={<Badge>{automations.length}</Badge>}>
        {!automations.length ? <EmptyState icon={Megaphone} title="Aucune automatisation" text="Créez un brouillon, relisez-le, puis approuvez-le." /> : <div className="list">
          {automations.map((row) => <div className="list-row" key={row._id} style={{ alignItems: 'flex-start' }}>
            <span className="metric-icon brand" aria-hidden="true"><Megaphone size={16} /></span>
            <span className="grow">
              <b>{row.name}</b>
              <small>{automationTypeLabel(row.type)} · {channelLabel(row.channel)} · {formatDate(row.scheduledAt)}</small>
              <div className="inline-actions" style={{ marginTop: 6 }}>
                <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge>
                {row.approvedAt && <Badge tone="good">Approuvée</Badge>}
                <Badge>{number(row.stats?.targeted || 0)} cible(s)</Badge>
                {row.stats?.sent > 0 && <Badge tone="info">{number(row.stats.sent)} envoyé(s)</Badge>}
              </div>
              {row.lastError && <small className="form-error" style={{ display: 'block', marginTop: 8 }}><AlertTriangle size={13} /> {row.lastError}</small>}
            </span>
            <span className="inline-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {['draft', 'approved', 'scheduled'].includes(row.status) && <button type="button" className="link-button" onClick={() => openEdit(row)}>Modifier</button>}
              {!row.approvedAt && ['draft', 'scheduled'].includes(row.status) && <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={() => automationAction(row, 'approve')}><Check size={14} /> Approuver</button>}
              {canSendAutomation(row) && <button type="button" className="primary-button" disabled={Boolean(busy)} onClick={() => automationAction(row, 'send')}><Send size={14} /> Envoyer</button>}
              {['draft', 'scheduled', 'approved'].includes(row.status) && <button type="button" className="link-button" disabled={Boolean(busy)} onClick={() => automationAction(row, 'cancel')}><XCircle size={13} /> Annuler</button>}
            </span>
          </div>)}
        </div>}
      </Panel>
    </>}

    {tab === 'data' && !loading && <>
      <div className="split-grid">
        <Panel eyebrow="EXPORT" title="Télécharger vos données" action={<Badge tone="info">CSV · JSON · XLS · PDF</Badge>}>
          <div className="form-grid">
            <Field label="Données">
              <select value={exportEntity} onChange={(event) => setExportEntity(event.target.value)}>
                {EXPORT_ENTITIES.map((entity) => <option key={entity} value={entity}>{entity}</option>)}
              </select>
            </Field>
            <Field label="Format">
              <select value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}>
                {EXPORT_FORMATS.map((format) => <option key={format} value={format}>{format.toUpperCase()}</option>)}
              </select>
            </Field>
          </div>
          <button type="button" className="primary-button" onClick={exportData} disabled={Boolean(busy)}><Download size={15} /> {busy === 'export' ? 'Préparation…' : 'Exporter'}</button>
          <p className="table-subtle">Le fichier est généré à la demande et contient uniquement les données de cette entreprise.</p>
        </Panel>

        <Panel eyebrow="IMPORT" title="Ajouter un catalogue ou des clients">
          <form onSubmit={importData} className="form-grid">
            <Field label="Type de données">
              <select value={importEntity} onChange={(event) => setImportEntity(event.target.value)}>
                <option value="products">Produits</option>
                <option value="customers">Clients</option>
                <option value="services">Services</option>
              </select>
            </Field>
            <Field label="Format">
              <select value={importFormat} onChange={(event) => setImportFormat(event.target.value)}>
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
            </Field>
            <Field label="Fichier" hint="CSV ou JSON. Maximum 1 000 lignes.">
              <input type="file" accept=".csv,.json,text/csv,application/json" onChange={readImportFile} />
            </Field>
            <Field label="Contenu" hint="Vous pouvez aussi coller le contenu ici.">
              <textarea value={importContent} onChange={(event) => setImportContent(event.target.value)} placeholder="Colonne1,Colonne2..." />
            </Field>
          </form>
          <button type="button" className="primary-button" onClick={importData} disabled={Boolean(busy)}><Upload size={15} /> {busy === 'import' ? 'Import…' : 'Importer'}</button>
          {importResult && <div className="success-banner" role="status" style={{ marginTop: 12 }}><Check size={15} /> {number(importResult.imported)} ligne(s) importée(s), {number(importResult.skipped)} ignorée(s).</div>}
        </Panel>
      </div>
      <Panel eyebrow="BON À SAVOIR" title="Formats supportés">
        <div className="detail-grid">
          <div className="detail-item"><small>Import</small><b>CSV, JSON</b></div>
          <div className="detail-item"><small>Export</small><b>CSV, JSON, XLS, PDF</b></div>
          <div className="detail-item"><small>Excel</small><b>Export .xls compatible</b></div>
          <div className="detail-item"><small>Sécurité</small><b>Accès entreprise uniquement</b></div>
        </div>
      </Panel>
    </>}

    {tab === 'referrals' && !loading && <>
      <div className="metric-grid">
        <StatCard label="Codes" value={number(referrals?.codes?.length || 0)} note="Invitations actives et passées" icon={Share2} tone="brand" />
        <StatCard label="Parrainages" value={number(referrals?.stats?.total || 0)} note={`${number(referrals?.stats?.rewarded || 0)} récompensé(s)`} icon={Users} tone="good" />
        <StatCard label="Points engagés" value={number(referrals?.stats?.points || 0)} note="Selon vos règles" icon={Sparkles} tone="warning" />
      </div>
      <div className="split-grid">
        <Panel eyebrow="NOUVEAU CODE" title="Inviter un client ou un commerce">
          <form onSubmit={createReferral} className="form-grid">
            <Field label="Utilisations maximum"><input type="number" min="1" max="1000" value={referralForm.maxUses} onChange={(event) => setReferralForm({ ...referralForm, maxUses: Number(event.target.value) })} /></Field>
            <Field label="Points parrain"><input type="number" min="0" max="100000" value={referralForm.rewardPoints} onChange={(event) => setReferralForm({ ...referralForm, rewardPoints: Number(event.target.value) })} /></Field>
            <Field label="Points invité"><input type="number" min="0" max="100000" value={referralForm.inviteeRewardPoints} onChange={(event) => setReferralForm({ ...referralForm, inviteeRewardPoints: Number(event.target.value) })} /></Field>
            <Field label="Description"><input value={referralForm.rewardDescription} maxLength={200} onChange={(event) => setReferralForm({ ...referralForm, rewardDescription: event.target.value })} /></Field>
            <button type="submit" className="primary-button" disabled={referralBusy}><Share2 size={15} /> {referralBusy ? 'Création…' : 'Créer le code'}</button>
          </form>
          <p className="table-subtle">Anti-fraude : auto-parrainage bloqué, limite quotidienne, plafond du code et contrôle des adresses jetables.</p>
        </Panel>
        <Panel eyebrow="VOS CODES" title="Suivi des invitations">
          {!referrals?.codes?.length ? <EmptyState icon={Share2} title="Aucun code" text="Créez un code pour partager votre lien." /> : <div className="list">
            {referrals.codes.map((code) => <div className="list-row" key={code._id}>
              <img src={`${API_BASE}/growth/invite/${code.code}/qr`} alt={`QR code ${code.code}`} width="42" height="42" style={{ borderRadius: 6, border: '1px solid var(--line)', flex: '0 0 auto' }} />
              <span className="grow"><b>{code.code}</b><small>{number(code.uses)} / {number(code.maxUses)} utilisation(s) · {code.status}</small></span>
              <span className="inline-actions">
                <button type="button" className="link-button" onClick={() => copyCode(code)}><Copy size={13} /> Copier</button>
                {code.status === 'active' && <button type="button" className="link-button" onClick={() => revokeReferral(code)}>Révoquer</button>}
              </span>
            </div>)}
          </div>}
        </Panel>
      </div>
    </>}

    {tab === 'help' && !loading && <>
      <Panel eyebrow="CENTRE D’AIDE" title="Guides et réponses" action={<Badge tone="info">{filteredArticles.length} article(s)</Badge>}>
        <div className="toolbar"><label className="search-input"><HelpCircle size={15} /><input type="search" value={helpQuery} onChange={(event) => setHelpQuery(event.target.value)} placeholder="Rechercher une réponse" aria-label="Rechercher dans l’aide" /></label></div>
        {!filteredArticles.length ? <EmptyState icon={HelpCircle} title="Aucun article" text="Essayez un autre mot ou contactez le support." /> : <div className="list">
          {filteredArticles.map((article) => <div className="list-row" key={article.slug} style={{ alignItems: 'flex-start' }}>
            <span className="metric-icon brand" aria-hidden="true"><HelpCircle size={16} /></span>
            <span className="grow">
              <b>{article.title}</b>
              <small>{article.summary}</small>
              {expandedArticle === article.slug && <div style={{ marginTop: 8 }}><p className="table-subtle">{article.body}</p>{Array.isArray(article.steps) && article.steps.length > 0 && <ol>{article.steps.map((step) => <li key={step}>{step}</li>)}</ol>}{article.videoUrl && <a href={article.videoUrl} target="_blank" rel="noreferrer">Voir la vidéo</a>}</div>}
            </span>
            <button type="button" className="link-button" onClick={() => setExpandedArticle(expandedArticle === article.slug ? '' : article.slug)}>{expandedArticle === article.slug ? 'Fermer' : 'Lire'}</button>
          </div>)}
        </div>}
      </Panel>

      <Panel eyebrow="VOTRE AVIS" title="Aider GoOn à progresser" action={<Badge tone="warning">NPS · Bug · Suggestion</Badge>}>
        <form onSubmit={sendFeedback} className="form-grid">
          <Field label="Type">
            <select value={feedback.type} onChange={(event) => setFeedback({ ...feedback, type: event.target.value })}>
              <option value="nps">Note NPS</option>
              <option value="bug">Signaler un bug</option>
              <option value="suggestion">Suggestion</option>
              <option value="satisfaction">Satisfaction</option>
            </select>
          </Field>
          {feedback.type === 'nps' && <Field label="Note de 0 à 10"><input type="number" min="0" max="10" value={feedback.score} onChange={(event) => setFeedback({ ...feedback, score: Number(event.target.value) })} /></Field>}
          <Field label="Titre"><input value={feedback.title} maxLength={160} onChange={(event) => setFeedback({ ...feedback, title: event.target.value })} placeholder="Court résumé" /></Field>
          <Field label="Message"><textarea value={feedback.message} maxLength={4000} onChange={(event) => setFeedback({ ...feedback, message: event.target.value })} placeholder="Décrivez ce qui vous aide ou ce qui bloque." /></Field>
          <button type="submit" className="primary-button" disabled={feedbackBusy}><MessageSquare size={15} /> {feedbackBusy ? 'Envoi…' : 'Envoyer mon retour'}</button>
        </form>
        <p className="table-subtle"><Mail size={14} aria-hidden="true" /> Le retour est rattaché à votre compte et à votre entreprise. Il ne contient aucune donnée de paiement.</p>
      </Panel>
    </>}

    {!loading && !error && tab === 'marketing' && !automations.length && <EmptyState icon={Megaphone} title="Prêt à créer" text="Un brouillon, un aperçu, une approbation. C’est tout." />}
  </>
}

function PlusIcon() {
  return <span aria-hidden="true" style={{ fontSize: 16, lineHeight: 1 }}>+</span>
}
