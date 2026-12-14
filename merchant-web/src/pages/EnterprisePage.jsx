import { useEffect, useMemo, useState } from 'react'
import {
  Activity, AlertTriangle, BarChart3, Building2, Check, Download,
  GitBranch, Lightbulb, Play, Plus, RefreshCw, Sparkles, Target, Trash2, TrendingUp,
} from 'lucide-react'
import { API_BASE, apiRequest, tokenFor } from '../api'
import { dayLabel, money, number, percent, shortDate, trendTone } from '../format'
import { Badge, EmptyState, ErrorBanner, Field, LoadingLine, Modal, PageHeading, Panel, ProgressBar, StatCard } from '../components/ui'
import { LineChart } from '../components/charts'
import {
  ACTION_TYPES, CONDITION_FIELDS, OPERATORS, TRIGGER_TYPES,
  actionTypeLabel, buildWorkflowPayload, canRunWorkflow, conditionFieldLabel, conditionSummary,
  forecastPoints, forecastSummary, goalMetricLabel, goalProgress, goalTone, isQueuedAction,
  newIdempotencyKey, operatorLabel, validateWorkflowForm, workflowStatusLabel, workflowStatusTone,
} from '../enterpriseFormat'

const TABS = [
  { key: 'overview', label: 'Performance', icon: BarChart3 },
  { key: 'goals', label: 'Objectifs', icon: Target },
  { key: 'forecasts', label: 'Prévisions', icon: TrendingUp },
  { key: 'automations', label: 'Automations', icon: GitBranch },
  { key: 'insights', label: 'Insights & santé', icon: Lightbulb },
  { key: 'copilot', label: 'Copilote IA', icon: Sparkles },
]

const GOAL_METRICS = ['revenue', 'orders', 'customers', 'retention', 'health_score', 'rewards', 'appointments', 'campaigns']
const SAMPLE_CONTEXT = {
  segment: 'gold', days_since_purchase: 35, total_orders: 3, lifetime_points: 500,
  health_score: 55, city: '', reward_redemptions: 1, average_basket_minor: 1500,
}

const EMPTY_GOAL = { title: '', description: '', metric: 'revenue', targetValue: '', unit: 'number', deadline: '', rewardPoints: 0 }

function emptyWorkflow() {
  return {
    _id: '', name: '', description: '', status: 'draft', triggerType: 'manual',
    conditions: [{ field: 'days_since_purchase', operator: 'gte', value: 30 }],
    actions: [{ type: 'create_task', title: 'Relancer le client', message: '', delayMinutes: 0 }],
  }
}

function toWorkflowForm(workflow) {
  return {
    _id: workflow._id,
    name: workflow.name || '',
    description: workflow.description || '',
    status: workflow.status || 'draft',
    triggerType: workflow.trigger?.type || 'manual',
    conditions: (workflow.conditions || []).map((row) => ({ field: row.field, operator: row.operator, value: row.value })),
    actions: (workflow.actions || []).map((row) => ({ type: row.type, title: row.title || '', message: row.message || '', delayMinutes: Number(row.delayMinutes) || 0 })),
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export default function EnterprisePage({ tokenUser, company }) {
  const [tab, setTab] = useState('overview')
  const [data, setData] = useState(null)
  const [workflows, setWorkflows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState('')
  const [exportFormat, setExportFormat] = useState('pdf')

  const [goalModal, setGoalModal] = useState(false)
  const [goalForm, setGoalForm] = useState(EMPTY_GOAL)
  const [goalError, setGoalError] = useState('')

  const [workflowModal, setWorkflowModal] = useState(false)
  const [workflowForm, setWorkflowForm] = useState(emptyWorkflow())
  const [workflowError, setWorkflowError] = useState('')
  const [simulation, setSimulation] = useState(null)
  const [runs, setRuns] = useState([])
  const [runsFor, setRunsFor] = useState('')
  const [runTarget, setRunTarget] = useState(null)
  const [runConfirmed, setRunConfirmed] = useState(false)
  const [runKey, setRunKey] = useState('')

  const [question, setQuestion] = useState('')
  const [copilot, setCopilot] = useState(null)
  const [copilotError, setCopilotError] = useState('')

  const base = `/enterprise/merchant/${encodeURIComponent(company._id)}`
  const currency = company.currency || 'USD'

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    tokenFor(tokenUser)
      .then((token) => Promise.all([
        apiRequest(`${base}/overview`, { token }),
        apiRequest(`${base}/workflows`, { token }),
      ]))
      .then(([overviewResult, workflowsResult]) => {
        if (!active) return
        setData(overviewResult.data)
        setWorkflows(Array.isArray(workflowsResult.data) ? workflowsResult.data : [])
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [base, tokenUser, revision])

  const performance = data?.performance || {}
  const health = data?.health || {}
  const comparison = data?.comparison || {}
  const insights = Array.isArray(data?.insights?.insights) ? data.insights.insights : []
  const opportunities = Array.isArray(data?.opportunities) ? data.opportunities : []
  const goals = Array.isArray(data?.goals) ? data.goals : []
  const forecasts = Array.isArray(data?.forecasts?.forecasts) ? data.forecasts.forecasts : []
  const revenueSeries = Array.isArray(data?.series) ? data.series : []
  const revenueForecast = useMemo(() => forecasts.find((row) => row.metric === 'revenue'), [forecasts])

  function refresh(message = '') {
    if (message) setNotice(message)
    setRevision((value) => value + 1)
  }

  async function exportData() {
    if (busy) return
    setBusy('export')
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const response = await fetch(`${API_BASE}${base}/export?format=${encodeURIComponent(exportFormat)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        throw new Error(payload.error || `Export impossible (${response.status})`)
      }
      downloadBlob(await response.blob(), `goon-bi-${new Date().toISOString().slice(0, 10)}.${exportFormat}`)
      setNotice(`Export ${exportFormat.toUpperCase()} téléchargé.`)
    } catch (exportError) {
      setError(exportError.message)
    } finally {
      setBusy('')
    }
  }

  function openGoal(goal = null) {
    setGoalForm(goal ? {
      _id: goal._id,
      title: goal.title || '',
      description: goal.description || '',
      metric: goal.metric || 'revenue',
      targetValue: goal.targetValue ?? '',
      unit: goal.unit || 'number',
      deadline: goal.deadline ? new Date(goal.deadline).toISOString().slice(0, 10) : '',
      rewardPoints: goal.rewardPoints || 0,
    } : EMPTY_GOAL)
    setGoalError('')
    setGoalModal(true)
  }

  async function saveGoal(event) {
    event.preventDefault()
    if (!goalForm.title.trim() || !(Number(goalForm.targetValue) > 0)) {
      setGoalError('Renseignez un titre et une cible positive.')
      return
    }
    setBusy('goal-save')
    setGoalError('')
    try {
      const token = await tokenFor(tokenUser)
      const body = {
        title: goalForm.title.trim(),
        description: goalForm.description.trim(),
        metric: goalForm.metric,
        targetValue: Number(goalForm.targetValue),
        unit: goalForm.unit,
        deadline: goalForm.deadline || null,
        rewardPoints: Number(goalForm.rewardPoints) || 0,
      }
      await apiRequest(goalForm._id ? `${base}/goals/${encodeURIComponent(goalForm._id)}` : `${base}/goals`, {
        token, method: goalForm._id ? 'PATCH' : 'POST', body,
      })
      setGoalModal(false)
      refresh(goalForm._id ? 'Objectif mis à jour.' : 'Objectif créé.')
    } catch (saveError) {
      setGoalError(saveError.message)
    } finally {
      setBusy('')
    }
  }

  async function updateGoalStatus(goal, status) {
    if (busy) return
    setBusy(`goal:${goal._id}`)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`${base}/goals/${encodeURIComponent(goal._id)}`, { token, method: 'PATCH', body: { status } })
      refresh(`Objectif ${status === 'completed' ? 'terminé' : status === 'paused' ? 'mis en pause' : 'réactivé'}.`)
    } catch (updateError) {
      setError(updateError.message)
    } finally {
      setBusy('')
    }
  }

  async function syncGoals() {
    if (busy) return
    setBusy('goal-sync')
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`${base}/goals/sync`, { token, method: 'POST' })
      refresh(`${number(result.data?.updated || 0)} objectif(s) actualisé(s), ${number(result.data?.completed || 0)} terminé(s).`)
    } catch (syncError) {
      setError(syncError.message)
    } finally {
      setBusy('')
    }
  }

  function openWorkflow(workflow = null) {
    setWorkflowForm(workflow ? toWorkflowForm(workflow) : emptyWorkflow())
    setWorkflowError('')
    setSimulation(null)
    setRuns([])
    setRunsFor('')
    setWorkflowModal(true)
  }

  function updateCondition(index, patch) {
    setWorkflowForm((form) => ({
      ...form,
      conditions: form.conditions.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    }))
  }

  function updateAction(index, patch) {
    setWorkflowForm((form) => ({
      ...form,
      actions: form.actions.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    }))
  }

  async function saveWorkflow(event) {
    event.preventDefault()
    const validation = validateWorkflowForm(workflowForm)
    if (validation) {
      setWorkflowError(validation)
      return
    }
    setBusy('workflow-save')
    setWorkflowError('')
    try {
      const token = await tokenFor(tokenUser)
      const body = buildWorkflowPayload(workflowForm)
      const result = await apiRequest(workflowForm._id ? `${base}/workflows/${encodeURIComponent(workflowForm._id)}` : `${base}/workflows`, {
        token, method: workflowForm._id ? 'PATCH' : 'POST', body,
      })
      setWorkflowForm(toWorkflowForm(result.data))
      setNotice(workflowForm._id ? 'Workflow mis à jour et versionné.' : 'Workflow créé en brouillon. Il ne s’exécute pas automatiquement.')
      setRevision((value) => value + 1)
    } catch (saveError) {
      setWorkflowError(saveError.message)
    } finally {
      setBusy('')
    }
  }

  async function archiveWorkflow(workflow) {
    if (!window.confirm(`Archiver « ${workflow.name} » ? Il sera mis en pause et ne pourra plus être exécuté.`)) return
    setBusy(`archive:${workflow._id}`)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(`${base}/workflows/${encodeURIComponent(workflow._id)}`, { token, method: 'DELETE' })
      setWorkflowModal(false)
      refresh('Workflow archivé et mis en pause.')
    } catch (archiveError) {
      setError(archiveError.message)
    } finally {
      setBusy('')
    }
  }

  async function simulateWorkflow(workflow) {
    if (busy) return
    setBusy(`simulate:${workflow._id}`)
    setError('')
    setSimulation(null)
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`${base}/workflows/${encodeURIComponent(workflow._id)}/simulate`, {
        token, method: 'POST', body: { context: SAMPLE_CONTEXT },
      })
      setSimulation(result.data)
      setNotice('Simulation terminée. Aucune action réelle n’a été exécutée.')
    } catch (simulateError) {
      setError(simulateError.message)
    } finally {
      setBusy('')
    }
  }

  async function loadRuns(workflow) {
    if (busy) return
    setBusy(`runs:${workflow._id}`)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`${base}/workflows/${encodeURIComponent(workflow._id)}/runs?limit=20`, { token })
      setRuns(Array.isArray(result.data) ? result.data : [])
      setRunsFor(workflow._id)
    } catch (runsError) {
      setError(runsError.message)
    } finally {
      setBusy('')
    }
  }

  function openRun(workflow) {
    setRunTarget(workflow)
    setRunConfirmed(false)
    setRunKey(newIdempotencyKey(`wf-${workflow._id.slice(-6)}`))
  }

  async function executeWorkflow() {
    if (!runTarget || !runConfirmed || busy) return
    setBusy('run')
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`${base}/workflows/${encodeURIComponent(runTarget._id)}/run`, {
        token,
        method: 'POST',
        body: { confirm: true, idempotencyKey: runKey, context: SAMPLE_CONTEXT },
      })
      setRunTarget(null)
      if (result.data?.replayed) setNotice('Cette exécution existait déjà. Aucun doublon créé.')
      else setNotice(`Workflow exécuté : ${number(result.data?.actions?.length || 0)} action(s) traitée(s). Les actions externes restent en file.`)
      setRevision((value) => value + 1)
    } catch (runError) {
      setError(runError.message)
    } finally {
      setBusy('')
    }
  }

  async function askCopilot(event) {
    event.preventDefault()
    if (busy || question.trim().length < 2) return
    setBusy('copilot')
    setCopilotError('')
    setCopilot(null)
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`${base}/copilot`, { token, method: 'POST', body: { question: question.trim() } })
      setCopilot(result.data)
    } catch (copilotFailure) {
      setCopilotError(copilotFailure.message)
    } finally {
      setBusy('')
    }
  }

  return <>
    <PageHeading
      eyebrow="ENTERPRISE INTELLIGENCE"
      title="Business Intelligence"
      description="Performance, objectifs, prévisions et automatisations. Aucune action externe ne part sans votre confirmation."
      action={<div className="inline-actions">
        <select value={exportFormat} aria-label="Format d’export" onChange={(event) => setExportFormat(event.target.value)}>
          <option value="pdf">PDF</option><option value="xls">Excel</option><option value="csv">CSV</option><option value="json">JSON</option>
        </select>
        <button type="button" className="secondary-button" onClick={exportData} disabled={busy === 'export'}><Download size={15} />{busy === 'export' ? 'Export…' : 'Exporter'}</button>
        <button type="button" className="icon-button" aria-label="Actualiser" onClick={() => refresh()} disabled={loading}><RefreshCw size={16} /></button>
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => refresh()} />}
    {notice && <div className="success-banner" role="status"><Check size={16} /><span>{notice}</span></div>}
    {loading && !data && <LoadingLine label="Calcul de votre intelligence d’affaires…" />}
    {!loading && !data && !error && <EmptyState icon={Activity} title="Aucune donnée Enterprise" text="Ajoutez des commandes, rendez-vous ou récompenses pour alimenter votre pilotage." />}

    {data && <>
      <div className="segmented" role="tablist" aria-label="Sections Business Intelligence" style={{ marginBottom: 14 }}>
        {TABS.map((item) => {
          const Icon = item.icon
          return <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={tab === item.key ? 'active' : ''} onClick={() => setTab(item.key)}>
            <Icon size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />{item.label}
          </button>
        })}
      </div>

      {tab === 'overview' && <>
        <div className="metric-grid">
          <StatCard label="Revenu 30 jours" value={money(performance.revenueMinor, currency)} trend={performance.revenueChangePercent} tone="brand" icon={Activity} note="Commandes et rendez-vous encaissés" />
          <StatCard label="Commandes" value={number(performance.orders)} note={`${number(performance.paidOrders)} payées`} icon={BarChart3} />
          <StatCard label="Panier moyen" value={money(performance.averageBasketMinor, currency)} note={`Conversion ${percent(performance.conversionRate)}`} icon={TrendingUp} />
          <StatCard label="Clients" value={number(performance.customers)} note={`${number(performance.newCustomers)} nouveaux sur 90 jours`} icon={Building2} />
          <StatCard label="Santé du commerce" value={`${number(health.score)} / 100`} note={health.grade?.label || '—'} tone={health.score >= 70 ? 'good' : health.score >= 40 ? 'warning' : 'danger'} icon={Target} />
          <StatCard label="Note moyenne" value={performance.averageRating == null ? 'Aucun avis' : `${number(performance.averageRating)} / 5`} note={`${number(performance.rewardsUsed)} récompenses utilisées`} icon={Sparkles} />
        </div>

        <Panel eyebrow="TENDANCE" title="Revenu des 30 derniers jours" action={<span className="panel-meta">{data.cached ? 'Cache 15 min' : 'Calcul frais'}</span>}>
          {revenueSeries.length ? <LineChart
            ariaLabel="Revenu quotidien des trente derniers jours"
            valueFormat={(value) => money(value, currency)}
            series={[{ name: 'Revenu', points: revenueSeries.map((row) => ({ label: dayLabel(row.day), value: row.revenueMinor })) }]}
          /> : <EmptyState icon={TrendingUp} title="Pas encore de série" text="La série apparaîtra après vos premières commandes payées." />}
        </Panel>

        <div className="split-grid">
          <Panel eyebrow="COMPARAISON" title="Votre position">
            {comparison.peers ? <div className="list">
              <div className="list-row"><span className="grow"><b>Commerces comparables</b><small>{comparison.label}</small></span><b>{number(comparison.peers)}</b></div>
              <div className="list-row"><span className="grow"><b>Revenu moyen des pairs</b><small>Agrégé et anonymisé</small></span><b>{money(comparison.peerAverageRevenueMinor, currency)}</b></div>
              <div className="list-row"><span className="grow"><b>Écart à la moyenne</b><small>Votre revenu contre la moyenne</small></span><Badge tone={trendTone(comparison.differencePercent)}>{comparison.differencePercent == null ? '—' : `${comparison.differencePercent > 0 ? '+' : ''}${number(comparison.differencePercent)} %`}</Badge></div>
              <div className="list-row"><span className="grow"><b>Mieux que</b><small>Part des pairs avec un revenu inférieur</small></span><b>{comparison.betterThanPercent == null ? '—' : `${number(comparison.betterThanPercent)} %`}</b></div>
            </div> : <EmptyState icon={Building2} title="Comparaison indisponible" text={comparison.label || 'Pas assez de commerces similaires.'} />}
          </Panel>

          <Panel eyebrow="POINTS FORTS" title="Catégories et heures">
            <div className="list">
              {(data.categories || []).slice(0, 4).map((row) => <div className="list-row" key={row.label}>
                <span className="grow"><b>{row.label}</b><small>{number(row.count)} ventes</small></span><b>{money(row.revenueMinor, currency)}</b>
              </div>)}
              {data.growth?.bestDay && <div className="list-row"><span className="grow"><b>Meilleur jour</b><small>{shortDate(data.growth.bestDay.day)}</small></span><Badge tone="info">{number(data.growth.bestDay.count)} activité(s)</Badge></div>}
              {data.growth?.bestHour && <div className="list-row"><span className="grow"><b>Meilleure heure</b><small>Pic d’activité</small></span><Badge tone="info">{String(data.growth.bestHour.hour).padStart(2, '0')}:00</Badge></div>}
              {!data.categories?.length && !data.growth?.bestDay && <p className="table-subtle">Pas encore assez d’activité pour classer vos catégories.</p>}
            </div>
          </Panel>
        </div>
      </>}

      {tab === 'goals' && <Panel
        eyebrow="OBJECTIFS"
        title="Vos objectifs"
        action={<div className="inline-actions">
          <button type="button" className="secondary-button" onClick={syncGoals} disabled={busy === 'goal-sync'}><RefreshCw size={14} />{busy === 'goal-sync' ? 'Synchronisation…' : 'Actualiser'}</button>
          <button type="button" className="primary-button" onClick={() => openGoal()}><Plus size={15} />Nouvel objectif</button>
        </div>}
      >
        {goals.length ? <div className="list">
          {goals.map((goal) => <div className="list-row" key={goal._id} style={{ alignItems: 'flex-start' }}>
            <span className="grow">
              <b>{goal.title}</b>
              <small>{goalMetricLabel(goal.metric)} · cible {number(goal.targetValue)} · actuel {number(goal.currentValue)}{goal.deadline ? ` · échéance ${shortDate(goal.deadline)}` : ''}</small>
              <ProgressBar value={goalProgress(goal)} max={100} tone={goalTone(goal)} label={`Progression de ${goal.title}`} />
              {goal.description && <small>{goal.description}</small>}
            </span>
            <span className="inline-actions">
              <Badge tone={goalTone(goal)}>{number(goalProgress(goal))} %</Badge>
              <Badge>{goal.status}</Badge>
              <button type="button" className="link-button" onClick={() => openGoal(goal)}>Modifier</button>
              {goal.status === 'active' && <button type="button" className="link-button" onClick={() => updateGoalStatus(goal, 'completed')} disabled={busy === `goal:${goal._id}`}>Terminer</button>}
              {goal.status === 'active' && <button type="button" className="link-button" onClick={() => updateGoalStatus(goal, 'paused')} disabled={busy === `goal:${goal._id}`}>Pause</button>}
              {goal.status === 'paused' && <button type="button" className="link-button" onClick={() => updateGoalStatus(goal, 'active')} disabled={busy === `goal:${goal._id}`}>Reprendre</button>}
            </span>
          </div>)}
        </div> : <EmptyState icon={Target} title="Aucun objectif" text="Fixez une cible de revenu, de clients ou de rétention. La progression est calculée depuis vos données, jamais modifiée automatiquement." />}
      </Panel>}

      {tab === 'forecasts' && <>
        <Panel eyebrow="PRÉVISIONS" title="Ventes des 30 prochains jours" action={<Badge tone="info">Méthode statistique</Badge>}>
          {revenueForecast ? <>
            <LineChart
              ariaLabel="Prévision de revenu des trente prochains jours"
              valueFormat={(value) => money(value, currency)}
              series={[
                { name: 'Prévision', points: forecastPoints(revenueForecast).map((row) => ({ label: dayLabel(row.day), value: row.value })) },
                { name: 'Hypothèse haute', points: forecastPoints(revenueForecast).map((row) => ({ label: dayLabel(row.day), value: row.high })), color: '#25694F' },
                { name: 'Hypothèse basse', points: forecastPoints(revenueForecast).map((row) => ({ label: dayLabel(row.day), value: row.low })), color: '#9C452F' },
              ]}
            />
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <StatCard label="Total prévu" value={money(forecastSummary(revenueForecast).total, currency)} note={`${forecastSummary(revenueForecast).days} jours`} />
              <StatCard label="Hypothèse basse" value={money(forecastSummary(revenueForecast).low, currency)} />
              <StatCard label="Hypothèse haute" value={money(forecastSummary(revenueForecast).high, currency)} />
              <StatCard label="Confiance" value={percent(forecastSummary(revenueForecast).confidence * 100)} />
            </div>
            <p className="table-subtle">Méthode : {revenueForecast.method || 'moyenne glissante'}. Facteurs : {(revenueForecast.factors || []).join(', ') || 'historique de ventes'}. Une prévision n’est pas une garantie.</p>
          </> : <EmptyState icon={TrendingUp} title="Prévision indisponible" text="Plusieurs semaines de ventes sont nécessaires pour produire une prévision fiable." />}
        </Panel>
        <Panel eyebrow="AUTRES INDICATEURS" title="Prévisions complémentaires">
          <div className="list">
            {forecasts.filter((row) => row.metric !== 'revenue').map((row) => <div className="list-row" key={row.metric}>
              <span className="grow"><b>{row.label}</b><small>{row.method} · horizon {number(row.horizonDays)} jours</small></span>
              <span className="inline-actions"><Badge tone="info">Confiance {percent(Number(row.confidence) * 100)}</Badge>{row.value != null && <Badge>{number(row.value)}</Badge>}</span>
            </div>)}
            {forecasts.length < 2 && <p className="table-subtle">Les autres prévisions apparaîtront avec plus d’historique.</p>}
          </div>
        </Panel>
      </>}

      {tab === 'automations' && <>
        <Panel
          eyebrow="WORKFLOW BUILDER"
          title="Automatisations"
          action={<button type="button" className="primary-button" onClick={() => openWorkflow()}><Plus size={15} />Nouveau workflow</button>}
        >
          <div className="success-banner" role="note" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <span>Une exécution exige une confirmation explicite. Seules la tâche et la notification interne peuvent être créées. Campagne, coupon, e-mail et SMS restent en file : aucun adaptateur n’envoie automatiquement.</span>
          </div>
          {workflows.length ? <div className="list">
            {workflows.map((workflow) => <div className="list-row" key={workflow._id} style={{ alignItems: 'flex-start' }}>
              <span className="grow">
                <b>{workflow.name}</b>
                <small>{conditionSummary(workflow.conditions)}</small>
                <small>{number(workflow.actions?.length)} action(s) · version {number(workflow.version)} · {workflow.runCount ? `${number(workflow.runCount)} exécution(s)` : 'jamais exécuté'}</small>
                <div className="inline-actions" style={{ marginTop: 6 }}>
                  <Badge tone={workflowStatusTone(workflow.status)}>{workflowStatusLabel(workflow.status)}</Badge>
                  {(workflow.actions || []).map((action, index) => <Badge key={`${action.type}-${index}`} tone={isQueuedAction(action.type) ? 'warning' : 'neutral'}>{actionTypeLabel(action.type)}</Badge>)}
                </div>
              </span>
              <span className="inline-actions">
                <button type="button" className="link-button" onClick={() => openWorkflow(workflow)}>Modifier</button>
                <button type="button" className="link-button" onClick={() => simulateWorkflow(workflow)} disabled={busy === `simulate:${workflow._id}`}>{busy === `simulate:${workflow._id}` ? 'Simulation…' : 'Simuler'}</button>
                <button type="button" className="link-button" onClick={() => loadRuns(workflow)} disabled={busy === `runs:${workflow._id}`}>{busy === `runs:${workflow._id}` ? 'Chargement…' : 'Historique'}</button>
                <button type="button" className="secondary-button" onClick={() => openRun(workflow)} disabled={!canRunWorkflow(workflow)}><Play size={14} />Exécuter</button>
              </span>
            </div>)}
          </div> : <EmptyState icon={GitBranch} title="Aucun workflow" text="Créez une règle SI/ALORS. Elle reste en brouillon jusqu’à votre activation." />}

          {simulation && <div style={{ marginTop: 16 }}>
            <h3>Résultat de la simulation</h3>
            <p className="table-subtle">Conditions {simulation.matched ? 'remplies' : 'non remplies'} sur un profil de test. Aucune action réelle exécutée.</p>
            <div className="list">
              {(simulation.conditions || []).map((row, index) => <div className="list-row" key={`${row.field}-${index}`}>
                <span className="grow"><b>{conditionFieldLabel(row.field)} {operatorLabel(row.operator)} {String(row.value)}</b><small>{row.reason}</small></span>
                <Badge tone={row.matched ? 'good' : 'warning'}>{row.matched ? 'Remplie' : 'Non remplie'}</Badge>
              </div>)}
              {(simulation.actions || []).map((row) => <div className="list-row" key={`${row.type}-${row.index}`}>
                <span className="grow"><b>{actionTypeLabel(row.type)}</b><small>{row.note}</small></span>
                <Badge tone={isQueuedAction(row.type) ? 'warning' : 'info'}>{isQueuedAction(row.type) ? 'En file après confirmation' : 'Interne'}</Badge>
              </div>)}
            </div>
          </div>}

          {runsFor && <div style={{ marginTop: 16 }}>
            <h3>Historique des exécutions</h3>
            {runs.length ? <div className="list">
              {runs.map((run) => <div className="list-row" key={run._id}>
                <span className="grow"><b>{workflowStatusLabel(run.status)} · version {number(run.workflowVersion)}</b><small>{shortDate(run.createdAt)} · {run.mode === 'simulation' ? 'simulation' : 'exécution'}</small></span>
                <Badge tone={workflowStatusTone(run.status)}>{run.matched ? 'conditions remplies' : 'non déclenché'}</Badge>
              </div>)}
            </div> : <p className="table-subtle">Aucune exécution enregistrée.</p>}
          </div>}
        </Panel>
      </>}

      {tab === 'insights' && <>
        <div className="split-grid">
          <Panel eyebrow="SANTÉ" title="Santé du commerce">
            <div style={{ textAlign: 'center', padding: '8px 0 16px' }}>
              <strong style={{ fontSize: 44 }}>{number(health.score)}</strong><span style={{ color: 'var(--muted)' }}> / 100</span>
              <div><Badge tone={health.score >= 70 ? 'good' : health.score >= 40 ? 'warning' : 'danger'}>{health.grade?.label || 'Non calculé'}</Badge></div>
              <ProgressBar value={health.score} max={100} tone={health.score >= 70 ? 'good' : health.score >= 40 ? 'warning' : 'danger'} label="Score de santé" />
              <p className="table-subtle">{health.explanation}</p>
            </div>
            <div className="list">
              {(health.factors || []).map((row) => <div className="list-row" key={row.key}>
                <span className="grow"><b>{row.key}</b><ProgressBar value={row.value} max={100} label={`Facteur ${row.key}`} /></span>
                <b>{number(row.value)}</b>
              </div>)}
            </div>
          </Panel>
          <Panel eyebrow="OPPORTUNITÉS" title="Actions prioritaires">
            {opportunities.length ? <div className="list">
              {opportunities.map((row) => <div className="list-row" key={row.key}>
                <span className="grow"><b>{row.title}</b><small>{row.body}</small></span>
                <Badge tone={row.severity === 'warning' ? 'warning' : 'info'}>{row.severity}</Badge>
              </div>)}
            </div> : <EmptyState icon={Lightbulb} title="Aucune opportunité prioritaire" text="Votre activité ne présente pas de point d’attention immédiat." />}
          </Panel>
        </div>
        <Panel eyebrow="INSIGHTS" title="Ce qui mérite votre attention">
          {insights.length ? <div className="list">
            {insights.map((row) => <div className="list-row" key={row.key}>
              <span className="grow"><b>{row.title}</b><small>{row.body}</small></span>
              <span className="inline-actions">{row.metric != null && <Badge>{number(row.metric)}</Badge>}<Badge tone={row.severity === 'warning' ? 'warning' : row.severity === 'positive' ? 'good' : 'info'}>{row.severity}</Badge></span>
            </div>)}
          </div> : <EmptyState icon={Lightbulb} title="Aucun insight" text="Les recommandations apparaîtront avec plus d’activité." />}
        </Panel>
      </>}

      {tab === 'copilot' && <Panel eyebrow="COPILOTE IA" title="Demandez, vérifiez, décidez">
        <p className="table-subtle">Le copilote propose et explique à partir de vos agrégats. Il ne crée aucune action et ne modifie rien automatiquement.</p>
        <form onSubmit={askCopilot} className="inline-actions" style={{ margin: '12px 0' }}>
          <input style={{ flex: 1, minWidth: 220 }} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ex. : pourquoi mon revenu baisse-t-il ?" aria-label="Question au copilote" maxLength={500} />
          <button type="submit" className="primary-button" disabled={busy === 'copilot' || question.trim().length < 2}><Sparkles size={15} />{busy === 'copilot' ? 'Analyse…' : 'Demander'}</button>
        </form>
        {copilotError && <ErrorBanner message={copilotError} />}
        {copilot ? <div className="list">
          <div className="list-row" style={{ alignItems: 'flex-start' }}><span className="grow"><b>Réponse</b><p>{copilot.answer}</p><small>{copilot.why}</small></span></div>
          <div className="list-row" style={{ alignItems: 'flex-start' }}><span className="grow"><b>Preuves</b>{(copilot.evidence || []).map((row) => <small key={`${row.label}-${row.value}`}>{row.label} : {row.value} ({row.source})</small>)}</span></div>
          <div className="list-row" style={{ alignItems: 'flex-start' }}><span className="grow"><b>Propositions</b>{(copilot.proposals || []).map((row) => <small key={row.label}>{row.label} — {row.reason}</small>)}</span><Badge tone="warning">Aucune exécution automatique</Badge></div>
          <p className="table-subtle">{copilot.privacy}</p>
        </div> : !copilotError && <EmptyState icon={Sparkles} title="Posez une question" text="Exemples : « Ma récompense fonctionne-t-elle ? », « Quels clients sont inactifs ? »." />}
      </Panel>}
    </>}

    <Modal open={goalModal} title={goalForm._id ? 'Modifier l’objectif' : 'Nouvel objectif'} description="La progression est calculée depuis vos données après synchronisation." onClose={() => setGoalModal(false)} footer={<>
      <button type="button" className="secondary-button" onClick={() => setGoalModal(false)}>Annuler</button>
      <button type="submit" form="goal-form" className="primary-button" disabled={busy === 'goal-save'}>{busy === 'goal-save' ? 'Enregistrement…' : 'Enregistrer'}</button>
    </>}>
      <form id="goal-form" onSubmit={saveGoal}>
        {goalError && <div className="form-error" role="alert"><AlertTriangle size={15} /><span>{goalError}</span></div>}
        <div className="form-grid">
          <Field label="Titre" required><input value={goalForm.title} onChange={(event) => setGoalForm({ ...goalForm, title: event.target.value })} maxLength={120} required /></Field>
          <Field label="Métrique" required><select value={goalForm.metric} onChange={(event) => setGoalForm({ ...goalForm, metric: event.target.value })}>{GOAL_METRICS.map((metric) => <option key={metric} value={metric}>{goalMetricLabel(metric)}</option>)}</select></Field>
          <Field label="Cible" required><input type="number" min="0.01" step="any" value={goalForm.targetValue} onChange={(event) => setGoalForm({ ...goalForm, targetValue: event.target.value })} required /></Field>
          <Field label="Unité"><input value={goalForm.unit} onChange={(event) => setGoalForm({ ...goalForm, unit: event.target.value })} maxLength={24} /></Field>
          <Field label="Échéance"><input type="date" value={goalForm.deadline} onChange={(event) => setGoalForm({ ...goalForm, deadline: event.target.value })} /></Field>
          <Field label="Points de récompense"><input type="number" min="0" max="100000" value={goalForm.rewardPoints} onChange={(event) => setGoalForm({ ...goalForm, rewardPoints: event.target.value })} /></Field>
        </div>
        <Field label="Description"><textarea value={goalForm.description} onChange={(event) => setGoalForm({ ...goalForm, description: event.target.value })} maxLength={500} /></Field>
      </form>
    </Modal>

    <Modal open={workflowModal} title={workflowForm._id ? 'Modifier le workflow' : 'Nouveau workflow'} description="SI conditions ALORS actions. Versionné à chaque modification." onClose={() => setWorkflowModal(false)} footer={<>
      <button type="button" className="secondary-button" onClick={() => setWorkflowModal(false)}>Fermer</button>
      {workflowForm._id && <button type="button" className="secondary-button" onClick={() => archiveWorkflow(workflowForm)} disabled={busy === `archive:${workflowForm._id}`}><Trash2 size={14} />Archiver</button>}
      <button type="submit" form="workflow-form" className="primary-button" disabled={busy === 'workflow-save'}>{busy === 'workflow-save' ? 'Enregistrement…' : 'Enregistrer'}</button>
    </>}>
      <form id="workflow-form" onSubmit={saveWorkflow}>
        {workflowError && <div className="form-error" role="alert"><AlertTriangle size={15} /><span>{workflowError}</span></div>}
        <div className="form-grid">
          <Field label="Nom" required><input value={workflowForm.name} onChange={(event) => setWorkflowForm({ ...workflowForm, name: event.target.value })} maxLength={120} required /></Field>
          <Field label="Statut"><select value={workflowForm.status} onChange={(event) => setWorkflowForm({ ...workflowForm, status: event.target.value })}><option value="draft">Brouillon</option><option value="active">Actif</option><option value="paused">En pause</option></select></Field>
          <Field label="Déclencheur"><select value={workflowForm.triggerType} onChange={(event) => setWorkflowForm({ ...workflowForm, triggerType: event.target.value })}>{TRIGGER_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></Field>
        </div>
        <Field label="Description"><textarea value={workflowForm.description} onChange={(event) => setWorkflowForm({ ...workflowForm, description: event.target.value })} maxLength={500} /></Field>

        <h3>Conditions (ET)</h3>
        {workflowForm.conditions.map((row, index) => <div className="form-grid" key={`condition-${index}`} style={{ marginBottom: 8 }}>
          <select aria-label={`Champ condition ${index + 1}`} value={row.field} onChange={(event) => updateCondition(index, { field: event.target.value })}>{CONDITION_FIELDS.map((field) => <option key={field} value={field}>{conditionFieldLabel(field)}</option>)}</select>
          <select aria-label={`Opérateur condition ${index + 1}`} value={row.operator} onChange={(event) => updateCondition(index, { operator: event.target.value })}>{OPERATORS.map((operator) => <option key={operator} value={operator}>{operatorLabel(operator)}</option>)}</select>
          <input aria-label={`Valeur condition ${index + 1}`} value={Array.isArray(row.value) ? row.value.join(',') : row.value} onChange={(event) => updateCondition(index, { value: event.target.value })} />
          <button type="button" className="secondary-button" onClick={() => setWorkflowForm({ ...workflowForm, conditions: workflowForm.conditions.filter((_, rowIndex) => rowIndex !== index) })}>Retirer</button>
        </div>)}
        <button type="button" className="link-button" onClick={() => setWorkflowForm({ ...workflowForm, conditions: [...workflowForm.conditions, { field: 'segment', operator: 'eq', value: 'gold' }] })}><Plus size={14} />Ajouter une condition</button>

        <h3>Actions (ALORS)</h3>
        {workflowForm.actions.map((row, index) => <div key={`action-${index}`} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, marginBottom: 8 }}>
          <div className="form-grid">
            <Field label="Type"><select value={row.type} onChange={(event) => updateAction(index, { type: event.target.value })}>{ACTION_TYPES.map((type) => <option key={type} value={type}>{actionTypeLabel(type)}</option>)}</select></Field>
            <Field label="Titre" required><input value={row.title} onChange={(event) => updateAction(index, { title: event.target.value })} maxLength={120} /></Field>
            <Field label="Délai (minutes)"><input type="number" min="0" max="10080" value={row.delayMinutes} onChange={(event) => updateAction(index, { delayMinutes: event.target.value })} /></Field>
          </div>
          <Field label="Message"><textarea value={row.message} onChange={(event) => updateAction(index, { message: event.target.value })} maxLength={1000} /></Field>
          <div className="inline-actions">
            {isQueuedAction(row.type) && <Badge tone="warning">Sera seulement mise en file, jamais envoyée automatiquement.</Badge>}
            <button type="button" className="link-button" onClick={() => setWorkflowForm({ ...workflowForm, actions: workflowForm.actions.filter((_, rowIndex) => rowIndex !== index) })}>Retirer l’action</button>
          </div>
        </div>)}
        <button type="button" className="link-button" onClick={() => setWorkflowForm({ ...workflowForm, actions: [...workflowForm.actions, { type: 'notify_merchant', title: 'Alerte interne', message: '', delayMinutes: 0 }] })}><Plus size={14} />Ajouter une action</button>
      </form>
    </Modal>

    <Modal open={Boolean(runTarget)} title="Confirmer l’exécution" description="Cette confirmation est obligatoire. Aucun envoi externe ne sera effectué." onClose={() => setRunTarget(null)} footer={<>
      <button type="button" className="secondary-button" onClick={() => setRunTarget(null)}>Annuler</button>
      <button type="button" className="primary-button" onClick={executeWorkflow} disabled={!runConfirmed || busy === 'run'}><Play size={15} />{busy === 'run' ? 'Exécution…' : 'Confirmer et exécuter'}</button>
    </>}>
      <p><b>{runTarget?.name}</b></p>
      <p className="table-subtle">Conditions : {conditionSummary(runTarget?.conditions)}</p>
      <p className="table-subtle">Les actions campagne, coupon, e-mail et SMS seront uniquement mises en file, sans adaptateur ni envoi.</p>
      <label className="field"><span>Clé d’idempotence</span><input value={runKey} readOnly /></label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
        <input type="checkbox" checked={runConfirmed} onChange={(event) => setRunConfirmed(event.target.checked)} />
        <span>Je confirme l’exécution de ce workflow avec les données de test affichées.</span>
      </label>
    </Modal>
  </>
}
