import { useEffect, useState } from 'react'
import {
  CalendarClock, Check, Eye, Megaphone, Pencil, Plus, RefreshCw, Send, Users, X,
} from 'lucide-react'
import { apiRequest, merchantPath, queryString, tokenFor } from '../api'
import { money, number, percent, shortDate } from '../format'
import {
  Badge, EmptyState, ErrorBanner, Field, LoadingLine, Modal, PageHeading, Pagination,
  Panel, SearchInput, Select, StatCard, Toolbar,
} from '../components/ui'

const AUDIENCES = [
  { value: 'all', label: 'Tous les clients' },
  { value: 'new', label: 'Nouveaux clients', hint: 'Créés dans les 30 derniers jours' },
  { value: 'loyal', label: 'Clients fidèles', hint: '2 achats ou plus' },
  { value: 'inactive', label: 'Clients inactifs', hint: 'Sans visite depuis 90 jours' },
  { value: 'gold', label: 'Niveau Gold', hint: '2 000 à 4 999 points' },
  { value: 'platinum', label: 'Niveau Platinum', hint: '5 000 points ou plus' },
  { value: 'rewards', label: 'Utilisateurs Rewards', hint: 'Ont un compte Rewards' },
]

const STATUS_OPTIONS = [
  { value: '', label: 'Toutes les campagnes' },
  { value: 'draft', label: 'Brouillons' },
  { value: 'scheduled', label: 'Programmées' },
  { value: 'sent', label: 'Envoyées' },
  { value: 'cancelled', label: 'Annulées' },
]

const EMPTY_FORM = {
  name: '', audience: 'all', messageTitle: '', messageBody: '',
  scheduledAt: '', durationDays: 1, budget: '',
}

function toLocalInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function statusBadge(status) {
  if (status === 'sent') return <Badge tone="good">Envoyée</Badge>
  if (status === 'scheduled') return <Badge tone="info">Programmée</Badge>
  if (status === 'sending') return <Badge tone="warning">En cours</Badge>
  if (status === 'cancelled') return <Badge>Annulée</Badge>
  return <Badge>Brouillon</Badge>
}

function audienceLabel(value) {
  return AUDIENCES.find((audience) => audience.value === value)?.label || value
}

function readPreview(response) {
  const payload = response?.data && !Array.isArray(response.data) ? response.data : response || {}
  return {
    audienceSize: Number(payload.audienceSize ?? payload.total ?? payload.reachable ?? 0),
    reachable: Number(payload.reachable ?? payload.audienceSize ?? payload.total ?? 0),
    sample: Array.isArray(payload.sample) ? payload.sample : [],
    segments: Array.isArray(payload.segments)
      ? payload.segments
      : payload.segments && typeof payload.segments === 'object'
        ? Object.entries(payload.segments).map(([label, value]) => ({ label, count: Number(value) || 0 }))
        : [],
  }
}

export default function CampaignsPage({ tokenUser, company }) {
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ data: [], pagination: { page: 1, pages: 1, total: 0 } })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [preview, setPreview] = useState(null)
  const [previewSignature, setPreviewSignature] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest(merchantPath(company._id, '/campaigns') + queryString({ status, q: search.trim(), page, limit: 25 }), { token }))
        .then((response) => {
          if (!active) return
          setResult({
            data: Array.isArray(response.data) ? response.data : [],
            pagination: response.pagination || { page, pages: 1, total: 0 },
          })
          setError('')
        })
        .catch((loadError) => { if (active) setError(loadError.message) })
        .finally(() => { if (active) setLoading(false) })
    }, search ? 250 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [tokenUser, company._id, status, search, page, revision])

  const rows = result.data
  const sentCount = rows.filter((row) => row.status === 'sent').length
  const scheduledCount = rows.filter((row) => row.status === 'scheduled').length
  const reachedCount = rows.reduce((sum, row) => sum + Number(row.stats?.sent || 0), 0)

  function openCreate() {
    setForm(EMPTY_FORM)
    setPreview(null)
    setPreviewSignature('')
    setFormError('')
    setModal({ mode: 'create' })
  }

  function openEdit(campaign) {
    setForm({
      name: campaign.name || '',
      audience: campaign.audience || 'all',
      messageTitle: campaign.messageTitle || '',
      messageBody: campaign.messageBody || '',
      scheduledAt: toLocalInput(campaign.scheduledAt),
      durationDays: campaign.durationDays || 1,
      budget: campaign.budgetMinor ? String(campaign.budgetMinor / 100) : '',
    })
    setPreview(null)
    setPreviewSignature('')
    setFormError('')
    setModal({ mode: 'edit', campaign })
  }

  function formSignature() {
    return JSON.stringify({ audience: form.audience, title: form.messageTitle.trim(), body: form.messageBody.trim() })
  }

  async function loadPreview() {
    if (busy) return
    if (form.messageTitle.trim().length < 2 || form.messageBody.trim().length < 2) {
      setFormError('Renseignez le titre et le message avant la prévisualisation.')
      return
    }
    setBusy('preview')
    setFormError('')
    try {
      const token = await tokenFor(tokenUser)
      const response = await apiRequest(merchantPath(company._id, '/campaigns/preview'), {
        token,
        method: 'POST',
        body: { audience: form.audience, messageTitle: form.messageTitle.trim(), messageBody: form.messageBody.trim() },
      })
      setPreview(readPreview(response))
      setPreviewSignature(formSignature())
    } catch (previewError) {
      setPreview(null)
      setPreviewSignature('')
      setFormError(previewError.message)
    } finally {
      setBusy('')
    }
  }

  async function saveCampaign(event) {
    event.preventDefault()
    if (saving) return
    if (!preview || previewSignature !== formSignature()) {
      setFormError('Prévisualisez l’audience avant d’enregistrer la campagne.')
      return
    }
    const budgetMinor = form.budget === '' ? 0 : Math.round(Number(form.budget) * 100)
    if (!Number.isSafeInteger(budgetMinor) || budgetMinor < 0) { setFormError('Le budget est invalide.'); return }
    if (form.scheduledAt && Number.isNaN(new Date(form.scheduledAt).getTime())) { setFormError('La date de programmation est invalide.'); return }
    const body = {
      name: form.name.trim(),
      audience: form.audience,
      messageTitle: form.messageTitle.trim(),
      messageBody: form.messageBody.trim(),
      scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
      durationDays: Number(form.durationDays) || 1,
      budgetMinor,
      currency: company.currency || 'USD',
    }
    setSaving(true)
    setFormError('')
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      if (modal.mode === 'edit') {
        await apiRequest(merchantPath(company._id, `/campaigns/${encodeURIComponent(modal.campaign._id)}`), { token, method: 'PATCH', body })
        setNotice('Campagne mise à jour.')
      } else {
        await apiRequest(merchantPath(company._id, '/campaigns'), { token, method: 'POST', body })
        setNotice(body.scheduledAt ? 'Campagne programmée.' : 'Campagne enregistrée en brouillon.')
      }
      setModal(null)
      setRevision((value) => value + 1)
    } catch (saveError) {
      setFormError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  async function campaignAction(campaign, action) {
    if (busy) return
    const messages = {
      send: `Envoyer « ${campaign.name} » maintenant à l’audience prévue ?`,
      cancel: `Annuler « ${campaign.name} » ? Aucun message ne sera envoyé.`,
    }
    if (!window.confirm(messages[action])) return
    setBusy(`${action}:${campaign._id}`)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      if (action === 'send') {
        await apiRequest(merchantPath(company._id, `/campaigns/${encodeURIComponent(campaign._id)}/send`), { token, method: 'POST' })
        setNotice('Envoi de la campagne terminé.')
      } else {
        await apiRequest(merchantPath(company._id, `/campaigns/${encodeURIComponent(campaign._id)}`), { token, method: 'DELETE' })
        setNotice('Campagne annulée.')
      }
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  return <>
    <PageHeading
      eyebrow="MARKETING"
      title="Campagnes"
      description="Touchez une audience précise. Chaque envoi respecte les préférences de notification des clients."
      action={<div className="page-heading-actions">
        <button type="button" className="primary-button" onClick={openCreate}><Plus size={15} /> Nouvelle campagne</button>
        <button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status">{notice}</div>}

    <div className="metric-grid">
      <StatCard label="Campagnes envoyées" value={number(sentCount)} note="Sur la page affichée" icon={Megaphone} tone="brand" />
      <StatCard label="Programmées" value={number(scheduledCount)} note="En attente d’envoi" icon={CalendarClock} tone="info" />
      <StatCard label="Clients touchés" value={number(reachedCount)} note="Notifications acceptées par le serveur" icon={Users} tone="good" />
      <StatCard label="Audiences disponibles" value={number(AUDIENCES.length)} note="Segments prêts à l’emploi" icon={Eye} tone="warning" />
    </div>

    <Panel>
      <Toolbar>
        <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1) }} placeholder="Rechercher une campagne" label="Rechercher une campagne" />
        <Select label="Statut de la campagne" value={status} options={STATUS_OPTIONS} onChange={(value) => { setStatus(value); setPage(1) }} />
        <span className="toolbar-spacer" />
        <span className="table-subtle">{number(result.pagination.total || rows.length)} campagne{Number(result.pagination.total || rows.length) > 1 ? 's' : ''}</span>
      </Toolbar>

      {loading ? <LoadingLine label="Chargement des campagnes…" /> : rows.length ? <div className="table-wrap">
        <table className="responsive">
          <thead><tr><th>Campagne</th><th>Audience</th><th>Statut</th><th className="num">Ciblés</th><th className="num">Envoyés</th><th className="num">Budget</th><th>Programmation</th><th /></tr></thead>
          <tbody>
            {rows.map((campaign) => <tr key={campaign._id}>
              <td data-label="Campagne"><span className="cell-primary"><b>{campaign.name}</b><small>{campaign.messageTitle}</small></span></td>
              <td data-label="Audience">{audienceLabel(campaign.audience)}</td>
              <td data-label="Statut">{statusBadge(campaign.status)}</td>
              <td data-label="Ciblés" className="num">{number(campaign.stats?.targeted)}</td>
              <td data-label="Envoyés" className="num">{number(campaign.stats?.sent)}{Number(campaign.stats?.failed) > 0 && <small className="table-subtle"> · {number(campaign.stats.failed)} échecs</small>}</td>
              <td data-label="Budget" className="num">{money(campaign.budgetMinor || 0, campaign.currency || company.currency || 'USD')}</td>
              <td data-label="Programmation">{campaign.scheduledAt ? shortDate(campaign.scheduledAt) : campaign.sentAt ? `Envoyée le ${shortDate(campaign.sentAt)}` : 'Immédiate'}</td>
              <td data-label="">
                <div className="inline-actions">
                  {['draft', 'scheduled'].includes(campaign.status) && <>
                    <button type="button" className="icon-button" aria-label={`Modifier ${campaign.name}`} onClick={() => openEdit(campaign)}><Pencil size={15} /></button>
                    <button type="button" className="secondary-button" disabled={busy === `send:${campaign._id}`} onClick={() => campaignAction(campaign, 'send')}><Send size={14} /> Envoyer</button>
                    <button type="button" className="icon-button" aria-label={`Annuler ${campaign.name}`} disabled={busy === `cancel:${campaign._id}`} onClick={() => campaignAction(campaign, 'cancel')}><X size={15} /></button>
                  </>}
                  {campaign.status === 'sent' && <span className="table-subtle">{percent(campaign.stats?.targeted ? (Number(campaign.stats.sent) / Number(campaign.stats.targeted)) * 100 : 0)} délivrés</span>}
                </div>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div> : <EmptyState
        icon={Megaphone}
        title="Aucune campagne"
        text={search || status ? 'Modifiez les filtres pour retrouver vos campagnes.' : 'Créez une campagne, prévisualisez son audience, puis envoyez-la.'}
        action={<button type="button" className="primary-button" onClick={openCreate}><Plus size={15} /> Créer une campagne</button>}
      />}

      {!loading && rows.length > 0 && <Pagination page={result.pagination.page || page} pages={result.pagination.pages || 1} total={result.pagination.total || rows.length} onChange={setPage} />}
    </Panel>

    <Modal
      open={Boolean(modal)}
      title={modal?.mode === 'edit' ? 'Modifier la campagne' : 'Nouvelle campagne'}
      description="La prévisualisation de l’audience est obligatoire avant l’enregistrement."
      onClose={() => { if (!saving) setModal(null) }}
      footer={<>
        <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={saving}>Annuler</button>
        <button type="submit" form="campaign-form" className="primary-button" disabled={saving || !preview || previewSignature !== formSignature()}>
          <Check size={15} /> {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </>}
    >
      <form id="campaign-form" onSubmit={saveCampaign} className="form-grid">
        <Field label="Nom de la campagne" required htmlFor="campaign-name"><input id="campaign-name" required minLength={2} maxLength={120} value={form.name} onChange={(event) => { setForm({ ...form, name: event.target.value }); setPreview(null) }} /></Field>
        <Field label="Audience" required htmlFor="campaign-audience"><select id="campaign-audience" value={form.audience} onChange={(event) => { setForm({ ...form, audience: event.target.value }); setPreview(null) }}>{AUDIENCES.map((audience) => <option key={audience.value} value={audience.value}>{audience.label}{audience.hint ? ` — ${audience.hint}` : ''}</option>)}</select></Field>
        <Field label="Titre de la notification" required htmlFor="campaign-title"><input id="campaign-title" required minLength={2} maxLength={80} value={form.messageTitle} onChange={(event) => { setForm({ ...form, messageTitle: event.target.value }); setPreview(null) }} /></Field>
        <Field label="Date et heure d’envoi" hint="Vide = envoi immédiat à la validation." htmlFor="campaign-date"><input id="campaign-date" type="datetime-local" value={form.scheduledAt} onChange={(event) => setForm({ ...form, scheduledAt: event.target.value })} /></Field>
        <Field label="Durée de la campagne (jours)" htmlFor="campaign-duration"><input id="campaign-duration" type="number" min="1" max="30" step="1" value={form.durationDays} onChange={(event) => setForm({ ...form, durationDays: event.target.value })} /></Field>
        <Field label={`Budget (${company.currency || 'USD'})`} hint="0 = aucun budget déclaré." htmlFor="campaign-budget"><input id="campaign-budget" type="number" min="0" step="0.01" value={form.budget} onChange={(event) => setForm({ ...form, budget: event.target.value })} /></Field>
        <div style={{ gridColumn: '1 / -1' }}>
          <Field label="Message" required htmlFor="campaign-message"><textarea id="campaign-message" required minLength={2} maxLength={500} value={form.messageBody} onChange={(event) => { setForm({ ...form, messageBody: event.target.value }); setPreview(null) }} /></Field>
        </div>
      </form>

      <div className="panel" style={{ marginTop: 14, marginBottom: 0 }}>
        <div className="panel-head">
          <div><span className="eyebrow">APERÇU OBLIGATOIRE</span><h2>Audience et rendu</h2></div>
          <button type="button" className="secondary-button" onClick={loadPreview} disabled={busy === 'preview' || !form.name.trim()}>
            <Eye size={15} /> {busy === 'preview' ? 'Calcul…' : preview ? 'Recalculer' : 'Prévisualiser'}
          </button>
        </div>
        {preview ? <div>
          <div className="detail-grid">
            <div className="detail-item"><small>Clients ciblés</small><b>{number(preview.audienceSize)}</b></div>
            <div className="detail-item"><small>Joignables par notification</small><b>{number(preview.reachable)}</b></div>
            <div className="detail-item"><small>Audience</small><b>{audienceLabel(form.audience)}</b></div>
          </div>
          <div className="campaign-preview-card" style={{ marginTop: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 10, background: 'var(--surface-raised)' }}>
            <b>{form.messageTitle || 'Titre de la notification'}</b>
            <p style={{ marginTop: 4, color: 'var(--muted)' }}>{form.messageBody || 'Votre message apparaîtra ici.'}</p>
          </div>
          {preview.sample.length > 0 && <div className="list" style={{ marginTop: 10 }}>
            {preview.sample.slice(0, 5).map((person, index) => <div className="list-row" key={person._id || person.email || index}>
              <span className="grow"><b>{person.name || 'Client'}</b><small>{person.email || person.phone || 'Sans contact'}</small></span>
            </div>)}
          </div>}
          {preview.segments.length > 0 && <div className="inline-actions" style={{ marginTop: 10 }}>
            {preview.segments.map((segment, index) => <Badge key={segment.key || segment.label || index} tone="info">{segment.label || segment.key} · {number(segment.count ?? segment.value)}</Badge>)}
          </div>}
        </div> : <p className="table-subtle">Renseignez le titre, le message et lancez la prévisualisation. L’enregistrement reste bloqué sans aperçu.</p>}
      </div>

      {formError && <div className="error-banner" role="alert" style={{ marginTop: 12 }}>{formError}</div>}
    </Modal>
  </>
}
