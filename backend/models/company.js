const mongoose = require('mongoose');

const aiContentDraftSchema = new mongoose.Schema({
  version: { type: Number, enum: [1], default: 1 },
  source: { type: String, enum: ['ai'], default: 'ai' },
  reviewed: { type: Boolean, default: false },
  reviewedAt: { type: Date, default: null },
  businessHighlights: { type: [String], default: [] },
  suggestedCategories: { type: [String], default: [] },
  suggestedProducts: {
    type: [{
      _id: false,
      name: { type: String, required: true, trim: true, maxlength: 80 },
      category: { type: String, default: '', trim: true, maxlength: 48 },
      description: { type: String, default: '', trim: true, maxlength: 180 },
      suggestedPrice: { type: Number, default: null, min: 0, max: 1000000 },
      currency: { type: String, default: '', trim: true, maxlength: 3 },
    }],
    default: [],
  },
  businessTags: { type: [String], default: [] },
  logoIdeas: { type: [String], default: [] },
  coverImageIdeas: { type: [String], default: [] },
  welcomeMessage: { type: String, default: '', trim: true, maxlength: 400 },
  defaultNotifications: {
    type: [{ _id: false, title: { type: String, maxlength: 60 }, message: { type: String, maxlength: 160 } }],
    default: [],
  },
  policies: {
    type: [{ _id: false, title: { type: String, maxlength: 60 }, content: { type: String, maxlength: 600 } }],
    default: [],
  },
  faqs: {
    type: [{ _id: false, question: { type: String, maxlength: 120 }, answer: { type: String, maxlength: 320 } }],
    default: [],
  },
  termsOfService: { type: String, default: '', trim: true, maxlength: 1200 },
  privacyPolicy: { type: String, default: '', trim: true, maxlength: 1200 },
}, { _id: false });

const serviceAreaSchema = new mongoose.Schema({
  visibilityType: {
    type: String,
    enum: ['local', 'city', 'multi_city', 'state', 'national', 'global'],
    default: 'local',
  },
  radiusKm: { type: Number, min: 1, max: 500, default: null },
  cities: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] },
}, { _id: false });

const bookingWeeklyDaySchema = new mongoose.Schema({
  day: { type: Number, min: 0, max: 6, required: true },
  closed: { type: Boolean, default: true },
  open: { type: String, default: '09:00', trim: true, maxlength: 5 },
  close: { type: String, default: '17:00', trim: true, maxlength: 5 },
  breakStart: { type: String, default: '', trim: true, maxlength: 5 },
  breakEnd: { type: String, default: '', trim: true, maxlength: 5 },
}, { _id: false });

const bookingExceptionSchema = new mongoose.Schema({
  date: { type: String, required: true, trim: true, maxlength: 10 },
  closed: { type: Boolean, default: true },
  open: { type: String, default: '', trim: true, maxlength: 5 },
  close: { type: String, default: '', trim: true, maxlength: 5 },
  reason: { type: String, default: '', trim: true, maxlength: 80 },
}, { _id: false });

const bookingSettingsSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  slotDurationMinutes: { type: Number, min: 5, max: 480, default: 60 },
  bufferMinutes: { type: Number, min: 0, max: 240, default: 10 },
  minNoticeMinutes: { type: Number, min: 0, max: 43200, default: 120 },
  maxAdvanceDays: { type: Number, min: 1, max: 365, default: 60 },
  maxParallelBookings: { type: Number, min: 1, max: 50, default: 1 },
  autoAccept: { type: Boolean, default: false },
  timezone: { type: String, default: 'Africa/Libreville', trim: true, maxlength: 64 },
  weekly: { type: [bookingWeeklyDaySchema], default: [] },
  exceptions: { type: [bookingExceptionSchema], default: [] },
  deposit: {
    enabled: { type: Boolean, default: false },
    type: { type: String, enum: ['fixed', 'percent'], default: 'percent' },
    value: { type: Number, min: 0, max: 100000, default: 20 },
    minAmount: { type: Number, min: 0, max: 100000, default: 0 },
    refundWindowHours: { type: Number, min: 0, max: 720, default: 24 },
  },
}, { _id: false });

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    description: String,
    phone: String,
    email: String,
    website: String,
    location: String,
    neighborhood: { type: String, trim: true, default: '', maxlength: 120 },
    city: { type: String, trim: true, default: '', maxlength: 120 },
    state: { type: String, trim: true, default: '', maxlength: 120 },
    country: { type: String, trim: true, default: '', maxlength: 120 },
    openingHours: { type: String, trim: true, default: '', maxlength: 180 },
    bookingSettings: { type: bookingSettingsSchema, default: () => ({}) },
    businessTypeId: { type: String, trim: true, default: '' },
    aiContentDraft: { type: aiContentDraftSchema, default: undefined, select: false },
    platformConfig: {
      version: { type: Number, enum: [1] },
      family: { type: String, enum: ['commerce', 'services', 'marketplace', 'back_office'] },
      businessModel: { type: String, enum: ['product_sales', 'appointments', 'listings', 'internal_operations'] },
      modules: {
        required: { type: [String], default: [] },
        optional: { type: [String], default: [] },
      },
      navigation: {
        type: [{
          _id: false,
          moduleKey: { type: String, required: true, trim: true },
          label: { type: String, required: true, trim: true, maxlength: 36 },
        }],
        default: [],
      },
    },
    designPresetId: {
      type: String,
      enum: ['signature', 'studio', 'market', 'atelier', 'wellness', 'editorial'],
      default: 'signature',
    },
    businessExperience: {
      version: { type: Number, enum: [1], default: 1 },
      layoutId: {
        type: String,
        enum: ['restaurant', 'catalog', 'booking', 'portfolio', 'consulting', 'professional'],
        default: 'professional',
        required: true,
      },
      source: { type: String, enum: ['ai', 'template'], default: 'template' },
      sections: {
        type: [{
          _id: false,
          key: {
            type: String,
            enum: ['intro', 'services', 'menu', 'products', 'booking', 'gallery', 'testimonials', 'location', 'contact', 'faq'],
            required: true,
          },
          title: { type: String, required: true, trim: true, maxlength: 48 },
        }],
        default: [],
      },
    },
    categoryId: String,
    categoryIds: {
      type: [String],
      default: [],
    },
    beautyServiceCategories: {
      type: [{
        _id: false,
        id: { type: String, required: true, trim: true },
        fr: { type: String, trim: true },
        en: { type: String, trim: true },
      }],
      default: [],
    },
    serviceCategories: {
      type: [{
        _id: false,
        id: { type: String, required: true, trim: true },
        fr: { type: String, required: true, trim: true, maxlength: 36 },
        en: { type: String, required: true, trim: true, maxlength: 36 },
      }],
      default: [],
    },
    logo: String,
    backgroundImage: String,
    latitude: Number,
    longitude: Number,
    locationPoint: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
        validate: {
          validator: (coordinates) => !coordinates?.length || coordinates.length === 2,
          message: 'locationPoint must contain longitude and latitude.',
        },
      },
    },
    serviceArea: { type: serviceAreaSchema, default: () => ({}) },
    deliveryZones: {
      type: [{
        _id: false,
        maxDistanceKm: { type: Number, min: 0, max: 500, required: true },
        feeMinor: { type: Number, min: 0, required: true },
        currency: { type: String, uppercase: true, minlength: 3, maxlength: 3, required: true },
      }],
      default: [],
    },

    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    enabledModules: {
      type: [
        {
          _id: false,
          key: { type: String, required: true, trim: true },
          enabled: { type: Boolean, default: true },
        },
      ],
      default: undefined,
    },

    carouselImages: {
      type: [String],
      default: [],
    },

    galleryImages: {
      type: [String],
      default: [],
    },

    services: [
      {
        name: String,
        brand: { type: String, trim: true, maxlength: 60, default: '' },
        vehicleType: { type: String, trim: true, maxlength: 36, default: '' },
        transmission: { type: String, trim: true, maxlength: 24, default: '' },
        fuelType: { type: String, trim: true, maxlength: 24, default: '' },
        seats: { type: Number, min: 1, max: 100, default: null },
        luggage: { type: Number, min: 0, max: 100, default: null },
        trunkCapacity: { type: String, trim: true, maxlength: 32, default: '' },
        engine: { type: String, trim: true, maxlength: 32, default: '' },
        fuelEconomy: { type: String, trim: true, maxlength: 40, default: '' },
        features: { type: [String], default: [] },
        price: Number,
        priceUnit: { type: String, enum: ['day', 'week', 'month'], default: 'day' },
        image: String,
        imageSource: { type: String, enum: ['', 'owner', 'industry-template'], default: '' },
        images: { type: [String], default: [] },
        video: String,
        description: String,
        category: { type: String, trim: true, maxlength: 36, default: '' },
        categoryId: { type: String, trim: true, default: '' },
      },
    ],
    starterMenuSuggestions: {
      type: [{
        _id: false,
        name: { type: String, required: true, trim: true, maxlength: 120 },
        description: { type: String, default: '', trim: true, maxlength: 500 },
        category: { type: String, default: '', trim: true, maxlength: 80 },
        imageUrl: { type: String, default: '', trim: true, maxlength: 2048 },
      }],
      default: [],
    },

    // Visibility guard: draft/unverified companies stay private until approved.
    isDraft: {
      type: Boolean,
      default: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    setupStatus: {
      type: String,
      default: 'draft',
      trim: true,
    },
    profileValidatedAt: {
      type: Date,
      default: null,
    },
    archive: {
      archivedAt: { type: Date, default: null },
      archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      previousSetupStatus: { type: String, default: '' },
      previousProfileValidatedAt: { type: Date, default: null },
      previousIsDraft: { type: Boolean, default: true },
      previousIsVerified: { type: Boolean, default: false },
    },
    paymentAccounts: {
      stripe: {
        accountId: { type: String, default: '', trim: true },
        mode: { type: String, enum: ['test', 'live'], default: null },
        accountType: { type: String, enum: ['v2_full', 'express', 'standard', 'custom'], default: 'v2_full' },
        testAccountId: { type: String, default: '', trim: true },
        liveAccountId: { type: String, default: '', trim: true },
        legacyTestAccountId: { type: String, default: '', trim: true },
        legacyLiveAccountId: { type: String, default: '', trim: true },
        oauthStateHash: { type: String, default: '', select: false },
        oauthStateExpiresAt: { type: Date, default: null, select: false },
        detailsSubmitted: { type: Boolean, default: false },
        chargesEnabled: { type: Boolean, default: false },
        payoutsEnabled: { type: Boolean, default: false },
      },
      paypal: {
        merchantId: { type: String, default: '', trim: true },
        trackingId: { type: String, default: '', trim: true },
        onboardingStatus: { type: String, enum: ['not_connected', 'pending', 'connected'], default: 'not_connected' },
      },
    },
  },
  { timestamps: true }
);

companySchema.index({ locationPoint: '2dsphere' }, { name: 'company_location_point_2dsphere' });
companySchema.index({ latitude: 1, longitude: 1 }, { name: 'company_legacy_coordinates' });
companySchema.index({ setupStatus: 1, createdAt: -1, _id: -1 }, { name: 'company_discovery_recent_status' });
companySchema.index({ createdAt: -1, _id: -1 }, { name: 'company_discovery_recent' });
companySchema.index({ businessTypeId: 1, createdAt: -1, _id: -1 }, { name: 'company_discovery_business_type_recent' });
companySchema.index({ categoryId: 1, createdAt: -1, _id: -1 }, { name: 'company_discovery_category_recent' });
companySchema.index({ categoryIds: 1, createdAt: -1, _id: -1 }, { name: 'company_discovery_categories_recent' });
companySchema.index({
  name: 'text',
  location: 'text',
  neighborhood: 'text',
  city: 'text',
  state: 'text',
  country: 'text',
  'serviceArea.cities': 'text',
}, {
  name: 'company_discovery_text',
  weights: { name: 10, city: 8, neighborhood: 7, 'serviceArea.cities': 7, location: 5, state: 3, country: 2 },
});

companySchema.pre('validate', function syncLocationPoint() {
  const latitude = Number(this.latitude);
  const longitude = Number(this.longitude);
  if (this.latitude != null && this.longitude != null
    && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && Number.isFinite(longitude) && Math.abs(longitude) <= 180) {
    this.locationPoint = { type: 'Point', coordinates: [longitude, latitude] };
  } else if (this.latitude == null || this.longitude == null) {
    this.locationPoint = undefined;
  }
});

companySchema.pre('findOneAndUpdate', function syncUpdatedLocationPoint() {
  const update = this.getUpdate() || {};
  const setValues = update.$set || update;
  if (Object.prototype.hasOwnProperty.call(setValues, 'latitude')
    || Object.prototype.hasOwnProperty.call(setValues, 'longitude')) {
    const latitude = Number(setValues.latitude);
    const longitude = Number(setValues.longitude);
    if (setValues.latitude != null && setValues.longitude != null
      && Number.isFinite(latitude) && Math.abs(latitude) <= 90
      && Number.isFinite(longitude) && Math.abs(longitude) <= 180) {
      setValues.locationPoint = { type: 'Point', coordinates: [longitude, latitude] };
    } else if (setValues.latitude == null || setValues.longitude == null) {
      setValues.locationPoint = null;
    }
    this.setUpdate(update);
  }
});

module.exports = mongoose.model('Company', companySchema);