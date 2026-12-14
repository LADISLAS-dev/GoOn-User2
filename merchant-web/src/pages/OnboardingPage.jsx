import { useEffect, useState } from 'react'
import { ArrowRight, Check, CheckCircle2, CircleDashed, RefreshCw, Rocket, ShieldCheck, SkipForward } from 'lucide-react'
import { apiRequest, tokenFor } from '../api'
import { number } from '../format'
import { Badge, EmptyState, ErrorBanner, LoadingLine, PageHeading, Panel, ProgressBar } from '../components/ui'
import { progressPercent } from '../growthFormat'

const CTA_BY_STEP = {
  catalog: 'insights',
  reward: 'rewards',
  campaign: 'campaigns',
  notifications: 'notifications',
  launch: 'dashboard',
}

export default function OnboardingPage({ tokenUser, company, onNavigate }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    tokenFor(tokenUser)
      .then((token) => apiRequest(`/growth/merchant/${encodeURIComponent(company._id)}/onboarding`, { token }))
      .then((result) => { if (active) { setData(result.data); setError('') } })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, company._id, revision])

  async function updateStep(step, status) {
    if (busy) return
    setBusy(`${step}:${status}`)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/growth/merchant/${encodeURIComponent(company._id)}/onboarding`, {
        token,
        method: 'PATCH',
        body: { step, status },
      })
      setData(result.data)
      setNotice(status === 'skipped' ? 'Étape ignorée. Vous pouvez la reprendre plus tard.' : 'Étape marquée comme terminée.')
    } catch (updateError) {
      setError(updateError.message)
    } finally {
      setBusy('')
    }
  }

  async function skipAll() {
    if (busy) return
    setBusy('all')
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/growth/merchant/${encodeURIComponent(company._id)}/onboarding`, {
        token,
        method: 'PATCH',
        body: { skipAll: true },
      })
      setData(result.data)
      setNotice('Toutes les étapes restantes sont ignorées. La checklist reste accessible.')
    } catch (updateError) {
      setError(updateError.message)
    } finally {
      setBusy('')
    }
  }

  const steps = Array.isArray(data?.steps) ? data.steps : []
  const checklist = Array.isArray(data?.checklist) ? data.checklist : []
  const percent = progressPercent(data?.progress)
  const completed = Number(data?.progress?.completed || 0)
  const skipped = Number(data?.progress?.skipped || 0)

  return <>
    <PageHeading
      eyebrow="LANCEMENT"
      title="Préparer votre commerce"
      description="Une checklist guidée pour publier un commerce complet. Chaque étape peut être ignorée et reprise plus tard."
      action={<div className="page-heading-actions">
        <button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
        <button type="button" className="secondary-button" onClick={skipAll} disabled={Boolean(busy) || !steps.length}><SkipForward size={15} /> Tout ignorer</button>
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status"><Check size={16} /><span>{notice}</span></div>}
    {loading && !data && <LoadingLine label="Chargement de la checklist…" />}
    {!loading && !data && !error && <EmptyState icon={Rocket} title="Checklist indisponible" text="Réessayez dans un instant." />}

    {data && <>
      <Panel eyebrow="PROGRESSION" title={`${percent} % du lancement`} action={<Badge tone={percent === 100 ? 'good' : 'info'}>{percent === 100 ? 'Prêt à lancer' : 'En cours'}</Badge>}>
        <ProgressBar value={percent} label="Progression du lancement" />
        <div className="detail-grid" style={{ marginTop: 16 }}>
          <div className="detail-item"><small>Terminées</small><b>{number(completed)}</b></div>
          <div className="detail-item"><small>Ignorées</small><b>{number(skipped)}</b></div>
          <div className="detail-item"><small>Restantes</small><b>{number(Math.max(0, steps.length - completed - skipped))}</b></div>
          <div className="detail-item"><small>Étapes</small><b>{number(steps.length)}</b></div>
        </div>
        {percent === 100 && <div className="success-banner" role="status" style={{ marginTop: 14 }}><ShieldCheck size={16} /><span>La checklist est complète. Vérifiez les informations publiques avant l’ouverture.</span></div>}
      </Panel>

      <div className="split-grid">
        <Panel eyebrow="PARCOURS" title="Les étapes du lancement">
          <div className="list">
            {steps.map((step, index) => {
              const done = step.status === 'completed'
              const skippedStep = step.status === 'skipped'
              const target = CTA_BY_STEP[step.key]
              return <div className="list-row" key={step.key} style={{ alignItems: 'flex-start' }}>
                <span className={`metric-icon ${done ? 'good' : skippedStep ? 'warning' : 'info'}`} aria-hidden="true">
                  {done ? <CheckCircle2 size={17} /> : <CircleDashed size={17} />}
                </span>
                <span className="grow">
                  <b>{index + 1}. {step.label}</b>
                  <small>{step.description}</small>
                  <div className="inline-actions" style={{ marginTop: 7 }}>
                    <Badge tone={done ? 'good' : skippedStep ? 'warning' : 'neutral'}>{done ? 'Terminée' : skippedStep ? 'Ignorée' : 'À faire'}</Badge>
                    {target && <button type="button" className="link-button" onClick={() => onNavigate?.(target)}>Ouvrir<ArrowRight size={13} /></button>}
                  </div>
                </span>
                <span className="inline-actions">
                  {!done && <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={() => updateStep(step.key, 'completed')}><Check size={14} /> Fait</button>}
                  {!done && !skippedStep && <button type="button" className="link-button" disabled={Boolean(busy)} onClick={() => updateStep(step.key, 'skipped')}><SkipForward size={13} /> Ignorer</button>}
                </span>
              </div>
            })}
          </div>
        </Panel>

        <Panel eyebrow="DONNÉES RÉELLES" title="État du commerce">
          <div className="list">
            {checklist.map((item) => <div className="list-row" key={item.key}>
              <span className={`metric-icon ${item.complete ? 'good' : 'warning'}`} aria-hidden="true">{item.complete ? <Check size={16} /> : <CircleDashed size={16} />}</span>
              <span className="grow"><b>{item.label}</b><small>{item.complete ? 'Vérifié' : 'À compléter'}</small></span>
              <span className="table-subtle">{item.value || '—'}</span>
            </div>)}
          </div>
          <p className="table-subtle" style={{ marginTop: 12 }}><ShieldCheck size={14} aria-hidden="true" /> Les statuts viennent de votre fiche, de votre catalogue et de vos réglages. Aucun statut n’est inventé.</p>
        </Panel>
      </div>
    </>}
  </>
}
