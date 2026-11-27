import { relations } from 'drizzle-orm';
import {
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const owners = pgTable('owners', {
  id: text('id').primaryKey(),
  firebaseUid: text('firebase_uid').unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  phone: text('phone').notNull().default('Not provided'),
  location: text('location').notNull().default('Not provided'),
  division: text('division').notNull().default(''),
  district: text('district').notNull().default(''),
  upazila: text('upazila').notNull().default(''),
  postOffice: text('post_office').notNull().default(''),
  avatar: text('avatar'),
  cookieConsent: integer('cookie_consent').notNull().default(0),
  cacheConsent: integer('cache_consent').notNull().default(0),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const admins = pgTable('admins', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('super_admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminSessions = pgTable(
  'admin_sessions',
  {
    sessionId: text('session_id').primaryKey(),
    adminId: text('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    expiresAt: text('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_admin_sessions_admin').on(table.adminId)]
);

export const userSessions = pgTable(
  'user_sessions',
  {
    sessionId: text('session_id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => owners.id, { onDelete: 'cascade' }),
    csrfToken: text('csrf_token').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    expiresAt: text('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_sessions_owner').on(table.ownerId)]
);

export const pets = pgTable(
  'pets',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => owners.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    dateOfBirth: text('date_of_birth').notNull(),
    species: text('species').notNull(),
    breed: text('breed').notNull().default('Unknown'),
    gender: text('gender').notNull().default('Unknown'),
    microchip: text('microchip').notNull().default('N/A'),
    avatar: text('avatar'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_pets_owner').on(table.ownerId)]
);

export const clinics = pgTable('clinics', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  division: text('division').notNull(),
  district: text('district').notNull(),
  upazila: text('upazila').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  rating: doublePrecision('rating').notNull().default(0),
  totalReviews: integer('total_reviews').notNull().default(0),
  isOpen: integer('is_open').notNull().default(1),
  isActive: integer('is_active').notNull().default(1),
  openHours: text('open_hours').notNull(),
  servicesJson: text('services_json').notNull(),
  logo: text('logo'),
  imagesJson: text('images_json').notNull(),
});

export const doctors = pgTable('doctors', {
  id: text('id').primaryKey(),
  clinicId: text('clinic_id')
    .notNull()
    .references(() => clinics.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  avatar: text('avatar'),
  specialty: text('specialty').notNull(),
  degree: text('degree').notNull(),
  university: text('university').notNull(),
  experience: text('experience').notNull(),
  rating: doublePrecision('rating').notNull().default(0),
  totalReviews: integer('total_reviews').notNull().default(0),
  status: text('status').notNull().default('available'),
  isActive: integer('is_active').notNull().default(1),
  whatsapp: text('whatsapp'),
  facebook: text('facebook'),
  email: text('email'),
  passwordHash: text('password_hash'),
  about: text('about'),
});

export const doctorSessions = pgTable(
  'doctor_sessions',
  {
    sessionId: text('session_id').primaryKey(),
    doctorId: text('doctor_id')
      .notNull()
      .references(() => doctors.id, { onDelete: 'cascade' }),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    expiresAt: text('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_doctor_sessions_doctor').on(table.doctorId)]
);

export const doctorReviews = pgTable('doctor_reviews', {
  id: serial('id').primaryKey(),
  doctorId: text('doctor_id')
    .notNull()
    .references(() => doctors.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id'),
  reviewerName: text('reviewer_name').notNull(),
  reviewerAvatar: text('reviewer_avatar'),
  reviewDate: text('review_date').notNull(),
  rating: integer('rating').notNull(),
  reviewText: text('review_text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const campaigns = pgTable('campaigns', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  organizer: text('organizer').notNull(),
  division: text('division').notNull(),
  district: text('district').notNull(),
  upazila: text('upazila').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  status: text('status').notNull().default('upcoming'),
  isActive: integer('is_active').notNull().default(1),
  campaignType: text('campaign_type').notNull().default('free'),
  vaccinesJson: text('vaccines_json').notNull(),
  targetPets: text('target_pets').notNull(),
  description: text('description'),
  imagesJson: text('images_json').notNull(),
});

export const campaignRegistrations = pgTable(
  'campaign_registrations',
  {
    id: serial('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => owners.id, { onDelete: 'cascade' }),
    registeredAt: timestamp('registered_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uniq_campaign_owner').on(table.campaignId, table.ownerId)]
);

export const vaccines = pgTable('vaccines', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  minAgeDays: integer('min_age_days').notNull().default(0),
  intervalDays: integer('interval_days').notNull().default(0),
  doseIntervalsJson: text('dose_intervals_json').notNull().default('[]'),
  totalDoses: integer('total_doses').notNull().default(1),
  validityPeriod: text('validity_period').notNull().default('1yr'),
  targetSpeciesJson: text('target_species_json').notNull().default('["All"]'),
  image: text('image'),
});

export const vaccineManufacturers = pgTable('vaccine_manufacturers', {
  id: text('id').primaryKey(),
  vaccineId: text('vaccine_id')
    .notNull()
    .references(() => vaccines.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tradeName: text('trade_name').notNull().default(''),
  minPrice: integer('min_price').notNull().default(0),
  maxPrice: integer('max_price').notNull().default(0),
  code: text('code').notNull(),
  logo: text('logo'),
  brandPhoto: text('brand_photo'),
  minAgeDays: integer('min_age_days').notNull().default(0),
  intervalDays: integer('interval_days').notNull().default(0),
  doseIntervalsJson: text('dose_intervals_json').notNull().default('[]'),
  totalDoses: integer('total_doses').notNull().default(1),
  validityPeriod: text('validity_period').notNull().default('1yr'),
});

export const vaccineHistory = pgTable(
  'vaccine_history',
  {
    id: text('id').primaryKey(),
    petId: text('pet_id')
      .notNull()
      .references(() => pets.id, { onDelete: 'cascade' }),
    vaccineId: text('vaccine_id')
      .notNull()
      .references(() => vaccines.id, { onDelete: 'restrict' }),
    vaccineName: text('vaccine_name').notNull(),
    manufacturerName: text('manufacturer_name').notNull(),
    clinicName: text('clinic_name').notNull().default('Not specified'),
    givenDate: text('given_date'),
    expiryDate: text('expiry_date'),
    nextDoseDate: text('next_dose_date'),
    status: text('status').notNull().default('running'),
    doseNumber: integer('dose_number').notNull().default(1),
    totalDoses: integer('total_doses').notNull().default(1),
    validityPeriod: text('validity_period').notNull().default('1yr'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_history_pet_status').on(table.petId, table.status)]
);

export const vaccineDoses = pgTable(
  'vaccine_doses',
  {
    id: serial('id').primaryKey(),
    historyId: text('history_id')
      .notNull()
      .references(() => vaccineHistory.id, { onDelete: 'cascade' }),
    doseNum: integer('dose_num').notNull(),
    dueDate: text('due_date'),
    givenDate: text('given_date'),
    status: text('status').notNull().default('scheduled'),
    ageAtDose: integer('age_at_dose'),
    batchNo: text('batch_no'),
    lotNo: text('lot_no'),
    clinicName: text('clinic_name'),
    vetName: text('vet_name'),
  },
  (table) => [index('idx_doses_history').on(table.historyId)]
);

export const appointments = pgTable('appointments', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => owners.id, { onDelete: 'cascade' }),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  status: text('status').notNull().default('accepted'),
  appointmentDate: text('appointment_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const vaccineShareLinks = pgTable(
  'vaccine_share_links',
  {
    token: text('token').primaryKey(),
    petId: text('pet_id')
      .notNull()
      .references(() => pets.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => owners.id, { onDelete: 'cascade' }),
    historyId: text('history_id'),
    isActive: integer('is_active').notNull().default(1),
    scanCount: integer('scan_count').notNull().default(0),
    lastScannedAt: text('last_scanned_at'),
    expiresAt: text('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_share_pet_owner').on(table.petId, table.ownerId)]
);

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => owners.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    message: text('message').notNull(),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_support_tickets_owner').on(table.ownerId)]
);

export const siteSettings = pgTable('site_settings', {
  id: text('id').primaryKey(),
  appName: text('app_name').notNull(),
  appSubtitle: text('app_subtitle').notNull(),
  appLogo: text('app_logo'),
  aboutTitle: text('about_title').notNull(),
  aboutSubtitle: text('about_subtitle').notNull(),
  aboutMission: text('about_mission').notNull(),
  aboutFeaturesJson: text('about_features_json').notNull(),
  aboutStandardsTitle: text('about_standards_title').notNull(),
  aboutStandardsText: text('about_standards_text').notNull(),
  privacySubtitle: text('privacy_subtitle').notNull(),
  privacySectionsJson: text('privacy_sections_json').notNull(),
  termsSubtitle: text('terms_subtitle').notNull(),
  termsSectionsJson: text('terms_sections_json').notNull(),
  contactEmail: text('contact_email').notNull(),
  contactWhatsapp: text('contact_whatsapp').notNull(),
  contactFacebook: text('contact_facebook').notNull(),
  contactPhone: text('contact_phone').notNull(),
  contactAddress: text('contact_address').notNull(),
  pdfRegistryLabel: text('pdf_registry_label').notNull(),
  allowRegistration: integer('allow_registration').notNull().default(1),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ownersRelations = relations(owners, ({ many }) => ({
  sessions: many(userSessions),
  pets: many(pets),
  appointments: many(appointments),
  campaignRegistrations: many(campaignRegistrations),
  shareLinks: many(vaccineShareLinks),
  supportTickets: many(supportTickets),
}));

export const petsRelations = relations(pets, ({ one, many }) => ({
  owner: one(owners, {
    fields: [pets.ownerId],
    references: [owners.id],
  }),
  vaccineHistory: many(vaccineHistory),
  shareLinks: many(vaccineShareLinks),
}));

export const vaccineHistoryRelations = relations(vaccineHistory, ({ one, many }) => ({
  pet: one(pets, {
    fields: [vaccineHistory.petId],
    references: [pets.id],
  }),
  vaccine: one(vaccines, {
    fields: [vaccineHistory.vaccineId],
    references: [vaccines.id],
  }),
  doses: many(vaccineDoses),
}));

export const vaccineDosesRelations = relations(vaccineDoses, ({ one }) => ({
  history: one(vaccineHistory, {
    fields: [vaccineDoses.historyId],
    references: [vaccineHistory.id],
  }),
}));

export const doctorsRelations = relations(doctors, ({ one, many }) => ({
  clinic: one(clinics, {
    fields: [doctors.clinicId],
    references: [clinics.id],
  }),
  reviews: many(doctorReviews),
  sessions: many(doctorSessions),
}));

export const adminsRelations = relations(admins, ({ many }) => ({
  sessions: many(adminSessions),
}));
