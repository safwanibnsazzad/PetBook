import express, { type Request, type Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { createServer as createViteServer } from 'vite';
import { adminAuth, firebaseProjectConfig } from './src/lib/firebase-admin.ts';
import {
  DEFAULT_DEV_ADMIN,
  DEFAULT_DEV_DOCTOR,
  SESSION_TTL_MS,
  addReviewRecord,
  adminCreateCampaign,
  adminCreateClinic,
  adminCreateDoctor,
  adminCreateManufacturer,
  adminCreateUser,
  adminCreateVaccine,
  adminDeleteCampaign,
  adminDeleteClinic,
  adminDeleteDoctor,
  adminDeleteManufacturer,
  adminDeleteUser,
  adminDeleteVaccine,
  adminGetUserDetail,
  adminResetSiteSettings,
  adminSetCampaignActive,
  adminSetClinicActive,
  adminSetDoctorActive,
  adminSetUserStatus,
  adminUpdateAppointmentStatus,
  adminUpdateManufacturer,
  adminUpdateProfileAndPassword,
  adminUpdateSiteSettings,
  adminUpdateSupportTicketStatus,
  adminUpdateUser,
  adminUpdateVaccine,
  administerVaccineRecord,
  buildVaccinationSummary,
  changeOwnerPassword,
  createAdminSession,
  createAppointmentRecord,
  createDoctorSession,
  createManualOwner,
  createPetRecord,
  createSupportTicketRecord,
  createUserSession,
  deleteAdminSessionById,
  deleteDoctorSessionById,
  deleteOwnerAccount,
  deletePetRecord,
  deleteReviewRecord,
  deleteSessionById,
  deleteVaccineDoseRecord,
  deleteVaccineHistoryRecord,
  doctorAdministerPatientVaccine,
  doctorChangePassword,
  doctorLookupShareToken,
  doctorUpdateAppointmentStatus,
  doctorUpdateAvailabilityStatus,
  doctorUpdateProfile,
  ensureActiveShareToken,
  findActiveAdminSession,
  findActiveDoctorSession,
  findActiveSession,
  findAdminByEmailCaseInsensitive,
  findDoctorByEmailCaseInsensitive,
  findOwnerByEmailCaseInsensitive,
  getActiveClinicsForDoctorAuth,
  getAdminDashboardBootstrap,
  getBootstrapState,
  getDirectoryData,
  getDoctorDashboardBootstrap,
  getOrRotateShareLink,
  getPetForOwner,
  getSiteSettings,
  getSpeciesDefaultAvatar,
  incrementShareScanCount,
  joinCampaignRecord,
  lookupVerifiedShareData,
  registerDoctorAccount,
  revokeShareLinks,
  todayISO,
  updateOwnerProfile,
  updatePetRecord,
  updateReviewRecord,
  upsertGoogleOwner,
  verifyAndDeleteOwnerAccount,
  verifyPassword,
  type ActiveAdminSession,
  type ActiveDoctorSession,
  type ActiveSessionOwner,
} from './src/db/queries.ts';

const SESSION_COOKIE = 'animed_sid';
const ADMIN_SESSION_COOKIE = 'animed_admin_sid';
const DOCTOR_SESSION_COOKIE = 'animed_doctor_sid';
const CONSENT_COOKIE = 'animed_consent';
const memoryCache = new Map<string, { json: string; etag: string; expiresAt: number }>();

let cachedSecureTokenCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedSecureTokenCerts && cachedSecureTokenCerts.expiresAt > now) {
    return cachedSecureTokenCerts.certs;
  }
  const resp = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${resp.status})`);
  }
  const cacheControl = String(resp.headers.get('cache-control') || '');
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = (maxAgeMatch ? Number(maxAgeMatch[1]) : 3600) * 1000;
  const certs = (await resp.json()) as Record<string, string>;
  cachedSecureTokenCerts = { certs, expiresAt: now + Math.max(60000, ttlMs) };
  return certs;
}

async function verifyFirebaseIdTokenLocal(
  idToken: string,
  projectId: string
): Promise<{ uid: string; email: string; emailVerified: boolean; name?: string; picture?: string }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Invalid token structure');

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { alg?: string; kid?: string };
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid token signature algorithm');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (
    claims.aud !== projectId ||
    claims.iss !== expectedIss ||
    !claims.sub ||
    Number(claims.exp || 0) < nowSec - 60 ||
    Number(claims.iat || 0) > nowSec + 300
  ) {
    throw new Error('Invalid or expired Google token claims');
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing certificate');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const sigBuf = Buffer.from(parts[2], 'base64url');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid Google ID token signature');
  }

  return {
    uid: claims.sub,
    email: String(claims.email || '').trim(),
    emailVerified: Boolean(claims.email_verified),
    name: claims.name,
    picture: claims.picture,
  };
}

function getCookieOpts(req: Request, maxAgeMs: number, httpOnly: boolean) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '');
  const isHttps = req.secure || forwardedProto.includes('https');
  return {
    httpOnly,
    maxAge: maxAgeMs,
    path: '/',
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    secure: isHttps,
  };
}

function clearAuthCookie(req: Request, res: Response, name: string, httpOnly: boolean): void {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '');
  const isHttps = req.secure || forwardedProto.includes('https');
  res.clearCookie(name, {
    path: '/',
    httpOnly,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    secure: isHttps,
  });
}

async function issueSession(req: Request, res: Response, ownerId: string): Promise<ActiveSessionOwner> {
  const sess = await createUserSession(
    ownerId,
    req.ip || null,
    String(req.headers['user-agent'] || '').slice(0, 250)
  );
  invalidateCachePrefix(`bootstrap_${ownerId}`);
  clearAuthCookie(req, res, 'animed_logged_out', true);
  res.cookie(SESSION_COOKIE, sess.sessionId, getCookieOpts(req, SESSION_TTL_MS, true));
  return sess;
}

async function getActiveSession(req: Request, res: Response): Promise<ActiveSessionOwner | null> {
  const headerSid = String(req.header('x-animed-session') || req.query.sid || '').trim();
  const cookieSid = String(req.cookies?.[SESSION_COOKIE] || '').trim();

  if ((req.cookies?.animed_logged_out === '1' || req.header('x-animed-logged-out') === '1') && !headerSid) {
    return null;
  }

  let row: ActiveSessionOwner | null = null;
  if (headerSid) {
    row = await findActiveSession(headerSid);
  }
  if (!row && cookieSid && cookieSid !== headerSid && req.header('x-animed-logged-out') !== '1') {
    row = await findActiveSession(cookieSid);
  }
  if (row) {
    res.cookie(SESSION_COOKIE, row.sessionId, getCookieOpts(req, SESSION_TTL_MS, true));
  }
  return row;
}

async function issueAdminSession(req: Request, res: Response, adminId: string): Promise<ActiveAdminSession> {
  const sess = await createAdminSession(
    adminId,
    req.ip || null,
    String(req.headers['user-agent'] || '').slice(0, 250)
  );
  clearAuthCookie(req, res, 'animed_admin_logged_out', true);
  res.cookie(ADMIN_SESSION_COOKIE, sess.sessionId, getCookieOpts(req, SESSION_TTL_MS, true));
  return sess;
}

async function getActiveAdminSession(req: Request, res: Response): Promise<ActiveAdminSession | null> {
  const headerSid = String(req.header('x-animed-admin-session') || '').trim();
  const cookieSid = String(req.cookies?.[ADMIN_SESSION_COOKIE] || '').trim();
  const sid = headerSid || cookieSid;

  if ((req.cookies?.animed_admin_logged_out === '1' || req.header('x-animed-admin-logged-out') === '1') && !headerSid) {
    return null;
  }

  if (!sid) return null;
  const row = await findActiveAdminSession(sid);
  if (row) {
    res.cookie(ADMIN_SESSION_COOKIE, row.sessionId, getCookieOpts(req, SESSION_TTL_MS, true));
  }
  return row;
}

async function issueDoctorSession(req: Request, res: Response, doctorId: string): Promise<ActiveDoctorSession> {
  const sess = await createDoctorSession(
    doctorId,
    req.ip || null,
    String(req.headers['user-agent'] || '').slice(0, 250)
  );
  clearAuthCookie(req, res, 'animed_doctor_logged_out', true);
  res.cookie(DOCTOR_SESSION_COOKIE, sess.sessionId, getCookieOpts(req, SESSION_TTL_MS, true));
  return sess;
}

async function getActiveDoctorSession(req: Request, res: Response): Promise<ActiveDoctorSession | null> {
  const headerSid = String(req.header('x-animed-doctor-session') || '').trim();
  const cookieSid = String(req.cookies?.[DOCTOR_SESSION_COOKIE] || '').trim();
  const sid = headerSid || cookieSid;

  if ((req.cookies?.animed_doctor_logged_out === '1' || req.header('x-animed-doctor-logged-out') === '1') && !headerSid) {
    return null;
  }

  if (!sid) return null;
  const row = await findActiveDoctorSession(sid);
  if (row) {
    res.cookie(DOCTOR_SESSION_COOKIE, row.sessionId, getCookieOpts(req, SESSION_TTL_MS, true));
  }
  return row;
}

function parseConsentCookie(_req: Request, _owner?: ActiveSessionOwner | null) {
  return {
    decided: true,
    necessary: true,
    preferences: true,
    cache: true,
    acceptedAt: null,
  };
}

async function getCachedOrCompute(
  key: string,
  ttlSeconds: number,
  producer: () => Promise<unknown>
): Promise<{ json: string; etag: string }> {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && mem.expiresAt > now) {
    return { json: mem.json, etag: mem.etag };
  }

  const payload = await producer();
  const json = JSON.stringify(payload);
  const etag = `"${crypto.createHash('sha1').update(json).digest('hex')}"`;
  const expiresAt = now + ttlSeconds * 1000;
  memoryCache.set(key, { json, etag, expiresAt });
  return { json, etag };
}

function invalidateCachePrefix(prefix: string): void {
  for (const k of memoryCache.keys()) {
    if (k.startsWith(prefix)) memoryCache.delete(k);
  }
}

function clearAllCache(): void {
  memoryCache.clear();
}

async function sendCachedJson(
  req: Request,
  res: Response,
  key: string,
  ttlSeconds: number,
  browserMaxAge: number,
  producer: () => Promise<unknown>
) {
  const { json, etag } = await getCachedOrCompute(key, ttlSeconds, producer);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding, Cookie, X-Animed-Session, X-Animed-Logged-Out');
  if (browserMaxAge > 0) {
    res.setHeader('Cache-Control', `private, max-age=${browserMaxAge}, stale-while-revalidate=60`);
  } else {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  }
  res.setHeader('ETag', etag);

  if (browserMaxAge > 0 && req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }
  res.status(200).send(json);
}

const escapeHtml = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const computeRequestOrigin = (req: Request): string => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
};

async function streamVaccineCardPdf(
  res: Response,
  pet: {
    id: string;
    name: string;
    species: string;
    breed: string;
    gender: string;
    dateOfBirth: string;
    microchip: string;
  },
  ownerInfo: { name: string; email?: string; phone?: string },
  history: Array<{
    id: string;
    vaccineName: string;
    manufacturerName: string;
    tradeName?: string;
    mfgCode?: string;
    clinicName: string;
    givenDate: string | null;
    expiryDate: string | null;
    validityPeriod?: string | null;
    status: string;
    doseNumber: number;
    totalDoses: number;
    doses: Array<{
      doseNum: number;
      dueDate: string | null;
      givenDate: string | null;
      status: string;
      batchNo: string | null;
      lotNo?: string | null;
      clinicName?: string | null;
      vetName: string | null;
    }>;
  }>,
  verifyUrl?: string,
  options: { singleVaccineMode?: boolean; appName?: string; pdfRegistryLabel?: string } = {}
) {
  let qrPngBuffer: Buffer | null = null;
  if (verifyUrl) {
    try {
      qrPngBuffer = await QRCode.toBuffer(verifyUrl, {
        type: 'png',
        width: 240,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
    } catch {
      qrPngBuffer = null;
    }
  }

  const brandName = (options.appName || 'AniMed+').trim() || 'AniMed+';
  const brandUpper = brandName.toUpperCase();
  const registryLabel =
    (options.pdfRegistryLabel || 'Official Digital Veterinary Immunization Registry').trim() ||
    'Official Digital Veterinary Immunization Registry';
  const safeBrandSlug = brandName.replace(/[^a-z0-9]/gi, '') || 'AniMed';

  const singleRecord = options.singleVaccineMode && history.length > 0 ? history[0] : null;
  const safeName = String(pet.name || 'Pet').replace(/[^a-z0-9]/gi, '_');
  const safeVacName = singleRecord
    ? `-${String(singleRecord.tradeName || singleRecord.vaccineName || 'Vaccine').replace(/[^a-z0-9]/gi, '_')}`
    : '';

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeBrandSlug}-${safeName}${safeVacName}-VaccineCard.pdf"`);
  res.setHeader('Cache-Control', 'no-store');

  const doc = new PDFDocument({
    size: 'A4',
    margin: 28,
    info: {
      Title: singleRecord
        ? `${brandName} Pet Vaccine Card (${singleRecord.tradeName || singleRecord.vaccineName}) - ${pet.name}`
        : `${brandName} Official Pet Vaccination Certificate - ${pet.name}`,
      Author: `${brandName} ${registryLabel}`,
      Subject: singleRecord
        ? `Official Bilingual Individual Vaccine Certificate for ${singleRecord.vaccineName}`
        : 'Official Bilingual (English & Bangla) Pet Immunization Card',
    },
  });
  doc.pipe(res);

  const notoEnReg = '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf';
  const notoEnBold = '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf';
  const solaimanBn = path.resolve(process.cwd(), 'fonts', 'SolaimanLipi.ttf');

  const hasEnNoto = fs.existsSync(notoEnReg) && fs.existsSync(notoEnBold);
  const hasBnSolaiman = fs.existsSync(solaimanBn);

  if (hasEnNoto) {
    doc.registerFont('EN', notoEnReg);
    doc.registerFont('ENB', notoEnBold);
  }
  if (hasBnSolaiman) {
    doc.registerFont('BN', solaimanBn);
    doc.registerFont('BNB', solaimanBn);
  }

  const enFont = (bold = false) => (hasEnNoto ? (bold ? 'ENB' : 'EN') : bold ? 'Helvetica-Bold' : 'Helvetica');
  const bnFont = (bold = false) => (hasBnSolaiman ? (bold ? 'BNB' : 'BN') : enFont(bold));

  const drawText = (
    text: string,
    x: number,
    y: number,
    opts: { size?: number; bold?: boolean; color?: string; maxWidth?: number; align?: 'left' | 'right' | 'center' } = {}
  ) => {
    const raw = String(text ?? '');
    const size = opts.size ?? 9.5;
    const bold = Boolean(opts.bold);
    const color = opts.color ?? '#0F172A';
    const maxWidth = opts.maxWidth;

    const segments = raw.split(/([\u0964\u0965\u0980-\u09FF]+)/g).filter(Boolean);
    if (segments.length === 0) return;

    const measureSeg = (seg: string) => {
      const isBn = /[\u0964\u0965\u0980-\u09FF]/.test(seg);
      const segSize = isBn ? +(size * 1.12).toFixed(2) : size;
      doc.font(isBn ? bnFont(bold) : enFont(bold)).fontSize(segSize);
      return { isBn, segSize, width: doc.widthOfString(seg) };
    };

    const measured = segments.map((seg) => ({ seg, ...measureSeg(seg) }));
    const totalWidth = measured.reduce((acc, s) => acc + s.width, 0);

    let cursorX = x;
    if (maxWidth && opts.align === 'right') {
      cursorX = x + Math.max(0, maxWidth - totalWidth);
    } else if (maxWidth && opts.align === 'center') {
      cursorX = x + Math.max(0, (maxWidth - totalWidth) / 2);
    }

    const limitX = maxWidth ? x + maxWidth : Infinity;
    for (const item of measured) {
      if (cursorX >= limitX - 2) break;
      const drawY = item.isBn ? y - (item.segSize - size) * 0.45 : y;
      doc.font(item.isBn ? bnFont(bold) : enFont(bold)).fontSize(item.segSize).fillColor(color);
      if (cursorX + item.width <= limitX + 0.5) {
        doc.text(item.seg, cursorX, drawY, { lineBreak: false });
        cursorX += item.width;
      } else {
        const avail = Math.max(8, limitX - cursorX);
        const suffix = '...';
        const suffixW = doc.widthOfString(suffix);
        let lo = 0;
        let hi = item.seg.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          if (doc.widthOfString(item.seg.slice(0, mid)) + suffixW <= avail) lo = mid;
          else hi = mid - 1;
        }
        const clipped = lo > 0 ? item.seg.slice(0, lo).trimEnd() + suffix : '';
        if (clipped) doc.text(clipped, cursorX, drawY, { lineBreak: false });
        break;
      }
    }
  };

  const measureMixedWidth = (text: string, size: number, bold: boolean) => {
    const segments = String(text ?? '')
      .split(/([\u0964\u0965\u0980-\u09FF]+)/g)
      .filter(Boolean);
    let total = 0;
    for (const seg of segments) {
      const isBn = /[\u0964\u0965\u0980-\u09FF]/.test(seg);
      const segSize = isBn ? +(size * 1.12).toFixed(2) : size;
      doc.font(isBn ? bnFont(bold) : enFont(bold)).fontSize(segSize);
      total += doc.widthOfString(seg);
    }
    return total;
  };

  const layoutMixedLines = (text: string, maxWidth: number, size: number, bold: boolean): string[] => {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return ['-'];
    const words = clean.split(' ');
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureMixedWidth(candidate, size, bold) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines.length > 0 ? lines : ['-'];
  };

  const drawWrappedMixedText = (
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    opts: { size?: number; bold?: boolean; color?: string; lineHeight?: number; align?: 'left' | 'right' | 'center' } = {}
  ) => {
    const size = opts.size ?? 8.5;
    const bold = Boolean(opts.bold);
    const lineHeight = opts.lineHeight ?? Math.round(size * 1.45);
    const lines = layoutMixedLines(text, maxWidth, size, bold);
    lines.forEach((line, idx) => {
      drawText(line, x, y + idx * lineHeight, {
        size,
        bold,
        color: opts.color ?? '#0F172A',
        maxWidth,
        align: opts.align,
      });
    });
    return lines.length * lineHeight;
  };

  const todayStr = todayISO();
  const certId = singleRecord
    ? `CARD-${String(pet.id).toUpperCase()}-${String(singleRecord.id).toUpperCase()}`
    : `CARD-${String(pet.id).toUpperCase()}`;

  const computeOverall = () => {
    let overdue = 0;
    let expired = 0;
    let running = 0;
    let completed = 0;
    for (const h of history) {
      const isDateExp = h.status === 'completed' && h.expiryDate && h.expiryDate < todayStr;
      if (h.status === 'expired' || isDateExp) expired++;
      else if (h.status === 'running') {
        running++;
        overdue += (h.doses || []).filter((d) => d.status === 'overdue' || (d.status === 'scheduled' && d.dueDate && d.dueDate < todayStr)).length;
      } else completed++;
    }
    if (history.length === 0) return { key: 'none', color: '#475569', bg: '#FFFFFF', border: '#CBD5E1' };
    if (overdue > 0) return { key: 'overdue', color: '#1E293B', bg: '#FFFFFF', border: '#CBD5E1' };
    if (expired > 0) return { key: 'expired', color: '#1E293B', bg: '#FFFFFF', border: '#CBD5E1' };
    if (running > 0) return { key: 'running', color: '#1E293B', bg: '#FFFFFF', border: '#CBD5E1' };
    return { key: 'protected', color: '#0F172A', bg: '#FFFFFF', border: '#CBD5E1' };
  };
  const overall = computeOverall();

  const translateSpeciesBn = (s: string) => {
    const k = String(s || '').toLowerCase();
    if (k === 'dog') return 'কুকুর (Dog)';
    if (k === 'cat') return 'বিড়াল (Cat)';
    if (k === 'bird') return 'পাখি (Bird)';
    if (k === 'rabbit') return 'খরগোশ (Rabbit)';
    return s || '-';
  };

  const translateGenderBn = (g: string) => {
    const k = String(g || '').toLowerCase();
    if (k === 'male') return 'পুরুষ (Male)';
    if (k === 'female') return 'মহিলা (Female)';
    return g || '-';
  };

  const translateStatus = (st: string, lang: 'en' | 'bn', isDateExpired = false) => {
    const eff = isDateExpired ? 'expired' : String(st || 'completed').toLowerCase();
    if (lang === 'en') {
      if (eff === 'expired') return 'EXPIRED';
      if (eff === 'running') return 'IN PROGRESS';
      return 'COMPLETED';
    }
    if (eff === 'expired') return 'মেয়াদোত্তীর্ণ';
    if (eff === 'running') return 'চলমান';
    return 'সম্পন্ন';
  };

  const translateDoseStatus = (st: string, lang: 'en' | 'bn') => {
    const k = String(st || 'scheduled').toLowerCase();
    if (lang === 'en') {
      if (k === 'given') return 'Given';
      if (k === 'given-late') return 'Given (Late)';
      if (k === 'overdue') return 'Overdue';
      return 'Upcoming';
    }
    if (k === 'given') return 'সম্পন্ন';
    if (k === 'given-late') return 'বিলম্বে সম্পন্ন';
    if (k === 'overdue') return 'বকেয়া';
    return 'নির্ধারিত';
  };

  const translateOverallText = (key: string, lang: 'en' | 'bn') => {
    if (lang === 'en') {
      if (key === 'protected') return 'FULLY PROTECTED & COMPLIANT';
      if (key === 'running') return 'IMMUNIZATION SERIES IN PROGRESS';
      if (key === 'overdue') return 'ACTION REQUIRED: DOSE OVERDUE';
      if (key === 'expired') return 'REVACCINATION REQUIRED (EXPIRED)';
      return 'NO IMMUNIZATION RECORDS';
    }
    if (key === 'protected') return 'সম্পূর্ণ সুরক্ষিত ও অনুমোদিত';
    if (key === 'running') return 'টিকাদান কার্যক্রম চলমান';
    if (key === 'overdue') return 'সতর্কতা: নির্ধারিত ডোজ বকেয়া';
    if (key === 'expired') return 'পুনরায় টিকা প্রয়োজন (মেয়াদোত্তীর্ণ)';
    return 'কোনো টিকাদানের তথ্য পাওয়া যায়নি';
  };

  const drawFrameAndWatermark = (lang: 'en' | 'bn', isContinuation = false) => {
    const pw = doc.page.width;
    const ph = doc.page.height;
    // Clean white page with minimal neutral border
    doc.save();
    doc.rect(18, 18, pw - 36, ph - 36).lineWidth(1).stroke('#CBD5E1');
    doc.rect(22, 22, pw - 44, ph - 44).lineWidth(0.5).stroke('#E2E8F0');

    // Subtle monochrome background watermark centered cleanly
    doc.opacity(0.03);
    doc.fillColor('#0F172A').font(enFont(true)).fontSize(36);
    const wmText = `${brandUpper} VERIFIED`;
    const wmW = doc.widthOfString(wmText);
    doc.rotate(-30, { origin: [pw / 2, ph / 2 + 20] });
    doc.text(wmText, pw / 2 - wmW / 2, ph / 2, { lineBreak: false });
    doc.restore();

    if (isContinuation) {
      const contLabel =
        lang === 'en'
          ? `${brandName} Official Pet Immunization Certificate · ${certId} (Continued)`
          : `${brandName} অফিসিয়াল টিকাদান সনদপত্র · ${certId} (চলমান অংশ)`;
      drawText(contLabel, 34, 34, { size: 9, bold: true, color: '#475569', maxWidth: pw - 68 });
    }
  };

  const renderCertificate = (lang: 'en' | 'bn') => {
    const isBn = lang === 'bn';
    const marginX = 34;
    const contentW = doc.page.width - marginX * 2;
    drawFrameAndWatermark(lang, false);

    // Minimal White Header
    const hdrY = 34;
    const hdrH = 84;
    doc.roundedRect(marginX, hdrY, contentW, hdrH, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
    doc.moveTo(marginX + 12, hdrY + hdrH - 1).lineTo(marginX + contentW - 12, hdrY + hdrH - 1).lineWidth(0.75).stroke('#E2E8F0');

    // Left minimal emblem (clean white circle + thin dark medical cross)
    const embX = marginX + 30;
    const embY = hdrY + 42;
    doc.circle(embX, embY, 18).fillAndStroke('#FFFFFF', '#334155');
    doc.rect(embX - 2.5, embY - 9, 5, 18).fill('#334155');
    doc.rect(embX - 9, embY - 2.5, 18, 5).fill('#334155');

    const titleX = marginX + 60;
    const hdrTextW = qrPngBuffer ? contentW - 146 : contentW - 76;

    drawText(
      isBn
        ? `${brandName} ভেটেরিনারি ইমিউনাইজেশন রেজিস্ট্রি · অফিসিয়াল নথি`
        : `${brandUpper} ${registryLabel.toUpperCase()} · OFFICIAL DOCUMENT`,
      titleX,
      hdrY + 12,
      { size: 7.5, bold: true, color: '#475569', maxWidth: hdrTextW }
    );
    drawText(
      isBn ? 'অফিসিয়াল পোষা প্রাণী টিকাদান সনদপত্র' : 'OFFICIAL PET VACCINATION CERTIFICATE',
      titleX,
      hdrY + 25,
      { size: isBn ? 14.5 : 15, bold: true, color: '#0F172A', maxWidth: hdrTextW }
    );
    drawText(
      isBn
        ? `সনদ নং: ${certId}  |  ইস্যুর তারিখ: ${todayStr}  |  ভাষা: বাংলা কপি`
        : `Certificate No: ${certId}  |  Issued: ${todayStr}  |  English Copy`,
      titleX,
      hdrY + 49,
      { size: 8.5, bold: false, color: '#475569', maxWidth: hdrTextW }
    );
    drawText(
      isBn
        ? 'পশু চিকিৎসালয়, বোর্ডিং এবং ভ্রমণ যাচাইকরণের জন্য প্রযোজ্য'
        : 'Valid for Veterinary Clinics, Pet Boarding & Official Travel Verification',
      titleX,
      hdrY + 63,
      { size: 7.5, bold: false, color: '#64748B', maxWidth: hdrTextW }
    );

    if (qrPngBuffer) {
      const qrBoxSize = 68;
      const qrX = marginX + contentW - qrBoxSize - 10;
      const qrY = hdrY + 8;
      doc.roundedRect(qrX, qrY, qrBoxSize, qrBoxSize, 4).fillAndStroke('#FFFFFF', '#CBD5E1');
      doc.image(qrPngBuffer, qrX + 5, qrY + 4, { width: qrBoxSize - 10, height: qrBoxSize - 16 });
      drawText(isBn ? 'যাচাই স্ক্যান' : 'SCAN TO VERIFY', qrX + 2, qrY + qrBoxSize - 11, {
        size: 6,
        bold: true,
        color: '#334155',
        maxWidth: qrBoxSize - 4,
        align: 'center',
      });
    }

    // Minimal White Status Compliance Box
    let y = hdrY + hdrH + 10;
    doc.roundedRect(marginX, y, contentW, 24, 5).fillAndStroke('#FFFFFF', '#CBD5E1');
    drawText(isBn ? 'বর্তমান টিকাদান অবস্থা:' : 'IMMUNIZATION STATUS:', marginX + 12, y + 7, {
      size: 8.2,
      bold: true,
      color: '#475569',
      maxWidth: 140,
    });
    drawText(translateOverallText(overall.key, lang), marginX + 150, y + 7, {
      size: 8.5,
      bold: true,
      color: overall.color,
      maxWidth: contentW - 250,
    });
    drawText(
      isBn ? `মোট রেকর্ড: ${history.length}` : `Records: ${history.length}`,
      marginX + contentW - 95,
      y + 7,
      { size: 8.2, bold: true, color: '#334155', maxWidth: 83, align: 'right' }
    );

    // Two-column Pet & Owner Profile Box (Clean White)
    y += 32;
    const colGap = 10;
    const cardW = (contentW - colGap) / 2;
    const cardH = 104;

    // Pet Box
    doc.roundedRect(marginX, y, cardW, cardH, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
    doc.moveTo(marginX, y + 21).lineTo(marginX + cardW, y + 21).lineWidth(0.75).stroke('#E2E8F0');
    drawText(isBn ? '১. পোষা প্রাণীর পরিচিতি (PET DETAILS)' : '1. PET IDENTIFICATION', marginX + 10, y + 6, {
      size: 8,
      bold: true,
      color: '#0F172A',
      maxWidth: cardW - 20,
    });
    const petRows: Array<[string, string]> = isBn
      ? [
          ['নাম:', String(pet.name || '-')],
          ['প্রজাতি ও জাত:', `${translateSpeciesBn(pet.species)} · ${pet.breed || '-'}`],
          ['লিঙ্গ ও জন্ম তারিখ:', `${translateGenderBn(pet.gender)} · ${pet.dateOfBirth || '-'}`],
          ['মাইক্রোচিপ আইডি:', String(pet.microchip || 'নেই (N/A)')],
        ]
      : [
          ['Pet Name:', String(pet.name || '-')],
          ['Species & Breed:', `${pet.species || '-'} · ${pet.breed || '-'}`],
          ['Gender & DOB:', `${pet.gender || '-'} · ${pet.dateOfBirth || '-'}`],
          ['Microchip ID:', String(pet.microchip || 'N/A')],
        ];
    petRows.forEach(([lbl, val], idx) => {
      const ry = y + 28 + idx * 18;
      drawText(lbl, marginX + 10, ry, { size: 8, bold: true, color: '#475569', maxWidth: 94 });
      drawText(val, marginX + 102, ry, { size: 8.2, bold: idx === 0, color: '#0F172A', maxWidth: cardW - 112 });
    });

    // Owner Box
    const rightX = marginX + cardW + colGap;
    doc.roundedRect(rightX, y, cardW, cardH, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
    doc.moveTo(rightX, y + 21).lineTo(rightX + cardW, y + 21).lineWidth(0.75).stroke('#E2E8F0');
    drawText(isBn ? '২. নিবন্ধিত মালিকের তথ্য (OWNER DETAILS)' : '2. REGISTERED OWNER DETAILS', rightX + 10, y + 6, {
      size: 8,
      bold: true,
      color: '#0F172A',
      maxWidth: cardW - 20,
    });
    const ownerRows: Array<[string, string]> = isBn
      ? [
          ['মালিকের নাম:', String(ownerInfo.name || '-')],
          ['ফোন নম্বর:', String(ownerInfo.phone || 'প্রদান করা হয়নি')],
          ['ইমেইল:', String(ownerInfo.email || 'প্রদান করা হয়নি')],
          ['সনদ যাচাই কোড:', certId],
        ]
      : [
          ['Owner Name:', String(ownerInfo.name || '-')],
          ['Contact Phone:', String(ownerInfo.phone || 'Not provided')],
          ['Email Address:', String(ownerInfo.email || 'Not provided')],
          ['Registry ID:', certId],
        ];
    ownerRows.forEach(([lbl, val], idx) => {
      const ry = y + 28 + idx * 18;
      drawText(lbl, rightX + 10, ry, { size: 8, bold: true, color: '#475569', maxWidth: 94 });
      drawText(val, rightX + 102, ry, { size: 8.2, bold: idx === 0, color: '#0F172A', maxWidth: cardW - 112 });
    });

    // Section 3: Immunization Ledger
    y += cardH + 14;
    drawText(
      isBn ? '৩. টিকাদান ও ডোজের বিবরণী (IMMUNIZATION LEDGER)' : '3. OFFICIAL IMMUNIZATION & DOSE LEDGER',
      marginX,
      y,
      { size: 10, bold: true, color: '#0F172A', maxWidth: contentW }
    );
    y += 16;

    const colW = [118, 86, 66, 66, 102, contentW - 438];
    const tableHeaders = isBn
      ? ['ভ্যাকসিনের নাম', 'উৎপাদনকারী', 'প্রদানের তারিখ', 'মেয়াদ উত্তীর্ণ', 'ক্লিনিক', 'অবস্থা']
      : ['Vaccine Name', 'Manufacturer', 'Given Date', 'Valid Until', 'Clinic', 'Status'];

    const drawTableHeader = (topY: number) => {
      doc.roundedRect(marginX, topY, contentW, 22, 4).fillAndStroke('#FFFFFF', '#94A3B8');
      let hx = marginX + 8;
      tableHeaders.forEach((hText, idx) => {
        drawText(hText, hx, topY + 6, { size: 7.8, bold: true, color: '#0F172A', maxWidth: colW[idx] - 8 });
        hx += colW[idx];
      });
      return topY + 24;
    };

    y = drawTableHeader(y);

    if (history.length === 0) {
      doc.roundedRect(marginX, y, contentW, 42, 5).fillAndStroke('#FFFFFF', '#CBD5E1');
      drawText(
        isBn ? 'এই পোষা প্রাণীর জন্য এখনো কোনো টিকাদানের তথ্য নথিভুক্ত করা হয়নি।' : 'No immunization records have been logged for this pet yet.',
        marginX + 14,
        y + 15,
        { size: 9, color: '#64748B', maxWidth: contentW - 28 }
      );
      y += 52;
    } else {
      history.forEach((h) => {
        const doses = h.doses || [];
        const doseLineH = 13;
        const dosesBoxH = doses.length > 0 ? doses.length * doseLineH + 8 : 0;
        const blockH = 24 + dosesBoxH;

        if (y + blockH > doc.page.height - 135) {
          doc.addPage();
          drawFrameAndWatermark(lang, true);
          y = drawTableHeader(52);
        }

        const isDateExp = h.status === 'completed' && Boolean(h.expiryDate && h.expiryDate < todayStr);
        const stText = `${translateStatus(h.status, lang, isDateExp)} (${h.doseNumber}/${h.totalDoses})`;
        const effKey = isDateExp ? 'expired' : String(h.status || 'completed').toLowerCase();
        const stColor = effKey === 'expired' ? '#334155' : '#0F172A';

        doc.rect(marginX, y, contentW, 24).fillAndStroke('#FFFFFF', '#CBD5E1');

        const vals = [
          String(h.vaccineName || '-'),
          String(h.manufacturerName || '-'),
          String(h.givenDate || '-'),
          String(h.expiryDate || '-'),
          String(h.clinicName || '-'),
          stText,
        ];
        let rx = marginX + 8;
        vals.forEach((v, idx) => {
          drawText(v, rx, y + 7, {
            size: 7.8,
            bold: idx === 0 || idx === 5,
            color: idx === 5 ? stColor : '#0F172A',
            maxWidth: colW[idx] - 8,
          });
          rx += colW[idx];
        });
        y += 24;

        if (doses.length > 0) {
          doc.rect(marginX, y, contentW, dosesBoxH).fillAndStroke('#FFFFFF', '#E2E8F0');
          doses.forEach((d, di) => {
            const dy = y + 4 + di * doseLineH;
            const normStatus = d.status === 'scheduled' && d.dueDate && d.dueDate < todayStr ? 'overdue' : d.status;
            const dStatusStr = translateDoseStatus(normStatus, lang);
            const doseLabel = isBn ? `ডোজ ${d.doseNum}` : `Dose ${d.doseNum}`;
            const datePart = d.givenDate
              ? `${isBn ? 'প্রদত্ত' : 'Given'}: ${d.givenDate}`
              : `${isBn ? 'নির্ধারিত' : 'Due'}: ${d.dueDate || '-'}`;
            const parts = [
              `${doseLabel} [${dStatusStr}]`,
              datePart,
              d.vetName ? `${isBn ? 'চিকিৎসক' : 'Vet'}: ${d.vetName}` : '',
              d.batchNo ? `${isBn ? 'ব্যাচ' : 'Batch'}: ${d.batchNo}` : '',
              d.lotNo ? `${isBn ? 'লট' : 'Lot'}: ${d.lotNo}` : '',
            ].filter(Boolean);
            drawText(`•  ${parts.join('   |   ')}`, marginX + 12, dy, {
              size: 7.2,
              color: normStatus === 'overdue' ? '#1E293B' : '#475569',
              maxWidth: contentW - 22,
            });
          });
          y += dosesBoxH + 5;
        } else {
          y += 4;
        }
      });
    }

    // Minimal White Verification & Seal Footer
    const footerH = 82;
    const footerY = Math.max(y + 10, doc.page.height - footerH - 36);
    if (footerY + footerH > doc.page.height - 28) {
      doc.addPage();
      drawFrameAndWatermark(lang, true);
    }
    const fy = footerY + footerH > doc.page.height - 28 ? 60 : footerY;

    const leftFooterW = contentW * 0.62;
    const rightFooterX = marginX + leftFooterW + 10;
    const rightFooterW = contentW - leftFooterW - 10;

    // Left: Verification & Legal Box (White + minimal border)
    doc.roundedRect(marginX, fy, leftFooterW, footerH, 5).fillAndStroke('#FFFFFF', '#CBD5E1');
    drawText(
      isBn ? 'ডিজিটাল যাচাইকরণ ও অফিসিয়াল প্রত্যয়ন' : 'DIGITAL VERIFICATION & OFFICIAL ATTESTATION',
      marginX + 12,
      fy + 9,
      { size: 8.2, bold: true, color: '#0F172A', maxWidth: leftFooterW - 24 }
    );
    drawText(
      isBn
        ? `এই সনদপত্রটি ${brandName} ডিজিটাল হেলথ রেজিস্ট্রি দ্বারা প্রত্যয়িত।`
        : `Certified by the ${brandName} ${registryLabel}.`,
      marginX + 12,
      fy + 24,
      { size: 7.4, color: '#475569', maxWidth: leftFooterW - 24 }
    );
    drawText(
      isBn
        ? 'পশু চিকিৎসালয়, বোর্ডিং এবং ভ্রমণের সময় কিউআর কোড স্ক্যান করে যাচাই করুন।'
        : 'Present this card at clinics, boarding facilities, or travel checkpoints.',
      marginX + 12,
      fy + 37,
      { size: 7.4, color: '#475569', maxWidth: leftFooterW - 24 }
    );
    if (verifyUrl) {
      drawText(
        isBn ? `যাচাই লিংক: ${verifyUrl}` : `Verify Online: ${verifyUrl}`,
        marginX + 12,
        fy + 56,
        { size: 6.8, bold: true, color: '#334155', maxWidth: leftFooterW - 24 }
      );
    }

    // Right: Minimal Monochrome Official Seal & Signature Line
    doc.roundedRect(rightFooterX, fy, rightFooterW, footerH, 5).fillAndStroke('#FFFFFF', '#CBD5E1');
    const sealCx = rightFooterX + 34;
    const sealCy = fy + 38;
    doc.save();
    doc.circle(sealCx, sealCy, 23).lineWidth(1.25).stroke('#334155');
    doc.circle(sealCx, sealCy, 18).lineWidth(0.75).stroke('#64748B');
    doc.restore();
    drawText(brandUpper.slice(0, 10), sealCx - 20, sealCy - 7, { size: 6.2, bold: true, color: '#0F172A', maxWidth: 40, align: 'center' });
    drawText('VERIFIED', sealCx - 20, sealCy + 2, { size: 5.5, bold: true, color: '#475569', maxWidth: 40, align: 'center' });

    const sigX = rightFooterX + 66;
    const sigW = rightFooterW - 76;
    doc.moveTo(sigX, fy + 48).lineTo(sigX + sigW, fy + 48).lineWidth(0.8).stroke('#64748B');
    drawText(isBn ? 'অনুমোদিত ভেটেরিনারি সিল' : 'Authorized Registry Seal', sigX, fy + 16, {
      size: 7.2,
      bold: true,
      color: '#0F172A',
      maxWidth: sigW,
    });
    drawText(isBn ? 'চিকিৎসক / অনুমোদিত স্বাক্ষর' : 'Attending Vet / Officer', sigX, fy + 53, {
      size: 7,
      color: '#475569',
      maxWidth: sigW,
    });
  };

  const renderSingleVaccineCertificate = (lang: 'en' | 'bn') => {
    const rec = singleRecord!;
    const isBn = lang === 'bn';
    const marginX = 34;
    const contentW = doc.page.width - marginX * 2;
    drawFrameAndWatermark(lang, false);

    // Subtle colored page outer border overlay for individual vaccine card
    doc.save();
    doc.rect(18, 18, doc.page.width - 36, doc.page.height - 36).lineWidth(1).stroke('#BAE6FD');
    doc.rect(22, 22, doc.page.width - 44, doc.page.height - 44).lineWidth(0.5).stroke('#E0F2FE');
    doc.restore();

    const isDateExpired = rec.status === 'completed' && Boolean(rec.expiryDate && rec.expiryDate < todayStr);
    const effStatus = rec.status === 'expired' || isDateExpired ? 'expired' : String(rec.status || 'running').toLowerCase();

    const doses = rec.doses || [];
    const givenDoses = doses.filter((d) => d.status === 'given' || d.status === 'given-late');
    const givenCount = givenDoses.length > 0 ? givenDoses.length : effStatus === 'completed' ? rec.totalDoses || 1 : rec.doseNumber || 0;
    const totalDoses = Math.max(1, rec.totalDoses || doses.length || 1);

    const lastGivenDose = givenDoses.length > 0 ? givenDoses[givenDoses.length - 1] : null;
    const firstGivenDose = givenDoses.length > 0 ? givenDoses[0] : null;
    const completedDate = lastGivenDose?.givenDate || rec.givenDate || todayStr;
    const firstOrRangeDate =
      firstGivenDose?.givenDate && lastGivenDose?.givenDate && firstGivenDose.givenDate !== lastGivenDose.givenDate
        ? `${firstGivenDose.givenDate} – ${lastGivenDose.givenDate}`
        : rec.givenDate || lastGivenDose?.givenDate || '-';
    const validUntil = rec.expiryDate || (effStatus === 'running' ? (isBn ? 'কোর্স সম্পন্ন হলে প্রযোজ্য' : 'Upon course completion') : '-');
    const clinicDisplay = lastGivenDose?.clinicName || rec.clinicName || (isBn ? 'তালিকাভুক্ত নয়' : 'Not specified');
    const tradeDisplay = rec.tradeName
      ? `${rec.tradeName} (${rec.vaccineName})`
      : rec.vaccineName;
    const mfgDisplay = rec.manufacturerName || '-';

    // Status-based light pastel palette
    const statusPalette =
      effStatus === 'completed'
        ? {
            stripBg: '#ECFDF5',
            border: '#A7F3D0',
            heading: '#065F46',
            badgeBg: '#D1FAE5',
            badgeBorder: '#6EE7B7',
            badgeText: '#065F46',
            valueText: '#047857',
          }
        : effStatus === 'expired'
          ? {
              stripBg: '#FFFBEB',
              border: '#FDE68A',
              heading: '#92400E',
              badgeBg: '#FEF3C7',
              badgeBorder: '#FCD34D',
              badgeText: '#92400E',
              valueText: '#B45309',
            }
          : {
              stripBg: '#EFF6FF',
              border: '#BFDBFE',
              heading: '#1E40AF',
              badgeBg: '#DBEAFE',
              badgeBorder: '#93C5FD',
              badgeText: '#1E40AF',
              valueText: '#1D4ED8',
            };

    // 1. Light Tinted Professional Header Card
    const hdrY = 34;
    const hdrH = 84;
    doc.roundedRect(marginX, hdrY, contentW, hdrH, 6).fillAndStroke('#F0F9FF', '#7DD3FC');
    doc.save();
    doc.roundedRect(marginX + 0.5, hdrY + 0.5, contentW - 1, 5, 4).fill('#38BDF8');
    doc.rect(marginX + 0.5, hdrY + 3, contentW - 1, 2.5).fill('#38BDF8');
    doc.restore();

    const embX = marginX + 30;
    const embY = hdrY + 44;
    doc.circle(embX, embY, 18).fillAndStroke('#FFFFFF', '#0284C7');
    doc.rect(embX - 2.5, embY - 9, 5, 18).fill('#0284C7');
    doc.rect(embX - 9, embY - 2.5, 18, 5).fill('#0284C7');

    const titleX = marginX + 60;
    const hdrTextW = qrPngBuffer ? contentW - 148 : contentW - 76;

    drawText(
      isBn
        ? `${brandName} ভেটেরিনারি ইমিউনাইজেশন রেজিস্ট্রি · একক ভ্যাকসিন কার্ড`
        : `${brandUpper} ${registryLabel.toUpperCase()} · INDIVIDUAL VACCINE CARD`,
      titleX,
      hdrY + 13,
      { size: 7.4, bold: true, color: '#0369A1', maxWidth: hdrTextW }
    );
    drawText(
      isBn ? 'অফিসিয়াল পোষা প্রাণী টিকাদান সনদপত্র' : 'OFFICIAL PET VACCINE CERTIFICATE',
      titleX,
      hdrY + 26,
      { size: isBn ? 14 : 14.5, bold: true, color: '#0C4A6E', maxWidth: hdrTextW }
    );
    drawText(
      isBn
        ? `সনদ নং: ${certId}  |  ইস্যু: ${todayStr}  |  বাংলা কপি`
        : `Certificate ID: ${certId}  |  Issued: ${todayStr}  |  English Copy`,
      titleX,
      hdrY + 49,
      { size: 8.2, color: '#334155', maxWidth: hdrTextW }
    );
    drawText(
      isBn
        ? `${tradeDisplay} টিকাদানের প্রমাণপত্র`
        : `Individual Vaccine Record · ${tradeDisplay}`,
      titleX,
      hdrY + 63,
      { size: 7.5, bold: true, color: '#0284C7', maxWidth: hdrTextW }
    );

    if (qrPngBuffer) {
      const qrBoxSize = 68;
      const qrX = marginX + contentW - qrBoxSize - 10;
      const qrY = hdrY + 10;
      doc.roundedRect(qrX, qrY, qrBoxSize, qrBoxSize, 4).fillAndStroke('#FFFFFF', '#7DD3FC');
      doc.image(qrPngBuffer, qrX + 5, qrY + 4, { width: qrBoxSize - 10, height: qrBoxSize - 16 });
      drawText(isBn ? 'যাচাই স্ক্যান' : 'SCAN TO VERIFY', qrX + 2, qrY + qrBoxSize - 11, {
        size: 6,
        bold: true,
        color: '#0369A1',
        maxWidth: qrBoxSize - 4,
        align: 'center',
      });
    }

    // 2. Certification Banner Box
    let y = hdrY + hdrH + 10;
    const certHeading = isBn
      ? effStatus === 'completed'
        ? 'টিকাদান সম্পন্নকরণের প্রত্যয়নপত্র'
        : effStatus === 'expired'
          ? 'টিকাদানের নথি ও মেয়াদোত্তীর্ণ বিজ্ঞপ্তি'
          : 'চলমান টিকাদান কোর্স প্রত্যয়ন'
      : effStatus === 'completed'
        ? 'CERTIFICATION OF VACCINATION COMPLETION'
        : effStatus === 'expired'
          ? 'OFFICIAL VACCINATION RECORD & EXPIRY NOTICE'
          : 'CERTIFICATION OF ONGOING IMMUNIZATION';

    const statusBadgeText = isBn
      ? effStatus === 'completed'
        ? 'সম্পন্ন ও কার্যকর'
        : effStatus === 'expired'
          ? 'মেয়াদোত্তীর্ণ'
          : 'চলমান'
      : effStatus === 'completed'
        ? 'COMPLETED & VALID'
        : effStatus === 'expired'
          ? 'EXPIRED'
          : 'IN PROGRESS';

    const hasClinic = Boolean(
      clinicDisplay && clinicDisplay !== 'Not specified' && clinicDisplay !== 'তালিকাভুক্ত নয়'
    );
    const clinicPhraseEn = hasClinic ? `at ${clinicDisplay}` : 'under registered veterinary care';
    const clinicPhraseBn = hasClinic ? `${clinicDisplay}-এ` : 'অনুমোদিত পশু চিকিৎসা ব্যবস্থাপনায়';

    const petDescEn = `${pet.name} (${pet.species || 'Pet'} · ${pet.breed || 'Mixed'})`;
    const certBodyText = isBn
      ? effStatus === 'completed'
        ? `এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, ${pet.name} (${translateSpeciesBn(pet.species)} · ${pet.breed || '-'}) — নিবন্ধিত মালিক: ${ownerInfo.name || '-'} — ${clinicPhraseBn} ${mfgDisplay} কর্তৃক উৎপাদিত ${tradeDisplay} ভ্যাকসিনের নির্ধারিত ${totalDoses}টি ডোজের পূর্ণ কোর্স সফলভাবে সম্পন্ন করেছে। নথিভুক্ত তথ্য অনুযায়ী টিকাদান ${completedDate} তারিখে সম্পন্ন হয়েছে এবং ${validUntil} পর্যন্ত কার্যকর থাকবে।`
        : effStatus === 'expired'
          ? `এই মর্মে জানানো যাচ্ছে যে, ${pet.name} (${translateSpeciesBn(pet.species)}) পূর্ববর্তী সময়ে ${clinicPhraseBn} ${mfgDisplay} কর্তৃক উৎপাদিত ${tradeDisplay} ভ্যাকসিন গ্রহণ করেছে। এই টিকার কার্যকর মেয়াদ ${validUntil} তারিখে উত্তীর্ণ হয়েছে; সুরক্ষা বজায় রাখতে পুনরায় টিকাদান পরামর্শযোগ্য।`
          : `এই মর্মে প্রত্যয়ন করা যাচ্ছে যে, ${pet.name} (${translateSpeciesBn(pet.species)}) ${clinicPhraseBn} ${mfgDisplay} কর্তৃক উৎপাদিত ${tradeDisplay} ভ্যাকসিনের ${totalDoses}-ডোজের টিকাদান কোর্স শুরু করেছে। এ পর্যন্ত ${givenCount}টি ডোজ প্রদান করা হয়েছে; পূর্ণ সুরক্ষার জন্য নির্ধারিত অবশিষ্ট ডোজ সম্পন্ন করা আবশ্যক।`
      : effStatus === 'completed'
        ? `This is to certify that ${petDescEn}, registered under ${ownerInfo.name || 'the registered owner'}, has duly completed the prescribed ${totalDoses}-dose vaccination course of ${tradeDisplay} manufactured by ${mfgDisplay}, administered ${clinicPhraseEn}. In accordance with clinical immunization records, full course administration was completed on ${completedDate} and protection remains valid through ${validUntil}.`
        : effStatus === 'expired'
          ? `This official certificate confirms that ${petDescEn}, registered under ${ownerInfo.name || 'the registered owner'}, received ${tradeDisplay} manufactured by ${mfgDisplay} ${clinicPhraseEn}. The immunity validity period for this vaccination concluded on ${validUntil}; veterinary revaccination is recommended to maintain continuous protection.`
          : `This is to certify that ${petDescEn}, registered under ${ownerInfo.name || 'the registered owner'}, has initiated the prescribed ${totalDoses}-dose vaccination course of ${tradeDisplay} manufactured by ${mfgDisplay} ${clinicPhraseEn}. To date, ${givenCount} of ${totalDoses} required doses have been administered; completion of all remaining scheduled doses is required for full immunization.`;

    const certBodyLines = layoutMixedLines(certBodyText, contentW - 24, 8.3, false);
    const certLineH = 12.2;
    const certTopStripH = 24;
    const certBoxH = certTopStripH + 10 + certBodyLines.length * certLineH + 6;

    doc.roundedRect(marginX, y, contentW, certBoxH, 6).fillAndStroke('#FFFFFF', statusPalette.border);
    doc.save();
    doc.roundedRect(marginX + 0.5, y + 0.5, contentW - 1, certTopStripH, 5).fill(statusPalette.stripBg);
    doc.rect(marginX + 0.5, y + certTopStripH - 5, contentW - 1, 5).fill(statusPalette.stripBg);
    doc.restore();
    doc.moveTo(marginX, y + certTopStripH).lineTo(marginX + contentW, y + certTopStripH).lineWidth(0.75).stroke(statusPalette.border);

    drawText(certHeading, marginX + 12, y + 7, {
      size: 8.2,
      bold: true,
      color: statusPalette.heading,
      maxWidth: contentW - 158,
    });
    const badgeW = 128;
    const badgeX = marginX + contentW - badgeW - 10;
    doc.roundedRect(badgeX, y + 4, badgeW, 16, 3).fillAndStroke(statusPalette.badgeBg, statusPalette.badgeBorder);
    drawText(statusBadgeText, badgeX + 4, y + 7.5, {
      size: 6.9,
      bold: true,
      color: statusPalette.badgeText,
      maxWidth: badgeW - 8,
      align: 'center',
    });

    drawWrappedMixedText(certBodyText, marginX + 12, y + certTopStripH + 8, contentW - 24, {
      size: 8.3,
      color: '#1E293B',
      lineHeight: certLineH,
    });

    // 3. Pet & Registered Owner Cards
    y += certBoxH + 10;
    const colGap = 10;
    const cardW = (contentW - colGap) / 2;
    const cardH = 98;

    doc.roundedRect(marginX, y, cardW, cardH, 6).fillAndStroke('#FFFFFF', '#BAE6FD');
    doc.save();
    doc.roundedRect(marginX + 0.5, y + 0.5, cardW - 1, 21, 5).fill('#F0F9FF');
    doc.rect(marginX + 0.5, y + 16, cardW - 1, 5).fill('#F0F9FF');
    doc.restore();
    doc.moveTo(marginX, y + 21).lineTo(marginX + cardW, y + 21).lineWidth(0.75).stroke('#BAE6FD');
    drawText(isBn ? '১. পোষা প্রাণীর পরিচিতি (PET DETAILS)' : '1. PET IDENTIFICATION', marginX + 10, y + 6, {
      size: 8,
      bold: true,
      color: '#0369A1',
      maxWidth: cardW - 20,
    });
    const petRows: Array<[string, string]> = isBn
      ? [
          ['নাম:', String(pet.name || '-')],
          ['প্রজাতি ও জাত:', `${translateSpeciesBn(pet.species)} · ${pet.breed || '-'}`],
          ['লিঙ্গ ও জন্ম তারিখ:', `${translateGenderBn(pet.gender)} · ${pet.dateOfBirth || '-'}`],
          ['মাইক্রোচিপ আইডি:', String(pet.microchip || 'নেই (N/A)')],
        ]
      : [
          ['Pet Name:', String(pet.name || '-')],
          ['Species & Breed:', `${pet.species || '-'} · ${pet.breed || '-'}`],
          ['Gender & DOB:', `${pet.gender || '-'} · ${pet.dateOfBirth || '-'}`],
          ['Microchip ID:', String(pet.microchip || 'N/A')],
        ];
    petRows.forEach(([lbl, val], idx) => {
      const ry = y + 28 + idx * 17;
      drawText(lbl, marginX + 10, ry, { size: 7.8, bold: true, color: '#475569', maxWidth: 92 });
      drawText(val, marginX + 102, ry, { size: 8, bold: idx === 0, color: '#0F172A', maxWidth: cardW - 112 });
    });

    const rightX = marginX + cardW + colGap;
    doc.roundedRect(rightX, y, cardW, cardH, 6).fillAndStroke('#FFFFFF', '#C7D2FE');
    doc.save();
    doc.roundedRect(rightX + 0.5, y + 0.5, cardW - 1, 21, 5).fill('#EEF2FF');
    doc.rect(rightX + 0.5, y + 16, cardW - 1, 5).fill('#EEF2FF');
    doc.restore();
    doc.moveTo(rightX, y + 21).lineTo(rightX + cardW, y + 21).lineWidth(0.75).stroke('#C7D2FE');
    drawText(isBn ? '২. নিবন্ধিত মালিকের তথ্য (OWNER DETAILS)' : '2. REGISTERED OWNER DETAILS', rightX + 10, y + 6, {
      size: 8,
      bold: true,
      color: '#3730A3',
      maxWidth: cardW - 20,
    });
    const ownerRows: Array<[string, string]> = isBn
      ? [
          ['মালিকের নাম:', String(ownerInfo.name || '-')],
          ['ফোন নম্বর:', String(ownerInfo.phone || 'প্রদান করা হয়নি')],
          ['ইমেইল:', String(ownerInfo.email || 'প্রদান করা হয়নি')],
          ['সনদ নম্বর:', certId],
        ]
      : [
          ['Owner Name:', String(ownerInfo.name || '-')],
          ['Contact Phone:', String(ownerInfo.phone || 'Not provided')],
          ['Email Address:', String(ownerInfo.email || 'Not provided')],
          ['Certificate ID:', certId],
        ];
    ownerRows.forEach(([lbl, val], idx) => {
      const ry = y + 28 + idx * 17;
      drawText(lbl, rightX + 10, ry, { size: 7.8, bold: true, color: '#475569', maxWidth: 92 });
      drawText(val, rightX + 102, ry, { size: 8, bold: idx === 0, color: '#0F172A', maxWidth: cardW - 112 });
    });

    // 4. Section 3: Structured Vaccine & Immunization Summary Only (no clinic/vet rows)
    y += cardH + 12;
    drawText(
      isBn ? '৩. ভ্যাকসিন ও সুরক্ষার সংক্ষিপ্ত বিবরণ' : '3. VACCINE & IMMUNIZATION SUMMARY',
      marginX,
      y,
      { size: 9.5, bold: true, color: '#0369A1', maxWidth: contentW }
    );
    y += 14;

    const specPairs: Array<[[string, string], [string, string]]> = isBn
      ? [
          [
            ['ভ্যাকসিন / ব্র্যান্ড', rec.tradeName ? `${rec.tradeName} (${rec.vaccineName})` : rec.vaccineName],
            ['উৎপাদনকারী প্রতিষ্ঠান', mfgDisplay],
          ],
          [
            ['টিকাদানের অবস্থা', `${translateStatus(rec.status, lang, isDateExpired)} (${givenCount}/${totalDoses})`],
            ['কার্যকরী মেয়াদকাল', String(rec.validityPeriod || 'স্ট্যান্ডার্ড')],
          ],
          [
            ['প্রদানের তারিখ', firstOrRangeDate],
            ['মেয়াদ উত্তীর্ণের তারিখ', validUntil],
          ],
        ]
      : [
          [
            ['Vaccine & Brand', rec.tradeName ? `${rec.tradeName} · ${rec.vaccineName}` : rec.vaccineName],
            ['Manufacturer', mfgDisplay],
          ],
          [
            ['Immunization Status', `${translateStatus(rec.status, lang, isDateExpired)} (${givenCount}/${totalDoses} Doses)`],
            ['Protection Validity', String(rec.validityPeriod || 'Standard')],
          ],
          [
            ['Administered Date', firstOrRangeDate],
            ['Valid Until / Expiry', validUntil],
          ],
        ];

    const halfW = contentW / 2;
    const specLblW = 98;
    const specValW = halfW - specLblW;
    const specStartY = y;

    specPairs.forEach(([[l1, v1], [l2, v2]], sIdx) => {
      const lines1 = layoutMixedLines(v1, specValW - 14, 7.9, false);
      const lines2 = layoutMixedLines(v2, specValW - 14, 7.9, false);
      const rowH = Math.max(22, Math.max(lines1.length, lines2.length) * 10.8 + 10);

      // Soft tinted label columns & crisp white value columns
      doc.rect(marginX, y, specLblW, rowH).fill('#F0F9FF');
      doc.rect(marginX + specLblW, y, specValW, rowH).fill('#FFFFFF');
      doc.rect(marginX + halfW, y, specLblW, rowH).fill('#F0F9FF');
      doc.rect(marginX + halfW + specLblW, y, specValW, rowH).fill('#FFFFFF');

      // Row horizontal & column dividers
      doc.rect(marginX, y, contentW, rowH).lineWidth(0.6).stroke('#BAE6FD');
      doc.moveTo(marginX + specLblW, y).lineTo(marginX + specLblW, y + rowH).lineWidth(0.6).stroke('#BAE6FD');
      doc.moveTo(marginX + halfW, y).lineTo(marginX + halfW, y + rowH).lineWidth(0.8).stroke('#7DD3FC');
      doc.moveTo(marginX + halfW + specLblW, y).lineTo(marginX + halfW + specLblW, y + rowH).lineWidth(0.6).stroke('#BAE6FD');

      drawText(l1, marginX + 7, y + 6.5, { size: 7.5, bold: true, color: '#0369A1', maxWidth: specLblW - 12 });
      drawWrappedMixedText(v1, marginX + specLblW + 7, y + 6.5, specValW - 14, {
        size: 7.9,
        bold: true,
        color: sIdx === 1 ? statusPalette.valueText : '#0F172A',
        lineHeight: 10.8,
      });

      drawText(l2, marginX + halfW + 7, y + 6.5, { size: 7.5, bold: true, color: '#0369A1', maxWidth: specLblW - 12 });
      drawWrappedMixedText(v2, marginX + halfW + specLblW + 7, y + 6.5, specValW - 14, {
        size: 7.9,
        bold: false,
        color: '#0F172A',
        lineHeight: 10.8,
      });

      y += rowH;
    });
    doc.rect(marginX, specStartY, contentW, y - specStartY).lineWidth(1).stroke('#7DD3FC');

    // 5. Section 4: Well-Designed Dose Administration Table
    y += 14;
    drawText(
      isBn ? '৪. ডোজভিত্তিক টিকাদানের বিবরণী (DOSE SCHEDULE & RECORD)' : '4. DOSE ADMINISTRATION TABLE',
      marginX,
      y,
      { size: 9.5, bold: true, color: '#0369A1', maxWidth: contentW }
    );
    y += 14;

    const doseCols = [50, 82, 76, 76, 118, contentW - 402];
    const doseHeaders = isBn
      ? ['ডোজ', 'তারিখ', 'অবস্থা', 'ব্যাচ নং', 'পশু চিকিৎসক', 'ক্লিনিক / কেন্দ্র']
      : ['Dose', 'Given / Due', 'Status', 'Batch No.', 'Attending Vet', 'Veterinary Clinic'];

    const drawSingleDoseTableHeader = (topY: number) => {
      const hdrRowH = 22;
      doc.rect(marginX, topY, contentW, hdrRowH).fill('#E0F2FE');
      doc.rect(marginX, topY, contentW, hdrRowH).lineWidth(0.9).stroke('#7DD3FC');
      let cx = marginX;
      doseHeaders.forEach((lbl, idx) => {
        if (idx > 0) {
          doc.moveTo(cx, topY).lineTo(cx, topY + hdrRowH).lineWidth(0.6).stroke('#7DD3FC');
        }
        drawText(lbl, cx + 6, topY + 6.5, {
          size: 7.6,
          bold: true,
          color: '#0C4A6E',
          maxWidth: doseCols[idx] - 12,
        });
        cx += doseCols[idx];
      });
      return topY + hdrRowH;
    };

    const doseRowsToRender =
      doses.length > 0
        ? doses
        : [
            {
              doseNum: rec.doseNumber || 1,
              dueDate: null,
              givenDate: rec.givenDate,
              status: effStatus === 'completed' ? 'given' : 'scheduled',
              batchNo: null,
              clinicName: rec.clinicName,
              vetName: null,
            },
          ];

    let tableTopY = y;
    y = drawSingleDoseTableHeader(y);

    doseRowsToRender.forEach((d, rIdx) => {
      const normStatus = d.status === 'scheduled' && d.dueDate && d.dueDate < todayStr ? 'overdue' : d.status;
      const doseText = isBn ? `ডোজ ${d.doseNum}` : `Dose ${d.doseNum}`;
      const dateText = d.givenDate ? d.givenDate : d.dueDate ? `${isBn ? 'নির্ধারিত' : 'Due'}: ${d.dueDate}` : '-';
      const statusText = translateDoseStatus(normStatus, lang);
      const batchText = d.batchNo || '-';
      const vetText = d.vetName || '-';
      const clinicText = d.clinicName || rec.clinicName || '-';

      const vetLines = layoutMixedLines(vetText, doseCols[4] - 12, 7.6, false);
      const clinicLines = layoutMixedLines(clinicText, doseCols[5] - 12, 7.6, false);
      const batchLines = layoutMixedLines(batchText, doseCols[3] - 12, 7.6, false);
      const maxLines = Math.max(1, vetLines.length, clinicLines.length, batchLines.length);
      const rowH = Math.max(22, maxLines * 10.6 + 10);

      if (y + rowH > doc.page.height - 128) {
        doc.rect(marginX, tableTopY, contentW, y - tableTopY).lineWidth(0.9).stroke('#7DD3FC');
        doc.addPage();
        drawFrameAndWatermark(lang, true);
        tableTopY = 52;
        y = drawSingleDoseTableHeader(tableTopY);
      }

      const bgFill = rIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      doc.rect(marginX, y, contentW, rowH).fill(bgFill);
      doc.rect(marginX, y, contentW, rowH).lineWidth(0.6).stroke('#BAE6FD');

      const doseStatusColor =
        normStatus === 'given'
          ? '#047857'
          : normStatus === 'given-late' || normStatus === 'overdue'
            ? '#B45309'
            : '#0369A1';

      const cellVals = [doseText, dateText, statusText, batchText, vetText, clinicText];
      let cx = marginX;
      cellVals.forEach((val, idx) => {
        if (idx > 0) {
          doc.moveTo(cx, y).lineTo(cx, y + rowH).lineWidth(0.6).stroke('#E2E8F0');
        }
        drawWrappedMixedText(val, cx + 6, y + 6, doseCols[idx] - 12, {
          size: 7.6,
          bold: idx === 0 || idx === 2,
          color: idx === 2 ? doseStatusColor : '#0F172A',
          lineHeight: 10.6,
        });
        cx += doseCols[idx];
      });
      y += rowH;
    });
    doc.rect(marginX, tableTopY, contentW, y - tableTopY).lineWidth(1).stroke('#7DD3FC');

    // 6. Light Colored Verification & Seal Footer
    const footerH = 82;
    let fy = Math.max(y + 14, doc.page.height - footerH - 36);
    if (fy + footerH > doc.page.height - 28) {
      doc.addPage();
      drawFrameAndWatermark(lang, true);
      fy = 60;
    }

    const leftFooterW = contentW * 0.62;
    const rightFooterX = marginX + leftFooterW + 10;
    const rightFooterW = contentW - leftFooterW - 10;

    doc.roundedRect(marginX, fy, leftFooterW, footerH, 5).fillAndStroke('#FFFFFF', '#BAE6FD');
    drawText(
      isBn ? 'ডিজিটাল যাচাইকরণ ও অফিসিয়াল প্রত্যয়ন' : 'DIGITAL VERIFICATION & OFFICIAL ATTESTATION',
      marginX + 12,
      fy + 9,
      { size: 8.2, bold: true, color: '#0369A1', maxWidth: leftFooterW - 24 }
    );
    drawText(
      isBn
        ? `এই একক ভ্যাকসিন সনদপত্রটি ${brandName} ডিজিটাল হেলথ রেজিস্ট্রি দ্বারা প্রত্যয়িত।`
        : `This individual vaccine card is certified by the ${brandName} ${registryLabel}.`,
      marginX + 12,
      fy + 24,
      { size: 7.4, color: '#475569', maxWidth: leftFooterW - 24 }
    );
    drawText(
      isBn
        ? 'পশু চিকিৎসালয়, বোর্ডিং এবং ভ্রমণের সময় কিউআর কোড স্ক্যান করে যাচাই করুন।'
        : 'Present this card at clinics, boarding facilities, or travel checkpoints for verification.',
      marginX + 12,
      fy + 37,
      { size: 7.4, color: '#475569', maxWidth: leftFooterW - 24 }
    );
    if (verifyUrl) {
      drawText(
        isBn ? `যাচাই লিংক: ${verifyUrl}` : `Verify Online: ${verifyUrl}`,
        marginX + 12,
        fy + 56,
        { size: 6.8, bold: true, color: '#0284C7', maxWidth: leftFooterW - 24 }
      );
    }

    doc.roundedRect(rightFooterX, fy, rightFooterW, footerH, 5).fillAndStroke('#F0F9FF', '#BAE6FD');
    const sealCx = rightFooterX + 34;
    const sealCy = fy + 38;
    doc.save();
    doc.circle(sealCx, sealCy, 23).fill('#FFFFFF');
    doc.circle(sealCx, sealCy, 23).lineWidth(1.25).stroke('#0284C7');
    doc.circle(sealCx, sealCy, 18).lineWidth(0.75).stroke('#38BDF8');
    doc.restore();
    drawText(brandUpper.slice(0, 10), sealCx - 20, sealCy - 7, { size: 6.2, bold: true, color: '#0369A1', maxWidth: 40, align: 'center' });
    drawText('VERIFIED', sealCx - 20, sealCy + 2, { size: 5.5, bold: true, color: '#0284C7', maxWidth: 40, align: 'center' });

    const sigX = rightFooterX + 66;
    const sigW = rightFooterW - 76;
    doc.moveTo(sigX, fy + 48).lineTo(sigX + sigW, fy + 48).lineWidth(0.8).stroke('#7DD3FC');
    drawText(isBn ? 'অনুমোদিত ভেটেরিনারি সিল' : 'Authorized Registry Seal', sigX, fy + 16, {
      size: 7.2,
      bold: true,
      color: '#0369A1',
      maxWidth: sigW,
    });
    drawText(isBn ? 'চিকিৎসক / অনুমোদিত স্বাক্ষর' : 'Attending Vet / Officer', sigX, fy + 53, {
      size: 7,
      color: '#475569',
      maxWidth: sigW,
    });
  };

  if (singleRecord) {
    // Page 1: Official English Single-Vaccine Certificate
    renderSingleVaccineCertificate('en');

    // Page 2: Official Bangla Single-Vaccine Certificate
    doc.addPage();
    renderSingleVaccineCertificate('bn');
  } else {
    // Overall History Download (all vaccines)
    // Page 1: Official English Certificate
    renderCertificate('en');

    // Page 2: Official Bangla Certificate
    doc.addPage();
    renderCertificate('bn');
  }

  doc.end();
}

async function startServer() {
  const app = express();
  const PORT = 3000;
  app.set('trust proxy', 1);

  app.use(compression({ threshold: 256 }));
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/site-settings', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const siteSettings = await getSiteSettings();
      res.json({ siteSettings });
    } catch (error) {
      console.error('Site settings fetch error:', error);
      res.status(500).json({ error: 'Failed to load site settings' });
    }
  });

  app.get('/api/bootstrap', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        const siteSettings = await getSiteSettings();
        res.setHeader('Cache-Control', 'private, no-store');
        res.json({
          authenticated: false,
          consent: parseConsentCookie(req, null),
          siteSettings,
        });
        return;
      }

      const ownerId = session.ownerId;
      const consent = parseConsentCookie(req, session);
      const cacheKey = `bootstrap_${ownerId}_1_1`;
      const { json: bootJson } = await getCachedOrCompute(cacheKey, 120, async () => getBootstrapState(ownerId));
      const boot = JSON.parse(bootJson) as Record<string, unknown>;

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Vary', 'Accept-Encoding, Cookie, X-Animed-Session, X-Animed-Logged-Out');
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.json({
        authenticated: true,
        sessionToken: session.sessionId,
        csrfToken: session.csrfToken,
        consent,
        owner: {
          id: session.ownerId,
          name: session.name,
          email: session.email,
          phone: session.phone,
          location: session.location,
          division: session.division,
          district: session.district,
          upazila: session.upazila,
          postOffice: session.postOffice,
          avatar: session.avatar,
          authProvider: session.authProvider,
        },
        ...boot,
      });
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to load application data' });
    }
  });

  app.get('/api/directory', async (req, res) => {
    try {
      const type = String(req.query.type || 'all');
      const q = String(req.query.q || '').trim().toLowerCase();
      const cacheKey = `directory_${type}_${q}`;
      await sendCachedJson(req, res, cacheKey, 300, 60, async () => getDirectoryData(type, q));
    } catch (error) {
      console.error('Directory error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to load directory' });
    }
  });

  app.post('/api/pets', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const dateOfBirth = String(req.body?.dateOfBirth || '').trim();
      const species = String(req.body?.species || '').trim();
      if (!name || !dateOfBirth || !species) {
        res.status(400).json({ error: 'Name, date of birth, and species are required' });
        return;
      }

      const pet = await createPetRecord(session.ownerId, {
        name,
        dateOfBirth,
        species,
        breed: String(req.body?.breed || '').trim() || 'Unknown',
        gender: String(req.body?.gender || '').trim() || 'Unknown',
        microchip: String(req.body?.microchip || '').trim() || 'N/A',
        avatar: String(req.body?.avatar || '').trim(),
      });

      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.status(201).json({ pet });
    } catch (error) {
      console.error('Create pet error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to save pet' });
    }
  });

  app.put('/api/pets/:id', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const dateOfBirth = String(req.body?.dateOfBirth || '').trim();
      const species = String(req.body?.species || '').trim();
      if (!name || !dateOfBirth || !species) {
        res.status(400).json({ error: 'Name, date of birth, and species are required' });
        return;
      }

      const pet = await updatePetRecord(req.params.id, session.ownerId, {
        name,
        dateOfBirth,
        species,
        breed: String(req.body?.breed || '').trim() || 'Unknown',
        gender: String(req.body?.gender || '').trim() || 'Unknown',
        microchip: String(req.body?.microchip || '').trim() || 'N/A',
        avatar: String(req.body?.avatar || '').trim(),
      });

      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.json({ pet });
    } catch (error) {
      console.error('Update pet error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update pet' });
    }
  });

  app.delete('/api/pets/:id', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      await deletePetRecord(req.params.id, session.ownerId);
      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.json({ deleted: true, id: req.params.id });
    } catch (error) {
      console.error('Delete pet error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete pet' });
    }
  });

  app.post('/api/vaccines/administer', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const { vaccineId, petId, manufacturerId, manufacturerName, date, lot, batch, clinic, vet, doseIndex, historyItemId } = req.body || {};
      if (!vaccineId || !petId || !date) {
        res.status(400).json({ error: 'vaccineId, petId, and date are required' });
        return;
      }

      const result = await administerVaccineRecord(session.ownerId, {
        vaccineId: String(vaccineId),
        petId: String(petId),
        manufacturerId: manufacturerId ? String(manufacturerId) : undefined,
        manufacturerName: manufacturerName ? String(manufacturerName) : undefined,
        date: String(date),
        lot: lot ? String(lot) : undefined,
        batch: batch ? String(batch) : undefined,
        clinic: clinic ? String(clinic) : undefined,
        vet: vet ? String(vet) : undefined,
        doseIndex: typeof doseIndex === 'number' ? doseIndex : Number(doseIndex || 0),
        historyItemId: historyItemId ? String(historyItemId) : undefined,
      });

      if (!result) {
        res.status(404).json({ error: 'Vaccine or pet not found' });
        return;
      }

      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.json({ success: true, historyId: result.historyId, revaccinated: result.revaccinated });
    } catch (error) {
      const msg = (error as Error).message || 'Failed to administer vaccine';
      if (msg.includes('Duplicate vaccination')) {
        res.status(409).json({ error: msg });
        return;
      }
      if (
        (error as Error)?.name === 'DomainValidationError' ||
        msg.includes('birth date') ||
        msg.includes('not eligible') ||
        msg.includes('administration date') ||
        msg.includes('Dose index')
      ) {
        res.status(400).json({ error: msg });
        return;
      }
      console.error('Administer vaccine error:', error);
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/vaccines/history/:historyId', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const result = await deleteVaccineHistoryRecord(req.params.historyId, session.ownerId);
      if (!result) {
        res.status(404).json({ error: 'Vaccination record not found' });
        return;
      }

      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.json(result);
    } catch (error) {
      console.error('Delete vaccine history error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete vaccination record' });
    }
  });

  app.delete('/api/vaccines/history/:historyId/doses/:doseIndex', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const doseIndex = Number(req.params.doseIndex);
      if (!Number.isInteger(doseIndex) || doseIndex < 0) {
        res.status(400).json({ error: 'Invalid dose index' });
        return;
      }

      const result = await deleteVaccineDoseRecord(req.params.historyId, doseIndex, session.ownerId);
      if (!result) {
        res.status(404).json({ error: 'Vaccination dose record not found' });
        return;
      }

      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.json(result);
    } catch (error) {
      if ((error as Error)?.name === 'DomainValidationError') {
        res.status(400).json({ error: (error as Error).message });
        return;
      }
      console.error('Delete vaccine dose error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete vaccine dose' });
    }
  });

  app.get('/api/vaccine-card/:petId', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).send('Unauthorized');
        return;
      }

      const pet = await getPetForOwner(req.params.petId, session.ownerId);
      if (!pet) {
        res.status(404).send('Pet not found');
        return;
      }

      const historyIdFilter = String(req.query.historyId || '').trim();
      const { historyRows } = await buildVaccinationSummary(req.params.petId, historyIdFilter);
      if (historyIdFilter && historyRows.length === 0) {
        res.status(404).send('Vaccine record not found');
        return;
      }
      const token = await ensureActiveShareToken(req.params.petId, session.ownerId, historyIdFilter);
      res.setHeader('X-Animed-Share-Token', token);
      const verifyUrl = `${computeRequestOrigin(req)}/verify/${token}`;

      const site = await getSiteSettings();
      await streamVaccineCardPdf(
        res,
        pet,
        { name: session.name, email: session.email, phone: session.phone },
        historyRows,
        verifyUrl,
        {
          singleVaccineMode: Boolean(historyIdFilter),
          appName: site.appName,
          pdfRegistryLabel: site.pdfRegistryLabel,
        }
      );
    } catch (error) {
      console.error('Vaccine card PDF error:', error);
      res.status(500).send('Failed to generate vaccine card PDF');
    }
  });

  app.post('/api/vaccine-card/:petId/share', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const pet = await getPetForOwner(req.params.petId, session.ownerId);
      if (!pet) {
        res.status(404).json({ error: 'Pet not found' });
        return;
      }

      const historyId = String(req.body?.historyId || '').trim();
      const regenerate = Boolean(req.body?.regenerate);

      const { token, expiresAt, scanCount } = await getOrRotateShareLink(
        req.params.petId,
        session.ownerId,
        historyId,
        regenerate
      );
      const summary = await buildVaccinationSummary(req.params.petId, historyId);
      const shareUrl = `${computeRequestOrigin(req)}/verify/${token}`;

      res.json({
        token,
        shareUrl,
        expiresAt,
        scanCount,
        historyId: historyId || null,
        ownerDisplayName: session.name,
        pet: {
          id: pet.id,
          name: pet.name,
          species: pet.species,
          breed: pet.breed,
          gender: pet.gender,
          dateOfBirth: pet.dateOfBirth,
          microchip: pet.microchip,
          avatar: pet.avatar || getSpeciesDefaultAvatar(pet.species),
        },
        summary: {
          overallStatus: summary.overallStatus,
          overallLabel: summary.overallLabel,
          counts: summary.counts,
        },
        records: summary.records,
      });
    } catch (error) {
      console.error('Share QR error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to generate QR share link' });
    }
  });

  app.delete('/api/vaccine-card/:petId/share', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const historyId = String(req.query.historyId || '').trim();
      await revokeShareLinks(req.params.petId, session.ownerId, historyId);
      res.json({ revoked: true });
    } catch (error) {
      console.error('Revoke QR error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to revoke QR link' });
    }
  });

  app.get('/api/verify/:token', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await lookupVerifiedShareData(req.params.token);
      if (!resolved) {
        res.status(404).json({ error: 'Verification link is invalid, revoked, or expired.' });
        return;
      }

      res.json({
        verified: true,
        certificateId: `CARD-${resolved.pet.id.toUpperCase()}`,
        token: resolved.token,
        expiresAt: resolved.expiresAt,
        scanCount: resolved.scanCount,
        pet: resolved.pet,
        owner: resolved.owner,
        summary: resolved.summary,
        records: resolved.records,
      });
    } catch (error) {
      console.error('API verify error:', error);
      res.status(500).json({ error: 'Failed to verify vaccination record' });
    }
  });

  app.get('/verify/:token/pdf', async (req, res) => {
    try {
      const resolved = await lookupVerifiedShareData(req.params.token);
      if (!resolved) {
        res.status(404).send('Verification link is invalid, revoked, or expired.');
        return;
      }

      const verifyUrl = `${computeRequestOrigin(req)}/verify/${resolved.token}`;
      const site = await getSiteSettings();
      await streamVaccineCardPdf(
        res,
        resolved.pet,
        { name: resolved.owner.name, phone: resolved.owner.phone, email: 'Verified via QR Pass' },
        resolved.historyRows,
        verifyUrl,
        { appName: site.appName, pdfRegistryLabel: site.pdfRegistryLabel }
      );
    } catch (error) {
      console.error('Verify PDF error:', error);
      res.status(500).send('Failed to generate verification PDF');
    }
  });

  app.get('/verify/:token', async (req, res) => {
    try {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      const [resolved, site] = await Promise.all([lookupVerifiedShareData(req.params.token), getSiteSettings()]);
      const brandLabel = escapeHtml(site.appName || 'AniMed+');
      if (!resolved) {
        res.status(404).send(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${brandLabel} Verification Unavailable</title><link href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;700;800&display=swap" rel="stylesheet"></head><body style="margin:0;font-family:'Outfit',sans-serif;background:#F8FAFC;color:#0F172A;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:1.5rem;"><div style="background:#FFF;border:1.5px solid #E2E8F0;border-radius:20px;padding:2rem;max-width:420px;width:100%;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,0.08);"><div style="width:64px;height:64px;border-radius:18px;background:#FEF2F2;color:#EF4444;display:flex;align-items:center;justify-content:center;font-size:1.75rem;margin:0 auto 1rem;">!</div><h1 style="margin:0 0 0.5rem;font-size:1.25rem;font-weight:800;">QR Pass Expired or Revoked</h1><p style="margin:0;color:#64748B;font-size:0.92rem;line-height:1.5;">Ask the pet owner to generate a fresh QR vaccination share code from their ${brandLabel} app.</p></div></body></html>`);
        return;
      }

      await incrementShareScanCount(resolved.token);

      const statusStyleMap: Record<string, { bg: string; fg: string; border: string }> = {
        protected: { bg: '#ECFDF5', fg: '#047857', border: '#A7F3D0' },
        partial: { bg: '#EFF6FF', fg: '#1D4ED8', border: '#BFDBFE' },
        overdue: { bg: '#FEF2F2', fg: '#DC2626', border: '#FECACA' },
        expired: { bg: '#FEF2F2', fg: '#DC2626', border: '#FECACA' },
        none: { bg: '#F1F5F9', fg: '#475569', border: '#CBD5E1' },
      };
      const st = statusStyleMap[resolved.summary.overallStatus] || statusStyleMap.none;
      const petAvatar = escapeHtml(resolved.pet.avatar || getSpeciesDefaultAvatar(resolved.pet.species));
      const pdfHref = `/verify/${encodeURIComponent(resolved.token)}/pdf`;

      const recordsHtml =
        resolved.records.length === 0
          ? `<div style="background:#F8FAFC;border:1.5px solid #E2E8F0;border-radius:14px;padding:1.25rem;text-align:center;color:#64748B;font-size:0.9rem;">No vaccination records have been logged yet.</div>`
          : resolved.records
              .map((rec) => {
                const badgeColor =
                  rec.status === 'expired'
                    ? 'background:#FEF2F2;color:#DC2626;'
                    : rec.status === 'running'
                    ? 'background:#EFF6FF;color:#2563EB;'
                    : 'background:#ECFDF5;color:#059669;';
                const statusLabel =
                  rec.status === 'expired' ? 'EXPIRED' : rec.status === 'running' ? `RUNNING (${rec.doseNumber}/${rec.totalDoses})` : 'PROTECTED';
                const dosesHtml = rec.doses
                  .map((d) => {
                    const dBadge =
                      d.status === 'overdue'
                        ? 'background:#FEF2F2;color:#DC2626;'
                        : d.status === 'scheduled'
                        ? 'background:#FEF3C7;color:#D97706;'
                        : 'background:#ECFDF5;color:#059669;';
                    const dMeta = [
                      d.givenDate ? `Given: ${d.givenDate}` : `Due: ${d.dueDate || '-'}`,
                      d.vetName ? `Vet: ${d.vetName}` : '',
                      d.batchNo ? `Batch: ${d.batchNo}` : '',
                    ]
                      .filter(Boolean)
                      .map(escapeHtml)
                      .join(' &middot; ');
                    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.45rem 0.65rem;background:#F8FAFC;border-radius:10px;font-size:0.78rem;margin-top:0.4rem;"><div><strong>Dose ${d.doseNum}</strong> <span style="color:#64748B;">${dMeta}</span></div><span style="padding:0.18rem 0.55rem;border-radius:999px;font-weight:700;text-transform:uppercase;font-size:0.68rem;${dBadge}">${escapeHtml(d.status)}</span></div>`;
                  })
                  .join('');

                return `<div style="background:#FFF;border:1.5px solid #E2E8F0;border-radius:16px;padding:1rem;margin-bottom:0.75rem;box-shadow:0 2px 8px rgba(15,23,42,0.04);">
                  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.6rem;">
                    <div>
                      <div style="font-weight:800;font-size:1rem;color:#0F172A;">${escapeHtml(rec.vaccineName)}</div>
                      <div style="font-size:0.8rem;color:#64748B;font-weight:600;margin-top:0.15rem;">${escapeHtml(rec.manufacturerName)} &middot; ${escapeHtml(rec.clinicName)}</div>
                    </div>
                    <span style="padding:0.25rem 0.65rem;border-radius:999px;font-size:0.72rem;font-weight:800;white-space:nowrap;${badgeColor}">${escapeHtml(statusLabel)}</span>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:0.75rem;font-size:0.78rem;color:#475569;margin-top:0.6rem;font-weight:600;">
                    <span>Given: <strong>${escapeHtml(rec.givenDate || '-')}</strong></span>
                    <span>Expires: <strong>${escapeHtml(rec.expiryDate || '-')}</strong></span>
                  </div>
                  ${dosesHtml}
                </div>`;
              })
              .join('');

      res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>${escapeHtml(resolved.pet.name)} · ${brandLabel} Verified Vaccination Status</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
</head>
<body style="margin:0;font-family:'Outfit',-apple-system,BlinkMacSystemFont,sans-serif;background:linear-gradient(180deg,#FFF0EB 0%,#F8FAFC 35%,#F1F5F9 100%);color:#0F172A;min-height:100vh;padding:1rem;">
  <div style="max-width:540px;margin:0 auto 2rem;">
    <div style="background:linear-gradient(135deg,#FF6B4A 0%,#FF8E72 100%);color:#FFF;border-radius:20px;padding:1.25rem;box-shadow:0 10px 28px rgba(255,107,74,0.28);margin-bottom:1rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
        <div style="font-weight:900;font-size:1.15rem;">${brandLabel} Vet Pass</div>
        <span style="background:rgba(255,255,255,0.22);padding:0.25rem 0.7rem;border-radius:999px;font-size:0.72rem;font-weight:800;">VERIFIED RECORD</span>
      </div>
      <div style="font-size:0.78rem;opacity:0.92;margin-top:0.35rem;font-weight:600;">Certificate ID: CARD-${escapeHtml(resolved.pet.id.toUpperCase())} &middot; Checked ${todayISO()}</div>
    </div>

    <div style="background:${st.bg};border:1.5px solid ${st.border};color:${st.fg};border-radius:16px;padding:0.9rem 1rem;margin-bottom:1rem;display:flex;align-items:center;justify-content:space-between;gap:0.75rem;">
      <div>
        <div style="font-size:0.7rem;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;opacity:0.85;">Overall Vaccination Status</div>
        <div style="font-size:1.05rem;font-weight:800;margin-top:0.1rem;">${escapeHtml(resolved.summary.overallLabel)}</div>
      </div>
      <div style="text-align:right;font-size:0.78rem;font-weight:700;">
        <div>${resolved.summary.counts.completed} Completed</div>
        <div>${resolved.summary.counts.running} Running &middot; ${resolved.summary.counts.expired} Expired</div>
      </div>
    </div>

    <div style="background:#FFF;border:1.5px solid #E2E8F0;border-radius:20px;padding:1.15rem;margin-bottom:1rem;box-shadow:0 4px 12px rgba(15,23,42,0.05);">
      <div style="display:flex;align-items:center;gap:0.9rem;">
        <img src="${petAvatar}" alt="${escapeHtml(resolved.pet.name)}" style="width:68px;height:68px;border-radius:16px;object-fit:cover;border:2px solid #FFF0EB;flex-shrink:0;">
        <div style="min-width:0;flex:1;">
          <div style="font-weight:900;font-size:1.25rem;color:#0F172A;">${escapeHtml(resolved.pet.name)}</div>
          <div style="font-size:0.85rem;color:#64748B;font-weight:600;">${escapeHtml(resolved.pet.species)} &middot; ${escapeHtml(resolved.pet.breed)}</div>
          <div style="font-size:0.78rem;color:#475569;font-weight:600;margin-top:0.2rem;">Gender: ${escapeHtml(resolved.pet.gender)} &middot; DOB: ${escapeHtml(resolved.pet.dateOfBirth)}</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;margin-top:0.9rem;padding-top:0.85rem;border-top:1px solid #F1F5F9;font-size:0.8rem;">
        <div><span style="color:#64748B;">Microchip:</span><br><strong>${escapeHtml(resolved.pet.microchip || 'N/A')}</strong></div>
        <div><span style="color:#64748B;">Owner:</span><br><strong>${escapeHtml(resolved.owner.name)}</strong> (${escapeHtml(resolved.owner.phone || 'N/A')})</div>
      </div>
    </div>

    <div style="font-weight:800;font-size:1rem;margin:0 0 0.65rem 0.25rem;">Immunization Records (${resolved.records.length})</div>
    ${recordsHtml}

    <a href="${pdfHref}" style="display:block;text-align:center;text-decoration:none;background:linear-gradient(135deg,#FF6B4A 0%,#FF8E72 100%);color:#FFF;padding:0.9rem 1.25rem;border-radius:14px;font-weight:800;font-size:0.95rem;box-shadow:0 6px 18px rgba(255,107,74,0.3);margin-top:1rem;">Download Official PDF Certificate</a>
  </div>
</body>
</html>`);
    } catch (error) {
      console.error('Verify page error:', error);
      res.status(500).send('Unable to verify vaccination record right now.');
    }
  });

  app.post('/api/appointments', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const { type, targetId } = req.body || {};
      if (!['clinic', 'doctor'].includes(type) || !targetId) {
        res.status(400).json({ error: 'Invalid appointment target' });
        return;
      }

      const appointment = await createAppointmentRecord(session.ownerId, String(type), String(targetId));
      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.status(201).json({ appointment });
    } catch (error) {
      console.error('Appointment error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to book appointment' });
    }
  });

  app.post('/api/reviews', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const { type, targetId, doctorId, rating, text } = req.body || {};
      const numRating = Number(rating);
      const cleanText = String(text || '').trim();
      const cleanDoctorId = String(doctorId || '').trim();
      if (!['clinic', 'doctor'].includes(type) || !targetId || !(numRating >= 1 && numRating <= 5) || !cleanText) {
        res.status(400).json({ error: 'Valid rating (1-5) and review text are required' });
        return;
      }
      if (type === 'clinic' && !cleanDoctorId) {
        res.status(400).json({ error: 'Please select a doctor to review' });
        return;
      }

      const review = await addReviewRecord(
        { ownerId: session.ownerId, name: session.name, avatar: session.avatar },
        {
          type: String(type),
          targetId: String(targetId),
          doctorId: cleanDoctorId || undefined,
          rating: numRating,
          text: cleanText,
        }
      );
      invalidateCachePrefix('directory_');
      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.status(201).json({ review });
    } catch (error) {
      if ((error as Error)?.name === 'DomainValidationError') {
        res.status(400).json({ error: (error as Error).message });
        return;
      }
      console.error('Review error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to submit review' });
    }
  });

  app.put('/api/reviews/:id', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const reviewId = Number(req.params.id);
      const numRating = Number(req.body?.rating);
      const cleanText = String(req.body?.text || '').trim();
      if (!Number.isInteger(reviewId) || reviewId <= 0 || !(numRating >= 1 && numRating <= 5) || !cleanText) {
        res.status(400).json({ error: 'Valid review ID, rating (1-5), and review text are required' });
        return;
      }

      const review = await updateReviewRecord(session.ownerId, reviewId, {
        rating: numRating,
        text: cleanText,
        name: session.name,
        avatar: session.avatar,
      });
      if (!review) {
        res.status(404).json({ error: 'Review not found or access denied' });
        return;
      }

      invalidateCachePrefix('directory_');
      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.json({ review });
    } catch (error) {
      console.error('Update review error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update review' });
    }
  });

  app.delete('/api/reviews/:id', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const reviewId = Number(req.params.id);
      if (!Number.isInteger(reviewId) || reviewId <= 0) {
        res.status(400).json({ error: 'Invalid review ID' });
        return;
      }

      const deleted = await deleteReviewRecord(session.ownerId, reviewId);
      if (!deleted) {
        res.status(404).json({ error: 'Review not found or access denied' });
        return;
      }

      invalidateCachePrefix('directory_');
      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.json({ deleted: true, id: reviewId });
    } catch (error) {
      console.error('Delete review error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete review' });
    }
  });

  app.post('/api/campaigns/join', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const campaignId = String(req.body?.campaignId || '').trim();
      if (!campaignId) {
        res.status(400).json({ error: 'campaignId is required' });
        return;
      }

      const joined = await joinCampaignRecord(session.ownerId, campaignId);
      if (!joined) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
      }

      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      res.status(201).json({ registered: true, campaignId });
    } catch (error) {
      console.error('Join campaign error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to register for campaign' });
    }
  });

  app.post('/api/support', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const reason = String(req.body?.reason || '').trim();
      const message = String(req.body?.message || '').trim();
      if (!reason || reason.length > 120) {
        res.status(400).json({ error: 'Please select a valid support reason.' });
        return;
      }
      if (!message || message.length < 5) {
        res.status(400).json({ error: 'Please describe your issue in at least 5 characters.' });
        return;
      }
      if (message.length > 2000) {
        res.status(400).json({ error: 'Problem description is too long (max 2000 characters).' });
        return;
      }

      const ticket = await createSupportTicketRecord(session.ownerId, reason, message);
      res.status(201).json({ ticket });
    } catch (error) {
      console.error('Support ticket error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to submit support request' });
    }
  });

  app.put('/api/owner', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim();
      if (!name || !email) {
        res.status(400).json({ error: 'Name and email are required' });
        return;
      }

      const phone = String(req.body?.phone || '').trim() || 'Not provided';
      const division = String(req.body?.division || '').trim();
      const district = String(req.body?.district || '').trim();
      const upazila = String(req.body?.upazila || '').trim();
      const rawPostOffice = String(req.body?.postOffice || '').trim();
      const postOfficeMatch = rawPostOffice.match(/^(.+?)\s*\((\d{4})\)$/);
      const postOffice = postOfficeMatch
        ? `${postOfficeMatch[1].trim()} - ${postOfficeMatch[2]}`
        : rawPostOffice.replace(/^(.+?)\s*-\s*(\d{4})$/, (_, a, b) => `${String(a).trim()} - ${b}`);
      const structuredParts = [postOffice, upazila, district, division].filter(Boolean);
      const location =
        structuredParts.length > 0
          ? structuredParts.join(', ')
          : String(req.body?.location || '').trim() || 'Not provided';
      const rawAvatar = typeof req.body?.avatar === 'string' ? req.body.avatar.trim() : session.avatar;
      const avatar = rawAvatar || '';

      const updated = await updateOwnerProfile(session.ownerId, {
        name,
        email,
        phone,
        location,
        division,
        district,
        upazila,
        postOffice,
        avatar,
      });
      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      invalidateCachePrefix('directory_');
      res.json({
        owner: {
          id: session.ownerId,
          name: updated?.name || name,
          email: updated?.email || email,
          phone: updated?.phone || phone,
          location: updated?.location || location,
          division: updated?.division ?? division,
          district: updated?.district ?? district,
          upazila: updated?.upazila ?? upazila,
          postOffice: updated?.postOffice ?? postOffice,
          avatar: updated?.avatar || avatar,
          authProvider: session.authProvider,
        },
      });
    } catch (error) {
      console.error('Update owner error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update profile' });
    }
  });

  app.put('/api/owner/password', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');

      if (newPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters' });
        return;
      }
      if (confirmPassword && newPassword !== confirmPassword) {
        res.status(400).json({ error: 'New password and confirmation do not match' });
        return;
      }

      const result = await changeOwnerPassword(session.ownerId, currentPassword, newPassword);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }

      res.json({ updated: true });
    } catch (error) {
      console.error('Change password error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update password' });
    }
  });

  app.delete('/api/owner', async (req, res) => {
    try {
      const session = await getActiveSession(req, res);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }

      const password = String(req.body?.password || '');
      const result = await verifyAndDeleteOwnerAccount(session.ownerId, password);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }

      invalidateCachePrefix(`bootstrap_${session.ownerId}`);
      clearAuthCookie(req, res, SESSION_COOKIE, true);
      res.cookie('animed_logged_out', '1', getCookieOpts(req, SESSION_TTL_MS, true));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ deleted: true });
    } catch (error) {
      console.error('Delete owner error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete account' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const sid = String(req.header('x-animed-session') || req.cookies?.[SESSION_COOKIE] || '').trim();
      if (sid) {
        const sess = await findActiveSession(sid);
        if (sess) invalidateCachePrefix(`bootstrap_${sess.ownerId}`);
        await deleteSessionById(sid);
      }
      clearAuthCookie(req, res, SESSION_COOKIE, true);
      res.cookie('animed_logged_out', '1', getCookieOpts(req, SESSION_TTL_MS, true));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ loggedOut: true, authenticated: false });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({ error: 'Logout failed' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required' });
        return;
      }

      const owner = await findOwnerByEmailCaseInsensitive(email);
      if (!owner || !verifyPassword(password, owner.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      if (owner.status === 'suspended') {
        res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
        return;
      }

      const sess = await issueSession(req, res, owner.id);
      res.json({
        authenticated: true,
        sessionToken: sess.sessionId,
        owner: {
          id: sess.ownerId,
          name: sess.name,
          email: sess.email,
          phone: sess.phone,
          location: sess.location,
          division: sess.division,
          district: sess.district,
          upazila: sess.upazila,
          postOffice: sess.postOffice,
          avatar: sess.avatar,
          authProvider: sess.authProvider,
        },
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: (error as Error).message || 'Sign in failed' });
    }
  });

  app.post('/api/auth/google', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const idToken = String(req.body?.idToken || '').trim();
      if (!idToken) {
        res.status(400).json({ error: 'Google ID token is required' });
        return;
      }

      let verifiedUser: {
        uid: string;
        email: string;
        emailVerified: boolean;
        displayName: string;
        photoUrl: string;
      } | null = null;

      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        if (decoded?.email) {
          verifiedUser = {
            uid: decoded.uid,
            email: String(decoded.email).trim(),
            emailVerified: Boolean(decoded.email_verified),
            displayName: String(decoded.name || '').trim(),
            photoUrl: String(decoded.picture || '').trim(),
          };
        }
      } catch {
        // Fallback to Firebase REST API lookup / x509 certificate verification if Admin ADC is unavailable
      }

      if (!verifiedUser && firebaseProjectConfig.apiKey) {
        try {
          const verifyResp = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseProjectConfig.apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken }),
            }
          );
          if (verifyResp.ok) {
            const verifyData = (await verifyResp.json()) as {
              users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; displayName?: string; photoUrl?: string }>;
            };
            const u = verifyData.users?.[0];
            if (u?.email) {
              verifiedUser = {
                uid: String(u.localId || ''),
                email: String(u.email).trim(),
                emailVerified: u.emailVerified !== false,
                displayName: String(u.displayName || '').trim(),
                photoUrl: String(u.photoUrl || '').trim(),
              };
            }
          }
        } catch {
          // Fallback to local x509 verification
        }
      }

      if (!verifiedUser) {
        try {
          const localClaims = await verifyFirebaseIdTokenLocal(idToken, firebaseProjectConfig.projectId);
          if (localClaims.email) {
            verifiedUser = {
              uid: localClaims.uid,
              email: localClaims.email,
              emailVerified: localClaims.emailVerified,
              displayName: String(localClaims.name || '').trim(),
              photoUrl: String(localClaims.picture || '').trim(),
            };
          }
        } catch (err) {
          res.status(401).json({ error: (err as Error).message || 'Unable to verify Google account with Firebase' });
          return;
        }
      }

      if (!verifiedUser?.email) {
        res.status(401).json({ error: 'Google account did not provide a verified email address' });
        return;
      }

      const owner = await upsertGoogleOwner({
        firebaseUid: verifiedUser.uid,
        email: verifiedUser.email,
        displayName: verifiedUser.displayName,
        photoUrl: verifiedUser.photoUrl,
      });

      if (owner.status === 'suspended') {
        res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
        return;
      }

      const sess = await issueSession(req, res, owner.id);
      invalidateCachePrefix(`bootstrap_${owner.id}`);
      res.json({
        authenticated: true,
        sessionToken: sess.sessionId,
        owner: {
          id: sess.ownerId,
          name: sess.name,
          email: sess.email,
          phone: sess.phone,
          location: sess.location,
          division: sess.division,
          district: sess.district,
          upazila: sess.upazila,
          postOffice: sess.postOffice,
          avatar: sess.avatar,
          authProvider: sess.authProvider,
        },
      });
    } catch (error) {
      console.error('Google auth error:', error);
      res.status(500).json({ error: (error as Error).message || 'Google sign in failed' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const site = await getSiteSettings();
      if (!site.allowRegistration) {
        res.status(403).json({ error: 'New user registrations are temporarily disabled by the administrator.' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      const phone = String(req.body?.phone || '').trim() || 'Not provided';

      if (!name || !email || password.length < 6) {
        res.status(400).json({ error: 'Full name, valid email, and password (min 6 chars) are required' });
        return;
      }

      const created = await createManualOwner({ name, email, phone, password });
      if (!created) {
        res.status(409).json({ error: 'An account with this email already exists' });
        return;
      }

      const sess = await issueSession(req, res, created.id);
      res.status(201).json({
        authenticated: true,
        sessionToken: sess.sessionId,
        owner: {
          id: sess.ownerId,
          name: sess.name,
          email: sess.email,
          phone: sess.phone,
          location: sess.location,
          division: sess.division,
          district: sess.district,
          upazila: sess.upazila,
          postOffice: sess.postOffice,
          avatar: sess.avatar,
          authProvider: sess.authProvider,
        },
      });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ error: (error as Error).message || 'Account creation failed' });
    }
  });

  // ==================== ADMIN PORTAL API ROUTES ====================

  app.post('/api/admin/auth/login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        res.status(400).json({ error: 'Admin email and password are required' });
        return;
      }

      const admin = await findAdminByEmailCaseInsensitive(email);
      if (!admin || !verifyPassword(password, admin.passwordHash)) {
        res.status(401).json({ error: 'Invalid admin email or password.' });
        return;
      }

      const sess = await issueAdminSession(req, res, admin.id);
      res.json({
        authenticated: true,
        sessionToken: sess.sessionId,
        admin: {
          id: sess.adminId,
          name: sess.name,
          email: sess.email,
          role: sess.role,
        },
      });
    } catch (error) {
      console.error('Admin login error:', error);
      res.status(500).json({ error: (error as Error).message || 'Admin sign in failed' });
    }
  });

  app.post('/api/admin/auth/logout', async (req, res) => {
    try {
      const sid = String(req.header('x-animed-admin-session') || req.cookies?.[ADMIN_SESSION_COOKIE] || '').trim();
      if (sid) {
        await deleteAdminSessionById(sid);
      }
      clearAuthCookie(req, res, ADMIN_SESSION_COOKIE, true);
      res.cookie('animed_admin_logged_out', '1', getCookieOpts(req, SESSION_TTL_MS, true));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ loggedOut: true, authenticated: false });
    } catch (error) {
      console.error('Admin logout error:', error);
      res.status(500).json({ error: 'Admin logout failed' });
    }
  });

  app.get('/api/admin/bootstrap', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        const siteSettings = await getSiteSettings();
        res.json({
          authenticated: false,
          devAdminHint: { email: DEFAULT_DEV_ADMIN.email, password: DEFAULT_DEV_ADMIN.password },
          siteSettings,
        });
        return;
      }

      const data = await getAdminDashboardBootstrap();
      res.json({
        authenticated: true,
        sessionToken: adminSess.sessionId,
        admin: {
          id: adminSess.adminId,
          name: adminSess.name,
          email: adminSess.email,
          role: adminSess.role,
        },
        ...data,
      });
    } catch (error) {
      console.error('Admin bootstrap error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to load admin console' });
    }
  });

  app.get('/api/admin/site-settings', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const siteSettings = await getSiteSettings();
      res.json({ siteSettings });
    } catch (error) {
      console.error('Admin get site settings error:', error);
      res.status(500).json({ error: 'Failed to load settings' });
    }
  });

  app.put('/api/admin/site-settings', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }

      const body = req.body || {};
      const logoCheck = sanitizeAdminVaccineImage(body.appLogo);
      if (!logoCheck.ok) {
        res.status(400).json({ error: logoCheck.error });
        return;
      }

      const updated = await adminUpdateSiteSettings({
        appName: typeof body.appName === 'string' ? body.appName : undefined,
        appSubtitle: typeof body.appSubtitle === 'string' ? body.appSubtitle : undefined,
        appLogo: logoCheck.value,
        aboutTitle: typeof body.aboutTitle === 'string' ? body.aboutTitle : undefined,
        aboutSubtitle: typeof body.aboutSubtitle === 'string' ? body.aboutSubtitle : undefined,
        aboutMission: typeof body.aboutMission === 'string' ? body.aboutMission : undefined,
        aboutFeatures: Array.isArray(body.aboutFeatures) ? body.aboutFeatures : undefined,
        aboutStandardsTitle: typeof body.aboutStandardsTitle === 'string' ? body.aboutStandardsTitle : undefined,
        aboutStandardsText: typeof body.aboutStandardsText === 'string' ? body.aboutStandardsText : undefined,
        privacySubtitle: typeof body.privacySubtitle === 'string' ? body.privacySubtitle : undefined,
        privacySections: Array.isArray(body.privacySections) ? body.privacySections : undefined,
        termsSubtitle: typeof body.termsSubtitle === 'string' ? body.termsSubtitle : undefined,
        termsSections: Array.isArray(body.termsSections) ? body.termsSections : undefined,
        contactEmail: typeof body.contactEmail === 'string' ? body.contactEmail : undefined,
        contactWhatsapp: typeof body.contactWhatsapp === 'string' ? body.contactWhatsapp : undefined,
        contactFacebook: typeof body.contactFacebook === 'string' ? body.contactFacebook : undefined,
        contactPhone: typeof body.contactPhone === 'string' ? body.contactPhone : undefined,
        contactAddress: typeof body.contactAddress === 'string' ? body.contactAddress : undefined,
        pdfRegistryLabel: typeof body.pdfRegistryLabel === 'string' ? body.pdfRegistryLabel : undefined,
        allowRegistration: typeof body.allowRegistration === 'boolean' ? body.allowRegistration : undefined,
      });

      invalidateCachePrefix('bootstrap_');
      res.json({ siteSettings: updated });
    } catch (error) {
      console.error('Admin update site settings error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update settings' });
    }
  });

  app.post('/api/admin/site-settings/reset', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const siteSettings = await adminResetSiteSettings();
      invalidateCachePrefix('bootstrap_');
      res.json({ siteSettings });
    } catch (error) {
      console.error('Admin reset site settings error:', error);
      res.status(500).json({ error: 'Failed to reset settings' });
    }
  });

  app.put('/api/admin/profile', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || adminSess.name || '').trim();
      const email = String(req.body?.email || adminSess.email || '').trim();
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;
      if (!name || !email) {
        res.status(400).json({ error: 'Admin name and email are required' });
        return;
      }
      if (newPassword && newPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters' });
        return;
      }
      if (newPassword && confirmPassword !== undefined && newPassword !== confirmPassword) {
        res.status(400).json({ error: 'New password and confirmation do not match' });
        return;
      }
      const result = await adminUpdateProfileAndPassword(adminSess.adminId, {
        name,
        email,
        currentPassword: currentPassword || undefined,
        newPassword: newPassword || undefined,
      });
      if (result.conflict) {
        res.status(409).json({ error: 'Another admin account already uses this email address' });
        return;
      }
      if (result.wrongPassword) {
        res.status(401).json({ error: 'Current password is incorrect' });
        return;
      }
      if (!result.admin) {
        res.status(404).json({ error: 'Admin account not found' });
        return;
      }
      res.json({ admin: result.admin });
    } catch (error) {
      console.error('Admin profile update error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update admin profile' });
    }
  });

  app.patch('/api/admin/support-tickets/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const status = String(req.body?.status || '').trim();
      if (!['open', 'in_progress', 'resolved'].includes(status)) {
        res.status(400).json({ error: 'Invalid support ticket status' });
        return;
      }
      const ticket = await adminUpdateSupportTicketStatus(req.params.id, status);
      if (!ticket) {
        res.status(404).json({ error: 'Support ticket not found' });
        return;
      }
      res.json({ ticket });
    } catch (error) {
      console.error('Admin update support ticket error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update support ticket' });
    }
  });

  function sanitizeAdminVaccineImage(raw: unknown): { ok: true; value: string | null | undefined } | { ok: false; error: string } {
    if (raw === undefined) return { ok: true, value: undefined };
    if (raw === null) return { ok: true, value: null };
    const clean = String(raw).trim();
    if (!clean) return { ok: true, value: null };
    if (clean.length > 1500000) {
      return { ok: false, error: 'Vaccine photo size is too large' };
    }
    const isDataImage = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(clean);
    const isHttpUrl = /^https?:\/\/\S+$/i.test(clean);
    if (!isDataImage && !isHttpUrl) {
      return { ok: false, error: 'Invalid vaccine photo format' };
    }
    return { ok: true, value: clean };
  }

  app.post('/api/admin/vaccines', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      if (!name) {
        res.status(400).json({ error: 'Vaccine name is required' });
        return;
      }
      const rawSpecies = req.body?.targetSpecies;
      const targetSpecies = Array.isArray(rawSpecies)
        ? rawSpecies.map((s: unknown) => String(s || '').trim()).filter(Boolean)
        : typeof rawSpecies === 'string' && rawSpecies.trim()
          ? rawSpecies.split(',').map((s) => s.trim()).filter(Boolean)
          : ['All'];

      const vaccine = await adminCreateVaccine({
        name,
        targetSpecies,
      });
      invalidateCachePrefix('bootstrap_');
      res.status(201).json({ vaccine });
    } catch (error) {
      console.error('Admin create vaccine error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to create vaccine' });
    }
  });

  app.put('/api/admin/vaccines/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      if (!name) {
        res.status(400).json({ error: 'Vaccine name is required' });
        return;
      }
      const rawSpecies = req.body?.targetSpecies;
      const targetSpecies =
        rawSpecies !== undefined
          ? Array.isArray(rawSpecies)
            ? rawSpecies.map((s: unknown) => String(s || '').trim()).filter(Boolean)
            : typeof rawSpecies === 'string' && rawSpecies.trim()
              ? rawSpecies.split(',').map((s) => s.trim()).filter(Boolean)
              : ['All']
          : undefined;

      const vaccine = await adminUpdateVaccine(req.params.id, {
        name,
        targetSpecies,
      });
      if (!vaccine) {
        res.status(404).json({ error: 'Vaccine not found' });
        return;
      }
      invalidateCachePrefix('bootstrap_');
      res.json({ vaccine });
    } catch (error) {
      console.error('Admin update vaccine error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update vaccine' });
    }
  });

  app.delete('/api/admin/vaccines/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const result = await adminDeleteVaccine(req.params.id);
      if (!result.deleted) {
        res.status(result.reason?.includes('already reference') ? 409 : 404).json({ error: result.reason });
        return;
      }
      invalidateCachePrefix('bootstrap_');
      res.json({ deleted: true });
    } catch (error) {
      console.error('Admin delete vaccine error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete vaccine' });
    }
  });

  app.post('/api/admin/manufacturers', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const vaccineId = String(req.body?.vaccineId || '').trim();
      const name = String(req.body?.name || '').trim();
      const tradeName = String(req.body?.tradeName || '').trim();
      const minPrice = Number(req.body?.minPrice ?? 0);
      const maxPrice = Number(req.body?.maxPrice ?? minPrice);
      const code = String(req.body?.code || '').trim();
      const minAgeDays = Number(req.body?.minAgeDays ?? 0);
      const intervalDays = Number(req.body?.intervalDays ?? 0);
      const totalDoses = Number(req.body?.totalDoses ?? 1);
      const validityPeriod = String(req.body?.validityPeriod || '1yr').trim();
      const rawDoseIntervals = req.body?.doseIntervals;
      const doseIntervals = Array.isArray(rawDoseIntervals)
        ? rawDoseIntervals.map((val: unknown) => {
            const num = Number(val);
            return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
          })
        : undefined;
      if (
        !vaccineId ||
        !name ||
        !Number.isFinite(minPrice) ||
        !Number.isFinite(maxPrice) ||
        !Number.isFinite(minAgeDays) ||
        !Number.isFinite(totalDoses) ||
        totalDoses < 1
      ) {
        res.status(400).json({ error: 'Vaccine ID, company name, valid price range, and dosage fields are required' });
        return;
      }
      const logoCheck = sanitizeAdminVaccineImage(req.body?.logo);
      if (!logoCheck.ok) {
        res.status(400).json({ error: logoCheck.error });
        return;
      }
      const brandPhotoCheck = sanitizeAdminVaccineImage(req.body?.brandPhoto);
      if (!brandPhotoCheck.ok) {
        res.status(400).json({ error: brandPhotoCheck.error });
        return;
      }
      const manufacturer = await adminCreateManufacturer({
        vaccineId,
        name,
        tradeName,
        minPrice,
        maxPrice,
        code,
        logo: logoCheck.value ?? null,
        brandPhoto: brandPhotoCheck.value ?? null,
        minAgeDays,
        intervalDays: Number.isFinite(intervalDays) ? intervalDays : 0,
        doseIntervals,
        totalDoses,
        validityPeriod,
      });
      if (!manufacturer) {
        res.status(404).json({ error: 'Target vaccine not found' });
        return;
      }
      invalidateCachePrefix('bootstrap_');
      res.status(201).json({ manufacturer });
    } catch (error) {
      console.error('Admin create manufacturer error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to create manufacturer' });
    }
  });

  app.put('/api/admin/manufacturers/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const tradeName = String(req.body?.tradeName || '').trim();
      const minPrice = Number(req.body?.minPrice ?? 0);
      const maxPrice = Number(req.body?.maxPrice ?? minPrice);
      const code = String(req.body?.code || '').trim();
      const minAgeDays = Number(req.body?.minAgeDays ?? 0);
      const intervalDays = Number(req.body?.intervalDays ?? 0);
      const totalDoses = Number(req.body?.totalDoses ?? 1);
      const validityPeriod = String(req.body?.validityPeriod || '1yr').trim();
      const rawDoseIntervals = req.body?.doseIntervals;
      const doseIntervals = Array.isArray(rawDoseIntervals)
        ? rawDoseIntervals.map((val: unknown) => {
            const num = Number(val);
            return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
          })
        : undefined;
      if (
        !name ||
        !code ||
        !Number.isFinite(minPrice) ||
        !Number.isFinite(maxPrice) ||
        !Number.isFinite(minAgeDays) ||
        !Number.isFinite(totalDoses) ||
        totalDoses < 1
      ) {
        res.status(400).json({ error: 'Company name, product code, price range, and valid dosage fields are required' });
        return;
      }
      const logoCheck = sanitizeAdminVaccineImage(req.body?.logo);
      if (!logoCheck.ok) {
        res.status(400).json({ error: logoCheck.error });
        return;
      }
      const brandPhotoCheck = sanitizeAdminVaccineImage(req.body?.brandPhoto);
      if (!brandPhotoCheck.ok) {
        res.status(400).json({ error: brandPhotoCheck.error });
        return;
      }
      const manufacturer = await adminUpdateManufacturer(req.params.id, {
        name,
        tradeName,
        minPrice,
        maxPrice,
        code,
        logo: logoCheck.value,
        brandPhoto: brandPhotoCheck.value,
        minAgeDays,
        intervalDays: Number.isFinite(intervalDays) ? intervalDays : 0,
        doseIntervals,
        totalDoses,
        validityPeriod,
      });
      if (!manufacturer) {
        res.status(404).json({ error: 'Manufacturer not found' });
        return;
      }
      invalidateCachePrefix('bootstrap_');
      res.json({ manufacturer });
    } catch (error) {
      console.error('Admin update manufacturer error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update manufacturer' });
    }
  });

  app.delete('/api/admin/manufacturers/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const deleted = await adminDeleteManufacturer(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Manufacturer not found' });
        return;
      }
      invalidateCachePrefix('bootstrap_');
      res.json({ deleted: true });
    } catch (error) {
      console.error('Admin delete manufacturer error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete manufacturer' });
    }
  });

  app.get('/api/admin/users/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const detail = await adminGetUserDetail(req.params.id);
      if (!detail) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      res.json(detail);
    } catch (error) {
      console.error('Admin user detail error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to fetch user detail' });
    }
  });

  app.post('/api/admin/users', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim();
      const phone = String(req.body?.phone || '').trim() || 'Not provided';
      const location = String(req.body?.location || '').trim() || 'Not provided';
      const password = String(req.body?.password || '');
      const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
      if (!name || !email || password.length < 6) {
        res.status(400).json({ error: 'Full name, email, and password (min 6 chars) are required' });
        return;
      }
      const created = await adminCreateUser({ name, email, phone, location, password, status });
      if (!created) {
        res.status(409).json({ error: 'A user with this email already exists' });
        return;
      }
      res.status(201).json({ user: created });
    } catch (error) {
      console.error('Admin create user error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to create user' });
    }
  });

  app.put('/api/admin/users/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim();
      const phone = String(req.body?.phone || '').trim() || 'Not provided';
      const location = String(req.body?.location || '').trim() || 'Not provided';
      const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
      const newPassword = String(req.body?.newPassword || '');
      if (!name || !email) {
        res.status(400).json({ error: 'Name and email are required' });
        return;
      }
      if (newPassword && newPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters' });
        return;
      }
      const result = await adminUpdateUser(req.params.id, {
        name,
        email,
        phone,
        location,
        status,
        newPassword: newPassword || undefined,
      });
      if (result.conflict) {
        res.status(409).json({ error: 'Another account already uses this email address' });
        return;
      }
      if (!result.user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      invalidateCachePrefix(`bootstrap_${req.params.id}`);
      res.json({ user: result.user });
    } catch (error) {
      console.error('Admin update user error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update user' });
    }
  });

  app.patch('/api/admin/users/:id/status', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
      const user = await adminSetUserStatus(req.params.id, status);
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      invalidateCachePrefix(`bootstrap_${req.params.id}`);
      res.json({ user });
    } catch (error) {
      console.error('Admin status update error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update user status' });
    }
  });

  app.delete('/api/admin/users/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const deleted = await adminDeleteUser(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      invalidateCachePrefix(`bootstrap_${req.params.id}`);
      res.json({ deleted: true });
    } catch (error) {
      console.error('Admin delete user error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete user' });
    }
  });

  app.post('/api/admin/clinics', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const address = String(req.body?.address || '').trim();
      if (!name || !address) {
        res.status(400).json({ error: 'Clinic name and address are required' });
        return;
      }
      const clinic = await adminCreateClinic({
        name,
        division: String(req.body?.division || 'Dhaka').trim(),
        district: String(req.body?.district || 'Dhaka').trim(),
        upazila: String(req.body?.upazila || 'Central').trim(),
        address,
        phone: String(req.body?.phone || '').trim(),
        email: String(req.body?.email || '').trim(),
        openHours: String(req.body?.openHours || '9:00 AM - 8:00 PM').trim(),
        isOpen: req.body?.isOpen !== false,
        services: Array.isArray(req.body?.services)
          ? req.body.services.map((s: unknown) => String(s).trim()).filter(Boolean)
          : String(req.body?.services || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
      });
      invalidateCachePrefix('directory_');
      res.status(201).json({ clinic });
    } catch (error) {
      console.error('Admin create clinic error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to create clinic' });
    }
  });

  app.delete('/api/admin/clinics/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const deleted = await adminDeleteClinic(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Clinic not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ deleted: true });
    } catch (error) {
      console.error('Admin delete clinic error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete clinic' });
    }
  });

  app.post('/api/admin/doctors', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const clinicId = String(req.body?.clinicId || '').trim();
      const name = String(req.body?.name || '').trim();
      if (!clinicId || !name) {
        res.status(400).json({ error: 'Doctor name and affiliated clinic are required' });
        return;
      }
      const doctor = await adminCreateDoctor({
        clinicId,
        name,
        specialty: String(req.body?.specialty || 'General Veterinarian').trim(),
        degree: String(req.body?.degree || 'DVM').trim(),
        university: String(req.body?.university || 'Bangladesh Agricultural University').trim(),
        experience: String(req.body?.experience || '5 years').trim(),
        status: String(req.body?.status || 'available').trim(),
        email: String(req.body?.email || '').trim(),
        whatsapp: String(req.body?.whatsapp || '').trim(),
        password: typeof req.body?.password === 'string' ? req.body.password : undefined,
      });
      if (!doctor) {
        res.status(404).json({ error: 'Selected clinic not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.status(201).json({ doctor });
    } catch (error) {
      if ((error as Error)?.name === 'DomainValidationError') {
        res.status(409).json({ error: (error as Error).message });
        return;
      }
      console.error('Admin create doctor error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to create doctor' });
    }
  });

  app.delete('/api/admin/doctors/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const deleted = await adminDeleteDoctor(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Doctor not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ deleted: true });
    } catch (error) {
      console.error('Admin delete doctor error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete doctor' });
    }
  });

  app.post('/api/admin/campaigns', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const organizer = String(req.body?.organizer || '').trim();
      if (!name || !organizer) {
        res.status(400).json({ error: 'Campaign title and organizer are required' });
        return;
      }
      const campaign = await adminCreateCampaign({
        name,
        organizer,
        division: String(req.body?.division || 'Dhaka').trim(),
        address: String(req.body?.address || '').trim(),
        startDate: String(req.body?.startDate || todayISO()).trim(),
        endDate: String(req.body?.endDate || todayISO()).trim(),
        status: String(req.body?.status || 'upcoming').trim(),
        type: String(req.body?.type || 'free').trim(),
        targetPets: String(req.body?.targetPets || 'All Pets').trim(),
        vaccines: String(req.body?.vaccines || 'Rabies Vaccine')
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean),
        description: String(req.body?.description || '').trim(),
      });
      invalidateCachePrefix('directory_');
      res.status(201).json({ campaign });
    } catch (error) {
      console.error('Admin create campaign error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to create campaign' });
    }
  });

  app.delete('/api/admin/campaigns/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const deleted = await adminDeleteCampaign(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ deleted: true });
    } catch (error) {
      console.error('Admin delete campaign error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to delete campaign' });
    }
  });

  app.patch('/api/admin/clinics/:id/status', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const isActive = req.body?.isActive !== false;
      const clinic = await adminSetClinicActive(req.params.id, isActive);
      if (!clinic) {
        res.status(404).json({ error: 'Clinic not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ clinic });
    } catch (error) {
      console.error('Admin update clinic status error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update clinic status' });
    }
  });

  app.patch('/api/admin/doctors/:id/status', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const isActive = req.body?.isActive !== false;
      const doctor = await adminSetDoctorActive(req.params.id, isActive);
      if (!doctor) {
        res.status(404).json({ error: 'Doctor not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ doctor });
    } catch (error) {
      console.error('Admin update doctor status error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update doctor status' });
    }
  });

  app.patch('/api/admin/campaigns/:id/status', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const isActive = req.body?.isActive !== false;
      const campaign = await adminSetCampaignActive(req.params.id, isActive);
      if (!campaign) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ campaign });
    } catch (error) {
      console.error('Admin update campaign status error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update campaign status' });
    }
  });

  app.patch('/api/admin/appointments/:id', async (req, res) => {
    try {
      const adminSess = await getActiveAdminSession(req, res);
      if (!adminSess) {
        res.status(401).json({ error: 'Admin authentication required' });
        return;
      }
      const status = String(req.body?.status || '').trim();
      if (!['pending', 'accepted', 'completed', 'cancelled'].includes(status)) {
        res.status(400).json({ error: 'Invalid appointment status' });
        return;
      }
      const apt = await adminUpdateAppointmentStatus(req.params.id, status);
      if (!apt) {
        res.status(404).json({ error: 'Appointment not found' });
        return;
      }
      invalidateCachePrefix(`bootstrap_${apt.ownerId}`);
      res.json({ appointment: apt });
    } catch (error) {
      console.error('Admin update appointment error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update appointment' });
    }
  });

  // ==================== DOCTOR PORTAL API ROUTES ====================

  app.post('/api/doctor/auth/login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        res.status(400).json({ error: 'Doctor email and password are required' });
        return;
      }

      const doctor = await findDoctorByEmailCaseInsensitive(email);
      if (!doctor || !doctor.passwordHash || !verifyPassword(password, doctor.passwordHash)) {
        res.status(401).json({ error: 'Invalid doctor email or password.' });
        return;
      }
      if (doctor.isActive === 0) {
        res.status(403).json({ error: 'This doctor account has been deactivated. Please contact the platform administrator.' });
        return;
      }
      if (doctor.clinicIsActive === 0) {
        res.status(403).json({ error: 'Your affiliated clinic is currently inactive. Please contact the platform administrator.' });
        return;
      }

      const sess = await issueDoctorSession(req, res, doctor.id);
      res.json({
        authenticated: true,
        sessionToken: sess.sessionId,
        doctor: {
          id: sess.doctorId,
          clinicId: sess.clinicId,
          clinicName: sess.clinicName,
          name: sess.name,
          email: sess.email,
          specialty: sess.specialty,
          degree: sess.degree,
          status: sess.status,
          avatar: sess.avatar,
        },
      });
    } catch (error) {
      console.error('Doctor login error:', error);
      res.status(500).json({ error: (error as Error).message || 'Doctor sign in failed' });
    }
  });

  app.post('/api/doctor/auth/register', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const site = await getSiteSettings();
      if (!site.allowRegistration) {
        res.status(403).json({ error: 'New registrations are currently disabled by the administrator.' });
        return;
      }
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim();
      const password = String(req.body?.password || '');
      const clinicId = String(req.body?.clinicId || '').trim();
      const specialty = String(req.body?.specialty || 'General Veterinarian').trim();
      const degree = String(req.body?.degree || 'DVM').trim();
      const university = String(req.body?.university || '').trim();
      const experience = String(req.body?.experience || '').trim();
      const whatsapp = String(req.body?.whatsapp || '').trim();

      if (!name || !email || !clinicId || password.length < 6) {
        res.status(400).json({ error: 'Full name, valid email, clinic, and password (min 6 chars) are required.' });
        return;
      }

      const created = await registerDoctorAccount({
        name,
        email,
        password,
        clinicId,
        specialty,
        degree,
        university,
        experience,
        whatsapp,
      });
      if (!created) {
        res.status(409).json({ error: 'A doctor account with this email already exists.' });
        return;
      }

      invalidateCachePrefix('directory_');
      const sess = await issueDoctorSession(req, res, created.id);
      res.status(201).json({
        authenticated: true,
        sessionToken: sess.sessionId,
        doctor: {
          id: sess.doctorId,
          clinicId: sess.clinicId,
          clinicName: sess.clinicName,
          name: sess.name,
          email: sess.email,
          specialty: sess.specialty,
          degree: sess.degree,
          status: sess.status,
          avatar: sess.avatar,
        },
      });
    } catch (error) {
      if ((error as Error)?.name === 'DomainValidationError') {
        res.status(400).json({ error: (error as Error).message });
        return;
      }
      console.error('Doctor register error:', error);
      res.status(500).json({ error: (error as Error).message || 'Doctor registration failed' });
    }
  });

  app.post('/api/doctor/auth/logout', async (req, res) => {
    try {
      const sid = String(req.header('x-animed-doctor-session') || req.cookies?.[DOCTOR_SESSION_COOKIE] || '').trim();
      if (sid) {
        await deleteDoctorSessionById(sid);
      }
      clearAuthCookie(req, res, DOCTOR_SESSION_COOKIE, true);
      res.cookie('animed_doctor_logged_out', '1', getCookieOpts(req, SESSION_TTL_MS, true));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ loggedOut: true, authenticated: false });
    } catch (error) {
      console.error('Doctor logout error:', error);
      res.status(500).json({ error: 'Doctor logout failed' });
    }
  });

  app.get('/api/doctor/bootstrap', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const docSess = await getActiveDoctorSession(req, res);
      if (!docSess) {
        const [siteSettings, clinics] = await Promise.all([
          getSiteSettings(),
          getActiveClinicsForDoctorAuth(),
        ]);
        res.json({
          authenticated: false,
          devDoctorHint: { email: DEFAULT_DEV_DOCTOR.email, password: DEFAULT_DEV_DOCTOR.password },
          clinics,
          siteSettings,
        });
        return;
      }

      const data = await getDoctorDashboardBootstrap(docSess.doctorId);
      if (!data) {
        res.status(401).json({ authenticated: false, error: 'Doctor account unavailable' });
        return;
      }
      res.json({
        authenticated: true,
        sessionToken: docSess.sessionId,
        ...data,
      });
    } catch (error) {
      console.error('Doctor bootstrap error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to load doctor workspace' });
    }
  });

  app.patch('/api/doctor/status', async (req, res) => {
    try {
      const docSess = await getActiveDoctorSession(req, res);
      if (!docSess) {
        res.status(401).json({ error: 'Doctor authentication required' });
        return;
      }
      const status = String(req.body?.status || '').trim();
      if (status !== 'available' && status !== 'busy' && status !== 'offline') {
        res.status(400).json({ error: 'Invalid availability status' });
        return;
      }
      const updated = await doctorUpdateAvailabilityStatus(docSess.doctorId, status);
      if (!updated) {
        res.status(404).json({ error: 'Doctor account not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ status: updated.status });
    } catch (error) {
      console.error('Doctor status update error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update status' });
    }
  });

  app.put('/api/doctor/profile', async (req, res) => {
    try {
      const docSess = await getActiveDoctorSession(req, res);
      if (!docSess) {
        res.status(401).json({ error: 'Doctor authentication required' });
        return;
      }
      const body = req.body || {};
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim();
      const clinicId = String(body.clinicId || docSess.clinicId || '').trim();
      if (!name || !email || !clinicId) {
        res.status(400).json({ error: 'Full name, email, and clinic are required.' });
        return;
      }

      const avatarCheck = sanitizeAdminVaccineImage(body.avatar);
      if (!avatarCheck.ok) {
        res.status(400).json({ error: avatarCheck.error });
        return;
      }

      const result = await doctorUpdateProfile(docSess.doctorId, {
        name,
        email,
        clinicId,
        specialty: String(body.specialty || 'General Veterinarian'),
        degree: String(body.degree || 'DVM'),
        university: String(body.university || ''),
        experience: String(body.experience || ''),
        whatsapp: String(body.whatsapp || ''),
        facebook: String(body.facebook || ''),
        about: String(body.about || ''),
        avatar: avatarCheck.value,
      });

      if (result.conflict) {
        res.status(409).json({ error: 'Another doctor account already uses this email address.' });
        return;
      }
      if (result.invalidClinic) {
        res.status(400).json({ error: 'Selected clinic is invalid or inactive.' });
        return;
      }
      if (!result.doctor) {
        res.status(404).json({ error: 'Doctor account not found' });
        return;
      }
      invalidateCachePrefix('directory_');
      res.json({ doctor: result.doctor });
    } catch (error) {
      console.error('Doctor profile update error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update doctor profile' });
    }
  });

  app.put('/api/doctor/password', async (req, res) => {
    try {
      const docSess = await getActiveDoctorSession(req, res);
      if (!docSess) {
        res.status(401).json({ error: 'Doctor authentication required' });
        return;
      }
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;

      if (!currentPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'Current password and new password (min 6 chars) are required.' });
        return;
      }
      if (confirmPassword !== undefined && newPassword !== confirmPassword) {
        res.status(400).json({ error: 'New password and confirmation do not match.' });
        return;
      }

      const result = await doctorChangePassword(docSess.doctorId, currentPassword, newPassword);
      if (result.wrongPassword) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      if (result.notFound) {
        res.status(404).json({ error: 'Doctor account not found' });
        return;
      }
      res.json({ updated: true });
    } catch (error) {
      console.error('Doctor password update error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update password' });
    }
  });

  app.patch('/api/doctor/appointments/:id', async (req, res) => {
    try {
      const docSess = await getActiveDoctorSession(req, res);
      if (!docSess) {
        res.status(401).json({ error: 'Doctor authentication required' });
        return;
      }
      const status = String(req.body?.status || '').trim();
      if (!['accepted', 'completed', 'cancelled'].includes(status)) {
        res.status(400).json({ error: 'Invalid appointment status' });
        return;
      }
      const apt = await doctorUpdateAppointmentStatus(docSess.doctorId, req.params.id, status);
      if (!apt) {
        res.status(404).json({ error: 'Appointment not found for this doctor' });
        return;
      }
      invalidateCachePrefix(`bootstrap_${apt.ownerId}`);
      res.json({ appointment: apt });
    } catch (error) {
      console.error('Doctor update appointment error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to update appointment' });
    }
  });

  app.get('/api/doctor/verify/:token', async (req, res) => {
    try {
      const docSess = await getActiveDoctorSession(req, res);
      if (!docSess) {
        res.status(401).json({ error: 'Doctor authentication required' });
        return;
      }
      const verified = await doctorLookupShareToken(req.params.token);
      if (!verified) {
        res.status(404).json({ error: 'Verification token not found, revoked, or expired.' });
        return;
      }
      res.json({ verified });
    } catch (error) {
      console.error('Doctor verify token error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to verify certificate token' });
    }
  });

  app.post('/api/doctor/vaccines/administer', async (req, res) => {
    try {
      const docSess = await getActiveDoctorSession(req, res);
      if (!docSess) {
        res.status(401).json({ error: 'Doctor authentication required' });
        return;
      }
      const body = req.body || {};
      const petId = String(body.petId || '').trim();
      const vaccineId = String(body.vaccineId || '').trim();
      const date = String(body.date || todayISO()).trim();
      if (!petId || !vaccineId) {
        res.status(400).json({ error: 'Pet and vaccine are required.' });
        return;
      }
      const result = await doctorAdministerPatientVaccine(docSess.doctorId, {
        petId,
        vaccineId,
        manufacturerId: typeof body.manufacturerId === 'string' ? body.manufacturerId : undefined,
        manufacturerName: typeof body.manufacturerName === 'string' ? body.manufacturerName : undefined,
        date,
        lot: typeof body.lot === 'string' ? body.lot : undefined,
        batch: typeof body.batch === 'string' ? body.batch : undefined,
        doseIndex: body.doseIndex !== undefined ? Number(body.doseIndex) : undefined,
        historyItemId: typeof body.historyItemId === 'string' ? body.historyItemId : undefined,
        shareToken: typeof body.shareToken === 'string' ? body.shareToken : undefined,
      });

      if (result.forbidden) {
        res.status(403).json({ error: 'Patient access requires an active appointment or valid QR share token.' });
        return;
      }
      if (result.petNotFound || result.invalidRecord || result.notFound) {
        res.status(404).json({ error: 'Patient pet or vaccine record not found.' });
        return;
      }
      if (result.ownerId) {
        invalidateCachePrefix(`bootstrap_${result.ownerId}`);
      }
      res.status(201).json({ record: result.record });
    } catch (error) {
      if ((error as Error)?.name === 'DomainValidationError') {
        res.status(400).json({ error: (error as Error).message });
        return;
      }
      console.error('Doctor administer vaccine error:', error);
      res.status(500).json({ error: (error as Error).message || 'Failed to record vaccination' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '30d',
        etag: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AniMed+ server running on http://localhost:${PORT}`);
  });
}

startServer();
