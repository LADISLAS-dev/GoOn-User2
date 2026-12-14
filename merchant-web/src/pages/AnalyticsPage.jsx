import { useEffect, useState } from 'react'
import { Activity, CalendarDays, Clock3, Gift, Receipt, ShoppingBag, TrendingUp, Users } from 'lucide-react'
import { apiRequest, merchantPath, tokenFor } from '../api'
import { dayLabel, money, number, percent } from '../format'
import { EmptyState, ErrorBanner, LoadingLine, PageHeading, Panel, StatCard } from '../components/ui'
import { BarChart, LineChart } from '../components/charts'

const WINDOWS = [
  { value: '7', label: '7 jours' },
  { value: '30', label: '30 jours' },
  { value: '90', label: '90 jours' },
  { value: '365', label: '1 an' },
]

const WEEKDAYS = { 1: 'Lundi', 2: 'Mardi', 3: 'Mercredi', 4: 'Jeudi', 5: 'Vendredi', 6: 'Samedi', 7: 'Dimanche' }

export default function AnalyticsPage({ tokenUser, company }) {
  const [days, setDays] = useState('30')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    tokenFor(tokenUser)
      .then((token) => apiRequest(`${merchantPath(company._id, '/analytics')}?days=${days}`, { token }))
      .then((result) => { if (active) setData(result.data || null) })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, company._id, days, revision])

  const series = Array.isArray(data?.series) ? data.series : []
  const categories = Array.isArray(data?.categories) ? data.categories : []
  const hours = Array.isArray(data?.hours) ? data.hours : []
  const weekdays = Array.isArray(data?.weekdays) ? data.weekdays : []
  const comparison = data?.comparison || {}
  const loyalty = data?.loyalty || {}
  const currency = company.currency || 'USD'
  const windowLabel = WINDOWS.find((item) => item.value === days)?.label || ''

  function comparisonCard(label, entry, formatValue, icon, tone) {
    return <StatCard
      key={label}
      label={label}
      value={formatValue(entry?.current)}
      note={`Période précédente : ${formatValue(entry?.previous)}`}
      icon={icon}
      tone={tone}
      trend={entry?.percent}
    />
  }

  return <>
    <PageHeading
      eyebrow="ANALYTICS"
      title="Comprendre votre activité"
      description="Ventes, fréquentation et fidélité, comparées à la période précédente."
      action={<div className="segmented" role="group" aria-label="Fenêtre d’analyse">
        {WINDOWS.map((item) => <button key={item.value} type="button" className={days === item.value ? 'active' : ''} aria-pressed={days === item.value} onClick={() => setDays(item.value)}>{item.label}</button>)}
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {loading && !data && <LoadingLine label="Calcul des analytics…" />}

    {data && <>
      <div className="metric-grid">
        {comparisonCard('Chiffre d’affaires', comparison.revenue, (value) => money(value, currency), Receipt, 'brand')}
        {comparisonCard('Commandes', comparison.orders, number, ShoppingBag, 'info')}
        {comparisonCard('Rendez-vous', comparison.appointments, number, CalendarDays, 'warning')}
        {comparisonCard('Nouveaux clients', comparison.customers, number, Users, 'good')}
      </div>

      <Panel eyebrow="FRÉQUENTATION" title="Commandes et rendez-vous" action={<span className="panel-meta">{windowLabel}</span>}>
        <LineChart
          ariaLabel={`Commandes et rendez-vous sur ${windowLabel}`}
          valueFormat={number}
          series={[
            { name: 'Commandes', points: series.map((row) => ({ label: dayLabel(row.day), value: row.orders })) },
            { name: 'Rendez-vous', points: series.map((row) => ({ label: dayLabel(row.day), value: row.appointments })), color: '#245B6A' },
          ]}
        />
      </Panel>

      <Panel eyebrow="VENTES" title="Chiffre d’affaires">
        <LineChart
          ariaLabel={`Chiffre d’affaires sur ${windowLabel}`}
          valueFormat={(value) => money(value, currency)}
          series={[{ name: 'Chiffre d’affaires', points: series.map((row) => ({ label: dayLabel(row.day), value: row.revenueMinor })) }]}
        />
      </Panel>

      <div className="split-grid">
        <Panel eyebrow="CATÉGORIES" title="Répartition des ventes" action={<span className="panel-meta">Unités</span>}>
          {categories.length
            ? <BarChart horizontal ariaLabel="Ventes par catégorie" valueFormat={number} data={categories.map((row) => ({ label: row.label || 'Autre', value: row.count }))} />
            : <EmptyState icon={ShoppingBag} title="Aucune vente catégorisée" text="Les catégories de produits apparaîtront après les premières ventes." />}
        </Panel>
        <Panel eyebrow="RYTHME" title="Heures de pointe" action={<span className="panel-meta">{data.bestHour ? `Pic à ${data.bestHour.hour} h` : ''}</span>}>
          {hours.length
            ? <BarChart ariaLabel="Activité par heure de la journée" valueFormat={number} data={hours.map((row) => ({ label: `${row.hour}h`, value: row.count }))} color="#245B6A" />
            : <EmptyState icon={Clock3} title="Pas encore de rythme mesurable" text="Les heures de pointe se calculent à partir des commandes et rendez-vous." />}
        </Panel>
      </div>

      <div className="split-grid">
        <Panel eyebrow="SEMAINE" title="Jours les plus actifs" action={<span className="panel-meta">{data.bestDay ? dayLabel(data.bestDay.day) : ''}</span>}>
          {weekdays.length
            ? <BarChart horizontal ariaLabel="Activité par jour de la semaine" valueFormat={number} data={weekdays.map((row) => ({ label: row.label || WEEKDAYS[row.weekday] || '—', value: row.count }))} color="#9C452F" />
            : <EmptyState icon={CalendarDays} title="Aucun jour actif" text="Les jours actifs apparaîtront après quelques commandes." />}
        </Panel>
        <Panel eyebrow="FIDÉLITÉ" title="Programme de fidélité">
          <div className="detail-grid">
            <div className="detail-item"><small>Points distribués</small><b>{number(loyalty.pointsEarned)}</b></div>
            <div className="detail-item"><small>Points utilisés</small><b>{number(loyalty.pointsRedeemed)}</b></div>
            <div className="detail-item"><small>Nouveaux membres</small><b>{number(loyalty.newMembers)}</b></div>
            <div className="detail-item"><small>Membres actifs</small><b>{number(loyalty.activeMembers)}</b></div>
          </div>
          <div className="list" style={{ marginTop: 10 }}>
            <div className="list-row">
              <span className="metric-icon brand" aria-hidden="true"><Gift size={16} /></span>
              <span className="grow"><b>Effort de fidélisation</b><small>Points distribués moins points utilisés</small></span>
              <b>{number(Math.max(0, Number(loyalty.pointsEarned || 0) - Number(loyalty.pointsRedeemed || 0)))}</b>
            </div>
            <div className="list-row">
              <span className="metric-icon info" aria-hidden="true"><TrendingUp size={16} /></span>
              <span className="grow"><b>Taux d’utilisation</b><small>Part des points dépensés</small></span>
              <b>{Number(loyalty.pointsEarned) > 0 ? percent((Number(loyalty.pointsRedeemed || 0) / Number(loyalty.pointsEarned)) * 100) : '—'}</b>
            </div>
            <div className="list-row">
              <span className="metric-icon good" aria-hidden="true"><Activity size={16} /></span>
              <span className="grow"><b>Meilleur jour</b><small>Activité cumulée</small></span>
              <b>{data.bestDay ? dayLabel(data.bestDay.day) : '—'}</b>
            </div>
          </div>
        </Panel>
      </div>
    </>}
  </>
}
