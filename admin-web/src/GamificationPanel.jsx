import { useEffect, useState } from 'react'
import { Check, Pencil, Plus, RefreshCw, Save, Trash2, Trophy, X } from 'lucide-react'
import { apiRequest } from './api'
import {
  GAMIFICATION_TABS,
  buildGamificationPayload,
  emptyForm,
  formFromRow,
  parseBenefits,
} from './gamificationForm'

const previewMode = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_AUTH === 'true'

// Demo rules for the local preview mode. Nothing is saved.
const PREVIEW_ROWS = {
  levels: [
    { _id: 'l1', key: 'explorer', name: 'Explorer', icon: '🌱', color: '#16a34a', rank: 1, threshold: 0, benefits: ['Missions quotidiennes'], active: true },
    { _id: 'l2', key: 'bronze', name: 'Bronze', icon: '🥉', color: '#b45309', rank: 2, threshold: 500, benefits: ['Défis personnels'], active: true },
    { _id: 'l3', key: 'silver', name: 'Silver', icon: '🥈', color: '#64748b', rank: 3, threshold: 2000, benefits: ['Défis de quartier'], active: true },
    { _id: 'l4', key: 'gold', name: 'Gold', icon: '🥇', color: '#d97706', rank: 4, threshold: 5000, benefits: ['Offres anticipées'], active: true },
    { _id: 'l5', key: 'platinum', name: 'Platinum', icon: '💎', color: '#7c3aed', rank: 5, threshold: 10000, benefits: ['Récompenses limitées'], active: true },
    { _id: 'l6', key: 'diamond', name: 'Diamond', icon: '👑', color: '#0891b2', rank: 6, threshold: 25000, benefits: ['Reconnaissance VIP'], active: true },
  ],
  badges: [
    { _id: 'b1', key: 'first_purchase', name: 'Premier achat', icon: '🛍️', rarity: 'common', condition: { type: 'orders', target: 1 }, pointsReward: 25, active: true },
    { _id: 'b2', key: 'loyal_customer', name: 'Client fidèle', icon: '💛', rarity: 'rare', condition: { type: 'orders', target: 10 }, pointsReward: 80, active: true },
    { _id: 'b3', key: 'streak_30', name: 'Série 30 jours', icon: '🔥', rarity: 'epic', condition: { type: 'streak_days', target: 30 }, pointsReward: 150, active: true },
  ],
  missions: [
    { _id: 'm1', key: 'weekly_visits', name: 'Visiter 3 commerces', icon: '🗺️', period: 'weekly', objective: { type: 'visits', target: 3 }, rewardPoints: 50, active: true },
    { _id: 'm2', key: 'monthly_reviews', name: 'Trois avis ce mois', icon: '⭐', period: 'monthly', objective: { type: 'reviews', target: 3 }, rewardPoints: 80, active: true },
  ],
  challenges: [
    { _id: 'c1', key: 'discover_5_monthly', name: 'Découvrir 5 commerces', icon: '🏆', scope: 'personal', objectiveType: 'new_businesses', target: 5, rewardPoints: 150, active: true },
    { _id: 'c2', key: 'city_explorer', name: 'Explorateur de ville', icon: '🧭', scope: 'city', city: 'Montréal', objectiveType: 'visits', target: 8, rewardPoints: 200, active: false },
  ],
  bonuses: [
    { _id: 'bo1', key: 'streak_7', name: 'Série de 7 jours', icon: '🔥', threshold: 7, points: 50, active: true },
    { _id: 'bo2', key: 'streak_30', name: 'Série de 30 jours', icon: '🔥', threshold: 30, points: 200, active: true },
    { _id: 'bo3', key: 'streak_100', name: 'Série de 100 jours', icon: '🌋', threshold: 100, points: 500, active: true },
  ],
  seasons: [
    { _id: 's1', key: 'season-2026-q4', name: 'Saison Hiver 2026', startsAt: '2026-10-01', endsAt: '2026-12-31', rewardMultiplier: 1, active: true },
  ],
}
const PREVIEW_OVERVIEW = { participants: 18420, badgesEarned: 68240, missionsCompleted: 31980, activeToday: 2410 }

const RARITY_LABELS = { common: 'Commune', rare: 'Rare', epic: 'Épique', legendary: 'Légendaire' }
const PERIOD_LABELS = { daily: 'Quotidienne', weekly: 'Hebdomadaire', monthly: 'Mensuelle', seasonal: 'Saisonnière' }
const SCOPE_LABELS = { personal: 'Personnel', city: 'Ville', neighborhood: 'Quartier', merchant: 'Commerçant', friends: 'Entre amis (à venir)' }
const OBJECTIVE_LABELS = {
  orders: 'Commandes', reviews: 'Avis', visits: 'Visites', rewards_used: 'Récompenses utilisées',
  categories: 'Catégories', follows: 'Abonnements', referrals: 'Parrainages',
  profile_complete: 'Profil complet', badges: 'Badges', missions: 'Missions',
  new_businesses: 'Nouveaux commerces',
}
const CHALLENGE_OBJECTIVES = ['visits', 'new_businesses', 'reviews']
const MISSION_OBJECTIVES = ['orders', 'reviews', 'visits', 'rewards_used', 'categories', 'follows', 'referrals', 'profile_complete', 'badges', 'missions']
const BADGE_OBJECTIVES = ['orders', 'reviews', 'visits', 'rewards_used', 'categories', 'follows', 'referrals', 'streak_days', 'missions', 'profile_complete']

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
}

function StatusTag({ active }) {
  return <span className={`status-tag ${active ? 'good' : ''}`}>{active ? 'Actif' : 'Inactif'}</span>
}

function EmptyState({ title, text }) {
  return <div className="empty-state"><span className="empty-mark"><Trophy size={16} /></span><b>{title}</b><p>{text}</p></div>
}

function LoadingLine() {
  return <div className="loading-line" role="status"><span className="spinner" /> Chargement…</div>
}

function ErrorBanner({ message, onRetry }) {
  if (!message) return null
  return <div className="error-banner" role="alert"><span>{message}</span>{onRetry && <button type="button" onClick={onRetry}>Réessayer</button>}</div>
}

function Metric({ label, value, note }) {
  return <article className="metric-card gamification-metric"><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-note">{note}</span></article>
}

function Field({ label, children, wide = false }) {
  return <label className={wide ? 'gamification-wide' : ''}>{label}{children}</label>
}

export default function GamificationPanel({ tokenUser }) {
  const [tab, setTab] = useState('levels')
  const [rows, setRows] = useState(previewMode ? PREVIEW_ROWS : { levels: [], badges: [], missions: [], challenges: [], bonuses: [], seasons: [] })
  const [overview, setOverview] = useState(previewMode ? PREVIEW_OVERVIEW : null)
  const [loading, setLoading] = useState(!previewMode)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState(null)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState('')

  async function load() {
    if (previewMode) return
    setLoading(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const results = await Promise.allSettled(GAMIFICATION_TABS.map((entry) => apiRequest(`/admin/gamification/${entry.id}`, { token })))
      const nextRows = { levels: [], badges: [], missions: [], challenges: [], bonuses: [], seasons: [] }
      let firstError = ''
      results.forEach((result, index) => {
        const key = GAMIFICATION_TABS[index].id
        if (result.status === 'fulfilled') {
          nextRows[key] = Array.isArray(result.value?.data) ? result.value.data : []
        } else {
          firstError = firstError || result.reason?.message || 'Impossible de charger les règles.'
        }
      })
      setRows(nextRows)
      const overviewResult = await apiRequest('/admin/gamification/overview', { token }).catch(() => null)
      setOverview(overviewResult?.data || null)
      if (results.every((result) => result.status === 'rejected')) setError(firstError)
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (previewMode) return undefined
    load()
    return undefined
  }, [tokenUser])

  function openCreate() {
    setTabEditor(tab, { mode: 'create', id: '', label: GAMIFICATION_TABS.find((entry) => entry.id === tab)?.singular || 'règle' })
  }

  function setTabEditor(type, nextEditor) {
    setEditor({ ...nextEditor, type })
    setForm(emptyForm(type))
    setNotice('')
    setError('')
  }

  function openEdit(type, row) {
    setEditor({ mode: 'edit', id: row._id || row.id || row.key, type, label: GAMIFICATION_TABS.find((entry) => entry.id === type)?.singular || 'règle' })
    setForm(formFromRow(type, row))
    setNotice('')
    setError('')
  }

  function closeEditor() {
    setEditor(null)
    setForm(null)
  }

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function saveRule(event) {
    event.preventDefault()
    if (!editor || !form) return
    setSaving('save')
    setError('')
    setNotice('')
    try {
      const payload = buildGamificationPayload(editor.type, form)
      const token = await tokenUser.getIdToken()
      if (editor.mode === 'create') {
        await apiRequest(`/admin/gamification/${editor.type}`, { token, method: 'POST', body: payload })
        setNotice('Règle créée et journalisée.')
      } else {
        await apiRequest(`/admin/gamification/${editor.type}/${encodeURIComponent(editor.id)}`, { token, method: 'PATCH', body: payload })
        setNotice('Règle mise à jour et journalisée.')
      }
      closeEditor()
      await load()
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving('')
    }
  }

  async function toggleRule(type, row) {
    const id = row._id || row.id || row.key
    setSaving(id)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest(`/admin/gamification/${type}/${encodeURIComponent(id)}`, { token, method: 'PATCH', body: { active: row.active === false } })
      setNotice(row.active === false ? 'Règle activée.' : 'Règle désactivée.')
      await load()
    } catch (toggleError) {
      setError(toggleError.message)
    } finally {
      setSaving('')
    }
  }

  async function deleteRule(type, row) {
    const id = row._id || row.id || row.key
    if (!window.confirm(`Supprimer définitivement « ${row.name || row.key} » ? Les données déjà gagnées par les utilisateurs sont conservées.`)) return
    setSaving(id)
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest(`/admin/gamification/${type}/${encodeURIComponent(id)}`, { token, method: 'DELETE' })
      setNotice('Règle supprimée.')
      await load()
    } catch (deleteError) {
      setError(deleteError.message)
    } finally {
      setSaving('')
    }
  }

  const currentTab = GAMIFICATION_TABS.find((entry) => entry.id === tab) || GAMIFICATION_TABS[0]
  const currentRows = rows[tab] || []
  const totals = overview || {}
  return <>
    <div className="page-heading">
      <div><div className="eyebrow">ENGAGEMENT</div><h1>Gamification</h1><p>Configurez les niveaux, badges, missions, défis, bonus et saisons sans redéploiement.</p></div>
      <div className="page-heading-actions">
        <button type="button" className="secondary-button" onClick={load} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
        <button type="button" className="primary-button" onClick={openCreate} disabled={previewMode}><Plus size={15} /> Nouvelle règle</button>
      </div>
    </div>
    {error && <ErrorBanner message={error} onRetry={load} />}
    {notice && <div className="success-notice" role="status">{notice}</div>}
    {previewMode && <div className="error-banner"><span>Mode aperçu : aucune règle ne peut être enregistrée.</span></div>}

    <div className="metrics-grid">
      <Metric label="Participants" value={totals.participants ?? '—'} note="Profils gamifiés" />
      <Metric label="Badges gagnés" value={totals.badgesEarned ?? '—'} note="Tous utilisateurs" />
      <Metric label="Missions terminées" value={totals.missionsCompleted ?? '—'} note="Réclamations enregistrées" />
      <Metric label="Actifs aujourd’hui" value={totals.activeToday ?? '—'} note="Série ou activité du jour" />
    </div>

    <section className="panel table-panel gamification-panel">
      <div className="gamification-tabs" role="tablist" aria-label="Règles de gamification">
        {GAMIFICATION_TABS.map((entry) => <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id} className={tab === entry.id ? 'active' : ''} onClick={() => { setTab(entry.id); closeEditor(); setError('') }}>{entry.label}<span>{rows[entry.id]?.length || 0}</span></button>)}
      </div>
      <div className="table-toolbar"><div className="table-count"><strong>{currentRows.length}</strong> {currentTab.label.toLowerCase()} configuré{currentRows.length > 1 ? 's' : ''}</div><span className="readonly-label">Configuration en direct</span></div>

      {editor && form && <form className="catalog-type-editor gamification-editor" onSubmit={saveRule}>
        <div className="catalog-editor-heading"><b>{editor.mode === 'create' ? `Créer un ${editor.label}` : `Modifier « ${form.name} »`}</b><button type="button" className="icon-button" aria-label="Fermer l’éditeur" disabled={Boolean(saving)} onClick={closeEditor}><X size={15} /></button></div>
        <GamificationFields type={editor.type} form={form} updateField={updateField} />
        <div className="catalog-editor-actions">
          <label className="catalog-active-toggle"><input type="checkbox" checked={form.active !== false} onChange={(event) => updateField('active', event.target.checked)} /> Active</label>
          <span />
          <button type="button" className="secondary-button" disabled={Boolean(saving)} onClick={closeEditor}>Annuler</button>
          <button className="primary-button" disabled={Boolean(saving)}><Save size={15} /> {saving === 'save' ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </form>}

      {loading ? <LoadingLine /> : currentRows.length ? <div className="table-scroll"><table><thead><tr>{columnsFor(tab).map((column) => <th key={column.label}>{column.label}</th>)}<th>STATUT</th><th>ACTIONS</th></tr></thead>
        <tbody>{currentRows.map((row) => <tr key={row._id || row.key}>
          {columnsFor(tab).map((column) => <td key={column.label}>{column.render(row)}</td>)}
          <td><StatusTag active={row.active !== false} /></td>
          <td><div className="row-actions">
            <button type="button" className="secondary-button" disabled={Boolean(saving)} onClick={() => openEdit(tab, row)}><Pencil size={13} /> Modifier</button>
            <button type="button" className="secondary-button" disabled={Boolean(saving)} onClick={() => toggleRule(tab, row)}>{row.active === false ? 'Activer' : 'Désactiver'}</button>
            <button type="button" className="danger-button" disabled={Boolean(saving)} onClick={() => deleteRule(tab, row)} aria-label={`Supprimer ${row.name || row.key}`}><Trash2 size={13} /> Supprimer</button>
          </div></td>
        </tr>)}</tbody></table></div>
        : !loading && <EmptyState title="Aucune règle" text={`Créez la première règle de type « ${currentTab.label.toLowerCase()} ».`} />}
    </section>
  </>
}

function columnsFor(tab) {
  if (tab === 'levels') return [
    { label: 'NIVEAU', render: (row) => <div className="module-primary-cell"><b>{row.icon} {row.name}</b><small>{row.key}</small></div> },
    { label: 'SEUIL', render: (row) => <>{Number(row.threshold || 0).toLocaleString('fr-FR')} pts</> },
    { label: 'RANG', render: (row) => row.rank ?? '—' },
    { label: 'AVANTAGES', render: (row) => <span className="table-subtle">{parseBenefits(row.benefits).slice(0, 3).join(' · ') || '—'}</span> },
  ]
  if (tab === 'badges') return [
    { label: 'BADGE', render: (row) => <div className="module-primary-cell"><b>{row.icon} {row.name}</b><small>{row.key}</small></div> },
    { label: 'RARETÉ', render: (row) => <span className="type-label">{RARITY_LABELS[row.rarity] || row.rarity}</span> },
    { label: 'CONDITION', render: (row) => <span className="table-subtle">{OBJECTIVE_LABELS[row.condition?.type] || row.condition?.type || '—'} ≥ {row.condition?.target ?? '—'}</span> },
    { label: 'POINTS', render: (row) => `${Number(row.pointsReward || 0)} pts` },
  ]
  if (tab === 'missions') return [
    { label: 'MISSION', render: (row) => <div className="module-primary-cell"><b>{row.icon} {row.name}</b><small>{row.key}</small></div> },
    { label: 'PÉRIODE', render: (row) => <span className="type-label">{PERIOD_LABELS[row.period] || row.period}</span> },
    { label: 'OBJECTIF', render: (row) => <span className="table-subtle">{OBJECTIVE_LABELS[row.objective?.type] || row.objective?.type || '—'} ≥ {row.objective?.target ?? '—'}</span> },
    { label: 'RÉCOMPENSE', render: (row) => `${Number(row.rewardPoints || 0)} pts` },
  ]
  if (tab === 'challenges') return [
    { label: 'DÉFI', render: (row) => <div className="module-primary-cell"><b>{row.icon} {row.name}</b><small>{row.key}</small></div> },
    { label: 'PORTÉE', render: (row) => <span className="type-label">{SCOPE_LABELS[row.scope] || row.scope}</span> },
    { label: 'OBJECTIF', render: (row) => <span className="table-subtle">{OBJECTIVE_LABELS[row.objectiveType] || row.objectiveType} ≥ {row.target ?? '—'}{row.city ? ` · ${row.city}` : ''}{row.neighborhood ? ` · ${row.neighborhood}` : ''}</span> },
    { label: 'RÉCOMPENSE', render: (row) => `${Number(row.rewardPoints || 0)} pts` },
  ]
  if (tab === 'bonuses') return [
    { label: 'BONUS', render: (row) => <div className="module-primary-cell"><b>{row.icon} {row.name}</b><small>{row.key}</small></div> },
    { label: 'SÉRIE', render: (row) => `${Number(row.threshold || 0)} jours` },
    { label: 'POINTS', render: (row) => `${Number(row.points || 0)} pts` },
    { label: 'ORDRE', render: (row) => row.sortOrder ?? 0 },
  ]
  return [
    { label: 'SAISON', render: (row) => <div className="module-primary-cell"><b>{row.name}</b><small>{row.key}</small></div> },
    { label: 'DÉBUT', render: (row) => formatDate(row.startsAt) },
    { label: 'FIN', render: (row) => formatDate(row.endsAt) },
    { label: 'MULTIPLICATEUR', render: (row) => `× ${Number(row.rewardMultiplier || 1)}` },
  ]
}

function GamificationFields({ type, form, updateField }) {
  const text = (name, label, props = {}) => <Field label={label}><input value={form[name] ?? ''} onChange={(event) => updateField(name, event.target.value)} {...props} /></Field>
  const number = (name, label, props = {}) => <Field label={label}><input type="number" value={form[name] ?? ''} onChange={(event) => updateField(name, event.target.value)} {...props} /></Field>
  return <div className="catalog-type-fields gamification-fields">
    {text('key', 'Clé technique', { required: true, maxLength: 40, placeholder: 'ex. gold_2026', disabled: false })}
    {text('name', 'Nom affiché', { required: true, maxLength: 100 })}
    {type !== 'seasons' && text('icon', 'Icône (emoji)', { maxLength: 16 })}
    {type === 'levels' && <>
      <Field label="Couleur"><input type="color" className="gamification-color" value={form.color || '#16a34a'} onChange={(event) => updateField('color', event.target.value)} /></Field>
      {number('rank', 'Rang', { min: 1, max: 99, required: true })}
      {number('threshold', 'Seuil de points', { min: 0, max: 10000000, required: true })}
      <Field label="Avantages (séparés par des virgules)" wide><textarea rows="2" value={form.benefits || ''} onChange={(event) => updateField('benefits', event.target.value)} placeholder="Badge Gold, Offres anticipées" /></Field>
    </>}
    {type === 'badges' && <>
      <Field label="Rareté"><select value={form.rarity} onChange={(event) => updateField('rarity', event.target.value)}>{Object.entries(RARITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Condition"><select value={form.conditionType} onChange={(event) => updateField('conditionType', event.target.value)}>{BADGE_OBJECTIVES.map((value) => <option key={value} value={value}>{OBJECTIVE_LABELS[value] || value}</option>)}</select></Field>
      {number('conditionTarget', 'Cible de la condition', { min: 1, max: 10000, required: true })}
      {number('pointsReward', 'Points offerts', { min: 0, max: 10000 })}
      {number('sortOrder', 'Ordre d’affichage', { min: 0, max: 9999 })}
      <Field label="Description" wide><textarea rows="2" maxLength={300} value={form.description || ''} onChange={(event) => updateField('description', event.target.value)} /></Field>
    </>}
    {type === 'missions' && <>
      <Field label="Période"><select value={form.period} onChange={(event) => updateField('period', event.target.value)}>{Object.entries(PERIOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Objectif"><select value={form.objectiveType} onChange={(event) => updateField('objectiveType', event.target.value)}>{MISSION_OBJECTIVES.map((value) => <option key={value} value={value}>{OBJECTIVE_LABELS[value] || value}</option>)}</select></Field>
      {number('objectiveTarget', 'Cible de l’objectif', { min: 1, max: 10000, required: true })}
      {number('rewardPoints', 'Points de récompense', { min: 1, max: 10000, required: true })}
      {text('seasonKey', 'Clé de saison (optionnel)', { maxLength: 40, placeholder: 'season-2026-q4' })}
      {number('sortOrder', 'Ordre d’affichage', { min: 0, max: 9999 })}
      <Field label="Date de début"><input type="date" value={form.startsAt || ''} onChange={(event) => updateField('startsAt', event.target.value)} /></Field>
      <Field label="Date de fin"><input type="date" value={form.expiresAt || ''} onChange={(event) => updateField('expiresAt', event.target.value)} /></Field>
      <Field label="Description" wide><textarea rows="2" maxLength={300} value={form.description || ''} onChange={(event) => updateField('description', event.target.value)} /></Field>
    </>}
    {type === 'challenges' && <>
      <Field label="Portée"><select value={form.scope} onChange={(event) => updateField('scope', event.target.value)}>{Object.entries(SCOPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Objectif"><select value={form.objectiveType} onChange={(event) => updateField('objectiveType', event.target.value)}>{CHALLENGE_OBJECTIVES.map((value) => <option key={value} value={value}>{OBJECTIVE_LABELS[value] || value}</option>)}</select></Field>
      {number('target', 'Cible', { min: 1, max: 10000, required: true })}
      {number('rewardPoints', 'Points de récompense', { min: 1, max: 10000, required: true })}
      {text('companyId', 'Identifiant commerçant (optionnel)', { maxLength: 40 })}
      {text('city', 'Ville (optionnel)', { maxLength: 100 })}
      {text('neighborhood', 'Quartier (optionnel)', { maxLength: 100 })}
      <Field label="Date de début"><input type="date" value={form.startsAt || ''} onChange={(event) => updateField('startsAt', event.target.value)} /></Field>
      <Field label="Date de fin"><input type="date" value={form.expiresAt || ''} onChange={(event) => updateField('expiresAt', event.target.value)} /></Field>
      <Field label="Description" wide><textarea rows="2" maxLength={300} value={form.description || ''} onChange={(event) => updateField('description', event.target.value)} /></Field>
    </>}
    {type === 'bonuses' && <>
      {number('threshold', 'Jours de série requis', { min: 1, max: 3650, required: true })}
      {number('points', 'Points du bonus', { min: 1, max: 10000, required: true })}
      {number('sortOrder', 'Ordre d’affichage', { min: 0, max: 9999 })}
      <Field label="Description" wide><textarea rows="2" maxLength={300} value={form.description || ''} onChange={(event) => updateField('description', event.target.value)} /></Field>
    </>}
    {type === 'seasons' && <>
      <Field label="Date de début"><input type="date" required value={form.startsAt || ''} onChange={(event) => updateField('startsAt', event.target.value)} /></Field>
      <Field label="Date de fin"><input type="date" required value={form.endsAt || ''} onChange={(event) => updateField('endsAt', event.target.value)} /></Field>
      {number('rewardMultiplier', 'Multiplicateur de récompense', { min: 1, max: 5, step: 0.1 })}
      <Field label="Description" wide><textarea rows="2" maxLength={300} value={form.description || ''} onChange={(event) => updateField('description', event.target.value)} /></Field>
    </>}
    {type === 'badges' && <span className="gamification-hint"><Check size={13} /> Un badge déjà obtenu reste acquis si la règle est désactivée.</span>}
  </div>
}
