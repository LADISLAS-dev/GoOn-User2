const BusinessPublicEvent = require('../models/BusinessPublicEvent');
const { businessEventEngine } = require('./businessEventEngine');

function normalizeBusinessPublicEvent(input = {}, { now = new Date() } = {}) {
  const title = String(input.title || '').trim();
  const description = String(input.description || '').trim();
  const venue = String(input.venue || '').trim();
  const imageUrl = String(input.imageUrl || '').trim();
  const startsAt = new Date(input.startsAt);
  const endsAt = input.endsAt ? new Date(input.endsAt) : null;

  if (!title || title.length > 120) throw new Error('Le titre est obligatoire et limité à 120 caractères.');
  if (description.length > 1200 || venue.length > 160) throw new Error('La description ou le lieu dépasse la longueur autorisée.');
  if (imageUrl.length > 2048) throw new Error('L’image de l’événement est trop longue.');
  if (imageUrl) {
    let parsedImageUrl;
    try { parsedImageUrl = new URL(imageUrl); } catch (_) { throw new Error('L’image de l’événement doit être une URL valide.'); }
    if (!['http:', 'https:'].includes(parsedImageUrl.protocol)) throw new Error('Le protocole de l’image de l’événement est invalide.');
  }
  if (Number.isNaN(startsAt.getTime())) throw new Error('La date de début est invalide.');
  if (startsAt.getTime() < now.getTime() - (60 * 60 * 1000)) throw new Error('La date de début ne peut pas être dans le passé.');
  if (endsAt && (Number.isNaN(endsAt.getTime()) || endsAt <= startsAt)) throw new Error('La date de fin doit suivre la date de début.');
  if (endsAt && endsAt.getTime() - startsAt.getTime() > 30 * 24 * 60 * 60 * 1000) throw new Error('Un événement ne peut pas durer plus de 30 jours.');

  return { title, description, venue, imageUrl, startsAt, endsAt };
}

function createBusinessPublicEventService({ events = BusinessPublicEvent, eventEngine = businessEventEngine, now = () => new Date() } = {}) {
  return {
    async create({ company, user, input }) {
      const event = await events.create({
        ...normalizeBusinessPublicEvent(input, { now: now() }),
        companyId: company._id,
        createdBy: user._id,
        status: 'published',
      });

      try {
        await eventEngine.publish({
          eventId: `public-event:${event._id}:created`,
          eventType: 'BUSINESS_EVENT_CREATED',
          businessId: company._id,
          userId: user._id,
          priority: 'normal',
          source: 'business-public-events.create',
          metadata: {
            publicEventId: String(event._id),
            title: event.title,
            startsAt: event.startsAt,
            endsAt: event.endsAt,
            imageUrl: event.imageUrl,
          },
        });
      } catch (error) {
        console.error('BUSINESS_EVENT_CREATED event persistence failed:', error?.message || error);
      }
      return event;
    },

    async cancel(event, { userId }) {
      if (event.status === 'cancelled') return event;
      event.status = 'cancelled';
      event.cancelledBy = userId;
      await event.save();
      try {
        await eventEngine.publish({
          eventId: `public-event:${event._id}:cancelled`,
          eventType: 'BUSINESS_EVENT_CANCELLED',
          businessId: event.companyId,
          userId,
          priority: 'high',
          source: 'business-public-events.cancel',
          metadata: {
            publicEventId: String(event._id),
            title: event.title,
            startsAt: event.startsAt,
          },
        });
      } catch (error) {
        console.error('BUSINESS_EVENT_CANCELLED event persistence failed:', error?.message || error);
      }
      return event;
    },
  };
}

module.exports = { createBusinessPublicEventService, normalizeBusinessPublicEvent };