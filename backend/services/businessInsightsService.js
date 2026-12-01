const { normalizeSalesSummary } = require('./businessAssistantService');

const INSIGHT_WINDOW_DAYS = 90;

function normalizeAppointmentMetrics(rows = []) {
  const metrics = { total: 0, pending: 0, accepted: 0, rejected: 0, completed: 0, cancelled: 0 };
  for (const row of Array.isArray(rows) ? rows : []) {
    const status = String(row?._id || '').toLowerCase();
    const count = Number(row?.count);
    if (!Number.isSafeInteger(count) || count < 0) continue;
    if (Object.prototype.hasOwnProperty.call(metrics, status)) {
      metrics[status] += count;
      metrics.total += count;
    }
  }
  metrics.acceptanceRate = metrics.total
    ? ((metrics.accepted + metrics.completed) / metrics.total) * 100
    : 0;
  return metrics;
}

function normalizeFeedbackMetrics(feedback = {}) {
  const count = (value) => Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
  const averageRating = Number(feedback.averageRating);
  return {
    total: count(feedback.total),
    likes: count(feedback.likes),
    dislikes: count(feedback.dislikes),
    averageRating: Number.isFinite(averageRating) && averageRating >= 0 && averageRating <= 5 ? averageRating : null,
  };
}

function buildBusinessInsights({
  appointmentRows = [],
  salesRows = [],
  feedback,
  canReadSales = false,
  periodStart,
  calculatedAt = new Date(),
  language = 'fr',
} = {}) {
  const isFrench = language === 'fr';
  const appointments = normalizeAppointmentMetrics(appointmentRows);
  const customerFeedback = normalizeFeedbackMetrics(feedback);
  const sales = canReadSales ? normalizeSalesSummary(salesRows) : undefined;
  const sources = {
    appointments: { key: 'appointments', label: isFrench ? 'Rendez-vous' : 'Bookings', window: isFrench ? '90 derniers jours' : 'Last 90 days' },
    customer_feedback: { key: 'customer_feedback', label: isFrench ? 'Avis clients' : 'Customer feedback', window: isFrench ? 'Cumulatif' : 'All time' },
  };
  if (canReadSales) {
    sources.sales_orders = { key: 'sales_orders', label: isFrench ? 'Commandes de vente' : 'Sales orders', window: isFrench ? '90 derniers jours' : 'Last 90 days' };
  }

  const insights = [];
  if (appointments.total === 0) {
    insights.push({
      key: 'first-booking',
      title: isFrench ? 'Obtenez votre premier rendez-vous' : 'Get your first booking',
      body: isFrench
        ? 'Ajoutez un service réservable et partagez votre vitrine avec vos clients.'
        : 'Add a bookable service and share your storefront with customers.',
      action: 'storefront',
      sourceKeys: ['appointments'],
    });
  } else {
    if (appointments.pending > 0) {
      insights.push({
        key: 'pending-bookings',
        title: isFrench
          ? `${appointments.pending} demande${appointments.pending > 1 ? 's' : ''} en attente`
          : `${appointments.pending} request${appointments.pending > 1 ? 's' : ''} waiting`,
        body: isFrench
          ? 'Réponds aux demandes en attente pour aider les clients à planifier leur visite.'
          : 'Reply to pending requests so customers can plan their visit.',
        action: 'bookings',
        sourceKeys: ['appointments'],
      });
    }

    if (appointments.total >= 5 && appointments.acceptanceRate < 70) {
      insights.push({
        key: 'acceptance-rate',
        title: isFrench ? 'Améliorez le suivi des demandes' : 'Improve request follow-up',
        body: isFrench
          ? `${appointments.acceptanceRate.toFixed(0)} % des rendez-vous ont été acceptés ou réalisés. Vérifie les demandes refusées ou sans réponse.`
          : `${appointments.acceptanceRate.toFixed(0)}% of bookings were accepted or completed. Review declined or unanswered requests.`,
        action: 'bookings',
        sourceKeys: ['appointments'],
      });
    }

    if (appointments.completed >= 3 && customerFeedback.total === 0) {
      insights.push({
        key: 'collect-feedback',
        title: isFrench ? 'Invitez vos clients à laisser un avis' : 'Invite customers to leave a review',
        body: isFrench
          ? 'Plusieurs rendez-vous sont terminés, mais aucun avis n’est encore enregistré.'
          : 'Several bookings are complete, but no customer feedback has been recorded yet.',
        action: 'storefront',
        sourceKeys: ['appointments', 'customer_feedback'],
      });
    }
  }

  if (!insights.length) {
    insights.push({
      key: 'steady-activity',
      title: isFrench ? 'Votre activité est à jour' : 'Your activity is up to date',
      body: isFrench
        ? `${appointments.total} rendez-vous suivis et ${customerFeedback.total} avis clients enregistrés.`
        : `${appointments.total} bookings tracked and ${customerFeedback.total} customer reviews recorded.`,
      action: 'bookings',
      sourceKeys: ['appointments', 'customer_feedback'],
    });
  }

  return {
    version: 1,
    calculatedAt,
    period: { days: INSIGHT_WINDOW_DAYS, start: periodStart, end: calculatedAt },
    metrics: {
      appointments,
      customerFeedback,
      ...(canReadSales ? { sales } : {}),
    },
    sources: Object.values(sources),
    insights: insights.slice(0, 3).map((insight) => ({
      ...insight,
      sources: insight.sourceKeys.map((key) => sources[key]),
    })),
  };
}

module.exports = {
  INSIGHT_WINDOW_DAYS,
  buildBusinessInsights,
  normalizeAppointmentMetrics,
  normalizeFeedbackMetrics,
};