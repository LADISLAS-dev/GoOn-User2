const BusinessActivityFeedEntry = require('../models/BusinessActivityFeedEntry');
const BusinessEvent = require('../models/BusinessEvent');
const Company = require('../models/company');
const Product = require('../models/Product');
const PromotionCoupon = require('../models/PromotionCoupon');
const BusinessPublicEvent = require('../models/BusinessPublicEvent');
const { registerConsumer } = require('./businessEventEngine');
const { canDisplayPublicRetailCatalog, canDisplayPublicRestaurantMenu } = require('./productService');
const { getCompanyModuleKeys } = require('./businessModuleService');

function isPublicCompany(company) {
  return Boolean(company && (company.setupStatus === 'ready' || company.profileValidatedAt));
}

function getService(company, serviceId) {
  return (company.services || []).find((service) => String(service?._id) === String(serviceId)) || null;
}

function createBusinessActivityFeedService({ entries = BusinessActivityFeedEntry, events = BusinessEvent, companies = Company, products = Product, promotions = PromotionCoupon, publicEvents = BusinessPublicEvent, now = () => new Date() } = {}) {
  return {
    async consume(event) {
      const companyId = String(event?.businessId || '');
      if (!companyId) return null;
      const company = await companies.findById(companyId).lean();
      if (!isPublicCompany(company)) return null;

      if (event.eventType === 'BUSINESS_EVENT_CANCELLED') {
        const publicEventId = String(event.metadata?.publicEventId || '');
        if (!publicEventId) return null;
        return entries.updateOne(
          { companyId, entityId: publicEventId, eventType: 'BUSINESS_EVENT_CREATED', active: true },
          { $set: { active: false } },
        );
      }

      let entityId = companyId;
      let snapshot = {};
      let visibleFrom = event.occurredAt || event.createdAt || now();
      let expiresAt = null;

      switch (event.eventType) {
        case 'BUSINESS_CREATED':
          snapshot = { businessName: String(company.name || '').slice(0, 120) };
          break;
        case 'BUSINESS_EVENT_CREATED': {
          const publicEvent = await publicEvents.findOne({
            _id: String(event.metadata?.publicEventId || ''),
            companyId,
            status: 'published',
          }).lean();
          if (!publicEvent || (publicEvent.endsAt && new Date(publicEvent.endsAt) < now())) return null;
          entityId = String(publicEvent._id);
          snapshot = {
            title: String(publicEvent.title || '').slice(0, 120),
            startsAt: publicEvent.startsAt,
            endsAt: publicEvent.endsAt || null,
            venue: String(publicEvent.venue || '').slice(0, 160),
          };
          visibleFrom = publicEvent.createdAt || visibleFrom;
          expiresAt = publicEvent.endsAt || new Date(new Date(publicEvent.startsAt).getTime() + (24 * 60 * 60 * 1000));
          break;
        }
        case 'BUSINESS_LOCATION_CHANGED':
          snapshot = {
            previousLocation: String(event.metadata?.previousLocation || '').slice(0, 300),
            location: String(event.metadata?.location || '').slice(0, 300),
          };
          break;
        case 'BUSINESS_HOURS_CHANGED':
          snapshot = { openingHours: String(event.metadata?.openingHours || '').slice(0, 180) };
          break;
        case 'REVIEW_RESPONDED':
          snapshot = { replyAdded: true };
          break;
        case 'BUSINESS_MEDIA_UPDATED':
          snapshot = {
            carouselCount: Number(event.metadata?.carouselCount) || 0,
            galleryCount: Number(event.metadata?.galleryCount) || 0,
          };
          break;
        case 'DELIVERY_ENABLED':
          snapshot = { deliveryZoneCount: Number(event.metadata?.deliveryZoneCount) || 0 };
          break;
        case 'PRODUCT_CREATED': {
          const productId = String(event.metadata?.productId || '');
          const product = await products.findOne({ _id: productId, companyId, status: 'active', isAvailable: { $ne: false } }).lean();
          if (!product) return null;
          const isRestaurant = canDisplayPublicRestaurantMenu(company);
          const isRetail = canDisplayPublicRetailCatalog(company);
          if ((!isRestaurant && !isRetail) || (isRetail && Number(product.stockOnHand) <= 0)) return null;
          entityId = String(product._id);
          snapshot = {
            name: String(product.name || '').slice(0, 120),
            category: String(product.category || '').slice(0, 80),
            imageUrl: String(product.imageUrl || '').slice(0, 2048),
            priceMinor: Number.isSafeInteger(product.priceMinor) ? product.priceMinor : null,
            currency: String(product.currency || '').slice(0, 3),
          };
          break;
        }
        case 'PRODUCT_RESTOCKED': {
          const productId = String(event.metadata?.productId || '');
          const product = await products.findOne({
            _id: productId,
            companyId,
            status: 'active',
            isAvailable: { $ne: false },
            stockOnHand: { $gt: 0 },
          }).lean();
          const isRestaurant = canDisplayPublicRestaurantMenu(company);
          const isRetail = canDisplayPublicRetailCatalog(company);
          if (!product || (!isRestaurant && !isRetail) || (isRetail && Number(product.stockOnHand) <= 0)) return null;
          entityId = String(product._id);
          snapshot = {
            name: String(product.name || '').slice(0, 120),
            category: String(product.category || '').slice(0, 80),
            imageUrl: String(product.imageUrl || '').slice(0, 2048),
            restocked: true,
          };
          break;
        }
        case 'SERVICE_CREATED': {
          const service = getService(company, event.metadata?.serviceId);
          if (!service) return null;
          entityId = String(service._id);
          snapshot = {
            name: String(service.name || '').slice(0, 120),
            category: String(service.category || '').slice(0, 80),
            price: Number.isFinite(Number(service.price)) ? Number(service.price) : null,
          };
          break;
        }
        case 'PROMOTION_CREATED': {
          const promotionId = String(event.metadata?.promotionId || '');
          const promotion = await promotions.findOne({ _id: promotionId, companyId, status: 'active' }).lean();
          if (!promotion || !getCompanyModuleKeys(company).includes('promotions')) return null;
          entityId = String(promotion._id);
          snapshot = {
            title: String(promotion.title || '').slice(0, 100),
            discountPercent: Number(promotion.discountPercent) || 0,
            currency: String(promotion.currency || '').slice(0, 3),
          };
          visibleFrom = promotion.startsAt || visibleFrom;
          expiresAt = promotion.expiresAt || null;
          break;
        }
        default:
          return null;
      }

      const payload = {
        companyId,
        sourceEventId: String(event.eventId),
        eventType: String(event.eventType),
        entityId,
        eventAt: new Date(event.occurredAt || event.createdAt || now()),
        visibleFrom: new Date(visibleFrom),
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        active: true,
        snapshot,
      };

      try {
        return await entries.create(payload);
      } catch (error) {
        if (error?.code !== 11000) throw error;
        return entries.findOne({ sourceEventId: payload.sourceEventId });
      }
    },
  };
}

const defaultService = createBusinessActivityFeedService();
let consumerRegistered = false;

function registerBusinessActivityFeedConsumer() {
  if (consumerRegistered) return;
  registerConsumer({
    key: 'business-activity-feed',
    eventTypes: ['BUSINESS_CREATED', 'BUSINESS_EVENT_CREATED', 'BUSINESS_EVENT_CANCELLED', 'BUSINESS_LOCATION_CHANGED', 'BUSINESS_HOURS_CHANGED', 'BUSINESS_MEDIA_UPDATED', 'DELIVERY_ENABLED', 'PRODUCT_CREATED', 'PRODUCT_RESTOCKED', 'REVIEW_RESPONDED', 'SERVICE_CREATED', 'PROMOTION_CREATED'],
    startFrom: 'latest',
    handle: (event) => defaultService.consume(event),
  });
  consumerRegistered = true;
}

module.exports = {
  createBusinessActivityFeedService,
  registerBusinessActivityFeedConsumer,
};