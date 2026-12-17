const Appointment = require('../models/Appointment');
const AppointmentHold = require('../models/AppointmentHold');
const {
  addDaysToDateKey,
  formatDateKey,
  getAvailabilityDays,
  normalizeBookingSettings,
} = require('./appointmentAvailabilityService');

const DAY_LABELS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MAX_SERVICES = 10;
const MAX_PRODUCTS = 10;
const MAX_REVIEWS = 4;
const MAX_OPEN_SLOTS = 5;
const SLOT_LOOKAHEAD_DAYS = 10;

function cleanText(value, maxLength = 300) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function stripMarkdown(value) {
  let text = String(value ?? '');
  text = text.replace(/```[a-z0-9-]*\s*/gi, '').replace(/```/g, '');
  text = text.replace(/`([^`]*)`/g, '$1');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/(^|\n)\s{0,3}#{1,6}\s*/g, '$1');
  text = text.replace(/(^|\n)\s{0,3}[*\-•]\s+/g, '$1• ');
  text = text.replace(/\*{1,3}([^*\n]+)\*{1,3}/g, '$1');
  text = text.replace(/\*\*/g, '').replace(/`/g, '');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

function buildGoOnAppGuide() {
  return {
    app: 'GoOn is a mobile app to find local businesses, book appointments, order products, send messages and follow businesses.',
    home: {
      sideMenu: [
        { fr: 'Recherche', en: 'Search', use: 'Search screens, businesses, products and listings; switch between Standard and Recherche IA (AI search) to describe a need.' },
        { fr: 'Découvrir des boutiques', en: 'Discover businesses', use: 'Browse public businesses.' },
        { fr: 'Catégories', en: 'Categories', use: 'Browse businesses by category.' },
        { fr: 'Mes commandes', en: 'My orders', use: 'Follow product orders.' },
        { fr: 'Rendez-vous', en: 'Bookings', use: 'See appointment requests and bookings.' },
        { fr: 'Messages', en: 'Messages', use: 'Open conversations with businesses.' },
        { fr: 'Mes cartes', en: 'My cards', use: 'Saved payment methods.' },
        { fr: 'GoOn Rewards', en: 'GoOn Rewards', use: 'Loyalty rewards and claims.' },
        { fr: 'Centre d’aide', en: 'Help center', use: 'Help and support.' },
        { fr: 'Réglages', en: 'Settings', use: 'Account settings and preferences.' },
      ],
    },
    businessPage: {
      tabs: [
        { fr: 'Services', en: 'Services', use: 'Services with prices; tap a service to open its detail and start a request.' },
        { fr: 'Menu', en: 'Menu', use: 'Dishes and menu items; add items to the cart and order.' },
        { fr: 'Produits', en: 'Products', use: 'Shop products; add them to the cart and order.' },
        { fr: 'Réservation', en: 'Booking', use: 'Appointment panel with the button "Prendre rendez-vous" (Request an appointment) and the button "Demander à l’assistant IA".' },
        { fr: 'Avis', en: 'Customer reviews', use: 'Customer reviews, ratings and business replies.' },
        { fr: 'Galerie', en: 'Gallery', use: 'Photos of the business and its services.' },
        { fr: 'Lieu', en: 'Location', use: 'Address and opening hours; tap the address to open the map.' },
        { fr: 'Contact', en: 'Contact', use: 'Phone, email and website.' },
      ],
      topBar: [
        { fr: 'cœur', en: 'heart', use: 'Follow or unfollow the business.' },
        { fr: 'cloche', en: 'bell', use: 'Turn notifications from this business on or off.' },
        { fr: 'maison', en: 'home', use: 'Set this business page as the app home page.' },
        { fr: 'partager', en: 'share', use: 'Share the business page.' },
        { fr: 'panier', en: 'cart', use: 'Open the cart for shops and restaurants.' },
      ],
      assistant: {
        bubble: 'The round chat button at the bottom right opens the GoOn Assistant for this business. The Réservation/Booking tab answers with real open slots. The Infos & services/Info & services tab answers questions about services, menu, products and contact details.',
        bookingSteps: 'To book: open the Réservation/Booking tab of the assistant or of the page, tap "Prendre rendez-vous" (Request an appointment), choose a service, date and time, then confirm. A required deposit is shown before confirmation. The booking is confirmed only after the business accepts, or automatically when the business accepts requests automatically. When booking is disabled, use the Contact tab.',
      },
    },
    orders: 'For shops and restaurants: add items to the cart, open the cart (Panier / Cart), tap "Commander" (Checkout) or "Passer la commande", choose a payment method when online payment is enabled, then confirm. Follow orders in "Mes commandes" (My orders).',
    reviews: 'After an appointment, the customer can rate the business and leave a comment from the appointment details screen. The business can reply. Reviews are visible in the "Avis" / "Customer reviews" tab.',
    rules: [
      'Help the customer navigate with short steps. Name the exact tab, button or menu item from this guide or from the business data.',
      'Describe only screens, buttons and features listed in this guide. Never invent a screen, a feature, a price, an opening hour or a slot.',
      'Never say that you booked, ordered, paid, sent a message or changed anything.',
    ],
  };
}

function buildWeeklySchedule(settings) {
  const weekly = Array.isArray(settings?.weekly) ? settings.weekly : [];
  return weekly
    .slice()
    .sort((left, right) => Number(left?.day) - Number(right?.day))
    .map((day) => {
      const name = DAY_LABELS[Number(day?.day)];
      if (!name) return null;
      if (day?.closed) return `${name}: closed`;
      const pause = day?.breakStart && day?.breakEnd ? ` (break ${day.breakStart}-${day.breakEnd})` : '';
      return `${name}: ${day?.open}-${day?.close}${pause}`;
    })
    .filter(Boolean);
}

function selectAvailableSlots(availabilityDays = [], limit = MAX_OPEN_SLOTS) {
  const slots = [];
  for (const day of Array.isArray(availabilityDays) ? availabilityDays : []) {
    if (!day || day.closed) continue;
    for (const slot of Array.isArray(day.slots) ? day.slots : []) {
      if (!slot?.available || !slot?.start) continue;
      slots.push({
        id: String(slot.start),
        start: String(slot.start),
        end: String(slot.end || ''),
        date: String(day.date || ''),
        weekday: String(day.weekday || ''),
      });
      if (slots.length >= limit) return slots;
    }
  }
  return slots;
}

async function loadOpenPublicSlots({ company, settings, limit = MAX_OPEN_SLOTS, now = new Date() }) {
  try {
    const normalized = settings || normalizeBookingSettings(company?.bookingSettings);
    if (!normalized.enabled) return [];
    const timeZone = normalized.timezone;
    const todayKey = formatDateKey(now, timeZone);
    const rangeStart = new Date(`${addDaysToDateKey(todayKey, -1)}T00:00:00Z`).toISOString();
    const rangeEnd = new Date(`${addDaysToDateKey(todayKey, SLOT_LOOKAHEAD_DAYS + 2)}T00:00:00Z`).toISOString();
    const [appointments, holds] = await Promise.all([
      Appointment.find({
        companyId: company._id,
        status: { $in: ['pending', 'accepted'] },
        date: { $gte: rangeStart, $lte: rangeEnd },
      }).select('_id date status').lean(),
      AppointmentHold.find({ companyId: company._id, expiresAt: { $gt: now } })
        .select('_id userId startAt expiresAt').lean(),
    ]);
    const availabilityDays = getAvailabilityDays({
      settings: normalized,
      from: todayKey,
      days: SLOT_LOOKAHEAD_DAYS,
      now,
      appointments,
      holds,
    });
    return selectAvailableSlots(availabilityDays, limit);
  } catch {
    return [];
  }
}

function buildPublicAssistantContext({
  company,
  businessTypeLabel = '',
  products = [],
  reviews = [],
  ratingSummary = null,
  slots = [],
  appGuide = null,
}) {
  let settings;
  try {
    settings = normalizeBookingSettings(company?.bookingSettings);
  } catch {
    settings = { enabled: false };
  }
  const addressParts = [company?.location, company?.neighborhood, company?.city, company?.state, company?.country]
    .map((part) => cleanText(part, 120))
    .filter(Boolean);
  const services = (Array.isArray(company?.services) ? company.services : [])
    .slice(0, MAX_SERVICES)
    .map((service) => ({
      name: cleanText(service?.name, 80),
      description: cleanText(service?.description, 140),
      price: Number.isFinite(Number(service?.price)) && Number(service.price) > 0 ? Number(service.price) : null,
      ...(service?.priceUnit ? { priceUnit: cleanText(service.priceUnit, 12) } : {}),
      ...(service?.category ? { category: cleanText(service.category, 40) } : {}),
    }))
    .filter((service) => service.name);
  const menu = (Array.isArray(products) ? products : [])
    .slice(0, MAX_PRODUCTS)
    .map((product) => ({
      name: cleanText(product?.name, 80),
      category: cleanText(product?.category, 40),
      description: cleanText(product?.description, 140),
      price: Number.isSafeInteger(Number(product?.priceMinor)) ? Number(product.priceMinor) / 100 : null,
      currency: cleanText(product?.currency, 3).toUpperCase(),
    }))
    .filter((product) => product.name);
  const recentReviews = (Array.isArray(reviews) ? reviews : [])
    .slice(0, MAX_REVIEWS)
    .map((review) => ({
      rating: typeof review?.rating === 'number' ? review.rating : null,
      comment: cleanText(review?.comment, 200),
      ...(review?.businessResponse ? { businessResponse: cleanText(review.businessResponse, 160) } : {}),
    }))
    .filter((review) => review.comment);

  const booking = {
    enabled: Boolean(settings.enabled),
    ...(settings.enabled
      ? {
          timezone: settings.timezone,
          autoAccept: Boolean(settings.autoAccept),
          slotDurationMinutes: settings.slotDurationMinutes,
          minNoticeMinutes: settings.minNoticeMinutes,
          maxAdvanceDays: settings.maxAdvanceDays,
          weeklySchedule: buildWeeklySchedule(settings),
          deposit: settings.deposit?.enabled
            ? {
                enabled: true,
                type: settings.deposit.type,
                value: settings.deposit.value,
                minAmount: settings.deposit.minAmount,
                refundWindowHours: settings.deposit.refundWindowHours,
              }
            : { enabled: false },
          nextOpenSlots: (Array.isArray(slots) ? slots : []).slice(0, MAX_OPEN_SLOTS).map((slot) => ({
            date: cleanText(slot?.date, 20),
            weekday: cleanText(slot?.weekday, 20),
            start: cleanText(slot?.start, 40),
            end: cleanText(slot?.end, 40),
          })),
        }
      : {}),
  };

  const business = {
    name: cleanText(company?.name, 100),
    ...(businessTypeLabel ? { category: cleanText(businessTypeLabel, 80) } : {}),
    ...(company?.description ? { description: cleanText(company.description, 400) } : {}),
    ...(addressParts.length ? { address: addressParts.join(', ').slice(0, 200) } : {}),
    ...(company?.openingHours ? { openingHours: cleanText(company.openingHours, 180) } : {}),
    ...(company?.phone ? { phone: cleanText(company.phone, 40) } : {}),
    ...(company?.email ? { email: cleanText(company.email, 254) } : {}),
    ...(company?.website ? { website: cleanText(company.website, 200) } : {}),
    services,
    ...(menu.length ? { menu } : {}),
  };

  const total = Number(ratingSummary?.total || 0);
  const summary = {
    ...(total ? { total, likes: Number(ratingSummary?.likes || 0) } : {}),
    ...(typeof ratingSummary?.averageRating === 'number' ? { averageRating: ratingSummary.averageRating } : {}),
    recent: recentReviews,
  };

  return {
    business,
    booking,
    reviews: summary,
    appGuide: appGuide || buildGoOnAppGuide(),
  };
}

module.exports = {
  MAX_OPEN_SLOTS,
  MAX_PRODUCTS,
  MAX_REVIEWS,
  MAX_SERVICES,
  buildGoOnAppGuide,
  buildPublicAssistantContext,
  buildWeeklySchedule,
  cleanText,
  loadOpenPublicSlots,
  selectAvailableSlots,
  stripMarkdown,
};
