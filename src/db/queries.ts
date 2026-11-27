import crypto from 'node:crypto';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  adminSessions,
  admins,
  appointments,
  campaignRegistrations,
  campaigns,
  clinics,
  doctorReviews,
  doctorSessions,
  doctors,
  owners,
  pets,
  siteSettings,
  supportTickets,
  userSessions,
  vaccineDoses,
  vaccineHistory,
  vaccineManufacturers,
  vaccines,
  vaccineShareLinks,
} from './schema.ts';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function getSpeciesDefaultAvatar(speciesRaw: string): string {
  const s = speciesRaw.trim().toLowerCase();
  if (s === 'cat') return 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=300&h=300&fit=crop';
  if (s === 'rabbit') return 'https://images.unsplash.com/photo-1585110396000-c9ffd4e4b308?w=300&h=300&fit=crop';
  if (s === 'bird') return 'https://images.unsplash.com/photo-1552728089-57bdde30beb3?w=300&h=300&fit=crop';
  return 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=300&h=300&fit=crop';
}

export function normalizeDoseIntervals(
  totalDoses: number,
  rawIntervals?: unknown,
  fallbackIntervalDays = 0
): number[] {
  const gapCount = Math.max(0, Math.round(totalDoses) - 1);
  if (gapCount === 0) return [];

  let parsed: unknown[] = [];
  if (Array.isArray(rawIntervals)) {
    parsed = rawIntervals;
  } else if (typeof rawIntervals === 'string' && rawIntervals.trim()) {
    try {
      const jsonVal = JSON.parse(rawIntervals);
      if (Array.isArray(jsonVal)) parsed = jsonVal;
    } catch {
      parsed = [];
    }
  }

  const cleanFallback = Number.isFinite(Number(fallbackIntervalDays))
    ? Math.max(0, Math.round(Number(fallbackIntervalDays)))
    : 0;
  const out: number[] = [];
  for (let i = 0; i < gapCount; i++) {
    const candidate = parsed[i];
    if (candidate !== undefined && candidate !== null && Number.isFinite(Number(candidate))) {
      out.push(Math.max(0, Math.round(Number(candidate))));
    } else if (out.length > 0) {
      out.push(out[out.length - 1]);
    } else {
      out.push(cleanFallback);
    }
  }
  return out;
}

export function parseVaccineDoseIntervals(v: {
  totalDoses: number;
  intervalDays: number;
  doseIntervalsJson?: string | null;
}): number[] {
  return normalizeDoseIntervals(v.totalDoses, v.doseIntervalsJson, v.intervalDays);
}

export const VACCINE_SPECIES_OPTIONS = ['Cat', 'Dog', 'Rabbit', 'Bird', 'Other'] as const;

export function normalizeTargetSpeciesInput(raw: unknown): string[] {
  let items: string[] = [];
  if (Array.isArray(raw)) {
    items = raw.map((item) => String(item || '').trim()).filter(Boolean);
  } else if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          items = parsed.map((item) => String(item || '').trim()).filter(Boolean);
        }
      } catch {
        items = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
      }
    } else {
      items = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  if (items.length === 0) return ['All'];
  const lower = items.map((s) => s.toLowerCase());
  if (lower.includes('all') || lower.includes('all species')) return ['All'];

  const canonical = new Set<string>();
  for (const s of lower) {
    if (s === 'cat' || s === 'cats') canonical.add('Cat');
    else if (s === 'dog' || s === 'dogs') canonical.add('Dog');
    else if (s === 'rabbit' || s === 'rabbits') canonical.add('Rabbit');
    else if (s === 'bird' || s === 'birds') canonical.add('Bird');
    else if (s === 'other' || s === 'others') canonical.add('Other');
  }
  const ordered = VACCINE_SPECIES_OPTIONS.filter((opt) => canonical.has(opt));
  if (ordered.length === 0) return ['All'];
  return ordered;
}

export function parseTargetSpecies(rawJson?: string | null): string[] {
  return normalizeTargetSpeciesInput(rawJson || '["All"]');
}

export function isVaccineForPetSpecies(targetSpecies: string[] | string | null | undefined, petSpecies?: string | null): boolean {
  const allowed = normalizeTargetSpeciesInput(targetSpecies);
  if (allowed.length === 0 || allowed.includes('All')) return true;
  const petLower = String(petSpecies || '').trim().toLowerCase();
  if (!petLower) return false;
  const allowedLower = allowed.map((s) => s.toLowerCase());
  if (['cat', 'dog', 'rabbit', 'bird'].includes(petLower)) {
    return allowedLower.includes(petLower);
  }
  return allowedLower.includes('other') || allowedLower.includes(petLower);
}

function doesManufacturerMatchLabel(
  m: { name: string; tradeName?: string | null },
  rawLabel?: string | null
): boolean {
  const raw = String(rawLabel || '').trim();
  if (!raw) return false;
  const rawLower = raw.toLowerCase();
  const parenMatch = raw.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  const companyPart = parenMatch ? parenMatch[1].trim().toLowerCase() : rawLower;
  const tradePart = parenMatch ? parenMatch[2].trim().toLowerCase() : '';
  const mNameLower = m.name.trim().toLowerCase();
  const mTradeLower = String(m.tradeName || '').trim().toLowerCase();
  if (mTradeLower && `${mNameLower} (${mTradeLower})` === rawLower) return true;
  if (tradePart && mTradeLower) {
    return mNameLower === companyPart && mTradeLower === tradePart;
  }
  if (mTradeLower && mTradeLower === rawLower) return true;
  if (mNameLower === rawLower || mNameLower === companyPart) return true;
  return false;
}

async function resolveManufacturerForVaccine(
  vaccineId: string,
  manufacturerId?: string | null,
  manufacturerName?: string | null
) {
  const rows = await db
    .select()
    .from(vaccineManufacturers)
    .where(eq(vaccineManufacturers.vaccineId, vaccineId));
  if (rows.length === 0) return null;
  if (manufacturerId) {
    const byId = rows.find((m) => m.id === manufacturerId);
    if (byId) return byId;
  }
  if (manufacturerName) {
    const byName = rows.find((m) => doesManufacturerMatchLabel(m, manufacturerName));
    if (byName) return byName;
  }
  return null;
}

class DomainValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainValidationError';
  }
}

function wrapDbError(error: unknown, message = 'Database query failed. Please try again later.'): never {
  if (error instanceof DomainValidationError) {
    throw error;
  }
  console.error('Cloud SQL query error:', error);
  throw new Error(message, { cause: error });
}

let catalogEnsured = false;
export async function ensureCatalogSeeded(): Promise<void> {
  if (catalogEnsured) return;
  try {
    const existingVaccines = await db.select({ id: vaccines.id }).from(vaccines).limit(1);
    const existingClinics = await db.select({ id: clinics.id }).from(clinics).limit(1);
    if (existingVaccines.length > 0 && existingClinics.length > 0) {
      // Backfill legacy combined "Company (TradeName)" manufacturer rows & seed Square Rabisin once
      const existingMfgs = await db
        .select({
          id: vaccineManufacturers.id,
          name: vaccineManufacturers.name,
          tradeName: vaccineManufacturers.tradeName,
        })
        .from(vaccineManufacturers);
      let hadLegacyTradeBackfill = false;
      for (const m of existingMfgs) {
        if (!m.tradeName || !m.tradeName.trim()) {
          const match = m.name.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
          if (match) {
            hadLegacyTradeBackfill = true;
            await db
              .update(vaccineManufacturers)
              .set({
                name: match[1].trim(),
                tradeName: match[2].trim(),
              })
              .where(eq(vaccineManufacturers.id, m.id));
          }
        }
      }
      const hasSquareRabies = existingMfgs.some(
        (m) => m.id === 'rab-003' || (m.name.toLowerCase().includes('square') && (m.tradeName || '').toLowerCase().includes('rabisin'))
      );
      if (!hasSquareRabies && hadLegacyTradeBackfill) {
        await db
          .insert(vaccineManufacturers)
          .values({
            id: 'rab-003',
            vaccineId: 'rabies',
            name: 'Square Pharmaceuticals',
            tradeName: 'Rabisin Rabies Vaccine',
            minPrice: 320,
            maxPrice: 480,
            code: 'RAB-SQU-003',
            minAgeDays: 84,
            intervalDays: 0,
            totalDoses: 1,
            validityPeriod: '1yr',
          })
          .onConflictDoNothing();
      } else if (!existingMfgs.some((m) => m.id === 'rab-003') && existingMfgs.some((m) => m.id === 'rab-001')) {
        await db
          .insert(vaccineManufacturers)
          .values({
            id: 'rab-003',
            vaccineId: 'rabies',
            name: 'Square Pharmaceuticals',
            tradeName: 'Rabisin Rabies Vaccine',
            minPrice: 320,
            maxPrice: 480,
            code: 'RAB-SQU-003',
            minAgeDays: 84,
            intervalDays: 0,
            totalDoses: 1,
            validityPeriod: '1yr',
          })
          .onConflictDoNothing();
      }
      catalogEnsured = true;
      return;
    }

    await db
      .insert(clinics)
      .values([
        {
          id: 'CLN-001',
          name: 'PetCare Hospital Dhaka',
          division: 'Dhaka',
          district: 'Dhaka',
          upazila: 'Tejgaon',
          address: 'House 15, Road 7, Tejgaon Industrial Area',
          phone: '+880 1234-567890',
          email: 'info@petcarebd.com',
          rating: 4.8,
          totalReviews: 124,
          isOpen: 1,
          openHours: '9:00 AM - 9:00 PM',
          servicesJson: '["Vaccination","Surgery","Dental","Grooming","Emergency"]',
          logo: 'https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=100&h=100&fit=crop',
          imagesJson:
            '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop","https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=400&h=300&fit=crop"]',
        },
        {
          id: 'CLN-002',
          name: 'Paws & Claws Veterinary',
          division: 'Dhaka',
          district: 'Dhaka',
          upazila: 'Dhanmondi',
          address: 'House 32, Road 27, Dhanmondi R/A',
          phone: '+880 1234-567891',
          email: 'contact@pawsclaws.bd',
          rating: 4.6,
          totalReviews: 98,
          isOpen: 1,
          openHours: '10:00 AM - 8:00 PM',
          servicesJson: '["Vaccination","General Checkup","Surgery","Pet Food"]',
          logo: 'https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=100&h=100&fit=crop',
          imagesJson: '["https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=400&h=300&fit=crop"]',
        },
        {
          id: 'CLN-003',
          name: 'Animal Care Center',
          division: 'Dhaka',
          district: 'Gazipur',
          upazila: 'Gazipur Sadar',
          address: 'Station Road, Gazipur',
          phone: '+880 1234-567892',
          email: 'care@animalcenter.bd',
          rating: 4.3,
          totalReviews: 67,
          isOpen: 0,
          openHours: '8:00 AM - 6:00 PM',
          servicesJson: '["Vaccination","Surgery","X-Ray"]',
          logo: 'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=100&h=100&fit=crop',
          imagesJson: '[]',
        },
        {
          id: 'CLN-004',
          name: 'City Vet Clinic',
          division: 'Chittagong',
          district: 'Chittagong',
          upazila: 'Chittagong Sadar',
          address: 'O.R. Nizam Road, Chittagong',
          phone: '+880 1234-567893',
          email: 'cityvet@ctg.bd',
          rating: 4.5,
          totalReviews: 85,
          isOpen: 1,
          openHours: '9:00 AM - 8:00 PM',
          servicesJson: '["Vaccination","Surgery","Grooming","Boarding"]',
          logo: 'https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=100&h=100&fit=crop',
          imagesJson: '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop"]',
        },
        {
          id: 'CLN-005',
          name: 'Sylhet Pet Hospital',
          division: 'Sylhet',
          district: 'Sylhet',
          upazila: 'Sylhet Sadar',
          address: 'Zindabazar, Sylhet',
          phone: '+880 1234-567894',
          email: 'sylhetpet@syl.bd',
          rating: 4.2,
          totalReviews: 45,
          isOpen: 1,
          openHours: '10:00 AM - 7:00 PM',
          servicesJson: '["Vaccination","General Checkup","Deworming"]',
          logo: 'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=100&h=100&fit=crop',
          imagesJson: '[]',
        },
        {
          id: 'CLN-006',
          name: 'Khulna Animal Hospital',
          division: 'Khulna',
          district: 'Khulna',
          upazila: 'Khulna Sadar',
          address: 'KDA Avenue, Khulna',
          phone: '+880 1234-567895',
          email: 'khulna@animal.bd',
          rating: 4.4,
          totalReviews: 56,
          isOpen: 0,
          openHours: '9:00 AM - 6:00 PM',
          servicesJson: '["Vaccination","Surgery","Emergency"]',
          logo: 'https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=100&h=100&fit=crop',
          imagesJson: '[]',
        },
        {
          id: 'CLN-007',
          name: 'Rajshahi Pet Care',
          division: 'Rajshahi',
          district: 'Rajshahi',
          upazila: 'Rajshahi Sadar',
          address: 'Shaheb Bazar, Rajshahi',
          phone: '+880 1234-567896',
          email: 'rajshahi@pet.bd',
          rating: 4.1,
          totalReviews: 38,
          isOpen: 1,
          openHours: '10:00 AM - 8:00 PM',
          servicesJson: '["Vaccination","Grooming","Pet Food"]',
          logo: 'https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=100&h=100&fit=crop',
          imagesJson: '[]',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(doctors)
      .values([
        {
          id: 'DOC-001',
          clinicId: 'CLN-001',
          name: 'Dr. Sarah Rahman',
          avatar: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=200&h=200&fit=crop',
          specialty: 'Veterinary Surgeon',
          degree: 'Doctor of Veterinary Medicine (DVM)',
          university: 'Bangladesh Agricultural University',
          experience: '12 years',
          rating: 4.9,
          totalReviews: 89,
          status: 'available',
          whatsapp: '+880 1712-345678',
          facebook: 'https://facebook.com/drsarahrahman',
          email: 'dr.sarah@petcarebd.com',
          about:
            'Specialized in small animal surgery with over 12 years of experience. Expert in orthopedic and soft tissue surgeries.',
        },
        {
          id: 'DOC-002',
          clinicId: 'CLN-002',
          name: 'Dr. Kamal Hossain',
          avatar: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop',
          specialty: 'Pet Dermatologist',
          degree: 'DVM, PhD (Dermatology)',
          university: 'Chittagong Veterinary and Animal Sciences University',
          experience: '8 years',
          rating: 4.7,
          totalReviews: 56,
          status: 'busy',
          whatsapp: '+880 1812-345679',
          facebook: 'https://facebook.com/drkamalhossain',
          email: 'dr.kamal@pawsclaws.bd',
          about:
            'Expert in pet skin conditions, allergies, and dermatological treatments. Published researcher in veterinary dermatology.',
        },
        {
          id: 'DOC-003',
          clinicId: 'CLN-001',
          name: 'Dr. Fatima Akter',
          avatar: 'https://images.unsplash.com/photo-1594824476967-48c8b964273f?w=200&h=200&fit=crop',
          specialty: 'Vaccination Specialist',
          degree: 'DVM, Diploma (Immunology)',
          university: 'Sher-e-Bangla Agricultural University',
          experience: '6 years',
          rating: 4.8,
          totalReviews: 42,
          status: 'available',
          whatsapp: '+880 1912-345680',
          facebook: 'https://facebook.com/drfatimaakter',
          email: 'dr.fatima@petcarebd.com',
          about: 'Dedicated vaccination specialist with expertise in immunology and preventive care for pets.',
        },
        {
          id: 'DOC-004',
          clinicId: 'CLN-002',
          name: 'Dr. Arif Khan',
          avatar: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?w=200&h=200&fit=crop',
          specialty: 'General Veterinarian',
          degree: 'Doctor of Veterinary Medicine (DVM)',
          university: 'Bangladesh Agricultural University',
          experience: '15 years',
          rating: 4.6,
          totalReviews: 72,
          status: 'available',
          whatsapp: '+880 1712-345681',
          facebook: 'https://facebook.com/drarifkhan',
          email: 'dr.arif@pawsclaws.bd',
          about: 'Experienced general practitioner with 15 years in pet healthcare. Special interest in internal medicine.',
        },
        {
          id: 'DOC-005',
          clinicId: 'CLN-002',
          name: 'Dr. Nusrat Jahan',
          avatar: 'https://images.unsplash.com/photo-1651008376811-b90baee60c1f?w=200&h=200&fit=crop',
          specialty: 'Pet Nutritionist',
          degree: 'DVM, MSc (Nutrition)',
          university: 'Bangladesh Agricultural University',
          experience: '5 years',
          rating: 4.5,
          totalReviews: 31,
          status: 'offline',
          whatsapp: '+880 1812-345682',
          facebook: 'https://facebook.com/drnusratjahan',
          email: 'dr.nusrat@pawsclaws.bd',
          about:
            'Specialized in pet nutrition and dietary planning. Helps manage obesity, allergies, and special dietary needs.',
        },
        {
          id: 'DOC-006',
          clinicId: 'CLN-003',
          name: 'Dr. Rahim Uddin',
          avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=200&h=200&fit=crop',
          specialty: 'Orthopedic Surgeon',
          degree: 'DVM, MS (Ortho)',
          university: 'Chittagong Veterinary and Animal Sciences University',
          experience: '10 years',
          rating: 4.4,
          totalReviews: 45,
          status: 'offline',
          whatsapp: '+880 1912-345683',
          facebook: 'https://facebook.com/drrahimuddin',
          email: 'dr.rahim@animalcenter.bd',
          about:
            'Expert in orthopedic surgeries including fracture repair, joint replacement, and spinal surgeries.',
        },
        {
          id: 'DOC-007',
          clinicId: 'CLN-004',
          name: 'Dr. Hasan Mahmud',
          avatar: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop',
          specialty: 'Exotic Animal Specialist',
          degree: 'DVM, Certificate (Exotics)',
          university: 'Royal Veterinary College, UK',
          experience: '9 years',
          rating: 4.8,
          totalReviews: 38,
          status: 'available',
          whatsapp: '+880 1712-345684',
          facebook: 'https://facebook.com/drhasanmahmud',
          email: 'dr.hasan@cityvet.bd',
          about:
            'Specialized in exotic pets including birds, reptiles, and small mammals. International training in exotic animal medicine.',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(campaigns)
      .values([
        {
          id: 'CMP-001',
          name: 'Free Rabies Vaccination Drive',
          organizer: 'PetCare Hospital Dhaka',
          division: 'Dhaka',
          district: 'Dhaka',
          upazila: 'Tejgaon',
          address: 'House 15, Road 7, Tejgaon Industrial Area',
          phone: '+880 1234-567890',
          email: 'info@petcarebd.com',
          startDate: '2024-07-01',
          endDate: '2024-07-07',
          startTime: '9:00 AM',
          endTime: '5:00 PM',
          status: 'upcoming',
          campaignType: 'free',
          vaccinesJson: '["Rabies Vaccine"]',
          targetPets: 'Dogs & Cats',
          description:
            'Free rabies vaccination for all pets. Bring your pet ID and previous vaccination records if available.',
          imagesJson:
            '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop","https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=400&h=300&fit=crop"]',
        },
        {
          id: 'CMP-002',
          name: 'Discounted FMD Vaccination Camp',
          organizer: 'Paws & Claws Veterinary',
          division: 'Dhaka',
          district: 'Dhaka',
          upazila: 'Dhanmondi',
          address: 'House 32, Road 27, Dhanmondi R/A',
          phone: '+880 1234-567891',
          email: 'contact@pawsclaws.bd',
          startDate: '2024-06-20',
          endDate: '2024-06-25',
          startTime: '10:00 AM',
          endTime: '6:00 PM',
          status: 'ongoing',
          campaignType: 'discounted',
          vaccinesJson: '["FMD Vaccine"]',
          targetPets: 'Cattle & Goats',
          description: '50% discount on FMD vaccination. Limited slots available. Register now!',
          imagesJson: '["https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=400&h=300&fit=crop"]',
        },
        {
          id: 'CMP-003',
          name: 'Annual Pet Health Camp',
          organizer: 'Animal Care Center',
          division: 'Dhaka',
          district: 'Gazipur',
          upazila: 'Gazipur Sadar',
          address: 'Station Road, Gazipur',
          phone: '+880 1234-567892',
          email: 'care@animalcenter.bd',
          startDate: '2024-05-01',
          endDate: '2024-05-05',
          startTime: '8:00 AM',
          endTime: '4:00 PM',
          status: 'ended',
          campaignType: 'free',
          vaccinesJson: '["Rabies Vaccine","FMD Vaccine"]',
          targetPets: 'All Pets',
          description: 'Complete health checkup and free vaccination camp. Registration closed.',
          imagesJson: '[]',
        },
        {
          id: 'CMP-004',
          name: 'Pet Deworming Campaign',
          organizer: 'City Vet Clinic',
          division: 'Chittagong',
          district: 'Chittagong',
          upazila: 'Chittagong Sadar',
          address: 'O.R. Nizam Road, Chittagong',
          phone: '+880 1234-567893',
          email: 'cityvet@ctg.bd',
          startDate: '2024-08-01',
          endDate: '2024-08-10',
          startTime: '9:00 AM',
          endTime: '3:00 PM',
          status: 'upcoming',
          campaignType: 'free',
          vaccinesJson: '["Deworming"]',
          targetPets: 'All Pets',
          description: 'Free deworming for all pets. Bring your pet for a quick checkup.',
          imagesJson: '[]',
        },
        {
          id: 'CMP-005',
          name: 'Sylhet Vaccination Week',
          organizer: 'Sylhet Pet Hospital',
          division: 'Sylhet',
          district: 'Sylhet',
          upazila: 'Sylhet Sadar',
          address: 'Zindabazar, Sylhet',
          phone: '+880 1234-567894',
          email: 'sylhetpet@syl.bd',
          startDate: '2024-06-15',
          endDate: '2024-06-22',
          startTime: '10:00 AM',
          endTime: '7:00 PM',
          status: 'ongoing',
          campaignType: 'discounted',
          vaccinesJson: '["Rabies Vaccine","FMD Vaccine"]',
          targetPets: 'Dogs, Cats & Cattle',
          description: 'Special vaccination week with 30% discount on all vaccines.',
          imagesJson: '[]',
        },
        {
          id: 'CMP-006',
          name: 'Khulna Pet Health Drive',
          organizer: 'Khulna Animal Hospital',
          division: 'Khulna',
          district: 'Khulna',
          upazila: 'Khulna Sadar',
          address: 'KDA Avenue, Khulna',
          phone: '+880 1234-567895',
          email: 'khulna@animal.bd',
          startDate: '2024-04-01',
          endDate: '2024-04-05',
          startTime: '9:00 AM',
          endTime: '6:00 PM',
          status: 'ended',
          campaignType: 'free',
          vaccinesJson: '["General Checkup"]',
          targetPets: 'All Pets',
          description: 'Free general health checkup for all pets in Khulna area.',
          imagesJson: '[]',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(vaccines)
      .values([
        { id: 'rabies', name: 'Rabies Vaccine', minAgeDays: 84, intervalDays: 0, totalDoses: 1, validityPeriod: '1yr' },
        {
          id: 'fmd',
          name: 'FMD Vaccine (Foot and Mouth Disease)',
          minAgeDays: 90,
          intervalDays: 21,
          totalDoses: 2,
          validityPeriod: '6mo',
        },
        { id: 'brucellosis', name: 'Brucellosis Vaccine', minAgeDays: 180, intervalDays: 30, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'blackleg', name: 'Blackleg Vaccine', minAgeDays: 60, intervalDays: 21, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'anthrax', name: 'Anthrax Vaccine', minAgeDays: 120, intervalDays: 0, totalDoses: 1, validityPeriod: '1yr' },
        {
          id: 'ibr',
          name: 'Infectious Bovine Rhinotracheitis (IBR) Vaccine',
          minAgeDays: 150,
          intervalDays: 21,
          totalDoses: 2,
          validityPeriod: '1yr',
        },
        {
          id: 'bvd',
          name: 'Bovine Viral Diarrhea (BVD) Vaccine',
          minAgeDays: 120,
          intervalDays: 21,
          totalDoses: 2,
          validityPeriod: '1yr',
        },
        { id: 'leptospirosis', name: 'Leptospirosis Vaccine', minAgeDays: 90, intervalDays: 14, totalDoses: 2, validityPeriod: '1yr' },
        {
          id: 'dhpp',
          name: 'DHPP Vaccine (Distemper, Hepatitis, Parvovirus, Parainfluenza)',
          minAgeDays: 42,
          intervalDays: 21,
          totalDoses: 3,
          validityPeriod: '1yr',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(vaccineManufacturers)
      .values([
        { id: 'rab-001', vaccineId: 'rabies', name: 'Zoetis', tradeName: 'Rabvac 3', minPrice: 350, maxPrice: 550, code: 'RAB-ZOE-001', minAgeDays: 84, intervalDays: 0, totalDoses: 1, validityPeriod: '1yr' },
        { id: 'rab-002', vaccineId: 'rabies', name: 'Merck Animal Health', tradeName: 'Nobivac Rabies', minPrice: 400, maxPrice: 600, code: 'RAB-MER-002', minAgeDays: 84, intervalDays: 0, totalDoses: 1, validityPeriod: '1yr' },
        { id: 'rab-003', vaccineId: 'rabies', name: 'Square Pharmaceuticals', tradeName: 'Rabisin Rabies Vaccine', minPrice: 320, maxPrice: 480, code: 'RAB-SQU-003', minAgeDays: 84, intervalDays: 0, totalDoses: 1, validityPeriod: '1yr' },
        { id: 'fmd-001', vaccineId: 'fmd', name: 'Boehringer Ingelheim', tradeName: 'FMD-Vac', minPrice: 300, maxPrice: 500, code: 'FMD-BOE-001', minAgeDays: 90, intervalDays: 21, totalDoses: 2, validityPeriod: '6mo' },
        { id: 'fmd-002', vaccineId: 'fmd', name: 'Indian Immunologicals', tradeName: 'Raksha', minPrice: 250, maxPrice: 450, code: 'FMD-IND-002', minAgeDays: 90, intervalDays: 21, totalDoses: 2, validityPeriod: '6mo' },
        { id: 'bru-001', vaccineId: 'brucellosis', name: 'CZ Veterinaria', tradeName: 'Brucella Abortus', minPrice: 600, maxPrice: 900, code: 'BRU-CZV-001', minAgeDays: 180, intervalDays: 30, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'bru-002', vaccineId: 'brucellosis', name: 'Zoetis', tradeName: 'Brucellosis Vaccine', minPrice: 650, maxPrice: 950, code: 'BRU-ZOE-002', minAgeDays: 180, intervalDays: 30, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'blk-001', vaccineId: 'blackleg', name: 'Zoetis', tradeName: 'Ultrabac 7', minPrice: 280, maxPrice: 450, code: 'BLK-ZOE-001', minAgeDays: 60, intervalDays: 21, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'blk-002', vaccineId: 'blackleg', name: 'Merck Animal Health', tradeName: 'Vision 7', minPrice: 300, maxPrice: 480, code: 'BLK-MER-002', minAgeDays: 60, intervalDays: 21, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'ant-001', vaccineId: 'anthrax', name: 'Zoetis', tradeName: 'Anthrax Spore Vaccine', minPrice: 200, maxPrice: 350, code: 'ANT-ZOE-001', minAgeDays: 120, intervalDays: 0, totalDoses: 1, validityPeriod: '1yr' },
        { id: 'ant-002', vaccineId: 'anthrax', name: 'Colorado Serum', tradeName: 'Anthrax Vaccine', minPrice: 180, maxPrice: 320, code: 'ANT-COS-002', minAgeDays: 120, intervalDays: 0, totalDoses: 1, validityPeriod: '1yr' },
        { id: 'ibr-001', vaccineId: 'ibr', name: 'Boehringer Ingelheim', tradeName: 'Bovilis IBR', minPrice: 450, maxPrice: 700, code: 'IBR-BOE-001', minAgeDays: 150, intervalDays: 21, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'ibr-002', vaccineId: 'ibr', name: 'Merck Animal Health', tradeName: 'Bovishield IBR', minPrice: 480, maxPrice: 750, code: 'IBR-MER-002', minAgeDays: 150, intervalDays: 21, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'bvd-001', vaccineId: 'bvd', name: 'Zoetis', tradeName: 'Bovilis BVD', minPrice: 400, maxPrice: 650, code: 'BVD-ZOE-001', minAgeDays: 120, intervalDays: 21, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'bvd-002', vaccineId: 'bvd', name: 'Boehringer Ingelheim', tradeName: 'Bovilis BVD', minPrice: 420, maxPrice: 680, code: 'BVD-BOE-002', minAgeDays: 120, intervalDays: 21, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'lep-001', vaccineId: 'leptospirosis', name: 'Zoetis', tradeName: 'Leptoferm 5', minPrice: 350, maxPrice: 550, code: 'LEP-ZOE-001', minAgeDays: 90, intervalDays: 14, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'lep-002', vaccineId: 'leptospirosis', name: 'Merck Animal Health', tradeName: 'Leptoshield', minPrice: 380, maxPrice: 580, code: 'LEP-MER-002', minAgeDays: 90, intervalDays: 14, totalDoses: 2, validityPeriod: '1yr' },
        { id: 'dhpp-001', vaccineId: 'dhpp', name: 'Zoetis', tradeName: 'Vanguard DHPP', minPrice: 400, maxPrice: 650, code: 'DHPP-ZOE-001', minAgeDays: 42, intervalDays: 21, totalDoses: 3, validityPeriod: '1yr' },
        { id: 'dhpp-002', vaccineId: 'dhpp', name: 'Merck Animal Health', tradeName: 'Nobivac DHPPi', minPrice: 420, maxPrice: 680, code: 'DHPP-MER-002', minAgeDays: 42, intervalDays: 21, totalDoses: 3, validityPeriod: '1yr' },
      ])
      .onConflictDoNothing();

    // Backfill legacy combined "Company (TradeName)" manufacturer rows cleanly
    const existingMfgs = await db
      .select({
        id: vaccineManufacturers.id,
        name: vaccineManufacturers.name,
        tradeName: vaccineManufacturers.tradeName,
      })
      .from(vaccineManufacturers);
    for (const m of existingMfgs) {
      if (!m.tradeName || !m.tradeName.trim()) {
        const match = m.name.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
        if (match) {
          await db
            .update(vaccineManufacturers)
            .set({
              name: match[1].trim(),
              tradeName: match[2].trim(),
            })
            .where(eq(vaccineManufacturers.id, m.id));
        }
      }
    }

    catalogEnsured = true;
  } catch (error) {
    wrapDbError(error, 'Failed to verify reference catalog.');
  }
}

export const DEFAULT_OWNER_AVATAR =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FF6B4A"/><stop offset="100%" stop-color="#FFB800"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#g)"/><circle cx="60" cy="45" r="21" fill="#FFFFFF" opacity="0.95"/><path d="M22 106c4-22 20-34 38-34s34 12 38 34z" fill="#FFFFFF" opacity="0.95"/></svg>'
  );

export function normalizeOwnerAvatar(avatar?: string | null): string {
  const clean = (avatar || '').trim();
  if (!clean || clean.includes('photo-1535713875002-d1d0cf377fde')) {
    return DEFAULT_OWNER_AVATAR;
  }
  return clean;
}

export interface ActiveSessionOwner {
  sessionId: string;
  ownerId: string;
  csrfToken: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  division: string;
  district: string;
  upazila: string;
  postOffice: string;
  avatar: string;
  authProvider: 'email' | 'google';
  cookieConsent: number;
  cacheConsent: number;
}

export async function findActiveSession(sid: string): Promise<ActiveSessionOwner | null> {
  try {
    const nowIso = new Date().toISOString();
    const rows = await db
      .select({
        sessionId: userSessions.sessionId,
        ownerId: userSessions.ownerId,
        csrfToken: userSessions.csrfToken,
        expiresAt: userSessions.expiresAt,
        name: owners.name,
        email: owners.email,
        phone: owners.phone,
        location: owners.location,
        division: owners.division,
        district: owners.district,
        upazila: owners.upazila,
        postOffice: owners.postOffice,
        avatar: owners.avatar,
        firebaseUid: owners.firebaseUid,
        cookieConsent: owners.cookieConsent,
        cacheConsent: owners.cacheConsent,
        status: owners.status,
      })
      .from(userSessions)
      .innerJoin(owners, eq(owners.id, userSessions.ownerId))
      .where(eq(userSessions.sessionId, sid))
      .limit(1);

    const row = rows[0];
    if (!row || row.expiresAt <= nowIso || row.status === 'suspended') return null;

    // Sliding expiration renewal
    const nextExp = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    await db.update(userSessions).set({ expiresAt: nextExp }).where(eq(userSessions.sessionId, row.sessionId));

    return {
      sessionId: row.sessionId,
      ownerId: row.ownerId,
      csrfToken: row.csrfToken,
      name: row.name,
      email: row.email,
      phone: row.phone,
      location: row.location,
      division: row.division || '',
      district: row.district || '',
      upazila: row.upazila || '',
      postOffice: row.postOffice || '',
      avatar: normalizeOwnerAvatar(row.avatar),
      authProvider: row.firebaseUid ? 'google' : 'email',
      cookieConsent: row.cookieConsent,
      cacheConsent: row.cacheConsent,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function createUserSession(
  ownerId: string,
  ipAddress: string | null,
  userAgent: string
): Promise<ActiveSessionOwner> {
  try {
    const sid = crypto.randomBytes(32).toString('hex');
    const csrf = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    await db.insert(userSessions).values({
      sessionId: sid,
      ownerId,
      csrfToken: csrf,
      ipAddress,
      userAgent: userAgent.slice(0, 250),
      expiresAt,
    });

    const ownerRows = await db.select().from(owners).where(eq(owners.id, ownerId)).limit(1);
    const owner = ownerRows[0];
    if (!owner) {
      throw new Error('Owner record not found after creating session.');
    }

    return {
      sessionId: sid,
      ownerId: owner.id,
      csrfToken: csrf,
      name: owner.name,
      email: owner.email,
      phone: owner.phone,
      location: owner.location,
      division: owner.division || '',
      district: owner.district || '',
      upazila: owner.upazila || '',
      postOffice: owner.postOffice || '',
      avatar: normalizeOwnerAvatar(owner.avatar),
      authProvider: owner.firebaseUid ? 'google' : 'email',
      cookieConsent: owner.cookieConsent,
      cacheConsent: owner.cacheConsent,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deleteSessionById(sid: string): Promise<void> {
  try {
    await db.delete(userSessions).where(eq(userSessions.sessionId, sid));
  } catch (error) {
    wrapDbError(error);
  }
}

export async function findOwnerByEmailCaseInsensitive(email: string) {
  try {
    const rows = await db
      .select()
      .from(owners)
      .where(sql`LOWER(${owners.email}) = LOWER(${email})`)
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function createManualOwner(input: {
  name: string;
  email: string;
  phone: string;
  password: string;
}) {
  try {
    const existing = await findOwnerByEmailCaseInsensitive(input.email);
    if (existing) return null;

    const ownerId = 'OWN-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const avatar = DEFAULT_OWNER_AVATAR;
    const passwordHash = hashPassword(input.password);

    const inserted = await db
      .insert(owners)
      .values({
        id: ownerId,
        firebaseUid: null,
        name: input.name,
        email: input.email.trim(),
        passwordHash,
        phone: input.phone || 'Not provided',
        location: 'Not provided',
        division: '',
        district: '',
        upazila: '',
        postOffice: '',
        avatar,
        cookieConsent: 1,
        cacheConsent: 1,
      })
      .onConflictDoNothing()
      .returning();

    return inserted[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function upsertGoogleOwner(input: {
  firebaseUid: string;
  email: string;
  displayName: string;
  photoUrl: string;
}) {
  try {
    const defaultAvatar = DEFAULT_OWNER_AVATAR;

    const byUid = await db
      .select()
      .from(owners)
      .where(eq(owners.firebaseUid, input.firebaseUid))
      .limit(1);
    const byEmail = byUid[0] ? null : await findOwnerByEmailCaseInsensitive(input.email);
    const existing = byUid[0] || byEmail;

    if (existing) {
      const hasCustomExisting = Boolean(existing.avatar && !existing.avatar.includes('photo-1535713875002-d1d0cf377fde') && existing.avatar !== defaultAvatar);
      const nextAvatar = input.photoUrl && !hasCustomExisting ? input.photoUrl : normalizeOwnerAvatar(existing.avatar);
      const updated = await db
        .update(owners)
        .set({
          firebaseUid: input.firebaseUid,
          avatar: nextAvatar,
          updatedAt: new Date(),
        })
        .where(eq(owners.id, existing.id))
        .returning();
      return updated[0] || existing;
    }

    const ownerId = 'OWN-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const avatar = input.photoUrl || defaultAvatar;
    const randomPassHash = hashPassword(crypto.randomBytes(24).toString('hex'));

    const inserted = await db
      .insert(owners)
      .values({
        id: ownerId,
        firebaseUid: input.firebaseUid,
        name: input.displayName || input.email.split('@')[0],
        email: input.email,
        passwordHash: randomPassHash,
        phone: 'Not provided',
        location: 'Not provided',
        avatar,
        cookieConsent: 1,
        cacheConsent: 1,
      })
      .onConflictDoUpdate({
        target: owners.email,
        set: {
          firebaseUid: input.firebaseUid,
          updatedAt: new Date(),
        },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    wrapDbError(error);
  }
}

export async function updateOwnerConsent(ownerId: string, preferences: boolean, cache: boolean): Promise<void> {
  try {
    await db
      .update(owners)
      .set({
        cookieConsent: preferences ? 1 : 0,
        cacheConsent: cache ? 1 : 0,
        updatedAt: new Date(),
      })
      .where(eq(owners.id, ownerId));
  } catch (error) {
    wrapDbError(error);
  }
}

export async function updateOwnerProfile(
  ownerId: string,
  input: {
    name: string;
    email: string;
    phone: string;
    location: string;
    division?: string;
    district?: string;
    upazila?: string;
    postOffice?: string;
    avatar: string;
  }
) {
  try {
    const normalizedAvatar = normalizeOwnerAvatar(input.avatar);
    const updated = await db
      .update(owners)
      .set({
        name: input.name,
        email: input.email,
        phone: input.phone,
        location: input.location,
        division: input.division ?? '',
        district: input.district ?? '',
        upazila: input.upazila ?? '',
        postOffice: input.postOffice ?? '',
        avatar: normalizedAvatar,
        updatedAt: new Date(),
      })
      .where(eq(owners.id, ownerId))
      .returning();

    await db
      .update(doctorReviews)
      .set({
        reviewerName: input.name,
        reviewerAvatar: normalizedAvatar,
      })
      .where(eq(doctorReviews.ownerId, ownerId));

    return updated[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deleteOwnerAccount(ownerId: string): Promise<void> {
  try {
    await db.delete(owners).where(eq(owners.id, ownerId));
  } catch (error) {
    wrapDbError(error);
  }
}

export async function verifyAndDeleteOwnerAccount(
  ownerId: string,
  password: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  try {
    const rows = await db
      .select({
        id: owners.id,
        passwordHash: owners.passwordHash,
        firebaseUid: owners.firebaseUid,
      })
      .from(owners)
      .where(eq(owners.id, ownerId))
      .limit(1);
    const owner = rows[0];
    if (!owner) {
      return { ok: false, status: 404, error: 'Account not found.' };
    }

    if (!owner.firebaseUid) {
      if (!password) {
        return { ok: false, status: 400, error: 'Please enter your password to confirm account deletion.' };
      }
      if (!verifyPassword(password, owner.passwordHash)) {
        return { ok: false, status: 403, error: 'Incorrect password. Account deletion cancelled.' };
      }
    } else if (password && !verifyPassword(password, owner.passwordHash)) {
      return { ok: false, status: 403, error: 'Incorrect password. Account deletion cancelled.' };
    }

    await db.delete(owners).where(eq(owners.id, ownerId));
    return { ok: true };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function changeOwnerPassword(
  ownerId: string,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const rows = await db.select().from(owners).where(eq(owners.id, ownerId)).limit(1);
    const owner = rows[0];
    if (!owner) return { ok: false, error: 'Account not found.' };

    if (!owner.firebaseUid) {
      if (!currentPassword || !verifyPassword(currentPassword, owner.passwordHash)) {
        return { ok: false, error: 'Current password is incorrect.' };
      }
    } else if (currentPassword && !verifyPassword(currentPassword, owner.passwordHash)) {
      return { ok: false, error: 'Current password is incorrect.' };
    }

    await db
      .update(owners)
      .set({
        passwordHash: hashPassword(newPassword),
        updatedAt: new Date(),
      })
      .where(eq(owners.id, ownerId));

    return { ok: true };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function getBootstrapState(ownerId: string) {
  try {
    await ensureCatalogSeeded();

    const petRows = await db
      .select({
        id: pets.id,
        name: pets.name,
        dateOfBirth: pets.dateOfBirth,
        species: pets.species,
        breed: pets.breed,
        gender: pets.gender,
        microchip: pets.microchip,
        avatar: pets.avatar,
      })
      .from(pets)
      .where(eq(pets.ownerId, ownerId))
      .orderBy(asc(pets.createdAt));

    const vaccineRows = await db
      .select({
        id: vaccines.id,
        name: vaccines.name,
        minAgeDays: vaccines.minAgeDays,
        intervalDays: vaccines.intervalDays,
        doseIntervalsJson: vaccines.doseIntervalsJson,
        totalDoses: vaccines.totalDoses,
        validityPeriod: vaccines.validityPeriod,
        targetSpeciesJson: vaccines.targetSpeciesJson,
        image: vaccines.image,
      })
      .from(vaccines);

    const mfgRows = await db
      .select({
        id: vaccineManufacturers.id,
        vaccineId: vaccineManufacturers.vaccineId,
        name: vaccineManufacturers.name,
        tradeName: vaccineManufacturers.tradeName,
        minPrice: vaccineManufacturers.minPrice,
        maxPrice: vaccineManufacturers.maxPrice,
        code: vaccineManufacturers.code,
        logo: vaccineManufacturers.logo,
        brandPhoto: vaccineManufacturers.brandPhoto,
        minAgeDays: vaccineManufacturers.minAgeDays,
        intervalDays: vaccineManufacturers.intervalDays,
        doseIntervalsJson: vaccineManufacturers.doseIntervalsJson,
        totalDoses: vaccineManufacturers.totalDoses,
        validityPeriod: vaccineManufacturers.validityPeriod,
      })
      .from(vaccineManufacturers);

    const vaccineManufacturersMap: Record<
      string,
      Array<{
        id: string;
        name: string;
        tradeName: string;
        minPrice: number;
        maxPrice: number;
        code: string;
        logo: string | null;
        brandPhoto: string | null;
        minAgeDays: number;
        intervalDays: number;
        doseIntervals: number[];
        totalDoses: number;
        validityPeriod: string;
      }>
    > = {};
    for (const m of mfgRows) {
      if (!vaccineManufacturersMap[m.vaccineId]) vaccineManufacturersMap[m.vaccineId] = [];
      const doseIntervals = parseVaccineDoseIntervals(m);
      vaccineManufacturersMap[m.vaccineId].push({
        id: m.id,
        name: m.name,
        tradeName: m.tradeName || '',
        minPrice: m.minPrice,
        maxPrice: m.maxPrice,
        code: m.code,
        logo: m.logo || null,
        brandPhoto: m.brandPhoto || null,
        minAgeDays: m.minAgeDays ?? 0,
        intervalDays: doseIntervals[0] ?? m.intervalDays ?? 0,
        doseIntervals,
        totalDoses: m.totalDoses ?? 1,
        validityPeriod: m.validityPeriod || '1yr',
      });
    }

    const histRows = await db
      .select({
        id: vaccineHistory.id,
        petId: vaccineHistory.petId,
        vaccineId: vaccineHistory.vaccineId,
        vaccineName: vaccineHistory.vaccineName,
        manufacturerName: vaccineHistory.manufacturerName,
        clinicName: vaccineHistory.clinicName,
        givenDate: vaccineHistory.givenDate,
        expiryDate: vaccineHistory.expiryDate,
        nextDoseDate: vaccineHistory.nextDoseDate,
        status: vaccineHistory.status,
        doseNumber: vaccineHistory.doseNumber,
        totalDoses: vaccineHistory.totalDoses,
        validityPeriod: vaccineHistory.validityPeriod,
      })
      .from(vaccineHistory)
      .innerJoin(pets, eq(pets.id, vaccineHistory.petId))
      .where(eq(pets.ownerId, ownerId))
      .orderBy(asc(vaccineHistory.createdAt));

    const today = todayISO();
    const historyWithDoses = await Promise.all(
      histRows.map(async (h) => {
        const doses = await db
          .select({
            doseNum: vaccineDoses.doseNum,
            dueDate: vaccineDoses.dueDate,
            givenDate: vaccineDoses.givenDate,
            status: vaccineDoses.status,
            ageAtDose: vaccineDoses.ageAtDose,
            batchNo: vaccineDoses.batchNo,
            lotNo: vaccineDoses.lotNo,
            clinicName: vaccineDoses.clinicName,
            vetName: vaccineDoses.vetName,
          })
          .from(vaccineDoses)
          .where(eq(vaccineDoses.historyId, h.id))
          .orderBy(asc(vaccineDoses.doseNum));
        const normalizedDoses = doses.map((d) =>
          d.status === 'scheduled' && d.dueDate && d.dueDate < today ? { ...d, status: 'overdue' } : d
        );
        return { ...h, doses: normalizedDoses };
      })
    );

    const aptRows = await db
      .select({
        type: appointments.targetType,
        id: appointments.targetId,
        status: appointments.status,
        date: appointments.appointmentDate,
      })
      .from(appointments)
      .where(eq(appointments.ownerId, ownerId))
      .orderBy(desc(appointments.createdAt));

    const myReviewRows = await db
      .select({
        id: doctorReviews.id,
        doctorId: doctorReviews.doctorId,
        doctorName: doctors.name,
        doctorAvatar: doctors.avatar,
        doctorSpecialty: doctors.specialty,
        clinicId: doctors.clinicId,
        clinicName: clinics.name,
        date: doctorReviews.reviewDate,
        rating: doctorReviews.rating,
        text: doctorReviews.reviewText,
      })
      .from(doctorReviews)
      .innerJoin(doctors, eq(doctors.id, doctorReviews.doctorId))
      .innerJoin(clinics, eq(clinics.id, doctors.clinicId))
      .where(eq(doctorReviews.ownerId, ownerId))
      .orderBy(desc(doctorReviews.reviewDate), desc(doctorReviews.id));

    const regRows = await db
      .select({
        campaignId: campaignRegistrations.campaignId,
        registeredAt: campaignRegistrations.registeredAt,
      })
      .from(campaignRegistrations)
      .where(eq(campaignRegistrations.ownerId, ownerId))
      .orderBy(desc(campaignRegistrations.registeredAt));

    return {
      pets: petRows,
      vaccines: vaccineRows.map((v) => {
        const mfgs = vaccineManufacturersMap[v.id] || [];
        const effectiveMinAgeDays = mfgs.length > 0 ? Math.min(...mfgs.map((m) => m.minAgeDays)) : v.minAgeDays;
        const primaryMfg = mfgs[0];
        const doseIntervals = primaryMfg ? primaryMfg.doseIntervals : parseVaccineDoseIntervals(v);
        return {
          id: v.id,
          name: v.name,
          minAgeDays: effectiveMinAgeDays,
          intervalDays: primaryMfg ? primaryMfg.intervalDays : doseIntervals[0] ?? v.intervalDays,
          doseIntervals,
          totalDoses: primaryMfg ? primaryMfg.totalDoses : v.totalDoses,
          validityPeriod: primaryMfg ? primaryMfg.validityPeriod : v.validityPeriod,
          targetSpecies: parseTargetSpecies(v.targetSpeciesJson),
          image: null,
          doses: [],
        };
      }),
      vaccineManufacturers: vaccineManufacturersMap,
      vaccineHistory: historyWithDoses,
      appointments: aptRows,
      myReviews: myReviewRows,
      registeredCampaignIds: regRows.map((r) => r.campaignId),
      registeredCampaigns: regRows.map((r) => ({
        id: r.campaignId,
        date: r.registeredAt ? r.registeredAt.toISOString().slice(0, 10) : today,
      })),
      siteSettings: await getSiteSettings(),
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function getDirectoryData(type: string, q: string) {
  try {
    await ensureCatalogSeeded();
    const result: Record<string, unknown> = {};

    if (type === 'clinics' || type === 'all') {
      const clinicRows = q
        ? await db
            .select()
            .from(clinics)
            .where(
              and(
                eq(clinics.isActive, 1),
                or(ilike(clinics.name, `%${q}%`), ilike(clinics.division, `%${q}%`), ilike(clinics.address, `%${q}%`))
              )
            )
            .orderBy(desc(clinics.rating))
        : await db.select().from(clinics).where(eq(clinics.isActive, 1)).orderBy(desc(clinics.rating));

      result.clinics = clinicRows.map((r) => ({
        id: r.id,
        name: r.name,
        division: r.division,
        district: r.district,
        upazila: r.upazila,
        address: r.address,
        phone: r.phone,
        email: r.email,
        rating: r.rating,
        totalReviews: r.totalReviews,
        isOpen: r.isOpen === 1,
        openHours: r.openHours,
        services: JSON.parse(r.servicesJson || '[]'),
        logo: r.logo,
        images: JSON.parse(r.imagesJson || '[]'),
      }));
    }

    if (type === 'doctors' || type === 'all') {
      const docRows = q
        ? await db
            .select({
              id: doctors.id,
              clinicId: doctors.clinicId,
              name: doctors.name,
              avatar: doctors.avatar,
              specialty: doctors.specialty,
              degree: doctors.degree,
              university: doctors.university,
              experience: doctors.experience,
              rating: doctors.rating,
              totalReviews: doctors.totalReviews,
              status: doctors.status,
              whatsapp: doctors.whatsapp,
              facebook: doctors.facebook,
              email: doctors.email,
              about: doctors.about,
              clinicName: clinics.name,
            })
            .from(doctors)
            .innerJoin(clinics, eq(clinics.id, doctors.clinicId))
            .where(
              and(
                eq(doctors.isActive, 1),
                eq(clinics.isActive, 1),
                or(ilike(doctors.name, `%${q}%`), ilike(doctors.specialty, `%${q}%`), ilike(clinics.name, `%${q}%`))
              )
            )
            .orderBy(desc(doctors.rating))
        : await db
            .select({
              id: doctors.id,
              clinicId: doctors.clinicId,
              name: doctors.name,
              avatar: doctors.avatar,
              specialty: doctors.specialty,
              degree: doctors.degree,
              university: doctors.university,
              experience: doctors.experience,
              rating: doctors.rating,
              totalReviews: doctors.totalReviews,
              status: doctors.status,
              whatsapp: doctors.whatsapp,
              facebook: doctors.facebook,
              email: doctors.email,
              about: doctors.about,
              clinicName: clinics.name,
            })
            .from(doctors)
            .innerJoin(clinics, eq(clinics.id, doctors.clinicId))
            .where(and(eq(doctors.isActive, 1), eq(clinics.isActive, 1)))
            .orderBy(desc(doctors.rating));

      result.doctors = await Promise.all(
        docRows.map(async (r) => {
          const revs = await db
            .select({
              id: doctorReviews.id,
              name: doctorReviews.reviewerName,
              avatar: doctorReviews.reviewerAvatar,
              date: doctorReviews.reviewDate,
              rating: doctorReviews.rating,
              text: doctorReviews.reviewText,
            })
            .from(doctorReviews)
            .where(eq(doctorReviews.doctorId, r.id))
            .orderBy(desc(doctorReviews.reviewDate), desc(doctorReviews.id));
          return { ...r, reviews: revs };
        })
      );
    }

    if (type === 'campaigns' || type === 'all') {
      const campRows = q
        ? await db
            .select()
            .from(campaigns)
            .where(
              and(
                eq(campaigns.isActive, 1),
                or(
                  ilike(campaigns.name, `%${q}%`),
                  ilike(campaigns.organizer, `%${q}%`),
                  ilike(campaigns.division, `%${q}%`),
                  ilike(campaigns.campaignType, `%${q}%`)
                )
              )
            )
            .orderBy(desc(campaigns.startDate))
        : await db.select().from(campaigns).where(eq(campaigns.isActive, 1)).orderBy(desc(campaigns.startDate));

      result.campaigns = campRows.map((r) => ({
        id: r.id,
        name: r.name,
        organizer: r.organizer,
        division: r.division,
        district: r.district,
        upazila: r.upazila,
        address: r.address,
        phone: r.phone,
        email: r.email,
        startDate: r.startDate,
        endDate: r.endDate,
        startTime: r.startTime,
        endTime: r.endTime,
        status: r.status,
        type: r.campaignType,
        vaccines: JSON.parse(r.vaccinesJson || '[]'),
        targetPets: r.targetPets,
        description: r.description,
        images: JSON.parse(r.imagesJson || '[]'),
      }));
    }

    return result;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function createPetRecord(
  ownerId: string,
  input: { name: string; dateOfBirth: string; species: string; breed: string; gender: string; microchip: string; avatar: string }
) {
  try {
    const id = 'PET-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const avatar = input.avatar || getSpeciesDefaultAvatar(input.species);
    await db.insert(pets).values({
      id,
      ownerId,
      name: input.name,
      dateOfBirth: input.dateOfBirth,
      species: input.species,
      breed: input.breed || 'Unknown',
      gender: input.gender || 'Unknown',
      microchip: input.microchip || 'N/A',
      avatar,
    });
    return {
      id,
      name: input.name,
      dateOfBirth: input.dateOfBirth,
      species: input.species,
      breed: input.breed || 'Unknown',
      gender: input.gender || 'Unknown',
      microchip: input.microchip || 'N/A',
      avatar,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function updatePetRecord(
  id: string,
  ownerId: string,
  input: { name: string; dateOfBirth: string; species: string; breed: string; gender: string; microchip: string; avatar: string }
) {
  try {
    const avatar = input.avatar || getSpeciesDefaultAvatar(input.species);
    await db
      .update(pets)
      .set({
        name: input.name,
        dateOfBirth: input.dateOfBirth,
        species: input.species,
        breed: input.breed || 'Unknown',
        gender: input.gender || 'Unknown',
        microchip: input.microchip || 'N/A',
        avatar,
        updatedAt: new Date(),
      })
      .where(and(eq(pets.id, id), eq(pets.ownerId, ownerId)));

    return {
      id,
      name: input.name,
      dateOfBirth: input.dateOfBirth,
      species: input.species,
      breed: input.breed || 'Unknown',
      gender: input.gender || 'Unknown',
      microchip: input.microchip || 'N/A',
      avatar,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deletePetRecord(id: string, ownerId: string): Promise<void> {
  try {
    await db.delete(pets).where(and(eq(pets.id, id), eq(pets.ownerId, ownerId)));
  } catch (error) {
    wrapDbError(error);
  }
}

export async function getPetForOwner(petId: string, ownerId: string) {
  try {
    const rows = await db
      .select()
      .from(pets)
      .where(and(eq(pets.id, petId), eq(pets.ownerId, ownerId)))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function administerVaccineRecord(
  ownerId: string,
  input: {
    vaccineId: string;
    petId: string;
    manufacturerId?: string;
    manufacturerName?: string;
    date: string;
    lot?: string;
    batch?: string;
    clinic?: string;
    vet?: string;
    doseIndex?: number;
    historyItemId?: string;
  }
) {
  try {
    await ensureCatalogSeeded();
    const vacRows = await db.select().from(vaccines).where(eq(vaccines.id, input.vaccineId)).limit(1);
    const pet = await getPetForOwner(input.petId, ownerId);
    const vaccine = vacRows[0];
    if (!vaccine || !pet) return null;

    const existingHistRows = input.historyItemId
      ? await db
          .select()
          .from(vaccineHistory)
          .where(and(eq(vaccineHistory.id, input.historyItemId), eq(vaccineHistory.petId, input.petId)))
          .limit(1)
      : [];
    const existingHist = existingHistRows[0];

    const today = todayISO();
    let isExpiredRevaccination = false;
    if (existingHist) {
      if (existingHist.status === 'expired') {
        isExpiredRevaccination = true;
      } else if (existingHist.expiryDate && existingHist.expiryDate < today) {
        isExpiredRevaccination = true;
      }
    }

    const brandLookupLabel =
      existingHist && !isExpiredRevaccination ? existingHist.manufacturerName : input.manufacturerName;
    const matchedBrand = await resolveManufacturerForVaccine(
      input.vaccineId,
      input.manufacturerId,
      brandLookupLabel
    );

    const effMinAgeDays = matchedBrand?.minAgeDays ?? vaccine.minAgeDays;
    const effValidityPeriod =
      matchedBrand?.validityPeriod ||
      (existingHist && !isExpiredRevaccination ? existingHist.validityPeriod : '') ||
      vaccine.validityPeriod ||
      '1yr';
    const effTotalDoses = matchedBrand?.totalDoses ?? vaccine.totalDoses;
    const effIntervals = matchedBrand ? parseVaccineDoseIntervals(matchedBrand) : parseVaccineDoseIntervals(vaccine);
    const effFallbackInterval = effIntervals[0] ?? matchedBrand?.intervalDays ?? vaccine.intervalDays;

    const validityDays = effValidityPeriod === '6mo' ? 180 : effValidityPeriod === '3yr' ? 1095 : 365;
    const expiryDate = addDaysISO(input.date, validityDays);
    const clinicClean = String(input.clinic || '').trim() || 'Not specified';
    const vetClean = String(input.vet || '').trim() || 'Not specified';
    const lotClean = String(input.lot || '').trim() || null;
    const batchClean = String(input.batch || '').trim() || null;

    const eligibleDate = addDaysISO(pet.dateOfBirth, effMinAgeDays);

    let isEditingGivenDose = false;
    if (existingHist && !isExpiredRevaccination) {
      const existingDoses = await db
        .select()
        .from(vaccineDoses)
        .where(eq(vaccineDoses.historyId, existingHist.id))
        .orderBy(asc(vaccineDoses.doseNum));
      const targetDose = existingDoses[Number(input.doseIndex) || 0];
      if (targetDose && (targetDose.status === 'given' || targetDose.status === 'given-late')) {
        isEditingGivenDose = true;
      }
    }

    if (!isEditingGivenDose) {
      const targetSpecies = parseTargetSpecies(vaccine.targetSpeciesJson);
      if (!isVaccineForPetSpecies(targetSpecies, pet.species)) {
        const speciesText = targetSpecies.includes('All') ? 'All Species' : targetSpecies.join(', ');
        throw new DomainValidationError(
          `${vaccine.name} is designated for ${speciesText} and cannot be administered to ${pet.species} (${pet.name}).`
        );
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
        throw new DomainValidationError('Please enter a valid administration date (YYYY-MM-DD).');
      }
      if (pet.dateOfBirth && input.date < pet.dateOfBirth) {
        throw new DomainValidationError(`Administration date cannot be before ${pet.name}'s birth date (${pet.dateOfBirth}).`);
      }
      if (pet.dateOfBirth && input.date < eligibleDate) {
        const brandLabel = matchedBrand
          ? matchedBrand.tradeName
            ? `${matchedBrand.tradeName} (${matchedBrand.name})`
            : matchedBrand.name
          : vaccine.name;
        throw new DomainValidationError(`${pet.name} was not eligible for ${brandLabel} on ${input.date}. Eligible from ${eligibleDate}.`);
      }
    }

    if (!existingHist || isExpiredRevaccination) {
      const petVaccineHistRows = await db
        .select({
          id: vaccineHistory.id,
          status: vaccineHistory.status,
          expiryDate: vaccineHistory.expiryDate,
        })
        .from(vaccineHistory)
        .where(and(eq(vaccineHistory.petId, input.petId), eq(vaccineHistory.vaccineId, input.vaccineId)));

      const hasActiveDuplicate = petVaccineHistRows.some((row) => {
        if (existingHist && row.id === existingHist.id) return false;
        if (row.expiryDate && row.expiryDate < today) return false;
        return row.status === 'running' || row.status === 'completed';
      });
      if (hasActiveDuplicate) {
        throw new DomainValidationError(
          `Duplicate vaccination prevented: ${pet.name} already has an active or ongoing ${vaccine.name} record.`
        );
      }
    }

    const result = await db.transaction(async (tx) => {
      if (existingHist && !isExpiredRevaccination) {
        const doses = await tx
          .select()
          .from(vaccineDoses)
          .where(eq(vaccineDoses.historyId, existingHist.id))
          .orderBy(asc(vaccineDoses.doseNum));

        const idx = Number(input.doseIndex) || 0;
        const targetDose = doses[idx];
        if (!targetDose) throw new DomainValidationError('Dose index out of range');

        const isAlreadyGiven = targetDose.status === 'given' || targetDose.status === 'given-late';
        if (isAlreadyGiven) {
          await tx
            .update(vaccineDoses)
            .set({
              batchNo: batchClean,
              lotNo: lotClean,
              clinicName: clinicClean,
              vetName: vetClean,
            })
            .where(eq(vaccineDoses.id, targetDose.id));

          await tx
            .update(vaccineHistory)
            .set({
              clinicName: clinicClean,
              updatedAt: new Date(),
            })
            .where(eq(vaccineHistory.id, existingHist.id));

          return { historyId: existingHist.id, revaccinated: false };
        }

        const isLate = targetDose.status === 'overdue' || (targetDose.dueDate && input.date > targetDose.dueDate);
        const newDoseStatus = isLate ? 'given-late' : 'given';

        await tx
          .update(vaccineDoses)
          .set({
            status: newDoseStatus,
            givenDate: input.date,
            batchNo: batchClean,
            lotNo: lotClean,
            clinicName: clinicClean,
            vetName: vetClean,
          })
          .where(eq(vaccineDoses.id, targetDose.id));

        doses[idx] = { ...targetDose, status: newDoseStatus, givenDate: input.date };

        // Recalculate remaining future scheduled doses using selected brand's per-dose intervals
        let cursorDate = input.date;
        for (let j = idx + 1; j < doses.length; j++) {
          const stepGap = effIntervals[j - 1] ?? effIntervals[effIntervals.length - 1] ?? effFallbackInterval;
          cursorDate = addDaysISO(cursorDate, stepGap);
          if (doses[j].status === 'scheduled') {
            await tx.update(vaccineDoses).set({ dueDate: cursorDate }).where(eq(vaccineDoses.id, doses[j].id));
            doses[j] = { ...doses[j], dueDate: cursorDate };
          }
        }

        const pendingDoses = doses.filter((d) => d.status === 'scheduled' || d.status === 'overdue');
        const hasPending = pendingDoses.length > 0;
        const nextPendingDue = pendingDoses[0]?.dueDate || null;
        const givenCount = doses.filter((d) => d.status === 'given' || d.status === 'given-late').length;
        const newStatus = hasPending ? 'running' : 'completed';

        await tx
          .update(vaccineHistory)
          .set({
            status: newStatus,
            doseNumber: givenCount,
            givenDate: input.date,
            expiryDate,
            nextDoseDate: nextPendingDue,
            clinicName: clinicClean,
            updatedAt: new Date(),
          })
          .where(eq(vaccineHistory.id, existingHist.id));

        return { historyId: existingHist.id, revaccinated: false };
      }

      const newHistId = 'HIST-' + crypto.randomBytes(3).toString('hex').toUpperCase();
      const totalDoses = effTotalDoses;
      const dobMs = new Date(pet.dateOfBirth + 'T00:00:00Z').getTime();
      const givenMs = new Date(input.date + 'T00:00:00Z').getTime();
      const ageAtDose = Math.max(0, Math.floor((givenMs - dobMs) / 86400000));
      const doseValues = [];
      let runningDueDate = input.date;
      for (let i = 0; i < totalDoses; i++) {
        if (i > 0) {
          const gapDays = effIntervals[i - 1] ?? effIntervals[effIntervals.length - 1] ?? effFallbackInterval;
          runningDueDate = addDaysISO(runningDueDate, gapDays);
        }
        const dueDate = i === 0 ? input.date : runningDueDate;
        const initialStatus = i === 0 ? 'given' : dueDate < today ? 'overdue' : 'scheduled';
        doseValues.push({
          historyId: newHistId,
          doseNum: i + 1,
          dueDate,
          givenDate: i === 0 ? input.date : null,
          status: initialStatus,
          ageAtDose,
          batchNo: i === 0 ? batchClean : null,
          lotNo: i === 0 ? lotClean : null,
          clinicName: i === 0 ? clinicClean : null,
          vetName: i === 0 ? vetClean : null,
        });
      }

      const nextDoseDate = totalDoses > 1 ? doseValues[1].dueDate : null;
      const status = totalDoses > 1 ? 'running' : 'completed';
      const resolvedMfgName = matchedBrand
        ? matchedBrand.tradeName
          ? `${matchedBrand.name} (${matchedBrand.tradeName})`
          : matchedBrand.name
        : String(input.manufacturerName || 'Unknown');

      await tx.insert(vaccineHistory).values({
        id: newHistId,
        petId: input.petId,
        vaccineId: input.vaccineId,
        vaccineName: vaccine.name,
        manufacturerName: resolvedMfgName,
        clinicName: clinicClean,
        givenDate: input.date,
        expiryDate,
        nextDoseDate,
        status,
        doseNumber: 1,
        totalDoses,
        validityPeriod: effValidityPeriod,
      });

      await tx.insert(vaccineDoses).values(doseValues);

      return { historyId: newHistId, revaccinated: isExpiredRevaccination };
    });

    return result;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deleteVaccineHistoryRecord(historyId: string, ownerId: string) {
  try {
    const histRows = await db.select().from(vaccineHistory).where(eq(vaccineHistory.id, historyId)).limit(1);
    const hist = histRows[0];
    if (!hist) return null;

    const pet = await getPetForOwner(hist.petId, ownerId);
    if (!pet) return null;

    await db.transaction(async (tx) => {
      await tx
        .delete(vaccineShareLinks)
        .where(and(eq(vaccineShareLinks.historyId, historyId), eq(vaccineShareLinks.ownerId, ownerId)));
      await tx.delete(vaccineHistory).where(eq(vaccineHistory.id, historyId));
    });

    return { deleted: true, historyId, petId: hist.petId };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deleteVaccineDoseRecord(historyId: string, doseIndex: number, ownerId: string) {
  try {
    const histRows = await db.select().from(vaccineHistory).where(eq(vaccineHistory.id, historyId)).limit(1);
    const existingHist = histRows[0];
    if (!existingHist) return null;

    const pet = await getPetForOwner(existingHist.petId, ownerId);
    if (!pet) return null;

    const vacRows = await db.select().from(vaccines).where(eq(vaccines.id, existingHist.vaccineId)).limit(1);
    const vaccine = vacRows[0];
    const matchedBrand = await resolveManufacturerForVaccine(
      existingHist.vaccineId,
      undefined,
      existingHist.manufacturerName
    );

    const result = await db.transaction(async (tx) => {
      const doses = await tx
        .select()
        .from(vaccineDoses)
        .where(eq(vaccineDoses.historyId, existingHist.id))
        .orderBy(asc(vaccineDoses.doseNum));

      const idx = Number(doseIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= doses.length) {
        throw new DomainValidationError('Dose index out of range');
      }

      const targetDose = doses[idx];
      const remainingGiven = doses.filter((d, i) => i !== idx && (d.status === 'given' || d.status === 'given-late'));

      if (remainingGiven.length === 0) {
        await tx
          .delete(vaccineShareLinks)
          .where(and(eq(vaccineShareLinks.historyId, existingHist.id), eq(vaccineShareLinks.ownerId, ownerId)));
        await tx.delete(vaccineHistory).where(eq(vaccineHistory.id, existingHist.id));
        return { deleted: true, deletedHistory: true, historyId: existingHist.id, petId: existingHist.petId };
      }

      const intervals = matchedBrand
        ? parseVaccineDoseIntervals(matchedBrand)
        : vaccine
          ? parseVaccineDoseIntervals(vaccine)
          : [];
      const fallbackInterval = intervals[0] ?? matchedBrand?.intervalDays ?? vaccine?.intervalDays ?? 0;
      const today = todayISO();

      let resetDueDate = targetDose.dueDate;
      if (idx > 0) {
        const prevDose = doses[idx - 1];
        const baseDate = prevDose?.givenDate || prevDose?.dueDate || existingHist.givenDate;
        const stepGap = intervals[idx - 1] ?? intervals[intervals.length - 1] ?? fallbackInterval;
        if (baseDate) {
          resetDueDate = addDaysISO(baseDate, stepGap);
        }
      } else if (!resetDueDate) {
        resetDueDate = targetDose.givenDate || existingHist.givenDate || today;
      }

      const resetStatus = resetDueDate && resetDueDate < today ? 'overdue' : 'scheduled';
      await tx
        .update(vaccineDoses)
        .set({
          status: resetStatus,
          dueDate: resetDueDate,
          givenDate: null,
          batchNo: null,
          lotNo: null,
          clinicName: null,
          vetName: null,
        })
        .where(eq(vaccineDoses.id, targetDose.id));

      doses[idx] = {
        ...targetDose,
        status: resetStatus,
        dueDate: resetDueDate,
        givenDate: null,
        batchNo: null,
        lotNo: null,
        clinicName: null,
        vetName: null,
      };

      // Re-sync subsequent pending doses' due dates from the previous dose
      let cursorDate = resetDueDate || today;
      for (let j = idx + 1; j < doses.length; j++) {
        const d = doses[j];
        if (d.status === 'given' || d.status === 'given-late') {
          cursorDate = d.givenDate || d.dueDate || cursorDate;
          continue;
        }
        const stepGap = intervals[j - 1] ?? intervals[intervals.length - 1] ?? fallbackInterval;
        cursorDate = addDaysISO(cursorDate, stepGap);
        const nextStatus = cursorDate < today ? 'overdue' : 'scheduled';
        await tx
          .update(vaccineDoses)
          .set({ dueDate: cursorDate, status: nextStatus })
          .where(eq(vaccineDoses.id, d.id));
        doses[j] = { ...d, dueDate: cursorDate, status: nextStatus };
      }

      const givenDoses = doses.filter((d) => d.status === 'given' || d.status === 'given-late');
      const pendingDoses = doses.filter((d) => d.status === 'scheduled' || d.status === 'overdue');
      const lastGiven = givenDoses[givenDoses.length - 1];
      const effValidityPeriod = matchedBrand?.validityPeriod || existingHist.validityPeriod || vaccine?.validityPeriod || '1yr';
      const validityDays = effValidityPeriod === '6mo' ? 180 : effValidityPeriod === '3yr' ? 1095 : 365;
      const newExpiryDate = lastGiven?.givenDate ? addDaysISO(lastGiven.givenDate, validityDays) : existingHist.expiryDate;
      const newStatus = pendingDoses.length > 0 ? 'running' : 'completed';

      await tx
        .update(vaccineHistory)
        .set({
          status: newStatus,
          doseNumber: givenDoses.length,
          givenDate: lastGiven?.givenDate || null,
          expiryDate: newExpiryDate,
          nextDoseDate: pendingDoses[0]?.dueDate || null,
          clinicName: lastGiven?.clinicName || 'Not specified',
          updatedAt: new Date(),
        })
        .where(eq(vaccineHistory.id, existingHist.id));

      return { deleted: true, deletedHistory: false, historyId: existingHist.id, petId: existingHist.petId };
    });

    return result;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function buildVaccinationSummary(petId: string, historyIdFilter = '') {
  try {
    const historyRows = historyIdFilter
      ? await db
          .select()
          .from(vaccineHistory)
          .where(and(eq(vaccineHistory.petId, petId), eq(vaccineHistory.id, historyIdFilter)))
          .orderBy(desc(vaccineHistory.givenDate))
      : await db.select().from(vaccineHistory).where(eq(vaccineHistory.petId, petId)).orderBy(desc(vaccineHistory.givenDate));

    const today = todayISO();
    let completedCount = 0;
    let runningCount = 0;
    let expiredCount = 0;
    let overdueDosesCount = 0;

    const mfgRows =
      historyRows.length > 0
        ? await db
            .select({
              vaccineId: vaccineManufacturers.vaccineId,
              name: vaccineManufacturers.name,
              tradeName: vaccineManufacturers.tradeName,
              code: vaccineManufacturers.code,
            })
            .from(vaccineManufacturers)
        : [];

    const historyWithDoses: Array<
      (typeof historyRows)[number] & {
        tradeName: string;
        mfgCode: string;
        doses: Array<typeof vaccineDoses.$inferSelect>;
      }
    > = [];
    const records = await Promise.all(
      historyRows.map(async (h) => {
        const rawDoses = await db
          .select()
          .from(vaccineDoses)
          .where(eq(vaccineDoses.historyId, h.id))
          .orderBy(asc(vaccineDoses.doseNum));
        const doses = rawDoses.map((d) =>
          d.status === 'scheduled' && d.dueDate && d.dueDate < today ? { ...d, status: 'overdue' } : d
        );
        const mfgMatch =
          mfgRows.find((m) => m.vaccineId === h.vaccineId && doesManufacturerMatchLabel(m, h.manufacturerName)) ||
          null;
        const tradeName = mfgMatch?.tradeName || '';
        const mfgCode = mfgMatch?.code || '';
        historyWithDoses.push({ ...h, tradeName, mfgCode, doses });

        const statusRaw = h.status || 'running';
        const expStr = h.expiryDate || '';
        const isDateExpired = statusRaw === 'completed' && expStr !== '' && expStr < today;
        const effectiveStatus = statusRaw === 'expired' || isDateExpired ? 'expired' : statusRaw;

        if (effectiveStatus === 'expired') expiredCount++;
        else if (effectiveStatus === 'running') {
          runningCount++;
          overdueDosesCount += doses.filter((d) => d.status === 'overdue').length;
        } else {
          completedCount++;
        }

        return {
          id: h.id,
          vaccineId: h.vaccineId,
          vaccineName: h.vaccineName,
          manufacturerName: h.manufacturerName,
          tradeName,
          mfgCode,
          clinicName: h.clinicName || 'Not specified',
          givenDate: h.givenDate || null,
          expiryDate: h.expiryDate || null,
          nextDoseDate: h.nextDoseDate || null,
          status: effectiveStatus,
          rawStatus: statusRaw,
          doseNumber: h.doseNumber,
          totalDoses: h.totalDoses,
          validityPeriod: h.validityPeriod,
          doses: doses.map((d) => ({
            doseNum: d.doseNum,
            dueDate: d.dueDate || null,
            givenDate: d.givenDate || null,
            status: d.status || 'scheduled',
            batchNo: d.batchNo || null,
            lotNo: d.lotNo || null,
            clinicName: d.clinicName || null,
            vetName: d.vetName || null,
          })),
        };
      })
    );

    let overallStatus: 'protected' | 'partial' | 'overdue' | 'expired' | 'none' = 'none';
    let overallLabel = 'No Vaccination Records';
    if (records.length > 0) {
      if (overdueDosesCount > 0) {
        overallStatus = 'overdue';
        overallLabel = 'Action Needed: Dose Overdue';
      } else if (expiredCount > 0 && completedCount === 0 && runningCount === 0) {
        overallStatus = 'expired';
        overallLabel = 'Revaccination Needed (Expired)';
      } else if (expiredCount > 0) {
        overallStatus = 'expired';
        overallLabel = 'Expired Vaccine Alert';
      } else if (runningCount > 0 && completedCount === 0) {
        overallStatus = 'partial';
        overallLabel = 'Immunization In Progress';
      } else if (runningCount > 0) {
        overallStatus = 'partial';
        overallLabel = 'Protected · Boosters Running';
      } else {
        overallStatus = 'protected';
        overallLabel = 'Up to Date & Protected';
      }
    }

    return {
      overallStatus,
      overallLabel,
      counts: {
        total: records.length,
        completed: completedCount,
        running: runningCount,
        expired: expiredCount,
        overdueDoses: overdueDosesCount,
      },
      records,
      historyRows: historyWithDoses,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function ensureActiveShareToken(petId: string, ownerId: string, historyId: string): Promise<string> {
  try {
    const nowIso = new Date().toISOString();
    const candidates = await db
      .select()
      .from(vaccineShareLinks)
      .where(and(eq(vaccineShareLinks.petId, petId), eq(vaccineShareLinks.ownerId, ownerId), eq(vaccineShareLinks.isActive, 1)))
      .orderBy(desc(vaccineShareLinks.createdAt));

    const matching = candidates.find(
      (c) => (c.historyId || '') === historyId && c.expiresAt > nowIso
    );
    if (matching) return matching.token;

    const token = crypto.randomBytes(18).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await db.insert(vaccineShareLinks).values({
      token,
      petId,
      ownerId,
      historyId: historyId || null,
      isActive: 1,
      scanCount: 0,
      expiresAt,
    });
    return token;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function getOrRotateShareLink(petId: string, ownerId: string, historyId: string, regenerate: boolean) {
  try {
    const nowIso = new Date().toISOString();
    if (!regenerate) {
      const candidates = await db
        .select()
        .from(vaccineShareLinks)
        .where(and(eq(vaccineShareLinks.petId, petId), eq(vaccineShareLinks.ownerId, ownerId), eq(vaccineShareLinks.isActive, 1)))
        .orderBy(desc(vaccineShareLinks.createdAt));

      const matching = candidates.find((c) => (c.historyId || '') === historyId && c.expiresAt > nowIso);
      if (matching) {
        return { token: matching.token, expiresAt: matching.expiresAt, scanCount: matching.scanCount };
      }
    }

    const activeRows = await db
      .select({ token: vaccineShareLinks.token, historyId: vaccineShareLinks.historyId })
      .from(vaccineShareLinks)
      .where(and(eq(vaccineShareLinks.petId, petId), eq(vaccineShareLinks.ownerId, ownerId), eq(vaccineShareLinks.isActive, 1)));

    for (const r of activeRows) {
      if ((r.historyId || '') === historyId) {
        await db.update(vaccineShareLinks).set({ isActive: 0 }).where(eq(vaccineShareLinks.token, r.token));
      }
    }

    const token = crypto.randomBytes(18).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await db.insert(vaccineShareLinks).values({
      token,
      petId,
      ownerId,
      historyId: historyId || null,
      isActive: 1,
      scanCount: 0,
      expiresAt,
    });

    return { token, expiresAt, scanCount: 0 };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function revokeShareLinks(petId: string, ownerId: string, historyId: string): Promise<void> {
  try {
    if (!historyId) {
      await db
        .update(vaccineShareLinks)
        .set({ isActive: 0 })
        .where(and(eq(vaccineShareLinks.petId, petId), eq(vaccineShareLinks.ownerId, ownerId)));
      return;
    }

    const rows = await db
      .select({ token: vaccineShareLinks.token, historyId: vaccineShareLinks.historyId })
      .from(vaccineShareLinks)
      .where(and(eq(vaccineShareLinks.petId, petId), eq(vaccineShareLinks.ownerId, ownerId), eq(vaccineShareLinks.isActive, 1)));

    for (const r of rows) {
      if ((r.historyId || '') === historyId) {
        await db.update(vaccineShareLinks).set({ isActive: 0 }).where(eq(vaccineShareLinks.token, r.token));
      }
    }
  } catch (error) {
    wrapDbError(error);
  }
}

export async function lookupVerifiedShareData(tokenParam: string) {
  try {
    const clean = tokenParam.trim();
    if (!clean) return null;
    const nowIso = new Date().toISOString();

    const rows = await db
      .select({
        token: vaccineShareLinks.token,
        petId: vaccineShareLinks.petId,
        ownerId: vaccineShareLinks.ownerId,
        historyId: vaccineShareLinks.historyId,
        isActive: vaccineShareLinks.isActive,
        scanCount: vaccineShareLinks.scanCount,
        expiresAt: vaccineShareLinks.expiresAt,
        petName: pets.name,
        species: pets.species,
        breed: pets.breed,
        gender: pets.gender,
        dateOfBirth: pets.dateOfBirth,
        microchip: pets.microchip,
        petAvatar: pets.avatar,
        ownerName: owners.name,
        ownerPhone: owners.phone,
        ownerLocation: owners.location,
      })
      .from(vaccineShareLinks)
      .innerJoin(pets, eq(pets.id, vaccineShareLinks.petId))
      .innerJoin(owners, eq(owners.id, vaccineShareLinks.ownerId))
      .where(and(eq(vaccineShareLinks.token, clean), eq(vaccineShareLinks.isActive, 1)))
      .limit(1);

    const link = rows[0];
    if (!link || link.expiresAt <= nowIso) return null;

    const historyIdFilter = link.historyId || '';
    const summary = await buildVaccinationSummary(link.petId, historyIdFilter);

    return {
      token: link.token,
      expiresAt: link.expiresAt,
      scanCount: link.scanCount,
      pet: {
        id: link.petId,
        name: link.petName,
        species: link.species,
        breed: link.breed,
        gender: link.gender,
        dateOfBirth: link.dateOfBirth,
        microchip: link.microchip || 'N/A',
        avatar: link.petAvatar || getSpeciesDefaultAvatar(link.species),
      },
      owner: {
        name: link.ownerName,
        phone: link.ownerPhone || 'Not provided',
        location: link.ownerLocation || 'Not provided',
      },
      summary: {
        overallStatus: summary.overallStatus,
        overallLabel: summary.overallLabel,
        counts: summary.counts,
      },
      records: summary.records,
      historyRows: summary.historyRows,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function incrementShareScanCount(token: string): Promise<void> {
  try {
    await db
      .update(vaccineShareLinks)
      .set({
        scanCount: sql`${vaccineShareLinks.scanCount} + 1`,
        lastScannedAt: new Date().toISOString(),
      })
      .where(eq(vaccineShareLinks.token, token));
  } catch {
    // non-fatal analytics update
  }
}

export async function createAppointmentRecord(ownerId: string, type: string, targetId: string) {
  try {
    if (type === 'clinic') {
      const cl = await db
        .select({ id: clinics.id, isActive: clinics.isActive })
        .from(clinics)
        .where(eq(clinics.id, targetId))
        .limit(1);
      if (!cl[0] || cl[0].isActive === 0) {
        throw new DomainValidationError('Selected clinic is currently unavailable.');
      }
    } else if (type === 'doctor') {
      const doc = await db
        .select({ id: doctors.id, isActive: doctors.isActive, clinicActive: clinics.isActive })
        .from(doctors)
        .innerJoin(clinics, eq(clinics.id, doctors.clinicId))
        .where(eq(doctors.id, targetId))
        .limit(1);
      if (!doc[0] || doc[0].isActive === 0 || doc[0].clinicActive === 0) {
        throw new DomainValidationError('Selected doctor is currently unavailable.');
      }
    }
    const id = 'APT-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const date = todayISO();
    await db.insert(appointments).values({
      id,
      ownerId,
      targetType: type,
      targetId,
      status: 'accepted',
      appointmentDate: date,
    });
    return { id, type, targetId, status: 'accepted', date };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function addReviewRecord(
  owner: { ownerId: string; name: string; avatar: string },
  input: { type: string; targetId: string; doctorId?: string; rating: number; text: string }
) {
  try {
    const date = todayISO();
    const targetDoctorId = input.type === 'clinic' ? String(input.doctorId || '').trim() : String(input.targetId || '').trim();
    if (!targetDoctorId) {
      throw new DomainValidationError('Please select a doctor to review.');
    }

    const docRows = await db.select().from(doctors).where(eq(doctors.id, targetDoctorId)).limit(1);
    const doc = docRows[0];
    if (!doc) {
      throw new DomainValidationError('Selected doctor not found.');
    }
    if (input.type === 'clinic' && doc.clinicId !== input.targetId) {
      throw new DomainValidationError('Selected doctor does not belong to this clinic.');
    }

    const inserted = await db
      .insert(doctorReviews)
      .values({
        doctorId: targetDoctorId,
        ownerId: owner.ownerId,
        reviewerName: owner.name,
        reviewerAvatar: owner.avatar,
        reviewDate: date,
        rating: input.rating,
        reviewText: input.text,
      })
      .returning({ id: doctorReviews.id });

    const stats = await db
      .select({
        cnt: sql<number>`COUNT(*)::int`,
        avgR: sql<number>`ROUND(AVG(${doctorReviews.rating})::numeric, 1)::float`,
      })
      .from(doctorReviews)
      .where(eq(doctorReviews.doctorId, targetDoctorId));

    if (stats[0]) {
      await db
        .update(doctors)
        .set({ totalReviews: stats[0].cnt, rating: stats[0].avgR || input.rating })
        .where(eq(doctors.id, targetDoctorId));
    }

    const clinicRows = await db.select().from(clinics).where(eq(clinics.id, doc.clinicId)).limit(1);
    if (clinicRows[0]) {
      const prevCnt = Math.max(0, Number(clinicRows[0].totalReviews || 0));
      const prevRat = Number(clinicRows[0].rating || 0);
      const nextCnt = prevCnt + 1;
      const nextRat = Math.round(((prevRat * prevCnt + input.rating) / nextCnt) * 10) / 10;
      await db
        .update(clinics)
        .set({ totalReviews: nextCnt, rating: nextRat })
        .where(eq(clinics.id, doc.clinicId));
    }

    return {
      id: inserted[0]?.id,
      name: owner.name,
      avatar: owner.avatar,
      date,
      rating: input.rating,
      text: input.text,
      doctorId: targetDoctorId,
      doctorName: doc.name,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function updateReviewRecord(
  ownerId: string,
  reviewId: number,
  input: { rating: number; text: string; name: string; avatar: string }
) {
  try {
    const existingRows = await db
      .select()
      .from(doctorReviews)
      .where(and(eq(doctorReviews.id, reviewId), eq(doctorReviews.ownerId, ownerId)))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return null;

    const oldRating = Number(existing.rating || 0);
    const updatedRows = await db
      .update(doctorReviews)
      .set({
        rating: input.rating,
        reviewText: input.text,
        reviewerName: input.name,
        reviewerAvatar: normalizeOwnerAvatar(input.avatar),
      })
      .where(and(eq(doctorReviews.id, reviewId), eq(doctorReviews.ownerId, ownerId)))
      .returning();

    const stats = await db
      .select({
        cnt: sql<number>`COUNT(*)::int`,
        avgR: sql<number>`ROUND(AVG(${doctorReviews.rating})::numeric, 1)::float`,
      })
      .from(doctorReviews)
      .where(eq(doctorReviews.doctorId, existing.doctorId));

    if (stats[0]) {
      await db
        .update(doctors)
        .set({ totalReviews: stats[0].cnt, rating: stats[0].cnt > 0 ? stats[0].avgR || input.rating : 0 })
        .where(eq(doctors.id, existing.doctorId));
    }

    const docRows = await db.select().from(doctors).where(eq(doctors.id, existing.doctorId)).limit(1);
    if (docRows[0]) {
      const clinicRows = await db.select().from(clinics).where(eq(clinics.id, docRows[0].clinicId)).limit(1);
      if (clinicRows[0]) {
        const cnt = Math.max(1, Number(clinicRows[0].totalReviews || 1));
        const curRat = Number(clinicRows[0].rating || 0);
        const nextRat = Math.max(
          0,
          Math.min(5, Math.round(((curRat * cnt - oldRating + input.rating) / cnt) * 10) / 10)
        );
        await db
          .update(clinics)
          .set({ rating: nextRat })
          .where(eq(clinics.id, docRows[0].clinicId));
      }
    }

    const updated = updatedRows[0];
    return updated
      ? {
          id: updated.id,
          doctorId: updated.doctorId,
          name: updated.reviewerName,
          avatar: updated.reviewerAvatar,
          date: updated.reviewDate,
          rating: updated.rating,
          text: updated.reviewText,
        }
      : null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deleteReviewRecord(ownerId: string, reviewId: number): Promise<boolean> {
  try {
    const existingRows = await db
      .select()
      .from(doctorReviews)
      .where(and(eq(doctorReviews.id, reviewId), eq(doctorReviews.ownerId, ownerId)))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return false;

    const oldRating = Number(existing.rating || 0);
    await db
      .delete(doctorReviews)
      .where(and(eq(doctorReviews.id, reviewId), eq(doctorReviews.ownerId, ownerId)));

    const stats = await db
      .select({
        cnt: sql<number>`COUNT(*)::int`,
        avgR: sql<number>`ROUND(AVG(${doctorReviews.rating})::numeric, 1)::float`,
      })
      .from(doctorReviews)
      .where(eq(doctorReviews.doctorId, existing.doctorId));

    const cnt = stats[0]?.cnt ?? 0;
    await db
      .update(doctors)
      .set({ totalReviews: cnt, rating: cnt > 0 ? stats[0]?.avgR || 0 : 0 })
      .where(eq(doctors.id, existing.doctorId));

    const docRows = await db.select().from(doctors).where(eq(doctors.id, existing.doctorId)).limit(1);
    if (docRows[0]) {
      const clinicRows = await db.select().from(clinics).where(eq(clinics.id, docRows[0].clinicId)).limit(1);
      if (clinicRows[0]) {
        const prevCnt = Math.max(0, Number(clinicRows[0].totalReviews || 0));
        const prevRat = Number(clinicRows[0].rating || 0);
        const nextCnt = Math.max(0, prevCnt - 1);
        const nextRat =
          nextCnt > 0
            ? Math.max(0, Math.min(5, Math.round(((prevRat * prevCnt - oldRating) / nextCnt) * 10) / 10))
            : 0;
        await db
          .update(clinics)
          .set({ totalReviews: nextCnt, rating: nextRat })
          .where(eq(clinics.id, docRows[0].clinicId));
      }
    }

    return true;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function joinCampaignRecord(ownerId: string, campaignId: string): Promise<boolean> {
  try {
    await ensureCatalogSeeded();
    const camp = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.isActive, 1)))
      .limit(1);
    if (!camp[0]) return false;

    await db
      .insert(campaignRegistrations)
      .values({ campaignId, ownerId })
      .onConflictDoNothing();
    return true;
  } catch (error) {
    wrapDbError(error);
  }
}

// ==================== ADMIN PORTAL QUERIES ====================

export const DEFAULT_DEV_ADMIN = {
  id: 'ADM-001',
  name: 'AniMed+ Platform Admin',
  email: 'admin@animedplus.com',
  password: 'Admin@1234',
  role: 'super_admin',
};

let adminSeeded = false;
export async function ensureAdminSeeded(): Promise<void> {
  if (adminSeeded) return;
  try {
    const existing = await db.select({ id: admins.id }).from(admins).limit(1);
    if (existing.length === 0) {
      await db
        .insert(admins)
        .values({
          id: DEFAULT_DEV_ADMIN.id,
          name: DEFAULT_DEV_ADMIN.name,
          email: DEFAULT_DEV_ADMIN.email,
          passwordHash: hashPassword(DEFAULT_DEV_ADMIN.password),
          role: DEFAULT_DEV_ADMIN.role,
        })
        .onConflictDoNothing();
    }
    adminSeeded = true;
  } catch (error) {
    wrapDbError(error, 'Failed to ensure admin account.');
  }
}

export interface ActiveAdminSession {
  sessionId: string;
  adminId: string;
  name: string;
  email: string;
  role: string;
}

export async function findAdminByEmailCaseInsensitive(email: string) {
  try {
    await ensureAdminSeeded();
    const rows = await db
      .select()
      .from(admins)
      .where(sql`LOWER(${admins.email}) = LOWER(${email})`)
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function createAdminSession(
  adminId: string,
  ipAddress: string | null,
  userAgent: string
): Promise<ActiveAdminSession> {
  try {
    const sid = 'adm_' + crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    await db.insert(adminSessions).values({
      sessionId: sid,
      adminId,
      ipAddress,
      userAgent: userAgent.slice(0, 250),
      expiresAt,
    });

    const rows = await db.select().from(admins).where(eq(admins.id, adminId)).limit(1);
    const admin = rows[0];
    if (!admin) throw new Error('Admin account not found');

    return {
      sessionId: sid,
      adminId: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function findActiveAdminSession(sid: string): Promise<ActiveAdminSession | null> {
  try {
    await ensureAdminSeeded();
    const nowIso = new Date().toISOString();
    const rows = await db
      .select({
        sessionId: adminSessions.sessionId,
        adminId: adminSessions.adminId,
        expiresAt: adminSessions.expiresAt,
        name: admins.name,
        email: admins.email,
        role: admins.role,
      })
      .from(adminSessions)
      .innerJoin(admins, eq(admins.id, adminSessions.adminId))
      .where(eq(adminSessions.sessionId, sid))
      .limit(1);

    const row = rows[0];
    if (!row || row.expiresAt <= nowIso) return null;

    const nextExp = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    await db.update(adminSessions).set({ expiresAt: nextExp }).where(eq(adminSessions.sessionId, row.sessionId));

    return {
      sessionId: row.sessionId,
      adminId: row.adminId,
      name: row.name,
      email: row.email,
      role: row.role,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deleteAdminSessionById(sid: string): Promise<void> {
  try {
    await db.delete(adminSessions).where(eq(adminSessions.sessionId, sid));
  } catch (error) {
    wrapDbError(error);
  }
}

export async function getAdminDashboardBootstrap() {
  try {
    await ensureAdminSeeded();
    await ensureCatalogSeeded();
    await ensureSiteSettingsSeeded();

    const [
      ownerRows,
      petRows,
      vaccineRows,
      mfgRows,
      historyRows,
      clinicRows,
      docRows,
      campRows,
      aptRows,
      shareRows,
      ticketRows,
      allReviewRows,
      currentSiteSettings,
    ] =
      await Promise.all([
        db
          .select({
            id: owners.id,
            firebaseUid: owners.firebaseUid,
            name: owners.name,
            email: owners.email,
            phone: owners.phone,
            location: owners.location,
            avatar: owners.avatar,
            status: owners.status,
            createdAt: owners.createdAt,
          })
          .from(owners)
          .orderBy(desc(owners.createdAt)),
        db.select({ id: pets.id, ownerId: pets.ownerId }).from(pets),
        db.select().from(vaccines).orderBy(asc(vaccines.name)),
        db.select().from(vaccineManufacturers).orderBy(asc(vaccineManufacturers.name)),
        db.select({ id: vaccineHistory.id, petId: vaccineHistory.petId, vaccineId: vaccineHistory.vaccineId }).from(vaccineHistory),
        db.select().from(clinics).orderBy(asc(clinics.name)),
        db
          .select({
            id: doctors.id,
            clinicId: doctors.clinicId,
            name: doctors.name,
            avatar: doctors.avatar,
            specialty: doctors.specialty,
            degree: doctors.degree,
            university: doctors.university,
            experience: doctors.experience,
            rating: doctors.rating,
            totalReviews: doctors.totalReviews,
            status: doctors.status,
            isActive: doctors.isActive,
            whatsapp: doctors.whatsapp,
            facebook: doctors.facebook,
            email: doctors.email,
            about: doctors.about,
            clinicName: clinics.name,
          })
          .from(doctors)
          .innerJoin(clinics, eq(clinics.id, doctors.clinicId))
          .orderBy(asc(doctors.name)),
        db.select().from(campaigns).orderBy(desc(campaigns.startDate)),
        db
          .select({
            id: appointments.id,
            ownerId: appointments.ownerId,
            ownerName: owners.name,
            ownerEmail: owners.email,
            targetType: appointments.targetType,
            targetId: appointments.targetId,
            status: appointments.status,
            appointmentDate: appointments.appointmentDate,
            createdAt: appointments.createdAt,
          })
          .from(appointments)
          .innerJoin(owners, eq(owners.id, appointments.ownerId))
          .orderBy(desc(appointments.createdAt)),
        db.select({ token: vaccineShareLinks.token, isActive: vaccineShareLinks.isActive }).from(vaccineShareLinks),
        db
          .select({
            id: supportTickets.id,
            ownerId: supportTickets.ownerId,
            ownerName: owners.name,
            ownerEmail: owners.email,
            reason: supportTickets.reason,
            message: supportTickets.message,
            status: supportTickets.status,
            createdAt: supportTickets.createdAt,
          })
          .from(supportTickets)
          .innerJoin(owners, eq(owners.id, supportTickets.ownerId))
          .orderBy(desc(supportTickets.createdAt)),
        db
          .select({
            id: doctorReviews.id,
            doctorId: doctorReviews.doctorId,
            name: doctorReviews.reviewerName,
            avatar: doctorReviews.reviewerAvatar,
            date: doctorReviews.reviewDate,
            rating: doctorReviews.rating,
            text: doctorReviews.reviewText,
          })
          .from(doctorReviews)
          .orderBy(desc(doctorReviews.reviewDate), desc(doctorReviews.id)),
        getSiteSettings(),
      ]);

    const reviewsByDocId = new Map<
      string,
      Array<{ id: number; name: string; avatar: string | null; date: string; rating: number; text: string }>
    >();
    for (const rev of allReviewRows) {
      if (!reviewsByDocId.has(rev.doctorId)) reviewsByDocId.set(rev.doctorId, []);
      reviewsByDocId.get(rev.doctorId)!.push({
        id: rev.id,
        name: rev.name,
        avatar: rev.avatar,
        date: rev.date,
        rating: rev.rating,
        text: rev.text,
      });
    }

    const petOwnerMap = new Map<string, string>();
    const petCountByOwner = new Map<string, number>();
    for (const p of petRows) {
      petOwnerMap.set(p.id, p.ownerId);
      petCountByOwner.set(p.ownerId, (petCountByOwner.get(p.ownerId) || 0) + 1);
    }

    const vacRecordCountByOwner = new Map<string, number>();
    const usageCountByVaccine = new Map<string, number>();
    for (const h of historyRows) {
      const oId = petOwnerMap.get(h.petId);
      if (oId) vacRecordCountByOwner.set(oId, (vacRecordCountByOwner.get(oId) || 0) + 1);
      usageCountByVaccine.set(h.vaccineId, (usageCountByVaccine.get(h.vaccineId) || 0) + 1);
    }

    const aptCountByOwner = new Map<string, number>();
    const clinicNameMap = new Map<string, string>(clinicRows.map((c) => [c.id, c.name]));
    const docNameMap = new Map<string, string>(docRows.map((d) => [d.id, d.name]));
    for (const a of aptRows) {
      aptCountByOwner.set(a.ownerId, (aptCountByOwner.get(a.ownerId) || 0) + 1);
    }

    const mfgsByVac = new Map<
      string,
      Array<{
        id: string;
        vaccineId: string;
        name: string;
        tradeName: string;
        minPrice: number;
        maxPrice: number;
        code: string;
        logo: string | null;
        brandPhoto: string | null;
        minAgeDays: number;
        intervalDays: number;
        doseIntervals: number[];
        totalDoses: number;
        validityPeriod: string;
      }>
    >();
    for (const m of mfgRows) {
      if (!mfgsByVac.has(m.vaccineId)) mfgsByVac.set(m.vaccineId, []);
      const mIntervals = parseVaccineDoseIntervals(m);
      mfgsByVac.get(m.vaccineId)!.push({
        id: m.id,
        vaccineId: m.vaccineId,
        name: m.name,
        tradeName: m.tradeName,
        minPrice: m.minPrice,
        maxPrice: m.maxPrice,
        code: m.code,
        logo: m.logo || null,
        brandPhoto: m.brandPhoto || null,
        minAgeDays: m.minAgeDays ?? 0,
        intervalDays: mIntervals[0] ?? m.intervalDays ?? 0,
        doseIntervals: mIntervals,
        totalDoses: m.totalDoses ?? 1,
        validityPeriod: m.validityPeriod || '1yr',
      });
    }

    const activeUsersCount = ownerRows.filter((u) => u.status !== 'suspended').length;
    const suspendedUsersCount = ownerRows.length - activeUsersCount;
    const activeQrCount = shareRows.filter((s) => s.isActive === 1).length;

    return {
      metrics: {
        totalUsers: ownerRows.length,
        activeUsers: activeUsersCount,
        suspendedUsers: suspendedUsersCount,
        totalPets: petRows.length,
        totalVaccines: vaccineRows.length,
        totalManufacturers: mfgRows.length,
        totalVaccineRecords: historyRows.length,
        totalClinics: clinicRows.length,
        totalDoctors: docRows.length,
        totalCampaigns: campRows.length,
        totalAppointments: aptRows.length,
        activeQrPasses: activeQrCount,
      },
      vaccines: vaccineRows.map((v) => {
        const mfgs = mfgsByVac.get(v.id) || [];
        const doseIntervals = parseVaccineDoseIntervals(v);
        return {
          ...v,
          image: null,
          targetSpecies: parseTargetSpecies(v.targetSpeciesJson),
          intervalDays: doseIntervals[0] ?? v.intervalDays,
          doseIntervals,
          usageCount: usageCountByVaccine.get(v.id) || 0,
          manufacturers: mfgs,
        };
      }),
      users: ownerRows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        location: u.location,
        avatar: normalizeOwnerAvatar(u.avatar),
        status: u.status || 'active',
        authProvider: u.firebaseUid ? 'google' : 'email',
        petCount: petCountByOwner.get(u.id) || 0,
        vaccineRecordCount: vacRecordCountByOwner.get(u.id) || 0,
        appointmentCount: aptCountByOwner.get(u.id) || 0,
        createdAt: u.createdAt.toISOString(),
      })),
      clinics: clinicRows.map((c) => ({
        id: c.id,
        name: c.name,
        division: c.division,
        district: c.district,
        upazila: c.upazila,
        address: c.address,
        phone: c.phone,
        email: c.email,
        rating: c.rating,
        totalReviews: c.totalReviews,
        isOpen: c.isOpen === 1,
        isActive: c.isActive !== 0,
        openHours: c.openHours,
        services: JSON.parse(c.servicesJson || '[]'),
        logo: c.logo || '',
        images: JSON.parse(c.imagesJson || '[]'),
      })),
      doctors: docRows.map((d) => ({
        ...d,
        isActive: d.isActive !== 0,
        reviews: reviewsByDocId.get(d.id) || [],
      })),
      campaigns: campRows.map((c) => ({
        id: c.id,
        name: c.name,
        organizer: c.organizer,
        division: c.division,
        district: c.district,
        upazila: c.upazila,
        address: c.address,
        phone: c.phone,
        email: c.email,
        startDate: c.startDate,
        endDate: c.endDate,
        startTime: c.startTime,
        endTime: c.endTime,
        status: c.status,
        isActive: c.isActive !== 0,
        type: c.campaignType,
        vaccines: JSON.parse(c.vaccinesJson || '[]'),
        targetPets: c.targetPets,
        description: c.description || '',
        images: JSON.parse(c.imagesJson || '[]'),
      })),
        appointments: aptRows.map((a) => ({
          ...a,
          targetName:
            a.targetType === 'clinic'
              ? clinicNameMap.get(a.targetId) || a.targetId
              : docNameMap.get(a.targetId) || a.targetId,
          createdAt: a.createdAt.toISOString(),
        })),
        supportTickets: ticketRows.map((t) => ({
          id: t.id,
          ownerId: t.ownerId,
          ownerName: t.ownerName,
          ownerEmail: t.ownerEmail,
          reason: t.reason,
          message: t.message,
          status: t.status,
          createdAt: t.createdAt.toISOString(),
        })),
        siteSettings: currentSiteSettings,
      };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminCreateVaccine(input: {
  id?: string;
  name: string;
  targetSpecies?: string[];
  minAgeDays?: number;
  intervalDays?: number;
  doseIntervals?: number[];
  totalDoses?: number;
  validityPeriod?: string;
  image?: string | null;
}) {
  try {
    await ensureCatalogSeeded();
    const rawSlug = (input.id || input.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    const id = rawSlug ? `${rawSlug}-${crypto.randomBytes(2).toString('hex')}` : `vac-${crypto.randomBytes(3).toString('hex')}`;

    const existing = await db.select({ id: vaccines.id }).from(vaccines).where(eq(vaccines.id, id)).limit(1);
    const finalId = existing[0] ? `${id}-${crypto.randomBytes(2).toString('hex')}` : id;

    const cleanTotalDoses = Math.max(1, Math.round(input.totalDoses ?? 1));
    const normalizedIntervals = normalizeDoseIntervals(cleanTotalDoses, input.doseIntervals, input.intervalDays ?? 0);
    const cleanTargetSpecies = normalizeTargetSpeciesInput(input.targetSpecies);

    const inserted = await db
      .insert(vaccines)
      .values({
        id: finalId,
        name: input.name,
        minAgeDays: Math.max(0, Math.round(input.minAgeDays ?? 0)),
        intervalDays: normalizedIntervals[0] ?? 0,
        doseIntervalsJson: JSON.stringify(normalizedIntervals),
        totalDoses: cleanTotalDoses,
        validityPeriod: input.validityPeriod || '1yr',
        targetSpeciesJson: JSON.stringify(cleanTargetSpecies),
        image: null,
      })
      .returning();

    const v = inserted[0];
    return v ? { ...v, doseIntervals: normalizedIntervals, targetSpecies: cleanTargetSpecies } : v;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminUpdateVaccine(
  id: string,
  input: {
    name: string;
    targetSpecies?: string[];
  }
) {
  try {
    const cleanTargetSpecies =
      input.targetSpecies !== undefined ? normalizeTargetSpeciesInput(input.targetSpecies) : undefined;
    const updated = await db
      .update(vaccines)
      .set({
        name: input.name,
        ...(cleanTargetSpecies !== undefined ? { targetSpeciesJson: JSON.stringify(cleanTargetSpecies) } : {}),
      })
      .where(eq(vaccines.id, id))
      .returning();
    const v = updated[0];
    if (!v) return null;

    await db
      .update(vaccineHistory)
      .set({ vaccineName: input.name, updatedAt: new Date() })
      .where(eq(vaccineHistory.vaccineId, id));

    return {
      ...v,
      image: null,
      doseIntervals: parseVaccineDoseIntervals(v),
      targetSpecies: parseTargetSpecies(v.targetSpeciesJson),
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminDeleteVaccine(id: string): Promise<{ deleted: boolean; reason?: string }> {
  try {
    const used = await db
      .select({ id: vaccineHistory.id })
      .from(vaccineHistory)
      .where(eq(vaccineHistory.vaccineId, id))
      .limit(1);
    if (used[0]) {
      return {
        deleted: false,
        reason: 'Cannot delete this vaccine because pet immunization records already reference it.',
      };
    }
    const deleted = await db.delete(vaccines).where(eq(vaccines.id, id)).returning({ id: vaccines.id });
    if (!deleted[0]) return { deleted: false, reason: 'Vaccine not found.' };
    return { deleted: true };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminCreateManufacturer(input: {
  vaccineId: string;
  name: string;
  tradeName?: string;
  minPrice: number;
  maxPrice: number;
  code: string;
  logo?: string | null;
  brandPhoto?: string | null;
  minAgeDays?: number;
  intervalDays?: number;
  doseIntervals?: number[];
  totalDoses?: number;
  validityPeriod?: string;
}) {
  try {
    const vac = await db.select({ id: vaccines.id }).from(vaccines).where(eq(vaccines.id, input.vaccineId)).limit(1);
    if (!vac[0]) return null;

    const id = `mfg-${crypto.randomBytes(3).toString('hex')}`;
    const minPrice = Math.max(0, Math.round(input.minPrice));
    const maxPrice = Math.max(minPrice, Math.round(input.maxPrice));
    const cleanTotalDoses = Math.max(1, Math.min(10, Math.round(input.totalDoses ?? 1)));
    const normalizedIntervals = normalizeDoseIntervals(cleanTotalDoses, input.doseIntervals, input.intervalDays ?? 0);
    const minAgeDays = Math.max(0, Math.round(input.minAgeDays ?? 0));
    const validityPeriod = input.validityPeriod || '1yr';

    const inserted = await db
      .insert(vaccineManufacturers)
      .values({
        id,
        vaccineId: input.vaccineId,
        name: input.name,
        tradeName: (input.tradeName || '').trim(),
        minPrice,
        maxPrice,
        code: input.code || `VAC-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        logo: input.logo !== undefined ? input.logo : null,
        brandPhoto: input.brandPhoto !== undefined ? input.brandPhoto : null,
        minAgeDays,
        intervalDays: normalizedIntervals[0] ?? 0,
        doseIntervalsJson: JSON.stringify(normalizedIntervals),
        totalDoses: cleanTotalDoses,
        validityPeriod,
      })
      .returning();
    const row = inserted[0];
    return row ? { ...row, doseIntervals: normalizedIntervals } : row;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminUpdateManufacturer(
  id: string,
  input: {
    name: string;
    tradeName?: string;
    minPrice: number;
    maxPrice: number;
    code: string;
    logo?: string | null;
    brandPhoto?: string | null;
    minAgeDays?: number;
    intervalDays?: number;
    doseIntervals?: number[];
    totalDoses?: number;
    validityPeriod?: string;
  }
) {
  try {
    const existingRows = await db.select().from(vaccineManufacturers).where(eq(vaccineManufacturers.id, id)).limit(1);
    const oldMfg = existingRows[0];
    if (!oldMfg) return null;

    const minPrice = Math.max(0, Math.round(input.minPrice));
    const maxPrice = Math.max(minPrice, Math.round(input.maxPrice));
    const cleanTotalDoses = Math.max(1, Math.min(10, Math.round(input.totalDoses ?? oldMfg.totalDoses ?? 1)));
    const normalizedIntervals = normalizeDoseIntervals(
      cleanTotalDoses,
      input.doseIntervals ?? oldMfg.doseIntervalsJson,
      input.intervalDays ?? oldMfg.intervalDays ?? 0
    );
    const minAgeDays = Math.max(0, Math.round(input.minAgeDays ?? oldMfg.minAgeDays ?? 0));
    const validityPeriod = input.validityPeriod || oldMfg.validityPeriod || '1yr';
    const cleanTradeName = (input.tradeName || '').trim();

    const patch: {
      name: string;
      tradeName: string;
      minPrice: number;
      maxPrice: number;
      code: string;
      logo?: string | null;
      brandPhoto?: string | null;
      minAgeDays: number;
      intervalDays: number;
      doseIntervalsJson: string;
      totalDoses: number;
      validityPeriod: string;
    } = {
      name: input.name,
      tradeName: cleanTradeName,
      minPrice,
      maxPrice,
      code: input.code,
      minAgeDays,
      intervalDays: normalizedIntervals[0] ?? 0,
      doseIntervalsJson: JSON.stringify(normalizedIntervals),
      totalDoses: cleanTotalDoses,
      validityPeriod,
    };
    if (input.logo !== undefined) {
      patch.logo = input.logo;
    }
    if (input.brandPhoto !== undefined) {
      patch.brandPhoto = input.brandPhoto;
    }
    const updated = await db
      .update(vaccineManufacturers)
      .set(patch)
      .where(eq(vaccineManufacturers.id, id))
      .returning();
    const m = updated[0];
    if (!m) return null;

    // Synchronize active 'running' vaccine_history schedules matching this brand
    const runningHistories = await db
      .select({
        id: vaccineHistory.id,
        givenDate: vaccineHistory.givenDate,
        manufacturerName: vaccineHistory.manufacturerName,
      })
      .from(vaccineHistory)
      .where(and(eq(vaccineHistory.vaccineId, m.vaccineId), eq(vaccineHistory.status, 'running')));

    const todayStr = todayISO();
    const newCanonicalMfgName = cleanTradeName ? `${input.name} (${cleanTradeName})` : input.name;
    for (const hist of runningHistories) {
      if (!doesManufacturerMatchLabel(oldMfg, hist.manufacturerName) && !doesManufacturerMatchLabel(m, hist.manufacturerName)) {
        continue;
      }

      const existingDoses = await db
        .select()
        .from(vaccineDoses)
        .where(eq(vaccineDoses.historyId, hist.id))
        .orderBy(asc(vaccineDoses.doseNum));

      const givenDoses = existingDoses.filter((d) => d.status === 'given' || d.status === 'given-late');
      const givenCount = givenDoses.length;
      const targetTotal = Math.max(cleanTotalDoses, givenCount);

      for (const d of existingDoses) {
        if (d.doseNum > targetTotal && d.status !== 'given' && d.status !== 'given-late') {
          await db.delete(vaccineDoses).where(eq(vaccineDoses.id, d.id));
        }
      }

      const byNum = new Map(existingDoses.map((d) => [d.doseNum, d]));
      let cursorDate = hist.givenDate || todayStr;
      let firstPendingDue: string | null = null;

      for (let num = 1; num <= targetTotal; num++) {
        const existing = byNum.get(num);
        if (existing && (existing.status === 'given' || existing.status === 'given-late')) {
          cursorDate = existing.givenDate || cursorDate;
          continue;
        }
        const gap = normalizedIntervals[num - 2] ?? normalizedIntervals[normalizedIntervals.length - 1] ?? 0;
        cursorDate = num === 1 ? cursorDate : addDaysISO(cursorDate, gap);
        const nextStatus = cursorDate < todayStr ? 'overdue' : 'scheduled';
        if (!firstPendingDue) firstPendingDue = cursorDate;

        if (existing) {
          await db
            .update(vaccineDoses)
            .set({ dueDate: cursorDate, status: nextStatus })
            .where(eq(vaccineDoses.id, existing.id));
        } else {
          await db.insert(vaccineDoses).values({
            historyId: hist.id,
            doseNum: num,
            dueDate: cursorDate,
            givenDate: null,
            status: nextStatus,
            ageAtDose: existingDoses[0]?.ageAtDose ?? null,
            batchNo: null,
            lotNo: null,
            clinicName: null,
            vetName: null,
          });
        }
      }

      const validityDays = validityPeriod === '6mo' ? 180 : validityPeriod === '3yr' ? 1095 : 365;
      const lastGivenDate = givenDoses[givenDoses.length - 1]?.givenDate || hist.givenDate;
      const newExpiryDate = lastGivenDate ? addDaysISO(lastGivenDate, validityDays) : undefined;

      await db
        .update(vaccineHistory)
        .set({
          manufacturerName: newCanonicalMfgName,
          totalDoses: targetTotal,
          doseNumber: givenCount,
          validityPeriod,
          ...(newExpiryDate ? { expiryDate: newExpiryDate } : {}),
          nextDoseDate: firstPendingDue,
          status: firstPendingDue ? 'running' : 'completed',
          updatedAt: new Date(),
        })
        .where(eq(vaccineHistory.id, hist.id));
    }

    return { ...m, doseIntervals: normalizedIntervals };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminDeleteManufacturer(id: string): Promise<boolean> {
  try {
    const res = await db.delete(vaccineManufacturers).where(eq(vaccineManufacturers.id, id)).returning({ id: vaccineManufacturers.id });
    return Boolean(res[0]);
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminGetUserDetail(ownerId: string) {
  try {
    const ownerRows = await db
      .select({
        id: owners.id,
        firebaseUid: owners.firebaseUid,
        name: owners.name,
        email: owners.email,
        phone: owners.phone,
        location: owners.location,
        avatar: owners.avatar,
        status: owners.status,
        createdAt: owners.createdAt,
        updatedAt: owners.updatedAt,
      })
      .from(owners)
      .where(eq(owners.id, ownerId))
      .limit(1);

    const owner = ownerRows[0];
    if (!owner) return null;

    const boot = await getBootstrapState(ownerId);
    const petById = new Map(boot.pets.map((p) => [p.id, p]));
    const enrichedVaccineHistory = boot.vaccineHistory.map((h) => {
      const pet = petById.get(h.petId);
      return {
        ...h,
        petName: pet?.name || 'Unknown Pet',
        petSpecies: pet?.species || '',
      };
    });
    return {
      user: {
        ...owner,
        avatar: normalizeOwnerAvatar(owner.avatar),
        authProvider: owner.firebaseUid ? 'google' : 'email',
        createdAt: owner.createdAt.toISOString(),
        updatedAt: owner.updatedAt.toISOString(),
      },
      pets: boot.pets,
      vaccineHistory: enrichedVaccineHistory,
      appointments: boot.appointments,
      registeredCampaignIds: boot.registeredCampaignIds,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminCreateUser(input: {
  name: string;
  email: string;
  phone: string;
  location: string;
  password: string;
  status: 'active' | 'suspended';
}) {
  try {
    const existing = await findOwnerByEmailCaseInsensitive(input.email);
    if (existing) return null;

    const ownerId = 'OWN-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const inserted = await db
      .insert(owners)
      .values({
        id: ownerId,
        firebaseUid: null,
        name: input.name,
        email: input.email.trim(),
        passwordHash: hashPassword(input.password),
        phone: input.phone || 'Not provided',
        location: input.location || 'Not provided',
        avatar: DEFAULT_OWNER_AVATAR,
        cookieConsent: 1,
        cacheConsent: 1,
        status: input.status || 'active',
      })
      .returning({
        id: owners.id,
        name: owners.name,
        email: owners.email,
        phone: owners.phone,
        location: owners.location,
        status: owners.status,
      });

    return inserted[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminUpdateUser(
  ownerId: string,
  input: {
    name: string;
    email: string;
    phone: string;
    location: string;
    status: 'active' | 'suspended';
    newPassword?: string;
  }
) {
  try {
    const existingWithEmail = await findOwnerByEmailCaseInsensitive(input.email);
    if (existingWithEmail && existingWithEmail.id !== ownerId) {
      return { conflict: true, user: null };
    }

    const patch: Record<string, unknown> = {
      name: input.name,
      email: input.email.trim(),
      phone: input.phone || 'Not provided',
      location: input.location || 'Not provided',
      status: input.status,
      updatedAt: new Date(),
    };
    if (input.newPassword && input.newPassword.length >= 6) {
      patch.passwordHash = hashPassword(input.newPassword);
    }

    const updated = await db
      .update(owners)
      .set(patch as any)
      .where(eq(owners.id, ownerId))
      .returning({
        id: owners.id,
        name: owners.name,
        email: owners.email,
        phone: owners.phone,
        location: owners.location,
        status: owners.status,
      });

    if (updated[0] && input.status === 'suspended') {
      await db.delete(userSessions).where(eq(userSessions.ownerId, ownerId));
    }

    return { conflict: false, user: updated[0] || null };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminSetUserStatus(ownerId: string, status: 'active' | 'suspended') {
  try {
    const updated = await db
      .update(owners)
      .set({ status, updatedAt: new Date() })
      .where(eq(owners.id, ownerId))
      .returning({ id: owners.id, status: owners.status });

    if (!updated[0]) return null;
    if (status === 'suspended') {
      await db.delete(userSessions).where(eq(userSessions.ownerId, ownerId));
    }
    return updated[0];
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminDeleteUser(ownerId: string): Promise<boolean> {
  try {
    const deleted = await db.delete(owners).where(eq(owners.id, ownerId)).returning({ id: owners.id });
    return Boolean(deleted[0]);
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminCreateClinic(input: {
  name: string;
  division: string;
  district: string;
  upazila: string;
  address: string;
  phone: string;
  email: string;
  openHours: string;
  isOpen: boolean;
  services: string[];
}) {
  try {
    const id = 'CLN-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const inserted = await db
      .insert(clinics)
      .values({
        id,
        name: input.name,
        division: input.division || 'Dhaka',
        district: input.district || 'Dhaka',
        upazila: input.upazila || 'Sadar',
        address: input.address,
        phone: input.phone || 'Not provided',
        email: input.email || 'clinic@animedplus.com',
        rating: 4.5,
        totalReviews: 0,
        isOpen: input.isOpen ? 1 : 0,
        openHours: input.openHours || '9:00 AM - 8:00 PM',
        servicesJson: JSON.stringify(input.services.length > 0 ? input.services : ['Vaccination', 'General Checkup']),
        logo: 'https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=100&h=100&fit=crop',
        imagesJson: '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop"]',
      })
      .returning();
    return inserted[0];
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminDeleteClinic(id: string): Promise<boolean> {
  try {
    const deleted = await db.delete(clinics).where(eq(clinics.id, id)).returning({ id: clinics.id });
    return Boolean(deleted[0]);
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminCreateDoctor(input: {
  clinicId: string;
  name: string;
  specialty: string;
  degree: string;
  university: string;
  experience: string;
  status: string;
  email: string;
  whatsapp: string;
  password?: string;
}) {
  try {
    const clinic = await db.select({ id: clinics.id }).from(clinics).where(eq(clinics.id, input.clinicId)).limit(1);
    if (!clinic[0]) return null;

    const cleanEmail = String(input.email || '').trim();
    if (cleanEmail) {
      const existing = await db
        .select({ id: doctors.id })
        .from(doctors)
        .where(sql`LOWER(${doctors.email}) = LOWER(${cleanEmail})`)
        .limit(1);
      if (existing[0]) {
        throw new DomainValidationError('A doctor with this email already exists');
      }
    }

    const id = 'DOC-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const rawPassword = String(input.password || '').trim();
    const pwdHash = rawPassword
      ? hashPassword(rawPassword)
      : cleanEmail
        ? hashPassword(DEFAULT_DEV_DOCTOR.password)
        : null;

    const inserted = await db
      .insert(doctors)
      .values({
        id,
        clinicId: input.clinicId,
        name: input.name,
        avatar: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop',
        specialty: input.specialty || 'General Veterinarian',
        degree: input.degree || 'DVM',
        university: input.university || 'Bangladesh Agricultural University',
        experience: input.experience || '5 years',
        rating: 4.8,
        totalReviews: 0,
        status: input.status || 'available',
        whatsapp: input.whatsapp || '',
        facebook: '',
        email: cleanEmail,
        passwordHash: pwdHash,
        about: `${input.specialty || 'Veterinary Specialist'} affiliated with clinic ${input.clinicId}.`,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminDeleteDoctor(id: string): Promise<boolean> {
  try {
    const deleted = await db.delete(doctors).where(eq(doctors.id, id)).returning({ id: doctors.id });
    return Boolean(deleted[0]);
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminCreateCampaign(input: {
  name: string;
  organizer: string;
  division: string;
  address: string;
  startDate: string;
  endDate: string;
  status: string;
  type: string;
  targetPets: string;
  vaccines: string[];
  description: string;
}) {
  try {
    const id = 'CMP-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const inserted = await db
      .insert(campaigns)
      .values({
        id,
        name: input.name,
        organizer: input.organizer,
        division: input.division || 'Dhaka',
        district: input.division || 'Dhaka',
        upazila: 'Central',
        address: input.address || 'Main Camp Venue',
        phone: '+880 1234-567890',
        email: 'campaigns@animedplus.com',
        startDate: input.startDate || todayISO(),
        endDate: input.endDate || todayISO(),
        startTime: '9:00 AM',
        endTime: '5:00 PM',
        status: input.status || 'upcoming',
        campaignType: input.type || 'free',
        vaccinesJson: JSON.stringify(input.vaccines.length > 0 ? input.vaccines : ['Rabies Vaccine']),
        targetPets: input.targetPets || 'All Pets',
        description: input.description || 'Community veterinary vaccination drive.',
        imagesJson: '["https://images.unsplash.com/photo-1629909613654-28e377c37b09?w=400&h=300&fit=crop"]',
      })
      .returning();
    return inserted[0];
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminDeleteCampaign(id: string): Promise<boolean> {
  try {
    const deleted = await db.delete(campaigns).where(eq(campaigns.id, id)).returning({ id: campaigns.id });
    return Boolean(deleted[0]);
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminSetClinicActive(id: string, isActive: boolean) {
  try {
    const updated = await db
      .update(clinics)
      .set({ isActive: isActive ? 1 : 0 })
      .where(eq(clinics.id, id))
      .returning({ id: clinics.id, isActive: clinics.isActive });
    return updated[0] ? { id: updated[0].id, isActive: updated[0].isActive === 1 } : null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminSetDoctorActive(id: string, isActive: boolean) {
  try {
    const updated = await db
      .update(doctors)
      .set({ isActive: isActive ? 1 : 0 })
      .where(eq(doctors.id, id))
      .returning({ id: doctors.id, isActive: doctors.isActive });
    return updated[0] ? { id: updated[0].id, isActive: updated[0].isActive === 1 } : null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminSetCampaignActive(id: string, isActive: boolean) {
  try {
    const updated = await db
      .update(campaigns)
      .set({ isActive: isActive ? 1 : 0 })
      .where(eq(campaigns.id, id))
      .returning({ id: campaigns.id, isActive: campaigns.isActive });
    return updated[0] ? { id: updated[0].id, isActive: updated[0].isActive === 1 } : null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminUpdateAppointmentStatus(id: string, status: string) {
  try {
    const updated = await db
      .update(appointments)
      .set({ status })
      .where(eq(appointments.id, id))
      .returning();
    return updated[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function createSupportTicketRecord(ownerId: string, reason: string, message: string) {
  try {
    const id = 'SUP-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const inserted = await db
      .insert(supportTickets)
      .values({
        id,
        ownerId,
        reason,
        message,
        status: 'open',
      })
      .returning();
    return inserted[0];
  } catch (error) {
    wrapDbError(error);
  }
}

export interface SiteSettingSectionItem {
  title: string;
  body: string;
}

export interface SiteSettingFeatureItem {
  title: string;
  desc: string;
}

export interface SiteSettingsPayload {
  appName: string;
  appSubtitle: string;
  appLogo: string | null;
  aboutTitle: string;
  aboutSubtitle: string;
  aboutMission: string;
  aboutFeatures: SiteSettingFeatureItem[];
  aboutStandardsTitle: string;
  aboutStandardsText: string;
  privacySubtitle: string;
  privacySections: SiteSettingSectionItem[];
  termsSubtitle: string;
  termsSections: SiteSettingSectionItem[];
  contactEmail: string;
  contactWhatsapp: string;
  contactFacebook: string;
  contactPhone: string;
  contactAddress: string;
  pdfRegistryLabel: string;
  allowRegistration: boolean;
}

export const DEFAULT_SITE_SETTINGS: SiteSettingsPayload = {
  appName: 'AniMed+',
  appSubtitle: 'Keep your pet protected',
  appLogo: null,
  aboutTitle: 'About AniMed+',
  aboutSubtitle: 'Smart companion pet vaccination management and veterinary discovery.',
  aboutMission:
    'AniMed+ helps pet owners stay ahead of every immunization milestone without guesswork. From birth-date age eligibility checks to multi-dose booster reminders and verifiable digital health passes, we keep all essential vaccination records organized in one trusted place.',
  aboutFeatures: [
    {
      title: 'Smart Dose & Age Eligibility',
      desc: 'Automatically checks which vaccines your pet can receive based on age and previous doses.',
    },
    {
      title: 'Timely Booster & Expiry Alerts',
      desc: 'Highlights upcoming, overdue, and expired immunizations so pets remain protected year-round.',
    },
    {
      title: 'QR-Verified Vaccine Cards & PDF',
      desc: 'Share clean, printable immunization certificates and instant QR verification links with vets or boarding facilities.',
    },
    {
      title: 'Veterinary Directory & Campaigns',
      desc: 'Discover verified doctors, nearby clinics, and community vaccination drives with transparent reviews.',
    },
  ],
  aboutStandardsTitle: 'Built With Pet Care Standards',
  aboutStandardsText:
    'Whether you care for a single puppy or multiple pets, AniMed+ makes preventive healthcare clear, accessible, and easy to coordinate with your veterinarian.',
  privacySubtitle: 'How AniMed+ collects, uses, and safeguards your account and pet records.',
  privacySections: [
    {
      title: '1. Information We Collect',
      body: 'We store your owner profile details (name, email, phone, location), pet and immunization records (species, breeds, birth dates, vaccine manufacturers, doses, clinics), and community activity such as reviews, appointments, and support inquiries.',
    },
    {
      title: '2. Sharing & QR Verification',
      body: 'Your vaccination records remain private to your account unless you intentionally generate and share a QR verification link or PDF vaccine card with a clinic, veterinarian, or caregiver.',
    },
    {
      title: '3. Data Protection & Retention',
      body: 'All account passwords are securely hashed and sessions are protected with authenticated tokens. We never sell your personal or pet data to third-party advertisers.',
    },
    {
      title: '4. Your Controls & Deletion',
      body: 'You can update your profile, edit or remove reviews, delete individual pets, or permanently delete your entire account from Settings at any time. Deleting your account removes your personal profile, pets, and vaccination history.',
    },
  ],
  termsSubtitle: 'Important rules and responsibilities when using AniMed+.',
  termsSections: [
    {
      title: '1. Veterinary Care Disclaimer',
      body: 'AniMed+ is a digital vaccination record-keeping and reminder assistant. It does not replace professional veterinary examination, diagnosis, or clinical judgment. Always consult a licensed veterinarian before administering any vaccine or treatment.',
    },
    {
      title: '2. Accurate Records & Account Use',
      body: 'Pet owners are responsible for entering accurate pet birth dates, dose dates, batch numbers, and clinic information, as well as keeping login credentials confidential.',
    },
    {
      title: '3. Appointments, Campaigns & Reviews',
      body: 'Appointment requests and campaign registrations are coordinated with participating veterinary clinics and organizers. Reviews should reflect genuine experiences and remain respectful, accurate, and free of spam or abusive content.',
    },
    {
      title: '4. Service Updates',
      body: 'We continuously improve AniMed+ features, vaccine catalog standards, and security protections. Continued use of the app constitutes acceptance of updated terms.',
    },
  ],
  contactEmail: 'support@animedplus.com',
  contactWhatsapp: '+880 1700-000000',
  contactFacebook: 'https://facebook.com/animedplus',
  contactPhone: '+880 1700-000000',
  contactAddress: 'Dhaka, Bangladesh',
  pdfRegistryLabel: 'Official Digital Veterinary Immunization Registry',
  allowRegistration: true,
};

function parseSiteSettingArray<T>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as T[];
  } catch {
    // ignore malformed json
  }
  return fallback;
}

function mapSiteSettingsRow(row: typeof siteSettings.$inferSelect): SiteSettingsPayload {
  return {
    appName: row.appName || DEFAULT_SITE_SETTINGS.appName,
    appSubtitle: row.appSubtitle || DEFAULT_SITE_SETTINGS.appSubtitle,
    appLogo: row.appLogo || null,
    aboutTitle: row.aboutTitle || DEFAULT_SITE_SETTINGS.aboutTitle,
    aboutSubtitle: row.aboutSubtitle || DEFAULT_SITE_SETTINGS.aboutSubtitle,
    aboutMission: row.aboutMission || DEFAULT_SITE_SETTINGS.aboutMission,
    aboutFeatures: parseSiteSettingArray<SiteSettingFeatureItem>(
      row.aboutFeaturesJson,
      DEFAULT_SITE_SETTINGS.aboutFeatures
    ),
    aboutStandardsTitle: row.aboutStandardsTitle || DEFAULT_SITE_SETTINGS.aboutStandardsTitle,
    aboutStandardsText: row.aboutStandardsText || DEFAULT_SITE_SETTINGS.aboutStandardsText,
    privacySubtitle: row.privacySubtitle || DEFAULT_SITE_SETTINGS.privacySubtitle,
    privacySections: parseSiteSettingArray<SiteSettingSectionItem>(
      row.privacySectionsJson,
      DEFAULT_SITE_SETTINGS.privacySections
    ),
    termsSubtitle: row.termsSubtitle || DEFAULT_SITE_SETTINGS.termsSubtitle,
    termsSections: parseSiteSettingArray<SiteSettingSectionItem>(
      row.termsSectionsJson,
      DEFAULT_SITE_SETTINGS.termsSections
    ),
    contactEmail: row.contactEmail || DEFAULT_SITE_SETTINGS.contactEmail,
    contactWhatsapp: row.contactWhatsapp || DEFAULT_SITE_SETTINGS.contactWhatsapp,
    contactFacebook: row.contactFacebook || DEFAULT_SITE_SETTINGS.contactFacebook,
    contactPhone: row.contactPhone || DEFAULT_SITE_SETTINGS.contactPhone,
    contactAddress: row.contactAddress || DEFAULT_SITE_SETTINGS.contactAddress,
    pdfRegistryLabel: row.pdfRegistryLabel || DEFAULT_SITE_SETTINGS.pdfRegistryLabel,
    allowRegistration: row.allowRegistration !== 0,
  };
}

let seedSiteSettingsPromise: Promise<void> | null = null;
export async function ensureSiteSettingsSeeded(): Promise<void> {
  if (seedSiteSettingsPromise) return seedSiteSettingsPromise;
  seedSiteSettingsPromise = (async () => {
    try {
      const existing = await db.select({ id: siteSettings.id }).from(siteSettings).where(eq(siteSettings.id, 'default')).limit(1);
      if (existing[0]) return;
      await db
        .insert(siteSettings)
        .values({
          id: 'default',
          appName: DEFAULT_SITE_SETTINGS.appName,
          appSubtitle: DEFAULT_SITE_SETTINGS.appSubtitle,
          appLogo: DEFAULT_SITE_SETTINGS.appLogo,
          aboutTitle: DEFAULT_SITE_SETTINGS.aboutTitle,
          aboutSubtitle: DEFAULT_SITE_SETTINGS.aboutSubtitle,
          aboutMission: DEFAULT_SITE_SETTINGS.aboutMission,
          aboutFeaturesJson: JSON.stringify(DEFAULT_SITE_SETTINGS.aboutFeatures),
          aboutStandardsTitle: DEFAULT_SITE_SETTINGS.aboutStandardsTitle,
          aboutStandardsText: DEFAULT_SITE_SETTINGS.aboutStandardsText,
          privacySubtitle: DEFAULT_SITE_SETTINGS.privacySubtitle,
          privacySectionsJson: JSON.stringify(DEFAULT_SITE_SETTINGS.privacySections),
          termsSubtitle: DEFAULT_SITE_SETTINGS.termsSubtitle,
          termsSectionsJson: JSON.stringify(DEFAULT_SITE_SETTINGS.termsSections),
          contactEmail: DEFAULT_SITE_SETTINGS.contactEmail,
          contactWhatsapp: DEFAULT_SITE_SETTINGS.contactWhatsapp,
          contactFacebook: DEFAULT_SITE_SETTINGS.contactFacebook,
          contactPhone: DEFAULT_SITE_SETTINGS.contactPhone,
          contactAddress: DEFAULT_SITE_SETTINGS.contactAddress,
          pdfRegistryLabel: DEFAULT_SITE_SETTINGS.pdfRegistryLabel,
          allowRegistration: DEFAULT_SITE_SETTINGS.allowRegistration ? 1 : 0,
        })
        .onConflictDoNothing();
    } catch (error) {
      wrapDbError(error);
    } finally {
      seedSiteSettingsPromise = null;
    }
  })();
  return seedSiteSettingsPromise;
}

export async function getSiteSettings(): Promise<SiteSettingsPayload> {
  try {
    await ensureSiteSettingsSeeded();
    const rows = await db.select().from(siteSettings).where(eq(siteSettings.id, 'default')).limit(1);
    if (!rows[0]) return { ...DEFAULT_SITE_SETTINGS };
    return mapSiteSettingsRow(rows[0]);
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminUpdateSiteSettings(
  patch: Partial<SiteSettingsPayload>
): Promise<SiteSettingsPayload> {
  try {
    await ensureSiteSettingsSeeded();
    const current = await getSiteSettings();
    const next: SiteSettingsPayload = {
      appName: typeof patch.appName === 'string' && patch.appName.trim() ? patch.appName.trim() : current.appName,
      appSubtitle:
        typeof patch.appSubtitle === 'string' && patch.appSubtitle.trim()
          ? patch.appSubtitle.trim()
          : current.appSubtitle,
      appLogo: patch.appLogo !== undefined ? patch.appLogo : current.appLogo,
      aboutTitle:
        typeof patch.aboutTitle === 'string' && patch.aboutTitle.trim() ? patch.aboutTitle.trim() : current.aboutTitle,
      aboutSubtitle:
        typeof patch.aboutSubtitle === 'string' && patch.aboutSubtitle.trim()
          ? patch.aboutSubtitle.trim()
          : current.aboutSubtitle,
      aboutMission:
        typeof patch.aboutMission === 'string' && patch.aboutMission.trim()
          ? patch.aboutMission.trim()
          : current.aboutMission,
      aboutFeatures:
        Array.isArray(patch.aboutFeatures) && patch.aboutFeatures.length > 0
          ? patch.aboutFeatures
              .map((f) => ({ title: String(f.title || '').trim(), desc: String(f.desc || '').trim() }))
              .filter((f) => f.title || f.desc)
          : current.aboutFeatures,
      aboutStandardsTitle:
        typeof patch.aboutStandardsTitle === 'string' && patch.aboutStandardsTitle.trim()
          ? patch.aboutStandardsTitle.trim()
          : current.aboutStandardsTitle,
      aboutStandardsText:
        typeof patch.aboutStandardsText === 'string' && patch.aboutStandardsText.trim()
          ? patch.aboutStandardsText.trim()
          : current.aboutStandardsText,
      privacySubtitle:
        typeof patch.privacySubtitle === 'string' && patch.privacySubtitle.trim()
          ? patch.privacySubtitle.trim()
          : current.privacySubtitle,
      privacySections:
        Array.isArray(patch.privacySections) && patch.privacySections.length > 0
          ? patch.privacySections
              .map((s) => ({ title: String(s.title || '').trim(), body: String(s.body || '').trim() }))
              .filter((s) => s.title || s.body)
          : current.privacySections,
      termsSubtitle:
        typeof patch.termsSubtitle === 'string' && patch.termsSubtitle.trim()
          ? patch.termsSubtitle.trim()
          : current.termsSubtitle,
      termsSections:
        Array.isArray(patch.termsSections) && patch.termsSections.length > 0
          ? patch.termsSections
              .map((s) => ({ title: String(s.title || '').trim(), body: String(s.body || '').trim() }))
              .filter((s) => s.title || s.body)
          : current.termsSections,
      contactEmail:
        typeof patch.contactEmail === 'string' && patch.contactEmail.trim()
          ? patch.contactEmail.trim()
          : current.contactEmail,
      contactWhatsapp:
        typeof patch.contactWhatsapp === 'string' && patch.contactWhatsapp.trim()
          ? patch.contactWhatsapp.trim()
          : current.contactWhatsapp,
      contactFacebook:
        typeof patch.contactFacebook === 'string' && patch.contactFacebook.trim()
          ? patch.contactFacebook.trim()
          : current.contactFacebook,
      contactPhone:
        typeof patch.contactPhone === 'string' && patch.contactPhone.trim()
          ? patch.contactPhone.trim()
          : current.contactPhone,
      contactAddress:
        typeof patch.contactAddress === 'string' && patch.contactAddress.trim()
          ? patch.contactAddress.trim()
          : current.contactAddress,
      pdfRegistryLabel:
        typeof patch.pdfRegistryLabel === 'string' && patch.pdfRegistryLabel.trim()
          ? patch.pdfRegistryLabel.trim()
          : current.pdfRegistryLabel,
      allowRegistration:
        typeof patch.allowRegistration === 'boolean' ? patch.allowRegistration : current.allowRegistration,
    };

    const updated = await db
      .update(siteSettings)
      .set({
        appName: next.appName,
        appSubtitle: next.appSubtitle,
        appLogo: next.appLogo,
        aboutTitle: next.aboutTitle,
        aboutSubtitle: next.aboutSubtitle,
        aboutMission: next.aboutMission,
        aboutFeaturesJson: JSON.stringify(next.aboutFeatures),
        aboutStandardsTitle: next.aboutStandardsTitle,
        aboutStandardsText: next.aboutStandardsText,
        privacySubtitle: next.privacySubtitle,
        privacySectionsJson: JSON.stringify(next.privacySections),
        termsSubtitle: next.termsSubtitle,
        termsSectionsJson: JSON.stringify(next.termsSections),
        contactEmail: next.contactEmail,
        contactWhatsapp: next.contactWhatsapp,
        contactFacebook: next.contactFacebook,
        contactPhone: next.contactPhone,
        contactAddress: next.contactAddress,
        pdfRegistryLabel: next.pdfRegistryLabel,
        allowRegistration: next.allowRegistration ? 1 : 0,
        updatedAt: new Date(),
      })
      .where(eq(siteSettings.id, 'default'))
      .returning();

    return updated[0] ? mapSiteSettingsRow(updated[0]) : next;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminResetSiteSettings(): Promise<SiteSettingsPayload> {
  try {
    await ensureSiteSettingsSeeded();
    const updated = await db
      .update(siteSettings)
      .set({
        appName: DEFAULT_SITE_SETTINGS.appName,
        appSubtitle: DEFAULT_SITE_SETTINGS.appSubtitle,
        appLogo: DEFAULT_SITE_SETTINGS.appLogo,
        aboutTitle: DEFAULT_SITE_SETTINGS.aboutTitle,
        aboutSubtitle: DEFAULT_SITE_SETTINGS.aboutSubtitle,
        aboutMission: DEFAULT_SITE_SETTINGS.aboutMission,
        aboutFeaturesJson: JSON.stringify(DEFAULT_SITE_SETTINGS.aboutFeatures),
        aboutStandardsTitle: DEFAULT_SITE_SETTINGS.aboutStandardsTitle,
        aboutStandardsText: DEFAULT_SITE_SETTINGS.aboutStandardsText,
        privacySubtitle: DEFAULT_SITE_SETTINGS.privacySubtitle,
        privacySectionsJson: JSON.stringify(DEFAULT_SITE_SETTINGS.privacySections),
        termsSubtitle: DEFAULT_SITE_SETTINGS.termsSubtitle,
        termsSectionsJson: JSON.stringify(DEFAULT_SITE_SETTINGS.termsSections),
        contactEmail: DEFAULT_SITE_SETTINGS.contactEmail,
        contactWhatsapp: DEFAULT_SITE_SETTINGS.contactWhatsapp,
        contactFacebook: DEFAULT_SITE_SETTINGS.contactFacebook,
        contactPhone: DEFAULT_SITE_SETTINGS.contactPhone,
        contactAddress: DEFAULT_SITE_SETTINGS.contactAddress,
        pdfRegistryLabel: DEFAULT_SITE_SETTINGS.pdfRegistryLabel,
        allowRegistration: DEFAULT_SITE_SETTINGS.allowRegistration ? 1 : 0,
        updatedAt: new Date(),
      })
      .where(eq(siteSettings.id, 'default'))
      .returning();
    return updated[0] ? mapSiteSettingsRow(updated[0]) : { ...DEFAULT_SITE_SETTINGS };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminUpdateProfileAndPassword(
  adminId: string,
  input: {
    name: string;
    email: string;
    currentPassword?: string;
    newPassword?: string;
  }
): Promise<{
  admin?: { id: string; name: string; email: string; role: string };
  conflict?: boolean;
  wrongPassword?: boolean;
}> {
  try {
    const existingRows = await db.select().from(admins).where(eq(admins.id, adminId)).limit(1);
    const admin = existingRows[0];
    if (!admin) return {};

    const cleanEmail = input.email.trim().toLowerCase();
    const dupRows = await db
      .select({ id: admins.id })
      .from(admins)
      .where(sql`lower(${admins.email}) = ${cleanEmail}`)
      .limit(1);
    if (dupRows[0] && dupRows[0].id !== adminId) {
      return { conflict: true };
    }

    let nextHash = admin.passwordHash;
    if (input.newPassword) {
      if (!input.currentPassword || !verifyPassword(input.currentPassword, admin.passwordHash)) {
        return { wrongPassword: true };
      }
      nextHash = hashPassword(input.newPassword);
    }

    const updated = await db
      .update(admins)
      .set({
        name: input.name.trim(),
        email: cleanEmail,
        passwordHash: nextHash,
      })
      .where(eq(admins.id, adminId))
      .returning({
        id: admins.id,
        name: admins.name,
        email: admins.email,
        role: admins.role,
      });

    return { admin: updated[0] };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function adminUpdateSupportTicketStatus(id: string, status: string) {
  try {
    const updated = await db
      .update(supportTickets)
      .set({ status })
      .where(eq(supportTickets.id, id))
      .returning();
    return updated[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

// ==================== DOCTOR PORTAL QUERIES ====================

export const DEFAULT_DEV_DOCTOR = {
  id: 'DOC-001',
  name: 'Dr. Sarah Rahman',
  email: 'dr.sarah@petcarebd.com',
  password: 'Doctor@1234',
};

let doctorsAuthSeeded = false;
export async function ensureDoctorsAuthSeeded(): Promise<void> {
  if (doctorsAuthSeeded) return;
  try {
    await ensureCatalogSeeded();
    const rows = await db
      .select({
        id: doctors.id,
        email: doctors.email,
        passwordHash: doctors.passwordHash,
      })
      .from(doctors);

    const needsBackfill = rows.filter((r) => r.email && (!r.passwordHash || !r.passwordHash.trim()));
    if (needsBackfill.length > 0) {
      const defaultHash = hashPassword(DEFAULT_DEV_DOCTOR.password);
      for (const row of needsBackfill) {
        await db.update(doctors).set({ passwordHash: defaultHash }).where(eq(doctors.id, row.id));
      }
    }
    doctorsAuthSeeded = true;
  } catch (error) {
    wrapDbError(error, 'Failed to initialize doctor authentication.');
  }
}

export interface ActiveDoctorSession {
  sessionId: string;
  doctorId: string;
  clinicId: string;
  clinicName: string;
  name: string;
  email: string;
  specialty: string;
  degree: string;
  status: string;
  avatar: string | null;
  isActive: boolean;
}

export async function findDoctorByEmailCaseInsensitive(email: string) {
  try {
    await ensureDoctorsAuthSeeded();
    const rows = await db
      .select({
        id: doctors.id,
        clinicId: doctors.clinicId,
        clinicName: clinics.name,
        clinicIsActive: clinics.isActive,
        name: doctors.name,
        avatar: doctors.avatar,
        specialty: doctors.specialty,
        degree: doctors.degree,
        university: doctors.university,
        experience: doctors.experience,
        rating: doctors.rating,
        totalReviews: doctors.totalReviews,
        status: doctors.status,
        isActive: doctors.isActive,
        whatsapp: doctors.whatsapp,
        facebook: doctors.facebook,
        email: doctors.email,
        passwordHash: doctors.passwordHash,
        about: doctors.about,
      })
      .from(doctors)
      .leftJoin(clinics, eq(clinics.id, doctors.clinicId))
      .where(sql`LOWER(${doctors.email}) = LOWER(${email})`)
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function createDoctorSession(
  doctorId: string,
  ipAddress: string | null,
  userAgent: string
): Promise<ActiveDoctorSession> {
  try {
    const sid = 'doc_' + crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    await db.insert(doctorSessions).values({
      sessionId: sid,
      doctorId,
      ipAddress,
      userAgent: userAgent.slice(0, 250),
      expiresAt,
    });

    const rows = await db
      .select({
        doctorId: doctors.id,
        clinicId: doctors.clinicId,
        clinicName: clinics.name,
        name: doctors.name,
        email: doctors.email,
        specialty: doctors.specialty,
        degree: doctors.degree,
        status: doctors.status,
        avatar: doctors.avatar,
        isActive: doctors.isActive,
      })
      .from(doctors)
      .leftJoin(clinics, eq(clinics.id, doctors.clinicId))
      .where(eq(doctors.id, doctorId))
      .limit(1);

    const doc = rows[0];
    if (!doc) throw new Error('Doctor account not found');

    return {
      sessionId: sid,
      doctorId: doc.doctorId,
      clinicId: doc.clinicId,
      clinicName: doc.clinicName || '',
      name: doc.name,
      email: doc.email || '',
      specialty: doc.specialty,
      degree: doc.degree,
      status: doc.status,
      avatar: doc.avatar,
      isActive: doc.isActive !== 0,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function findActiveDoctorSession(sid: string): Promise<ActiveDoctorSession | null> {
  try {
    await ensureDoctorsAuthSeeded();
    const nowIso = new Date().toISOString();
    const rows = await db
      .select({
        sessionId: doctorSessions.sessionId,
        doctorId: doctorSessions.doctorId,
        expiresAt: doctorSessions.expiresAt,
        clinicId: doctors.clinicId,
        clinicName: clinics.name,
        clinicIsActive: clinics.isActive,
        name: doctors.name,
        email: doctors.email,
        specialty: doctors.specialty,
        degree: doctors.degree,
        status: doctors.status,
        avatar: doctors.avatar,
        isActive: doctors.isActive,
      })
      .from(doctorSessions)
      .innerJoin(doctors, eq(doctors.id, doctorSessions.doctorId))
      .leftJoin(clinics, eq(clinics.id, doctors.clinicId))
      .where(eq(doctorSessions.sessionId, sid))
      .limit(1);

    const row = rows[0];
    if (!row || row.expiresAt <= nowIso || row.isActive === 0 || row.clinicIsActive === 0) return null;

    const nextExp = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    await db.update(doctorSessions).set({ expiresAt: nextExp }).where(eq(doctorSessions.sessionId, row.sessionId));

    return {
      sessionId: row.sessionId,
      doctorId: row.doctorId,
      clinicId: row.clinicId,
      clinicName: row.clinicName || '',
      name: row.name,
      email: row.email || '',
      specialty: row.specialty,
      degree: row.degree,
      status: row.status,
      avatar: row.avatar,
      isActive: row.isActive !== 0,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function deleteDoctorSessionById(sid: string): Promise<void> {
  try {
    await db.delete(doctorSessions).where(eq(doctorSessions.sessionId, sid));
  } catch (error) {
    wrapDbError(error);
  }
}

export async function getActiveClinicsForDoctorAuth() {
  try {
    await ensureCatalogSeeded();
    return db
      .select({
        id: clinics.id,
        name: clinics.name,
        address: clinics.address,
        division: clinics.division,
      })
      .from(clinics)
      .where(eq(clinics.isActive, 1))
      .orderBy(asc(clinics.name));
  } catch (error) {
    wrapDbError(error);
  }
}

export async function registerDoctorAccount(input: {
  name: string;
  email: string;
  password: string;
  clinicId: string;
  specialty: string;
  degree: string;
  university?: string;
  experience?: string;
  whatsapp?: string;
}) {
  try {
    await ensureDoctorsAuthSeeded();
    const cleanEmail = input.email.trim();
    const existing = await findDoctorByEmailCaseInsensitive(cleanEmail);
    if (existing) return null;

    const clinicRows = await db
      .select({ id: clinics.id, isActive: clinics.isActive })
      .from(clinics)
      .where(eq(clinics.id, input.clinicId))
      .limit(1);
    if (!clinicRows[0] || clinicRows[0].isActive === 0) {
      throw new DomainValidationError('Selected veterinary clinic is not available.');
    }

    const id = 'DOC-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const inserted = await db
      .insert(doctors)
      .values({
        id,
        clinicId: input.clinicId,
        name: input.name.trim(),
        avatar: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop',
        specialty: input.specialty.trim() || 'General Veterinarian',
        degree: input.degree.trim() || 'DVM',
        university: (input.university || '').trim() || 'Bangladesh Agricultural University',
        experience: (input.experience || '').trim() || '2 years',
        rating: 5.0,
        totalReviews: 0,
        status: 'available',
        isActive: 1,
        whatsapp: (input.whatsapp || '').trim(),
        facebook: '',
        email: cleanEmail,
        passwordHash: hashPassword(input.password),
        about: `${input.specialty.trim() || 'Veterinary Practitioner'} providing preventive immunization and clinical care.`,
      })
      .returning();

    return inserted[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function getDoctorDashboardBootstrap(doctorId: string) {
  try {
    await ensureDoctorsAuthSeeded();
    await ensureSiteSettingsSeeded();

    const docRows = await db
      .select({
        id: doctors.id,
        clinicId: doctors.clinicId,
        clinicName: clinics.name,
        clinicAddress: clinics.address,
        clinicPhone: clinics.phone,
        name: doctors.name,
        avatar: doctors.avatar,
        specialty: doctors.specialty,
        degree: doctors.degree,
        university: doctors.university,
        experience: doctors.experience,
        rating: doctors.rating,
        totalReviews: doctors.totalReviews,
        status: doctors.status,
        isActive: doctors.isActive,
        whatsapp: doctors.whatsapp,
        facebook: doctors.facebook,
        email: doctors.email,
        about: doctors.about,
      })
      .from(doctors)
      .leftJoin(clinics, eq(clinics.id, doctors.clinicId))
      .where(eq(doctors.id, doctorId))
      .limit(1);

    const doc = docRows[0];
    if (!doc) return null;

    const [activeClinics, aptRows, reviewRows, vaccineRows, mfgRows, currentSiteSettings] = await Promise.all([
      getActiveClinicsForDoctorAuth(),
      db
        .select()
        .from(appointments)
        .where(and(eq(appointments.targetType, 'doctor'), eq(appointments.targetId, doctorId)))
        .orderBy(desc(appointments.createdAt)),
      db
        .select()
        .from(doctorReviews)
        .where(eq(doctorReviews.doctorId, doctorId))
        .orderBy(desc(doctorReviews.reviewDate), desc(doctorReviews.id)),
      db.select().from(vaccines).orderBy(asc(vaccines.name)),
      db.select().from(vaccineManufacturers).orderBy(asc(vaccineManufacturers.name)),
      getSiteSettings(),
    ]);

    const ownerIds = Array.from(new Set(aptRows.map((a) => a.ownerId)));
    const ownerRows =
      ownerIds.length > 0
        ? await db
            .select({
              id: owners.id,
              name: owners.name,
              email: owners.email,
              phone: owners.phone,
              location: owners.location,
              avatar: owners.avatar,
            })
            .from(owners)
            .where(inArray(owners.id, ownerIds))
        : [];
    const ownerMap = new Map(ownerRows.map((o) => [o.id, o]));

    const petRows =
      ownerIds.length > 0
        ? await db.select().from(pets).where(inArray(pets.ownerId, ownerIds)).orderBy(asc(pets.name))
        : [];

    const petIds = petRows.map((p) => p.id);
    const histRows =
      petIds.length > 0
        ? await db
            .select()
            .from(vaccineHistory)
            .where(inArray(vaccineHistory.petId, petIds))
            .orderBy(desc(vaccineHistory.createdAt))
        : [];

    const histIds = histRows.map((h) => h.id);
    const doseRows =
      histIds.length > 0
        ? await db
            .select()
            .from(vaccineDoses)
            .where(inArray(vaccineDoses.historyId, histIds))
            .orderBy(asc(vaccineDoses.doseNum))
        : [];

    const dosesByHistory = new Map<string, typeof doseRows>();
    for (const d of doseRows) {
      if (!dosesByHistory.has(d.historyId)) dosesByHistory.set(d.historyId, []);
      dosesByHistory.get(d.historyId)!.push(d);
    }

    const histByPet = new Map<
      string,
      Array<{
        id: string;
        vaccineId: string;
        vaccineName: string;
        manufacturerName: string;
        clinicName: string;
        givenDate: string | null;
        expiryDate: string | null;
        nextDoseDate: string | null;
        status: string;
        doseNumber: number;
        totalDoses: number;
        validityPeriod: string;
        doses: Array<{
          doseNum: number;
          dueDate: string | null;
          givenDate: string | null;
          status: string;
          batchNo: string | null;
          lotNo: string | null;
          clinicName: string | null;
          vetName: string | null;
        }>;
      }>
    >();

    for (const h of histRows) {
      if (!histByPet.has(h.petId)) histByPet.set(h.petId, []);
      histByPet.get(h.petId)!.push({
        id: h.id,
        vaccineId: h.vaccineId,
        vaccineName: h.vaccineName,
        manufacturerName: h.manufacturerName,
        clinicName: h.clinicName,
        givenDate: h.givenDate,
        expiryDate: h.expiryDate,
        nextDoseDate: h.nextDoseDate,
        status: h.status,
        doseNumber: h.doseNumber,
        totalDoses: h.totalDoses,
        validityPeriod: h.validityPeriod,
        doses: (dosesByHistory.get(h.id) || []).map((d) => ({
          doseNum: d.doseNum,
          dueDate: d.dueDate,
          givenDate: d.givenDate,
          status: d.status,
          batchNo: d.batchNo,
          lotNo: d.lotNo,
          clinicName: d.clinicName,
          vetName: d.vetName,
        })),
      });
    }

    const petsByOwner = new Map<string, Array<{
      id: string;
      ownerId: string;
      name: string;
      species: string;
      breed: string;
      gender: string;
      dateOfBirth: string;
      microchip: string;
      avatar: string;
      history: NonNullable<ReturnType<typeof histByPet.get>>;
    }>>();

    for (const p of petRows) {
      if (!petsByOwner.has(p.ownerId)) petsByOwner.set(p.ownerId, []);
      petsByOwner.get(p.ownerId)!.push({
        id: p.id,
        ownerId: p.ownerId,
        name: p.name,
        species: p.species,
        breed: p.breed,
        gender: p.gender,
        dateOfBirth: p.dateOfBirth,
        microchip: p.microchip || 'N/A',
        avatar: p.avatar || getSpeciesDefaultAvatar(p.species),
        history: histByPet.get(p.id) || [],
      });
    }

    const enrichedAppointments = aptRows.map((a) => {
      const owner = ownerMap.get(a.ownerId);
      const ownerPets = petsByOwner.get(a.ownerId) || [];
      return {
        id: a.id,
        ownerId: a.ownerId,
        ownerName: owner?.name || 'Pet Owner',
        ownerEmail: owner?.email || '',
        ownerPhone: owner?.phone || 'Not provided',
        ownerLocation: owner?.location || 'Not provided',
        ownerAvatar: normalizeOwnerAvatar(owner?.avatar),
        status: a.status,
        date: a.appointmentDate,
        pets: ownerPets,
      };
    });

    const mfgMap: Record<
      string,
      Array<{
        id: string;
        name: string;
        tradeName: string;
        code: string;
        logo: string;
        brandPhoto: string;
        minAgeDays: number;
        totalDoses: number;
        intervalDays: number;
        doseIntervals: number[];
        validityPeriod: string;
      }>
    > = {};
    for (const m of mfgRows) {
      if (!mfgMap[m.vaccineId]) mfgMap[m.vaccineId] = [];
      mfgMap[m.vaccineId].push({
        id: m.id,
        name: m.name,
        tradeName: m.tradeName || m.name,
        code: m.code,
        logo: m.logo || '',
        brandPhoto: m.brandPhoto || '',
        minAgeDays: m.minAgeDays,
        totalDoses: m.totalDoses,
        intervalDays: m.intervalDays,
        doseIntervals: parseVaccineDoseIntervals(m),
        validityPeriod: m.validityPeriod,
      });
    }

    const upcomingCount = enrichedAppointments.filter(
      (a) => a.status === 'accepted' || a.status === 'pending'
    ).length;
    const completedCount = enrichedAppointments.filter((a) => a.status === 'completed').length;
    const cancelledCount = enrichedAppointments.filter((a) => a.status === 'cancelled').length;

    return {
      doctor: {
        id: doc.id,
        clinicId: doc.clinicId,
        clinicName: doc.clinicName || '',
        clinicAddress: doc.clinicAddress || '',
        clinicPhone: doc.clinicPhone || '',
        name: doc.name,
        avatar: doc.avatar || 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop',
        specialty: doc.specialty,
        degree: doc.degree,
        university: doc.university,
        experience: doc.experience,
        rating: Number(doc.rating || 0),
        totalReviews: Number(doc.totalReviews || reviewRows.length),
        status: doc.status,
        isActive: doc.isActive !== 0,
        whatsapp: doc.whatsapp || '',
        facebook: doc.facebook || '',
        email: doc.email || '',
        about: doc.about || '',
      },
      metrics: {
        totalAppointments: enrichedAppointments.length,
        upcomingCount,
        completedCount,
        cancelledCount,
        uniqueOwnersCount: ownerRows.length,
        uniquePetsCount: petRows.length,
        totalReviews: reviewRows.length,
        avgRating: Number(doc.rating || 0),
      },
      appointments: enrichedAppointments,
      reviews: reviewRows.map((r) => ({
        id: r.id,
        name: r.reviewerName,
        avatar:
          r.reviewerAvatar ||
          'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=80&h=80&fit=crop&crop=face',
        date: r.reviewDate,
        rating: r.rating,
        text: r.reviewText,
      })),
      vaccines: vaccines
        ? vaccineRows.map((v) => ({
            id: v.id,
            name: v.name,
            targetSpecies: parseTargetSpecies(v.targetSpeciesJson),
            minAgeDays: v.minAgeDays,
            totalDoses: v.totalDoses,
            intervalDays: v.intervalDays,
            doseIntervals: parseVaccineDoseIntervals(v),
            validityPeriod: v.validityPeriod,
            manufacturers: mfgMap[v.id] || [],
          }))
        : [],
      clinics: activeClinics,
      siteSettings: currentSiteSettings,
    };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function doctorUpdateAppointmentStatus(doctorId: string, appointmentId: string, status: string) {
  try {
    const updated = await db
      .update(appointments)
      .set({ status })
      .where(
        and(
          eq(appointments.id, appointmentId),
          eq(appointments.targetType, 'doctor'),
          eq(appointments.targetId, doctorId)
        )
      )
      .returning();
    return updated[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function doctorUpdateAvailabilityStatus(
  doctorId: string,
  status: 'available' | 'busy' | 'offline'
) {
  try {
    const updated = await db
      .update(doctors)
      .set({ status })
      .where(eq(doctors.id, doctorId))
      .returning({ id: doctors.id, status: doctors.status });
    return updated[0] || null;
  } catch (error) {
    wrapDbError(error);
  }
}

export async function doctorUpdateProfile(
  doctorId: string,
  input: {
    name: string;
    email: string;
    clinicId: string;
    specialty: string;
    degree: string;
    university: string;
    experience: string;
    whatsapp: string;
    facebook: string;
    about: string;
    avatar?: string | null;
  }
) {
  try {
    const cleanEmail = input.email.trim();
    const conflictRows = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(sql`LOWER(${doctors.email}) = LOWER(${cleanEmail}) AND ${doctors.id} != ${doctorId}`)
      .limit(1);
    if (conflictRows[0]) return { conflict: true };

    const clinicRows = await db
      .select({ id: clinics.id, isActive: clinics.isActive })
      .from(clinics)
      .where(eq(clinics.id, input.clinicId))
      .limit(1);
    if (!clinicRows[0] || clinicRows[0].isActive === 0) {
      return { invalidClinic: true };
    }

    const patch: Record<string, unknown> = {
      name: input.name.trim(),
      email: cleanEmail,
      clinicId: input.clinicId,
      specialty: input.specialty.trim() || 'General Veterinarian',
      degree: input.degree.trim() || 'DVM',
      university: input.university.trim(),
      experience: input.experience.trim(),
      whatsapp: input.whatsapp.trim(),
      facebook: input.facebook.trim(),
      about: input.about.trim(),
    };
    if (input.avatar !== undefined) {
      patch.avatar = input.avatar;
    }

    const updated = await db.update(doctors).set(patch).where(eq(doctors.id, doctorId)).returning();
    return { doctor: updated[0] || null };
  } catch (error) {
    wrapDbError(error);
  }
}

export async function doctorChangePassword(
  doctorId: string,
  currentPassword: string,
  newPassword: string
) {
  try {
    const rows = await db
      .select({ id: doctors.id, passwordHash: doctors.passwordHash })
      .from(doctors)
      .where(eq(doctors.id, doctorId))
      .limit(1);
    const doc = rows[0];
    if (!doc) return { notFound: true };

    if (!doc.passwordHash || !verifyPassword(currentPassword, doc.passwordHash)) {
      return { wrongPassword: true };
    }

    await db
      .update(doctors)
      .set({ passwordHash: hashPassword(newPassword) })
      .where(eq(doctors.id, doctorId));
    return { ok: true };
  } catch (error) {
    wrapDbError(error);
  }
}

export function extractShareToken(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/verify\/([A-Za-z0-9_-]+)/i);
  if (match && match[1]) return match[1];
  return trimmed;
}

export async function doctorLookupShareToken(tokenOrUrl: string) {
  const token = extractShareToken(tokenOrUrl);
  if (!token) return null;
  return lookupVerifiedShareData(token);
}

export async function doctorAdministerPatientVaccine(
  doctorId: string,
  input: {
    petId: string;
    vaccineId: string;
    manufacturerId?: string;
    manufacturerName?: string;
    date: string;
    lot?: string;
    batch?: string;
    doseIndex?: number;
    historyItemId?: string;
    shareToken?: string;
  }
) {
  try {
    const docRows = await db
      .select({
        id: doctors.id,
        name: doctors.name,
        clinicName: clinics.name,
      })
      .from(doctors)
      .leftJoin(clinics, eq(clinics.id, doctors.clinicId))
      .where(eq(doctors.id, doctorId))
      .limit(1);
    const doc = docRows[0];
    if (!doc) return { notFound: true };

    const petRows = await db.select().from(pets).where(eq(pets.id, input.petId)).limit(1);
    const pet = petRows[0];
    if (!pet) return { petNotFound: true };

    let authorized = false;
    if (input.shareToken) {
      const cleanToken = extractShareToken(input.shareToken);
      const nowIso = new Date().toISOString();
      const shareRows = await db
        .select()
        .from(vaccineShareLinks)
        .where(
          and(
            eq(vaccineShareLinks.token, cleanToken),
            eq(vaccineShareLinks.petId, pet.id),
            eq(vaccineShareLinks.isActive, 1)
          )
        )
        .limit(1);
      if (shareRows[0] && shareRows[0].expiresAt > nowIso) {
        authorized = true;
      }
    }

    if (!authorized) {
      const aptRows = await db
        .select({ id: appointments.id, status: appointments.status })
        .from(appointments)
        .where(
          and(
            eq(appointments.ownerId, pet.ownerId),
            eq(appointments.targetType, 'doctor'),
            eq(appointments.targetId, doctorId)
          )
        );
      if (aptRows.some((a) => a.status !== 'cancelled')) {
        authorized = true;
      }
    }

    if (!authorized) {
      return { forbidden: true };
    }

    const record = await administerVaccineRecord(pet.ownerId, {
      vaccineId: input.vaccineId,
      petId: pet.id,
      manufacturerId: input.manufacturerId,
      manufacturerName: input.manufacturerName,
      date: input.date,
      lot: input.lot,
      batch: input.batch,
      clinic: doc.clinicName || 'Veterinary Clinic',
      vet: doc.name,
      doseIndex: input.doseIndex,
      historyItemId: input.historyItemId,
    });

    if (!record) return { invalidRecord: true };
    return { record, ownerId: pet.ownerId };
  } catch (error) {
    wrapDbError(error);
  }
}
