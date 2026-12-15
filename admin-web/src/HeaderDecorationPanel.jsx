import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Clock3, Image, Pencil, Plus, RefreshCw, Save, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { API_BASE, apiRequest, uploadAttachment } from './api'

const FIT_OPTIONS = [
  { value: 'cover', label: 'Remplir le cadre' },
  { value: 'contain', label: 'Voir tout le visuel' },
  { value: 'stretch', label: 'Étirer' },
]

const STATUS_LABELS = {
  active: 'Diffusée',
  scheduled: 'Planifiée',
  expired: 'Expirée',
  inactive: 'Désactivée',
}

const EMPTY_DRAFT = {
  _id: '',
  name: '',
  imageUrl: '',
  mediaType: 'image',
  displayMode: 'cover',
  fit: 'cover',
  widthPercent: 100,
  heightPercent: 100,
  offsetXPercent: 0,
  offsetYPercent: 0,
  opacity: 1,
  rotateDeg: 0,
  startAt: '',
  endAt: '',
  isActive: true,
  sortOrder: 0,
}

const LAYOUT_PRESETS = [
  { label: 'Bandeau haut', values: { widthPercent: 100, heightPercent: 55, offsetXPercent: 0, offsetYPercent: -48, rotateDeg: 0, fit: 'cover' } },
  { label: 'Bandeau bas', values: { widthPercent: 100, heightPercent: 55, offsetXPercent: 0, offsetYPercent: 48, rotateDeg: 0, fit: 'cover' } },
  { label: 'Coin droit', values: { widthPercent: 48, heightPercent: 120, offsetXPercent: 42, offsetYPercent: -10, rotateDeg: 0, fit: 'contain' } },
  { label: 'Centre', values: { widthPercent: 62, heightPercent: 115, offsetXPercent: 0, offsetYPercent: 0, rotateDeg: 0, fit: 'contain' } },
]

function toLocalInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function upcomingWindow(month, startDay, endDay) {
  const now = new Date()
  let year = now.getFullYear()
  const start = new Date(year, month - 1, startDay, 0, 0, 0)
  if (start.getTime() < now.getTime()) {
    year += 1
  }
  const from = new Date(year, month - 1, startDay, 0, 0, 0)
  const to = new Date(year, month - 1, endDay, 23, 59, 59)
  return { startAt: toLocalInput(from), endAt: toLocalInput(to) }
}

const QUICK_PERIODS = [
  { label: 'Noël', month: 12, startDay: 18, endDay: 27 },
  { label: 'Saint-Valentin', month: 2, startDay: 7, endDay: 15 },
  { label: 'Halloween', month: 10, startDay: 24, endDay: 31 },
  { label: 'Nouvel An', month: 12, startDay: 29, endDay: 4 },
]

function resolvePreviewMedia(value) {
  const image = String(value || '').trim()
  if (!image) return ''
  if (/^https?:\/\//i.test(image)) {
    if (!image.includes('/uploads/')) return image
    try { return `${API_BASE}${new URL(image).pathname}${new URL(image).search}` } catch { return image }
  }
  return `${API_BASE}${image.startsWith('/') ? image : `/${image}`}`
}

function dateLabel(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function periodLabel(item) {
  if (!item.startAt && !item.endAt) return 'Toujours'
  if (item.startAt && item.endAt) return `Du ${dateLabel(item.startAt)} au ${dateLabel(item.endAt)}`
  if (item.startAt) return `À partir du ${dateLabel(item.startAt)}`
  return `Jusqu’au ${dateLabel(item.endAt)}`
}

function localizedStatus(item) {
  if (!item.isActive) return 'inactive'
  const now = Date.now()
  if (item.startAt && new Date(item.startAt).getTime() > now) return 'scheduled'
  if (item.endAt && new Date(item.endAt).getTime() <= now) return 'expired'
  return 'active'
}

function previewImageStyle(draft) {
  const opacity = Math.max(0.05, Math.min(1, Number(draft.opacity) || 1))
  const fit = draft.fit === 'contain' ? 'contain' : draft.fit === 'stretch' ? 'fill' : 'cover'
  const rotate = Number(draft.rotateDeg) || 0
  if (draft.displayMode !== 'custom') {
    return {
      position: 'absolute',
      inset: 0,
      width: '100%',
      height: '100%',
      objectFit: fit,
      opacity,
      transform: `rotate(${rotate}deg)`,
    }
  }
  const width = Math.max(5, Math.min(200, Number(draft.widthPercent) || 100))
  const height = Math.max(5, Math.min(300, Number(draft.heightPercent) || 100))
  const offsetX = Math.max(-100, Math.min(100, Number(draft.offsetXPercent) || 0))
  const offsetY = Math.max(-100, Math.min(100, Number(draft.offsetYPercent) || 0))
  return {
    position: 'absolute',
    width: `${width}%`,
    height: `${height}%`,
    left: `calc(${50 - (width / 2) + offsetX}%)`,
    top: `calc(${50 - (height / 2) + offsetY}%)`,
    maxWidth: 'none',
    objectFit: fit,
    opacity,
    transform: `rotate(${rotate}deg)`,
  }
}

function RangeField({ label, value, min, max, step = 1, unit = '%', onChange }) {
  return (
    <label className="header-deco-range">
      <span>{label}<b>{value}{unit}</b></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(event.target.value)} />
      <input className="header-deco-range-number" type="number" min={min} max={max} step={step} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

function ErrorBanner({ message }) {
  if (!message) return null
  return <div className="error-banner" role="alert"><AlertTriangle size={15} /><span>{message}</span></div>
}

function StatusTag({ status }) {
  const tone = status === 'active' ? 'good' : status === 'expired' ? 'attention' : 'neutral'
  return <span className={`status-tag ${tone}`}><i />{STATUS_LABELS[status] || status}</span>
}

export default function HeaderDecorationPanel({ tokenUser }) {
  const [decorations, setDecorations] = useState([])
  const [draft, setDraft] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function load() {
    if (!tokenUser) return
    setLoading(true)
    try {
      const token = await tokenUser.getIdToken()
      const result = await apiRequest('/admin/header-decorations', { token })
      setDecorations(Array.isArray(result.data) ? result.data : [])
      setError('')
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [tokenUser])

  function editDecoration(item) {
    setError('')
    setNotice('')
    if (!item) {
      setDraft({ ...EMPTY_DRAFT })
      return
    }
    setDraft({
      ...EMPTY_DRAFT,
      ...item,
      startAt: toLocalInput(item.startAt),
      endAt: toLocalInput(item.endAt),
      opacity: Number(item.opacity) || 1,
      widthPercent: Number(item.widthPercent) || 100,
      heightPercent: Number(item.heightPercent) || 100,
      offsetXPercent: Number(item.offsetXPercent) || 0,
      offsetYPercent: Number(item.offsetYPercent) || 0,
      rotateDeg: Number(item.rotateDeg) || 0,
      sortOrder: Number(item.sortOrder) || 0,
    })
  }

  function patchDraft(values) {
    setDraft((current) => (current ? { ...current, ...values } : current))
  }

  async function uploadMedia(event) {
    const file = event.target.files?.[0]
    if (!file || !tokenUser) return
    setUploading(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await uploadAttachment('/admin/header-decorations/media', { token, file, fieldName: 'media' })
      const media = result.data || {}
      patchDraft({
        imageUrl: media.url || '',
        mediaType: media.mediaType === 'gif' ? 'gif' : 'image',
        name: draft?.name ? draft.name : file.name.replace(/\.[^.]+$/, '').slice(0, 80),
      })
      setNotice('Média importé. Ajustez la taille et l’emplacement puis enregistrez.')
    } catch (uploadError) {
      setError(uploadError.message)
    } finally {
      setUploading(false)
      event.target.value = ''
    }
  }

  async function saveDecoration(event) {
    event.preventDefault()
    if (!draft || busy || !tokenUser) return
    setBusy(true)
    setError('')
    try {
      const payload = {
        name: draft.name,
        imageUrl: draft.imageUrl,
        mediaType: draft.mediaType,
        displayMode: draft.displayMode,
        fit: draft.fit,
        widthPercent: Number(draft.widthPercent),
        heightPercent: Number(draft.heightPercent),
        offsetXPercent: Number(draft.offsetXPercent),
        offsetYPercent: Number(draft.offsetYPercent),
        opacity: Number(draft.opacity),
        rotateDeg: Number(draft.rotateDeg),
        startAt: draft.startAt ? new Date(draft.startAt).toISOString() : null,
        endAt: draft.endAt ? new Date(draft.endAt).toISOString() : null,
        isActive: Boolean(draft.isActive),
        sortOrder: Number(draft.sortOrder) || 0,
      }
      const token = await tokenUser.getIdToken()
      const editing = Boolean(draft._id)
      await apiRequest(
        editing ? `/admin/header-decorations/${encodeURIComponent(draft._id)}` : '/admin/header-decorations',
        { token, method: editing ? 'PATCH' : 'POST', body: payload },
      )
      setDraft(null)
      setNotice(editing ? 'Décoration modifiée.' : 'Décoration créée.')
      await load()
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setBusy(false)
    }
  }

  async function deleteDecoration(item) {
    if (busy || !tokenUser || !window.confirm(`Supprimer la décoration « ${item.name} » ?`)) return
    setBusy(true)
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      await apiRequest(`/admin/header-decorations/${encodeURIComponent(item._id)}`, { token, method: 'DELETE' })
      if (draft?._id === item._id) setDraft(null)
      setNotice('Décoration supprimée.')
      await load()
    } catch (deleteError) {
      setError(deleteError.message)
    } finally {
      setBusy(false)
    }
  }

  const previewUrl = draft?.imageUrl ? resolvePreviewMedia(draft.imageUrl) : ''
  const previewStyle = draft ? previewImageStyle(draft) : {}

  return (
    <section className="header-deco-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">ACCUEIL</div>
          <h1>Décoration d’en-tête</h1>
          <p>Ajoutez une image ou un GIF sur l’en-tête violet de l’accueil pour Noël, la Saint-Valentin ou vos autres événements.</p>
        </div>
        <div className="page-heading-actions">
          <button className="primary-button" type="button" onClick={() => editDecoration(null)} disabled={busy}><Plus size={15} /> Nouvelle décoration</button>
          <button className="secondary-button" type="button" onClick={() => { setNotice(''); load() }} disabled={loading || busy}><RefreshCw size={15} /> Actualiser</button>
        </div>
      </div>

      <ErrorBanner message={error} />
      {notice && <div className="success-notice" role="status"><Check size={15} /> {notice}</div>}

      {draft && (
        <form className="header-deco-editor" onSubmit={saveDecoration}>
          <div className="header-deco-editor-head">
            <div>
              <span className="header-deco-kicker">{draft._id ? 'Modifier la décoration' : 'Nouvelle décoration'}</span>
              <b>{draft.name || 'Décoration d’en-tête'}</b>
            </div>
            <button type="button" className="icon-button" aria-label="Fermer" title="Fermer" disabled={busy} onClick={() => setDraft(null)}><X size={16} /></button>
          </div>

          <div className="header-deco-editor-body">
            <div className="header-deco-form">
              <div className="header-deco-block">
                <h3><Image size={15} /> Visuel</h3>
                <div className="header-deco-fields">
                  <label className="header-deco-span-2">Nom de la décoration
                    <input required maxLength={80} placeholder="Guirlande de Noël" value={draft.name} onChange={(event) => patchDraft({ name: event.target.value })} />
                  </label>
                  <label className="header-deco-span-2">Importer une image ou un GIF
                    <span className="header-deco-upload">
                      <Upload size={15} />
                      <span>{uploading ? 'Import en cours…' : 'PNG, JPG, WEBP ou GIF (max 50 Mo)'}</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploading || busy} onChange={uploadMedia} />
                    </span>
                  </label>
                  <label className="header-deco-span-2">Ou URL du média
                    <input type="text" inputMode="url" maxLength={2048} placeholder="https://…/decoration.gif" value={draft.imageUrl} onChange={(event) => patchDraft({ imageUrl: event.target.value, mediaType: /\.gif(\?|#|$)/i.test(event.target.value) ? 'gif' : draft.mediaType })} />
                  </label>
                  <label>Format
                    <span className="header-deco-segmented header-deco-span-2">
                      <button type="button" className={draft.mediaType === 'image' ? 'active' : ''} onClick={() => patchDraft({ mediaType: 'image' })}>Image fixe</button>
                      <button type="button" className={draft.mediaType === 'gif' ? 'active' : ''} onClick={() => patchDraft({ mediaType: 'gif' })}>GIF animé</button>
                    </span>
                  </label>
                </div>
              </div>

              <div className="header-deco-block">
                <h3><Sparkles size={15} /> Taille et emplacement</h3>
                <div className="header-deco-segmented header-deco-mode">
                  <button type="button" className={draft.displayMode === 'cover' ? 'active' : ''} onClick={() => patchDraft({ displayMode: 'cover', fit: 'cover' })}>Remplit l’en-tête</button>
                  <button type="button" className={draft.displayMode === 'custom' ? 'active' : ''} onClick={() => patchDraft({ displayMode: 'custom' })}>Taille et position personnalisées</button>
                </div>
                {draft.displayMode === 'custom' && (
                  <>
                    <div className="header-deco-presets">
                      {LAYOUT_PRESETS.map((preset) => (
                        <button key={preset.label} type="button" className="header-deco-chip" onClick={() => patchDraft(preset.values)}>{preset.label}</button>
                      ))}
                    </div>
                    <div className="header-deco-fields">
                      <label>Cadrage dans la zone
                        <select value={draft.fit} onChange={(event) => patchDraft({ fit: event.target.value })}>
                          {FIT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                      </label>
                      <RangeField label="Largeur" value={draft.widthPercent} min={5} max={200} onChange={(value) => patchDraft({ widthPercent: Number(value) })} />
                      <RangeField label="Hauteur" value={draft.heightPercent} min={5} max={300} onChange={(value) => patchDraft({ heightPercent: Number(value) })} />
                      <RangeField label="Décalage horizontal" value={draft.offsetXPercent} min={-100} max={100} onChange={(value) => patchDraft({ offsetXPercent: Number(value) })} />
                      <RangeField label="Décalage vertical" value={draft.offsetYPercent} min={-100} max={100} onChange={(value) => patchDraft({ offsetYPercent: Number(value) })} />
                      <RangeField label="Rotation" value={draft.rotateDeg} min={-180} max={180} unit="°" onChange={(value) => patchDraft({ rotateDeg: Number(value) })} />
                    </div>
                  </>
                )}
                <div className="header-deco-fields">
                  <RangeField label="Opacité" value={Math.round((Number(draft.opacity) || 1) * 100)} min={5} max={100} onChange={(value) => patchDraft({ opacity: Math.max(5, Math.min(100, Number(value))) / 100 })} />
                </div>
              </div>

              <div className="header-deco-block">
                <h3><Clock3 size={15} /> Période d’affichage</h3>
                <div className="header-deco-presets">
                  <button type="button" className="header-deco-chip" onClick={() => patchDraft({ startAt: '', endAt: '' })}>Toujours</button>
                  {QUICK_PERIODS.map((period) => (
                    <button key={period.label} type="button" className="header-deco-chip" onClick={() => patchDraft(upcomingWindow(period.month, period.startDay, period.endDay))}>
                      {period.label}
                    </button>
                  ))}
                </div>
                <div className="header-deco-fields">
                  <label>Début
                    <input type="datetime-local" value={draft.startAt} onChange={(event) => patchDraft({ startAt: event.target.value })} />
                  </label>
                  <label>Fin
                    <input type="datetime-local" value={draft.endAt} onChange={(event) => patchDraft({ endAt: event.target.value })} />
                  </label>
                  <label>Priorité (plus petit = premier)
                    <input type="number" min="0" max="10000" step="1" value={draft.sortOrder} onChange={(event) => patchDraft({ sortOrder: Number(event.target.value) })} />
                  </label>
                </div>
                <p className="header-deco-hint">Sans date, la décoration reste affichée tant qu’elle est active. Si plusieurs décorations sont actives en même temps, celle avec la plus petite priorité est affichée.</p>
              </div>
            </div>

            <aside className="header-deco-preview-panel">
              <div className="header-deco-preview-title">
                <span>Aperçu en direct</span>
                <small>{draft.displayMode === 'cover' ? 'Remplit l’en-tête' : `Taille ${draft.widthPercent}% × ${draft.heightPercent}%`}</small>
              </div>
              <div className="header-deco-phone">
                <div className="header-deco-preview-header">
                  {previewUrl ? (
                    <img className="header-deco-preview-media" style={previewStyle} src={previewUrl} alt="Aperçu de la décoration" />
                  ) : (
                    <div className="header-deco-preview-empty"><Image size={22} /><span>Ajoutez une image ou un GIF</span></div>
                  )}
                  <div className="header-deco-preview-content">
                    <span className="header-deco-preview-avatar">d</span>
                    <div className="header-deco-preview-copy"><small>Bonjour !</small><strong>don</strong></div>
                    <span className="header-deco-preview-bell">🔔</span>
                  </div>
                </div>
                <div className="header-deco-preview-page">
                  <span /><span /><span />
                </div>
              </div>
              <div className="header-deco-preview-meta">
                <span><b>Mode</b>{draft.displayMode === 'cover' ? 'En-tête complet' : 'Personnalisé'}</span>
                <span><b>Format</b>{draft.mediaType === 'gif' ? 'GIF animé' : 'Image'}</span>
                <span><b>Opacité</b>{Math.round((Number(draft.opacity) || 1) * 100)} %</span>
                <span><b>Période</b>{draft.startAt || draft.endAt ? 'Programmée' : 'Toujours'}</span>
              </div>
            </aside>
          </div>

          <div className="header-deco-editor-actions">
            <label className="catalog-active-toggle"><input type="checkbox" checked={draft.isActive} onChange={(event) => patchDraft({ isActive: event.target.checked })} /> Afficher dans l’application</label>
            <span />
            <button type="button" className="secondary-button" disabled={busy || uploading} onClick={() => setDraft(null)}>Annuler</button>
            <button type="submit" className="primary-button" disabled={busy || uploading || !draft.imageUrl}><Save size={15} /> {busy ? 'Enregistrement…' : 'Enregistrer'}</button>
          </div>
        </form>
      )}

      <section className="panel table-panel header-deco-table">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>VISUEL</th>
                <th>DÉCORATION</th>
                <th>PÉRIODE</th>
                <th>STATUT</th>
                <th>PRIORITÉ</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {decorations.map((item) => {
                const status = localizedStatus(item)
                return (
                  <tr key={item._id}>
                    <td>
                      <div className="header-deco-thumb">
                        {item.imageUrl ? <img src={resolvePreviewMedia(item.imageUrl)} alt="" /> : <Image size={16} />}
                      </div>
                    </td>
                    <td>
                      <div className="module-primary-cell">
                        <b>{item.name}</b>
                        <small>{item.mediaType === 'gif' ? 'GIF animé' : 'Image'} · {item.displayMode === 'custom' ? 'Personnalisé' : 'En-tête complet'}</small>
                      </div>
                    </td>
                    <td><span className="table-subtle">{periodLabel(item)}</span></td>
                    <td><StatusTag status={status} /></td>
                    <td>{item.sortOrder ?? 0}</td>
                    <td>
                      <div className="catalog-row-actions">
                        <button type="button" className="icon-button" title="Modifier" aria-label={`Modifier ${item.name}`} disabled={busy} onClick={() => editDecoration(item)}><Pencil size={15} /></button>
                        <button type="button" className="icon-button" title="Supprimer" aria-label={`Supprimer ${item.name}`} disabled={busy} onClick={() => deleteDecoration(item)}><Trash2 size={15} /></button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {loading && <tr><td colSpan="6"><div className="loading-line"><span className="spinner small" />Chargement des décorations…</div></td></tr>}
              {!loading && !decorations.length && <tr><td colSpan="6">Aucune décoration d’en-tête pour le moment.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  )
}
