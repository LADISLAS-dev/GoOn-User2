import { useEffect, useState } from 'react'
import { Award, Crown, Flame, Gift, Target, Trophy, Users } from 'lucide-react'
import { apiRequest, merchantPath, queryString, tokenFor } from '../api'
import { number } from '../format'
import {
  displayPercent,
  normalizeBadges,
  normalizeClients,
  normalizeLevels,
  percentOf,
} from '../gamificationFormat'
import { Badge, EmptyState, ErrorBanner, LoadingLine, PageHeading, Panel, ProgressBar, Select, StatCard } from '../components/ui'

const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '90 derniers jours' },
  { value: '365', label: '365 derniers jours' },
]

const LEVEL_COLORS = {
  explorer: '#16a34a',
  bronze: '#b45309',
  silver: '#64748b',
  gold: '#d97706',
  platinum: '#7c3aed',
  diamond: '#0891b2',
}

const LEVEL_TONES = { bronze: 'warning', silver: 'neutral', gold: 'warning', platinum: 'brand', diamond: 'info' }

function levelColor(level) {
  return level.color || LEVEL_COLORS[level.key] || '#6b7280'
}

function countForLevel(levels, key) {
  return Number(levels.find((level) => level.key === key)?.count || 0)
}

export default function GamificationPage({ tokenUser, company }) {
  const [days, setDays] = useState('30')
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    tokenFor(tokenUser)
      .then((token) => apiRequest(
        merchantPath(company._id, `/gamification${queryString({ days })}`),
        { token },
      ))
      .then((result) => {
        if (active) setSummary(result?.data || result || null)
      })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, company._id, days, revision])

  const data = summary || {}
  const totals = data.totals || data.kpis || data.summary || {}
  const rates = data.rates || data.engagement || {}
  const levels = normalizeLevels(data.levels || data.levelDistribution || data.distribution)
  const badges = normalizeBadges(data.badges || data.badgeRanking || data.topBadges)
  const clients = normalizeClients(data.topCustomers || data.clients || data.topClients || data.top_clients)
  const levelTotal = levels.reduce((sum, level) => sum + level.count, 0)
  const totalCustomers = Number(data.customers ?? totals.customers ?? totals.totalCustomers ?? levelTotal) || 0
  const linkedCustomers = Number(data.linkedCustomers ?? totals.linkedCustomers ?? levelTotal) || 0
  const engaged = data.engagedCustomers ?? totals.engagedCustomers ?? totals.engaged ?? totals.activeCustomers
  const gold = Number(totals.goldClients ?? totals.gold ?? data.gold ?? countForLevel(levels, 'gold')) || 0
  const platinum = Number(totals.platinumClients ?? totals.platinum ?? data.platinum ?? countForLevel(levels, 'platinum')) || 0
  const engagementRate = data.engagementRate ?? totals.engagementRate ?? rates.engagementRate
  const returnRate = data.returnRate ?? totals.returnRate ?? rates.returnRate
  const averageStreak = data.avgStreak ?? totals.averageStreak ?? totals.averageStreakDays ?? rates.averageStreak ?? data.averageStreak
  const badgesAwarded = data.badgesAwarded ?? totals.badgesAwarded ?? totals.badges ?? badges.reduce((sum, badge) => sum + badge.count, 0)
  const missionsCompleted = data.missionsClaimed ?? totals.missionsCompleted ?? totals.missions
  const rewardsUsed = data.rewardsUsed ?? totals.rewardsUsed ?? totals.rewards
  const hasData = Boolean(linkedCustomers || levels.some((level) => level.count) || badges.some((badge) => badge.count)
    || Number(badgesAwarded || 0) || Number(missionsCompleted || 0) || Number(rewardsUsed || 0))

  return <>
    <PageHeading
      eyebrow="ENGAGEMENT"
      title="Gamification"
      description="Niveaux, badges et missions de vos clients. Les données de jeu restent agrégées et sans information privée inutile."
      action={<Select label="Période" value={days} options={PERIODS} onChange={setDays} id="gamification-period" />}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {loading && !summary && <LoadingLine label="Calcul de l’engagement…" />}

    {!loading && !error && !hasData && <EmptyState
      icon={Trophy}
      title="Aucune activité de gamification"
      text="Les niveaux, badges et missions apparaîtront quand vos clients auront une première activité GoOn."
    />}

    {summary && <div className="metric-grid">
      <StatCard
        label="Clients engagés"
        value={number(engaged)}
        note={linkedCustomers ? `sur ${number(linkedCustomers)} clients GoOn liés` : totalCustomers ? `sur ${number(totalCustomers)} clients` : 'sur la période'}
        icon={Users}
        tone="brand"
      />
      <StatCard label="Clients Gold" value={number(gold)} note="Niveau Gold" icon={Award} tone="warning" />
      <StatCard label="Clients Platinum" value={number(platinum)} note="Platinum et plus" icon={Crown} tone="brand" />
      <StatCard label="Badges obtenus" value={number(badgesAwarded)} note="sur la période" icon={Trophy} tone="info" />
      <StatCard label="Missions terminées" value={number(missionsCompleted)} note="réclamées par vos clients" icon={Target} tone="good" />
      <StatCard label="Récompenses utilisées" value={number(rewardsUsed)} note="en boutique" icon={Gift} tone="neutral" />
    </div>}

    <div className="split-grid">
      <Panel eyebrow="NIVEAUX" title="Répartition des clients">
        {levels.length ? <div className="level-bars">
          {levels.map((level) => <div className="level-bar-row" key={level.key || level.name}>
            <span className="level-bar-label">
              <i className="level-swatch" style={{ background: levelColor(level) }} aria-hidden="true" />
              {level.name}
            </span>
            <span className="level-bar-track" aria-hidden="true">
              <i style={{ width: `${percentOf(level.count, levelTotal)}%`, background: levelColor(level) }} />
            </span>
            <b>{number(level.count)}</b>
          </div>)}
        </div> : <EmptyState icon={Trophy} title="Aucun niveau calculé" text="La répartition apparaîtra après la première activité d’un client." />}
        {levels.length > 0 && <p className="metric-note level-note">Progression calculée sur les points GoOn gagnés par vos clients.</p>}
      </Panel>

      <Panel eyebrow="FIDÉLISATION" title="Engagement et retour">
        <div className="gamification-rates">
          <div>
            <span className="metric-label">Taux d’engagement</span>
            <strong>{displayPercent(engagementRate)}</strong>
            <ProgressBar value={Number(engagementRate) || 0} max={100} label="Taux d’engagement" tone="brand" />
          </div>
          <div>
            <span className="metric-label">Taux de retour</span>
            <strong>{displayPercent(returnRate)}</strong>
            <ProgressBar value={Number(returnRate) || 0} max={100} label="Taux de retour" tone="good" />
          </div>
          <div className="streak-row">
            <span className="metric-icon warning" aria-hidden="true"><Flame size={18} /></span>
            <span>
              <span className="metric-label">Série moyenne</span>
              <b>{averageStreak === null || averageStreak === undefined ? '—' : `${number(averageStreak)} jour${Number(averageStreak) > 1 ? 's' : ''}`}</b>
            </span>
          </div>
        </div>
        <p className="metric-note">Les taux sont calculés sur la période sélectionnée. Une absence courte ne casse pas la série d’un client.</p>
      </Panel>
    </div>

    <div className="split-grid">
      <Panel eyebrow="BADGES" title="Badges les plus obtenus">
        {badges.length ? <div className="list">
          {badges.slice(0, 10).map((badge) => <div className="list-row" key={badge.key}>
            <span className="metric-icon info" aria-hidden="true">{badge.icon}</span>
            <span className="grow"><b>{badge.name}</b><small>{badge.rarity === 'legendary' ? 'Légendaire' : badge.rarity === 'epic' ? 'Épique' : badge.rarity === 'rare' ? 'Rare' : 'Commun'}</small></span>
            <Badge tone="neutral">{number(badge.count)}</Badge>
          </div>)}
        </div> : <EmptyState icon={Award} title="Aucun badge obtenu" text="Les badges de vos clients apparaîtront ici." />}
      </Panel>

      <Panel eyebrow="TOP CLIENTS" title="Clients les plus engagés">
        {clients.length ? <div className="table-wrap">
          <table className="responsive">
            <thead><tr><th>Client</th><th>Niveau</th><th className="num">Badges</th><th className="num">Missions</th></tr></thead>
            <tbody>
              {clients.slice(0, 10).map((client) => <tr key={client.id}>
                <td data-label="Client"><b>{client.name}</b></td>
                <td data-label="Niveau"><Badge tone={LEVEL_TONES[client.levelKey] || 'neutral'}>{client.levelName}</Badge></td>
                <td data-label="Badges" className="num">{number(client.badges)}</td>
                <td data-label="Missions" className="num">{number(client.missions)}</td>
              </tr>)}
            </tbody>
          </table>
        </div> : <EmptyState icon={Users} title="Aucun client classé" text="Les clients liés à un compte GoOn apparaîtront ici." />}
        <p className="metric-note privacy-note">Aucune donnée privée inutile : ni e-mail, ni solde de points, ni adresse.</p>
      </Panel>
    </div>
  </>
}
