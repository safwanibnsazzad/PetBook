/* eslint-disable @typescript-eslint/no-explicit-any */
import $ from 'jquery';
import select2Factory from 'select2';
import QRCode from 'qrcode';
import { signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { firebaseAuth, googleAuthProvider } from './firebase.ts';
import {
  formatBdLocationString,
  formatPostOfficeDisplay,
  getBdDistrictsForDivision,
  getBdDivisionNames,
  getBdPostOfficesForDistrict,
  getBdUpazilasForDistrict,
  inferBdFieldsFromLocation,
  normalizeBdName,
} from './bdLocations.ts';

(window as any).$ = (window as any).jQuery = $;
if (typeof select2Factory === 'function') {
  (select2Factory as any)(window, $);
}

const PET_SPECIES_LIST = ['Cat', 'Dog', 'Rabbit', 'Bird'] as const;
const VACCINE_SPECIES_OPTIONS = ['Cat', 'Dog', 'Rabbit', 'Bird', 'Other'] as const;

function normalizeVaccineTargetSpecies(raw: unknown): string[] {
  let items: string[] = [];
  if (Array.isArray(raw)) {
    items = raw.map((item) => String(item || '').trim()).filter(Boolean);
  } else if (typeof raw === 'string' && raw.trim()) {
    items = raw.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (items.length === 0) return ['All'];
  const lower = items.map((s) => s.toLowerCase());
  if (lower.includes('all') || lower.includes('all species')) return ['All'];

  const set = new Set<string>();
  for (const s of lower) {
    if (s === 'cat' || s === 'cats') set.add('Cat');
    else if (s === 'dog' || s === 'dogs') set.add('Dog');
    else if (s === 'rabbit' || s === 'rabbits') set.add('Rabbit');
    else if (s === 'bird' || s === 'birds') set.add('Bird');
    else if (s === 'other' || s === 'others') set.add('Other');
  }
  const ordered = VACCINE_SPECIES_OPTIONS.filter((opt) => set.has(opt));
  return ordered.length > 0 ? ordered : ['All'];
}

function isVaccineForPetSpecies(
  vaccine: { targetSpecies?: string[] } | null | undefined,
  petSpecies?: string | null
): boolean {
  const allowed = normalizeVaccineTargetSpecies(vaccine?.targetSpecies);
  if (allowed.length === 0 || allowed.includes('All')) return true;
  const petLower = String(petSpecies || '').trim().toLowerCase();
  if (!petLower) return false;
  const allowedLower = allowed.map((s) => s.toLowerCase());
  if (['cat', 'dog', 'rabbit', 'bird'].includes(petLower)) {
    return allowedLower.includes(petLower);
  }
  return allowedLower.includes('other') || allowedLower.includes(petLower);
}

function formatVaccineSpeciesLabel(targetSpecies?: string[]): string {
  const list = normalizeVaccineTargetSpecies(targetSpecies);
  return list.includes('All') ? 'All Species' : list.join(', ');
}

function renderVaccineSpeciesBadges(targetSpecies?: string[]): string {
  const list = normalizeVaccineTargetSpecies(targetSpecies);
  return `<span class="admin-meta-inline">${escHtml(list.includes('All') ? 'All Species' : list.join(', '))}</span>`;
}

const SPECIES_BREEDS: Record<string, string[]> = {
  Cat: [
    'Persian',
    'British Shorthair',
    'Siamese',
    'Maine Coon',
    'Ragdoll',
    'Bengal',
    'Scottish Fold',
    'Sphynx',
    'Abyssinian',
    'Russian Blue',
    'Domestic Shorthair',
    'Mixed Breed',
  ],
  Dog: [
    'Golden Retriever',
    'Labrador Retriever',
    'German Shepherd',
    'French Bulldog',
    'Beagle',
    'Poodle',
    'Rottweiler',
    'Siberian Husky',
    'Pomeranian',
    'Shih Tzu',
    'Pug',
    'Sarail Hound',
    'Mixed Breed',
  ],
  Rabbit: [
    'Holland Lop',
    'Netherland Dwarf',
    'Mini Rex',
    'Lionhead',
    'Flemish Giant',
    'English Angora',
    'New Zealand White',
    'Dutch Rabbit',
    'Californian',
    'Mixed Breed',
  ],
  Bird: [
    'Budgerigar (Budgie)',
    'Cockatiel',
    'Lovebird',
    'African Grey Parrot',
    'Macaw',
    'Conure',
    'Canary',
    'Finch',
    'Cockatoo',
    'Ringneck Parakeet',
  ],
};

const SPECIES_DEFAULT_AVATARS: Record<string, string> = {
  cat: 'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=300&h=300&fit=crop',
  dog: 'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=300&h=300&fit=crop',
  rabbit: 'https://images.unsplash.com/photo-1585110396000-c9ffd4e4b308?w=300&h=300&fit=crop',
  bird: 'https://images.unsplash.com/photo-1552728089-57bdde30beb3?w=300&h=300&fit=crop',
};

function getSpeciesDefaultAvatar(species: string): string {
  const key = (species || '').trim().toLowerCase();
  return SPECIES_DEFAULT_AVATARS[key] || SPECIES_DEFAULT_AVATARS.dog;
}

function getPetAvatarUrl(pet: Pick<Pet, 'avatar' | 'species'>): string {
  const av = (pet.avatar || '').trim();
  return av || getSpeciesDefaultAvatar(pet.species);
}

const DEFAULT_OWNER_AVATAR =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FF6B4A"/><stop offset="100%" stop-color="#FFB800"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#g)"/><circle cx="60" cy="45" r="21" fill="#FFFFFF" opacity="0.95"/><path d="M22 106c4-22 20-34 38-34s34 12 38 34z" fill="#FFFFFF" opacity="0.95"/></svg>'
  );

function normalizeOwnerAvatar(avatar?: string | null): string {
  const clean = (avatar || '').trim();
  if (!clean || clean.includes('photo-1535713875002-d1d0cf377fde')) {
    return DEFAULT_OWNER_AVATAR;
  }
  return clean;
}

function getFullPhotoUrl(url: string): string {
  if (!url || url.startsWith('data:')) return url;
  return url.replace('w=100&h=100', 'w=800&h=800').replace('w=300&h=300', 'w=800&h=800');
}

function injectAddonControlStyles(): void {
  if (document.getElementById('animed-addon-controls')) return;
  const styleEl = document.createElement('style');
  styleEl.id = 'animed-addon-controls';
  styleEl.textContent = `
    .select2-container { width: 100% !important; max-width: 100% !important; min-width: 0; font-family: 'Outfit', sans-serif; }
    .select2-container--default .select2-selection--single {
      height: 46px; border: 2px solid var(--gray-200); border-radius: 12px;
      background: var(--white); display: flex; align-items: center; padding: 0 0.75rem;
      overflow: hidden; transition: border-color 0.2s ease;
    }
    .select2-container--default.select2-container--open .select2-selection--single,
    .select2-container--default.select2-container--focus .select2-selection--single {
      border-color: var(--primary); outline: none;
    }
    .select2-container--default .select2-selection--single .select2-selection__rendered {
      color: var(--dark); font-size: 0.9rem; font-weight: 600; padding-left: 0; padding-right: 1.5rem;
      line-height: 42px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .select2-container--default .select2-selection--single .select2-selection__placeholder {
      color: var(--gray-400); font-weight: 500;
    }
    .select2-container--default .select2-selection--single .select2-selection__arrow {
      height: 44px; right: 10px;
    }
    .select2-dropdown {
      z-index: 3200 !important; border: 2px solid var(--primary); border-radius: 12px;
      box-shadow: var(--shadow-lg); overflow: hidden; font-family: 'Outfit', sans-serif;
    }
    .select2-container--default .select2-search--dropdown .select2-search__field {
      border: 1.5px solid var(--gray-200); border-radius: 8px; padding: 0.45rem 0.65rem;
      font-family: 'Outfit', sans-serif; font-size: 0.85rem; font-weight: 600; outline: none;
    }
    .select2-container--default .select2-search--dropdown .select2-search__field:focus {
      border-color: var(--primary);
    }
    .select2-container--default .select2-results__option {
      padding: 0.6rem 0.85rem; font-size: 0.88rem; font-weight: 600; color: var(--dark);
    }
    .select2-container--default .select2-results__option--highlighted.select2-results__option--selectable {
      background: var(--primary); color: var(--white);
    }
    .select2-container--default .select2-results__option--selected {
      background: var(--primary-light); color: var(--primary);
    }
    .select2-container--default.select2-container--disabled .select2-selection--single {
      background: var(--gray-100); border-color: var(--gray-200); opacity: 0.75; cursor: not-allowed;
    }
    .select2-container--default .select2-selection--single .select2-selection__clear {
      color: var(--gray-400); font-size: 1.05rem; margin-right: 1.25rem; font-weight: 700;
    }
    .gender-select-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.6rem; }
    .gender-option-btn {
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.3rem;
      padding: 0.7rem 0.5rem; border-radius: 12px; border: 2px solid var(--gray-200);
      background: var(--white); color: var(--gray-600); font-family: 'Outfit', sans-serif;
      font-size: 0.85rem; font-weight: 700; cursor: pointer; transition: all 0.2s ease;
    }
    .gender-option-btn i { font-size: 1.05rem; }
    .gender-option-btn.active {
      border-color: var(--primary); background: var(--primary-light); color: var(--primary);
      box-shadow: 0 3px 10px rgba(255, 107, 74, 0.18);
    }
    .pet-avatar-upload-card {
      display: flex; align-items: center; gap: 1rem; padding: 0.85rem 1rem;
      border-radius: 14px; border: 2px dashed var(--gray-200); background: var(--gray-50);
    }
    .pet-avatar-preview {
      width: 68px; height: 68px; border-radius: 16px; object-fit: cover;
      border: 3px solid var(--white); box-shadow: var(--shadow-sm); flex-shrink: 0; background: var(--white);
    }
    .pet-avatar-upload-actions { display: flex; flex-direction: column; gap: 0.45rem; flex: 1; min-width: 0; }
    .pet-avatar-btn-row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .pet-upload-btn {
      display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.85rem;
      border-radius: 10px; border: none; background: var(--primary-gradient); color: var(--white);
      font-family: 'Outfit', sans-serif; font-size: 0.82rem; font-weight: 700; cursor: pointer;
    }
    .pet-reset-btn {
      display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.5rem 0.75rem;
      border-radius: 10px; border: 1.5px solid var(--gray-200); background: var(--white); color: var(--gray-600);
      font-family: 'Outfit', sans-serif; font-size: 0.8rem; font-weight: 700; cursor: pointer;
    }
    .qr-share-panel {
      margin-top: 0; background: var(--white); border: 2px solid var(--gray-200);
      border-radius: 18px; padding: 1.15rem; text-align: center; box-shadow: var(--shadow-sm);
    }
    .qr-share-header {
      display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
      margin-bottom: 0.85rem; text-align: left;
    }
    .qr-share-title { font-weight: 800; font-size: 1rem; color: var(--dark); }
    .qr-share-sub { font-size: 0.78rem; color: var(--gray-500); font-weight: 600; }
    .qr-status-pill {
      display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.7rem;
      border-radius: 999px; font-size: 0.74rem; font-weight: 800; white-space: nowrap;
    }
    .qr-status-pill.protected { background: #ECFDF5; color: #047857; }
    .qr-status-pill.partial { background: #EFF6FF; color: #1D4ED8; }
    .qr-status-pill.overdue, .qr-status-pill.expired { background: #FEF2F2; color: #DC2626; }
    .qr-status-pill.none { background: var(--gray-100); color: var(--gray-600); }
    .qr-code-frame {
      display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 0.85rem; background: #FFFFFF; border: 2px solid var(--gray-200);
      border-radius: 18px; box-shadow: 0 6px 20px rgba(15, 23, 42, 0.06); margin: 0.25rem auto 0.85rem;
    }
    .qr-code-img { width: 210px; height: 210px; display: block; border-radius: 8px; }
    .qr-scan-meta {
      display: flex; align-items: center; justify-content: center; gap: 0.65rem; flex-wrap: wrap;
      font-size: 0.76rem; color: var(--gray-500); font-weight: 700; margin-bottom: 0.75rem;
    }
    .qr-url-preview {
      font-size: 0.74rem; color: var(--gray-500); background: var(--gray-50); border: 1.5px solid var(--gray-200);
      border-radius: 10px; padding: 0.5rem 0.65rem; word-break: break-all; margin-bottom: 0.85rem; font-weight: 600;
    }
    .qr-action-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.55rem; }
    .qr-action-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem;
      padding: 0.65rem 0.75rem; border-radius: 12px; border: 1.5px solid var(--gray-200);
      background: var(--white); color: var(--dark); font-family: 'Outfit', sans-serif;
      font-size: 0.82rem; font-weight: 700; cursor: pointer; transition: all 0.2s ease;
    }
    .qr-action-btn.primary { background: var(--primary-gradient); color: var(--white); border-color: transparent; }
    .qr-action-btn.danger { color: var(--danger); border-color: #FECACA; background: #FEF2F2; }
    .qr-vet-banner {
      border-radius: 16px; padding: 0.9rem 1rem; margin-bottom: 1rem;
      display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; border: 1.5px solid transparent;
    }
    .qr-vet-banner.protected { background: #ECFDF5; color: #047857; border-color: #A7F3D0; }
    .qr-vet-banner.partial { background: #EFF6FF; color: #1D4ED8; border-color: #BFDBFE; }
    .qr-vet-banner.overdue, .qr-vet-banner.expired { background: #FEF2F2; color: #DC2626; border-color: #FECACA; }
    .qr-vet-banner.none { background: var(--gray-100); color: var(--gray-600); border-color: var(--gray-200); }
    .qr-vet-card {
      background: var(--white); border: 1.5px solid var(--gray-200); border-radius: 16px;
      padding: 1rem; margin-bottom: 0.85rem; box-shadow: var(--shadow-sm);
    }
    .password-input-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .password-input-wrap .inline-form-input {
      padding-right: 2.85rem;
    }
    .password-toggle-btn {
      position: absolute;
      right: 0.55rem;
      top: 50%;
      transform: translateY(-50%);
      width: 34px;
      height: 34px;
      border: none;
      background: transparent;
      color: var(--gray-400);
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: 0.95rem;
      transition: color 0.18s ease, background-color 0.18s ease;
    }
    .password-toggle-btn:hover {
      color: var(--primary);
      background: var(--gray-50);
    }
    .auth-divider {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin: 0.85rem 0;
      color: var(--gray-400);
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .auth-divider::before,
    .auth-divider::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--gray-200);
    }
    .google-auth-btn {
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.65rem;
      padding: 0.85rem 1rem;
      border-radius: 14px;
      border: 2px solid var(--gray-200);
      background: var(--white);
      color: var(--dark);
      font-family: 'Outfit', sans-serif;
      font-size: 0.94rem;
      font-weight: 700;
      cursor: pointer;
      margin-bottom: 1rem;
      transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.15s ease;
    }
    .google-auth-btn:hover:not(:disabled) {
      border-color: var(--gray-300);
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
      transform: translateY(-1px);
    }
    .google-auth-btn:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }
    /* Development Portal Selector on First Index Page */
    .portal-selector-wrap {
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: 16px;
      padding: 0.75rem;
      margin-bottom: 1.15rem;
      box-shadow: var(--shadow-sm);
    }
    .portal-selector-caption {
      font-size: 0.72rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: var(--gray-500);
      margin-bottom: 0.55rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .portal-selector-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.5rem;
    }
    .portal-btn {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      padding: 0.62rem 0.75rem;
      border-radius: 12px;
      border: 1.5px solid var(--gray-200);
      background: var(--gray-50);
      color: var(--gray-700);
      font-family: 'Outfit', sans-serif;
      font-size: 0.84rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.18s ease;
      text-align: left;
    }
    .portal-btn i {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--white);
      color: var(--gray-600);
      font-size: 0.85rem;
      flex-shrink: 0;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
    }
    .portal-btn:hover {
      border-color: var(--gray-300);
      background: var(--white);
    }
    .portal-btn.active {
      border-color: var(--primary);
      background: var(--primary-light);
      color: var(--primary);
    }
    .portal-btn.active i {
      background: var(--primary);
      color: var(--white);
    }
    .portal-btn.admin-portal.active {
      border-color: var(--primary);
      background: var(--primary-light);
      color: var(--primary-dark);
    }
    .portal-btn.admin-portal.active i {
      background: var(--primary);
      color: var(--white);
    }
    .portal-btn.doctor-portal.active {
      border-color: #0284C7;
      background: #E0F2FE;
      color: #0369A1;
    }
    .portal-btn.doctor-portal.active i {
      background: #0284C7;
      color: var(--white);
    }
    .portal-btn.clinic-portal.active {
      border-color: #059669;
      background: #ECFDF5;
      color: #047857;
    }
    .portal-btn.clinic-portal.active i {
      background: #059669;
      color: var(--white);
    }
    .admin-dev-hint-box {
      background: var(--primary-light);
      border: 1.5px solid #FFD5C9;
      border-radius: 14px;
      padding: 0.85rem 1rem;
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .admin-dev-fill-btn {
      padding: 0.48rem 0.85rem;
      border-radius: 10px;
      border: none;
      background: var(--primary-gradient);
      color: var(--white);
      font-family: 'Outfit', sans-serif;
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      box-shadow: 0 3px 10px rgba(255, 107, 74, 0.25);
    }
    .portal-placeholder-card {
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: 18px;
      padding: 1.75rem 1.25rem;
      text-align: center;
      box-shadow: var(--shadow-sm);
    }
    /* Admin Console UI (Aligned 1:1 with User Portal UI/UX) */
    #adminPanelPage {
      background: linear-gradient(180deg, #FFF0EB 0%, #F8FAFC 40%, #F1F5F9 100%);
    }
    .admin-sidebar-overlay {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.5);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      z-index: 4650;
      opacity: 0;
      visibility: hidden;
      transition: all 0.3s ease;
    }
    .admin-sidebar-overlay.active {
      opacity: 1;
      visibility: visible;
    }
    .admin-sidebar {
      position: fixed;
      top: 0;
      left: -100%;
      width: 80%;
      max-width: 320px;
      height: 100%;
      background: var(--white);
      z-index: 4660;
      display: flex;
      flex-direction: column;
      transition: left 0.35s cubic-bezier(0.32, 0.72, 0, 1);
      box-shadow: 4px 0 24px rgba(15, 23, 42, 0.1);
    }
    .admin-sidebar.active {
      left: 0;
    }
    .admin-sidebar-avatar {
      width: 52px;
      height: 52px;
      border-radius: 16px;
      border: 3px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.22);
      color: var(--white);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.25rem;
      flex-shrink: 0;
    }
    .admin-panel-header {
      padding: 0.75rem 1rem;
      background: var(--white);
      border-bottom: 1px solid var(--gray-100);
      position: relative;
      z-index: 4620;
      flex-shrink: 0;
    }
    .admin-panel-body {
      padding: 1rem 1.25rem 6.5rem;
      max-width: 980px;
      margin: 0 auto;
      width: 100%;
    }
    .admin-bottom-nav {
      z-index: 4620;
      padding: 0.5rem 0 1rem;
      background: var(--white);
      border-top: 1px solid var(--gray-200);
      box-shadow: 0 -4px 20px rgba(15, 23, 42, 0.06);
    }
    .admin-bottom-nav .nav-item {
      flex: 1;
      padding: 0.3rem 0.25rem;
    }
    @media (min-width: 1024px) {
      .admin-hamburger-btn,
      .admin-sidebar-overlay,
      .admin-sidebar-close,
      .admin-bottom-nav {
        display: none !important;
      }
      .admin-sidebar {
        left: 0 !important;
        width: 280px;
        max-width: 280px;
        box-shadow: none;
        border-right: 1px solid var(--gray-200);
        z-index: 4620;
      }
      .admin-panel-header {
        margin-left: 280px;
        width: calc(100% - 280px);
        padding: 0.75rem 1rem;
      }
      .admin-panel-body {
        margin-left: 280px;
        width: calc(100% - 280px);
        max-width: none;
        padding: 1.35rem 1.75rem 2.75rem;
      }
      .admin-modal-backdrop,
      .doctor-modal-backdrop {
        left: 280px;
        width: calc(100% - 280px);
      }
      .doctor-hamburger-btn,
      .doctor-sidebar-overlay,
      .doctor-sidebar-close,
      .doctor-bottom-nav {
        display: none !important;
      }
      .doctor-sidebar {
        left: 0 !important;
        width: 280px;
        max-width: 280px;
        box-shadow: none;
        border-right: 1px solid var(--gray-200);
        z-index: 4620;
      }
      .doctor-panel-header {
        margin-left: 280px;
        width: calc(100% - 280px);
        padding: 0.75rem 1rem;
      }
      .doctor-panel-body {
        margin-left: 280px;
        width: calc(100% - 280px);
        max-width: none;
        padding: 1.35rem 1.75rem 2.75rem;
      }
    }
    /* Doctor Theme Tokens (aligned with #0284C7 blue on Login Portal) */
    #authPage.doctor-theme,
    #doctorPanelPage,
    #doctorLogoutOverlay,
    #doctorProfilePage,
    .doctor-profile-theme {
      --primary: #0284C7;
      --primary-light: #E0F2FE;
      --primary-dark: #0369A1;
      --primary-gradient: linear-gradient(135deg, #0369A1 0%, #0EA5E9 100%);
    }
    #authPage.doctor-theme .header-logo-icon,
    #doctorPanelPage .header-logo-icon {
      box-shadow: 0 3px 12px rgba(2, 132, 199, 0.26);
    }
    #authPage.doctor-theme .inline-form-input:focus,
    #doctorPanelPage .inline-form-input:focus,
    #doctorPanelPage .review-textarea:focus,
    #doctorProfilePage .review-textarea:focus {
      border-color: #0284C7;
      box-shadow: 0 0 0 4px rgba(2, 132, 199, 0.12);
    }
    #authPage.doctor-theme .btn-primary-full,
    #doctorPanelPage .btn-primary-full,
    #doctorPanelPage .admin-action-btn.primary,
    #doctorProfilePage .profile-btn-primary,
    #doctorProfilePage .review-submit-btn,
    .doctor-profile-theme .profile-btn-primary {
      box-shadow: 0 4px 15px rgba(2, 132, 199, 0.28);
    }
    #doctorProfilePage .profile-btn-primary.sent,
    .doctor-profile-theme .profile-btn-primary.sent {
      box-shadow: 0 4px 15px rgba(16, 185, 129, 0.3);
    }
    #authPage.doctor-theme .admin-dev-hint-box {
      background: #E0F2FE;
      border-color: #BAE6FD;
    }
    #authPage.doctor-theme .admin-dev-fill-btn {
      background: var(--primary-gradient);
      box-shadow: 0 3px 10px rgba(2, 132, 199, 0.25);
    }
    .doctor-auth-hero-badge {
      width: 58px;
      height: 58px;
      border-radius: 16px;
      background: var(--primary-gradient);
      color: var(--white);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.45rem;
      margin: 0 auto 0.65rem;
      box-shadow: 0 6px 20px rgba(2, 132, 199, 0.28);
    }
    #doctorPanelPage .admin-search-box:focus-within {
      border-color: #0284C7;
      box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.12);
    }
    #doctorPanelPage .settings-action-card:active {
      border-color: #0284C7;
      background: #E0F2FE;
    }
    /* Doctor Workspace Shell & Clinical Components */
    #doctorPanelPage {
      background: linear-gradient(180deg, #E0F2FE 0%, #F8FAFC 38%, #F1F5F9 100%);
    }
    .doctor-sidebar-overlay {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.5);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      z-index: 4650;
      opacity: 0;
      visibility: hidden;
      transition: all 0.3s ease;
    }
    .doctor-sidebar-overlay.active {
      opacity: 1;
      visibility: visible;
    }
    .doctor-sidebar {
      position: fixed;
      top: 0;
      left: -100%;
      width: 80%;
      max-width: 320px;
      height: 100%;
      background: var(--white);
      z-index: 4660;
      display: flex;
      flex-direction: column;
      transition: left 0.35s cubic-bezier(0.32, 0.72, 0, 1);
      box-shadow: 4px 0 24px rgba(15, 23, 42, 0.1);
    }
    .doctor-sidebar.active {
      left: 0;
    }
    .doctor-panel-header {
      padding: 0.75rem 1rem;
      background: var(--white);
      border-bottom: 1px solid var(--gray-100);
      position: relative;
      z-index: 4620;
      flex-shrink: 0;
    }
    .doctor-panel-body {
      padding: 1rem 1.25rem 6.5rem;
      max-width: 960px;
      margin: 0 auto;
      width: 100%;
    }
    .doctor-bottom-nav {
      z-index: 4620;
      padding: 0.5rem 0 1rem;
      background: var(--white);
      border-top: 1px solid var(--gray-200);
      box-shadow: 0 -4px 20px rgba(15, 23, 42, 0.06);
    }
    .doctor-bottom-nav .nav-item {
      flex: 1;
      padding: 0.3rem 0.25rem;
    }
    .doctor-header-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .doctor-status-switch {
      display: inline-flex;
      align-items: center;
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: 12px;
      padding: 0.25rem;
      gap: 0.2rem;
      flex-shrink: 0;
    }
    .doctor-status-btn {
      border: none;
      background: transparent;
      color: var(--gray-500);
      font-family: 'Outfit', sans-serif;
      font-size: 0.78rem;
      font-weight: 700;
      padding: 0.42rem 0.72rem;
      border-radius: 9px;
      cursor: pointer;
      transition: all 0.18s ease;
    }
    .doctor-status-btn:hover {
      color: var(--dark);
    }
    .doctor-status-btn.active-available {
      background: #ECFDF5;
      color: #047857;
    }
    .doctor-status-btn.active-busy {
      background: #FEF3C7;
      color: #B45309;
    }
    .doctor-status-btn.active-offline {
      background: var(--gray-200);
      color: var(--gray-700);
    }
    .doctor-summary-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    @media (max-width: 560px) {
      .doctor-summary-strip {
        gap: 0.55rem;
      }
    }
    .doctor-stat-box {
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: 16px;
      padding: 0.85rem 1rem;
    }
    .doctor-stat-label {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--gray-400);
      margin-bottom: 0.25rem;
    }
    .doctor-stat-value {
      font-size: 1.45rem;
      font-weight: 900;
      color: var(--dark);
      line-height: 1.1;
      font-variant-numeric: tabular-nums;
    }
    .doctor-apt-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: 18px;
      padding: 0.95rem 1.05rem;
      margin-bottom: 0.65rem;
      cursor: pointer;
      transition: border-color 0.18s ease, box-shadow 0.18s ease;
    }
    .doctor-apt-row:hover {
      border-color: var(--gray-300);
      box-shadow: var(--shadow-sm);
    }
    .doctor-apt-left {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      min-width: 0;
      flex: 1;
    }
    .doctor-apt-avatar {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      object-fit: cover;
      border: 1.5px solid var(--gray-100);
      flex-shrink: 0;
      background: var(--gray-50);
    }
    @media (max-width: 380px) {
      .doctor-stat-box {
        padding: 0.72rem 0.68rem;
      }
      .doctor-stat-value {
        font-size: 1.25rem;
      }
    }
    .doctor-apt-title {
      font-weight: 800;
      font-size: 0.94rem;
      color: var(--dark);
      line-height: 1.25;
      word-break: break-word;
    }
    .doctor-apt-meta {
      font-size: 0.79rem;
      color: var(--gray-500);
      font-weight: 500;
      margin-top: 0.16rem;
      font-variant-numeric: tabular-nums;
      overflow-wrap: anywhere;
    }
    .doctor-apt-actions {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-shrink: 0;
    }
    @media (max-width: 640px) {
      .doctor-apt-row {
        flex-direction: column;
        align-items: stretch;
        gap: 0.75rem;
      }
      .doctor-apt-actions {
        justify-content: flex-end;
        padding-top: 0.55rem;
        border-top: 1px solid var(--gray-100);
      }
      .doctor-panel-body {
        padding: 0.9rem 1.05rem 6.25rem;
      }
    }
    .doctor-rating-breakdown {
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: 18px;
      padding: 1.1rem;
      margin-bottom: 1rem;
      display: grid;
      grid-template-columns: 150px 1fr;
      gap: 1.15rem;
      align-items: center;
    }
    @media (max-width: 540px) {
      .doctor-rating-breakdown {
        grid-template-columns: 1fr;
        gap: 0.85rem;
      }
    }
    .doctor-rating-bar-row {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      font-size: 0.76rem;
      font-weight: 700;
      color: var(--gray-600);
      font-variant-numeric: tabular-nums;
    }
    .doctor-rating-track {
      flex: 1;
      height: 7px;
      border-radius: 99px;
      background: var(--gray-100);
      overflow: hidden;
    }
    .doctor-rating-fill {
      height: 100%;
      background: var(--warning);
      border-radius: 99px;
    }
    .doctor-auth-tabs {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.35rem;
      background: var(--gray-100);
      padding: 0.3rem;
      border-radius: 12px;
      margin-bottom: 1rem;
    }
    .doctor-auth-tab {
      border: none;
      background: transparent;
      color: var(--gray-500);
      font-family: 'Outfit', sans-serif;
      font-size: 0.82rem;
      font-weight: 700;
      padding: 0.55rem 0.65rem;
      border-radius: 9px;
      cursor: pointer;
      transition: all 0.18s ease;
    }
    .doctor-auth-tab.active {
      background: var(--white);
      color: #0284C7;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
    }
    .admin-page-hero-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .admin-page-heading {
      font-size: 1.35rem;
      font-weight: 800;
      color: var(--dark);
      line-height: 1.22;
      letter-spacing: -0.01em;
    }
    .admin-page-sub {
      font-size: 0.82rem;
      color: var(--gray-500);
      font-weight: 500;
      margin-top: 0.15rem;
    }
    .admin-segmented {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      flex-wrap: wrap;
      background: var(--gray-100);
      padding: 0.35rem;
      border-radius: 14px;
      margin-bottom: 1rem;
    }
    .admin-segmented-btn {
      flex: 0 1 auto;
      padding: 0.52rem 0.85rem;
      border-radius: 10px;
      border: none;
      background: transparent;
      color: var(--gray-500);
      font-family: 'Outfit', sans-serif;
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.2s ease;
    }
    .admin-segmented-btn:hover {
      color: var(--dark);
    }
    .admin-segmented-btn.active {
      background: var(--white);
      color: var(--primary);
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
    }
    .admin-subtabs {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
      background: var(--gray-100);
      padding: 0.35rem;
      border-radius: 14px;
      margin-bottom: 1rem;
    }
    .admin-subtab-btn {
      flex: 1 1 auto;
      min-height: 40px;
      padding: 0.52rem 0.75rem;
      border-radius: 10px;
      border: none;
      background: transparent;
      color: var(--gray-500);
      font-family: 'Outfit', sans-serif;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.2s ease;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
    }
    .admin-subtab-btn.active {
      background: var(--white);
      color: var(--primary);
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.07);
    }
    .admin-kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }
    @media (max-width: 760px) {
      .admin-kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.65rem;
      }
    }
    .admin-kpi-card {
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: var(--radius-md);
      padding: 1rem 1.05rem;
      box-shadow: var(--shadow-sm);
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .admin-kpi-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .admin-kpi-icon {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.98rem;
      flex-shrink: 0;
    }
    .admin-kpi-icon.primary { background: var(--primary-light); color: var(--primary); }
    .admin-kpi-icon.secondary { background: var(--secondary-light); color: var(--secondary); }
    .admin-kpi-icon.success { background: var(--success-light); color: var(--success); }
    .admin-kpi-icon.info { background: var(--info-light); color: var(--info); }
    .admin-kpi-icon.warning { background: var(--warning-light); color: #D97706; }
    .admin-kpi-label {
      font-size: 0.78rem;
      color: var(--gray-500);
      font-weight: 700;
    }
    .admin-kpi-value {
      font-size: 1.55rem;
      font-weight: 900;
      color: var(--dark);
      line-height: 1.15;
      font-variant-numeric: tabular-nums;
    }
    .admin-kpi-sub {
      font-size: 0.75rem;
      color: var(--gray-500);
      font-weight: 600;
    }
    .admin-quick-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.75rem;
    }
    @media (max-width: 820px) {
      .admin-quick-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .admin-quick-card {
      background: var(--white);
      border-radius: var(--radius-md);
      padding: 1.15rem 0.85rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.55rem;
      box-shadow: var(--shadow-sm);
      border: 1.5px solid var(--gray-200);
      cursor: pointer;
      transition: all 0.2s ease;
      text-align: center;
      font-family: 'Outfit', sans-serif;
    }
    .admin-quick-card:hover {
      border-color: var(--gray-300);
    }
    .admin-quick-card:active {
      transform: scale(0.97);
      border-color: var(--primary);
      background: var(--primary-light);
    }
    .admin-quick-card .action-icon {
      width: 48px;
      height: 48px;
      border-radius: 15px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.2rem;
    }
    .admin-quick-card .action-icon.primary { background: var(--primary-light); color: var(--primary); }
    .admin-quick-card .action-icon.secondary { background: var(--secondary-light); color: var(--secondary); }
    .admin-quick-card .action-icon.success { background: var(--success-light); color: var(--success); }
    .admin-quick-card .action-icon.info { background: var(--info-light); color: var(--info); }
    .admin-quick-card .action-title {
      font-weight: 800;
      font-size: 0.9rem;
      color: var(--dark);
      line-height: 1.2;
    }
    .admin-quick-card .action-desc {
      font-size: 0.74rem;
      color: var(--gray-500);
      font-weight: 500;
    }
    .admin-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem;
      flex-wrap: wrap;
      margin-bottom: 0.85rem;
    }
    .admin-search-box {
      flex: 1;
      min-width: 210px;
      display: flex;
      align-items: center;
      gap: 0.55rem;
      background: var(--white);
      border-radius: var(--radius-md);
      padding: 0 0.85rem;
      height: 46px;
      border: 2px solid var(--gray-200);
      transition: all 0.2s ease;
    }
    .admin-search-box:focus-within {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(255, 107, 74, 0.1);
    }
    .admin-search-box i.search-ico {
      color: var(--gray-400);
      font-size: 0.95rem;
      flex-shrink: 0;
    }
    .admin-search-input {
      flex: 1;
      min-width: 0;
      border: none;
      background: transparent;
      color: var(--dark);
      font-family: 'Outfit', sans-serif;
      font-size: 0.9rem;
      font-weight: 600;
      outline: none;
      height: 100%;
    }
    .admin-search-input::placeholder {
      color: var(--gray-400);
      font-weight: 500;
    }
    .admin-search-clear {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      border: none;
      background: var(--gray-100);
      color: var(--gray-500);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.75rem;
      cursor: pointer;
      flex-shrink: 0;
    }
    .admin-search-clear:active {
      background: var(--danger-light);
      color: var(--danger);
    }
    .admin-card {
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: var(--radius-md);
      padding: 1.15rem;
      margin-bottom: 0.85rem;
      box-shadow: var(--shadow-sm);
    }
    .admin-card-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .admin-list-group {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      margin-bottom: 1rem;
    }
    .admin-list-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      padding: 0.95rem 1rem;
      border-radius: var(--radius-md);
      border: 1.5px solid var(--gray-200);
      background: var(--white);
      box-shadow: var(--shadow-sm);
      transition: all 0.2s ease;
    }
    .admin-list-row.clickable {
      cursor: pointer;
    }
    .admin-list-row.clickable:hover {
      border-color: var(--gray-300);
    }
    .admin-list-row.clickable:active {
      transform: scale(0.985);
      border-color: var(--primary);
    }
    .admin-list-row-main {
      min-width: 0;
      flex: 1;
    }
    .admin-list-row-title {
      font-size: 0.95rem;
      font-weight: 800;
      color: var(--dark);
      line-height: 1.3;
    }
    .admin-list-row-meta {
      font-size: 0.79rem;
      color: var(--gray-500);
      font-weight: 500;
      margin-top: 0.16rem;
      line-height: 1.38;
    }
    .admin-list-row-actions {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      flex-shrink: 0;
    }
    .admin-row-icon-btn {
      width: 32px;
      height: 32px;
      border-radius: 9px;
      border: none;
      background: var(--primary-light);
      color: var(--primary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.8rem;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .admin-row-icon-btn:active {
      background: var(--primary);
      color: var(--white);
      transform: scale(0.92);
    }
    .admin-row-icon-btn.danger {
      background: var(--danger-light);
      color: var(--danger);
    }
    .admin-row-icon-btn.danger:active {
      background: var(--danger);
      color: var(--white);
    }
    .admin-row-arrow {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--primary-light);
      color: var(--primary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.75rem;
      flex-shrink: 0;
      margin-left: 0.1rem;
      transition: all 0.2s ease;
    }
    .admin-list-row.clickable:active .admin-row-arrow {
      background: var(--primary);
      color: var(--white);
    }
    .admin-status-text {
      font-weight: 700;
    }
    .admin-status-text.active,
    .admin-status-text.completed,
    .admin-status-text.accepted,
    .admin-status-text.resolved,
    .admin-status-text.ongoing,
    .admin-status-text.available { color: #059669; }
    .admin-status-text.suspended,
    .admin-status-text.cancelled,
    .admin-status-text.open,
    .admin-status-text.ended { color: #DC2626; }
    .admin-status-text.in_progress,
    .admin-status-text.pending,
    .admin-status-text.upcoming { color: #D97706; }
    .admin-status-text.neutral { color: var(--gray-500); }
    .admin-section-label {
      font-size: 0.75rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--gray-400);
      margin: 1rem 0.2rem 0.55rem;
    }
    .admin-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.18rem 0.55rem;
      border-radius: 8px;
      font-size: 0.7rem;
      font-weight: 800;
    }
    .admin-badge.active, .admin-badge.completed, .admin-badge.accepted, .admin-badge.resolved { background: var(--success-light); color: var(--success); }
    .admin-badge.suspended, .admin-badge.cancelled, .admin-badge.open { background: var(--danger-light); color: var(--danger); }
    .admin-badge.in_progress, .admin-badge.upcoming, .admin-badge.pending { background: var(--warning-light); color: #B45309; }
    .admin-badge.google, .admin-badge.available { background: var(--info-light); color: var(--info); }
    .admin-badge.email, .admin-badge.neutral { background: var(--gray-100); color: var(--gray-600); }
    .admin-action-row {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
    }
    .admin-action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      min-height: 38px;
      padding: 0 0.95rem;
      border-radius: 12px;
      border: 2px solid var(--gray-200);
      background: var(--white);
      color: var(--gray-700);
      font-family: 'Outfit', sans-serif;
      font-size: 0.82rem;
      font-weight: 700;
      white-space: nowrap;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .admin-action-btn:active {
      transform: scale(0.97);
      border-color: var(--primary);
      color: var(--primary);
      background: var(--primary-light);
    }
    .admin-action-btn.primary,
    .admin-action-btn.coral {
      background: var(--primary-gradient);
      border: none;
      color: var(--white);
      box-shadow: 0 4px 14px rgba(255, 107, 74, 0.28);
    }
    .admin-action-btn.primary:active,
    .admin-action-btn.coral:active {
      color: var(--white);
      opacity: 0.95;
    }
    .admin-action-btn.warning {
      background: var(--warning-light);
      border-color: #FCD34D;
      color: #B45309;
    }
    .admin-action-btn.success {
      background: var(--success-light);
      border-color: #6EE7B7;
      color: #047857;
    }
    .admin-action-btn.danger {
      background: var(--danger-light);
      border-color: #FECACA;
      color: var(--danger);
    }
    .admin-tabular {
      font-variant-numeric: tabular-nums;
    }
    .admin-species-picker {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.5rem;
    }
    @media (max-width: 480px) {
      .admin-species-picker {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .admin-species-check {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.65rem 0.75rem;
      border-radius: 12px;
      border: 2px solid var(--gray-200);
      background: var(--white);
      font-size: 0.84rem;
      font-weight: 700;
      color: var(--gray-600);
      cursor: pointer;
      user-select: none;
      transition: all 0.2s ease;
    }
    .admin-species-check.checked {
      background: var(--primary-light);
      border-color: var(--primary);
      color: var(--primary);
      box-shadow: 0 3px 10px rgba(255, 107, 74, 0.16);
    }
    .admin-species-check input {
      accent-color: var(--primary);
      width: 16px;
      height: 16px;
      margin: 0;
      cursor: pointer;
    }
    .admin-modal-backdrop {
      position: fixed;
      inset: 0;
      background: var(--white);
      z-index: 4700;
      display: none;
      flex-direction: column;
      animation: slideInRight 0.3s ease;
    }
    .admin-modal-backdrop.active {
      display: flex;
    }
    .admin-modal-backdrop.closing {
      animation: slideOutRight 0.3s ease forwards;
    }
    .admin-modal-card {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      min-height: 0;
      background: var(--white);
      overflow: hidden;
    }
    .admin-modal-scroll {
      padding: 1.25rem 1.25rem 2.25rem;
      overflow-y: auto;
      flex: 1;
      min-height: 0;
    }
    .admin-modal-inner {
      width: 100%;
      max-width: 720px;
      margin: 0 auto;
    }
    .admin-modal-card.compact .admin-modal-inner {
      max-width: 480px;
      padding-top: 0.75rem;
    }
    .admin-modal-card.full-bleed .admin-modal-scroll {
      padding: 0 0 2.5rem;
    }
    .admin-modal-card.full-bleed .admin-modal-inner {
      max-width: none;
      margin: 0;
    }
    .admin-list-row.is-deactivated {
      opacity: 0.74;
      background: var(--gray-50);
    }
    .admin-form-grid-2 {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 0.65rem;
    }
    @media (max-width: 520px) {
      .admin-form-grid-2 { grid-template-columns: 1fr; }
    }
    .admin-dose-schedule-box {
      background: var(--gray-50);
      border: 1.5px solid var(--gray-200);
      border-radius: 16px;
      padding: 0.9rem;
      margin-bottom: 0.9rem;
    }
    .admin-dose-row {
      background: var(--white);
      border: 1.5px solid var(--gray-200);
      border-radius: 12px;
      padding: 0.7rem 0.8rem;
      margin-top: 0.55rem;
    }
    .admin-dose-row-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.45rem;
      flex-wrap: wrap;
    }
    .admin-dose-inputs {
      display: grid;
      grid-template-columns: 1fr 120px;
      gap: 0.5rem;
    }
    .admin-dose-preset-row {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      flex-wrap: wrap;
      margin-top: 0.45rem;
    }
    .admin-dose-preset-btn {
      padding: 0.25rem 0.55rem;
      border-radius: 8px;
      border: 1.5px solid var(--gray-200);
      background: var(--gray-50);
      color: var(--gray-600);
      font-family: 'Outfit', sans-serif;
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .admin-dose-preset-btn:hover {
      border-color: var(--primary);
      color: var(--primary);
      background: var(--primary-light);
    }
    .admin-dose-preview {
      font-size: 0.74rem;
      font-weight: 700;
      color: var(--primary-dark);
    }
    .admin-setting-repeater-row {
      background: var(--gray-50);
      border: 1.5px solid var(--gray-200);
      border-radius: 16px;
      padding: 0.85rem;
      margin-bottom: 0.65rem;
    }
    .admin-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.85rem 0.95rem;
      border-radius: 16px;
      background: var(--gray-50);
      border: 1.5px solid var(--gray-200);
      margin-bottom: 0.9rem;
    }
    .admin-date-warning {
      display: flex;
      align-items: flex-start;
      gap: 0.4rem;
      margin-top: 0.4rem;
      font-size: 0.76rem;
      font-weight: 600;
      color: #B45309;
      background: #FFFBEB;
      border: 1px solid #FDE68A;
      border-radius: 9px;
      padding: 0.42rem 0.6rem;
      line-height: 1.35;
    }
    .admin-date-warning i {
      margin-top: 0.12rem;
      flex-shrink: 0;
    }
    .admin-date-locked-note {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      margin-top: 0.35rem;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--gray-500);
    }
    .inline-form-input.locked-date-input,
    #adminDate[readonly] {
      background: var(--gray-100);
      color: var(--gray-500);
      cursor: not-allowed;
      pointer-events: none;
    }
    @media (max-width: 1023px) {
      .admin-panel-body {
        padding: 0.9rem 1.05rem 6.25rem;
      }
      .admin-kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.6rem;
      }
      .admin-kpi-card {
        padding: 0.88rem;
        border-radius: 18px;
      }
      .admin-kpi-value {
        font-size: 1.35rem;
      }
      .admin-toolbar {
        flex-direction: column;
        align-items: stretch;
        gap: 0.55rem;
      }
      .admin-search-box {
        width: 100%;
        min-width: 0;
        flex: none;
      }
      .admin-toolbar > .admin-action-btn,
      .admin-toolbar > .admin-action-row {
        width: 100%;
      }
      .admin-toolbar > .admin-action-row > .admin-subtab-btn,
      .admin-toolbar > .admin-action-row > .admin-action-btn {
        flex: 1 1 auto;
        text-align: center;
      }
      .admin-card {
        padding: 0.95rem;
        border-radius: 18px;
      }
      .admin-list-row {
        padding: 0.88rem 0.95rem;
        border-radius: 18px;
      }
      .admin-list-row.user-row {
        flex-direction: column;
        align-items: stretch;
        gap: 0.7rem;
      }
      .admin-list-row.user-row > .admin-action-row {
        width: 100%;
        padding-top: 0.6rem;
        border-top: 1px solid var(--gray-100);
      }
      .admin-list-row.user-row > .admin-action-row .admin-action-btn {
        flex: 1 1 auto;
      }
      .admin-card-head {
        flex-direction: column;
        align-items: stretch;
        gap: 0.65rem;
      }
      .admin-card-head > .admin-action-row {
        width: 100%;
        padding-top: 0.5rem;
        border-top: 1px solid var(--gray-100);
      }
      .admin-card-head > .admin-action-row .admin-action-btn {
        flex: 1 1 auto;
        min-height: 38px;
      }
      .admin-card-head > .admin-action-row select.inline-form-input {
        width: 100% !important;
      }
      .admin-card-head > button.admin-action-btn {
        width: 100%;
        min-height: 38px;
      }
      .admin-modal-scroll {
        padding: 1.15rem 1.05rem 2.25rem;
      }
      .admin-dose-inputs {
        grid-template-columns: 1fr 104px;
      }
      .admin-dose-preset-btn {
        padding: 0.3rem 0.58rem;
      }
    }
    .modal-dose-item.clickable {
      cursor: pointer;
    }
    .modal-dose-item.clickable:active {
      transform: scale(0.985);
    }
    .dose-row-arrow {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--primary-light);
      color: var(--primary);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      font-size: 0.75rem;
      transition: all 0.2s ease;
    }
    .modal-dose-item.clickable:active .dose-row-arrow {
      background: var(--primary);
      color: var(--white);
    }
  `;
  document.head.appendChild(styleEl);
}

interface Pet {
  id: string;
  name: string;
  dateOfBirth: string;
  species: string;
  breed: string;
  gender: string;
  microchip: string;
  avatar: string;
}

interface Clinic {
  id: string;
  name: string;
  division: string;
  district: string;
  upazila: string;
  address: string;
  phone: string;
  email: string;
  rating: number;
  totalReviews: number;
  isOpen: boolean;
  openHours: string;
  services: string[];
  logo: string;
  images: string[];
}

interface DoctorReview {
  id?: number;
  name: string;
  avatar: string;
  date: string;
  rating: number;
  text: string;
}

interface Doctor {
  id: string;
  name: string;
  avatar: string;
  specialty: string;
  degree: string;
  university: string;
  experience: string;
  rating: number;
  totalReviews: number;
  status: 'available' | 'busy' | 'offline';
  whatsapp: string;
  facebook: string;
  email: string;
  clinicName: string;
  clinicId: string;
  about: string;
  reviews: DoctorReview[];
}

interface Campaign {
  id: string;
  name: string;
  organizer: string;
  division: string;
  district: string;
  upazila: string;
  address: string;
  phone: string;
  email: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  status: 'upcoming' | 'ongoing' | 'ended';
  type: 'free' | 'discounted';
  vaccines: string[];
  targetPets: string;
  description: string;
  images: string[];
}

interface VaccineDose {
  doseNum: number;
  dueDate: string | null;
  givenDate: string | null;
  status: 'given' | 'given-late' | 'scheduled' | 'overdue' | 'not-given';
  ageAtDose: number | null;
  batchNo: string | null;
  lotNo: string | null;
  clinicName: string | null;
  vetName: string | null;
}

interface VaccineHistoryItem {
  id: string;
  vaccineId: string;
  vaccineName: string;
  manufacturerName: string;
  clinicName: string;
  givenDate: string | null;
  expiryDate: string | null;
  nextDoseDate: string | null;
  status: 'completed' | 'running' | 'expired';
  petId: string;
  doseNumber: number;
  totalDoses: number;
  validityPeriod: string;
  doses: VaccineDose[];
}

interface Vaccine {
  id: string;
  name: string;
  minAgeDays: number;
  intervalDays: number;
  doseIntervals?: number[];
  totalDoses: number;
  validityPeriod: string;
  targetSpecies?: string[];
  image?: string | null;
  doses: VaccineDose[];
}

interface VaccineManufacturer {
  id?: string;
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

interface Owner {
  id?: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  division?: string;
  district?: string;
  upazila?: string;
  postOffice?: string;
  avatar: string;
  authProvider?: 'email' | 'google';
}

interface ConsentState {
  decided: boolean;
  necessary: boolean;
  preferences: boolean;
  cache: boolean;
  acceptedAt: string | null;
}

const CACHE_KEYS = {
  BOOTSTRAP: 'animed_bootstrap_swr_v1',
  DIRECTORY: 'animed_directory_swr_v1',
};

interface UserReviewItem {
  id: number;
  doctorId: string;
  doctorName: string;
  doctorAvatar?: string | null;
  doctorSpecialty?: string;
  clinicId?: string;
  clinicName?: string;
  date: string;
  rating: number;
  text: string;
}

let petsData: Pet[] = [];
let clinicsData: Clinic[] = [];
let doctorsData: Doctor[] = [];
let campaignsData: Campaign[] = [];
let vaccineHistory: VaccineHistoryItem[] = [];
let vaccines: Vaccine[] = [];
let vaccineManufacturers: Record<string, VaccineManufacturer[]> = {};
let appointmentHistory: Array<{ type: string; id: string; status: string; date: string }> = [];
let myReviewsData: UserReviewItem[] = [];
let registeredCampaignIds: string[] = [];
let registeredCampaignEntries: Array<{ id: string; date: string }> = [];
let ownerData: Owner = {
  name: 'Owner',
  email: '',
  phone: 'Not provided',
  location: 'Not provided',
  division: '',
  district: '',
  upazila: '',
  postOffice: '',
  avatar: DEFAULT_OWNER_AVATAR,
};
let consentState: ConsentState = {
  decided: true,
  necessary: true,
  preferences: true,
  cache: true,
  acceptedAt: null,
};

interface SiteSettingSectionItem {
  title: string;
  body: string;
}

interface SiteSettingFeatureItem {
  title: string;
  desc: string;
}

interface SiteSettingsData {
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

const DEFAULT_CLIENT_SITE_SETTINGS: SiteSettingsData = {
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

let siteSettings: SiteSettingsData = {
  ...DEFAULT_CLIENT_SITE_SETTINGS,
  aboutFeatures: DEFAULT_CLIENT_SITE_SETTINGS.aboutFeatures.map((x) => ({ ...x })),
  privacySections: DEFAULT_CLIENT_SITE_SETTINGS.privacySections.map((x) => ({ ...x })),
  termsSections: DEFAULT_CLIENT_SITE_SETTINGS.termsSections.map((x) => ({ ...x })),
};

function renderLogoIconSlot(logoEl: HTMLElement | null, fallbackIconClass: string): void {
  if (!logoEl) return;
  if (siteSettings.appLogo) {
    logoEl.innerHTML = `<img src="${escHtml(siteSettings.appLogo)}" alt="${escHtml(siteSettings.appName)}" style="width:100%;height:100%;object-fit:cover;border-radius:10px;display:block;background:var(--white);">`;
  } else {
    logoEl.innerHTML = `<i class="${fallbackIconClass}"></i>`;
  }
}

function applySiteSettings(incoming?: Partial<SiteSettingsData> | null): void {
  if (incoming && typeof incoming === 'object') {
    siteSettings = {
      ...siteSettings,
      ...incoming,
      aboutFeatures: Array.isArray(incoming.aboutFeatures) && incoming.aboutFeatures.length > 0
        ? incoming.aboutFeatures.map((x) => ({ title: String(x.title || ''), desc: String(x.desc || '') }))
        : siteSettings.aboutFeatures,
      privacySections: Array.isArray(incoming.privacySections) && incoming.privacySections.length > 0
        ? incoming.privacySections.map((x) => ({ title: String(x.title || ''), body: String(x.body || '') }))
        : siteSettings.privacySections,
      termsSections: Array.isArray(incoming.termsSections) && incoming.termsSections.length > 0
        ? incoming.termsSections.map((x) => ({ title: String(x.title || ''), body: String(x.body || '') }))
        : siteSettings.termsSections,
    };
  }

  const brand = siteSettings.appName || 'AniMed+';
  document.title = `${brand} Vaccination Dashboard`;
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', `${brand} Vaccination Dashboard`);

  renderLogoIconSlot(document.getElementById('userHeaderLogo'), 'fas fa-syringe');
  renderLogoIconSlot(document.getElementById('authHeaderLogo'), 'fas fa-syringe');
  renderLogoIconSlot(document.getElementById('adminHeaderLogo'), 'fas fa-syringe');

  const userTitle = document.getElementById('userHeaderTitle');
  if (userTitle) userTitle.textContent = brand;
  const userSub = document.getElementById('userHeaderSubtitle');
  if (userSub) userSub.textContent = siteSettings.appSubtitle || 'Keep your pet protected';

  const adminTitle = document.getElementById('adminHeaderTitle');
  if (adminTitle) adminTitle.textContent = `${brand} Admin`;
  const adminSub = document.getElementById('adminHeaderSub');
  if (adminSub) adminSub.textContent = siteSettings.appSubtitle || 'Platform Management';

  const logoutText = document.getElementById('logoutConfirmText');
  if (logoutText) {
    logoutText.textContent = `Are you sure you want to log out of your ${brand} account? You can always log back in.`;
  }
  const adminLogoutText = document.getElementById('adminLogoutConfirmText');
  if (adminLogoutText) {
    adminLogoutText.textContent = `Are you sure you want to log out of your ${brand} Admin account? You can always sign back in.`;
  }

  if (document.getElementById('settingsPage')?.classList.contains('active')) renderSettingsPage();
  if (document.getElementById('aboutUsPage')?.classList.contains('active')) renderAboutUsPage();
  if (document.getElementById('privacyPolicyPage')?.classList.contains('active')) renderPrivacyPolicyPage();
  if (document.getElementById('termsPage')?.classList.contains('active')) renderTermsPage();
  if (document.getElementById('helpSupportPage')?.classList.contains('active')) renderHelpSupportPage();
}

let directoryLoaded = false;
let directoryPromise: Promise<void> | null = null;
let selectedPetId: string | null = null;

let findCurrentTab: 'doctor' | 'clinic' | 'campaign' = 'doctor',
  findSearchTerm = '';
let clinicsCurrentPage = 1,
  doctorsCurrentPage = 1,
  campaignsCurrentPage = 1;
let clinicsFilteredData: Clinic[] = [],
  doctorsFilteredData: Doctor[] = [],
  campaignsFilteredData: Campaign[] = [];
let petsListCurrentPage = 1,
  petsListSearchTerm = '';
const ITEMS_PER_PAGE = 5;

let reviewTargetType: 'clinic' | 'doctor' | null = null,
  reviewTargetId: string | null = null,
  reviewRating = 0,
  inlineDoctorReviewRating = 0,
  inlineClinicReviewRating = 0,
  editingReviewId: number | null = null,
  pendingDeleteReviewId: number | null = null,
  activeClinicProfileId: string | null = null,
  activeDoctorProfileId: string | null = null,
  pendingAppointmentTarget: { type: 'clinic' | 'doctor'; id: string } | null = null;
let currentAppointmentClinic: string | null = null,
  currentAppointmentDoctor: string | null = null;
let checkFullSelectedPetId: string | null = null,
  checkFullSelectedVaccineId: string | null = null;
let historyFullSelectedPetId: string | null = null,
  historyFullActiveDetailId: string | null = null,
  historyFullCurrentTab: 'completed' | 'running' | 'expired' = 'completed';
let editingPetId: string | null = null;
let adminContext: {
  vaccineId: string;
  manufacturer: VaccineManufacturer;
  petId: string;
  doseIndex: number;
  historyItemId: string | null;
  viewMode: boolean;
} | null = null;
let deleteActionContext: {
  type: 'pet' | 'owner' | 'vaccine-history' | 'vaccine-dose' | 'review';
  id: string | null;
  meta?: { historyId?: string; doseIndex?: number; vaccineName?: string; petName?: string; doseLabel?: string; reviewId?: number; doctorId?: string };
} | null = null;
let homePetsSearchTerm = '';
let petDetailHistoryData: Record<'completed' | 'running' | 'expired', VaccineHistoryItem[]> = {
  completed: [],
  running: [],
  expired: [],
};
let petDetailHistoryTab: 'completed' | 'running' | 'expired' = 'completed';

// ==================== COOKIE & LOCAL SWR CACHE HELPERS ====================
function saveBootstrapToClientCache(data: any): void {
  try {
    localStorage.setItem(CACHE_KEYS.BOOTSTRAP, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // storage quota full or restricted
  }
}

function loadBootstrapFromClientCache(): any | null {
  try {
    const raw = localStorage.getItem(CACHE_KEYS.BOOTSTRAP);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - (parsed.ts || 0) > 1000 * 60 * 60 * 24) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function saveDirectoryToClientCache(data: any): void {
  try {
    localStorage.setItem(CACHE_KEYS.DIRECTORY, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // ignore
  }
}

function loadDirectoryFromClientCache(): any | null {
  try {
    const raw = localStorage.getItem(CACHE_KEYS.DIRECTORY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - (parsed.ts || 0) > 1000 * 60 * 60 * 24) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function clearClientCache(): void {
  try {
    localStorage.removeItem(CACHE_KEYS.BOOTSTRAP);
    localStorage.removeItem(CACHE_KEYS.DIRECTORY);
  } catch {
    // ignore
  }
}

function resolveApiUrl(url: string): string {
  const cfg = (window as any).__ANIMED_CONFIG__;
  if (!cfg || cfg.mode !== 'php') return url;
  if (url === '/api/bootstrap') return 'api/bootstrap.php';
  if (url.startsWith('/api/directory')) return 'api/directory.php' + url.slice('/api/directory'.length);
  if (url === '/api/auth/login') return 'api/owner.php?action=login';
  if (url === '/api/auth/google') return 'api/owner.php?action=google';
  if (url === '/api/auth/register') return 'api/owner.php?action=register';
  if (url === '/api/auth/logout') return 'api/owner.php?action=logout';
  if (url === '/api/owner') return 'api/owner.php';
  if (url === '/api/pets') return 'api/pets.php';
  if (url.startsWith('/api/pets/')) return 'api/pets.php?id=' + url.slice('/api/pets/'.length);
  if (url === '/api/vaccines/administer') return 'api/vaccines.php';
  if (url.startsWith('/api/vaccine-card/')) {
    const shareMatch = url.match(/^\/api\/vaccine-card\/([^/?#]+)\/share(?:\?(.*))?$/);
    if (shareMatch) {
      return `api/vaccines.php?share_pet_id=${shareMatch[1]}${shareMatch[2] ? '&' + shareMatch[2] : ''}`;
    }
    const qIdx = url.indexOf('?');
    const petPart = qIdx === -1 ? url.slice('/api/vaccine-card/'.length) : url.slice('/api/vaccine-card/'.length, qIdx);
    const qsPart = qIdx === -1 ? '' : '&' + url.slice(qIdx + 1);
    return 'api/vaccines.php?card_pet_id=' + petPart + qsPart;
  }
  if (url.startsWith('/api/verify/')) {
    const tok = url.slice('/api/verify/'.length);
    return 'verify.php?token=' + encodeURIComponent(tok) + '&format=json';
  }
  if (url === '/api/appointments') return 'api/appointments.php?action=appointment';
  if (url === '/api/reviews') return 'api/appointments.php?action=review';
  if (url === '/api/campaigns/join') return 'api/appointments.php?action=campaign';
  return url;
}

const SESSION_STORAGE_KEYS = {
  TOKEN: 'animed_session_token',
  LOGGED_OUT: 'animed_logged_out',
};

function getStoredSessionToken(): string {
  try {
    const persistent = localStorage.getItem(SESSION_STORAGE_KEYS.TOKEN);
    if (persistent) return persistent;
    const legacy = sessionStorage.getItem(SESSION_STORAGE_KEYS.TOKEN);
    if (legacy) {
      localStorage.setItem(SESSION_STORAGE_KEYS.TOKEN, legacy);
      return legacy;
    }
    return '';
  } catch {
    return '';
  }
}

function setStoredSessionToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(SESSION_STORAGE_KEYS.TOKEN, token);
      sessionStorage.setItem(SESSION_STORAGE_KEYS.TOKEN, token);
      localStorage.removeItem(SESSION_STORAGE_KEYS.LOGGED_OUT);
      sessionStorage.removeItem(SESSION_STORAGE_KEYS.LOGGED_OUT);
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEYS.TOKEN);
      sessionStorage.removeItem(SESSION_STORAGE_KEYS.TOKEN);
    }
  } catch {
    // ignore storage errors
  }
}

function isExplicitlyLoggedOut(): boolean {
  try {
    return (
      localStorage.getItem(SESSION_STORAGE_KEYS.LOGGED_OUT) === '1' ||
      sessionStorage.getItem(SESSION_STORAGE_KEYS.LOGGED_OUT) === '1'
    );
  } catch {
    return false;
  }
}

function clearLoggedOutState(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEYS.LOGGED_OUT);
    sessionStorage.removeItem(SESSION_STORAGE_KEYS.LOGGED_OUT);
  } catch {
    // ignore
  }
}

function markLoggedOutState(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEYS.TOKEN);
    sessionStorage.removeItem(SESSION_STORAGE_KEYS.TOKEN);
    localStorage.setItem(SESSION_STORAGE_KEYS.LOGGED_OUT, '1');
    sessionStorage.setItem(SESSION_STORAGE_KEYS.LOGGED_OUT, '1');
  } catch {
    // ignore
  }
}

function resetClientUserState(): void {
  petsData = [];
  vaccineHistory = [];
  appointmentHistory = [];
  myReviewsData = [];
  registeredCampaignIds = [];
  registeredCampaignEntries = [];
  pendingDeleteReviewId = null;
  pendingAppointmentTarget = null;
  ownerData = {
    name: 'Guest',
    email: '',
    phone: '',
    location: '',
    division: '',
    district: '',
    upazila: '',
    postOffice: '',
    avatar: DEFAULT_OWNER_AVATAR,
  };
  const greet = document.getElementById('welcomeGreeting');
  if (greet) greet.textContent = '';
  const sideName = document.getElementById('sidebarUserName');
  if (sideName) sideName.textContent = '';
  const sideEmail = document.getElementById('sidebarUserEmail');
  if (sideEmail) sideEmail.textContent = '';
  const rem = document.getElementById('reminderCardContainer');
  if (rem) {
    rem.innerHTML = '';
    rem.style.display = 'none';
  }
  const notifBadge = document.getElementById('headerNotifBadge');
  if (notifBadge) {
    notifBadge.classList.remove('visible', 'success');
    notifBadge.textContent = '';
  }
}

function setAuthenticatedShellVisible(visible: boolean): void {
  const displayVal = visible ? '' : 'none';
  const selectors = ['.sidebar', '.sidebar-overlay', '.app-header', '.main-content', '.bottom-nav'];
  selectors.forEach((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (el) el.style.display = displayVal;
  });
}

let googleRecoveryInFlight: Promise<boolean> | null = null;
let googleAuthInFlight = false;

async function recoverGoogleSqlSession(user: FirebaseUser): Promise<boolean> {
  if (googleRecoveryInFlight) return googleRecoveryInFlight;

  googleRecoveryInFlight = (async () => {
    try {
      const idToken = await user.getIdToken(true);
      clearLoggedOutState();
      const res = await rawApiJson<{ authenticated?: boolean; sessionToken?: string }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      if (res.ok && res.data?.sessionToken) {
        setStoredSessionToken(String(res.data.sessionToken));
      }
      return true;
    } catch {
      return false;
    } finally {
      googleRecoveryInFlight = null;
    }
  })();

  return googleRecoveryInFlight;
}

async function rawApiJson<T = any>(url: string, options: RequestInit = {}): Promise<{ ok: boolean; status: number; data: any }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  const token = getStoredSessionToken();
  if (token) {
    headers['X-Animed-Session'] = token;
  }
  if (isExplicitlyLoggedOut()) {
    headers['X-Animed-Logged-Out'] = '1';
  }

  const res = await fetch(resolveApiUrl(url), {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return { ok: true, status: res.status, data } as any;
}

async function apiJson<T = any>(url: string, options: RequestInit = {}, allowAuthRetry = true): Promise<T> {
  try {
    const res = await rawApiJson<T>(url, options);
    return res.data as T;
  } catch (err: any) {
    if (
      err?.status === 401 &&
      allowAuthRetry &&
      !url.startsWith('/api/auth/') &&
      !isExplicitlyLoggedOut() &&
      firebaseAuth.currentUser
    ) {
      const recovered = await recoverGoogleSqlSession(firebaseAuth.currentUser);
      if (recovered) {
        return apiJson<T>(url, options, false);
      }
    }
    throw err;
  }
}

const ADMIN_STORAGE_KEYS = {
  TOKEN: 'animed_admin_session_token',
  LOGGED_OUT: 'animed_admin_logged_out',
};

function getStoredAdminToken(): string {
  try {
    return localStorage.getItem(ADMIN_STORAGE_KEYS.TOKEN) || sessionStorage.getItem(ADMIN_STORAGE_KEYS.TOKEN) || '';
  } catch {
    return '';
  }
}

function setStoredAdminToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(ADMIN_STORAGE_KEYS.TOKEN, token);
      sessionStorage.setItem(ADMIN_STORAGE_KEYS.TOKEN, token);
      localStorage.removeItem(ADMIN_STORAGE_KEYS.LOGGED_OUT);
      sessionStorage.removeItem(ADMIN_STORAGE_KEYS.LOGGED_OUT);
    } else {
      localStorage.removeItem(ADMIN_STORAGE_KEYS.TOKEN);
      sessionStorage.removeItem(ADMIN_STORAGE_KEYS.TOKEN);
    }
  } catch {
    // ignore
  }
}

function isAdminExplicitlyLoggedOut(): boolean {
  try {
    return (
      localStorage.getItem(ADMIN_STORAGE_KEYS.LOGGED_OUT) === '1' ||
      sessionStorage.getItem(ADMIN_STORAGE_KEYS.LOGGED_OUT) === '1'
    );
  } catch {
    return false;
  }
}

function markAdminLoggedOut(): void {
  try {
    localStorage.removeItem(ADMIN_STORAGE_KEYS.TOKEN);
    sessionStorage.removeItem(ADMIN_STORAGE_KEYS.TOKEN);
    localStorage.setItem(ADMIN_STORAGE_KEYS.LOGGED_OUT, '1');
    sessionStorage.setItem(ADMIN_STORAGE_KEYS.LOGGED_OUT, '1');
  } catch {
    // ignore
  }
}

function clearAdminLoggedOut(): void {
  try {
    localStorage.removeItem(ADMIN_STORAGE_KEYS.LOGGED_OUT);
    sessionStorage.removeItem(ADMIN_STORAGE_KEYS.LOGGED_OUT);
  } catch {
    // ignore
  }
}

async function adminApiJson<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  const token = getStoredAdminToken();
  if (token) headers['X-Animed-Admin-Session'] = token;
  if (isAdminExplicitlyLoggedOut()) headers['X-Animed-Admin-Logged-Out'] = '1';

  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

const DOCTOR_STORAGE_KEYS = {
  TOKEN: 'animed_doctor_session_token',
  LOGGED_OUT: 'animed_doctor_logged_out',
};

function getStoredDoctorToken(): string {
  try {
    return localStorage.getItem(DOCTOR_STORAGE_KEYS.TOKEN) || sessionStorage.getItem(DOCTOR_STORAGE_KEYS.TOKEN) || '';
  } catch {
    return '';
  }
}

function setStoredDoctorToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(DOCTOR_STORAGE_KEYS.TOKEN, token);
      sessionStorage.setItem(DOCTOR_STORAGE_KEYS.TOKEN, token);
      localStorage.removeItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT);
      sessionStorage.removeItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT);
    } else {
      localStorage.removeItem(DOCTOR_STORAGE_KEYS.TOKEN);
      sessionStorage.removeItem(DOCTOR_STORAGE_KEYS.TOKEN);
    }
  } catch {
    // ignore
  }
}

function isDoctorExplicitlyLoggedOut(): boolean {
  try {
    return (
      localStorage.getItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT) === '1' ||
      sessionStorage.getItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT) === '1'
    );
  } catch {
    return false;
  }
}

function markDoctorLoggedOut(): void {
  try {
    localStorage.removeItem(DOCTOR_STORAGE_KEYS.TOKEN);
    sessionStorage.removeItem(DOCTOR_STORAGE_KEYS.TOKEN);
    localStorage.setItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT, '1');
    sessionStorage.setItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT, '1');
  } catch {
    // ignore
  }
}

function clearDoctorLoggedOut(): void {
  try {
    localStorage.removeItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT);
    sessionStorage.removeItem(DOCTOR_STORAGE_KEYS.LOGGED_OUT);
  } catch {
    // ignore
  }
}

async function doctorApiJson<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  const token = getStoredDoctorToken();
  if (token) headers['X-Animed-Doctor-Session'] = token;
  if (isDoctorExplicitlyLoggedOut()) headers['X-Animed-Doctor-Logged-Out'] = '1';

  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

function applyBootstrapPayload(data: any): void {
  if (data.siteSettings) {
    applySiteSettings(data.siteSettings);
  }
  if (data.consent) {
    consentState = data.consent;
  }
  if (data.authenticated === false) {
    setStoredSessionToken('');
    resetClientUserState();
    if (
      !document.getElementById('adminPanelPage')?.classList.contains('active') &&
      !document.getElementById('doctorPanelPage')?.classList.contains('active')
    ) {
      const portalFromHash = routeToAuthMode(parseHash().route);
      openAuthPage(portalFromHash, false);
    }
    return;
  }
  if (data.sessionToken) {
    setStoredSessionToken(String(data.sessionToken));
  }
  closeAuthPage();
  if (data.owner) {
    ownerData = {
      ...data.owner,
      avatar: normalizeOwnerAvatar(data.owner.avatar),
    };
  }
  if (Array.isArray(data.pets)) petsData = data.pets;
  if (Array.isArray(data.vaccines)) vaccines = data.vaccines;
  if (data.vaccineManufacturers) vaccineManufacturers = data.vaccineManufacturers;
  if (Array.isArray(data.vaccineHistory)) vaccineHistory = data.vaccineHistory;
  if (Array.isArray(data.appointments)) appointmentHistory = data.appointments;
  if (Array.isArray(data.myReviews)) myReviewsData = data.myReviews;
  if (Array.isArray(data.registeredCampaignIds)) registeredCampaignIds = data.registeredCampaignIds;
  if (Array.isArray(data.registeredCampaigns)) {
    registeredCampaignEntries = data.registeredCampaigns;
  } else if (Array.isArray(data.registeredCampaignIds)) {
    registeredCampaignEntries = data.registeredCampaignIds.map((id: string) => ({ id, date: '' }));
  }

  syncOwnerHeaderAndSidebar();
  renderDashboard();
  if (
    document.getElementById('checkVaccineFullPage')?.classList.contains('active') &&
    checkFullSelectedVaccineId &&
    document.getElementById('check-full-step-manufacturer')?.classList.contains('active')
  ) {
    loadCheckFullManufacturerStep(checkFullSelectedVaccineId);
  }
  if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
    renderPetDetailContent(selectedPetId);
  }
  if (document.getElementById('petHistoryModalPage')?.classList.contains('active') && selectedPetId) {
    renderPetHistoryModal(selectedPetId);
  }
  if (document.getElementById('petIneligibleModalPage')?.classList.contains('active') && selectedPetId) {
    renderPetIneligibleModal(selectedPetId);
  }
  if (
    document.getElementById('historyFullPage')?.classList.contains('active') &&
    document.getElementById('history-full-step-detail')?.classList.contains('active') &&
    historyFullActiveDetailId
  ) {
    const freshDetail = vaccineHistory.find((h) => h.id === historyFullActiveDetailId);
    const detailEl = document.getElementById('historyFullVaccineDetailContent');
    if (freshDetail && detailEl) detailEl.innerHTML = renderVaccineDetailContent(freshDetail);
  }
  if (document.getElementById('settingsPage')?.classList.contains('active')) {
    renderSettingsPage();
  }
  if (document.getElementById('userReviewsPage')?.classList.contains('active')) {
    renderUserReviewsPage();
  }
  if (document.getElementById('userAppointmentsPage')?.classList.contains('active')) {
    renderUserAppointmentsPage();
  }
  if (document.getElementById('notificationsPage')?.classList.contains('active')) {
    renderNotificationsSheet();
  }
}

function syncOwnerHeaderAndSidebar(): void {
  const greet = document.getElementById('welcomeGreeting');
  if (greet) {
    const firstName = (ownerData.name || 'Owner').trim().split(/\s+/)[0] || 'Owner';
    greet.textContent = `Hi, ${firstName}! 👋`;
  }
  const sideName = document.getElementById('sidebarUserName');
  if (sideName) sideName.textContent = ownerData.name;
  const sideEmail = document.getElementById('sidebarUserEmail');
  if (sideEmail) sideEmail.textContent = ownerData.email;
  const sideAvatar = document.getElementById('sidebarUserAvatar') as HTMLImageElement | null;
  if (sideAvatar) sideAvatar.src = normalizeOwnerAvatar(ownerData.avatar);
}

async function ensureDirectoryLoaded(force = false): Promise<void> {
  if (directoryLoaded && !force) return;
  if (directoryPromise && !force) return directoryPromise;

  directoryPromise = (async () => {
    try {
      const data = await apiJson<{ clinics?: Clinic[]; doctors?: Doctor[]; campaigns?: Campaign[] }>(
        '/api/directory?type=all'
      );
      if (Array.isArray(data.clinics)) clinicsData = data.clinics;
      if (Array.isArray(data.doctors)) doctorsData = data.doctors;
      if (Array.isArray(data.campaigns)) campaignsData = data.campaigns;
      directoryLoaded = true;
      saveDirectoryToClientCache(data);
    } finally {
      directoryPromise = null;
    }
  })();

  return directoryPromise;
}

async function refreshBootstrap(): Promise<void> {
  const data = await apiJson<any>('/api/bootstrap');
  applyBootstrapPayload(data);
  if (data.authenticated !== false) {
    saveBootstrapToClientCache(data);
  }
}

// ==================== HASH HELPERS ====================
function pushHash(hash: string): void {
  if (window.location.hash === '#' + hash) return;
  window.location.hash = hash;
}
function popHashIf(prefix: string): boolean {
  const current = (window.location.hash || '').replace(/^#/, '');
  if (!current) return false;
  if (current === prefix || current.startsWith(prefix + '/')) {
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      window.location.hash = '';
    }
    return true;
  }
  return false;
}
function clearHashIf(prefix: string): void {
  const current = (window.location.hash || '').replace(/^#/, '');
  if (!current) return;
  if (current === prefix || current.startsWith(prefix + '/')) {
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      window.location.hash = '';
    }
  }
}
function parseHash(): { route: string | null; parts: string[] } {
  const raw = (window.location.hash || '').replace(/^#/, '');
  if (!raw) return { route: null, parts: [] };
  const segments = raw.split('/');
  return { route: segments[0], parts: segments.slice(1) };
}
function isHashRoute(route: string): boolean {
  return (window.location.hash || '').replace(/^#/, '').split('/')[0] === route;
}

// ==================== UTILITY FUNCTIONS ====================
function calculateAgeInDays(birthDate: string): number | null {
  if (!birthDate) return null;
  const birth = new Date(birthDate + 'T00:00:00Z');
  const now = new Date();
  const nowUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const birthUTC = Date.UTC(birth.getUTCFullYear(), birth.getUTCMonth(), birth.getUTCDate());
  return Math.floor((nowUTC - birthUTC) / (1000 * 60 * 60 * 24));
}
function formatAge(days: number | null): string {
  if (days === null) return 'Unknown';
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30);
  const remainingDays = days % 30;
  if (years > 0) return `${years}y ${months}m ${remainingDays}d`;
  if (months > 0) return `${months}m ${remainingDays}d`;
  return `${days} days`;
}
function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Not scheduled';
  const d = new Date(dateStr + 'T00:00:00Z');
  const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' };
  return d.toLocaleDateString('en-US', options);
}
function daysFromNow(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr + 'T00:00:00Z');
  const now = new Date();
  const nowUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUTC = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate());
  return Math.round((targetUTC - nowUTC) / (1000 * 60 * 60 * 24));
}
function daysOverdue(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const days = daysFromNow(dateStr);
  return days !== null ? Math.abs(days) : null;
}
function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
function todayISOLocal(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function isHistoryRecordExpired(item: VaccineHistoryItem): boolean {
  if (item.status === 'expired') return true;
  if (item.status === 'completed' && item.expiryDate) {
    const daysValid = daysFromNow(item.expiryDate);
    if (daysValid !== null && daysValid < 0) return true;
  }
  return false;
}
function hasActiveVaccineRecord(petId: string, vaccineId: string, excludeHistoryId?: string | null): boolean {
  return vaccineHistory.some((h) => {
    if (h.petId !== petId || h.vaccineId !== vaccineId) return false;
    if (excludeHistoryId && h.id === excludeHistoryId) return false;
    return !isHistoryRecordExpired(h);
  });
}
async function withButtonSpinner<T>(btn: HTMLButtonElement | null | undefined, fn: () => Promise<T>): Promise<T> {
  if (!btn) return fn();
  const origHtml = btn.innerHTML;
  const origDisabled = btn.disabled;
  const spinnerHtml =
    '<span style="display:inline-block;width:16px;height:16px;border:2px solid rgba(255,255,255,0.35);border-top-color:currentColor;border-radius:50%;animation:spin 0.8s linear infinite;vertical-align:middle;"></span>';
  btn.innerHTML = spinnerHtml;
  btn.disabled = true;
  try {
    return await fn();
  } finally {
    btn.innerHTML = origHtml;
    btn.disabled = origDisabled;
  }
}
function renderRatingStars(rating: number): string {
  let stars = '';
  for (let i = 1; i <= 5; i++) {
    if (i <= Math.floor(rating)) stars += '<i class="fas fa-star filled"></i>';
    else if (i === Math.ceil(rating) && !Number.isInteger(rating)) stars += '<i class="fas fa-star-half-alt filled"></i>';
    else stars += '<i class="far fa-star empty"></i>';
  }
  return stars;
}
function showToast(message: string, type: 'success' | 'error' | 'info' = 'success'): void {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `custom-toast ${type}`;
  const icons: Record<string, string> = { success: 'check-circle', error: 'times-circle', info: 'info-circle' };
  toast.innerHTML = `<i class="fas fa-${icons[type] || 'info-circle'}"></i><span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = 'slideUp 0.4s ease forwards';
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}
function renderPagination(
  containerId: string,
  infoId: string,
  currentPage: number,
  totalPages: number,
  totalItems: number,
  onPageChange: string
): void {
  const container = document.getElementById(containerId);
  const info = document.getElementById(infoId);
  if (!container || totalPages <= 1) {
    if (container) container.innerHTML = '';
    if (info) info.textContent = '';
    return;
  }
  let html = '';
  html += `<button class="pagination-btn" onclick="${onPageChange}(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>`;
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= currentPage - 1 && i <= currentPage + 1)) {
      html += `<button class="pagination-btn ${i === currentPage ? 'active' : ''}" onclick="${onPageChange}(${i})">${i}</button>`;
    } else if (i === currentPage - 2 || i === currentPage + 2) {
      html += `<span style="color: var(--gray-400); font-weight: 700;">...</span>`;
    }
  }
  html += `<button class="pagination-btn" onclick="${onPageChange}(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>`;
  container.innerHTML = html;
  if (info) info.textContent = `Page ${currentPage} of ${totalPages} · ${totalItems} items`;
}
function paginateData<T>(data: T[], page: number): { items: T[]; totalPages: number } {
  const totalPages = Math.ceil(data.length / ITEMS_PER_PAGE);
  const start = (page - 1) * ITEMS_PER_PAGE;
  return { items: data.slice(start, start + ITEMS_PER_PAGE), totalPages };
}

function getClinicNames(): string[] {
  return [...new Set(clinicsData.map((c) => c.name))].sort();
}
function getVetNamesForClinic(clinicName: string): string[] {
  const cleanClinic = (clinicName || '').trim().toLowerCase();
  if (!cleanClinic) return [];
  const matchedClinic = clinicsData.find((c) => c.name.trim().toLowerCase() === cleanClinic);
  const filtered = doctorsData.filter((d) => {
    if (matchedClinic && d.clinicId === matchedClinic.id) return true;
    return (d.clinicName || '').trim().toLowerCase() === cleanClinic;
  });
  return [...new Set(filtered.map((d) => d.name))].sort();
}
function buildSelect2OptionsHtml(options: string[], selectedVal: string): string {
  const cleanSelected = (selectedVal || '').trim();
  const list = [...options];
  if (cleanSelected && !list.some((n) => n.toLowerCase() === cleanSelected.toLowerCase())) {
    list.unshift(cleanSelected);
  }
  const matched =
    list.find((n) => n.toLowerCase() === cleanSelected.toLowerCase()) || cleanSelected;
  return (
    '<option value=""></option>' +
    list
      .map((n) => {
        const isSel = matched && n === matched ? ' selected' : '';
        return `<option value="${escHtml(n)}"${isSel}>${escHtml(n)}</option>`;
      })
      .join('')
  );
}

// ==================== REMINDERS, NOTIFICATIONS & DASHBOARD ====================
function isVaccineReplacedByNewer(
  vaccineId: string,
  petId: string,
  givenDate: string | null,
  _nowUTC: number,
  excludeHistoryId?: string | null
): boolean {
  return vaccineHistory.some((h) => {
    if (excludeHistoryId && h.id === excludeHistoryId) return false;
    if (h.petId !== petId || h.vaccineId !== vaccineId) return false;
    if (isHistoryRecordExpired(h)) return false;
    if (givenDate && h.givenDate && h.givenDate < givenDate) return false;
    if (h.status === 'completed') return true;
    if (h.status === 'running') {
      return Array.isArray(h.doses) && h.doses.some((d) => d.status === 'given' || d.status === 'given-late');
    }
    return false;
  });
}

function getReminders() {
  const reminders: Array<{
    type: 'danger' | 'warning' | 'success';
    kind?: 'history' | 'eligible' | 'success';
    icon: string;
    title: string;
    meta: string;
    historyItem?: any;
    petId?: string;
    vaccineId?: string;
    dedupKey?: string;
    priority: number;
  }> = [];
  const now = new Date();
  const nowUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  vaccineHistory.forEach((item) => {
    const expiredItem = isHistoryRecordExpired(item);
    if (item.expiryDate && (expiredItem || item.status === 'completed' || item.status === 'expired')) {
      const expiryDate = new Date(item.expiryDate + 'T00:00:00Z');
      const expiryUTC = Date.UTC(expiryDate.getUTCFullYear(), expiryDate.getUTCMonth(), expiryDate.getUTCDate());
      const daysUntilExpiry = Math.round((expiryUTC - nowUTC) / (1000 * 60 * 60 * 24));
      if (daysUntilExpiry < 0) {
        if (!isVaccineReplacedByNewer(item.vaccineId, item.petId, item.givenDate, nowUTC, item.id)) {
          reminders.push({
            type: 'danger',
            kind: 'history',
            icon: 'fa-calendar-times',
            title: `${item.vaccineName} Expired`,
            meta: `Expired on ${formatDate(item.expiryDate)} · Please revaccinate`,
            historyItem: item,
            priority: 1,
          });
        }
      } else if (daysUntilExpiry <= 7 && daysUntilExpiry >= 0) {
        if (!isVaccineReplacedByNewer(item.vaccineId, item.petId, item.givenDate, nowUTC, item.id)) {
          reminders.push({
            type: 'warning',
            kind: 'history',
            icon: 'fa-hourglass-half',
            title: `${item.vaccineName} Expiring Soon`,
            meta: `Expires in ${daysUntilExpiry} days · ${formatDate(item.expiryDate)}`,
            historyItem: item,
            priority: 2,
          });
        }
      }
    }
    if (item.status === 'running' && item.doses) {
      const totalDoses = item.totalDoses || item.doses.length;
      item.doses.forEach((dose) => {
        const isBooster = dose.doseNum === totalDoses && totalDoses > 1;
        const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th'];
        const doseLabel = isBooster ? 'Booster' : ordinalLabels[dose.doseNum] || `${dose.doseNum}th`;
        if (dose.status === 'scheduled' && dose.dueDate) {
          const dueDate = new Date(dose.dueDate + 'T00:00:00Z');
          const dueUTC = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
          const daysUntilDue = Math.round((dueUTC - nowUTC) / (1000 * 60 * 60 * 24));
          if (daysUntilDue <= 7 && daysUntilDue >= 0) {
            reminders.push({
              type: 'warning',
              kind: 'history',
              icon: 'fa-calendar-alt',
              title: `${doseLabel} Dose Upcoming`,
              meta: `${item.vaccineName} · Due on ${formatDate(dose.dueDate)}`,
              historyItem: item,
              priority: 2,
            });
          }
        }
        if (dose.status === 'overdue' && dose.dueDate) {
          const dueDate = new Date(dose.dueDate + 'T00:00:00Z');
          const dueUTC = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
          const overdueDays = Math.round((nowUTC - dueUTC) / (1000 * 60 * 60 * 24));
          reminders.push({
            type: 'danger',
            kind: 'history',
            icon: 'fa-exclamation-triangle',
            title: `${doseLabel} Dose Overdue`,
            meta: `${item.vaccineName} · ${overdueDays} days overdue`,
            historyItem: item,
            priority: 1,
          });
        }
      });
    }
  });

  const eligibleUnvaccinatedPetIds = new Set<string>();
  petsData.forEach((pet) => {
    const petAgeDays = calculateAgeInDays(pet.dateOfBirth);
    if (petAgeDays === null) return;
    vaccines.forEach((vaccine) => {
      if (!isVaccineForPetSpecies(vaccine, pet.species)) return;
      const mfgs = vaccineManufacturers[vaccine.id] || [];
      if (mfgs.length === 0) return;
      if (petAgeDays < getVaccineEffectiveMinAgeDays(vaccine)) return;
      const hasAnyRecord = vaccineHistory.some((h) => h.petId === pet.id && h.vaccineId === vaccine.id);
      if (hasAnyRecord) return;
      eligibleUnvaccinatedPetIds.add(pet.id);
      reminders.push({
        type: 'warning',
        kind: 'eligible',
        icon: 'fa-syringe',
        title: `Please vaccinate ${pet.name}`,
        meta: `${vaccine.name} · Eligible for vaccination`,
        petId: pet.id,
        vaccineId: vaccine.id,
        dedupKey: `ELIGIBLE-${pet.id}-${vaccine.id}`,
        priority: 2,
      });
    });
  });

  const byItem: Record<string, (typeof reminders)[0]> = {};
  reminders.forEach((r) => {
    const key = r.dedupKey || r.historyItem?.id || `${r.title}-${r.meta}`;
    if (!byItem[key] || byItem[key].priority > r.priority) byItem[key] = r;
  });
  const deduped = Object.values(byItem);

  const dangerPetIds = new Set(
    deduped.filter((r) => r.type === 'danger' && r.historyItem?.petId).map((r) => r.historyItem.petId)
  );
  const petIdsWithRecords = [...new Set(vaccineHistory.map((h) => h.petId))];
  petIdsWithRecords.forEach((petId) => {
    if (dangerPetIds.has(petId) || eligibleUnvaccinatedPetIds.has(petId)) return;
    const petRecords = vaccineHistory.filter((h) => h.petId === petId);
    const hasActive = petRecords.some((h) => {
      if (h.status === 'running') {
        return (
          Array.isArray(h.doses) &&
          h.doses.some((d) => d.status === 'given' || d.status === 'given-late') &&
          !h.doses.some((d) => d.status === 'overdue')
        );
      }
      if (h.status === 'completed' && h.expiryDate) {
        const exp = new Date(h.expiryDate + 'T00:00:00Z');
        const expUTC = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
        return expUTC >= nowUTC;
      }
      return false;
    });
    if (!hasActive) return;
    const pet = petsData.find((p) => p.id === petId);
    const petName = pet ? pet.name : 'Your pet';
    deduped.push({
      type: 'success',
      kind: 'success',
      icon: 'fa-shield-alt',
      title: `${petName} is fully protected`,
      meta: `All vaccinations are up to date · No action needed`,
      historyItem: { id: 'SUCCESS-' + petId, petId, __isSuccess: true },
      dedupKey: `SUCCESS-${petId}`,
      priority: 3,
    });
  });

  deduped.sort((a, b) => a.priority - b.priority);
  return deduped;
}

function renderReminderCard(): void {
  renderHomePetsList();
}

function getNotifications(): Array<{
  category: 'overdue' | 'expired' | 'completed';
  tag: string;
  icon: string;
  title: string;
  meta: string;
  historyItem: VaccineHistoryItem;
  priority: number;
}> {
  const items: Array<{
    category: 'overdue' | 'expired' | 'completed';
    tag: string;
    icon: string;
    title: string;
    meta: string;
    historyItem: VaccineHistoryItem;
    priority: number;
  }> = [];
  const now = new Date();
  const nowUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

  vaccineHistory.forEach((item) => {
    const pet = petsData.find((p) => p.id === item.petId);
    const petName = pet ? pet.name : 'Unknown Pet';

    if (item.status === 'running' && Array.isArray(item.doses)) {
      const totalDoses = item.totalDoses || item.doses.length;
      item.doses.forEach((dose) => {
        if (dose.status !== 'overdue') return;
        const isBooster = dose.doseNum === totalDoses && totalDoses > 1;
        const doseLabel = isBooster ? 'Booster' : ordinalLabels[dose.doseNum] || `${dose.doseNum}th`;
        let overdueMeta = 'Action required';
        if (dose.dueDate) {
          const dueDate = new Date(dose.dueDate + 'T00:00:00Z');
          const dueUTC = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
          const overdueDays = Math.max(0, Math.round((nowUTC - dueUTC) / (1000 * 60 * 60 * 24)));
          overdueMeta = overdueDays > 0 ? `${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue` : `Due on ${formatDate(dose.dueDate)}`;
        }
        items.push({
          category: 'overdue',
          tag: 'Dose Overdue',
          icon: 'fa-exclamation-triangle',
          title: `${doseLabel} Dose Overdue`,
          meta: `${petName} · ${item.vaccineName} · ${overdueMeta}`,
          historyItem: item,
          priority: 1,
        });
      });
    }

    const isExpired = isHistoryRecordExpired(item);

    if (isExpired) {
      if (!isVaccineReplacedByNewer(item.vaccineId, item.petId, item.givenDate, nowUTC, item.id)) {
        items.push({
          category: 'expired',
          tag: 'Dose Expired',
          icon: 'fa-calendar-times',
          title: `${item.vaccineName} Expired`,
          meta: `${petName} · ${item.expiryDate ? `Expired on ${formatDate(item.expiryDate)} · Please revaccinate` : 'Vaccination expired · Please revaccinate'}`,
          historyItem: item,
          priority: 1,
        });
      }
      return;
    }

    if (item.status === 'completed') {
      const totalDoses = item.totalDoses || (Array.isArray(item.doses) ? item.doses.length : 1);
      const validMeta = item.expiryDate ? ` · Valid until ${formatDate(item.expiryDate)}` : '';
      items.push({
        category: 'completed',
        tag: 'Full Dose Completed',
        icon: 'fa-check-circle',
        title: `${item.vaccineName} Completed`,
        meta: `${petName} · All ${totalDoses} dose${totalDoses > 1 ? 's' : ''} completed${validMeta}`,
        historyItem: item,
        priority: 2,
      });
    }
  });

  items.sort((a, b) => a.priority - b.priority);
  return items;
}

function updateNotificationBadge(): void {
  const badge = document.getElementById('headerNotifBadge');
  if (!badge) return;
  const list = getNotifications();
  if (list.length === 0) {
    badge.classList.remove('visible', 'success');
    badge.textContent = '';
    return;
  }
  const hasAlert = list.some((n) => n.category === 'overdue' || n.category === 'expired');
  badge.textContent = list.length > 9 ? '9+' : String(list.length);
  badge.classList.add('visible');
  badge.classList.toggle('success', !hasAlert);
}

function renderNotificationsSheet(): void {
  const body = document.getElementById('notificationsBody');
  if (!body) return;
  const list = getNotifications();
  if (list.length === 0) {
    body.innerHTML =
      '<div class="empty-state"><i class="fas fa-bell-slash"></i><div class="empty-title">No notifications</div><div class="empty-desc">Updates for completed doses, overdue doses, and expired vaccines will appear here.</div></div>';
    return;
  }
  body.innerHTML = list
    .map(
      (n) => `<div class="notif-item ${n.category}" onclick='openNotificationDetail(${JSON.stringify(n.historyItem).replace(/'/g, '&apos;')})'>
        <div class="notif-icon"><i class="fas ${n.icon}"></i></div>
        <div class="notif-body">
          <div class="notif-top-row"><span class="notif-tag">${escHtml(n.tag)}</span></div>
          <div class="notif-title">${escHtml(n.title)}</div>
          <div class="notif-meta">${escHtml(n.meta)}</div>
        </div>
        <div class="notif-arrow"><i class="fas fa-chevron-right"></i></div>
      </div>`
    )
    .join('');
}

function openNotificationsModal(): void {
  renderNotificationsSheet();
  const page = document.getElementById('notificationsPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  if (curHash !== '#notifications') {
    (window as any).__prevHashBeforeNotifications = curHash;
    (window as any).__pushedNotificationsHash = true;
  } else {
    (window as any).__pushedNotificationsHash = false;
  }
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('notifications');
}

function hideNotificationsUI(): void {
  const page = document.getElementById('notificationsPage');
  (window as any).__pushedNotificationsHash = false;
  if (!page || !page.classList.contains('active')) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
}

function closeNotificationsModal(): void {
  const pushed = Boolean((window as any).__pushedNotificationsHash);
  const prev = (window as any).__prevHashBeforeNotifications as string | undefined;
  hideNotificationsUI();
  if (window.location.hash === '#notifications') {
    if (pushed) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    try {
      history.replaceState(
        null,
        '',
        prev && prev !== '#notifications' ? prev : window.location.pathname + window.location.search
      );
    } catch {
      popHashIf('notifications');
    }
  }
}

function openNotificationDetail(historyItem: VaccineHistoryItem): void {
  hideNotificationsUI();
  if (window.location.hash === '#notifications') {
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      popHashIf('notifications');
    }
  }
  openReminderVaccineDetail(historyItem);
}

function getPetVaccinationStatusInfo(
  pet: Pet,
  dangerPetIds?: Set<string>
): {
  isProtected: boolean;
  hasDanger: boolean;
  cardState: 'protected' | 'attention' | 'unvaccinated';
  badgeIcon: string;
  statusText: string;
  ageDays: number | null;
} {
  const now = new Date();
  const nowUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const resolvedDangerIds =
    dangerPetIds ||
    new Set(
      getReminders()
        .filter((r) => r.type === 'danger' && r.historyItem?.petId)
        .map((r) => r.historyItem.petId)
    );

  const petRecords = vaccineHistory.filter((h) => h.petId === pet.id);
  const petAgeDays = calculateAgeInDays(pet.dateOfBirth);
  const eligibleVaccines =
    petAgeDays !== null
      ? vaccines.filter(
          (v) =>
            isVaccineForPetSpecies(v, pet.species) &&
            (vaccineManufacturers[v.id]?.length || 0) > 0 &&
            petAgeDays >= getVaccineEffectiveMinAgeDays(v)
        )
      : [];
  const hasNoEligibleVaccines = petAgeDays !== null && eligibleVaccines.length === 0;
  const hasDanger = resolvedDangerIds.has(pet.id);

  const isVaccineActivelyCovered = (vaccineId: string): boolean =>
    petRecords.some((h) => {
      if (h.vaccineId !== vaccineId) return false;
      if (h.status === 'running') {
        return (
          Array.isArray(h.doses) &&
          h.doses.some((d) => d.status === 'given' || d.status === 'given-late') &&
          !h.doses.some((d) => d.status === 'overdue')
        );
      }
      if (h.status === 'completed') {
        if (!h.expiryDate) return true;
        const exp = new Date(h.expiryDate + 'T00:00:00Z');
        const expUTC = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
        return expUTC >= nowUTC;
      }
      return false;
    });

  const hasActive = petRecords.some((h) => isVaccineActivelyCovered(h.vaccineId));
  const hasUnadministeredEligible = eligibleVaccines.some((v) => !isVaccineActivelyCovered(v.id));

  const isProtected =
    !hasDanger &&
    (hasNoEligibleVaccines || (eligibleVaccines.length > 0 ? !hasUnadministeredEligible : hasActive));

  const cardState = isProtected ? 'protected' : hasDanger ? 'attention' : 'unvaccinated';
  const badgeIcon = isProtected
    ? 'fa-shield-alt'
    : hasDanger
      ? 'fa-exclamation-triangle'
      : 'fa-syringe';
  const statusText = isProtected
    ? 'Protected'
    : hasDanger
      ? 'Vaccine Due'
      : hasActive && hasUnadministeredEligible
        ? 'Vaccines Pending'
        : 'Not Vaccinated';

  return { isProtected, hasDanger, cardState, badgeIcon, statusText, ageDays: petAgeDays };
}

function buildPetCardsGridHtml(pets: Pet[], includeAddCard = true): string {
  const reminders = getReminders();
  const dangerPetIds = new Set(
    reminders.filter((r) => r.type === 'danger' && r.historyItem?.petId).map((r) => r.historyItem.petId)
  );

  const cardsHtml = pets
    .map((pet) => {
      const info = getPetVaccinationStatusInfo(pet, dangerPetIds);
      const avatarSrc = getPetAvatarUrl(pet);
      const ageText = info.ageDays !== null ? formatAge(info.ageDays) : '';
      const metaParts = [pet.species, ageText].filter(Boolean).join(' · ');
      const safePetNameJs = escHtml((pet.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
      const safeAvatarJs = escHtml(getFullPhotoUrl(avatarSrc).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));

      return `<div class="home-pet-card ${info.cardState}" onclick="openPetDetailPage('${escHtml(pet.id)}')">
        <div class="home-pet-top">
          <img src="${escHtml(avatarSrc)}" class="home-pet-photo" alt="${escHtml(pet.name)}" onclick="event.stopPropagation(); openPhotoViewer('${safeAvatarJs}', '${safePetNameJs}')">
          <div class="home-pet-shield" title="${info.statusText}" aria-label="${info.statusText}">
            <i class="fas ${info.badgeIcon}"></i>
          </div>
        </div>
        <div>
          <div class="home-pet-name">${escHtml(pet.name)}</div>
          <div class="home-pet-meta">${escHtml(metaParts)}</div>
          <div class="home-pet-status">
            <i class="fas ${info.isProtected ? 'fa-shield-alt' : info.hasDanger ? 'fa-clock' : 'fa-info-circle'}"></i>
            <span>${info.statusText}</span>
          </div>
        </div>
      </div>`;
    })
    .join('');

  const addPetCardHtml = includeAddCard
    ? `<div class="home-add-pet-card" onclick="openAddPetForm()" role="button" tabindex="0">
    <div class="home-add-pet-icon"><i class="fas fa-plus"></i></div>
    <div>
      <div class="home-add-pet-title">Add Pet</div>
      <div class="home-add-pet-sub">Register a pet</div>
    </div>
  </div>`
    : '';

  return `<div class="home-pets-grid">${cardsHtml}${addPetCardHtml}</div>`;
}

function renderHomePetsList(): void {
  const container = document.getElementById('reminderCardContainer');
  if (!container) return;

  container.style.display = 'block';
  const countLabel = `${petsData.length} ${petsData.length === 1 ? 'Pet' : 'Pets'}`;

  if (!document.getElementById('homePetsShell')) {
    container.innerHTML = `
      <div id="homePetsShell" class="home-pets-section">
        <div class="home-pets-header">
          <div class="home-pets-title"><i class="fas fa-paw" style="color:var(--primary);"></i> My Pets</div>
          <div class="home-pets-count" id="homePetsCountBadge">${countLabel}</div>
        </div>
        <div id="homePetsSearchWrap"></div>
        <div id="homePetsGridContainer"></div>
      </div>
    `;
  } else {
    const countEl = document.getElementById('homePetsCountBadge');
    if (countEl) countEl.textContent = countLabel;
  }

  const searchWrap = document.getElementById('homePetsSearchWrap');
  const gridContainer = document.getElementById('homePetsGridContainer');
  if (!searchWrap || !gridContainer) return;

  if (petsData.length > 0) {
    if (!document.getElementById('homePetsSearchInput')) {
      searchWrap.innerHTML = `
        <div class="pets-list-search-bar">
          <i class="fas fa-search"></i>
          <input type="text" id="homePetsSearchInput" placeholder="Search pets by name, breed, species...">
          <button type="button" class="clear-search-btn hidden" id="homePetsSearchClear" aria-label="Clear search"><i class="fas fa-times"></i></button>
        </div>
      `;
      const input = document.getElementById('homePetsSearchInput') as HTMLInputElement;
      const clear = document.getElementById('homePetsSearchClear') as HTMLButtonElement;
      input.addEventListener('input', function () {
        homePetsSearchTerm = this.value;
        renderHomePetsList();
      });
      clear.addEventListener('click', function () {
        homePetsSearchTerm = '';
        input.value = '';
        renderHomePetsList();
      });
    }
    const searchInput = document.getElementById('homePetsSearchInput') as HTMLInputElement | null;
    const clearBtn = document.getElementById('homePetsSearchClear');
    if (searchInput && searchInput.value !== homePetsSearchTerm) searchInput.value = homePetsSearchTerm;
    if (clearBtn) clearBtn.classList.toggle('hidden', !homePetsSearchTerm);
  } else {
    searchWrap.innerHTML = '';
    homePetsSearchTerm = '';
  }

  let filteredPets = petsData;
  if (homePetsSearchTerm) {
    const term = homePetsSearchTerm.toLowerCase().trim();
    filteredPets = petsData.filter(
      (pet) =>
        (pet.name || '').toLowerCase().includes(term) ||
        (pet.breed || '').toLowerCase().includes(term) ||
        (pet.species || '').toLowerCase().includes(term)
    );
  }

  if (filteredPets.length === 0 && homePetsSearchTerm) {
    gridContainer.innerHTML =
      '<div class="empty-state"><i class="fas fa-paw"></i><div class="empty-title">No pets found</div><div class="empty-desc">Try a different search term or add a new pet.</div></div>';
    return;
  }

  gridContainer.innerHTML = buildPetCardsGridHtml(filteredPets, true);
}

function renderDashboard(): void {
  renderHomePetsList();
  updateNotificationBadge();
  if (document.getElementById('petsListPage')?.classList.contains('active')) {
    renderPetsList();
  }
}

// ==================== SIDEBAR & GLOBAL OVERLAY HELPERS ====================
function openSidebar(): void {
  if (window.innerWidth < 1024) return;
  document.getElementById('sidebarOverlay')?.classList.add('active');
  document.getElementById('sidebar')?.classList.add('active');
  document.body.style.overflow = 'hidden';
}
function closeSidebar(): void {
  const overlay = document.getElementById('sidebarOverlay');
  const sidebar = document.getElementById('sidebar');
  if (!overlay || !sidebar) return;
  overlay.classList.add('closing');
  sidebar.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    sidebar.classList.remove('active', 'closing');
    document.body.style.overflow = '';
  }, 300);
}
function updateActiveNavState(activeKey: 'home' | 'find' | 'settings' | 'help-support'): void {
  document.querySelectorAll<HTMLElement>('.sidebar-item[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === activeKey);
  });
  document.querySelectorAll<HTMLElement>('.bottom-nav .nav-item[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === activeKey);
  });
}

function closeAllOverlays(): void {
  document.querySelectorAll('.full-page-overlay.active').forEach((el) => {
    if (el.id !== 'authPage') el.classList.remove('active');
  });
  hideNotificationsUI();
  hideAppointmentConfirmUI();
  hideDeleteReviewUI();
  destroySupportReasonSelect2();
  updateActiveNavState('home');
  document.body.style.overflow = '';
  try {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    window.location.hash = '';
  }
}
function openPhotoViewer(src: string, caption: string): void {
  const img = document.getElementById('photoViewerImg') as HTMLImageElement | null;
  const cap = document.getElementById('photoViewerCaption');
  if (img) img.src = src;
  if (cap) cap.textContent = caption || '';
  document.getElementById('photoViewerOverlay')?.classList.add('active');
  pushHash('photo-viewer');
}
function closePhotoViewer(): void {
  const overlay = document.getElementById('photoViewerOverlay');
  if (!overlay) return;
  overlay.classList.add('closing');
  setTimeout(() => overlay.classList.remove('active', 'closing'), 300);
  clearHashIf('photo-viewer');
}

// ==================== SETTINGS PAGE (CHANGE PASSWORD, DELETE PROFILE, LOGOUT) ====================
function openSettingsPage(): void {
  renderSettingsPage();
  document.getElementById('settingsPage')?.classList.add('active');
  document.body.style.overflow = 'hidden';
  updateActiveNavState('settings');
  pushHash('settings');
}
function closeSettingsPage(): void {
  const page = document.getElementById('settingsPage');
  if (!page) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  if (document.getElementById('findPage')?.classList.contains('active')) {
    updateActiveNavState('find');
  } else {
    updateActiveNavState('home');
  }
  clearHashIf('settings');
}
function renderSettingsPage(): void {
  const body = document.getElementById('settingsBody');
  if (!body) return;
  const isGoogleAccount = ownerData.authProvider === 'google';
  const petCount = petsData.length;
  const petCountLabel = `${petCount} ${petCount === 1 ? 'Registered Pet' : 'Registered Pets'}`;
  const avatarUrl = normalizeOwnerAvatar(ownerData.avatar);
  const fullAvatarUrl = getFullPhotoUrl(avatarUrl);
  const safeAvatarJs = escHtml(fullAvatarUrl).replace(/'/g, "\\'");
  const safeNameJs = escHtml(ownerData.name || 'Owner').replace(/'/g, "\\'");

  body.innerHTML = `
    <div class="settings-owner-card">
      <div class="settings-owner-top">
        <img src="${escHtml(avatarUrl)}" class="settings-owner-avatar" alt="${escHtml(ownerData.name || 'Owner')}" onclick="openPhotoViewer('${safeAvatarJs}', '${safeNameJs}')">
        <div class="settings-owner-identity">
          <div class="settings-owner-name">${escHtml(ownerData.name || 'Pet Owner')}</div>
          <div class="settings-owner-role">${isGoogleAccount ? 'Google Account' : 'Pet Owner Account'}</div>
        </div>
        <button type="button" class="settings-owner-edit-btn" onclick="openOwnerProfileForm()" title="Edit Profile" aria-label="Edit Profile">
          <i class="fas fa-pen"></i>
        </button>
      </div>
      <div class="settings-owner-details">
        <div class="settings-owner-detail-row">
          <div class="settings-owner-detail-icon"><i class="fas fa-envelope"></i></div>
          <div style="min-width:0; flex:1;">
            <span class="settings-owner-detail-label">Email</span>
            <span class="settings-owner-detail-val">${escHtml(ownerData.email || 'Not provided')}</span>
          </div>
        </div>
        <div class="settings-owner-detail-row">
          <div class="settings-owner-detail-icon"><i class="fas fa-phone"></i></div>
          <div style="min-width:0; flex:1;">
            <span class="settings-owner-detail-label">Phone Number</span>
            <span class="settings-owner-detail-val">${escHtml(ownerData.phone || 'Not provided')}</span>
          </div>
        </div>
        <div class="settings-owner-detail-row">
          <div class="settings-owner-detail-icon"><i class="fas fa-map-marker-alt"></i></div>
          <div style="min-width:0; flex:1;">
            <span class="settings-owner-detail-label">Location</span>
            <span class="settings-owner-detail-val">${escHtml(
              ownerData.division || ownerData.district || ownerData.upazila || ownerData.postOffice
                ? formatBdLocationString({
                    postOffice: ownerData.postOffice,
                    upazila: ownerData.upazila,
                    district: ownerData.district,
                    division: ownerData.division,
                    fallbackLocation: ownerData.location,
                  })
                : (ownerData.location || 'Not provided').replace(/\s*\((\d{4})\)/g, ' - $1')
            )}</span>
          </div>
        </div>
        <div class="settings-owner-detail-row">
          <div class="settings-owner-detail-icon"><i class="fas fa-paw"></i></div>
          <div style="min-width:0; flex:1;">
            <span class="settings-owner-detail-label">Registered Pets</span>
            <span class="settings-owner-detail-val">${petCountLabel}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="settings-actions-section-label">My Activity</div>

    <button type="button" class="settings-action-card" onclick="openUserReviewsPage()">
      <div class="settings-action-icon info"><i class="fas fa-star"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Your Reviews</div>
        <div class="settings-action-desc">${myReviewsData.length} ${myReviewsData.length === 1 ? 'review' : 'reviews'} · View, edit, or delete your doctor &amp; clinic reviews</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <button type="button" class="settings-action-card" onclick="openUserAppointmentsPage()">
      <div class="settings-action-icon success"><i class="fas fa-calendar-check"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Your Appointments</div>
        <div class="settings-action-desc">${appointmentHistory.length + registeredCampaignIds.length} ${appointmentHistory.length + registeredCampaignIds.length === 1 ? 'item' : 'items'} · View appointments &amp; registered campaigns</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <button type="button" class="settings-action-card" onclick="openManagePetsPage()">
      <div class="settings-action-icon danger"><i class="fas fa-paw"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Manage Pets</div>
        <div class="settings-action-desc">${petCountLabel} · View or permanently delete your registered pets</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <div class="settings-actions-section-label" style="margin-top:0.35rem;">Account Actions</div>

    <button type="button" class="settings-action-card" onclick="openChangePasswordModal()">
      <div class="settings-action-icon primary"><i class="fas fa-key"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Change Password</div>
        <div class="settings-action-desc">${
          isGoogleAccount
            ? 'Set or update an account password for email login'
            : 'Update your account password to keep your records secure'
        }</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <button type="button" class="settings-action-card" onclick="openLogoutModal()">
      <div class="settings-action-icon secondary"><i class="fas fa-sign-out-alt"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Log Out</div>
        <div class="settings-action-desc">Sign out of your ${escHtml(siteSettings.appName)} session on this device</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <button type="button" class="settings-action-card danger" onclick="openOwnerDeleteModal()">
      <div class="settings-action-icon danger"><i class="fas fa-trash-alt"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Delete Account</div>
        <div class="settings-action-desc">Permanently delete your profile, pets, and vaccination records</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <div class="settings-actions-section-label" style="margin-top:0.5rem;">Support &amp; Legal</div>

    <button type="button" class="settings-action-card" onclick="openAboutUsPage()">
      <div class="settings-action-icon info"><i class="fas fa-info-circle"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">About Us</div>
        <div class="settings-action-desc">Learn about ${escHtml(siteSettings.appName)} and our pet vaccination care mission</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <button type="button" class="settings-action-card" onclick="openPrivacyPolicyPage()">
      <div class="settings-action-icon primary"><i class="fas fa-user-shield"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Privacy Policy</div>
        <div class="settings-action-desc">How your profile, pet records, and QR passes are protected</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <button type="button" class="settings-action-card" onclick="openTermsPage()">
      <div class="settings-action-icon secondary"><i class="fas fa-file-contract"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Terms &amp; Conditions</div>
        <div class="settings-action-desc">Guidelines for using ${escHtml(siteSettings.appName)} records and vet directory services</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>

    <button type="button" class="settings-action-card" onclick="openHelpSupportPage()">
      <div class="settings-action-icon success"><i class="fas fa-headset"></i></div>
      <div class="settings-action-info">
        <div class="settings-action-title">Help &amp; Support</div>
        <div class="settings-action-desc">Report a problem or contact us via Email, WhatsApp, or Facebook</div>
      </div>
      <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
    </button>
  `;
}

function isMyReviewId(reviewId?: number): boolean {
  return typeof reviewId === 'number' && myReviewsData.some((r) => r.id === reviewId);
}

function openUserReviewsPage(): void {
  const page = document.getElementById('userReviewsPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  if (curHash !== '#user-reviews') {
    (window as any).__prevHashBeforeUserReviews = curHash;
    (window as any).__pushedUserReviewsHash = true;
  } else {
    (window as any).__pushedUserReviewsHash = false;
  }
  renderUserReviewsPage();
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('user-reviews');
  if (!directoryLoaded) {
    ensureDirectoryLoaded().then(() => {
      if (document.getElementById('userReviewsPage')?.classList.contains('active')) renderUserReviewsPage();
    }).catch(() => {});
  }
}

function closeUserReviewsPage(): void {
  const page = document.getElementById('userReviewsPage');
  const pushed = Boolean((window as any).__pushedUserReviewsHash);
  (window as any).__pushedUserReviewsHash = false;
  if (page && page.classList.contains('active')) {
    page.classList.add('closing');
    setTimeout(() => {
      page.classList.remove('active', 'closing');
      if (!document.querySelector('.full-page-overlay.active')) {
        document.body.style.overflow = '';
      }
    }, 300);
  }
  if (window.location.hash === '#user-reviews') {
    if (pushed) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      try {
        history.replaceState(null, '', '#settings');
      } catch {
        window.location.hash = 'settings';
      }
    } else {
      clearHashIf('user-reviews');
    }
  }
}

function renderUserReviewsPage(): void {
  const body = document.getElementById('userReviewsBody');
  if (!body) return;
  if (myReviewsData.length === 0) {
    body.innerHTML =
      '<div class="empty-state"><i class="far fa-comment-dots"></i><div class="empty-title">No reviews yet</div><div class="empty-desc">Reviews you write for doctors and clinics will appear here so you can view, edit, or delete them anytime.</div></div>';
    return;
  }

  body.innerHTML = myReviewsData
    .map((rev) => {
      const doc = doctorsData.find((d) => d.id === rev.doctorId);
      const docName = doc?.name || rev.doctorName || 'Doctor';
      const docAvatar = doc?.avatar || rev.doctorAvatar || '';
      const clinicName = doc?.clinicName || rev.clinicName || '';
      const subParts = [doc?.specialty || rev.doctorSpecialty, clinicName].filter(Boolean).join(' · ');
      const avatarHtml = docAvatar
        ? `<img src="${escHtml(docAvatar)}" class="user-activity-avatar" alt="${escHtml(docName)}">`
        : `<div class="user-activity-avatar" style="background:var(--primary-light);color:var(--primary);display:flex;align-items:center;justify-content:center;"><i class="fas fa-user-md"></i></div>`;

      return `<div class="user-activity-card" onclick="openDoctorProfile('${escHtml(rev.doctorId)}')">
        <div class="user-activity-top">
          ${avatarHtml}
          <div class="user-activity-info">
            <div class="user-activity-name">${escHtml(docName)}</div>
            <div class="user-activity-sub">${escHtml(subParts || formatDate(rev.date))}</div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div class="rating-stars">${renderRatingStars(rev.rating)}</div>
            <div style="font-size:0.72rem;color:var(--gray-400);font-weight:600;margin-top:0.15rem;">${escHtml(formatDate(rev.date))}</div>
          </div>
        </div>
        <div class="profile-review-text" style="margin-top:0.65rem;">${escHtml(rev.text)}</div>
        <div class="review-card-actions">
          <button type="button" class="review-action-btn edit" onclick="event.stopPropagation(); openEditReviewForm(${rev.id}, '${escHtml(rev.doctorId)}')"><i class="fas fa-pen"></i> Edit</button>
          <button type="button" class="review-action-btn delete" onclick="event.stopPropagation(); openDeleteReviewModal(${rev.id})"><i class="fas fa-trash-alt"></i> Delete</button>
        </div>
      </div>`;
    })
    .join('');
}

function openUserAppointmentsPage(): void {
  const page = document.getElementById('userAppointmentsPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  if (curHash !== '#user-appointments') {
    (window as any).__prevHashBeforeUserAppointments = curHash;
    (window as any).__pushedUserAppointmentsHash = true;
  } else {
    (window as any).__pushedUserAppointmentsHash = false;
  }
  renderUserAppointmentsPage();
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('user-appointments');
  if (!directoryLoaded) {
    ensureDirectoryLoaded().then(() => {
      if (document.getElementById('userAppointmentsPage')?.classList.contains('active')) renderUserAppointmentsPage();
    }).catch(() => {});
  }
}

function closeUserAppointmentsPage(): void {
  const page = document.getElementById('userAppointmentsPage');
  const pushed = Boolean((window as any).__pushedUserAppointmentsHash);
  (window as any).__pushedUserAppointmentsHash = false;
  if (page && page.classList.contains('active')) {
    page.classList.add('closing');
    setTimeout(() => {
      page.classList.remove('active', 'closing');
      if (!document.querySelector('.full-page-overlay.active')) {
        document.body.style.overflow = '';
      }
    }, 300);
  }
  if (window.location.hash === '#user-appointments') {
    if (pushed) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      try {
        history.replaceState(null, '', '#settings');
      } catch {
        window.location.hash = 'settings';
      }
    } else {
      clearHashIf('user-appointments');
    }
  }
}

function renderUserAppointmentsPage(): void {
  const body = document.getElementById('userAppointmentsBody');
  if (!body) return;

  const entryMap = new Map<string, string>();
  registeredCampaignEntries.forEach((entry) => {
    if (entry.id && !entryMap.has(entry.id)) entryMap.set(entry.id, entry.date || '');
  });
  registeredCampaignIds.forEach((id) => {
    if (id && !entryMap.has(id)) entryMap.set(id, '');
  });
  const campaignItems = Array.from(entryMap.entries()).map(([id, date]) => ({ id, date }));

  if (appointmentHistory.length === 0 && campaignItems.length === 0) {
    body.innerHTML =
      '<div class="empty-state"><i class="fas fa-calendar-times"></i><div class="empty-title">No appointments or campaigns yet</div><div class="empty-desc">Appointments with doctors or clinics and registered vaccination campaigns will appear here.</div></div>';
    return;
  }

  const appointmentsHtml = appointmentHistory
    .map((apt) => {
      const isDoctor = apt.type === 'doctor';
      const doc = isDoctor ? doctorsData.find((d) => d.id === apt.id) : null;
      const clinic = !isDoctor ? clinicsData.find((c) => c.id === apt.id) : null;
      const name = isDoctor ? doc?.name || apt.id : clinic?.name || apt.id;
      const avatar = isDoctor ? doc?.avatar || '' : clinic?.logo || '';
      const sub = isDoctor
        ? [doc?.specialty, doc?.clinicName].filter(Boolean).join(' · ') || 'Doctor Appointment'
        : [clinic?.upazila, clinic?.district].filter(Boolean).join(', ') || 'Clinic Appointment';
      const clickHandler = isDoctor
        ? `openDoctorProfile('${escHtml(apt.id)}')`
        : `openClinicProfile('${escHtml(apt.id)}')`;
      const avatarHtml = avatar
        ? `<img src="${escHtml(avatar)}" class="user-activity-avatar" alt="${escHtml(name)}">`
        : `<div class="user-activity-avatar" style="background:var(--primary-light);color:var(--primary);display:flex;align-items:center;justify-content:center;"><i class="fas ${isDoctor ? 'fa-user-md' : 'fa-hospital'}"></i></div>`;

      return `<div class="user-activity-card" onclick="${clickHandler}">
        <div class="user-activity-top">
          ${avatarHtml}
          <div class="user-activity-info">
            <div class="user-activity-name">${escHtml(name)}</div>
            <div class="user-activity-sub">${escHtml(sub)}</div>
            <div style="display:flex;align-items:center;gap:0.45rem;margin-top:0.35rem;flex-wrap:wrap;">
              <span class="profile-status-badge available"><i class="fas fa-check-circle" style="font-size:0.65rem;"></i> Appointment Sent</span>
              <span style="font-size:0.74rem;color:var(--gray-500);font-weight:600;">${escHtml(formatDate(apt.date))}</span>
            </div>
          </div>
          <div class="list-card-arrow"><i class="fas fa-chevron-right"></i></div>
        </div>
      </div>`;
    })
    .join('');

  const campaignsHtml = campaignItems
    .map(({ id, date }) => {
      const campaign = campaignsData.find((c) => c.id === id);
      const name = campaign?.name || id;
      const sub = campaign
        ? [campaign.organizer, campaign.startDate ? formatDate(campaign.startDate) : ''].filter(Boolean).join(' · ')
        : 'Registered Vaccination Campaign';
      const dateLabel = date ? formatDate(date) : campaign?.startDate ? formatDate(campaign.startDate) : '';
      return `<div class="user-activity-card" onclick="openCampaignDetailInline('${escHtml(id)}')">
        <div class="user-activity-top">
          <div class="user-activity-avatar" style="background:var(--primary-gradient);color:var(--white);display:flex;align-items:center;justify-content:center;"><i class="fas fa-bullhorn"></i></div>
          <div class="user-activity-info">
            <div class="user-activity-name">${escHtml(name)}</div>
            <div class="user-activity-sub">${escHtml(sub)}</div>
            <div style="display:flex;align-items:center;gap:0.45rem;margin-top:0.35rem;flex-wrap:wrap;">
              <span class="profile-status-badge available"><i class="fas fa-check-circle" style="font-size:0.65rem;"></i> Campaign Registered</span>
              ${dateLabel ? `<span style="font-size:0.74rem;color:var(--gray-500);font-weight:600;">${escHtml(dateLabel)}</span>` : ''}
            </div>
          </div>
          <div class="list-card-arrow"><i class="fas fa-chevron-right"></i></div>
        </div>
      </div>`;
    })
    .join('');

  body.innerHTML = appointmentsHtml + campaignsHtml;
}

function openManagePetsPage(): void {
  const page = document.getElementById('managePetsPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  if (curHash !== '#manage-pets') {
    (window as any).__prevHashBeforeManagePets = curHash;
    (window as any).__pushedManagePetsHash = true;
  } else {
    (window as any).__pushedManagePetsHash = false;
  }
  renderManagePetsPage();
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('manage-pets');
}

function closeManagePetsPage(): void {
  const page = document.getElementById('managePetsPage');
  const pushed = Boolean((window as any).__pushedManagePetsHash);
  (window as any).__pushedManagePetsHash = false;
  if (page && page.classList.contains('active')) {
    page.classList.add('closing');
    setTimeout(() => {
      page.classList.remove('active', 'closing');
      if (!document.querySelector('.full-page-overlay.active')) {
        document.body.style.overflow = '';
      }
    }, 300);
  }
  if (window.location.hash === '#manage-pets') {
    if (pushed) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      try {
        history.replaceState(null, '', '#settings');
      } catch {
        window.location.hash = 'settings';
      }
    } else {
      clearHashIf('manage-pets');
    }
  }
}

function openPetFromManagePets(petId: string): void {
  const managePage = document.getElementById('managePetsPage');
  if (managePage) {
    managePage.classList.remove('active', 'closing');
  }
  (window as any).__pushedManagePetsHash = false;
  openPetDetailPage(petId, window.location.hash === '#manage-pets');
}

function renderManagePetsPage(): void {
  const body = document.getElementById('managePetsBody');
  if (!body) return;
  if (petsData.length === 0) {
    body.innerHTML =
      '<div class="empty-state"><i class="fas fa-paw"></i><div class="empty-title">No registered pets</div><div class="empty-desc">Pets added to your profile will appear here if you ever need to manage or delete them.</div></div>';
    return;
  }

  body.innerHTML = petsData
    .map((pet) => {
      const petRecordsCount = vaccineHistory.filter((h) => h.petId === pet.id).length;
      const avatarUrl = getPetAvatarUrl(pet);
      return `<div class="user-activity-card" onclick="openPetFromManagePets('${escHtml(pet.id)}')">
        <div class="user-activity-top">
          <img src="${escHtml(avatarUrl)}" class="user-activity-avatar" alt="${escHtml(pet.name)}">
          <div class="user-activity-info">
            <div class="user-activity-name">${escHtml(pet.name)}</div>
            <div class="user-activity-sub">${escHtml(pet.species)} &middot; ${escHtml(pet.breed || 'Unknown breed')}</div>
            <div style="font-size:0.75rem;color:var(--gray-500);font-weight:600;margin-top:0.25rem;">
              ${petRecordsCount} vaccination ${petRecordsCount === 1 ? 'record' : 'records'} &middot; Born ${escHtml(formatDate(pet.dateOfBirth))}
            </div>
          </div>
          <button type="button" class="review-action-btn delete" style="flex-shrink:0;" onclick="event.stopPropagation(); openPetDeleteModal('${escHtml(pet.id)}')">
            <i class="fas fa-trash-alt"></i> Delete
          </button>
        </div>
      </div>`;
    })
    .join('');
}

function closeSettingsChildOverlay(
  pageId: string,
  routeSlug: string,
  pushedFlagKey: string
): void {
  const page = document.getElementById(pageId);
  const pushed = Boolean((window as any)[pushedFlagKey]);
  (window as any)[pushedFlagKey] = false;
  if (page && page.classList.contains('active')) {
    page.classList.add('closing');
    setTimeout(() => {
      page.classList.remove('active', 'closing');
      if (!document.querySelector('.full-page-overlay.active')) {
        document.body.style.overflow = '';
      }
    }, 300);
  }
  if (document.getElementById('settingsPage')?.classList.contains('active')) {
    updateActiveNavState('settings');
  } else if (document.getElementById('findPage')?.classList.contains('active')) {
    updateActiveNavState('find');
  } else {
    updateActiveNavState('home');
  }
  if (window.location.hash === '#' + routeSlug) {
    if (pushed) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      try {
        history.replaceState(null, '', '#settings');
      } catch {
        window.location.hash = 'settings';
      }
    } else {
      clearHashIf(routeSlug);
    }
  }
}

function openAboutUsPage(): void {
  const page = document.getElementById('aboutUsPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  (window as any).__pushedAboutUsHash = curHash !== '#about-us';
  renderAboutUsPage();
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('about-us');
}
function closeAboutUsPage(): void {
  closeSettingsChildOverlay('aboutUsPage', 'about-us', '__pushedAboutUsHash');
}
function renderAboutUsPage(): void {
  const body = document.getElementById('aboutUsBody');
  if (!body) return;
  const featuresHtml = (siteSettings.aboutFeatures || [])
    .map(
      (f) =>
        `<li><i class="fas fa-check-circle"></i><span><strong>${escHtml(f.title)}:</strong> ${escHtml(f.desc)}</span></li>`
    )
    .join('');

  body.innerHTML = `
    <div class="settings-info-shell">
      <div class="settings-info-hero">
        <div class="settings-info-hero-icon">${
          siteSettings.appLogo
            ? `<img src="${escHtml(siteSettings.appLogo)}" alt="${escHtml(siteSettings.appName)}" style="width:100%;height:100%;object-fit:cover;border-radius:16px;">`
            : `<i class="fas fa-paw"></i>`
        }</div>
        <div>
          <div class="settings-info-hero-title">${escHtml(siteSettings.aboutTitle)}</div>
          <div class="settings-info-hero-sub">${escHtml(siteSettings.aboutSubtitle)}</div>
        </div>
      </div>
      <div class="settings-info-card">
        <div class="settings-info-card-title"><i class="fas fa-heart"></i> Our Mission</div>
        <div class="settings-info-card-text">${escHtml(siteSettings.aboutMission)}</div>
      </div>
      ${
        featuresHtml
          ? `<div class="settings-info-card">
              <div class="settings-info-card-title"><i class="fas fa-shield-alt"></i> What ${escHtml(siteSettings.appName)} Provides</div>
              <ul class="settings-info-list">${featuresHtml}</ul>
            </div>`
          : ''
      }
      <div class="settings-info-card">
        <div class="settings-info-card-title"><i class="fas fa-stethoscope"></i> ${escHtml(siteSettings.aboutStandardsTitle)}</div>
        <div class="settings-info-card-text">${escHtml(siteSettings.aboutStandardsText)}</div>
      </div>
    </div>
  `;
}

function openPrivacyPolicyPage(): void {
  const page = document.getElementById('privacyPolicyPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  (window as any).__pushedPrivacyPolicyHash = curHash !== '#privacy-policy';
  renderPrivacyPolicyPage();
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('privacy-policy');
}
function closePrivacyPolicyPage(): void {
  closeSettingsChildOverlay('privacyPolicyPage', 'privacy-policy', '__pushedPrivacyPolicyHash');
}
function renderPrivacyPolicyPage(): void {
  const body = document.getElementById('privacyPolicyBody');
  if (!body) return;
  const icons = ['fa-database', 'fa-qrcode', 'fa-lock', 'fa-trash-alt', 'fa-shield-alt'];
  const cardsHtml = (siteSettings.privacySections || [])
    .map(
      (sec, idx) => `
      <div class="settings-info-card">
        <div class="settings-info-card-title"><i class="fas ${icons[idx % icons.length]}"></i> ${escHtml(sec.title)}</div>
        <div class="settings-info-card-text">${escHtml(sec.body)}</div>
      </div>`
    )
    .join('');

  body.innerHTML = `
    <div class="settings-info-shell">
      <div class="settings-info-hero">
        <div class="settings-info-hero-icon info"><i class="fas fa-user-shield"></i></div>
        <div>
          <div class="settings-info-hero-title">Privacy Policy</div>
          <div class="settings-info-hero-sub">${escHtml(siteSettings.privacySubtitle)}</div>
        </div>
      </div>
      ${cardsHtml}
    </div>
  `;
}

function openTermsPage(): void {
  const page = document.getElementById('termsPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  (window as any).__pushedTermsHash = curHash !== '#terms';
  renderTermsPage();
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('terms');
}
function closeTermsPage(): void {
  closeSettingsChildOverlay('termsPage', 'terms', '__pushedTermsHash');
}
function renderTermsPage(): void {
  const body = document.getElementById('termsBody');
  if (!body) return;
  const icons = ['fa-notes-medical', 'fa-user-check', 'fa-hospital', 'fa-sync-alt', 'fa-file-contract'];
  const cardsHtml = (siteSettings.termsSections || [])
    .map(
      (sec, idx) => `
      <div class="settings-info-card">
        <div class="settings-info-card-title"><i class="fas ${icons[idx % icons.length]}"></i> ${escHtml(sec.title)}</div>
        <div class="settings-info-card-text">${escHtml(sec.body)}</div>
      </div>`
    )
    .join('');

  body.innerHTML = `
    <div class="settings-info-shell">
      <div class="settings-info-hero">
        <div class="settings-info-hero-icon secondary"><i class="fas fa-file-contract"></i></div>
        <div>
          <div class="settings-info-hero-title">Terms &amp; Conditions</div>
          <div class="settings-info-hero-sub">${escHtml(siteSettings.termsSubtitle)}</div>
        </div>
      </div>
      ${cardsHtml}
    </div>
  `;
}

function destroySupportReasonSelect2(): void {
  const sel = document.getElementById('supportReasonSelect') as HTMLSelectElement | null;
  if (!sel) return;
  const $el = $(sel) as any;
  if (typeof $el.select2 === 'function' && $el.hasClass('select2-hidden-accessible')) {
    $el.select2('destroy');
  }
}

function openHelpSupportPage(): void {
  const page = document.getElementById('helpSupportPage');
  if (!page) return;
  const curHash = window.location.hash || '';
  (window as any).__pushedHelpSupportHash = curHash !== '#help-support';
  renderHelpSupportPage();
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  if (!document.getElementById('settingsPage')?.classList.contains('active')) {
    updateActiveNavState('help-support');
  }
  pushHash('help-support');
}
function closeHelpSupportPage(): void {
  destroySupportReasonSelect2();
  closeSettingsChildOverlay('helpSupportPage', 'help-support', '__pushedHelpSupportHash');
}
function renderHelpSupportPage(): void {
  const body = document.getElementById('helpSupportBody');
  if (!body) return;
  destroySupportReasonSelect2();
  body.innerHTML = `
    <div class="settings-info-shell">
      <div class="settings-info-hero">
        <div class="settings-info-hero-icon success"><i class="fas fa-headset"></i></div>
        <div>
          <div class="settings-info-hero-title">Help &amp; Support</div>
          <div class="settings-info-hero-sub">Need assistance? Send us your issue below or reach out directly.</div>
        </div>
      </div>

      <div class="settings-info-card">
        <div class="settings-info-card-title"><i class="fas fa-paper-plane"></i> Submit a Support Request</div>
        <div class="inline-form-group">
          <label class="inline-form-label" for="supportReasonSelect">Select Reason *</label>
          <select class="inline-form-input" id="supportReasonSelect">
            <option value="">Select a reason...</option>
            <option value="Account & Profile Issue">Account &amp; Profile Issue</option>
            <option value="Pet or Vaccination Record Issue">Pet or Vaccination Record Issue</option>
            <option value="Doctor / Clinic Appointment Help">Doctor / Clinic Appointment Help</option>
            <option value="QR Certificate or PDF Export Issue">QR Certificate or PDF Export Issue</option>
            <option value="Bug Report / Technical Issue">Bug Report / Technical Issue</option>
            <option value="Feedback & Feature Suggestion">Feedback &amp; Feature Suggestion</option>
            <option value="Other">Other</option>
          </select>
        </div>
        <div class="inline-form-group" style="margin-bottom:0.9rem;">
          <label class="inline-form-label" for="supportProblemInput">Describe Your Problem *</label>
          <textarea class="review-textarea" id="supportProblemInput" placeholder="Tell us what happened, which pet or feature is affected, and how we can help..." style="min-height:130px;margin-bottom:0;"></textarea>
        </div>
        <div id="supportTicketFeedback" style="display:none;margin-bottom:0.85rem;padding:0.75rem 0.9rem;border-radius:12px;background:#ECFDF5;border:1.5px solid #A7F3D0;color:#065F46;font-size:0.84rem;font-weight:700;"></div>
        <button type="button" class="btn-primary-full" id="supportSubmitBtn" onclick="submitSupportTicket()">
          <i class="fas fa-paper-plane" style="margin-right:0.45rem;"></i> Submit
        </button>
      </div>

      <div class="settings-actions-section-label" style="margin:0.2rem 0.25rem -0.25rem;">Contact Us Directly</div>

      ${
        siteSettings.contactEmail
          ? `<a href="mailto:${escHtml(siteSettings.contactEmail)}" class="support-contact-card">
              <div class="support-contact-icon email"><i class="fas fa-envelope"></i></div>
              <div class="support-contact-meta">
                <div class="support-contact-label">Email</div>
                <div class="support-contact-value">${escHtml(siteSettings.contactEmail)}</div>
              </div>
              <div class="support-contact-arrow"><i class="fas fa-external-link-alt"></i></div>
            </a>`
          : ''
      }

      ${
        siteSettings.contactWhatsapp
          ? `<a href="https://wa.me/${escHtml(siteSettings.contactWhatsapp.replace(/\D+/g, ''))}" target="_blank" rel="noopener noreferrer" class="support-contact-card">
              <div class="support-contact-icon whatsapp"><i class="fab fa-whatsapp"></i></div>
              <div class="support-contact-meta">
                <div class="support-contact-label">WhatsApp</div>
                <div class="support-contact-value">${escHtml(siteSettings.contactWhatsapp)}</div>
              </div>
              <div class="support-contact-arrow"><i class="fas fa-external-link-alt"></i></div>
            </a>`
          : ''
      }

      ${
        siteSettings.contactFacebook
          ? (() => {
              const fbHref = /^https?:\/\//i.test(siteSettings.contactFacebook)
                ? siteSettings.contactFacebook
                : `https://${siteSettings.contactFacebook}`;
              const fbDisplay = siteSettings.contactFacebook.replace(/^https?:\/\//i, '');
              return `<a href="${escHtml(fbHref)}" target="_blank" rel="noopener noreferrer" class="support-contact-card">
                <div class="support-contact-icon facebook"><i class="fab fa-facebook-f"></i></div>
                <div class="support-contact-meta">
                  <div class="support-contact-label">Facebook</div>
                  <div class="support-contact-value">${escHtml(fbDisplay)}</div>
                </div>
                <div class="support-contact-arrow"><i class="fas fa-external-link-alt"></i></div>
              </a>`;
            })()
          : ''
      }

      ${
        siteSettings.contactPhone
          ? `<a href="tel:${escHtml(siteSettings.contactPhone.replace(/[^\d+]/g, ''))}" class="support-contact-card">
              <div class="support-contact-icon email" style="background:var(--primary-light);color:var(--primary);"><i class="fas fa-phone-alt"></i></div>
              <div class="support-contact-meta">
                <div class="support-contact-label">Phone</div>
                <div class="support-contact-value">${escHtml(siteSettings.contactPhone)}</div>
              </div>
              <div class="support-contact-arrow"><i class="fas fa-external-link-alt"></i></div>
            </a>`
          : ''
      }

      ${
        siteSettings.contactAddress
          ? `<div class="settings-info-card">
              <div class="settings-info-card-title"><i class="fas fa-map-marker-alt"></i> Office Address</div>
              <div class="settings-info-card-text">${escHtml(siteSettings.contactAddress)}</div>
            </div>`
          : ''
      }
    </div>
  `;

  const sel = document.getElementById('supportReasonSelect') as HTMLSelectElement | null;
  if (sel) {
    const $el = $(sel) as any;
    if (typeof $el.select2 === 'function') {
      $el.select2({
        width: '100%',
        placeholder: 'Select a reason...',
        minimumResultsForSearch: Infinity,
        dropdownParent: $('#helpSupportPage'),
      });
    }
  }
}

async function submitSupportTicket(): Promise<void> {
  const reasonEl = document.getElementById('supportReasonSelect') as HTMLSelectElement | null;
  const problemEl = document.getElementById('supportProblemInput') as HTMLTextAreaElement | null;
  const submitBtn = document.getElementById('supportSubmitBtn') as HTMLButtonElement | null;
  const feedbackEl = document.getElementById('supportTicketFeedback');

  const reason = String(reasonEl?.value || '').trim();
  const message = String(problemEl?.value || '').trim();

  if (!reason) {
    showToast('Please select a reason', 'error');
    return;
  }
  if (message.length < 5) {
    showToast('Please describe your problem in at least 5 characters', 'error');
    problemEl?.focus();
    return;
  }

  try {
    const res = await withButtonSpinner(submitBtn, async () => {
      return await apiJson<{ ticket: { id: string; reason: string; status: string } }>('/api/support', {
        method: 'POST',
        body: JSON.stringify({ reason, message }),
      });
    });

    if (problemEl) problemEl.value = '';
    if (reasonEl) {
      reasonEl.value = '';
      const $el = $(reasonEl) as any;
      if (typeof $el.select2 === 'function' && $el.hasClass('select2-hidden-accessible')) {
        $el.val('').trigger('change.select2');
      }
    }
    if (feedbackEl) {
      feedbackEl.style.display = 'block';
      feedbackEl.innerHTML = `<i class="fas fa-check-circle" style="margin-right:0.4rem;"></i> Support ticket <strong>${escHtml(res.ticket?.id || '')}</strong> submitted! Our team will respond shortly.`;
    }
    showToast('Support request submitted successfully!', 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function resetChangePasswordModalInputs(): void {
  ['settingsCurrentPassword', 'settingsNewPassword', 'settingsConfirmPassword'].forEach((id) => {
    const input = document.getElementById(id) as HTMLInputElement | null;
    if (!input) return;
    input.value = '';
    input.type = 'password';
    const btn = input.parentElement?.querySelector('.password-toggle-btn') as HTMLButtonElement | null;
    if (btn) {
      btn.setAttribute('aria-label', 'Show password');
      btn.setAttribute('title', 'Show password');
      const icon = btn.querySelector('i');
      if (icon) icon.className = 'fas fa-eye';
    }
  });
}

function openChangePasswordModal(): void {
  const overlay = document.getElementById('changePasswordOverlay');
  if (!overlay) return;
  const isGoogleAccount = ownerData.authProvider === 'google';
  const curWrap = document.getElementById('changePassCurrentWrap');
  const descEl = document.getElementById('changePassModalDesc');
  if (curWrap) curWrap.style.display = isGoogleAccount ? 'none' : 'block';
  if (descEl) {
    descEl.textContent = isGoogleAccount
      ? 'Signed in with Google. You can set or update an account password for email login.'
      : 'Update your account password to keep your profile and pet records secure.';
  }
  resetChangePasswordModalInputs();

  const curHash = window.location.hash || '';
  if (curHash !== '#change-password') {
    (window as any).__prevHashBeforeChangePass = curHash;
    (window as any).__pushedChangePassHash = true;
  } else {
    (window as any).__pushedChangePassHash = false;
  }
  overlay.classList.remove('closing');
  overlay.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('change-password');
}

function hideChangePasswordUI(): void {
  const overlay = document.getElementById('changePasswordOverlay');
  if (!overlay || !overlay.classList.contains('active') || overlay.classList.contains('closing')) return;
  (window as any).__pushedChangePassHash = false;
  overlay.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
}

function closeChangePasswordModal(): void {
  const pushed = Boolean((window as any).__pushedChangePassHash);
  const prev = (window as any).__prevHashBeforeChangePass as string | undefined;
  hideChangePasswordUI();
  if (window.location.hash === '#change-password') {
    if (pushed) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    try {
      history.replaceState(
        null,
        '',
        prev && prev !== '#change-password'
          ? prev
          : document.getElementById('settingsPage')?.classList.contains('active')
            ? '#settings'
            : window.location.pathname + window.location.search
      );
    } catch {
      popHashIf('change-password');
    }
  }
}

async function submitChangePassword(): Promise<void> {
  const curEl = document.getElementById('settingsCurrentPassword') as HTMLInputElement | null;
  const newEl = document.getElementById('settingsNewPassword') as HTMLInputElement | null;
  const confEl = document.getElementById('settingsConfirmPassword') as HTMLInputElement | null;
  const btnEl = document.getElementById('settingsChangePassBtn') as HTMLButtonElement | null;

  const currentPassword = curEl ? curEl.value : '';
  const newPassword = newEl ? newEl.value : '';
  const confirmPassword = confEl ? confEl.value : '';

  if (ownerData.authProvider !== 'google' && !currentPassword) {
    showToast('Please enter your current password', 'error');
    return;
  }
  if (newPassword.length < 6) {
    showToast('New password must be at least 6 characters', 'error');
    return;
  }
  if (newPassword !== confirmPassword) {
    showToast('New password and confirmation do not match', 'error');
    return;
  }

  try {
    await withButtonSpinner(btnEl, async () => {
      await apiJson('/api/owner/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
    });
    resetChangePasswordModalInputs();
    closeChangePasswordModal();
    showToast('Password updated successfully!', 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

// ==================== AUTH PAGE (MULTI-PORTAL SELECTOR + LOGIN / REGISTER) ====================
type AuthPortalMode = 'login' | 'register' | 'doctor-login' | 'clinic-login' | 'admin-login';

let currentAuthMode: AuthPortalMode = 'login';
let doctorAuthSubMode: 'login' | 'register' = 'login';
let cachedDevAdminHint: { email: string; password: string } = {
  email: 'admin@animedplus.com',
  password: 'Admin@1234',
};
let cachedDevDoctorHint: { email: string; password: string } = {
  email: 'dr.sarah@petcarebd.com',
  password: 'Doctor@1234',
};
let cachedDoctorAuthClinics: Array<{ id: string; name: string; address: string; division: string }> = [];

function escHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function routeToAuthMode(route: string | null): AuthPortalMode {
  if (route === 'create-account') return 'register';
  if (route === 'doctor-login') return 'doctor-login';
  if (route === 'clinic-login') return 'clinic-login';
  if (route === 'admin-login') return 'admin-login';
  return 'login';
}

function authModeToHash(mode: AuthPortalMode): string {
  if (mode === 'register') return 'create-account';
  if (mode === 'doctor-login') return 'doctor-login';
  if (mode === 'clinic-login') return 'clinic-login';
  if (mode === 'admin-login') return 'admin-login';
  return 'login';
}

function setAuthError(msg: string | null): void {
  const box = document.getElementById('authErrorBox');
  if (!box) return;
  if (!msg) {
    box.style.display = 'none';
    box.textContent = '';
  } else {
    box.style.display = 'block';
    box.textContent = msg;
    try {
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      // ignore
    }
  }
}

function openAuthPage(mode: AuthPortalMode = 'login', syncHash = true): void {
  setAuthenticatedShellVisible(false);
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  sidebar?.classList.remove('active', 'closing');
  overlay?.classList.remove('active', 'closing');
  document.getElementById('adminPanelPage')?.classList.remove('active');
  document.getElementById('doctorPanelPage')?.classList.remove('active');
  renderAuthPage(mode, syncHash);
  const page = document.getElementById('authPage');
  if (page) {
    page.classList.add('active');
  }
  document.body.style.overflow = 'hidden';
}

function closeAuthPage(): void {
  setAuthenticatedShellVisible(true);
  const page = document.getElementById('authPage');
  if (page && page.classList.contains('active')) {
    page.classList.remove('active');
  }
  clearHashIf('login');
  clearHashIf('create-account');
  clearHashIf('doctor-login');
  clearHashIf('clinic-login');
  clearHashIf('admin-login');
  document.body.style.overflow = '';
}

function switchAuthPortal(mode: AuthPortalMode): void {
  renderAuthPage(mode, true);
}

const GOOGLE_G_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"/></svg>`;

function togglePasswordVisibility(inputId: string, btnEl: HTMLButtonElement | null): void {
  const input = document.getElementById(inputId) as HTMLInputElement | null;
  if (!input) return;
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  if (btnEl) {
    btnEl.innerHTML = `<i class="fas fa-${showing ? 'eye' : 'eye-slash'}"></i>`;
    const label = showing ? 'Show password' : 'Hide password';
    btnEl.setAttribute('aria-label', label);
    btnEl.setAttribute('title', label);
  }
}

function renderPortalSelectorHtml(activeMode: AuthPortalMode): string {
  const isUser = activeMode === 'login' || activeMode === 'register';
  const brand = siteSettings.appName || 'AniMed+';
  return `
    <div class="portal-selector-wrap">
      <div class="portal-selector-caption">
        <span><i class="fas fa-layer-group" style="margin-right:0.35rem;color:var(--primary);"></i> Select Portal (Dev)</span>
        <span style="font-size:0.68rem;color:var(--gray-400);">${escHtml(brand)}</span>
      </div>
      <div class="portal-selector-grid">
        <button type="button" class="portal-btn ${isUser ? 'active' : ''}" onclick="switchAuthPortal('login')">
          <i class="fas fa-user"></i>
          <span>User Login</span>
        </button>
        <button type="button" class="portal-btn doctor-portal ${activeMode === 'doctor-login' ? 'active' : ''}" onclick="switchAuthPortal('doctor-login')">
          <i class="fas fa-user-md"></i>
          <span>Doctor Login</span>
        </button>
        <button type="button" class="portal-btn clinic-portal ${activeMode === 'clinic-login' ? 'active' : ''}" onclick="switchAuthPortal('clinic-login')">
          <i class="fas fa-hospital"></i>
          <span>Clinic Login</span>
        </button>
        <button type="button" class="portal-btn admin-portal ${activeMode === 'admin-login' ? 'active' : ''}" onclick="switchAuthPortal('admin-login')">
          <i class="fas fa-user-shield"></i>
          <span>Admin Login</span>
        </button>
      </div>
    </div>
  `;
}

function renderAuthPage(mode: AuthPortalMode, syncHash = true): void {
  currentAuthMode = mode;
  document.getElementById('authPage')?.classList.toggle('doctor-theme', mode === 'doctor-login');
  if (syncHash) {
    pushHash(authModeToHash(mode));
  }
  const brand = siteSettings.appName || 'AniMed+';
  const body = document.getElementById('authBody');
  const titleEl = document.querySelector('#authPage .full-page-title');
  if (titleEl) {
    const titles: Record<AuthPortalMode, string> = {
      login: `${brand} User Sign In`,
      register: `Create ${brand} Account`,
      'doctor-login': `${brand} Doctor Portal`,
      'clinic-login': `${brand} Clinic Portal`,
      'admin-login': `${brand} Admin Console Login`,
    };
    titleEl.textContent = titles[mode];
  }
  if (!body) return;
  const portalSelectorHtml = renderPortalSelectorHtml(mode);
  const errorBoxHtml = `<div id="authErrorBox" style="display:none; background:var(--danger-light); color:var(--danger); border:1.5px solid var(--danger); border-radius:12px; padding:0.75rem 1rem; font-size:0.85rem; font-weight:700; margin-bottom:1rem;"></div>`;
  const logoBadgeHtml = (fallbackIcon: string) =>
    siteSettings.appLogo
      ? `<div style="width:58px;height:58px;border-radius:16px;overflow:hidden;margin:0 auto 0.65rem;box-shadow:0 6px 20px rgba(255,107,74,0.25);background:var(--white);border:2px solid var(--gray-100);"><img src="${escHtml(siteSettings.appLogo)}" alt="${escHtml(brand)}" style="width:100%;height:100%;object-fit:cover;display:block;"></div>`
      : `<div style="width:58px;height:58px;border-radius:16px;background:var(--primary-gradient);color:var(--white);display:flex;align-items:center;justify-content:center;font-size:1.45rem;margin:0 auto 0.65rem;box-shadow:0 6px 20px rgba(255,107,74,0.3);"><i class="fas ${fallbackIcon}"></i></div>`;

  if (mode === 'login') {
    body.innerHTML = `
      ${portalSelectorHtml}
      <div style="text-align:center; margin-bottom:1.25rem;">
        ${logoBadgeHtml('fa-paw')}
        <h2 style="font-weight:800;font-size:1.3rem;color:var(--dark);">Welcome Back to ${escHtml(brand)}</h2>
        <p style="font-size:0.84rem;color:var(--gray-500);font-weight:500;margin-top:0.2rem;">${escHtml(siteSettings.appSubtitle || "Sign in to manage your pets' vaccinations")}</p>
      </div>
      ${errorBoxHtml}
      <div class="inline-form-group">
        <label class="inline-form-label">Email</label>
        <input type="email" class="inline-form-input" id="loginEmail" placeholder="you@example.com" autocomplete="email">
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Password</label>
        <div class="password-input-wrap">
          <input type="password" class="inline-form-input" id="loginPassword" placeholder="Enter your password" autocomplete="current-password" onkeydown="if(event.key==='Enter')submitLogin()">
          <button type="button" class="password-toggle-btn" id="loginPasswordEye" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('loginPassword', this)"><i class="fas fa-eye"></i></button>
        </div>
      </div>
      <button class="btn-primary-full" id="loginSubmitBtn" onclick="submitLogin()" style="margin-bottom:0.25rem;"><i class="fas fa-sign-in-alt" style="margin-right:0.4rem;"></i> Sign In</button>
      <div class="auth-divider"><span>or</span></div>
      <button type="button" class="google-auth-btn" id="googleLoginBtn" onclick="submitGoogleLogin(this)">
        ${GOOGLE_G_SVG}
        <span>Continue with Google</span>
      </button>
      ${
        siteSettings.allowRegistration
          ? `<div style="text-align:center;font-size:0.85rem;color:var(--gray-500);font-weight:600;">
              New to ${escHtml(brand)}? <a href="#create-account" onclick="renderAuthPage('register'); return false;" style="color:var(--primary);font-weight:800;text-decoration:none;">Create Account</a>
            </div>`
          : `<div style="text-align:center;font-size:0.8rem;color:var(--gray-400);font-weight:600;">New user registration is currently closed by the administrator.</div>`
      }
    `;
  } else if (mode === 'register') {
    const regClosed = !siteSettings.allowRegistration;
    body.innerHTML = `
      ${portalSelectorHtml}
      <div style="text-align:center; margin-bottom:1.15rem;">
        ${logoBadgeHtml('fa-user-plus')}
        <h2 style="font-weight:800;font-size:1.3rem;color:var(--dark);">Create ${escHtml(brand)} Account</h2>
        <p style="font-size:0.84rem;color:var(--gray-500);font-weight:500;margin-top:0.2rem;">Create your personal account &amp; store pet records securely</p>
      </div>
      ${
        regClosed
          ? `<div style="background:var(--warning-light);color:#B45309;border:1.5px solid #FCD34D;border-radius:14px;padding:0.9rem 1rem;font-size:0.85rem;font-weight:700;margin-bottom:1rem;text-align:center;">
              <i class="fas fa-lock" style="margin-right:0.35rem;"></i> New account registration is currently disabled by the platform administrator.
            </div>
            <button type="button" class="btn-primary-full" onclick="renderAuthPage('login')"><i class="fas fa-arrow-left" style="margin-right:0.4rem;"></i> Back to Sign In</button>`
          : `${errorBoxHtml}
            <div class="inline-form-group">
              <label class="inline-form-label">Full Name *</label>
              <input type="text" class="inline-form-input" id="regName" placeholder="Your full name" autocomplete="name">
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label">Email *</label>
              <input type="email" class="inline-form-input" id="regEmail" placeholder="you@example.com" autocomplete="email">
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label">Mobile Number</label>
              <input type="tel" class="inline-form-input" id="regPhone" placeholder="+880 1XXX-XXXXXX" autocomplete="tel">
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label">Password (min 6 chars) *</label>
              <div class="password-input-wrap">
                <input type="password" class="inline-form-input" id="regPassword" placeholder="Create a password" autocomplete="new-password" onkeydown="if(event.key==='Enter')submitRegister()">
                <button type="button" class="password-toggle-btn" id="regPasswordEye" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('regPassword', this)"><i class="fas fa-eye"></i></button>
              </div>
            </div>
            <button class="btn-primary-full" id="registerSubmitBtn" onclick="submitRegister()" style="margin-bottom:0.25rem;"><i class="fas fa-user-plus" style="margin-right:0.4rem;"></i> Create Account</button>
            <div class="auth-divider"><span>or</span></div>
            <button type="button" class="google-auth-btn" id="googleRegisterBtn" onclick="submitGoogleLogin(this)">
              ${GOOGLE_G_SVG}
              <span>Continue with Google</span>
            </button>
            <div style="text-align:center;font-size:0.85rem;color:var(--gray-500);font-weight:600;">
              Already have an account? <a href="#login" onclick="renderAuthPage('login'); return false;" style="color:var(--primary);font-weight:800;text-decoration:none;">Sign In</a>
            </div>`
      }
    `;
  } else if (mode === 'admin-login') {
    body.innerHTML = `
      ${portalSelectorHtml}
      <div style="text-align:center; margin-bottom:1.15rem;">
        <div style="width:58px;height:58px;border-radius:16px;background:var(--primary-gradient);color:var(--white);display:flex;align-items:center;justify-content:center;font-size:1.45rem;margin:0 auto 0.65rem;box-shadow:0 6px 20px rgba(255,107,74,0.3);"><i class="fas fa-user-shield"></i></div>
        <h2 style="font-weight:800;font-size:1.3rem;color:var(--dark);">${escHtml(brand)} Admin Sign In</h2>
        <p style="font-size:0.84rem;color:var(--gray-500);font-weight:500;margin-top:0.2rem;">Manage vaccines, users, directory &amp; app settings</p>
      </div>
      <div class="admin-dev-hint-box">
        <div style="font-size:0.78rem; color:var(--primary-dark); font-weight:600; line-height:1.4;">
          <div style="font-weight:800;">Dev Admin Credentials</div>
          <div>${escHtml(cachedDevAdminHint.email)} &middot; ${escHtml(cachedDevAdminHint.password)}</div>
        </div>
        <button type="button" class="admin-dev-fill-btn" onclick="fillDevAdminCredentials()"><i class="fas fa-magic" style="margin-right:0.3rem;"></i> Fill Credentials</button>
      </div>
      ${errorBoxHtml}
      <div class="inline-form-group">
        <label class="inline-form-label">Admin Email</label>
        <input type="email" class="inline-form-input" id="adminLoginEmail" placeholder="admin@animedplus.com" autocomplete="username">
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Admin Password</label>
        <div class="password-input-wrap">
          <input type="password" class="inline-form-input" id="adminLoginPassword" placeholder="Enter admin password" autocomplete="current-password" onkeydown="if(event.key==='Enter')submitAdminLogin()">
          <button type="button" class="password-toggle-btn" id="adminPasswordEye" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('adminLoginPassword', this)"><i class="fas fa-eye"></i></button>
        </div>
      </div>
      <button class="btn-primary-full" id="adminLoginSubmitBtn" onclick="submitAdminLogin()"><i class="fas fa-shield-alt" style="margin-right:0.4rem;"></i> Sign In to Admin Console</button>
    `;
  } else if (mode === 'doctor-login') {
    const canReg = Boolean(siteSettings.allowRegistration);
    if (!canReg && doctorAuthSubMode === 'register') {
      doctorAuthSubMode = 'login';
    }
    const isReg = doctorAuthSubMode === 'register' && canReg;
    if (cachedDoctorAuthClinics.length === 0) {
      doctorApiJson<any>('/api/doctor/bootstrap')
        .then((d) => {
          if (d?.devDoctorHint) cachedDevDoctorHint = d.devDoctorHint;
          if (Array.isArray(d?.clinics)) {
            cachedDoctorAuthClinics = d.clinics;
            if (currentAuthMode === 'doctor-login' && doctorAuthSubMode === 'register') {
              renderAuthPage('doctor-login', false);
            }
          }
        })
        .catch(() => {});
    }
    const clinicOptionsHtml =
      cachedDoctorAuthClinics.length > 0
        ? cachedDoctorAuthClinics
            .map((c) => `<option value="${escHtml(c.id)}">${escHtml(c.name)} (${escHtml(c.division || c.address)})</option>`)
            .join('')
        : `<option value="">Loading clinics...</option>`;

    body.innerHTML = `
      ${portalSelectorHtml}
      <div style="text-align:center; margin-bottom:1.1rem;">
        <div class="doctor-auth-hero-badge"><i class="fas fa-user-md"></i></div>
        <h2 style="font-weight:800;font-size:1.3rem;color:var(--dark);">${isReg ? 'Doctor Registration' : `${escHtml(brand)} Doctor Sign In`}</h2>
        <p style="font-size:0.84rem;color:var(--gray-500);font-weight:500;margin-top:0.2rem;">${isReg ? 'Create a practitioner account linked to a verified clinic' : 'Review patient appointments, verify certificates, and log vaccinations'}</p>
      </div>
      ${
        canReg
          ? `<div class="doctor-auth-tabs" role="tablist">
              <button type="button" class="doctor-auth-tab ${!isReg ? 'active' : ''}" onclick="switchDoctorAuthSubMode('login')">Sign In</button>
              <button type="button" class="doctor-auth-tab ${isReg ? 'active' : ''}" onclick="switchDoctorAuthSubMode('register')">Register Doctor</button>
            </div>`
          : ''
      }
      ${errorBoxHtml}
      ${
        isReg
          ? `
            <div class="inline-form-group">
              <label class="inline-form-label" for="docRegName">Full Name *</label>
              <input type="text" class="inline-form-input" id="docRegName" placeholder="Dr. Full Name" autocomplete="name">
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label" for="docRegClinic">Affiliated Clinic *</label>
              <select class="inline-form-input" id="docRegClinic">${clinicOptionsHtml}</select>
            </div>
            <div class="admin-form-grid-2">
              <div class="inline-form-group">
                <label class="inline-form-label" for="docRegSpecialty">Specialty</label>
                <input type="text" class="inline-form-input" id="docRegSpecialty" value="General Veterinarian" placeholder="e.g., Preventive Care">
              </div>
              <div class="inline-form-group">
                <label class="inline-form-label" for="docRegDegree">Degree</label>
                <input type="text" class="inline-form-input" id="docRegDegree" value="DVM" placeholder="e.g., DVM, MS">
              </div>
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label" for="docRegEmail">Work Email *</label>
              <input type="email" class="inline-form-input" id="docRegEmail" placeholder="doctor@clinic.com" autocomplete="email">
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label" for="docRegPhone">WhatsApp / Contact Number</label>
              <input type="tel" class="inline-form-input" id="docRegPhone" placeholder="+880 1XXX-XXXXXX" autocomplete="tel">
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label" for="docRegPassword">Password (min 6 chars) *</label>
              <div class="password-input-wrap">
                <input type="password" class="inline-form-input" id="docRegPassword" placeholder="Create a password" autocomplete="new-password" onkeydown="if(event.key==='Enter')submitDoctorRegister()">
                <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('docRegPassword', this)"><i class="fas fa-eye"></i></button>
              </div>
            </div>
            <button type="button" class="btn-primary-full" id="docRegisterSubmitBtn" onclick="submitDoctorRegister()">
              <i class="fas fa-user-plus" style="margin-right:0.4rem;"></i> Create Doctor Account
            </button>
          `
          : `
            <div class="admin-dev-hint-box">
              <div style="font-size:0.78rem; color:var(--primary-dark); font-weight:600; line-height:1.4;">
                <div style="font-weight:800;">Demo Doctor Account</div>
                <div style="font-variant-numeric:tabular-nums;">${escHtml(cachedDevDoctorHint.email)} &middot; ${escHtml(cachedDevDoctorHint.password)}</div>
              </div>
              <button type="button" class="admin-dev-fill-btn" onclick="fillDevDoctorCredentials()"><i class="fas fa-key" style="margin-right:0.3rem;"></i> Fill Credentials</button>
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label" for="docLoginEmail">Doctor Email</label>
              <input type="email" class="inline-form-input" id="docLoginEmail" placeholder="dr.sarah@petcarebd.com" autocomplete="username">
            </div>
            <div class="inline-form-group">
              <label class="inline-form-label" for="docLoginPassword">Password</label>
              <div class="password-input-wrap">
                <input type="password" class="inline-form-input" id="docLoginPassword" placeholder="Enter your password" autocomplete="current-password" onkeydown="if(event.key==='Enter')submitDoctorLogin()">
                <button type="button" class="password-toggle-btn" id="docPasswordEye" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('docLoginPassword', this)"><i class="fas fa-eye"></i></button>
              </div>
            </div>
            <button type="button" class="btn-primary-full" id="docLoginSubmitBtn" onclick="submitDoctorLogin()">
              <i class="fas fa-sign-in-alt" style="margin-right:0.4rem;"></i> Sign In to Doctor Workspace
            </button>
          `
      }
    `;
  } else {
    body.innerHTML = `
      ${portalSelectorHtml}
      <div class="portal-placeholder-card">
        <div style="width:60px;height:60px;border-radius:18px;background:#ECFDF5;color:#059669;display:flex;align-items:center;justify-content:center;font-size:1.55rem;margin:0 auto 0.85rem;"><i class="fas fa-hospital"></i></div>
        <h2 style="font-weight:800;font-size:1.25rem;color:var(--dark);margin-bottom:0.35rem;">Veterinary Clinic Portal</h2>
        <p style="font-size:0.86rem;color:var(--gray-500);font-weight:500;line-height:1.5;margin-bottom:1.15rem;">Clinic partner login and intake workspace will be enabled in the next development phase. Clinics &amp; campaigns can currently be managed via Admin Login.</p>
        <div style="display:flex;gap:0.6rem;justify-content:center;flex-wrap:wrap;">
          <button type="button" class="admin-action-btn primary" onclick="switchAuthPortal('admin-login')"><i class="fas fa-user-shield"></i> Open Admin Login</button>
          <button type="button" class="admin-action-btn coral" onclick="switchAuthPortal('login')"><i class="fas fa-user"></i> User Login</button>
        </div>
      </div>
    `;
  }
}

function switchDoctorAuthSubMode(subMode: 'login' | 'register'): void {
  doctorAuthSubMode = subMode;
  renderAuthPage('doctor-login', false);
}

function fillDevDoctorCredentials(): void {
  const emailEl = document.getElementById('docLoginEmail') as HTMLInputElement | null;
  const passEl = document.getElementById('docLoginPassword') as HTMLInputElement | null;
  if (emailEl) emailEl.value = cachedDevDoctorHint.email;
  if (passEl) passEl.value = cachedDevDoctorHint.password;
}

async function submitDoctorLogin(): Promise<void> {
  setAuthError(null);
  const btn = document.getElementById('docLoginSubmitBtn') as HTMLButtonElement | null;
  const origHtml = btn?.innerHTML || '';
  try {
    const email = ((document.getElementById('docLoginEmail') as HTMLInputElement | null)?.value || '').trim();
    const password = (document.getElementById('docLoginPassword') as HTMLInputElement | null)?.value || '';
    if (!email || !password) {
      setAuthError('Please enter both your doctor email and password.');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin" style="margin-right:0.4rem;"></i> Signing in...';
    }
    clearDoctorLoggedOut();
    const res = await doctorApiJson<{ authenticated?: boolean; sessionToken?: string }>('/api/doctor/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.sessionToken) setStoredDoctorToken(res.sessionToken);
    await refreshDoctorWorkspace();
    openDoctorPanel(true);
    showToast('Signed in to Doctor Workspace', 'success');
  } catch (err) {
    const msg = (err as Error).message;
    setAuthError(msg);
    showToast(msg, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function submitDoctorRegister(): Promise<void> {
  setAuthError(null);
  const btn = document.getElementById('docRegisterSubmitBtn') as HTMLButtonElement | null;
  const origHtml = btn?.innerHTML || '';
  try {
    const name = ((document.getElementById('docRegName') as HTMLInputElement | null)?.value || '').trim();
    const clinicId = ((document.getElementById('docRegClinic') as HTMLSelectElement | null)?.value || '').trim();
    const specialty = ((document.getElementById('docRegSpecialty') as HTMLInputElement | null)?.value || '').trim();
    const degree = ((document.getElementById('docRegDegree') as HTMLInputElement | null)?.value || '').trim();
    const email = ((document.getElementById('docRegEmail') as HTMLInputElement | null)?.value || '').trim();
    const whatsapp = ((document.getElementById('docRegPhone') as HTMLInputElement | null)?.value || '').trim();
    const password = (document.getElementById('docRegPassword') as HTMLInputElement | null)?.value || '';
    if (!name || !clinicId || !email || password.length < 6) {
      setAuthError('Full name, affiliated clinic, valid email, and password (min 6 chars) are required.');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin" style="margin-right:0.4rem;"></i> Creating account...';
    }
    clearDoctorLoggedOut();
    const res = await doctorApiJson<{ authenticated?: boolean; sessionToken?: string }>('/api/doctor/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, clinicId, specialty, degree, email, whatsapp, password }),
    });
    if (res.sessionToken) setStoredDoctorToken(res.sessionToken);
    doctorAuthSubMode = 'login';
    await refreshDoctorWorkspace();
    openDoctorPanel(true);
    showToast('Doctor account created and signed in', 'success');
  } catch (err) {
    const msg = (err as Error).message;
    setAuthError(msg);
    showToast(msg, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

function fillDevAdminCredentials(): void {
  const emailEl = document.getElementById('adminLoginEmail') as HTMLInputElement | null;
  const passEl = document.getElementById('adminLoginPassword') as HTMLInputElement | null;
  if (emailEl) emailEl.value = cachedDevAdminHint.email;
  if (passEl) passEl.value = cachedDevAdminHint.password;
}

async function submitAdminLogin(): Promise<void> {
  setAuthError(null);
  const btn = document.getElementById('adminLoginSubmitBtn') as HTMLButtonElement | null;
  const origHtml = btn?.innerHTML || '';
  try {
    const email = ((document.getElementById('adminLoginEmail') as HTMLInputElement | null)?.value || '').trim();
    const password = (document.getElementById('adminLoginPassword') as HTMLInputElement | null)?.value || '';
    if (!email || !password) {
      setAuthError('Please enter both admin email and password.');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin" style="margin-right:0.4rem;"></i> Signing in...';
    }
    clearAdminLoggedOut();
    const res = await adminApiJson<{ authenticated?: boolean; sessionToken?: string }>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.sessionToken) setStoredAdminToken(res.sessionToken);
    await refreshAdminConsole();
    openAdminPanel(true);
    showToast('Signed in to Admin Console!', 'success');
  } catch (err) {
    const msg = (err as Error).message;
    setAuthError(msg);
    showToast(msg, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function submitLogin(): Promise<void> {
  setAuthError(null);
  const btn = document.getElementById('loginSubmitBtn') as HTMLButtonElement | null;
  const origHtml = btn?.innerHTML || '';
  try {
    const email = ((document.getElementById('loginEmail') as HTMLInputElement | null)?.value || '').trim();
    const password = (document.getElementById('loginPassword') as HTMLInputElement | null)?.value || '';
    if (!email || !password) {
      setAuthError('Please enter both your email and password.');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin" style="margin-right:0.4rem;"></i> Signing in...';
    }
    clearClientCache();
    clearLoggedOutState();
    const res = await apiJson<{ authenticated?: boolean; sessionToken?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.sessionToken) setStoredSessionToken(res.sessionToken);
    await refreshBootstrap();
    showToast('Signed in successfully!', 'success');
  } catch (err) {
    const msg = (err as Error).message;
    setAuthError(msg);
    showToast(msg, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function submitGoogleLogin(triggerBtn?: HTMLButtonElement | null): Promise<void> {
  if (googleAuthInFlight) return;
  googleAuthInFlight = true;
  setAuthError(null);
  const btn =
    triggerBtn ||
    (document.getElementById('googleLoginBtn') as HTMLButtonElement | null) ||
    (document.getElementById('googleRegisterBtn') as HTMLButtonElement | null);
  const origHtml = btn?.innerHTML || '';
  try {
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> <span>Connecting to Google...</span>';
    }
    const result = await signInWithPopup(firebaseAuth, googleAuthProvider);
    const idToken = await result.user.getIdToken(true);
    clearClientCache();
    clearLoggedOutState();
    const res = await apiJson<{ authenticated?: boolean; sessionToken?: string }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });
    if (res.sessionToken) setStoredSessionToken(res.sessionToken);
    await refreshBootstrap();
    showToast('Signed in with Google!', 'success');
  } catch (err: any) {
    const code = String(err?.code || '');
    let msg = (err as Error)?.message || 'Google Sign-In failed.';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      msg = 'Google Sign-In popup was closed before completing.';
    } else if (code === 'auth/popup-blocked') {
      msg = 'Popup blocked by browser. Please allow popups for this site and try again.';
    } else if (code === 'auth/unauthorized-domain') {
      msg = `Domain "${window.location.hostname}" is not authorized in Firebase Auth settings.`;
    } else if (code === 'auth/network-request-failed') {
      msg = 'Network error during Google Sign-In. Please check your connection.';
    }
    setAuthError(msg);
    showToast(msg, 'error');
  } finally {
    googleAuthInFlight = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function submitRegister(): Promise<void> {
  setAuthError(null);
  const btn = document.getElementById('registerSubmitBtn') as HTMLButtonElement | null;
  const origHtml = btn?.innerHTML || '';
  try {
    const name = ((document.getElementById('regName') as HTMLInputElement | null)?.value || '').trim();
    const email = ((document.getElementById('regEmail') as HTMLInputElement | null)?.value || '').trim();
    const phone = ((document.getElementById('regPhone') as HTMLInputElement | null)?.value || '').trim();
    const password = (document.getElementById('regPassword') as HTMLInputElement | null)?.value || '';
    if (!name || !email || password.length < 6) {
      setAuthError('Full name, valid email, and password (at least 6 characters) are required.');
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin" style="margin-right:0.4rem;"></i> Creating account...';
    }
    clearClientCache();
    clearLoggedOutState();
    const res = await apiJson<{ authenticated?: boolean; sessionToken?: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, phone, password }),
    });
    if (res.sessionToken) setStoredSessionToken(res.sessionToken);
    await refreshBootstrap();
    showToast('Account created & signed in!', 'success');
  } catch (err) {
    const msg = (err as Error).message;
    setAuthError(msg);
    showToast(msg, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

// ==================== ADMIN CONSOLE CONTROLLER & FULL CRUD UI ====================
interface AdminState {
  authenticated: boolean;
  admin: { id: string; name: string; email: string; role: string } | null;
  metrics: {
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    totalPets: number;
    totalVaccines: number;
    totalManufacturers: number;
    totalVaccineRecords: number;
    totalClinics: number;
    totalDoctors: number;
    totalCampaigns: number;
    totalAppointments: number;
    activeQrPasses: number;
  } | null;
  vaccines: Array<{
    id: string;
    name: string;
    minAgeDays: number;
    intervalDays: number;
    doseIntervals?: number[];
    totalDoses: number;
    validityPeriod: string;
    targetSpecies?: string[];
    image?: string | null;
    usageCount: number;
    manufacturers: Array<{
      id: string;
      vaccineId: string;
      name: string;
      tradeName?: string;
      minPrice: number;
      maxPrice: number;
      code: string;
      logo?: string | null;
      brandPhoto?: string | null;
      minAgeDays: number;
      intervalDays: number;
      doseIntervals?: number[];
      totalDoses: number;
      validityPeriod: string;
    }>;
  }>;
  users: Array<{
    id: string;
    name: string;
    email: string;
    phone: string;
    location: string;
    avatar: string;
    status: 'active' | 'suspended';
    authProvider: 'google' | 'email';
    petCount: number;
    vaccineRecordCount: number;
    appointmentCount: number;
    createdAt: string;
  }>;
  clinics: any[];
  doctors: any[];
  campaigns: any[];
  appointments: any[];
  supportTickets: Array<{
    id: string;
    ownerId: string;
    ownerName: string;
    ownerEmail: string;
    reason: string;
    message: string;
    status: string;
    createdAt: string;
  }>;
  activeTab: 'vaccines' | 'users' | 'directory' | 'settings';
  dirSubTab: 'appointments' | 'clinics' | 'doctors' | 'campaigns';
  selectedVaccineId: string | null;
  vacSpeciesFilter: string;
  vacSearch: string;
  userSearch: string;
  userStatusFilter: 'all' | 'active' | 'suspended';
  dirClinicSearch: string;
  dirDoctorSearch: string;
  dirCampaignSearch: string;
}

const adminState: AdminState = {
  authenticated: false,
  admin: null,
  metrics: null,
  vaccines: [],
  users: [],
  clinics: [],
  doctors: [],
  campaigns: [],
  appointments: [],
  supportTickets: [],
  activeTab: 'vaccines',
  dirSubTab: 'appointments',
  selectedVaccineId: null,
  vacSpeciesFilter: 'all',
  vacSearch: '',
  userSearch: '',
  userStatusFilter: 'all',
  dirClinicSearch: '',
  dirDoctorSearch: '',
  dirCampaignSearch: '',
};

function openAdminSidebar(): void {
  document.getElementById('adminSidebarOverlay')?.classList.add('active');
  document.getElementById('adminSidebar')?.classList.add('active');
}

function closeAdminSidebar(): void {
  document.getElementById('adminSidebarOverlay')?.classList.remove('active');
  document.getElementById('adminSidebar')?.classList.remove('active');
}

function syncAdminNavHighlight(): void {
  const activeTab = adminState.activeTab;
  document.querySelectorAll('.admin-nav-link, .admin-bottom-item').forEach((el) => {
    const tab = el.getAttribute('data-admin-tab');
    el.classList.toggle('active', tab === activeTab);
  });
  const sName = document.getElementById('adminSidebarName');
  if (sName) sName.textContent = adminState.admin?.name || 'Admin';
  const sEmail = document.getElementById('adminSidebarEmail');
  if (sEmail) sEmail.textContent = adminState.admin?.email || '';
}

async function refreshAdminConsole(): Promise<boolean> {
  try {
    const data = await adminApiJson<any>('/api/admin/bootstrap');
    if (data.devAdminHint) {
      cachedDevAdminHint = data.devAdminHint;
    }
    if (data.siteSettings) {
      applySiteSettings(data.siteSettings);
    }
    if (!data.authenticated) {
      adminState.authenticated = false;
      adminState.admin = null;
      setStoredAdminToken('');
      return false;
    }
    adminState.authenticated = true;
    adminState.admin = data.admin || null;
    adminState.metrics = data.metrics || null;
    adminState.vaccines = Array.isArray(data.vaccines) ? data.vaccines : [];
    adminState.users = Array.isArray(data.users) ? data.users : [];
    adminState.clinics = Array.isArray(data.clinics) ? data.clinics : [];
    adminState.doctors = Array.isArray(data.doctors) ? data.doctors : [];
    adminState.campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];
    adminState.appointments = Array.isArray(data.appointments) ? data.appointments : [];
    adminState.supportTickets = Array.isArray(data.supportTickets) ? data.supportTickets : [];
    if (data.sessionToken) setStoredAdminToken(data.sessionToken);

    const adminSub = document.getElementById('adminHeaderSub');
    if (adminSub) {
      adminSub.textContent = siteSettings.appSubtitle || 'Platform Management';
    }
    syncAdminNavHighlight();
    renderAdminConsole();
    return true;
  } catch (err) {
    showToast((err as Error).message, 'error');
    return false;
  }
}

function openAdminPanel(syncHash = true): void {
  setAuthenticatedShellVisible(false);
  closeAdminSidebar();
  document.getElementById('authPage')?.classList.remove('active');
  document.getElementById('adminPanelPage')?.classList.add('active');
  document.body.style.overflow = 'hidden';
  if (syncHash) pushHash('admin');
  renderAdminConsole();
}

function closeAdminPanel(): void {
  closeAdminSidebar();
  document.getElementById('adminPanelPage')?.classList.remove('active');
  if (adminModalCloseTimer !== null) {
    window.clearTimeout(adminModalCloseTimer);
    adminModalCloseTimer = null;
  }
  document.getElementById('adminModalOverlay')?.classList.remove('active', 'closing');
  clearHashIf('admin');
}

async function adminLogout(): Promise<void> {
  try {
    await adminApiJson('/api/admin/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  markAdminLoggedOut();
  adminState.authenticated = false;
  adminState.admin = null;
  adminState.activeTab = 'vaccines';
  adminState.selectedVaccineId = null;
  closeAdminPanel();
  openAuthPage('admin-login', true);
  showToast('Logged out of Admin Console', 'success');
}

function adminSwitchTab(tab: 'vaccines' | 'users' | 'directory' | 'settings'): void {
  adminState.activeTab = tab;
  if (tab === 'vaccines') {
    adminState.selectedVaccineId = null;
  }
  renderAdminConsole();
}

function adminSelectVaccine(vaccineId: string | null): void {
  adminState.selectedVaccineId = vaccineId;
  if (vaccineId) {
    openAdminVaccineDetailModal(vaccineId);
  } else {
    closeAdminModal();
  }
}

function adminSetVacSpeciesFilter(species: string): void {
  adminState.vacSpeciesFilter = species;
  renderAdminConsoleBodyOnly();
}

function adminSwitchDirTab(subTab: 'appointments' | 'clinics' | 'doctors' | 'campaigns'): void {
  adminState.dirSubTab = subTab;
  renderAdminConsole();
}

function adminSetVacSearch(q: string): void {
  adminState.vacSearch = q;
  const listWrap = document.getElementById('adminVacListWrap');
  const clearBtn = document.getElementById('adminVacSearchClear');
  if (clearBtn) clearBtn.style.display = q ? 'inline-flex' : 'none';
  if (listWrap) {
    listWrap.innerHTML = renderAdminVaccinesListHtml();
  } else {
    renderAdminConsoleBodyOnly();
  }
}

function adminClearVacSearch(): void {
  const input = document.getElementById('adminVacSearchInput') as HTMLInputElement | null;
  if (input) {
    input.value = '';
    input.focus();
  }
  adminSetVacSearch('');
}

function adminSetUserSearch(q: string): void {
  adminState.userSearch = q;
  const listWrap = document.getElementById('adminUserListWrap');
  const clearBtn = document.getElementById('adminUserSearchClear');
  if (clearBtn) clearBtn.style.display = q ? 'inline-flex' : 'none';
  if (listWrap) {
    listWrap.innerHTML = renderAdminUsersListHtml();
  } else {
    renderAdminConsoleBodyOnly();
  }
}

function adminClearUserSearch(): void {
  const input = document.getElementById('adminUserSearchInput') as HTMLInputElement | null;
  if (input) {
    input.value = '';
    input.focus();
  }
  adminSetUserSearch('');
}

function adminSetUserStatusFilter(f: 'all' | 'active' | 'suspended'): void {
  adminState.userStatusFilter = f;
  renderAdminConsole();
}

function adminSetDirSearch(kind: 'clinics' | 'doctors' | 'campaigns', q: string): void {
  if (kind === 'clinics') adminState.dirClinicSearch = q;
  else if (kind === 'doctors') adminState.dirDoctorSearch = q;
  else adminState.dirCampaignSearch = q;
  const listWrap = document.getElementById('adminDirListWrap');
  const clearBtn = document.getElementById('adminDirSearchClear');
  if (clearBtn) clearBtn.style.display = q ? 'inline-flex' : 'none';
  if (listWrap) {
    listWrap.innerHTML = renderAdminDirListHtml(kind);
  } else {
    renderAdminConsoleBodyOnly();
  }
}

function adminClearDirSearch(kind: 'clinics' | 'doctors' | 'campaigns'): void {
  const input = document.getElementById('adminDirSearchInput') as HTMLInputElement | null;
  if (input) {
    input.value = '';
    input.focus();
  }
  adminSetDirSearch(kind, '');
}

let adminModalCloseTimer: number | null = null;

function openAdminModal(
  title: string,
  bodyHtml: string,
  options?: { compact?: boolean; hideHeader?: boolean; fullBleed?: boolean; onBackJs?: string }
): void {
  const overlay = document.getElementById('adminModalOverlay');
  const card = document.getElementById('adminModalCard');
  if (!overlay || !card) return;
  if (adminModalCloseTimer !== null) {
    window.clearTimeout(adminModalCloseTimer);
    adminModalCloseTimer = null;
  }
  card.classList.toggle('compact', Boolean(options?.compact));
  card.classList.toggle('full-bleed', Boolean(options?.fullBleed));
  const backAction = options?.onBackJs || 'closeAdminModal()';
  card.innerHTML = `
    <div class="full-page-header">
      <button type="button" class="full-page-back-btn" onclick="${escHtml(backAction)}" aria-label="Back"><i class="fas fa-arrow-left"></i></button>
      <div class="full-page-title">${escHtml(title)}</div>
    </div>
    <div class="full-page-body admin-modal-scroll">
      <div class="admin-modal-inner">${bodyHtml}</div>
    </div>
  `;
  const scrollEl = card.querySelector('.admin-modal-scroll') as HTMLElement | null;
  if (scrollEl) scrollEl.scrollTop = 0;
  overlay.classList.remove('closing');
  overlay.classList.add('active');
}

function closeAdminModal(): void {
  const overlay = document.getElementById('adminModalOverlay');
  if (!overlay || !overlay.classList.contains('active')) return;
  if (adminModalCloseTimer !== null) {
    window.clearTimeout(adminModalCloseTimer);
  }
  overlay.classList.add('closing');
  adminModalCloseTimer = window.setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    adminModalCloseTimer = null;
  }, 280);
}

function renderAdminVaccinesListHtml(): string {
  const q = adminState.vacSearch.trim().toLowerCase();
  const spFilter = (adminState.vacSpeciesFilter || 'all').toLowerCase();
  const filtered = adminState.vaccines.filter((v) => {
    if (spFilter !== 'all') {
      const spList = normalizeVaccineTargetSpecies(v.targetSpecies).map((s) => s.toLowerCase());
      const matchesSpecies = spList.includes('all') || spList.includes(spFilter);
      if (!matchesSpecies) return false;
    }
    if (!q) return true;
    return (
      v.name.toLowerCase().includes(q) ||
      v.id.toLowerCase().includes(q) ||
      formatVaccineSpeciesLabel(v.targetSpecies).toLowerCase().includes(q) ||
      v.manufacturers.some(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          (m.tradeName || '').toLowerCase().includes(q) ||
          m.code.toLowerCase().includes(q)
      )
    );
  });

  if (filtered.length === 0) {
    return `
      <div class="admin-card">
        <div class="empty-state" style="padding:2rem 1rem;">
          <i class="fas fa-syringe"></i>
          <div class="empty-title">No vaccines found</div>
          <div class="empty-desc">Try a different search term or add a new vaccine.</div>
        </div>
      </div>
    `;
  }

  return `<div class="admin-list-group">${filtered
    .map((v) => {
      const brandCount = (v.manufacturers || []).length;
      const speciesText = formatVaccineSpeciesLabel(v.targetSpecies);
      const subLine = `${speciesText} · ${brandCount === 0 ? 'No brands' : `${brandCount} brand${brandCount === 1 ? '' : 's'}`}`;

      return `
        <div class="admin-list-row clickable" onclick="openAdminVaccineDetailModal('${escHtml(v.id)}')">
          <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;flex:1;">
            <div class="modal-vaccine-icon vaccine-default" style="width:44px;height:44px;border-radius:12px;font-size:1.05rem;"><i class="fas fa-syringe"></i></div>
            <div class="admin-list-row-main">
              <div class="admin-list-row-title">${escHtml(v.name)}</div>
              <div class="admin-list-row-meta">${escHtml(subLine)}</div>
            </div>
          </div>
          <div class="admin-list-row-actions">
            <span class="admin-row-arrow"><i class="fas fa-chevron-right"></i></span>
          </div>
        </div>
      `;
    })
    .join('')}</div>`;
}

function renderAdminUsersListHtml(): string {
  const q = adminState.userSearch.trim().toLowerCase();
  const filtered = adminState.users.filter((u) => {
    if (adminState.userStatusFilter !== 'all' && u.status !== adminState.userStatusFilter) return false;
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.phone.toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q)
    );
  });

  if (filtered.length === 0) {
    return `
      <div class="admin-card">
        <div class="empty-state" style="padding:2rem 1rem;">
          <i class="fas fa-users"></i>
          <div class="empty-title">No users found</div>
          <div class="empty-desc">Try a different filter or add a new user account.</div>
        </div>
      </div>
    `;
  }

  return `<div class="admin-list-group">${filtered
    .map(
      (u) => `
      <div class="admin-list-row user-row clickable" onclick="openAdminUserDetail('${escHtml(u.id)}')">
        <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;flex:1;">
          <img src="${escHtml(u.avatar)}" alt="${escHtml(u.name)}" style="width:46px;height:46px;border-radius:14px;object-fit:cover;border:2px solid var(--primary-light);flex-shrink:0;">
          <div class="admin-list-row-main">
            <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
              <div class="admin-list-row-title">${escHtml(u.name)}</div>
              <span class="admin-badge ${u.status === 'suspended' ? 'suspended' : 'active'}">${u.status === 'suspended' ? 'Suspended' : 'Active'}</span>
            </div>
            <div class="admin-list-row-meta" style="word-break:break-word;">
              ${escHtml(u.email)} · ${escHtml(u.phone)} · ${u.petCount} pet${u.petCount === 1 ? '' : 's'} · ${u.vaccineRecordCount} record${u.vaccineRecordCount === 1 ? '' : 's'}
            </div>
          </div>
        </div>
        <div class="admin-list-row-actions">
          <span class="admin-row-arrow"><i class="fas fa-chevron-right"></i></span>
        </div>
      </div>
    `
    )
    .join('')}</div>`;
}

function renderAdminConsole(): void {
  const body = document.getElementById('adminPanelBody');
  if (!body) return;
  syncAdminNavHighlight();
  const tab = adminState.activeTab;

  const pageMeta: Record<AdminState['activeTab'], { title: string; sub: string }> = {
    vaccines: {
      title: `Vaccines (${adminState.vaccines.length})`,
      sub: 'Select a vaccine to view and manage its brands and schedules',
    },
    users: {
      title: `Users (${adminState.users.length})`,
      sub: 'Registered pet owners and vaccination records',
    },
    directory: {
      title: 'Directory',
      sub: 'Appointments, partner clinics, doctors, and campaigns',
    },
    settings: {
      title: 'Settings',
      sub: 'Branding, public pages, support inbox, and security',
    },
  };

  const meta = pageMeta[tab];
  body.innerHTML = `
    <div class="admin-page-hero-row">
      <div>
        <div class="admin-page-heading">${escHtml(meta.title)}</div>
        <div class="admin-page-sub">${escHtml(meta.sub)}</div>
      </div>
    </div>
    <div id="adminTabContent"></div>
  `;
  renderAdminConsoleBodyOnly();
}

function renderAdminConsoleBodyOnly(): void {
  const container = document.getElementById('adminTabContent');
  if (!container) return;

  if (adminState.activeTab === 'settings') {
    const adminName = adminState.admin?.name || 'Administrator';
    const adminEmail = adminState.admin?.email || '';
    const adminInitials = adminName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('') || 'A';
    const openTicketsCount = adminState.supportTickets.filter((t) => t.status !== 'resolved').length;

    container.innerHTML = `
      <div style="max-width:740px;">
        <div class="settings-owner-card">
          <div class="settings-owner-top">
            ${
              siteSettings.appLogo
                ? `<img src="${escHtml(siteSettings.appLogo)}" class="settings-owner-avatar" style="object-fit:contain;padding:6px;background:var(--white);" alt="${escHtml(siteSettings.appName)}">`
                : `<div class="settings-owner-avatar" style="background:var(--primary-gradient);color:var(--white);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:1.3rem;">${escHtml(adminInitials)}</div>`
            }
            <div class="settings-owner-identity">
              <div class="settings-owner-name">${escHtml(adminName)}</div>
              <div class="settings-owner-role">Administrator · ${escHtml(siteSettings.appName)}</div>
            </div>
            <button type="button" class="settings-owner-edit-btn" onclick="openAdminSettingModal('profile')" title="Edit Profile" aria-label="Edit Profile">
              <i class="fas fa-pen"></i>
            </button>
          </div>
          <div class="settings-owner-details">
            <div class="settings-owner-detail-row">
              <div class="settings-owner-detail-icon"><i class="fas fa-envelope"></i></div>
              <div style="min-width:0;flex:1;">
                <span class="settings-owner-detail-label">Admin Email</span>
                <span class="settings-owner-detail-val">${escHtml(adminEmail || 'Not provided')}</span>
              </div>
            </div>
            <div class="settings-owner-detail-row">
              <div class="settings-owner-detail-icon"><i class="fas fa-sliders-h"></i></div>
              <div style="min-width:0;flex:1;">
                <span class="settings-owner-detail-label">Public Registration &amp; Support</span>
                <span class="settings-owner-detail-val">${siteSettings.allowRegistration ? 'Open Sign Up' : 'Admin Only'} · ${openTicketsCount} open ticket${openTicketsCount === 1 ? '' : 's'}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="settings-actions-section-label">Branding &amp; Contact</div>
        <button type="button" class="settings-action-card" onclick="openAdminSettingModal('branding')">
          <div class="settings-action-icon primary"><i class="fas fa-sliders-h"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">App Name, Logo &amp; Registration</div>
            <div class="settings-action-desc">${escHtml(siteSettings.appName)} · ${escHtml(siteSettings.appSubtitle)}</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>
        <button type="button" class="settings-action-card" onclick="openAdminSettingModal('contact')">
          <div class="settings-action-icon info"><i class="fas fa-envelope"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">Contact &amp; Support Info</div>
            <div class="settings-action-desc">Email, WhatsApp, phone, Facebook link, and office address</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>

        <div class="settings-actions-section-label" style="margin-top:0.35rem;">Public Content &amp; Legal</div>
        <button type="button" class="settings-action-card" onclick="openAdminSettingModal('about')">
          <div class="settings-action-icon success"><i class="fas fa-info-circle"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">About Us</div>
            <div class="settings-action-desc">Mission statement and ${siteSettings.aboutFeatures.length} feature highlights</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>
        <button type="button" class="settings-action-card" onclick="openAdminSettingModal('privacy')">
          <div class="settings-action-icon info"><i class="fas fa-shield-alt"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">Privacy Policy</div>
            <div class="settings-action-desc">${siteSettings.privacySections.length} policy sections</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>
        <button type="button" class="settings-action-card" onclick="openAdminSettingModal('terms')">
          <div class="settings-action-icon secondary"><i class="fas fa-file-alt"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">Terms &amp; Conditions</div>
            <div class="settings-action-desc">${siteSettings.termsSections.length} legal sections</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>

        <div class="settings-actions-section-label" style="margin-top:0.35rem;">Support &amp; Security</div>
        <button type="button" class="settings-action-card" onclick="openAdminSettingModal('tickets')">
          <div class="settings-action-icon secondary"><i class="fas fa-inbox"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">User Support Tickets</div>
            <div class="settings-action-desc">${openTicketsCount} pending · ${adminState.supportTickets.length} total</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>
        <button type="button" class="settings-action-card" onclick="openAdminSettingModal('account')">
          <div class="settings-action-icon primary"><i class="fas fa-key"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">Admin Account &amp; Password</div>
            <div class="settings-action-desc">Update your admin console password</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>
        <button type="button" class="settings-action-card danger" onclick="openAdminLogoutModal()">
          <div class="settings-action-icon danger"><i class="fas fa-sign-out-alt"></i></div>
          <div class="settings-action-info">
            <div class="settings-action-title">Log Out</div>
            <div class="settings-action-desc">Sign out of Admin Console on this device</div>
          </div>
          <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>
      </div>
    `;
    return;
  }

  if (adminState.activeTab === 'vaccines') {

    const spFilter = (adminState.vacSpeciesFilter || 'all').toLowerCase();
    const speciesChipsHtml = ['All', ...VACCINE_SPECIES_OPTIONS]
      .map((sp) => {
        const key = sp.toLowerCase();
        const isActive = spFilter === key;
        const label = sp === 'All' ? 'All Species' : sp;
        return `<button type="button" class="admin-segmented-btn ${isActive ? 'active' : ''}" onclick="adminSetVacSpeciesFilter('${escHtml(key)}')">${escHtml(label)}</button>`;
      })
      .join('');

    container.innerHTML = `
      <div class="admin-toolbar">
        <div class="admin-search-box">
          <i class="fas fa-search search-ico"></i>
          <input type="text" id="adminVacSearchInput" class="admin-search-input" placeholder="Search vaccines or brands..." value="${escHtml(adminState.vacSearch)}" oninput="adminSetVacSearch(this.value)">
          <button type="button" id="adminVacSearchClear" class="admin-search-clear" style="display:${adminState.vacSearch ? 'inline-flex' : 'none'};" onclick="adminClearVacSearch()" aria-label="Clear search"><i class="fas fa-times"></i></button>
        </div>
        <button type="button" class="admin-action-btn primary" style="height:46px;padding:0 1.1rem;" onclick="openAdminVaccineModal(null)"><i class="fas fa-plus"></i> Add Vaccine</button>
      </div>
      <div class="admin-segmented">${speciesChipsHtml}</div>
      <div id="adminVacListWrap">${renderAdminVaccinesListHtml()}</div>
    `;
    return;
  }

  if (adminState.activeTab === 'users') {
    container.innerHTML = `
      <div class="admin-toolbar">
        <div class="admin-search-box">
          <i class="fas fa-search search-ico"></i>
          <input type="text" id="adminUserSearchInput" class="admin-search-input" placeholder="Search users by name, email, or phone..." value="${escHtml(adminState.userSearch)}" oninput="adminSetUserSearch(this.value)">
          <button type="button" id="adminUserSearchClear" class="admin-search-clear" style="display:${adminState.userSearch ? 'inline-flex' : 'none'};" onclick="adminClearUserSearch()" aria-label="Clear search"><i class="fas fa-times"></i></button>
        </div>
        <button type="button" class="admin-action-btn primary" style="height:46px;padding:0 1.1rem;" onclick="openAdminUserCreateModal()"><i class="fas fa-plus"></i> Add User</button>
      </div>
      <div class="admin-segmented">
        <button type="button" class="admin-segmented-btn ${adminState.userStatusFilter === 'all' ? 'active' : ''}" onclick="adminSetUserStatusFilter('all')">All (${adminState.users.length})</button>
        <button type="button" class="admin-segmented-btn ${adminState.userStatusFilter === 'active' ? 'active' : ''}" onclick="adminSetUserStatusFilter('active')">Active</button>
        <button type="button" class="admin-segmented-btn ${adminState.userStatusFilter === 'suspended' ? 'active' : ''}" onclick="adminSetUserStatusFilter('suspended')">Suspended</button>
      </div>
      <div id="adminUserListWrap">${renderAdminUsersListHtml()}</div>
    `;
    return;
  }

  // Directory & Operations tab
  const sub = adminState.dirSubTab;
  let subHtml = '';
  if (sub === 'appointments') {
    subHtml =
      adminState.appointments.length === 0
        ? `<div class="admin-card"><div class="empty-state" style="padding:2rem 1rem;"><i class="fas fa-calendar-check"></i><div class="empty-title">No appointments yet</div><div class="empty-desc">User bookings will appear here automatically.</div></div></div>`
        : `<div class="admin-list-group">${adminState.appointments
            .map(
              (a) => {
                const badgeCls =
                  a.status === 'accepted' || a.status === 'completed'
                    ? 'completed'
                    : a.status === 'cancelled'
                      ? 'overdue'
                      : 'scheduled';
                return `
              <div class="admin-list-row user-row">
                <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;flex:1;">
                  <div class="pet-category-icon history" style="width:44px;height:44px;border-radius:12px;background:var(--info-light);color:var(--info);"><i class="fas fa-calendar-check"></i></div>
                  <div class="admin-list-row-main">
                    <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                      <div class="admin-list-row-title">${escHtml(a.targetName)}</div>
                      <span class="history-status-badge ${badgeCls}">${escHtml(a.status)}</span>
                    </div>
                    <div class="admin-list-row-meta">
                      ${escHtml(a.ownerName)} (${escHtml(a.ownerEmail)}) · ${escHtml(a.appointmentDate)} · ${escHtml(a.targetType)}
                    </div>
                  </div>
                </div>
                <div class="admin-action-row">
                  <select class="inline-form-input" style="height:38px;padding:0 0.75rem;width:auto;font-size:0.82rem;" onchange="adminChangeAppointmentStatus('${escHtml(a.id)}', this.value)">
                    <option value="accepted" ${a.status === 'accepted' ? 'selected' : ''}>Accepted</option>
                    <option value="pending" ${a.status === 'pending' ? 'selected' : ''}>Pending</option>
                    <option value="completed" ${a.status === 'completed' ? 'selected' : ''}>Completed</option>
                    <option value="cancelled" ${a.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
                  </select>
                </div>
              </div>
            `;
              }
            )
            .join('')}</div>`;
  } else if (sub === 'clinics') {
    subHtml = `
      <div class="admin-toolbar">
        <div class="admin-search-box">
          <i class="fas fa-search search-ico"></i>
          <input type="text" id="adminDirSearchInput" class="admin-search-input" placeholder="Search clinics by name, location, or phone..." value="${escHtml(adminState.dirClinicSearch)}" oninput="adminSetDirSearch('clinics', this.value)">
          <button type="button" id="adminDirSearchClear" class="admin-search-clear" style="display:${adminState.dirClinicSearch ? 'inline-flex' : 'none'};" onclick="adminClearDirSearch('clinics')" aria-label="Clear search"><i class="fas fa-times"></i></button>
        </div>
        <button type="button" class="admin-action-btn primary" style="height:46px;padding:0 1.1rem;" onclick="openAdminClinicModal()"><i class="fas fa-plus"></i> Add Clinic</button>
      </div>
      <div id="adminDirListWrap">${renderAdminDirListHtml('clinics')}</div>
    `;
  } else if (sub === 'doctors') {
    subHtml = `
      <div class="admin-toolbar">
        <div class="admin-search-box">
          <i class="fas fa-search search-ico"></i>
          <input type="text" id="adminDirSearchInput" class="admin-search-input" placeholder="Search doctors by name, specialty, or clinic..." value="${escHtml(adminState.dirDoctorSearch)}" oninput="adminSetDirSearch('doctors', this.value)">
          <button type="button" id="adminDirSearchClear" class="admin-search-clear" style="display:${adminState.dirDoctorSearch ? 'inline-flex' : 'none'};" onclick="adminClearDirSearch('doctors')" aria-label="Clear search"><i class="fas fa-times"></i></button>
        </div>
        <button type="button" class="admin-action-btn primary" style="height:46px;padding:0 1.1rem;" onclick="openAdminDoctorModal()"><i class="fas fa-plus"></i> Add Doctor</button>
      </div>
      <div id="adminDirListWrap">${renderAdminDirListHtml('doctors')}</div>
    `;
  } else {
    subHtml = `
      <div class="admin-toolbar">
        <div class="admin-search-box">
          <i class="fas fa-search search-ico"></i>
          <input type="text" id="adminDirSearchInput" class="admin-search-input" placeholder="Search campaigns by title, organizer, or location..." value="${escHtml(adminState.dirCampaignSearch)}" oninput="adminSetDirSearch('campaigns', this.value)">
          <button type="button" id="adminDirSearchClear" class="admin-search-clear" style="display:${adminState.dirCampaignSearch ? 'inline-flex' : 'none'};" onclick="adminClearDirSearch('campaigns')" aria-label="Clear search"><i class="fas fa-times"></i></button>
        </div>
        <button type="button" class="admin-action-btn primary" style="height:46px;padding:0 1.1rem;" onclick="openAdminCampaignModal()"><i class="fas fa-plus"></i> Add Campaign</button>
      </div>
      <div id="adminDirListWrap">${renderAdminDirListHtml('campaigns')}</div>
    `;
  }

  container.innerHTML = `
    <div class="admin-subtabs">
      <button type="button" class="admin-subtab-btn ${sub === 'appointments' ? 'active' : ''}" onclick="adminSwitchDirTab('appointments')"><i class="fas fa-calendar-check"></i> Appointments (${adminState.appointments.length})</button>
      <button type="button" class="admin-subtab-btn ${sub === 'clinics' ? 'active' : ''}" onclick="adminSwitchDirTab('clinics')"><i class="fas fa-hospital"></i> Clinics (${adminState.clinics.length})</button>
      <button type="button" class="admin-subtab-btn ${sub === 'doctors' ? 'active' : ''}" onclick="adminSwitchDirTab('doctors')"><i class="fas fa-user-md"></i> Doctors (${adminState.doctors.length})</button>
      <button type="button" class="admin-subtab-btn ${sub === 'campaigns' ? 'active' : ''}" onclick="adminSwitchDirTab('campaigns')"><i class="fas fa-bullhorn"></i> Campaigns (${adminState.campaigns.length})</button>
    </div>
    ${subHtml}
  `;
}

// ---- Admin Modals: Vaccines & Manufacturers ----
let admModalDoseIntervals: number[] = [];

function getVaccineDoseIntervalsClient(v: {
  totalDoses?: number;
  intervalDays?: number;
  doseIntervals?: number[];
}): number[] {
  const total = Math.max(1, Math.round(Number(v.totalDoses ?? 1)));
  const needed = Math.max(0, total - 1);
  if (needed === 0) return [];
  const fallback = Math.max(0, Math.round(Number(v.intervalDays ?? 0)));
  const raw = Array.isArray(v.doseIntervals) ? v.doseIntervals : [];
  const out: number[] = [];
  for (let i = 0; i < needed; i++) {
    const val = i < raw.length ? Number(raw[i]) : (i === 0 ? fallback : out[i - 1] ?? fallback);
    out.push(Number.isFinite(val) && val >= 0 ? Math.round(val) : fallback);
  }
  return out;
}

function formatIntervalDuration(days: number): string {
  const d = Math.max(0, Math.round(days));
  if (d === 0) return 'Same day (0d)';
  if (d % 365 === 0) {
    const yrs = d / 365;
    return `${yrs} ${yrs === 1 ? 'year' : 'years'} (${d}d)`;
  }
  if (d % 30 === 0) {
    const mos = d / 30;
    return `${mos} ${mos === 1 ? 'month' : 'months'} (${d}d)`;
  }
  return `${d} ${d === 1 ? 'day' : 'days'}`;
}

function formatIntervalCompact(days: number): string {
  const d = Math.max(0, Math.round(days));
  if (d === 0) return '0d';
  if (d % 365 === 0) return `${d / 365}yr (${d}d)`;
  if (d % 30 === 0) return `${d / 30}mo (${d}d)`;
  return `${d}d`;
}

function formatDoseScheduleSummary(v: {
  totalDoses?: number;
  intervalDays?: number;
  doseIntervals?: number[];
}): string {
  const gaps = getVaccineDoseIntervalsClient(v);
  if (gaps.length === 0) return 'Single dose';
  return gaps.map((g, i) => `D${i + 1}\u2192D${i + 2}: ${formatIntervalCompact(g)}`).join(' \u00b7 ');
}

function formatValidityLabel(vp?: string | null): string {
  if (vp === '6mo') return '6 Months';
  if (vp === '3yr') return '3 Years';
  if (vp === '1yr') return '1 Year';
  return String(vp || '1 Year');
}

function getVaccineEffectiveMinAgeDays(vaccine: Pick<Vaccine, 'id' | 'minAgeDays'>): number {
  const mfgs = vaccineManufacturers[vaccine.id] || [];
  if (mfgs.length > 0) {
    return Math.min(...mfgs.map((m) => Number(m.minAgeDays ?? vaccine.minAgeDays ?? 0)));
  }
  return Number(vaccine.minAgeDays ?? 0);
}

function getBrandScheduleSpec(
  vaccine?: Vaccine | null,
  manufacturer?: Partial<VaccineManufacturer> | null
): {
  id?: string;
  minAgeDays: number;
  totalDoses: number;
  validityPeriod: string;
  intervalDays: number;
  doseIntervals: number[];
} {
  let matched: VaccineManufacturer | undefined;
  const mfgs = vaccine?.id ? vaccineManufacturers[vaccine.id] || [] : [];
  if (manufacturer?.id) {
    matched = mfgs.find((m) => m.id === manufacturer.id);
  }
  if (!matched && manufacturer?.name && mfgs.length > 0) {
    const brandInfo = resolveVaccineBrandInfo(vaccine?.id, manufacturer.name, manufacturer);
    matched = mfgs.find(
      (m) =>
        m.name.toLowerCase() === brandInfo.company.toLowerCase() &&
        (!brandInfo.tradeName || (m.tradeName || '').toLowerCase() === brandInfo.tradeName.toLowerCase())
    ) || mfgs.find((m) => m.name.toLowerCase() === brandInfo.company.toLowerCase());
  }
  const source: Partial<VaccineManufacturer & Vaccine> = {
    ...(vaccine || {}),
    ...(matched || {}),
    ...(manufacturer && manufacturer.totalDoses !== undefined ? manufacturer : {}),
  };
  const totalDoses = Math.max(1, Math.round(Number(source.totalDoses ?? vaccine?.totalDoses ?? 1)));
  const minAgeDays = Math.max(0, Math.round(Number(source.minAgeDays ?? vaccine?.minAgeDays ?? 0)));
  const validityPeriod = String(source.validityPeriod || vaccine?.validityPeriod || '1yr');
  const doseIntervals = getVaccineDoseIntervalsClient({
    totalDoses,
    intervalDays: source.intervalDays ?? vaccine?.intervalDays ?? 0,
    doseIntervals: source.doseIntervals ?? vaccine?.doseIntervals,
  });
  return {
    id: matched?.id || manufacturer?.id,
    minAgeDays,
    totalDoses,
    validityPeriod,
    intervalDays: doseIntervals[0] ?? Number(source.intervalDays ?? 0),
    doseIntervals,
  };
}

function daysToBestUnit(days: number): { value: number; unit: 'days' | 'weeks' | 'months' | 'years' } {
  const d = Math.max(0, Math.round(days));
  if (d > 0 && d % 365 === 0) return { value: d / 365, unit: 'years' };
  if (d > 0 && d % 30 === 0) return { value: d / 30, unit: 'months' };
  return { value: d, unit: 'days' };
}

function unitMultiplier(unit: string): number {
  if (unit === 'years') return 365;
  if (unit === 'months') return 30;
  if (unit === 'weeks') return 7;
  return 1;
}

function renderAdminDoseIntervalsSection(totalDoses: number): string {
  const cleanTotal = Math.max(1, Math.min(10, Math.round(totalDoses || 1)));
  const needed = cleanTotal - 1;
  if (needed <= 0) {
    return `
      <div class="admin-dose-schedule-box">
        <div style="font-size:0.82rem;font-weight:700;color:var(--gray-600);">
          <i class="fas fa-info-circle" style="color:var(--primary);margin-right:0.35rem;"></i>
          Single-dose vaccine. Increase <strong>Total Doses</strong> to 2 or more to configure custom intervals between each dose.
        </div>
      </div>
    `;
  }

  const rowsHtml = Array.from({ length: needed }, (_, idx) => {
    const days = Math.max(0, Math.round(admModalDoseIntervals[idx] ?? 21));
    const best = daysToBestUnit(days);
    const isFinalBooster = idx === needed - 1;
    return `
      <div class="admin-dose-row">
        <div class="admin-dose-row-head">
          <div style="font-weight:800;font-size:0.84rem;color:var(--dark);">
            Dose ${idx + 1} &rarr; Dose ${idx + 2}
            ${isFinalBooster ? `<span class="admin-badge neutral" style="margin-left:0.35rem;">Booster / Final</span>` : ''}
          </div>
          <span class="admin-dose-preview" id="admDoseDaysPreview_${idx}">= ${escHtml(formatIntervalDuration(days))}</span>
        </div>
        <div class="admin-dose-inputs">
          <input type="number" min="0" step="any" class="inline-form-input" style="height:40px;" id="admDoseVal_${idx}" value="${best.value}" oninput="onAdminDoseIntervalInput(${idx})">
          <select class="inline-form-input" style="height:40px;padding:0 0.55rem;" id="admDoseUnit_${idx}" onchange="onAdminDoseIntervalInput(${idx})">
            <option value="days" ${best.unit === 'days' ? 'selected' : ''}>Days</option>
            <option value="weeks" ${best.unit === 'weeks' ? 'selected' : ''}>Weeks</option>
            <option value="months" ${best.unit === 'months' ? 'selected' : ''}>Months</option>
            <option value="years" ${best.unit === 'years' ? 'selected' : ''}>Years</option>
          </select>
        </div>
        <div class="admin-dose-preset-row">
          <span style="font-size:0.7rem;font-weight:700;color:var(--gray-400);">Quick set:</span>
          <button type="button" class="admin-dose-preset-btn" onclick="setAdminDoseIntervalPreset(${idx}, 21)">21d</button>
          <button type="button" class="admin-dose-preset-btn" onclick="setAdminDoseIntervalPreset(${idx}, 30)">1mo (30d)</button>
          <button type="button" class="admin-dose-preset-btn" onclick="setAdminDoseIntervalPreset(${idx}, 90)">3mo (90d)</button>
          <button type="button" class="admin-dose-preset-btn" onclick="setAdminDoseIntervalPreset(${idx}, 180)">6mo (180d)</button>
          <button type="button" class="admin-dose-preset-btn" onclick="setAdminDoseIntervalPreset(${idx}, 365)">1yr (365d)</button>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="admin-dose-schedule-box">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
        <div style="font-weight:800;font-size:0.84rem;color:var(--dark);">
          <i class="fas fa-calendar-alt" style="color:var(--primary);margin-right:0.35rem;"></i>
          Per-Dose Interval Schedule (${needed} ${needed === 1 ? 'gap' : 'gaps'})
        </div>
        <span style="font-size:0.72rem;color:var(--gray-500);font-weight:600;">Each dose can have its own interval</span>
      </div>
      ${rowsHtml}
    </div>
  `;
}

function onAdminVacTotalDosesChange(rawValue: string): void {
  const parsed = Number(rawValue);
  const cleanTotal = Number.isFinite(parsed) ? Math.max(1, Math.min(10, Math.round(parsed))) : 1;
  const needed = cleanTotal - 1;
  const nextIntervals: number[] = [];
  for (let i = 0; i < needed; i++) {
    if (i < admModalDoseIntervals.length) {
      nextIntervals.push(admModalDoseIntervals[i]);
    } else {
      nextIntervals.push(nextIntervals[nextIntervals.length - 1] ?? 21);
    }
  }
  admModalDoseIntervals = nextIntervals;
  const sec = document.getElementById('admDoseIntervalsSection');
  if (sec) sec.innerHTML = renderAdminDoseIntervalsSection(cleanTotal);
}

function onAdminDoseIntervalInput(idx: number): void {
  const valEl = document.getElementById(`admDoseVal_${idx}`) as HTMLInputElement | null;
  const unitEl = document.getElementById(`admDoseUnit_${idx}`) as HTMLSelectElement | null;
  const previewEl = document.getElementById(`admDoseDaysPreview_${idx}`);
  const val = Number(valEl?.value ?? 0);
  const mult = unitMultiplier(unitEl?.value || 'days');
  const days = Number.isFinite(val) && val >= 0 ? Math.round(val * mult) : 0;
  admModalDoseIntervals[idx] = days;
  if (previewEl) previewEl.textContent = `= ${formatIntervalDuration(days)}`;
}

function setAdminDoseIntervalPreset(idx: number, days: number): void {
  const cleanDays = Math.max(0, Math.round(days));
  admModalDoseIntervals[idx] = cleanDays;
  const best = daysToBestUnit(cleanDays);
  const valEl = document.getElementById(`admDoseVal_${idx}`) as HTMLInputElement | null;
  const unitEl = document.getElementById(`admDoseUnit_${idx}`) as HTMLSelectElement | null;
  const previewEl = document.getElementById(`admDoseDaysPreview_${idx}`);
  if (valEl) valEl.value = String(best.value);
  if (unitEl) unitEl.value = best.unit;
  if (previewEl) previewEl.textContent = `= ${formatIntervalDuration(cleanDays)}`;
}

function syncAdminVacSpeciesPickerUI(): void {
  const allCb = document.getElementById('admVacSpeciesAll') as HTMLInputElement | null;
  if (allCb) {
    allCb.closest('.admin-species-check')?.classList.toggle('checked', allCb.checked);
  }
  document.querySelectorAll<HTMLInputElement>('input[name="admVacSpecies"]').forEach((cb) => {
    cb.closest('.admin-species-check')?.classList.toggle('checked', cb.checked);
  });
}

function onAdminVacSpeciesAllToggle(checked: boolean): void {
  if (checked) {
    document.querySelectorAll<HTMLInputElement>('input[name="admVacSpecies"]').forEach((cb) => {
      cb.checked = false;
    });
  }
  syncAdminVacSpeciesPickerUI();
}

function onAdminVacSpeciesItemToggle(): void {
  const anySpecific = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="admVacSpecies"]')).some(
    (cb) => cb.checked
  );
  const allCb = document.getElementById('admVacSpeciesAll') as HTMLInputElement | null;
  if (anySpecific && allCb) {
    allCb.checked = false;
  }
  syncAdminVacSpeciesPickerUI();
}

function openAdminVaccineDetailModal(vaccineId: string): void {
  const vac = adminState.vaccines.find((v) => v.id === vaccineId);
  if (!vac) return;
  const speciesText = formatVaccineSpeciesLabel(vac.targetSpecies);
  const brandsHtml =
    vac.manufacturers.length === 0
      ? `
        <div class="admin-card">
          <div class="empty-state" style="padding:2rem 1rem;">
            <i class="fas fa-industry"></i>
            <div class="empty-title">No brands added yet</div>
            <div class="empty-desc" style="margin-bottom:1rem;">Add a manufacturer brand with age, dose intervals, pricing, and validity.</div>
            <button type="button" class="admin-action-btn primary" onclick="openAdminMfgModal('${escHtml(vac.id)}', null, true)"><i class="fas fa-plus"></i> Add Brand</button>
          </div>
        </div>
      `
      : `<div class="admin-list-group">${vac.manufacturers
          .map((m) => {
            const displayBrand = m.tradeName || m.name;
            const brandSub = [m.tradeName ? m.name : '', m.code].filter(Boolean).join(' · ');
            return `
              <div class="admin-list-row clickable" onclick="openAdminBrandDetailModal('${escHtml(vac.id)}', '${escHtml(m.id)}')">
                <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;flex:1;">
                  ${renderCompanyLogoVisual(displayBrand, m.brandPhoto || m.logo, 'tile', false)}
                  <div class="admin-list-row-main">
                    <div class="admin-list-row-title">${escHtml(displayBrand)}</div>
                    ${brandSub ? `<div class="admin-list-row-meta">${escHtml(brandSub)}</div>` : ''}
                  </div>
                </div>
                <div class="admin-list-row-actions">
                  <span class="admin-row-arrow"><i class="fas fa-chevron-right"></i></span>
                </div>
              </div>
            `;
          })
          .join('')}</div>`;

  openAdminModal(
    vac.name,
    `
      <div class="admin-card" style="display:flex;align-items:center;gap:0.95rem;">
        <div class="modal-vaccine-icon vaccine-default"><i class="fas fa-syringe"></i></div>
        <div style="min-width:0;flex:1;">
          <div style="font-size:1.1rem;font-weight:800;color:var(--dark);line-height:1.25;">${escHtml(vac.name)}</div>
          <div style="font-size:0.82rem;color:var(--gray-500);font-weight:600;margin-top:0.2rem;">
            Target species: <strong style="color:var(--dark);">${escHtml(speciesText)}</strong>
            &middot; ${vac.manufacturers.length} brand${vac.manufacturers.length === 1 ? '' : 's'}
            &middot; ${vac.usageCount} pet record${vac.usageCount === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      <div class="admin-action-row" style="margin-bottom:1rem;">
        <button type="button" class="admin-action-btn" onclick="openAdminVaccineModal('${escHtml(vac.id)}', true)"><i class="fas fa-pen"></i> Edit</button>
        <button type="button" class="admin-action-btn danger" onclick="confirmDeleteAdminVaccine('${escHtml(vac.id)}', '${escHtml(vac.name)}', true)"><i class="fas fa-trash"></i> Delete</button>
        <button type="button" class="admin-action-btn primary" onclick="openAdminMfgModal('${escHtml(vac.id)}', null, true)" style="margin-left:auto;"><i class="fas fa-plus"></i> Add Brand</button>
      </div>

      <div class="admin-section-label">Brands (${vac.manufacturers.length})</div>
      ${brandsHtml}
    `
  );
}

function openAdminBrandDetailModal(vaccineId: string, mfgId: string): void {
  const vac = adminState.vaccines.find((v) => v.id === vaccineId);
  const m = vac?.manufacturers.find((item) => item.id === mfgId);
  if (!vac || !m) return;
  const gaps = getVaccineDoseIntervalsClient(m);
  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const totalDoses = Math.max(1, Number(m.totalDoses ?? 1));
  let scheduleHtml = '';
  for (let i = 1; i <= totalDoses; i++) {
    const isBooster = i === totalDoses && totalDoses > 1;
    const doseTitle = isBooster ? 'Booster Dose' : `${ordinalLabels[i] || `${i}th`} Dose`;
    const prevOrdinal = ordinalLabels[i - 1] || `${i - 1}th`;
    const gap = i > 1 ? gaps[i - 2] ?? m.intervalDays ?? 0 : 0;
    const desc =
      i === 1
        ? 'Initial Dose'
        : isBooster
          ? `Booster · ${formatIntervalDuration(gap)} after ${prevOrdinal} dose`
          : `${formatIntervalDuration(gap)} after ${prevOrdinal} dose`;
    const toneClass = i === 1 ? 'completed' : 'upcoming';
    scheduleHtml += `
      <div class="modal-dose-item">
        <div class="modal-dose-num ${toneClass}">${i}</div>
        <div class="modal-dose-info">
          <div class="modal-dose-date">${escHtml(doseTitle)}</div>
          <div class="modal-dose-sub">${escHtml(desc)}</div>
        </div>
        <div class="dose-actions">
          <span class="modal-dose-status ${toneClass}">${i === 1 ? 'Initial' : `Dose ${i}`}</span>
        </div>
      </div>
    `;
  }

  openAdminModal(
    m.tradeName || m.name,
    `
      <div class="modal-vaccine-header" style="margin-top:0.15rem;">
        ${renderVaccineHeaderVisual(vac.id, vac.name, m.brandPhoto, m.tradeName || m.name)}
        <div style="min-width:0;flex:1;">
          <div class="modal-vaccine-title">${escHtml(m.tradeName || m.name)}</div>
          <div class="modal-vaccine-manufacturer mfg-brand-row"><span class="mfg-company-pair">${renderCompanyLogoVisual(m.name, m.logo, 'inline', true)}<span>${escHtml(m.name)}</span></span><span style="color:var(--gray-400);">&middot;</span><span>${escHtml(vac.name)}</span></div>
        </div>
      </div>

      <div class="modal-status-banner eligible">
        <div class="banner-left"><i class="fas fa-paw"></i><span>Species: ${escHtml(formatVaccineSpeciesLabel(vac.targetSpecies))}</span></div>
        <span class="banner-right active">${totalDoses} Dose${totalDoses > 1 ? 's' : ''}</span>
      </div>

      <div class="pet-profile-card" style="padding:0.95rem 1.05rem;margin-bottom:1rem;border-radius:16px;">
        <div class="pet-profile-specs" style="padding:0;">
          <div class="pet-profile-spec">
            <div class="pet-profile-spec-label"><i class="fas fa-barcode"></i> Product Code</div>
            <div class="pet-profile-spec-val">${escHtml(m.code)}</div>
          </div>
          <div class="pet-profile-spec">
            <div class="pet-profile-spec-label"><i class="fas fa-tag"></i> Price Range</div>
            <div class="pet-profile-spec-val admin-tabular">&#2547;${m.minPrice} – &#2547;${m.maxPrice}</div>
          </div>
          <div class="pet-profile-spec">
            <div class="pet-profile-spec-label"><i class="fas fa-birthday-cake"></i> Minimum Age</div>
            <div class="pet-profile-spec-val">${escHtml(formatAge(m.minAgeDays ?? 0))} (${m.minAgeDays ?? 0}d)</div>
          </div>
          <div class="pet-profile-spec">
            <div class="pet-profile-spec-label"><i class="fas fa-shield-alt"></i> Validity</div>
            <div class="pet-profile-spec-val">${escHtml(formatValidityLabel(m.validityPeriod))}</div>
          </div>
        </div>
      </div>

      <div class="admin-section-label">Dosing Schedule</div>
      <div class="modal-dose-list" style="margin-bottom:1.15rem;">
        ${scheduleHtml}
      </div>

      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="confirmDeleteAdminMfg('${escHtml(m.id)}', '${escHtml(m.tradeName ? `${m.tradeName} (${m.name})` : m.name)}', '${escHtml(vac.id)}')" style="flex:1;color:var(--danger);border-color:#FECACA;background:var(--danger-light);"><i class="fas fa-trash-alt" style="margin-right:0.35rem;"></i>Delete</button>
        <button type="button" class="btn-primary-full" onclick="openAdminMfgModal('${escHtml(vac.id)}', '${escHtml(m.id)}', true)" style="flex:1.3;"><i class="fas fa-pen" style="margin-right:0.35rem;"></i>Edit Brand</button>
      </div>
    `,
    { onBackJs: `openAdminVaccineDetailModal('${escHtml(vac.id)}')` }
  );
}

function openAdminVaccineModal(vaccineId: string | null, returnToDetail = false): void {
  const existing = vaccineId ? adminState.vaccines.find((v) => v.id === vaccineId) : null;
  const currentSpecies = existing ? normalizeVaccineTargetSpecies(existing.targetSpecies) : ['All'];
  const isAll = currentSpecies.includes('All');

  const speciesCheckboxesHtml = VACCINE_SPECIES_OPTIONS.map((sp) => {
    const isChecked = !isAll && currentSpecies.includes(sp);
    return `
      <label class="admin-species-check ${isChecked ? 'checked' : ''}">
        <input type="checkbox" name="admVacSpecies" value="${escHtml(sp)}" ${isChecked ? 'checked' : ''} onchange="onAdminVacSpeciesItemToggle()">
        <span>${escHtml(sp)}</span>
      </label>
    `;
  }).join('');

  const backOrCancelJs =
    returnToDetail && vaccineId ? `openAdminVaccineDetailModal('${escHtml(vaccineId)}')` : 'closeAdminModal()';

  openAdminModal(
    existing ? 'Edit Vaccine' : 'Add New Vaccine',
    `
      <div class="inline-form-group">
        <label class="inline-form-label">Vaccine Name *</label>
        <input type="text" class="inline-form-input" id="admVacName" value="${escHtml(existing?.name || '')}" placeholder="e.g., FVRCP Feline Vaccine">
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Target Pet Species *</label>
        <div class="admin-species-picker">
          <label class="admin-species-check ${isAll ? 'checked' : ''}">
            <input type="checkbox" id="admVacSpeciesAll" ${isAll ? 'checked' : ''} onchange="onAdminVacSpeciesAllToggle(this.checked)">
            <span>All Species</span>
          </label>
          ${speciesCheckboxesHtml}
        </div>
        <div style="font-size:0.74rem;color:var(--gray-500);font-weight:600;margin-top:0.35rem;">
          Select one species, multiple species (e.g., Cat + Dog), or All Species.
        </div>
      </div>
      <p style="font-size:0.78rem;color:var(--gray-500);font-weight:600;margin-top:-0.15rem;margin-bottom:0.85rem;">
        Minimum age, total doses, protection validity, and dose intervals are configured individually inside each manufacturer brand.
      </p>
      <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
        <button type="button" class="btn-secondary-full" onclick="${backOrCancelJs}" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveAdminVaccine('${escHtml(vaccineId || '')}', ${returnToDetail ? 'true' : 'false'})" style="flex:1;">${existing ? 'Update Vaccine' : 'Create Vaccine'}</button>
      </div>
    `,
    { onBackJs: backOrCancelJs }
  );
}

async function saveAdminVaccine(vaccineId: string, returnToDetail = false): Promise<void> {
  const saveBtn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(saveBtn, async () => {
      const name = ((document.getElementById('admVacName') as HTMLInputElement | null)?.value || '').trim();
      if (!name) {
        showToast('Please enter a valid vaccine name', 'error');
        return;
      }

      const allChecked = Boolean((document.getElementById('admVacSpeciesAll') as HTMLInputElement | null)?.checked);
      const selectedSpecific = Array.from(
        document.querySelectorAll<HTMLInputElement>('input[name="admVacSpecies"]:checked')
      ).map((cb) => cb.value);

      if (!allChecked && selectedSpecific.length === 0) {
        showToast('Please select at least one target species or All Species', 'error');
        return;
      }
      const targetSpecies = allChecked ? ['All'] : selectedSpecific;

      let targetOpenId: string | null = null;
      if (vaccineId) {
        await adminApiJson(`/api/admin/vaccines/${encodeURIComponent(vaccineId)}`, {
          method: 'PUT',
          body: JSON.stringify({ name, targetSpecies }),
        });
        if (returnToDetail) targetOpenId = vaccineId;
        showToast('Vaccine updated!', 'success');
      } else {
        const res = await adminApiJson<{ vaccine?: { id: string } }>('/api/admin/vaccines', {
          method: 'POST',
          body: JSON.stringify({ name, targetSpecies }),
        });
        if (res.vaccine?.id) {
          targetOpenId = res.vaccine.id;
        }
        showToast('Vaccine added to catalog!', 'success');
      }
      clearClientCache();
      await Promise.all([refreshAdminConsole(), refreshBootstrap()]);
      if (targetOpenId) {
        openAdminVaccineDetailModal(targetOpenId);
      } else {
        closeAdminModal();
      }
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function confirmDeleteAdminVaccine(vaccineId: string, name: string, returnToDetail = false): void {
  const cancelJs = returnToDetail ? `openAdminVaccineDetailModal('${escHtml(vaccineId)}')` : 'closeAdminModal()';
  openAdminModal(
    'Delete Vaccine',
    `
      <div style="text-align:center;">
        <div class="delete-modal-icon"><i class="fas fa-trash-alt"></i></div>
        <div class="delete-modal-title">Delete Vaccine?</div>
        <div class="delete-modal-text" style="margin-bottom:1rem;">Are you sure you want to delete <strong>${escHtml(name)}</strong> and all its manufacturer brands?</div>
        <div class="delete-warning-card" style="margin-bottom:1.2rem;">
          <div class="delete-warning-icon"><i class="fas fa-exclamation-triangle"></i></div>
          <div>
            <div class="delete-warning-title">Permanent Action</div>
            <p class="delete-warning-text">Vaccines linked to existing pet immunization records cannot be removed.</p>
          </div>
        </div>
      </div>
      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="${cancelJs}" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="executeDeleteAdminVaccine('${escHtml(vaccineId)}')" style="flex:1.2;background:var(--danger);box-shadow:0 4px 15px rgba(239,68,68,0.3);">Delete Vaccine</button>
      </div>
    `,
    { compact: true, hideHeader: true, onBackJs: cancelJs }
  );
}

async function executeDeleteAdminVaccine(vaccineId: string): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      await adminApiJson(`/api/admin/vaccines/${encodeURIComponent(vaccineId)}`, { method: 'DELETE' });
      clearClientCache();
      closeAdminModal();
      await refreshAdminConsole();
      showToast('Vaccine deleted', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function updateAdminMfgLogoPreview(): void {
  const previewWrap = document.getElementById('admMfgLogoPreview');
  const valInput = document.getElementById('admMfgLogo') as HTMLInputElement | null;
  if (!previewWrap || !valInput) return;
  const imgUrl = valInput.value.trim();
  if (imgUrl) {
    previewWrap.innerHTML = `<img src="${escHtml(imgUrl)}" alt="Company logo preview" style="width:100%;height:100%;object-fit:contain;background:var(--white);padding:4px;border-radius:12px;">`;
  } else {
    previewWrap.innerHTML = `<i class="fas fa-building" style="font-size:1.25rem;color:var(--primary);"></i>`;
  }
}

function updateAdminMfgPhotoPreview(): void {
  const previewWrap = document.getElementById('admMfgPhotoPreview');
  const valInput = document.getElementById('admMfgPhoto') as HTMLInputElement | null;
  if (!previewWrap || !valInput) return;
  const imgUrl = valInput.value.trim();
  if (imgUrl) {
    previewWrap.innerHTML = `<img src="${escHtml(imgUrl)}" alt="Brand vaccine photo preview" style="width:100%;height:100%;object-fit:cover;background:var(--white);border-radius:12px;">`;
  } else {
    previewWrap.innerHTML = `<i class="fas fa-image" style="font-size:1.25rem;color:var(--primary);"></i>`;
  }
}

function readAndCompressAdminMfgImage(
  input: HTMLInputElement,
  targetInputId: string,
  onPreviewUpdate: () => void,
  label: string
): void {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please select a valid image file', 'error');
    input.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 360;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/png');
        const valInput = document.getElementById(targetInputId) as HTMLInputElement | null;
        if (valInput) valInput.value = compressed;
        onPreviewUpdate();
        input.value = '';
      }
    };
    img.onerror = () => {
      input.value = '';
      showToast(`Could not read the selected ${label}`, 'error');
    };
    img.src = String(reader.result || '');
  };
  reader.onerror = () => {
    input.value = '';
    showToast(`Could not read the selected ${label}`, 'error');
  };
  reader.readAsDataURL(file);
}

function handleAdminMfgLogoUpload(input: HTMLInputElement): void {
  readAndCompressAdminMfgImage(input, 'admMfgLogo', updateAdminMfgLogoPreview, 'company logo image');
}

function clearAdminMfgLogo(): void {
  const valInput = document.getElementById('admMfgLogo') as HTMLInputElement | null;
  const fileInput = document.getElementById('admMfgLogoFile') as HTMLInputElement | null;
  if (valInput) valInput.value = '';
  if (fileInput) fileInput.value = '';
  updateAdminMfgLogoPreview();
}

function handleAdminMfgPhotoUpload(input: HTMLInputElement): void {
  readAndCompressAdminMfgImage(input, 'admMfgPhoto', updateAdminMfgPhotoPreview, 'brand photo image');
}

function clearAdminMfgPhoto(): void {
  const valInput = document.getElementById('admMfgPhoto') as HTMLInputElement | null;
  const fileInput = document.getElementById('admMfgPhotoFile') as HTMLInputElement | null;
  if (valInput) valInput.value = '';
  if (fileInput) fileInput.value = '';
  updateAdminMfgPhotoPreview();
}

function openAdminMfgModal(vaccineId: string, mfgId: string | null, returnToDetail = true): void {
  const vac = adminState.vaccines.find((v) => v.id === vaccineId);
  const existing = mfgId && vac ? vac.manufacturers.find((m) => m.id === mfgId) : null;
  const existingLogo = existing?.logo || '';
  const existingBrandPhoto = existing?.brandPhoto || '';
  const initialDoses = existing?.totalDoses ?? 1;
  admModalDoseIntervals = existing ? getVaccineDoseIntervalsClient(existing) : [];
  const cancelOrBackJs = mfgId
    ? `openAdminBrandDetailModal('${escHtml(vaccineId)}', '${escHtml(mfgId)}')`
    : returnToDetail
      ? `openAdminVaccineDetailModal('${escHtml(vaccineId)}')`
      : 'closeAdminModal()';
  openAdminModal(
    existing ? 'Edit Vaccine Brand' : `Add Brand for ${vac?.name || 'Vaccine'}`,
    `
      <div class="inline-form-group">
        <label class="inline-form-label">Company / Manufacturer Logo (Optional)</label>
        <div class="pet-avatar-upload-card">
          <div id="admMfgLogoPreview" style="width:60px;height:60px;border-radius:14px;background:var(--primary-light);display:flex;align-items:center;justify-content:center;flex-shrink:0;border:2px solid var(--white);box-shadow:var(--shadow-sm);overflow:hidden;">
            ${
              existingLogo
                ? `<img src="${escHtml(existingLogo)}" alt="Company logo preview" style="width:100%;height:100%;object-fit:contain;background:var(--white);padding:4px;">`
                : `<i class="fas fa-building" style="font-size:1.25rem;color:var(--primary);"></i>`
            }
          </div>
          <div class="pet-avatar-upload-actions">
            <input type="hidden" id="admMfgLogo" value="${escHtml(existingLogo)}">
            <input type="file" id="admMfgLogoFile" accept="image/*" style="display:none;" onchange="handleAdminMfgLogoUpload(this)">
            <div class="pet-avatar-btn-row">
              <label for="admMfgLogoFile" class="pet-upload-btn" style="cursor:pointer;"><i class="fas fa-camera"></i> Upload Logo</label>
              <button type="button" class="pet-reset-btn" onclick="clearAdminMfgLogo()"><i class="fas fa-times"></i> Remove</button>
            </div>
            <div style="font-size:0.75rem;color:var(--gray-500);font-weight:500;">Shown beside the company name in vaccine details.</div>
          </div>
        </div>
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Brand / Vaccine Photo (Optional)</label>
        <div class="pet-avatar-upload-card">
          <div id="admMfgPhotoPreview" style="width:60px;height:60px;border-radius:14px;background:var(--primary-light);display:flex;align-items:center;justify-content:center;flex-shrink:0;border:2px solid var(--white);box-shadow:var(--shadow-sm);overflow:hidden;">
            ${
              existingBrandPhoto
                ? `<img src="${escHtml(existingBrandPhoto)}" alt="Brand vaccine photo preview" style="width:100%;height:100%;object-fit:cover;background:var(--white);">`
                : `<i class="fas fa-image" style="font-size:1.25rem;color:var(--primary);"></i>`
            }
          </div>
          <div class="pet-avatar-upload-actions">
            <input type="hidden" id="admMfgPhoto" value="${escHtml(existingBrandPhoto)}">
            <input type="file" id="admMfgPhotoFile" accept="image/*" style="display:none;" onchange="handleAdminMfgPhotoUpload(this)">
            <div class="pet-avatar-btn-row">
              <label for="admMfgPhotoFile" class="pet-upload-btn" style="cursor:pointer;"><i class="fas fa-camera"></i> Upload Photo</label>
              <button type="button" class="pet-reset-btn" onclick="clearAdminMfgPhoto()"><i class="fas fa-times"></i> Remove</button>
            </div>
            <div style="font-size:0.75rem;color:var(--gray-500);font-weight:500;">Product photo for this brand shown in brand cards and vaccine details.</div>
          </div>
        </div>
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Manufacturer / Company Name *</label>
        <input type="text" class="inline-form-input" id="admMfgName" value="${escHtml(existing?.name || '')}" placeholder="e.g., Square Pharmaceuticals">
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Company Vaccine Trade Name *</label>
        <input type="text" class="inline-form-input" id="admMfgTradeName" value="${escHtml(existing?.tradeName || '')}" placeholder="e.g., Rabisin Rabies Vaccine">
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Product Code *</label>
        <input type="text" class="inline-form-input" id="admMfgCode" value="${escHtml(existing?.code || '')}" placeholder="e.g., RAB-SQU-003">
      </div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group">
          <label class="inline-form-label">Min Price (&#2547;)</label>
          <input type="number" min="0" class="inline-form-input" id="admMfgMinPrice" value="${existing?.minPrice ?? 350}">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Max Price (&#2547;)</label>
          <input type="number" min="0" class="inline-form-input" id="admMfgMaxPrice" value="${existing?.maxPrice ?? 550}">
        </div>
      </div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group">
          <label class="inline-form-label">Min Age (Days)</label>
          <input type="number" min="0" class="inline-form-input" id="admMfgMinAge" value="${existing?.minAgeDays ?? 56}">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Total Doses</label>
          <input type="number" min="1" max="10" class="inline-form-input" id="admMfgDoses" value="${initialDoses}" oninput="onAdminVacTotalDosesChange(this.value)" onchange="onAdminVacTotalDosesChange(this.value)">
        </div>
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Protection Validity After Completion</label>
        <select class="inline-form-input" id="admMfgValidity">
          <option value="6mo" ${existing?.validityPeriod === '6mo' ? 'selected' : ''}>6 Months (6mo)</option>
          <option value="1yr" ${!existing || existing.validityPeriod === '1yr' ? 'selected' : ''}>1 Year (1yr)</option>
          <option value="3yr" ${existing?.validityPeriod === '3yr' ? 'selected' : ''}>3 Years (3yr)</option>
        </select>
      </div>
      <div id="admDoseIntervalsSection">${renderAdminDoseIntervalsSection(initialDoses)}</div>
      <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
        <button type="button" class="btn-secondary-full" onclick="${cancelOrBackJs}" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveAdminMfg('${escHtml(vaccineId)}', '${escHtml(mfgId || '')}')" style="flex:1;">${existing ? 'Update Brand' : 'Add Brand'}</button>
      </div>
    `,
    { onBackJs: cancelOrBackJs }
  );
}

async function saveAdminMfg(vaccineId: string, mfgId: string): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('admMfgName') as HTMLInputElement | null)?.value || '').trim();
      const tradeName = ((document.getElementById('admMfgTradeName') as HTMLInputElement | null)?.value || '').trim();
      const code = ((document.getElementById('admMfgCode') as HTMLInputElement | null)?.value || '').trim();
      const minPrice = Number((document.getElementById('admMfgMinPrice') as HTMLInputElement | null)?.value || 0);
      const maxPrice = Number((document.getElementById('admMfgMaxPrice') as HTMLInputElement | null)?.value || minPrice);
      const logoVal = ((document.getElementById('admMfgLogo') as HTMLInputElement | null)?.value || '').trim();
      const logo = logoVal || null;
      const photoVal = ((document.getElementById('admMfgPhoto') as HTMLInputElement | null)?.value || '').trim();
      const brandPhoto = photoVal || null;
      const minAgeDays = Number((document.getElementById('admMfgMinAge') as HTMLInputElement | null)?.value || 0);
      const totalDosesRaw = Number((document.getElementById('admMfgDoses') as HTMLInputElement | null)?.value || 1);
      const totalDoses = Number.isFinite(totalDosesRaw) ? Math.max(1, Math.min(10, Math.round(totalDosesRaw))) : 1;
      const validityPeriod = ((document.getElementById('admMfgValidity') as HTMLSelectElement | null)?.value || '1yr').trim();
      if (!name || !tradeName || !code || totalDoses < 1 || !Number.isFinite(minAgeDays) || minAgeDays < 0) {
        showToast('Company name, trade name, product code, and valid schedule fields are required', 'error');
        return;
      }

      const needed = Math.max(0, totalDoses - 1);
      const doseIntervals: number[] = [];
      for (let idx = 0; idx < needed; idx++) {
        const valEl = document.getElementById(`admDoseVal_${idx}`) as HTMLInputElement | null;
        const unitEl = document.getElementById(`admDoseUnit_${idx}`) as HTMLSelectElement | null;
        if (valEl && unitEl) {
          const val = Number(valEl.value || 0);
          if (!Number.isFinite(val) || val < 0) {
            showToast(`Please enter a valid interval for Dose ${idx + 1} → Dose ${idx + 2}`, 'error');
            return;
          }
          doseIntervals.push(Math.round(val * unitMultiplier(unitEl.value)));
        } else {
          doseIntervals.push(Math.max(0, Math.round(admModalDoseIntervals[idx] ?? 0)));
        }
      }
      const intervalDays = doseIntervals[0] ?? 0;

      if (mfgId) {
        await adminApiJson(`/api/admin/manufacturers/${encodeURIComponent(mfgId)}`, {
          method: 'PUT',
          body: JSON.stringify({
            name,
            tradeName,
            code,
            minPrice,
            maxPrice,
            logo,
            brandPhoto,
            minAgeDays,
            intervalDays,
            doseIntervals,
            totalDoses,
            validityPeriod,
          }),
        });
        showToast('Brand updated!', 'success');
      } else {
        await adminApiJson('/api/admin/manufacturers', {
          method: 'POST',
          body: JSON.stringify({
            vaccineId,
            name,
            tradeName,
            code,
            minPrice,
            maxPrice,
            logo,
            brandPhoto,
            minAgeDays,
            intervalDays,
            doseIntervals,
            totalDoses,
            validityPeriod,
          }),
        });
        showToast('Manufacturer brand added!', 'success');
      }
      clearClientCache();
      await Promise.all([refreshAdminConsole(), refreshBootstrap()]);
      if (mfgId) {
        openAdminBrandDetailModal(vaccineId, mfgId);
      } else {
        openAdminVaccineDetailModal(vaccineId);
      }
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function confirmDeleteAdminMfg(mfgId: string, name: string, vaccineId = ''): void {
  const cancelJs = vaccineId ? `openAdminBrandDetailModal('${escHtml(vaccineId)}', '${escHtml(mfgId)}')` : 'closeAdminModal()';
  openAdminModal(
    'Delete Brand',
    `
      <div style="text-align:center;">
        <div class="delete-modal-icon"><i class="fas fa-trash-alt"></i></div>
        <div class="delete-modal-title">Delete Brand?</div>
        <div class="delete-modal-text">Are you sure you want to remove manufacturer brand <strong>${escHtml(name)}</strong>?</div>
      </div>
      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="${cancelJs}" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="executeDeleteAdminMfg('${escHtml(mfgId)}', '${escHtml(vaccineId)}')" style="flex:1.2;background:var(--danger);box-shadow:0 4px 15px rgba(239,68,68,0.3);">Delete Brand</button>
      </div>
    `,
    { compact: true, hideHeader: true, onBackJs: cancelJs }
  );
}

async function executeDeleteAdminMfg(mfgId: string, vaccineId = ''): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      await adminApiJson(`/api/admin/manufacturers/${encodeURIComponent(mfgId)}`, { method: 'DELETE' });
      clearClientCache();
      await Promise.all([refreshAdminConsole(), refreshBootstrap()]);
      if (vaccineId) {
        openAdminVaccineDetailModal(vaccineId);
      } else {
        closeAdminModal();
      }
      showToast('Brand deleted', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

// ---- Admin Modals: User Handle ----
async function openAdminUserDetail(userId: string): Promise<void> {
  openAdminModal(
    'User Profile',
    '<div style="text-align:center;padding:2rem 1rem;color:var(--gray-500);font-weight:700;"><i class="fas fa-spinner fa-spin" style="margin-right:0.45rem;color:var(--primary);"></i> Loading user records...</div>'
  );
  try {
    const data = await adminApiJson<any>(`/api/admin/users/${encodeURIComponent(userId)}`);
    const u = data.user;
    const petsHtml =
      data.pets.length === 0
        ? `<div class="admin-card" style="padding:0.9rem 1rem;margin-bottom:0;font-size:0.84rem;color:var(--gray-500);font-weight:600;text-align:center;">No pets registered by this user yet.</div>`
        : data.pets
            .map(
              (p: any) => `
              <div class="pet-select-card" style="cursor:default;">
                <img src="${escHtml(p.avatar || getSpeciesDefaultAvatar(p.species))}" class="pet-avatar" alt="${escHtml(p.name)}">
                <div class="pet-info">
                  <div class="pet-name">${escHtml(p.name)}</div>
                  <div class="pet-meta">${escHtml(p.species)} · ${escHtml(p.breed)} · ${escHtml(p.gender)} · DOB ${escHtml(p.dateOfBirth)}</div>
                </div>
              </div>
            `
            )
            .join('');

    const petById = new Map<string, any>((Array.isArray(data.pets) ? data.pets : []).map((p: any) => [p.id, p]));
    const histHtml =
      data.vaccineHistory.length === 0
        ? `<div class="admin-card" style="padding:0.9rem 1rem;margin-bottom:0;font-size:0.84rem;color:var(--gray-500);font-weight:600;text-align:center;">No immunization records logged yet.</div>`
        : data.vaccineHistory
            .map((h: any) => {
              const statusCls = h.status === 'expired' ? 'expired' : h.status === 'running' ? 'running' : 'completed';
              const iconCls = h.status === 'expired' ? 'fa-exclamation-triangle' : h.status === 'running' ? 'fa-hourglass-half' : 'fa-check-circle';
              const matchedPet = petById.get(h.petId);
              const petName = h.petName || matchedPet?.name || 'Unknown Pet';
              const petSpecies = h.petSpecies || matchedPet?.species || '';
              const petLabel = petSpecies ? `${petName} (${petSpecies})` : petName;
              return `
                <div class="history-item ${statusCls}" style="cursor:default;">
                  <div class="history-icon"><i class="fas ${iconCls}"></i></div>
                  <div class="history-info">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.45rem;flex-wrap:wrap;">
                      <div class="history-name">${escHtml(h.vaccineName)}</div>
                      <span class="history-status-badge ${statusCls}">${escHtml(h.status)} · ${h.doseNumber}/${h.totalDoses}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;margin:0.24rem 0 0.14rem;">
                      <span class="admin-badge" style="background:var(--primary-light);color:var(--primary);"><i class="fas fa-paw" style="font-size:0.65rem;"></i> Pet: ${escHtml(petLabel)}</span>
                    </div>
                    <div class="history-meta">${escHtml(h.manufacturerName)} · Given ${escHtml(h.givenDate || '-')} · Exp ${escHtml(h.expiryDate || '-')}</div>
                  </div>
                </div>
              `;
            })
            .join('');

    openAdminModal(
      u.name,
      `
        <div class="settings-owner-top">
          <img src="${escHtml(u.avatar)}" class="settings-owner-avatar" style="cursor:default;" alt="${escHtml(u.name)}">
          <div class="settings-owner-identity">
            <div class="settings-owner-name">${escHtml(u.name)}</div>
            <div class="settings-owner-role" style="word-break:break-word;">${escHtml(u.email)} · ${escHtml(u.phone)}</div>
            <div class="history-status-badges">
              <span class="history-status-badge ${u.status === 'suspended' ? 'expired' : 'completed'}">${u.status === 'suspended' ? 'Suspended' : 'Active'}</span>
              <span class="history-status-badge ${u.authProvider === 'google' ? 'running' : 'scheduled'}">${escHtml(u.authProvider)}</span>
            </div>
          </div>
        </div>

        <div class="profile-actions" style="padding:0;margin:0.95rem 0 1.05rem;">
          <button type="button" class="profile-btn-secondary" onclick="openAdminUserEditModal('${escHtml(u.id)}')"><i class="fas fa-pen"></i> Edit</button>
          ${
            u.status === 'suspended'
              ? `<button type="button" class="profile-btn-primary" style="background:var(--success);box-shadow:0 4px 15px rgba(16,185,129,0.3);" onclick="adminToggleUserStatus('${escHtml(u.id)}', 'active', true)"><i class="fas fa-check-circle"></i> Activate</button>`
              : `<button type="button" class="profile-btn-secondary" style="border-color:#FCD34D;background:var(--warning-light);color:#B45309;" onclick="adminToggleUserStatus('${escHtml(u.id)}', 'suspended', true)"><i class="fas fa-ban"></i> Suspend</button>`
          }
          <button type="button" class="profile-btn-secondary" style="flex:0 0 auto;padding:0.75rem 1rem;border-color:#FECACA;background:var(--danger-light);color:var(--danger);" onclick="confirmDeleteAdminUser('${escHtml(u.id)}', '${escHtml(u.name)}')" title="Delete User"><i class="fas fa-trash"></i> Delete</button>
        </div>

        <div class="admin-section-label">Pets (${data.pets.length})</div>
        <div style="margin-bottom:1rem;">${petsHtml}</div>

        <div class="admin-section-label">Vaccination History (${data.vaccineHistory.length})</div>
        <div style="margin-bottom:1.15rem;">${histHtml}</div>
      `
    );
  } catch (err) {
    closeAdminModal();
    showToast((err as Error).message, 'error');
  }
}

function openAdminUserCreateModal(): void {
  openAdminModal(
    'Create New User Account',
    `
      <div class="inline-form-group">
        <label class="inline-form-label">Full Name *</label>
        <input type="text" class="inline-form-input" id="admUserCreateName" placeholder="Owner full name">
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Email *</label>
        <input type="email" class="inline-form-input" id="admUserCreateEmail" placeholder="owner@example.com">
      </div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group">
          <label class="inline-form-label">Phone</label>
          <input type="text" class="inline-form-input" id="admUserCreatePhone" placeholder="+880 1XXX-XXXXXX">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Location</label>
          <input type="text" class="inline-form-input" id="admUserCreateLoc" placeholder="City, Country">
        </div>
      </div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group">
          <label class="inline-form-label">Password (min 6 chars) *</label>
          <input type="password" class="inline-form-input" id="admUserCreatePass" placeholder="At least 6 chars">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Account Status</label>
          <select class="inline-form-input" id="admUserCreateStatus">
            <option value="active" selected>Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>
      <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveNewAdminUser()" style="flex:1;">Create User</button>
      </div>
    `
  );
}

async function saveNewAdminUser(): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('admUserCreateName') as HTMLInputElement | null)?.value || '').trim();
      const email = ((document.getElementById('admUserCreateEmail') as HTMLInputElement | null)?.value || '').trim();
      const phone = ((document.getElementById('admUserCreatePhone') as HTMLInputElement | null)?.value || '').trim();
      const location = ((document.getElementById('admUserCreateLoc') as HTMLInputElement | null)?.value || '').trim();
      const password = (document.getElementById('admUserCreatePass') as HTMLInputElement | null)?.value || '';
      const status = ((document.getElementById('admUserCreateStatus') as HTMLSelectElement | null)?.value || 'active') as 'active' | 'suspended';
      if (!name || !email || password.length < 6) {
        showToast('Name, valid email, and password (min 6 chars) required', 'error');
        return;
      }
      await adminApiJson('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone, location, password, status }),
      });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('User account created!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openAdminUserEditModal(userId: string): void {
  const u = adminState.users.find((x) => x.id === userId);
  if (!u) return;
  openAdminModal(
    `Edit User: ${u.name}`,
    `
      <div class="inline-form-group">
        <label class="inline-form-label">Full Name *</label>
        <input type="text" class="inline-form-input" id="admUserEditName" value="${escHtml(u.name)}">
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label">Email *</label>
        <input type="email" class="inline-form-input" id="admUserEditEmail" value="${escHtml(u.email)}">
      </div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group">
          <label class="inline-form-label">Phone</label>
          <input type="text" class="inline-form-input" id="admUserEditPhone" value="${escHtml(u.phone)}">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Location</label>
          <input type="text" class="inline-form-input" id="admUserEditLoc" value="${escHtml(u.location)}">
        </div>
      </div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group">
          <label class="inline-form-label">Account Status</label>
          <select class="inline-form-input" id="admUserEditStatus">
            <option value="active" ${u.status === 'active' ? 'selected' : ''}>Active</option>
            <option value="suspended" ${u.status === 'suspended' ? 'selected' : ''}>Suspended</option>
          </select>
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Reset Password (Optional)</label>
          <input type="password" class="inline-form-input" id="admUserEditNewPass" placeholder="Leave blank to keep">
        </div>
      </div>
      <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveEditedAdminUser('${escHtml(u.id)}')" style="flex:1;">Save Changes</button>
      </div>
    `
  );
}

async function saveEditedAdminUser(userId: string): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('admUserEditName') as HTMLInputElement | null)?.value || '').trim();
      const email = ((document.getElementById('admUserEditEmail') as HTMLInputElement | null)?.value || '').trim();
      const phone = ((document.getElementById('admUserEditPhone') as HTMLInputElement | null)?.value || '').trim();
      const location = ((document.getElementById('admUserEditLoc') as HTMLInputElement | null)?.value || '').trim();
      const status = ((document.getElementById('admUserEditStatus') as HTMLSelectElement | null)?.value || 'active') as 'active' | 'suspended';
      const newPassword = (document.getElementById('admUserEditNewPass') as HTMLInputElement | null)?.value || '';
      if (!name || !email) {
        showToast('Name and email are required', 'error');
        return;
      }
      if (newPassword && newPassword.length < 6) {
        showToast('New password must be at least 6 characters', 'error');
        return;
      }
      await adminApiJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        body: JSON.stringify({ name, email, phone, location, status, newPassword: newPassword || undefined }),
      });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('User account updated!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

async function adminToggleUserStatus(
  userId: string,
  nextStatus: 'active' | 'suspended',
  reopenDetail = false
): Promise<void> {
  try {
    await adminApiJson(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    await refreshAdminConsole();
    showToast(nextStatus === 'suspended' ? 'User suspended & signed out' : 'User activated', 'success');
    if (reopenDetail) {
      await openAdminUserDetail(userId);
    }
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function confirmDeleteAdminUser(userId: string, name: string): void {
  openAdminModal(
    'Delete User Account',
    `
      <div style="text-align:center;">
        <div class="delete-modal-icon"><i class="fas fa-user-times"></i></div>
        <div class="delete-modal-title">Delete User Account?</div>
        <div class="delete-modal-text" style="margin-bottom:1rem;">Permanently delete <strong>${escHtml(name)}</strong> from the platform?</div>
        <div class="delete-warning-card" style="margin-bottom:1.2rem;">
          <div class="delete-warning-icon"><i class="fas fa-exclamation-triangle"></i></div>
          <div>
            <div class="delete-warning-title">Permanent &amp; Unrecoverable Action</div>
            <p class="delete-warning-text">All pets, immunization histories, appointments, and QR share passes for this user will be erased.</p>
          </div>
        </div>
      </div>
      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="executeDeleteAdminUser('${escHtml(userId)}')" style="flex:1.2;background:var(--danger);box-shadow:0 4px 15px rgba(239,68,68,0.3);">Delete User</button>
      </div>
    `,
    { compact: true, hideHeader: true }
  );
}

async function executeDeleteAdminUser(userId: string): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      await adminApiJson(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('User account deleted permanently', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

// ---- Admin Modals: Clinics, Doctors, Campaigns & Appointments ----
function openAdminClinicModal(): void {
  openAdminModal(
    'Add Veterinary Clinic',
    `
      <div class="inline-form-group"><label class="inline-form-label">Clinic Name *</label><input type="text" class="inline-form-input" id="admClnName" placeholder="e.g., GreenVet Animal Hospital"></div>
      <div class="inline-form-group"><label class="inline-form-label">Address *</label><input type="text" class="inline-form-input" id="admClnAddress" placeholder="Full street address"></div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group"><label class="inline-form-label">Division</label><input type="text" class="inline-form-input" id="admClnDivision" value="Dhaka"></div>
        <div class="inline-form-group"><label class="inline-form-label">Phone</label><input type="text" class="inline-form-input" id="admClnPhone" placeholder="+880 1XXX-XXXXXX"></div>
        <div class="inline-form-group"><label class="inline-form-label">Email</label><input type="email" class="inline-form-input" id="admClnEmail" placeholder="clinic@example.com"></div>
        <div class="inline-form-group"><label class="inline-form-label">Open Hours</label><input type="text" class="inline-form-input" id="admClnHours" value="9:00 AM - 8:00 PM"></div>
      </div>
      <div class="inline-form-group"><label class="inline-form-label">Services (comma separated)</label><input type="text" class="inline-form-input" id="admClnServices" value="Vaccination, Surgery, General Checkup"></div>
      <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveAdminClinic()" style="flex:1;">Add Clinic</button>
      </div>
    `
  );
}

async function saveAdminClinic(): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('admClnName') as HTMLInputElement | null)?.value || '').trim();
      const address = ((document.getElementById('admClnAddress') as HTMLInputElement | null)?.value || '').trim();
      if (!name || !address) {
        showToast('Clinic name and address required', 'error');
        return;
      }
      await adminApiJson('/api/admin/clinics', {
        method: 'POST',
        body: JSON.stringify({
          name,
          address,
          division: ((document.getElementById('admClnDivision') as HTMLInputElement | null)?.value || 'Dhaka').trim(),
          phone: ((document.getElementById('admClnPhone') as HTMLInputElement | null)?.value || '').trim(),
          email: ((document.getElementById('admClnEmail') as HTMLInputElement | null)?.value || '').trim(),
          openHours: ((document.getElementById('admClnHours') as HTMLInputElement | null)?.value || '9:00 AM - 8:00 PM').trim(),
          services: ((document.getElementById('admClnServices') as HTMLInputElement | null)?.value || '').trim(),
        }),
      });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('Clinic added!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function confirmDeleteAdminClinic(id: string, name: string): void {
  openAdminModal(
    'Delete Clinic',
    `
      <div style="text-align:center;">
        <div class="delete-modal-icon"><i class="fas fa-trash-alt"></i></div>
        <div class="delete-modal-title">Delete Clinic?</div>
        <div class="delete-modal-text">Delete clinic <strong>${escHtml(name)}</strong> and its affiliated doctors?</div>
      </div>
      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="executeDeleteAdminClinic('${escHtml(id)}')" style="flex:1.2;background:var(--danger);box-shadow:0 4px 15px rgba(239,68,68,0.3);">Delete Clinic</button>
      </div>
    `,
    { compact: true, hideHeader: true }
  );
}

async function executeDeleteAdminClinic(id: string): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      await adminApiJson(`/api/admin/clinics/${encodeURIComponent(id)}`, { method: 'DELETE' });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('Clinic deleted', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openAdminDoctorModal(): void {
  const clinicOptions = adminState.clinics.map((c) => `<option value="${escHtml(c.id)}">${escHtml(c.name)}</option>`).join('');
  openAdminModal(
    'Add Veterinary Doctor',
    `
      <div class="inline-form-group"><label class="inline-form-label">Doctor Name *</label><input type="text" class="inline-form-input" id="admDocName" placeholder="Dr. Full Name"></div>
      <div class="inline-form-group"><label class="inline-form-label">Affiliated Clinic *</label><select class="inline-form-input" id="admDocClinic">${clinicOptions}</select></div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group"><label class="inline-form-label">Specialty</label><input type="text" class="inline-form-input" id="admDocSpec" value="Vaccination Specialist"></div>
        <div class="inline-form-group"><label class="inline-form-label">Degree</label><input type="text" class="inline-form-input" id="admDocDegree" value="DVM"></div>
        <div class="inline-form-group"><label class="inline-form-label">Experience</label><input type="text" class="inline-form-input" id="admDocExp" value="5 years"></div>
        <div class="inline-form-group"><label class="inline-form-label">Status</label><select class="inline-form-input" id="admDocStatus"><option value="available">Available</option><option value="busy">Busy</option><option value="offline">Offline</option></select></div>
        <div class="inline-form-group"><label class="inline-form-label">Login Email</label><input type="email" class="inline-form-input" id="admDocEmail" placeholder="doctor@clinic.com"></div>
        <div class="inline-form-group"><label class="inline-form-label">Login Password</label><input type="password" class="inline-form-input" id="admDocPassword" placeholder="Optional (min 6 chars)"></div>
      </div>
      <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveAdminDoctor()" style="flex:1;">Add Doctor</button>
      </div>
    `
  );
}

async function saveAdminDoctor(): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('admDocName') as HTMLInputElement | null)?.value || '').trim();
      const clinicId = ((document.getElementById('admDocClinic') as HTMLSelectElement | null)?.value || '').trim();
      const email = ((document.getElementById('admDocEmail') as HTMLInputElement | null)?.value || '').trim();
      const password = (document.getElementById('admDocPassword') as HTMLInputElement | null)?.value || '';
      if (!name || !clinicId) {
        showToast('Doctor name and clinic required', 'error');
        return;
      }
      if (password && password.length < 6) {
        showToast('Password must be at least 6 characters', 'error');
        return;
      }
      await adminApiJson('/api/admin/doctors', {
        method: 'POST',
        body: JSON.stringify({
          name,
          clinicId,
          specialty: ((document.getElementById('admDocSpec') as HTMLInputElement | null)?.value || '').trim(),
          degree: ((document.getElementById('admDocDegree') as HTMLInputElement | null)?.value || '').trim(),
          experience: ((document.getElementById('admDocExp') as HTMLInputElement | null)?.value || '').trim(),
          status: ((document.getElementById('admDocStatus') as HTMLSelectElement | null)?.value || 'available').trim(),
          email,
          password: password || undefined,
        }),
      });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('Doctor added!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function confirmDeleteAdminDoctor(id: string, name: string): void {
  openAdminModal(
    'Delete Doctor',
    `
      <div style="text-align:center;">
        <div class="delete-modal-icon"><i class="fas fa-trash-alt"></i></div>
        <div class="delete-modal-title">Remove Doctor?</div>
        <div class="delete-modal-text">Remove <strong>${escHtml(name)}</strong> from the veterinary directory?</div>
      </div>
      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="executeDeleteAdminDoctor('${escHtml(id)}')" style="flex:1.2;background:var(--danger);box-shadow:0 4px 15px rgba(239,68,68,0.3);">Remove Doctor</button>
      </div>
    `,
    { compact: true, hideHeader: true }
  );
}

async function executeDeleteAdminDoctor(id: string): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      await adminApiJson(`/api/admin/doctors/${encodeURIComponent(id)}`, { method: 'DELETE' });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('Doctor deleted', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openAdminCampaignModal(): void {
  const today = new Date().toISOString().slice(0, 10);
  openAdminModal(
    'Add Vaccination Campaign',
    `
      <div class="inline-form-group"><label class="inline-form-label">Campaign Title *</label><input type="text" class="inline-form-input" id="admCmpName" placeholder="e.g., Free Winter Rabies Camp"></div>
      <div class="inline-form-group"><label class="inline-form-label">Organizer *</label><input type="text" class="inline-form-input" id="admCmpOrg" placeholder="e.g., PetCare Hospital Dhaka"></div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group"><label class="inline-form-label">Start Date</label><input type="date" class="inline-form-input" id="admCmpStart" value="${today}"></div>
        <div class="inline-form-group"><label class="inline-form-label">End Date</label><input type="date" class="inline-form-input" id="admCmpEnd" value="${today}"></div>
        <div class="inline-form-group"><label class="inline-form-label">Status</label><select class="inline-form-input" id="admCmpStatus"><option value="upcoming">Upcoming</option><option value="ongoing">Ongoing</option><option value="ended">Ended</option></select></div>
        <div class="inline-form-group"><label class="inline-form-label">Type</label><select class="inline-form-input" id="admCmpType"><option value="free">Free</option><option value="discounted">Discounted</option></select></div>
      </div>
      <div class="inline-form-group"><label class="inline-form-label">Target Pets</label><input type="text" class="inline-form-input" id="admCmpPets" value="Dogs & Cats"></div>
      <div class="inline-form-group"><label class="inline-form-label">Vaccines Included (comma separated)</label><input type="text" class="inline-form-input" id="admCmpVaccines" value="Rabies Vaccine"></div>
      <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveAdminCampaign()" style="flex:1;">Create Campaign</button>
      </div>
    `
  );
}

async function saveAdminCampaign(): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('admCmpName') as HTMLInputElement | null)?.value || '').trim();
      const organizer = ((document.getElementById('admCmpOrg') as HTMLInputElement | null)?.value || '').trim();
      if (!name || !organizer) {
        showToast('Campaign title and organizer required', 'error');
        return;
      }
      await adminApiJson('/api/admin/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name,
          organizer,
          startDate: ((document.getElementById('admCmpStart') as HTMLInputElement | null)?.value || '').trim(),
          endDate: ((document.getElementById('admCmpEnd') as HTMLInputElement | null)?.value || '').trim(),
          status: ((document.getElementById('admCmpStatus') as HTMLSelectElement | null)?.value || 'upcoming').trim(),
          type: ((document.getElementById('admCmpType') as HTMLSelectElement | null)?.value || 'free').trim(),
          targetPets: ((document.getElementById('admCmpPets') as HTMLInputElement | null)?.value || 'All Pets').trim(),
          vaccines: ((document.getElementById('admCmpVaccines') as HTMLInputElement | null)?.value || 'Rabies Vaccine').trim(),
        }),
      });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('Campaign created!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function confirmDeleteAdminCampaign(id: string, name: string): void {
  openAdminModal(
    'Delete Campaign',
    `
      <div style="text-align:center;">
        <div class="delete-modal-icon"><i class="fas fa-trash-alt"></i></div>
        <div class="delete-modal-title">Delete Campaign?</div>
        <div class="delete-modal-text">Are you sure you want to delete campaign <strong>${escHtml(name)}</strong>?</div>
      </div>
      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="executeDeleteAdminCampaign('${escHtml(id)}')" style="flex:1.2;background:var(--danger);box-shadow:0 4px 15px rgba(239,68,68,0.3);">Delete Campaign</button>
      </div>
    `,
    { compact: true, hideHeader: true }
  );
}

async function executeDeleteAdminCampaign(id: string): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      await adminApiJson(`/api/admin/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' });
      closeAdminModal();
      await refreshAdminConsole();
      showToast('Campaign deleted', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

async function adminChangeAppointmentStatus(id: string, status: string): Promise<void> {
  try {
    await adminApiJson(`/api/admin/appointments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await refreshAdminConsole();
    showToast(`Appointment marked as ${status}`, 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function renderAdminDirListHtml(kind: 'clinics' | 'doctors' | 'campaigns'): string {
  if (kind === 'clinics') {
    const q = adminState.dirClinicSearch.trim().toLowerCase();
    const filtered = adminState.clinics.filter((c) => {
      if (!q) return true;
      return [c.name, c.division, c.district, c.upazila, c.address, c.phone, c.email, c.id]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    if (filtered.length === 0) {
      return `
        <div class="admin-card">
          <div class="empty-state" style="padding:2rem 1rem;">
            <i class="fas fa-hospital"></i>
            <div class="empty-title">No clinics found</div>
            <div class="empty-desc">Try a different search term or add a new clinic.</div>
          </div>
        </div>
      `;
    }
    return `<div class="admin-list-group">${filtered
      .map((c) => {
        const isActive = c.isActive !== false;
        const avatarHtml = c.logo
          ? `<img src="${escHtml(c.logo)}" alt="${escHtml(c.name)}" style="width:44px;height:44px;border-radius:12px;object-fit:cover;flex-shrink:0;border:1px solid var(--gray-200);">`
          : `<div class="modal-vaccine-icon vaccine-default" style="width:44px;height:44px;border-radius:12px;"><i class="fas fa-hospital"></i></div>`;
        return `
          <div class="admin-list-row user-row clickable${isActive ? '' : ' is-deactivated'}" onclick="openAdminClinicProfile('${escHtml(c.id)}')">
            <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;flex:1;">
              ${avatarHtml}
              <div class="admin-list-row-main">
                <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                  <div class="admin-list-row-title">${escHtml(c.name)}</div>
                  <span class="history-status-badge ${c.isOpen ? 'completed' : 'overdue'}">${c.isOpen ? 'Open' : 'Closed'}</span>
                  ${isActive ? '' : `<span class="history-status-badge overdue">Deactivated</span>`}
                </div>
                <div class="admin-list-row-meta">
                  ${escHtml(c.address || '')}${c.division ? ` (${escHtml(c.division)})` : ''}${c.phone ? ` &middot; ${escHtml(c.phone)}` : ''}
                </div>
              </div>
            </div>
            <div class="admin-action-row" onclick="event.stopPropagation()">
              ${
                isActive
                  ? `<button type="button" class="admin-action-btn warning" onclick="adminToggleDirectoryStatus('clinic', '${escHtml(c.id)}', false)"><i class="fas fa-ban"></i> Deactivate</button>`
                  : `<button type="button" class="admin-action-btn success" onclick="adminToggleDirectoryStatus('clinic', '${escHtml(c.id)}', true)"><i class="fas fa-check-circle"></i> Activate</button>`
              }
              <button type="button" class="admin-row-icon-btn danger" title="Delete Clinic" onclick="confirmDeleteAdminClinic('${escHtml(c.id)}', '${escHtml(c.name)}')"><i class="fas fa-trash"></i></button>
              <span class="admin-row-arrow" onclick="openAdminClinicProfile('${escHtml(c.id)}')"><i class="fas fa-chevron-right"></i></span>
            </div>
          </div>
        `;
      })
      .join('')}</div>`;
  }

  if (kind === 'doctors') {
    const q = adminState.dirDoctorSearch.trim().toLowerCase();
    const filtered = adminState.doctors.filter((d) => {
      if (!q) return true;
      return [d.name, d.specialty, d.degree, d.university, d.clinicName, d.email, d.id]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    if (filtered.length === 0) {
      return `
        <div class="admin-card">
          <div class="empty-state" style="padding:2rem 1rem;">
            <i class="fas fa-user-md"></i>
            <div class="empty-title">No doctors found</div>
            <div class="empty-desc">Try a different search term or add a new doctor.</div>
          </div>
        </div>
      `;
    }
    return `<div class="admin-list-group">${filtered
      .map((d) => {
        const isActive = d.isActive !== false;
        const avatarHtml = d.avatar
          ? `<img src="${escHtml(d.avatar)}" alt="${escHtml(d.name)}" style="width:44px;height:44px;border-radius:12px;object-fit:cover;flex-shrink:0;border:1px solid var(--gray-200);">`
          : `<div class="pet-category-icon" style="width:44px;height:44px;border-radius:12px;background:var(--info-light);color:var(--info);"><i class="fas fa-user-md"></i></div>`;
        return `
          <div class="admin-list-row user-row clickable${isActive ? '' : ' is-deactivated'}" onclick="openAdminDoctorProfile('${escHtml(d.id)}')">
            <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;flex:1;">
              ${avatarHtml}
              <div class="admin-list-row-main">
                <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                  <div class="admin-list-row-title">${escHtml(d.name)}</div>
                  <span class="history-status-badge ${d.status === 'available' ? 'completed' : d.status === 'busy' ? 'scheduled' : 'running'}">${escHtml(d.status)}</span>
                  ${isActive ? '' : `<span class="history-status-badge overdue">Deactivated</span>`}
                </div>
                <div class="admin-list-row-meta">
                  ${escHtml(d.specialty || '')}${d.clinicName ? ` &middot; ${escHtml(d.clinicName)}` : ''}${d.experience ? ` &middot; ${escHtml(d.experience)}` : ''}
                </div>
              </div>
            </div>
            <div class="admin-action-row" onclick="event.stopPropagation()">
              ${
                isActive
                  ? `<button type="button" class="admin-action-btn warning" onclick="adminToggleDirectoryStatus('doctor', '${escHtml(d.id)}', false)"><i class="fas fa-ban"></i> Deactivate</button>`
                  : `<button type="button" class="admin-action-btn success" onclick="adminToggleDirectoryStatus('doctor', '${escHtml(d.id)}', true)"><i class="fas fa-check-circle"></i> Activate</button>`
              }
              <button type="button" class="admin-row-icon-btn danger" title="Delete Doctor" onclick="confirmDeleteAdminDoctor('${escHtml(d.id)}', '${escHtml(d.name)}')"><i class="fas fa-trash"></i></button>
              <span class="admin-row-arrow" onclick="openAdminDoctorProfile('${escHtml(d.id)}')"><i class="fas fa-chevron-right"></i></span>
            </div>
          </div>
        `;
      })
      .join('')}</div>`;
  }

  const q = adminState.dirCampaignSearch.trim().toLowerCase();
  const filtered = adminState.campaigns.filter((c) => {
    if (!q) return true;
    return [c.name, c.organizer, c.division, c.district, c.upazila, c.address, c.targetPets, c.status, c.type, c.id]
      .some((v) => String(v || '').toLowerCase().includes(q));
  });
  if (filtered.length === 0) {
    return `
      <div class="admin-card">
        <div class="empty-state" style="padding:2rem 1rem;">
          <i class="fas fa-bullhorn"></i>
          <div class="empty-title">No campaigns found</div>
          <div class="empty-desc">Try a different search term or create a new campaign.</div>
        </div>
      </div>
    `;
  }
  return `<div class="admin-list-group">${filtered
    .map((c) => {
      const isActive = c.isActive !== false;
      return `
        <div class="admin-list-row user-row clickable${isActive ? '' : ' is-deactivated'}" onclick="openAdminCampaignProfile('${escHtml(c.id)}')">
          <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;flex:1;">
            <div class="pet-category-icon" style="width:44px;height:44px;border-radius:12px;background:var(--success-light);color:var(--success);"><i class="fas fa-bullhorn"></i></div>
            <div class="admin-list-row-main">
              <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                <div class="admin-list-row-title">${escHtml(c.name)}</div>
                <span class="history-status-badge ${c.status === 'ongoing' ? 'completed' : c.status === 'ended' ? 'overdue' : 'scheduled'}">${escHtml(c.status)}</span>
                ${isActive ? '' : `<span class="history-status-badge overdue">Deactivated</span>`}
              </div>
              <div class="admin-list-row-meta">
                ${escHtml(c.organizer || '')}${c.startDate ? ` &middot; ${escHtml(c.startDate)} to ${escHtml(c.endDate || c.startDate)}` : ''}${c.targetPets ? ` &middot; ${escHtml(c.targetPets)}` : ''}
              </div>
            </div>
          </div>
          <div class="admin-action-row" onclick="event.stopPropagation()">
            ${
              isActive
                ? `<button type="button" class="admin-action-btn warning" onclick="adminToggleDirectoryStatus('campaign', '${escHtml(c.id)}', false)"><i class="fas fa-ban"></i> Deactivate</button>`
                : `<button type="button" class="admin-action-btn success" onclick="adminToggleDirectoryStatus('campaign', '${escHtml(c.id)}', true)"><i class="fas fa-check-circle"></i> Activate</button>`
            }
            <button type="button" class="admin-row-icon-btn danger" title="Delete Campaign" onclick="confirmDeleteAdminCampaign('${escHtml(c.id)}', '${escHtml(c.name)}')"><i class="fas fa-trash"></i></button>
            <span class="admin-row-arrow" onclick="openAdminCampaignProfile('${escHtml(c.id)}')"><i class="fas fa-chevron-right"></i></span>
          </div>
        </div>
      `;
    })
    .join('')}</div>`;
}

async function adminToggleDirectoryStatus(
  kind: 'clinic' | 'doctor' | 'campaign',
  id: string,
  nextActive: boolean,
  reopenProfile = false
): Promise<void> {
  try {
    await adminApiJson(`/api/admin/${kind}s/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: nextActive }),
    });
    try {
      localStorage.removeItem(CACHE_KEYS.DIRECTORY);
    } catch {
      // ignore storage failure
    }
    await refreshAdminConsole();
    const label = kind === 'clinic' ? 'Clinic' : kind === 'doctor' ? 'Doctor' : 'Campaign';
    showToast(`${label} ${nextActive ? 'activated' : 'deactivated'}`, 'success');
    if (reopenProfile) {
      if (kind === 'clinic') openAdminClinicProfile(id);
      else if (kind === 'doctor') openAdminDoctorProfile(id);
      else openAdminCampaignProfile(id);
    }
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openAdminClinicProfile(clinicId: string): void {
  const clinic = adminState.clinics.find((c) => c.id === clinicId);
  if (!clinic) return;
  const clinicDoctors = adminState.doctors.filter((d) => d.clinicId === clinicId);
  const isActive = clinic.isActive !== false;
  const openStatusClass = clinic.isOpen ? 'open' : 'closed';
  const openStatusText = clinic.isOpen ? 'Open Now' : 'Closed';
  const images: string[] = Array.isArray(clinic.images) ? clinic.images : [];
  const services: string[] = Array.isArray(clinic.services) ? clinic.services : [];
  const imagesHtml =
    images.length > 0
      ? `<div class="profile-photo-grid">${images.map((img) => `<img src="${escHtml(img)}" class="profile-photo-thumb" alt="Clinic" onclick="event.stopPropagation(); openPhotoViewer('${escHtml(img)}', '${escHtml(clinic.name)}')">`).join('')}</div>`
      : '';
  const servicesHtml =
    services.length > 0
      ? services.map((service) => `<span class="profile-service-tag"><i class="fas fa-check"></i> ${escHtml(service)}</span>`).join('')
      : `<span style="color:var(--gray-400);font-size:0.85rem;">No services listed</span>`;
  const doctorsListHtml =
    clinicDoctors.length > 0
      ? clinicDoctors
          .map((doc) => {
            const statusText = doc.status === 'available' ? 'Available' : doc.status === 'busy' ? 'Busy' : 'Offline';
            const docActiveBadge = doc.isActive === false ? `<span class="history-status-badge overdue" style="margin-left:0.45rem;">Deactivated</span>` : '';
            const docAvatar = doc.avatar || 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop&crop=face';
            return `<div class="profile-doctor-list-item" onclick="openAdminDoctorProfile('${escHtml(doc.id)}')"><img src="${escHtml(docAvatar)}" class="profile-doctor-list-avatar" alt="${escHtml(doc.name)}"><div class="profile-doctor-list-info"><div class="profile-doctor-list-name">${escHtml(doc.name)}${docActiveBadge}</div><div class="profile-doctor-list-specialty">${escHtml(doc.specialty || '')}</div><div class="profile-doctor-list-meta"><span class="rating-stars">${renderRatingStars(Number(doc.rating || 5))}</span><span style="margin-left: 0.3rem; color: var(--gray-500);">${escHtml(String(doc.rating ?? 5))}</span><span class="profile-status-badge ${escHtml(doc.status || 'available')}" style="margin-left: 0.5rem;"><i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${statusText}</span></div></div><div class="profile-doctor-list-arrow"><i class="fas fa-chevron-right"></i></div></div>`;
          })
          .join('')
      : `<div class="empty-state" style="padding: 2rem 1rem;"><i class="fas fa-user-md"></i><div class="empty-title">No doctors listed</div><div class="empty-desc">No doctors are currently registered at this clinic.</div></div>`;

  const clinicReviews: Array<DoctorReview & { doctorId: string; doctorName: string }> = [];
  clinicDoctors.forEach((doc) => {
    const revs = Array.isArray(doc.reviews) ? doc.reviews : [];
    revs.forEach((rev: DoctorReview) => clinicReviews.push({ ...rev, doctorId: doc.id, doctorName: doc.name }));
  });
  clinicReviews.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || 0) - (a.id || 0));
  const reviewsHtml =
    clinicReviews.length > 0
      ? clinicReviews
          .map(
            (review) =>
              `<div class="profile-review-card"><div class="profile-review-header"><img src="${escHtml(review.avatar)}" class="profile-review-avatar" alt="${escHtml(review.name)}" onclick="event.stopPropagation(); openPhotoViewer('${escHtml(review.avatar.replace('w=50&h=50', 'w=400&h=400'))}', '${escHtml(review.name)}')" style="cursor: pointer;"><div><div class="profile-review-name">${escHtml(review.name)}</div><div class="profile-review-date">${formatDate(review.date)} &middot; ${escHtml(review.doctorName)}</div></div><div class="profile-review-rating">${renderRatingStars(review.rating)}</div></div><div class="profile-review-text">${escHtml(review.text)}</div></div>`
          )
          .join('')
      : `<div class="empty-state" style="padding: 1.5rem 1rem;"><i class="far fa-comment-dots"></i><div class="empty-title">No reviews yet</div><div class="empty-desc">No user reviews have been submitted for this clinic yet.</div></div>`;

  const logoSrc = clinic.logo || 'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?w=200&h=200&fit=crop';
  const cleanPhone = String(clinic.phone || '').replace(/\s/g, '');
  const telHref = String(clinic.phone || '').replace(/[^0-9+]/g, '');
  const locationParts = [clinic.upazila, clinic.district, clinic.division].filter(Boolean).join(', ');
  const toggleActionBtn = isActive
    ? `<button type="button" class="profile-btn-secondary" style="border-color:#FCD34D;background:var(--warning-light);color:#B45309;" onclick="adminToggleDirectoryStatus('clinic', '${escHtml(clinic.id)}', false, true)"><i class="fas fa-ban"></i> Deactivate Clinic</button>`
    : `<button type="button" class="profile-btn-primary" style="background:var(--success);box-shadow:0 4px 15px rgba(16,185,129,0.3);" onclick="adminToggleDirectoryStatus('clinic', '${escHtml(clinic.id)}', true, true)"><i class="fas fa-check-circle"></i> Activate Clinic</button>`;
  const callBtn = cleanPhone
    ? `<button type="button" class="profile-btn-secondary" onclick="window.open('tel:${escHtml(cleanPhone)}')"><i class="fas fa-phone"></i> Call</button>`
    : '';
  const deleteBtn = `<button type="button" class="profile-btn-secondary" style="flex:0 0 auto;padding:0.75rem 1rem;border-color:#FECACA;background:var(--danger-light);color:var(--danger);" onclick="confirmDeleteAdminClinic('${escHtml(clinic.id)}', '${escHtml(clinic.name)}')" title="Delete Clinic"><i class="fas fa-trash"></i></button>`;

  const profileHtml = `
    <div class="profile-hero"><div class="profile-hero-pattern"></div></div>
    <div class="profile-avatar-wrap">
      <img src="${escHtml(logoSrc)}" class="profile-avatar clinic-avatar" alt="${escHtml(clinic.name)}" onclick="openPhotoViewer('${escHtml(logoSrc.replace('w=100&h=100', 'w=800&h=800'))}', '${escHtml(clinic.name)}')" style="cursor: pointer;">
      <div class="profile-name-section">
        <div class="profile-name">${escHtml(clinic.name)}<span class="verified-tick"><i class="fas fa-check"></i></span></div>
        <div class="profile-subtitle">
          <span class="profile-rating-badge"><i class="fas fa-star"></i> ${escHtml(String(clinic.rating ?? 5))}</span>
          <span style="margin-left: 0.5rem; color: var(--gray-500);">(${escHtml(String(clinic.totalReviews ?? 0))} reviews)</span>
          ${isActive ? '' : `<span class="history-status-badge overdue" style="margin-left:0.5rem;">Deactivated</span>`}
        </div>
      </div>
    </div>
    <div class="profile-actions">${toggleActionBtn}${callBtn}${deleteBtn}</div>
    <div class="profile-info">
      <div class="profile-info-row"><i class="fas fa-map-marker-alt"></i><span>${escHtml(clinic.address || 'No address provided')}</span></div>
      ${locationParts ? `<div class="profile-info-row"><i class="fas fa-map"></i><span>${escHtml(locationParts)}</span></div>` : ''}
      ${clinic.phone ? `<div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('tel:${escHtml(telHref)}', '_blank')"><i class="fas fa-phone"></i><span style="color: var(--primary); text-decoration: underline;"><strong>${escHtml(clinic.phone)}</strong></span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div>` : ''}
      ${clinic.email ? `<div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('mailto:${escHtml(clinic.email)}', '_blank')"><i class="fas fa-envelope"></i><span style="color: var(--primary); text-decoration: underline;">${escHtml(clinic.email)}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div>` : ''}
      <div class="profile-info-row"><i class="fas fa-clock"></i><span class="profile-status-badge ${openStatusClass}"><i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${openStatusText}</span><span style="margin-left: 0.5rem; color: var(--gray-500);">${escHtml(clinic.openHours || '')}</span></div>
      <div class="profile-info-row"><i class="fas fa-hashtag"></i><span>ID: <strong>${escHtml(clinic.id)}</strong></span></div>
    </div>
    ${imagesHtml ? `<div class="profile-divider"></div><div class="profile-section-title">Photos</div>` + imagesHtml : ''}
    <div class="profile-divider"></div>
    <div class="profile-section-title">Services</div>
    <div class="profile-services-wrap">${servicesHtml}</div>
    <div class="profile-divider"></div>
    <div class="profile-section-title">Doctors (${clinicDoctors.length})</div>
    ${doctorsListHtml}
    <div class="profile-divider"></div>
    <div class="profile-section-title">Reviews (${clinicReviews.length})</div>
    ${reviewsHtml}
  `;

  openAdminModal(clinic.name, profileHtml, { fullBleed: true });
}

function openAdminDoctorProfile(doctorId: string): void {
  const doctor = adminState.doctors.find((d) => d.id === doctorId);
  if (!doctor) return;
  const isActive = doctor.isActive !== false;
  const statusText = doctor.status === 'available' ? 'Available' : doctor.status === 'busy' ? 'Busy' : 'Offline';
  const revs: DoctorReview[] = Array.isArray(doctor.reviews) ? doctor.reviews : [];
  const reviewsHtml =
    revs.length > 0
      ? revs
          .map(
            (review) =>
              `<div class="profile-review-card"><div class="profile-review-header"><img src="${escHtml(review.avatar)}" class="profile-review-avatar" alt="${escHtml(review.name)}" onclick="event.stopPropagation(); openPhotoViewer('${escHtml(review.avatar.replace('w=50&h=50', 'w=400&h=400'))}', '${escHtml(review.name)}')" style="cursor: pointer;"><div><div class="profile-review-name">${escHtml(review.name)}</div><div class="profile-review-date">${formatDate(review.date)}</div></div><div class="profile-review-rating">${renderRatingStars(review.rating)}</div></div><div class="profile-review-text">${escHtml(review.text)}</div></div>`
          )
          .join('')
      : `<div class="empty-state" style="padding: 1.5rem 1rem;"><i class="far fa-comment-dots"></i><div class="empty-title">No reviews yet</div><div class="empty-desc">No user reviews have been submitted for this doctor yet.</div></div>`;

  const avatarSrc = doctor.avatar || 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=200&h=200&fit=crop&crop=face';
  const waNum = String(doctor.whatsapp || '').replace(/[^0-9]/g, '');
  const toggleActionBtn = isActive
    ? `<button type="button" class="profile-btn-secondary" style="border-color:#FCD34D;background:var(--warning-light);color:#B45309;" onclick="adminToggleDirectoryStatus('doctor', '${escHtml(doctor.id)}', false, true)"><i class="fas fa-ban"></i> Deactivate Doctor</button>`
    : `<button type="button" class="profile-btn-primary" style="background:var(--success);box-shadow:0 4px 15px rgba(16,185,129,0.3);" onclick="adminToggleDirectoryStatus('doctor', '${escHtml(doctor.id)}', true, true)"><i class="fas fa-check-circle"></i> Activate Doctor</button>`;
  const waBtn = waNum
    ? `<button type="button" class="profile-btn-secondary" onclick="window.open('https://wa.me/${escHtml(waNum)}', '_blank')"><i class="fab fa-whatsapp"></i> WhatsApp</button>`
    : '';
  const deleteBtn = `<button type="button" class="profile-btn-secondary" style="flex:0 0 auto;padding:0.75rem 1rem;border-color:#FECACA;background:var(--danger-light);color:var(--danger);" onclick="confirmDeleteAdminDoctor('${escHtml(doctor.id)}', '${escHtml(doctor.name)}')" title="Remove Doctor"><i class="fas fa-trash"></i></button>`;

  const profileHtml = `
    <div class="doctor-profile-theme">
      <div class="profile-hero"><div class="profile-hero-pattern"></div></div>
      <div class="profile-avatar-wrap">
        <img src="${escHtml(avatarSrc)}" class="profile-avatar" alt="${escHtml(doctor.name)}" onclick="openPhotoViewer('${escHtml(avatarSrc.replace('w=200&h=200', 'w=800&h=800'))}', '${escHtml(doctor.name)}')" style="cursor: pointer;">
        <div class="profile-name-section">
          <div class="profile-name">${escHtml(doctor.name)}<span class="verified-tick"><i class="fas fa-check"></i></span></div>
          <div class="profile-subtitle">${escHtml(doctor.specialty || '')}</div>
          <div style="margin-top: 0.3rem; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
            <span class="rating-stars">${renderRatingStars(Number(doctor.rating || 5))}</span>
            <span style="color: var(--gray-500); font-size: 0.85rem; font-weight: 600;">${escHtml(String(doctor.rating ?? 5))} (${escHtml(String(doctor.totalReviews ?? revs.length))})</span>
            <span class="profile-status-badge ${escHtml(doctor.status || 'available')}"><i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${statusText}</span>
            ${isActive ? '' : `<span class="history-status-badge overdue">Deactivated</span>`}
          </div>
        </div>
      </div>
      <div class="profile-actions">${toggleActionBtn}${waBtn}${deleteBtn}</div>
      <div class="profile-info">
        ${doctor.degree ? `<div class="profile-info-row"><i class="fas fa-graduation-cap"></i><span><strong>${escHtml(doctor.degree)}</strong></span></div>` : ''}
        ${doctor.university ? `<div class="profile-info-row"><i class="fas fa-university"></i><span>${escHtml(doctor.university)}</span></div>` : ''}
        ${doctor.experience ? `<div class="profile-info-row"><i class="fas fa-briefcase"></i><span><strong>${escHtml(doctor.experience)}</strong> experience</span></div>` : ''}
        <div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); openAdminClinicProfile('${escHtml(doctor.clinicId)}');"><i class="fas fa-hospital"></i><span>Consults at <strong style="color: var(--primary); text-decoration: underline;">${escHtml(doctor.clinicName || '')}</strong></span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div>
        ${doctor.email ? `<div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('mailto:${escHtml(doctor.email)}', '_blank')"><i class="fas fa-envelope"></i><span style="color: var(--primary); text-decoration: underline;">${escHtml(doctor.email)}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div>` : ''}
        ${waNum ? `<div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('https://wa.me/${escHtml(waNum)}', '_blank')"><i class="fab fa-whatsapp" style="color: #25D366;"></i><span style="color: var(--primary); text-decoration: underline;">${escHtml(doctor.whatsapp)}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div>` : ''}
        ${doctor.facebook ? `<div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('${escHtml(doctor.facebook)}', '_blank')"><i class="fab fa-facebook" style="color: #1877F2;"></i><span style="color: var(--primary); text-decoration: underline;">${escHtml(String(doctor.facebook).replace('https://facebook.com/', '@'))}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div>` : ''}
      </div>
      ${doctor.about ? `<div class="profile-divider"></div><div class="profile-section-title">About</div><div class="profile-about-text">${escHtml(doctor.about)}</div>` : ''}
      <div class="profile-divider"></div>
      <div class="profile-section-title">Reviews (${revs.length})</div>
      ${reviewsHtml}
    </div>
  `;

  openAdminModal(doctor.name, profileHtml, { fullBleed: true });
}

function openAdminCampaignProfile(campaignId: string): void {
  const campaign = adminState.campaigns.find((c) => c.id === campaignId);
  if (!campaign) return;
  const isActive = campaign.isActive !== false;
  const statusText = campaign.status === 'upcoming' ? 'Upcoming' : campaign.status === 'ongoing' ? 'Ongoing' : 'Ended';
  const typeLabel = campaign.type === 'free' ? 'Free' : 'Discounted';
  const typeIcon = campaign.type === 'free' ? 'fa-gift' : 'fa-tag';
  const images: string[] = Array.isArray(campaign.images) ? campaign.images : [];
  const vaccines: string[] = Array.isArray(campaign.vaccines) ? campaign.vaccines : [];
  const imagesHtml =
    images.length > 0
      ? `<div class="profile-photo-grid">${images.map((img) => `<img src="${escHtml(img)}" class="profile-photo-thumb" alt="Campaign" onclick="event.stopPropagation(); openPhotoViewer('${escHtml(img)}', '${escHtml(campaign.name)}')">`).join('')}</div>`
      : '';
  const vaccinesHtml =
    vaccines.length > 0
      ? vaccines.map((vaccine) => `<span class="profile-service-tag"><i class="fas fa-syringe"></i> ${escHtml(vaccine)}</span>`).join('')
      : `<span style="color:var(--gray-400);font-size:0.85rem;">No vaccines listed</span>`;
  const cleanPhone = String(campaign.phone || '').replace(/\s/g, '');
  const locationParts = [campaign.upazila, campaign.district, campaign.division].filter(Boolean).join(', ');
  const toggleActionBtn = isActive
    ? `<button type="button" class="profile-btn-secondary" style="border-color:#FCD34D;background:var(--warning-light);color:#B45309;" onclick="adminToggleDirectoryStatus('campaign', '${escHtml(campaign.id)}', false, true)"><i class="fas fa-ban"></i> Deactivate Campaign</button>`
    : `<button type="button" class="profile-btn-primary" style="background:var(--success);box-shadow:0 4px 15px rgba(16,185,129,0.3);" onclick="adminToggleDirectoryStatus('campaign', '${escHtml(campaign.id)}', true, true)"><i class="fas fa-check-circle"></i> Activate Campaign</button>`;
  const callBtn = cleanPhone
    ? `<button type="button" class="profile-btn-secondary" onclick="window.open('tel:${escHtml(cleanPhone)}')"><i class="fas fa-phone"></i> Call</button>`
    : '';
  const deleteBtn = `<button type="button" class="profile-btn-secondary" style="flex:0 0 auto;padding:0.75rem 1rem;border-color:#FECACA;background:var(--danger-light);color:var(--danger);" onclick="confirmDeleteAdminCampaign('${escHtml(campaign.id)}', '${escHtml(campaign.name)}')" title="Delete Campaign"><i class="fas fa-trash"></i></button>`;

  const profileHtml = `
    <div class="profile-hero" style="background: linear-gradient(135deg, var(--primary) 0%, #FF8E72 50%, var(--secondary) 100%); height: 150px;"><div class="profile-hero-pattern"></div></div>
    <div class="profile-avatar-wrap">
      <div class="profile-avatar clinic-avatar" style="display: flex; align-items: center; justify-content: center; background: var(--primary-gradient); color: var(--white); font-size: 2.5rem;"><i class="fas fa-bullhorn"></i></div>
      <div class="profile-name-section">
        <div class="profile-name">${escHtml(campaign.name)}</div>
        <div class="profile-subtitle">
          <span class="campaign-status-badge ${escHtml(campaign.status || 'upcoming')}"><i class="fas fa-clock"></i> ${statusText}</span>
          <span style="margin-left: 0.5rem; display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.78rem; font-weight: 700; color: var(--primary); background: var(--primary-light); padding: 0.2rem 0.6rem; border-radius: 50px;"><i class="fas ${typeIcon}"></i> ${typeLabel}</span>
          ${isActive ? '' : `<span class="history-status-badge overdue" style="margin-left:0.5rem;">Deactivated</span>`}
        </div>
      </div>
    </div>
    <div class="profile-actions">${toggleActionBtn}${callBtn}${deleteBtn}</div>
    <div class="profile-info">
      <div class="profile-info-row"><i class="fas fa-building"></i><span><strong>Organizer:</strong> ${escHtml(campaign.organizer || '')}</span></div>
      ${campaign.address ? `<div class="profile-info-row"><i class="fas fa-map-marker-alt"></i><span>${escHtml(campaign.address)}</span></div>` : ''}
      ${campaign.phone ? `<div class="profile-info-row"><i class="fas fa-phone"></i><span><strong>${escHtml(campaign.phone)}</strong></span></div>` : ''}
      ${campaign.email ? `<div class="profile-info-row"><i class="fas fa-envelope"></i><span>${escHtml(campaign.email)}</span></div>` : ''}
      <div class="profile-info-row"><i class="fas fa-calendar-alt"></i><span><strong>Duration:</strong> ${formatDate(campaign.startDate)} - ${formatDate(campaign.endDate || campaign.startDate)}</span></div>
      ${(campaign.startTime || campaign.endTime) ? `<div class="profile-info-row"><i class="fas fa-clock"></i><span><strong>Time:</strong> ${escHtml(campaign.startTime || '')}${campaign.endTime ? ` - ${escHtml(campaign.endTime)}` : ''}</span></div>` : ''}
      <div class="profile-info-row"><i class="fas fa-paw"></i><span><strong>Target Pets:</strong> ${escHtml(campaign.targetPets || 'All Pets')}</span></div>
      ${locationParts ? `<div class="profile-info-row"><i class="fas fa-map"></i><span><strong>Location:</strong> ${escHtml(locationParts)}</span></div>` : ''}
    </div>
    ${imagesHtml ? `<div class="profile-divider"></div><div class="profile-section-title">Photos</div>` + imagesHtml : ''}
    <div class="profile-divider"></div>
    <div class="profile-section-title">Vaccines Offered</div>
    <div class="profile-services-wrap">${vaccinesHtml}</div>
    ${campaign.description ? `<div class="profile-divider"></div><div class="profile-section-title">Description</div><div style="font-size: 0.88rem; color: var(--gray-600); font-weight: 500; line-height: 1.5; padding: 0 1.25rem;">${escHtml(campaign.description)}</div>` : ''}
  `;

  openAdminModal('Campaign Details', profileHtml, { fullBleed: true });
}

// ---- Admin Settings Modals (App Branding, About, Privacy, Terms, Contact, Tickets, Account) ----
type AdminSettingSection = 'branding' | 'about' | 'privacy' | 'terms' | 'contact' | 'tickets' | 'profile' | 'account';

let admEditAboutFeatures: SiteSettingFeatureItem[] = [];
let admEditPrivacySections: SiteSettingSectionItem[] = [];
let admEditTermsSections: SiteSettingSectionItem[] = [];

function updateAdminAppLogoPreview(): void {
  const preview = document.getElementById('admAppLogoPreview');
  const valInput = document.getElementById('admAppLogoVal') as HTMLInputElement | null;
  if (!preview || !valInput) return;
  const imgUrl = valInput.value.trim();
  if (imgUrl) {
    preview.innerHTML = `<img src="${escHtml(imgUrl)}" alt="App logo preview" style="width:100%;height:100%;object-fit:contain;padding:4px;background:var(--white);border-radius:12px;">`;
  } else {
    preview.innerHTML = `<i class="fas fa-syringe" style="font-size:1.25rem;color:var(--primary);"></i>`;
  }
}

function handleAdminAppLogoUpload(input: HTMLInputElement): void {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please select a valid image file', 'error');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 320;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/png');
        const valInput = document.getElementById('admAppLogoVal') as HTMLInputElement | null;
        if (valInput) valInput.value = compressed;
        updateAdminAppLogoPreview();
        input.value = '';
      }
    };
    img.onerror = () => {
      input.value = '';
      showToast('Could not read the selected logo image', 'error');
    };
    img.src = String(reader.result || '');
  };
  reader.onerror = () => {
    input.value = '';
    showToast('Could not read the selected logo image', 'error');
  };
  reader.readAsDataURL(file);
}

function clearAdminAppLogo(): void {
  const valInput = document.getElementById('admAppLogoVal') as HTMLInputElement | null;
  const fileInput = document.getElementById('admAppLogoFile') as HTMLInputElement | null;
  if (valInput) valInput.value = '';
  if (fileInput) fileInput.value = '';
  updateAdminAppLogoPreview();
}

function syncAdmFeatureInputsFromDom(): void {
  admEditAboutFeatures = admEditAboutFeatures.map((item, idx) => {
    const t = document.getElementById(`admFeatTitle_${idx}`) as HTMLInputElement | null;
    const d = document.getElementById(`admFeatDesc_${idx}`) as HTMLTextAreaElement | null;
    return {
      title: t ? t.value : item.title,
      desc: d ? d.value : item.desc,
    };
  });
}

function renderAdmAboutFeatureRows(): string {
  return admEditAboutFeatures
    .map(
      (f, idx) => `
      <div class="admin-setting-repeater-row">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.45rem;">
          <span style="font-size:0.78rem;font-weight:800;color:var(--dark);">Feature #${idx + 1}</span>
          ${
            admEditAboutFeatures.length > 1
              ? `<button type="button" class="admin-action-btn danger" style="padding:0.25rem 0.55rem;font-size:0.72rem;" onclick="adminRemoveAboutFeatureRow(${idx})"><i class="fas fa-trash"></i> Remove</button>`
              : ''
          }
        </div>
        <div class="inline-form-group" style="margin-bottom:0.45rem;">
          <input type="text" class="inline-form-input" id="admFeatTitle_${idx}" value="${escHtml(f.title)}" placeholder="Feature title">
        </div>
        <textarea class="review-textarea" id="admFeatDesc_${idx}" style="min-height:64px;margin-bottom:0;" placeholder="Short feature description">${escHtml(f.desc)}</textarea>
      </div>`
    )
    .join('');
}

function adminAddAboutFeatureRow(): void {
  syncAdmFeatureInputsFromDom();
  admEditAboutFeatures.push({ title: '', desc: '' });
  const container = document.getElementById('admAboutFeaturesWrap');
  if (container) container.innerHTML = renderAdmAboutFeatureRows();
}

function adminRemoveAboutFeatureRow(idx: number): void {
  syncAdmFeatureInputsFromDom();
  if (admEditAboutFeatures.length <= 1) return;
  admEditAboutFeatures.splice(idx, 1);
  const container = document.getElementById('admAboutFeaturesWrap');
  if (container) container.innerHTML = renderAdmAboutFeatureRows();
}

function syncAdmSectionInputsFromDom(kind: 'privacy' | 'terms'): void {
  const arr = kind === 'privacy' ? admEditPrivacySections : admEditTermsSections;
  const updated = arr.map((sec, idx) => {
    const t = document.getElementById(`admSecTitle_${kind}_${idx}`) as HTMLInputElement | null;
    const b = document.getElementById(`admSecBody_${kind}_${idx}`) as HTMLTextAreaElement | null;
    return {
      title: t ? t.value : sec.title,
      body: b ? b.value : sec.body,
    };
  });
  if (kind === 'privacy') admEditPrivacySections = updated;
  else admEditTermsSections = updated;
}

function renderAdmDocSectionRows(kind: 'privacy' | 'terms'): string {
  const arr = kind === 'privacy' ? admEditPrivacySections : admEditTermsSections;
  return arr
    .map(
      (sec, idx) => `
      <div class="admin-setting-repeater-row">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.45rem;">
          <span style="font-size:0.78rem;font-weight:800;color:var(--dark);">Section #${idx + 1}</span>
          ${
            arr.length > 1
              ? `<button type="button" class="admin-action-btn danger" style="padding:0.25rem 0.55rem;font-size:0.72rem;" onclick="adminRemoveSectionRow('${kind}', ${idx})"><i class="fas fa-trash"></i> Remove</button>`
              : ''
          }
        </div>
        <div class="inline-form-group" style="margin-bottom:0.45rem;">
          <input type="text" class="inline-form-input" id="admSecTitle_${kind}_${idx}" value="${escHtml(sec.title)}" placeholder="Section heading (e.g. 1. Data Collection)">
        </div>
        <textarea class="review-textarea" id="admSecBody_${kind}_${idx}" style="min-height:76px;margin-bottom:0;" placeholder="Section content">${escHtml(sec.body)}</textarea>
      </div>`
    )
    .join('');
}

function adminAddSectionRow(kind: 'privacy' | 'terms'): void {
  syncAdmSectionInputsFromDom(kind);
  const arr = kind === 'privacy' ? admEditPrivacySections : admEditTermsSections;
  arr.push({ title: `${arr.length + 1}. New Section`, body: '' });
  const container = document.getElementById(`admSectionsWrap_${kind}`);
  if (container) container.innerHTML = renderAdmDocSectionRows(kind);
}

function adminRemoveSectionRow(kind: 'privacy' | 'terms', idx: number): void {
  syncAdmSectionInputsFromDom(kind);
  const arr = kind === 'privacy' ? admEditPrivacySections : admEditTermsSections;
  if (arr.length <= 1) return;
  arr.splice(idx, 1);
  const container = document.getElementById(`admSectionsWrap_${kind}`);
  if (container) container.innerHTML = renderAdmDocSectionRows(kind);
}

function openAdminSettingModal(section: AdminSettingSection): void {
  if (section === 'branding') {
    const existingLogo = siteSettings.appLogo || '';
    openAdminModal(
      'App Branding & Registration',
      `
        <div class="inline-form-group">
          <label class="inline-form-label">App Logo (Optional)</label>
          <div class="pet-avatar-upload-card">
            <div id="admAppLogoPreview" style="width:60px;height:60px;border-radius:14px;background:var(--primary-light);display:flex;align-items:center;justify-content:center;flex-shrink:0;border:2px solid var(--white);box-shadow:var(--shadow-sm);overflow:hidden;">
              ${
                existingLogo
                  ? `<img src="${escHtml(existingLogo)}" alt="App logo preview" style="width:100%;height:100%;object-fit:contain;padding:4px;background:var(--white);">`
                  : `<i class="fas fa-syringe" style="font-size:1.25rem;color:var(--primary);"></i>`
              }
            </div>
            <div class="pet-avatar-upload-actions">
              <input type="hidden" id="admAppLogoVal" value="${escHtml(existingLogo)}">
              <input type="file" id="admAppLogoFile" accept="image/*" style="display:none;" onchange="handleAdminAppLogoUpload(this)">
              <div class="pet-avatar-btn-row">
                <label for="admAppLogoFile" class="pet-upload-btn" style="cursor:pointer;"><i class="fas fa-camera"></i> Upload Logo</label>
                <button type="button" class="pet-reset-btn" onclick="clearAdminAppLogo()"><i class="fas fa-times"></i> Remove</button>
              </div>
              <div style="font-size:0.75rem;color:var(--gray-500);font-weight:500;">Updates User header, Sign-in &amp; Admin Console.</div>
            </div>
          </div>
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Application Name *</label>
          <input type="text" class="inline-form-input" id="admSetAppName" value="${escHtml(siteSettings.appName)}" placeholder="AniMed+">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">App Tagline / Subtitle *</label>
          <input type="text" class="inline-form-input" id="admSetAppSub" value="${escHtml(siteSettings.appSubtitle)}" placeholder="Keep your pet protected">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">PDF Certificate Registry Label</label>
          <input type="text" class="inline-form-input" id="admSetPdfLabel" value="${escHtml(siteSettings.pdfRegistryLabel)}" placeholder="Official Digital Veterinary Immunization Registry">
        </div>
        <label class="admin-toggle-row" style="cursor:pointer;">
          <div>
            <div style="font-weight:800;font-size:0.88rem;color:var(--dark);">Allow Public User Sign Up</div>
            <div style="font-size:0.75rem;color:var(--gray-500);font-weight:500;">When disabled, only existing users or admin-created accounts can sign in.</div>
          </div>
          <input type="checkbox" id="admSetAllowReg" style="width:20px;height:20px;accent-color:var(--primary);cursor:pointer;" ${siteSettings.allowRegistration ? 'checked' : ''}>
        </label>
        <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
          <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
          <button type="button" class="btn-primary-full" onclick="saveAdminSiteSettingsSection('branding')" style="flex:1;">Save Branding</button>
        </div>
      `
    );
    return;
  }

  if (section === 'contact') {
    openAdminModal(
      'Contact & Support Info',
      `
        <div class="inline-form-group">
          <label class="inline-form-label">Support Email</label>
          <input type="email" class="inline-form-input" id="admSetContactEmail" value="${escHtml(siteSettings.contactEmail)}" placeholder="support@animedplus.com">
        </div>
        <div class="admin-form-grid-2">
          <div class="inline-form-group">
            <label class="inline-form-label">WhatsApp Number</label>
            <input type="text" class="inline-form-input" id="admSetContactWhatsapp" value="${escHtml(siteSettings.contactWhatsapp)}" placeholder="+880 1700-000000">
          </div>
          <div class="inline-form-group">
            <label class="inline-form-label">Contact Phone</label>
            <input type="text" class="inline-form-input" id="admSetContactPhone" value="${escHtml(siteSettings.contactPhone)}" placeholder="+880 1700-000000">
          </div>
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Facebook Page URL</label>
          <input type="text" class="inline-form-input" id="admSetContactFacebook" value="${escHtml(siteSettings.contactFacebook)}" placeholder="https://facebook.com/animedplus">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Office Address</label>
          <input type="text" class="inline-form-input" id="admSetContactAddress" value="${escHtml(siteSettings.contactAddress)}" placeholder="Dhaka, Bangladesh">
        </div>
        <div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
          <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
          <button type="button" class="btn-primary-full" onclick="saveAdminSiteSettingsSection('contact')" style="flex:1;">Save Contact</button>
        </div>
      `
    );
    return;
  }

  if (section === 'about') {
    admEditAboutFeatures = (siteSettings.aboutFeatures || []).map((f) => ({ ...f }));
    openAdminModal(
      'Edit About Us Page',
      `
        <div class="inline-form-group">
          <label class="inline-form-label">About Hero Title *</label>
          <input type="text" class="inline-form-input" id="admSetAboutTitle" value="${escHtml(siteSettings.aboutTitle)}">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">About Hero Subtitle</label>
          <input type="text" class="inline-form-input" id="admSetAboutSub" value="${escHtml(siteSettings.aboutSubtitle)}">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Our Mission *</label>
          <textarea class="review-textarea" id="admSetAboutMission" style="min-height:90px;margin-bottom:0;">${escHtml(siteSettings.aboutMission)}</textarea>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin:0.65rem 0 0.45rem;">
          <label class="inline-form-label" style="margin-bottom:0;">Feature Highlights</label>
          <button type="button" class="admin-action-btn primary" style="padding:0.3rem 0.65rem;font-size:0.74rem;" onclick="adminAddAboutFeatureRow()"><i class="fas fa-plus"></i> Add Feature</button>
        </div>
        <div id="admAboutFeaturesWrap">${renderAdmAboutFeatureRows()}</div>
        <div class="inline-form-group" style="margin-top:0.55rem;">
          <label class="inline-form-label">Standards Section Title</label>
          <input type="text" class="inline-form-input" id="admSetAboutStdTitle" value="${escHtml(siteSettings.aboutStandardsTitle)}">
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label">Standards Section Text</label>
          <textarea class="review-textarea" id="admSetAboutStdText" style="min-height:76px;margin-bottom:0;">${escHtml(siteSettings.aboutStandardsText)}</textarea>
        </div>
        <div style="display:flex;gap:0.65rem;margin-top:0.75rem;">
          <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
          <button type="button" class="btn-primary-full" onclick="saveAdminSiteSettingsSection('about')" style="flex:1;">Save About Us</button>
        </div>
      `
    );
    return;
  }

  if (section === 'privacy' || section === 'terms') {
    const isPrivacy = section === 'privacy';
    if (isPrivacy) {
      admEditPrivacySections = (siteSettings.privacySections || []).map((s) => ({ ...s }));
    } else {
      admEditTermsSections = (siteSettings.termsSections || []).map((s) => ({ ...s }));
    }
    openAdminModal(
      isPrivacy ? 'Edit Privacy Policy' : 'Edit Terms & Conditions',
      `
        <div class="inline-form-group">
          <label class="inline-form-label">${isPrivacy ? 'Privacy Policy Subtitle' : 'Terms & Conditions Subtitle'}</label>
          <input type="text" class="inline-form-input" id="admSetDocSub_${section}" value="${escHtml(isPrivacy ? siteSettings.privacySubtitle : siteSettings.termsSubtitle)}">
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin:0.5rem 0 0.45rem;">
          <label class="inline-form-label" style="margin-bottom:0;">Policy Sections</label>
          <button type="button" class="admin-action-btn primary" style="padding:0.3rem 0.65rem;font-size:0.74rem;" onclick="adminAddSectionRow('${section}')"><i class="fas fa-plus"></i> Add Section</button>
        </div>
        <div id="admSectionsWrap_${section}">${renderAdmDocSectionRows(section)}</div>
        <div style="display:flex;gap:0.65rem;margin-top:0.75rem;">
          <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
          <button type="button" class="btn-primary-full" onclick="saveAdminSiteSettingsSection('${section}')" style="flex:1;">Save ${isPrivacy ? 'Privacy Policy' : 'Terms'}</button>
        </div>
      `
    );
    return;
  }

  if (section === 'tickets') {
    const ticketsHtml =
      adminState.supportTickets.length === 0
        ? `
          <div class="empty-state" style="padding:2rem 1rem;">
            <i class="fas fa-inbox"></i>
            <div class="empty-title">No support tickets yet</div>
            <div class="empty-desc">User help requests will appear here.</div>
          </div>
        `
        : adminState.supportTickets
            .map((t) => {
              const badgeCls = t.status === 'resolved' ? 'completed' : t.status === 'in_progress' ? 'running' : 'scheduled';
              return `
                <div class="qr-vet-card" style="margin-bottom:0.75rem;">
                  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.4rem;">
                    <div style="min-width:0;">
                      <div style="font-weight:800;font-size:0.92rem;color:var(--dark);">${escHtml(t.reason)}</div>
                      <div style="font-size:0.76rem;color:var(--gray-500);font-weight:600;margin-top:0.12rem;">${escHtml(t.ownerName)} (${escHtml(t.ownerEmail)}) · ${escHtml(t.createdAt)}</div>
                    </div>
                    <span class="history-status-badge ${badgeCls}">${escHtml(t.status.replace('_', ' '))}</span>
                  </div>
                  <p style="font-size:0.84rem;color:var(--gray-600);font-weight:500;line-height:1.5;margin-bottom:0.65rem;">${escHtml(t.message)}</p>
                  <div style="display:flex;align-items:center;justify-content:flex-end;">
                    <select class="inline-form-input" style="height:36px;padding:0 0.7rem;width:auto;font-size:0.8rem;" onchange="adminChangeSupportTicketStatus('${escHtml(t.id)}', this.value)">
                      <option value="open" ${t.status === 'open' ? 'selected' : ''}>Open</option>
                      <option value="in_progress" ${t.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                      <option value="resolved" ${t.status === 'resolved' ? 'selected' : ''}>Resolved</option>
                    </select>
                  </div>
                </div>
              `;
            })
            .join('');

    openAdminModal(
      `User Support Tickets (${adminState.supportTickets.length})`,
      `
        <div>${ticketsHtml}</div>
        <div style="margin-top:0.75rem;">
          <button type="button" class="btn-primary-full" onclick="closeAdminModal()">Close</button>
        </div>
      `
    );
    return;
  }

  if (section === 'profile') {
    openAdminModal(
      'Edit Profile',
      `
        <div class="inline-form-group">
          <label class="inline-form-label" for="admProfName">Admin Display Name *</label>
          <input type="text" class="inline-form-input" id="admProfName" value="${escHtml(adminState.admin?.name || 'Admin')}">
        </div>
        <div class="inline-form-group" style="margin-bottom:1.15rem;">
          <label class="inline-form-label" for="admProfEmail">Admin Email *</label>
          <input type="email" class="inline-form-input" id="admProfEmail" value="${escHtml(adminState.admin?.email || '')}">
        </div>
        <div style="display:flex;gap:0.65rem;">
          <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
          <button type="button" class="btn-primary-full" onclick="saveAdminProfileSettings()" style="flex:1.2;">Save Profile</button>
        </div>
      `
    );
    return;
  }

  if (section === 'account') {
    openAdminModal(
      'Admin Account & Password',
      `
        <div class="inline-form-group">
          <label class="inline-form-label" for="admPassCur">Current Password *</label>
          <div class="password-input-wrap">
            <input type="password" class="inline-form-input" id="admPassCur" placeholder="Enter current password" autocomplete="current-password">
            <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('admPassCur', this)"><i class="fas fa-eye"></i></button>
          </div>
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label" for="admPassNew">New Password (min 6 chars) *</label>
          <div class="password-input-wrap">
            <input type="password" class="inline-form-input" id="admPassNew" placeholder="Enter new password" autocomplete="new-password">
            <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('admPassNew', this)"><i class="fas fa-eye"></i></button>
          </div>
        </div>
        <div class="inline-form-group" style="margin-bottom:1.15rem;">
          <label class="inline-form-label" for="admPassConfirm">Confirm New Password *</label>
          <div class="password-input-wrap">
            <input type="password" class="inline-form-input" id="admPassConfirm" placeholder="Re-enter new password" autocomplete="new-password" onkeydown="if(event.key==='Enter')saveAdminPasswordSettings()">
            <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('admPassConfirm', this)"><i class="fas fa-eye"></i></button>
          </div>
        </div>
        <div style="display:flex;gap:0.65rem;">
          <button type="button" class="btn-secondary-full" onclick="closeAdminModal()" style="flex:1;">Cancel</button>
          <button type="button" class="btn-primary-full" onclick="saveAdminPasswordSettings()" style="flex:1.2;"><i class="fas fa-save" style="margin-right:0.4rem;"></i>Update Password</button>
        </div>
      `
    );
    return;
  }
}

async function saveAdminSiteSettingsSection(section: 'branding' | 'about' | 'privacy' | 'terms' | 'contact'): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const payload: Partial<SiteSettingsData> = {};
      if (section === 'branding') {
        const appName = ((document.getElementById('admSetAppName') as HTMLInputElement | null)?.value || '').trim();
        const appSubtitle = ((document.getElementById('admSetAppSub') as HTMLInputElement | null)?.value || '').trim();
        const pdfRegistryLabel = ((document.getElementById('admSetPdfLabel') as HTMLInputElement | null)?.value || '').trim();
        const appLogo = ((document.getElementById('admAppLogoVal') as HTMLInputElement | null)?.value || '').trim();
        const allowRegistration = Boolean((document.getElementById('admSetAllowReg') as HTMLInputElement | null)?.checked);
        if (!appName) {
          showToast('Application name is required', 'error');
          return;
        }
        payload.appName = appName;
        payload.appSubtitle = appSubtitle || 'Keep your pet protected';
        payload.pdfRegistryLabel = pdfRegistryLabel || 'Official Digital Veterinary Immunization Registry';
        payload.appLogo = appLogo || null;
        payload.allowRegistration = allowRegistration;
      } else if (section === 'contact') {
        payload.contactEmail = ((document.getElementById('admSetContactEmail') as HTMLInputElement | null)?.value || '').trim();
        payload.contactWhatsapp = ((document.getElementById('admSetContactWhatsapp') as HTMLInputElement | null)?.value || '').trim();
        payload.contactFacebook = ((document.getElementById('admSetContactFacebook') as HTMLInputElement | null)?.value || '').trim();
        payload.contactPhone = ((document.getElementById('admSetContactPhone') as HTMLInputElement | null)?.value || '').trim();
        payload.contactAddress = ((document.getElementById('admSetContactAddress') as HTMLInputElement | null)?.value || '').trim();
      } else if (section === 'about') {
        syncAdmFeatureInputsFromDom();
        const aboutTitle = ((document.getElementById('admSetAboutTitle') as HTMLInputElement | null)?.value || '').trim();
        const aboutMission = ((document.getElementById('admSetAboutMission') as HTMLTextAreaElement | null)?.value || '').trim();
        if (!aboutTitle || !aboutMission) {
          showToast('About title and mission text are required', 'error');
          return;
        }
        payload.aboutTitle = aboutTitle;
        payload.aboutSubtitle = ((document.getElementById('admSetAboutSub') as HTMLInputElement | null)?.value || '').trim();
        payload.aboutMission = aboutMission;
        payload.aboutFeatures = admEditAboutFeatures.filter((f) => f.title.trim() || f.desc.trim());
        payload.aboutStandardsTitle = ((document.getElementById('admSetAboutStdTitle') as HTMLInputElement | null)?.value || '').trim();
        payload.aboutStandardsText = ((document.getElementById('admSetAboutStdText') as HTMLTextAreaElement | null)?.value || '').trim();
      } else if (section === 'privacy') {
        syncAdmSectionInputsFromDom('privacy');
        payload.privacySubtitle = ((document.getElementById('admSetDocSub_privacy') as HTMLInputElement | null)?.value || '').trim();
        payload.privacySections = admEditPrivacySections.filter((s) => s.title.trim() || s.body.trim());
      } else if (section === 'terms') {
        syncAdmSectionInputsFromDom('terms');
        payload.termsSubtitle = ((document.getElementById('admSetDocSub_terms') as HTMLInputElement | null)?.value || '').trim();
        payload.termsSections = admEditTermsSections.filter((s) => s.title.trim() || s.body.trim());
      }

      const res = await adminApiJson<{ siteSettings: SiteSettingsData }>('/api/admin/site-settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res.siteSettings) applySiteSettings(res.siteSettings);
      clearClientCache();
      closeAdminModal();
      renderAdminConsole();
      showToast('Settings saved & published!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

async function saveAdminProfileSettings(): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('admProfName') as HTMLInputElement | null)?.value || '').trim();
      const email = ((document.getElementById('admProfEmail') as HTMLInputElement | null)?.value || '').trim();
      if (!name || !email) {
        showToast('Admin name and email are required', 'error');
        return;
      }
      const res = await adminApiJson<{ admin: { id: string; name: string; email: string; role: string } }>('/api/admin/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, email }),
      });
      if (res.admin) {
        adminState.admin = res.admin;
      }
      closeAdminModal();
      renderAdminConsole();
      showToast('Admin profile updated!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

async function saveAdminPasswordSettings(): Promise<void> {
  const btn = document.querySelector('#adminModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const currentPassword = (document.getElementById('admPassCur') as HTMLInputElement | null)?.value || '';
      const newPassword = (document.getElementById('admPassNew') as HTMLInputElement | null)?.value || '';
      const confirmPassword = (document.getElementById('admPassConfirm') as HTMLInputElement | null)?.value || '';
      if (!currentPassword) {
        showToast('Please enter your current password', 'error');
        return;
      }
      if (newPassword.length < 6) {
        showToast('New password must be at least 6 characters', 'error');
        return;
      }
      if (newPassword !== confirmPassword) {
        showToast('New password and confirmation do not match', 'error');
        return;
      }
      const res = await adminApiJson<{ admin: { id: string; name: string; email: string; role: string } }>('/api/admin/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: adminState.admin?.name || 'Admin',
          email: adminState.admin?.email || '',
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      if (res.admin) {
        adminState.admin = res.admin;
      }
      closeAdminModal();
      showToast('Password updated successfully!', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openAdminLogoutModal(): void {
  const overlay = document.getElementById('adminLogoutOverlay');
  if (!overlay) return;
  overlay.classList.remove('closing');
  overlay.classList.add('active');
}

function closeAdminLogoutModal(): void {
  const overlay = document.getElementById('adminLogoutOverlay');
  if (!overlay || !overlay.classList.contains('active') || overlay.classList.contains('closing')) return;
  overlay.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
  }, 250);
}

async function confirmAdminLogoutModal(): Promise<void> {
  const btn = document.getElementById('adminLogoutConfirmBtn') as HTMLButtonElement | null;
  await withButtonSpinner(btn, async () => {
    closeAdminLogoutModal();
    await adminLogout();
  });
}

async function adminChangeSupportTicketStatus(ticketId: string, status: string): Promise<void> {
  try {
    await adminApiJson(`/api/admin/support-tickets/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const t = adminState.supportTickets.find((x) => x.id === ticketId);
    if (t) t.status = status;
    openAdminSettingModal('tickets');
    renderAdminConsole();
    showToast(`Ticket marked as ${status.replace('_', ' ')}`, 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

// ==================== DOCTOR WORKSPACE & CLINICAL PANEL ====================
interface DoctorPetHistoryEntry {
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
}

interface DoctorPatientPet {
  id: string;
  ownerId: string;
  name: string;
  species: string;
  breed: string;
  gender: string;
  dateOfBirth: string;
  microchip: string;
  avatar: string;
  history: DoctorPetHistoryEntry[];
}

interface DoctorAppointmentEntry {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  ownerLocation: string;
  ownerAvatar: string;
  status: string;
  date: string;
  pets: DoctorPatientPet[];
}

interface DoctorWorkspaceState {
  authenticated: boolean;
  doctor: {
    id: string;
    clinicId: string;
    clinicName: string;
    clinicAddress: string;
    clinicPhone: string;
    name: string;
    avatar: string;
    specialty: string;
    degree: string;
    university: string;
    experience: string;
    rating: number;
    totalReviews: number;
    status: 'available' | 'busy' | 'offline';
    isActive: boolean;
    whatsapp: string;
    facebook: string;
    email: string;
    about: string;
  } | null;
  metrics: {
    totalAppointments: number;
    upcomingCount: number;
    completedCount: number;
    cancelledCount: number;
    uniqueOwnersCount: number;
    uniquePetsCount: number;
    totalReviews: number;
    avgRating: number;
  } | null;
  appointments: DoctorAppointmentEntry[];
  reviews: Array<{
    id: number;
    name: string;
    avatar: string;
    date: string;
    rating: number;
    text: string;
  }>;
  vaccines: Array<{
    id: string;
    name: string;
    targetSpecies: string[];
    minAgeDays: number;
    totalDoses: number;
    intervalDays?: number;
    doseIntervals?: number[];
    validityPeriod: string;
    manufacturers: Array<{
      id: string;
      name: string;
      tradeName: string;
      code: string;
      logo?: string | null;
      brandPhoto?: string | null;
      minAgeDays: number;
      totalDoses: number;
      intervalDays?: number;
      doseIntervals?: number[];
      validityPeriod: string;
    }>;
  }>;
  clinics: Array<{ id: string; name: string; address: string; division: string }>;
  activeTab: 'appointments' | 'verify' | 'reviews' | 'settings';
  aptFilter: 'all' | 'upcoming' | 'completed' | 'cancelled';
  aptSearch: string;
  verifyTokenInput: string;
  verifiedData: any | null;
  verifyError: string | null;
}

const doctorState: DoctorWorkspaceState = {
  authenticated: false,
  doctor: null,
  metrics: null,
  appointments: [],
  reviews: [],
  vaccines: [],
  clinics: [],
  activeTab: 'appointments',
  aptFilter: 'all',
  aptSearch: '',
  verifyTokenInput: '',
  verifiedData: null,
  verifyError: null,
};

let doctorModalCloseTimer: number | null = null;

function openDoctorSidebar(): void {
  document.getElementById('doctorSidebarOverlay')?.classList.add('active');
  document.getElementById('doctorSidebar')?.classList.add('active');
}

function closeDoctorSidebar(): void {
  document.getElementById('doctorSidebarOverlay')?.classList.remove('active');
  document.getElementById('doctorSidebar')?.classList.remove('active');
}

function syncDoctorNavHighlight(): void {
  const activeTab = doctorState.activeTab;
  document.querySelectorAll('.doctor-nav-link, .doctor-bottom-item').forEach((el) => {
    const tab = el.getAttribute('data-doctor-tab');
    el.classList.toggle('active', tab === activeTab);
  });
  const doc = doctorState.doctor;
  const sName = document.getElementById('doctorSidebarName');
  if (sName) sName.textContent = doc?.name || 'Doctor';
  const sClinic = document.getElementById('doctorSidebarClinic');
  if (sClinic) sClinic.textContent = doc?.clinicName || doc?.specialty || 'Veterinary Practice';
  const sAvatar = document.getElementById('doctorSidebarAvatar') as HTMLImageElement | null;
  if (sAvatar && doc?.avatar) sAvatar.src = doc.avatar;

  const hTitle = document.getElementById('doctorHeaderTitle');
  if (hTitle) hTitle.textContent = doc?.name || 'Doctor Workspace';
  const hSub = document.getElementById('doctorHeaderSub');
  if (hSub) hSub.textContent = doc?.clinicName || siteSettings.appName || 'Veterinary Care';
}

async function refreshDoctorWorkspace(): Promise<boolean> {
  try {
    const data = await doctorApiJson<any>('/api/doctor/bootstrap');
    if (data.devDoctorHint) cachedDevDoctorHint = data.devDoctorHint;
    if (Array.isArray(data.clinics)) {
      cachedDoctorAuthClinics = data.clinics;
      doctorState.clinics = data.clinics;
    }
    if (data.siteSettings) applySiteSettings(data.siteSettings);

    if (!data.authenticated || !data.doctor) {
      doctorState.authenticated = false;
      doctorState.doctor = null;
      setStoredDoctorToken('');
      return false;
    }

    doctorState.authenticated = true;
    doctorState.doctor = data.doctor;
    doctorState.metrics = data.metrics || null;
    doctorState.appointments = Array.isArray(data.appointments) ? data.appointments : [];
    doctorState.reviews = Array.isArray(data.reviews) ? data.reviews : [];
    doctorState.vaccines = Array.isArray(data.vaccines) ? data.vaccines : [];
    if (data.sessionToken) setStoredDoctorToken(data.sessionToken);

    syncDoctorNavHighlight();
    renderDoctorWorkspace();
    return true;
  } catch (err) {
    showToast((err as Error).message, 'error');
    return false;
  }
}

function openDoctorPanel(syncHash = true): void {
  setAuthenticatedShellVisible(false);
  closeDoctorSidebar();
  document.getElementById('authPage')?.classList.remove('active');
  document.getElementById('adminPanelPage')?.classList.remove('active');
  document.getElementById('doctorPanelPage')?.classList.add('active');
  document.body.style.overflow = 'hidden';
  if (syncHash) pushHash('doctor');
  renderDoctorWorkspace();
}

function closeDoctorPanel(): void {
  closeDoctorSidebar();
  document.getElementById('doctorPanelPage')?.classList.remove('active');
  if (doctorModalCloseTimer !== null) {
    window.clearTimeout(doctorModalCloseTimer);
    doctorModalCloseTimer = null;
  }
  document.getElementById('doctorModalOverlay')?.classList.remove('active', 'closing');
  clearHashIf('doctor');
}

function openDoctorLogoutModal(): void {
  const overlay = document.getElementById('doctorLogoutOverlay');
  if (!overlay) return;
  overlay.classList.remove('closing');
  overlay.classList.add('active');
}

function closeDoctorLogoutModal(): void {
  const overlay = document.getElementById('doctorLogoutOverlay');
  if (!overlay || !overlay.classList.contains('active') || overlay.classList.contains('closing')) return;
  overlay.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
  }, 250);
}

async function confirmDoctorLogoutModal(): Promise<void> {
  const btn = document.getElementById('doctorLogoutConfirmBtn') as HTMLButtonElement | null;
  await withButtonSpinner(btn, async () => {
    closeDoctorLogoutModal();
    await doctorLogout();
  });
}

async function doctorLogout(): Promise<void> {
  try {
    await doctorApiJson('/api/doctor/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  markDoctorLoggedOut();
  doctorState.authenticated = false;
  doctorState.doctor = null;
  doctorState.activeTab = 'appointments';
  doctorState.verifiedData = null;
  doctorState.verifyError = null;
  closeDoctorPanel();
  openAuthPage('doctor-login', true);
  showToast('Logged out of Doctor Workspace', 'success');
}

function doctorSwitchTab(tab: 'appointments' | 'verify' | 'reviews' | 'settings'): void {
  doctorState.activeTab = tab;
  renderDoctorWorkspace();
}

function openDoctorModal(
  title: string,
  bodyHtml: string,
  opts?: { compact?: boolean; fullBleed?: boolean; onBackJs?: string }
): void {
  const overlay = document.getElementById('doctorModalOverlay');
  const card = document.getElementById('doctorModalCard');
  if (!overlay || !card) return;
  if (doctorModalCloseTimer !== null) {
    window.clearTimeout(doctorModalCloseTimer);
    doctorModalCloseTimer = null;
  }
  const classes = ['admin-modal-card'];
  if (opts?.compact) classes.push('compact');
  if (opts?.fullBleed) classes.push('full-bleed');
  card.className = classes.join(' ');
  const backAction = opts?.onBackJs ? opts.onBackJs : 'closeDoctorModal()';
  card.innerHTML = `
    <div class="full-page-header" style="flex-shrink:0;">
      <button type="button" class="full-page-back-btn" onclick="${backAction}" aria-label="Back"><i class="fas fa-arrow-left"></i></button>
      <div class="full-page-title">${escHtml(title)}</div>
    </div>
    <div class="admin-modal-scroll">
      <div class="admin-modal-inner">
        ${bodyHtml}
      </div>
    </div>
  `;
  overlay.classList.remove('closing');
  overlay.classList.add('active');
}

function closeDoctorModal(): void {
  const overlay = document.getElementById('doctorModalOverlay');
  if (!overlay || !overlay.classList.contains('active') || overlay.classList.contains('closing')) return;
  overlay.classList.add('closing');
  doctorModalCloseTimer = window.setTimeout(() => {
    doctorModalCloseTimer = null;
    overlay.classList.remove('active', 'closing');
  }, 280);
}

function renderDoctorWorkspace(): void {
  syncDoctorNavHighlight();
  const container = document.getElementById('doctorPanelBody');
  if (!container) return;
  if (!doctorState.doctor) {
    container.innerHTML = `<div class="empty-state"><i class="fas fa-user-md"></i><div class="empty-title">Loading workspace...</div></div>`;
    return;
  }
  if (doctorState.activeTab === 'appointments') {
    container.innerHTML = renderDoctorAppointmentsTab();
  } else if (doctorState.activeTab === 'verify') {
    container.innerHTML = renderDoctorVerifyTab();
  } else if (doctorState.activeTab === 'reviews') {
    container.innerHTML = renderDoctorReviewsTab();
  } else {
    container.innerHTML = renderDoctorSettingsTab();
  }
}

async function doctorSetAvailabilityStatus(nextStatus: 'available' | 'busy' | 'offline'): Promise<void> {
  if (!doctorState.doctor || doctorState.doctor.status === nextStatus) return;
  try {
    await doctorApiJson('/api/doctor/status', {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    doctorState.doctor.status = nextStatus;
    try {
      localStorage.removeItem(CACHE_KEYS.DIRECTORY);
    } catch {
      // ignore
    }
    renderDoctorWorkspace();
    showToast(`Availability set to ${nextStatus}`, 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function doctorSetAptFilter(filter: 'all' | 'upcoming' | 'completed' | 'cancelled'): void {
  doctorState.aptFilter = filter;
  renderDoctorWorkspace();
}

function doctorSetAptSearch(q: string): void {
  doctorState.aptSearch = q;
  const listWrap = document.getElementById('doctorAptListWrap');
  const clearBtn = document.getElementById('doctorAptSearchClear');
  if (clearBtn) clearBtn.style.display = q ? 'inline-flex' : 'none';
  if (listWrap) {
    listWrap.innerHTML = renderDoctorAppointmentsListHtml();
  } else {
    renderDoctorWorkspace();
  }
}

function doctorClearAptSearch(): void {
  const input = document.getElementById('doctorAptSearchInput') as HTMLInputElement | null;
  if (input) {
    input.value = '';
    input.focus();
  }
  doctorSetAptSearch('');
}

function getFilteredDoctorAppointments(): DoctorAppointmentEntry[] {
  const q = doctorState.aptSearch.trim().toLowerCase();
  return doctorState.appointments.filter((a) => {
    if (doctorState.aptFilter === 'upcoming' && a.status !== 'accepted' && a.status !== 'pending') return false;
    if (doctorState.aptFilter === 'completed' && a.status !== 'completed') return false;
    if (doctorState.aptFilter === 'cancelled' && a.status !== 'cancelled') return false;
    if (!q) return true;
    const petNames = a.pets.map((p) => `${p.name} ${p.species}`).join(' ');
    return `${a.id} ${a.ownerName} ${a.ownerPhone} ${a.ownerEmail} ${petNames}`.toLowerCase().includes(q);
  });
}

function formatAptStatusLabel(status: string): { label: string; cls: string } {
  if (status === 'completed') return { label: 'Completed', cls: 'completed' };
  if (status === 'cancelled') return { label: 'Cancelled', cls: 'overdue' };
  if (status === 'pending') return { label: 'Pending', cls: 'scheduled' };
  return { label: 'Upcoming', cls: 'running' };
}

function renderDoctorAppointmentsListHtml(): string {
  const list = getFilteredDoctorAppointments();
  if (list.length === 0) {
    return `
      <div class="empty-state" style="padding:2.5rem 1rem;">
        <i class="fas fa-calendar-check"></i>
        <div class="empty-title">No appointments found</div>
        <div class="empty-desc">Appointments booked with your profile will appear here.</div>
      </div>
    `;
  }
  return list
    .map((a) => {
      const badge = formatAptStatusLabel(a.status);
      const petLine =
        a.pets.length > 0
          ? a.pets.map((p) => `${p.name} (${p.species})`).join(', ')
          : 'No pets listed yet';

      return `
        <div class="doctor-apt-row" onclick="openDoctorAppointmentDetailModal('${escHtml(a.id)}')">
          <div class="doctor-apt-left">
            <img src="${escHtml(a.ownerAvatar)}" class="doctor-apt-avatar" alt="${escHtml(a.ownerName)}">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                <span class="doctor-apt-title">${escHtml(a.ownerName)}</span>
                <span class="history-status-badge ${badge.cls}">${badge.label}</span>
              </div>
              <div class="doctor-apt-meta">${formatDate(a.date)} &middot; ${escHtml(a.id)} &middot; ${escHtml(a.ownerPhone)}</div>
              <div class="doctor-apt-meta" style="color:var(--gray-600);">${escHtml(petLine)}</div>
            </div>
          </div>
          <div class="doctor-apt-actions">
            <i class="fas fa-chevron-right" style="color:var(--gray-300);font-size:0.8rem;"></i>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderDoctorAppointmentsTab(): string {
  const doc = doctorState.doctor!;
  const m = doctorState.metrics || {
    totalAppointments: 0,
    upcomingCount: 0,
    completedCount: 0,
    cancelledCount: 0,
    uniqueOwnersCount: 0,
    uniquePetsCount: 0,
    totalReviews: 0,
    avgRating: doc.rating,
  };
  return `
    <div class="doctor-header-bar">
      <div>
        <div class="admin-page-heading">Patient Schedule</div>
        <div class="admin-page-sub">${escHtml(doc.clinicName || 'Veterinary Clinic')} &middot; ${escHtml(doc.specialty)}</div>
      </div>
      <div class="doctor-status-switch" role="group" aria-label="Practice availability">
        <button type="button" class="doctor-status-btn ${doc.status === 'available' ? 'active-available' : ''}" onclick="doctorSetAvailabilityStatus('available')">Available</button>
        <button type="button" class="doctor-status-btn ${doc.status === 'busy' ? 'active-busy' : ''}" onclick="doctorSetAvailabilityStatus('busy')">Busy</button>
        <button type="button" class="doctor-status-btn ${doc.status === 'offline' ? 'active-offline' : ''}" onclick="doctorSetAvailabilityStatus('offline')">Offline</button>
      </div>
    </div>

    <div class="doctor-summary-strip">
      <div class="doctor-stat-box">
        <div class="doctor-stat-label">Upcoming</div>
        <div class="doctor-stat-value">${m.upcomingCount}</div>
      </div>
      <div class="doctor-stat-box">
        <div class="doctor-stat-label">Completed</div>
        <div class="doctor-stat-value">${m.completedCount}</div>
      </div>
      <div class="doctor-stat-box">
        <div class="doctor-stat-label">Rating</div>
        <div class="doctor-stat-value">${Number(m.avgRating || 0).toFixed(1)}</div>
      </div>
    </div>

    <div class="admin-subtabs" style="margin-bottom:0.85rem;">
      <button type="button" class="admin-subtab-btn ${doctorState.aptFilter === 'all' ? 'active' : ''}" onclick="doctorSetAptFilter('all')">All (${m.totalAppointments})</button>
      <button type="button" class="admin-subtab-btn ${doctorState.aptFilter === 'upcoming' ? 'active' : ''}" onclick="doctorSetAptFilter('upcoming')">Upcoming (${m.upcomingCount})</button>
      <button type="button" class="admin-subtab-btn ${doctorState.aptFilter === 'completed' ? 'active' : ''}" onclick="doctorSetAptFilter('completed')">Completed (${m.completedCount})</button>
      <button type="button" class="admin-subtab-btn ${doctorState.aptFilter === 'cancelled' ? 'active' : ''}" onclick="doctorSetAptFilter('cancelled')">Cancelled (${m.cancelledCount})</button>
    </div>

    <div class="admin-toolbar">
      <div class="admin-search-box">
        <i class="fas fa-search search-ico"></i>
        <input type="text" class="admin-search-input" id="doctorAptSearchInput" value="${escHtml(doctorState.aptSearch)}" placeholder="Search by owner, phone, pet name, or appointment ID..." oninput="doctorSetAptSearch(this.value)">
        <button type="button" class="admin-search-clear" id="doctorAptSearchClear" style="display:${doctorState.aptSearch ? 'inline-flex' : 'none'};" onclick="doctorClearAptSearch()" aria-label="Clear search"><i class="fas fa-times"></i></button>
      </div>
    </div>

    <div id="doctorAptListWrap">${renderDoctorAppointmentsListHtml()}</div>
  `;
}

async function doctorChangeAppointmentStatus(aptId: string, status: 'accepted' | 'completed' | 'cancelled', reopenDetail = false): Promise<void> {
  try {
    await doctorApiJson(`/api/doctor/appointments/${encodeURIComponent(aptId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await refreshDoctorWorkspace();
    if (reopenDetail) {
      openDoctorAppointmentDetailModal(aptId);
    }
    showToast(`Appointment marked as ${status}`, 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

type DoctorModalReturnTarget = { type: 'apt'; aptId: string } | { type: 'pet'; petId: string } | null;

interface DoctorDoseContext {
  petId: string;
  historyId: string | null;
  vaccineId: string;
  manufacturerId: string;
  manufacturerName: string;
  shareToken: string;
  doseIndex: number;
  viewMode: boolean;
  returnTo: DoctorModalReturnTarget;
}

let doctorDoseContext: DoctorDoseContext | null = null;

function findDoctorPatientPetById(petId: string): { pet: DoctorPatientPet; ownerName: string; ownerPhone: string } | null {
  for (const a of doctorState.appointments) {
    const p = a.pets.find((x) => x.id === petId);
    if (p) return { pet: p, ownerName: a.ownerName, ownerPhone: a.ownerPhone };
  }
  return null;
}

function findDoctorPetForAction(petId: string): { pet: DoctorPatientPet; ownerName: string; ownerPhone: string } | null {
  const fromApt = findDoctorPatientPetById(petId);
  const verified = doctorState.verifiedData;
  if (verified?.pet?.id === petId) {
    const vPet = verified.pet;
    const mappedHistory: DoctorPetHistoryEntry[] = Array.isArray(verified.records)
      ? verified.records.map((r: any) => ({
          id: r.id,
          vaccineId: r.vaccineId || '',
          vaccineName: r.vaccineName || 'Vaccine',
          manufacturerName: r.manufacturerName || '',
          givenDate: r.givenDate || null,
          nextDoseDate: r.nextDoseDate || null,
          expiryDate: r.expiryDate || null,
          status: r.status || 'completed',
          doseNumber: Number(r.doseNumber || 1),
          totalDoses: Number(r.totalDoses || 1),
          validityPeriod: r.validityPeriod || '1yr',
          doses: Array.isArray(r.doses) ? r.doses : [],
        }))
      : [];
    if (fromApt) {
      return {
        ...fromApt,
        pet: {
          ...fromApt.pet,
          history: fromApt.pet.history.length >= mappedHistory.length ? fromApt.pet.history : mappedHistory,
        },
      };
    }
    return {
      ownerName: verified.owner?.name || 'Pet Owner',
      ownerPhone: verified.owner?.phone || '',
      pet: {
        id: vPet.id,
        ownerId: vPet.ownerId || '',
        name: vPet.name || 'Pet',
        species: vPet.species || '',
        breed: vPet.breed || '',
        gender: vPet.gender || '',
        dateOfBirth: vPet.dateOfBirth || '',
        microchip: vPet.microchip || 'N/A',
        avatar: vPet.avatar || '',
        history: mappedHistory,
      },
    };
  }
  return fromApt;
}

function resolveDoctorBrandInfo(
  vaccineId?: string | null,
  manufacturerName?: string | null,
  mfgObj?: { id?: string; name?: string; tradeName?: string; logo?: string | null; brandPhoto?: string | null } | null
): { id: string; company: string; tradeName: string; displayLabel: string; logo: string | null; brandPhoto: string | null } {
  const rawName = String(mfgObj?.name || manufacturerName || '').trim();
  let company = rawName;
  let tradeName = String(mfgObj?.tradeName || '').trim();
  let logo: string | null = (mfgObj?.logo || '').trim() || null;
  let brandPhoto: string | null = (mfgObj?.brandPhoto || '').trim() || null;
  const parenMatch = rawName.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    company = parenMatch[1].trim();
    if (!tradeName) tradeName = parenMatch[2].trim();
  }
  const vac = vaccineId ? doctorState.vaccines.find((v) => v.id === vaccineId) : undefined;
  const list = vac?.manufacturers || [];
  let matchedId = String(mfgObj?.id || '');
  if (list.length > 0) {
    const rawLower = rawName.toLowerCase();
    const companyLower = company.toLowerCase();
    const tradeLower = tradeName.toLowerCase();
    const matched =
      (mfgObj?.id ? list.find((m) => m.id === mfgObj.id) : undefined) ||
      (tradeLower
        ? list.find(
            (m) =>
              m.name.trim().toLowerCase() === companyLower &&
              String(m.tradeName || '').trim().toLowerCase() === tradeLower
          )
        : undefined) ||
      list.find((m) => m.tradeName && `${m.name} (${m.tradeName})`.toLowerCase() === rawLower) ||
      list.find(
        (m) =>
          m.tradeName &&
          (m.tradeName.trim().toLowerCase() === rawLower || (tradeLower && m.tradeName.trim().toLowerCase() === tradeLower))
      ) ||
      (!tradeLower ? list.find((m) => m.name.trim().toLowerCase() === companyLower) : undefined) ||
      list.find((m) => m.name.trim().toLowerCase() === rawLower);
    if (matched) {
      matchedId = matched.id;
      company = matched.name;
      tradeName = matched.tradeName || tradeName;
      logo = (matched.logo || '').trim() || logo;
      brandPhoto = (matched.brandPhoto || '').trim() || brandPhoto;
    }
  }
  if (!logo && !brandPhoto) {
    const fallback = resolveVaccineBrandInfo(vaccineId, manufacturerName, mfgObj as any);
    company = company || fallback.company;
    tradeName = tradeName || fallback.tradeName;
    logo = fallback.logo;
    brandPhoto = fallback.brandPhoto;
  }
  const displayLabel = tradeName ? `${tradeName} (${company})` : company || 'Standard Protocol';
  return { id: matchedId, company: company || 'Standard Protocol', tradeName, displayLabel, logo, brandPhoto };
}

function getDoctorBrandScheduleSpec(
  vaccineId?: string | null,
  manufacturerName?: string | null,
  mfgObj?: { id?: string; name?: string; tradeName?: string; totalDoses?: number; minAgeDays?: number; validityPeriod?: string; intervalDays?: number; doseIntervals?: number[] } | null
): {
  id?: string;
  minAgeDays: number;
  totalDoses: number;
  validityPeriod: string;
  intervalDays: number;
  doseIntervals: number[];
} {
  const vac = vaccineId ? doctorState.vaccines.find((v) => v.id === vaccineId) : undefined;
  const mfgs = vac?.manufacturers || [];
  let matched = mfgObj?.id ? mfgs.find((m) => m.id === mfgObj.id) : undefined;
  if (!matched && manufacturerName && mfgs.length > 0) {
    const info = resolveDoctorBrandInfo(vaccineId, manufacturerName, mfgObj);
    matched =
      mfgs.find(
        (m) =>
          m.name.toLowerCase() === info.company.toLowerCase() &&
          (!info.tradeName || (m.tradeName || '').toLowerCase() === info.tradeName.toLowerCase())
      ) || mfgs.find((m) => m.name.toLowerCase() === info.company.toLowerCase());
  }
  const totalDoses = Math.max(1, Math.round(Number(mfgObj?.totalDoses ?? matched?.totalDoses ?? vac?.totalDoses ?? 1)));
  const minAgeDays = Math.max(0, Math.round(Number(mfgObj?.minAgeDays ?? matched?.minAgeDays ?? vac?.minAgeDays ?? 0)));
  const validityPeriod = String(mfgObj?.validityPeriod || matched?.validityPeriod || vac?.validityPeriod || '1yr');
  const doseIntervals = getVaccineDoseIntervalsClient({
    totalDoses,
    intervalDays: mfgObj?.intervalDays ?? matched?.intervalDays ?? vac?.intervalDays ?? 0,
    doseIntervals: mfgObj?.doseIntervals ?? matched?.doseIntervals ?? vac?.doseIntervals,
  });
  return {
    id: matched?.id || mfgObj?.id,
    minAgeDays,
    totalDoses,
    validityPeriod,
    intervalDays: doseIntervals[0] ?? 0,
    doseIntervals,
  };
}

function isDoctorHistoryExpired(item: Pick<DoctorPetHistoryEntry, 'status' | 'expiryDate'>): boolean {
  if (item.status === 'expired') return true;
  if (item.status === 'completed' && item.expiryDate) {
    const daysValid = daysFromNow(item.expiryDate);
    if (daysValid !== null && daysValid < 0) return true;
  }
  return false;
}

function getDoctorHistoryStatusInfo(item: DoctorPetHistoryEntry): {
  key: 'completed' | 'overdue' | 'scheduled' | 'running';
  icon: string;
  label: string;
  bannerClass: 'completed' | 'upcoming' | 'overdue';
  bannerIcon: string;
  bannerLabel: string;
} {
  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const totalDosesCount = item.totalDoses || item.doses?.length || 1;
  if (item.status === 'running') {
    const nextDose = item.doses?.find((d) => d.status === 'scheduled' || d.status === 'overdue');
    const hasOverdueDose = item.doses?.some((d) => d.status === 'overdue');
    const hasUpcomingDose = item.doses?.some((d) => d.status === 'scheduled');
    const isBooster = nextDose ? nextDose.doseNum === totalDosesCount && totalDosesCount > 1 : false;
    const doseLabel = nextDose ? (isBooster ? 'Booster' : ordinalLabels[nextDose.doseNum] || `${nextDose.doseNum}th`) : '';
    if (hasOverdueDose || nextDose?.status === 'overdue') {
      return {
        key: 'overdue',
        icon: 'fa-exclamation-triangle',
        label: 'Overdue',
        bannerClass: 'overdue',
        bannerIcon: 'exclamation-triangle',
        bannerLabel: doseLabel ? `${doseLabel} Dose Overdue` : 'Overdue',
      };
    }
    if (hasUpcomingDose || nextDose?.status === 'scheduled') {
      return {
        key: 'scheduled',
        icon: 'fa-calendar-alt',
        label: 'Upcoming',
        bannerClass: 'upcoming',
        bannerIcon: 'clock',
        bannerLabel: doseLabel ? `${doseLabel} Dose Upcoming` : 'Upcoming',
      };
    }
    return {
      key: 'running',
      icon: 'fa-clock',
      label: 'Running',
      bannerClass: 'upcoming',
      bannerIcon: 'clock',
      bannerLabel: 'Running',
    };
  }
  return {
    key: 'completed',
    icon: 'fa-check-circle',
    label: 'Completed',
    bannerClass: 'completed',
    bannerIcon: 'check-circle',
    bannerLabel: 'Completed',
  };
}

function buildDoctorReturnToJs(returnTo: DoctorModalReturnTarget, shareToken?: string): string {
  if (returnTo?.type === 'apt' && returnTo.aptId) {
    return `openDoctorAppointmentDetailModal('${escHtml(returnTo.aptId)}')`;
  }
  if (returnTo?.type === 'pet' && returnTo.petId) {
    return `openDoctorPetVaccinesModal('${escHtml(returnTo.petId)}', '${escHtml(shareToken || '')}')`;
  }
  return 'closeDoctorModal()';
}

function renderDoctorPetVaccinesSectionHtml(
  pet: DoctorPatientPet,
  opts: { shareToken?: string; returnTo: DoctorModalReturnTarget; sectionKey: string }
): string {
  const activeVacIds = new Set(
    pet.history
      .filter((h) => !isDoctorHistoryExpired(h))
      .map((h) => h.vaccineId)
      .filter(Boolean)
  );
  const eligibleUnstarted = doctorState.vaccines.filter(
    (v) => isVaccineForPetSpecies(v as any, pet.species) && !activeVacIds.has(v.id)
  );

  const returnArg = opts.returnTo
    ? JSON.stringify(opts.returnTo).replace(/"/g, '&quot;')
    : 'null';
  const shareArg = escHtml(opts.shareToken || '');

  const loggedHtml =
    pet.history.length === 0
      ? ''
      : `<div style="display:flex;flex-direction:column;gap:0.45rem;margin-top:0.65rem;">
          ${pet.history
            .map((h) => {
              const orig = getDoctorHistoryStatusInfo(h);
              const isExp = isDoctorHistoryExpired(h);
              const brand = resolveDoctorBrandInfo(h.vaccineId, h.manufacturerName);
              const metaBrand = brand.tradeName ? `${brand.tradeName} · ${brand.company}` : brand.company;
              const expMeta = isExp && h.expiryDate ? ` · Expired ${formatDate(h.expiryDate)}` : '';
              return `
                <div class="history-item ${orig.key}" style="margin:0;cursor:pointer;" onclick="openDoctorVaccineDoseViewModal('${escHtml(pet.id)}', { historyId: '${escHtml(h.id)}', vaccineId: '${escHtml(h.vaccineId)}', shareToken: '${shareArg}', returnTo: ${returnArg} })">
                  <div class="history-icon"><i class="fas ${orig.icon}"></i></div>
                  <div class="history-info">
                    <div class="history-name">${escHtml(h.vaccineName)}</div>
                    <div class="history-meta">${escHtml(metaBrand)} &middot; ${h.doseNumber}/${h.totalDoses} doses${expMeta}</div>
                    <div class="history-status-badges">
                      <span class="history-status-badge ${orig.key}">${orig.label}</span>
                      ${!isExp && h.status === 'running' && orig.key === 'scheduled' ? '<span class="history-status-badge running">Running</span>' : ''}
                      ${isExp ? '<span class="history-status-badge expired">Expired</span>' : ''}
                    </div>
                  </div>
                  <div class="history-arrow"><i class="fas fa-chevron-right"></i></div>
                </div>
              `;
            })
            .join('')}
        </div>`;

  let unstartedHtml = '';
  if (eligibleUnstarted.length > 0) {
    const startExpanded = pet.history.length === 0;
    const rowsHtml = eligibleUnstarted
      .map((v) => {
        const subText = `${v.totalDoses} dose${v.totalDoses > 1 ? 's' : ''} · Min age ${formatAge(v.minAgeDays)} · ${formatValidityLabel(v.validityPeriod)}`;
        return `
          <div class="history-item" style="margin:0;cursor:pointer;border-style:dashed;" onclick="openDoctorVaccineDoseViewModal('${escHtml(pet.id)}', { vaccineId: '${escHtml(v.id)}', shareToken: '${shareArg}', returnTo: ${returnArg} })">
            <div class="history-icon" style="background:var(--gray-100);color:var(--gray-500);"><i class="fas fa-syringe"></i></div>
            <div class="history-info">
              <div class="history-name">${escHtml(v.name)}</div>
              <div class="history-meta">${escHtml(subText)}</div>
              <div class="history-status-badges">
                <span class="history-status-badge" style="background:var(--gray-100);color:var(--gray-600);">Not Given</span>
              </div>
            </div>
            <div class="history-arrow"><i class="fas fa-chevron-right"></i></div>
          </div>
        `;
      })
      .join('');

    const toggleId = `docUnstarted_${opts.sectionKey}`;
    const chevronId = `docUnstartedChev_${opts.sectionKey}`;
    unstartedHtml = `
      <div style="margin-top:0.65rem;">
        <button type="button" onclick="toggleDoctorUnstartedVaccines('${escHtml(toggleId)}', '${escHtml(chevronId)}')" style="width:100%;display:flex;align-items:center;justify-content:space-between;background:var(--gray-50);border:1px solid var(--gray-200);border-radius:10px;padding:0.5rem 0.75rem;font-size:0.78rem;font-weight:700;color:var(--gray-600);cursor:pointer;">
          <span>Not Yet Administered (${eligibleUnstarted.length})</span>
          <i id="${escHtml(chevronId)}" class="fas fa-chevron-${startExpanded ? 'up' : 'down'}" style="font-size:0.72rem;color:var(--gray-400);"></i>
        </button>
        <div id="${escHtml(toggleId)}" style="display:${startExpanded ? 'flex' : 'none'};flex-direction:column;gap:0.4rem;margin-top:0.45rem;">
          ${rowsHtml}
        </div>
      </div>
    `;
  } else if (pet.history.length === 0) {
    unstartedHtml = `<div style="font-size:0.8rem;color:var(--gray-400);font-weight:600;margin-top:0.55rem;">No species-eligible vaccines configured yet.</div>`;
  }

  return `${loggedHtml}${unstartedHtml}`;
}

function toggleDoctorUnstartedVaccines(listId: string, chevronId: string): void {
  const listEl = document.getElementById(listId);
  const chevEl = document.getElementById(chevronId);
  if (!listEl) return;
  const isHidden = listEl.style.display === 'none';
  listEl.style.display = isHidden ? 'flex' : 'none';
  if (chevEl) {
    chevEl.className = `fas fa-chevron-${isHidden ? 'up' : 'down'}`;
  }
}

function openDoctorAppointmentDetailModal(aptId: string): void {
  const apt = doctorState.appointments.find((a) => a.id === aptId);
  if (!apt) return;
  const badge = formatAptStatusLabel(apt.status);
  const cleanPhone = String(apt.ownerPhone || '').replace(/[^0-9+]/g, '');

  const petsHtml =
    apt.pets.length === 0
      ? `<div class="empty-state" style="padding:1.5rem 1rem;"><i class="fas fa-paw"></i><div class="empty-title">No pets registered</div><div class="empty-desc">This owner has not added any pets yet.</div></div>`
      : apt.pets
          .map((pet, idx) => {
            const ageDays = calculateAgeInDays(pet.dateOfBirth);
            const ageStr = ageDays !== null ? formatAge(ageDays) : 'Unknown age';
            const vaccinesSection = renderDoctorPetVaccinesSectionHtml(pet, {
              returnTo: { type: 'apt', aptId: apt.id },
              sectionKey: `apt_${apt.id}_${idx}_${pet.id}`.replace(/[^a-zA-Z0-9_]/g, ''),
            });

            return `
              <div style="background:var(--white);border:1.5px solid var(--gray-200);border-radius:16px;padding:0.95rem;margin-bottom:0.75rem;">
                <div style="display:flex;align-items:center;gap:0.75rem;">
                  <img src="${escHtml(pet.avatar)}" alt="${escHtml(pet.name)}" style="width:48px;height:48px;border-radius:12px;object-fit:cover;border:1px solid var(--gray-200);flex-shrink:0;">
                  <div style="min-width:0;flex:1;">
                    <div style="font-weight:800;font-size:0.96rem;color:var(--dark);">${escHtml(pet.name)}</div>
                    <div style="font-size:0.78rem;color:var(--gray-500);font-weight:600;">${escHtml(pet.species)} &middot; ${escHtml(pet.breed)} &middot; ${escHtml(ageStr)}</div>
                    <div style="font-size:0.74rem;color:var(--gray-400);font-variant-numeric:tabular-nums;">Microchip: ${escHtml(pet.microchip || 'N/A')}</div>
                  </div>
                </div>
                ${vaccinesSection}
              </div>
            `;
          })
          .join('');

  const statusButtonsHtml = `
    <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:1rem;">
      ${apt.status !== 'completed' ? `<button type="button" class="admin-action-btn success" style="flex:1;" onclick="doctorChangeAppointmentStatus('${escHtml(apt.id)}', 'completed', true)"><i class="fas fa-check"></i> Mark Completed</button>` : ''}
      ${apt.status !== 'cancelled' ? `<button type="button" class="admin-action-btn danger" style="flex:1;" onclick="doctorChangeAppointmentStatus('${escHtml(apt.id)}', 'cancelled', true)"><i class="fas fa-times"></i> Cancel Appointment</button>` : ''}
      ${apt.status !== 'accepted' ? `<button type="button" class="admin-action-btn" style="flex:1;" onclick="doctorChangeAppointmentStatus('${escHtml(apt.id)}', 'accepted', true)"><i class="fas fa-redo"></i> Reopen</button>` : ''}
    </div>
  `;

  openDoctorModal(
    `Appointment ${apt.id}`,
    `
      <div style="background:var(--white);border:1.5px solid var(--gray-200);border-radius:18px;padding:1rem;margin-bottom:1rem;">
        <div style="display:flex;align-items:center;gap:0.85rem;margin-bottom:0.85rem;">
          <img src="${escHtml(apt.ownerAvatar)}" alt="${escHtml(apt.ownerName)}" style="width:52px;height:52px;border-radius:14px;object-fit:cover;border:1.5px solid var(--gray-100);flex-shrink:0;">
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
              <div style="font-weight:800;font-size:1.05rem;color:var(--dark);">${escHtml(apt.ownerName)}</div>
              <span class="history-status-badge ${badge.cls}">${badge.label}</span>
            </div>
            <div style="font-size:0.8rem;color:var(--gray-500);font-weight:600;margin-top:0.15rem;font-variant-numeric:tabular-nums;">Requested ${formatDate(apt.date)} &middot; ${escHtml(apt.id)}</div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0.55rem;padding-top:0.75rem;border-top:1px solid var(--gray-100);font-size:0.82rem;">
          <div>
            <div style="font-size:0.7rem;text-transform:uppercase;color:var(--gray-400);font-weight:700;">Phone</div>
            ${cleanPhone ? `<a href="tel:${escHtml(cleanPhone)}" style="color:var(--primary);font-weight:700;text-decoration:none;">${escHtml(apt.ownerPhone)}</a>` : `<span style="color:var(--gray-600);font-weight:600;">${escHtml(apt.ownerPhone)}</span>`}
          </div>
          <div>
            <div style="font-size:0.7rem;text-transform:uppercase;color:var(--gray-400);font-weight:700;">Location</div>
            <div style="color:var(--dark);font-weight:600;">${escHtml(apt.ownerLocation)}</div>
          </div>
        </div>
      </div>
      ${statusButtonsHtml}
      <div style="font-size:0.76rem;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:0.55rem;">Owner Pets &amp; Immunization Records (${apt.pets.length})</div>
      ${petsHtml}
    `
  );
}

function openDoctorPetVaccinesModal(petId: string, shareToken = ''): void {
  const found = findDoctorPetForAction(petId);
  if (!found) {
    showToast('Patient record not found', 'error');
    return;
  }
  const { pet, ownerName } = found;
  const ageDays = calculateAgeInDays(pet.dateOfBirth);
  const ageStr = ageDays !== null ? formatAge(ageDays) : 'Unknown age';
  const vaccinesSection = renderDoctorPetVaccinesSectionHtml(pet, {
    shareToken,
    returnTo: { type: 'pet', petId: pet.id },
    sectionKey: `pet_${pet.id}`.replace(/[^a-zA-Z0-9_]/g, ''),
  });

  openDoctorModal(
    `${pet.name} · Vaccines`,
    `
      <div style="display:flex;align-items:center;gap:0.8rem;padding:0.9rem;background:var(--white);border:1.5px solid var(--gray-200);border-radius:16px;margin-bottom:0.95rem;">
        <img src="${escHtml(pet.avatar || '')}" alt="${escHtml(pet.name)}" style="width:52px;height:52px;border-radius:12px;object-fit:cover;border:1px solid var(--gray-200);flex-shrink:0;">
        <div style="min-width:0;flex:1;">
          <div style="font-weight:800;font-size:1rem;color:var(--dark);">${escHtml(pet.name)}</div>
          <div style="font-size:0.8rem;color:var(--gray-500);font-weight:600;">${escHtml(pet.species)} &middot; ${escHtml(pet.breed)} &middot; ${escHtml(ageStr)}</div>
          <div style="font-size:0.75rem;color:var(--gray-400);font-weight:600;">Owner: ${escHtml(ownerName)} &middot; Microchip: ${escHtml(pet.microchip || 'N/A')}</div>
        </div>
      </div>
      <div style="font-size:0.76rem;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:0.25rem;">Immunization Records</div>
      ${vaccinesSection}
    `
  );
}

function renderDoctorVerifyTab(): string {
  const uniquePatients = new Map<string, { pet: DoctorPatientPet; ownerName: string }>();
  for (const a of doctorState.appointments) {
    if (a.status === 'cancelled') continue;
    for (const p of a.pets) {
      if (!uniquePatients.has(p.id)) {
        uniquePatients.set(p.id, { pet: p, ownerName: a.ownerName });
      }
    }
  }

  let verifiedSection = '';
  if (doctorState.verifyError) {
    verifiedSection = `
      <div style="background:var(--danger-light);color:var(--danger);border:1.5px solid #FECACA;border-radius:14px;padding:0.9rem 1rem;font-size:0.86rem;font-weight:700;margin-bottom:1rem;">
        ${escHtml(doctorState.verifyError)}
      </div>
    `;
  } else if (doctorState.verifiedData) {
    const v = doctorState.verifiedData;
    const pet = v.pet || {};
    const owner = v.owner || {};
    const statusCls =
      v.summary?.overallStatus === 'protected'
        ? 'completed'
        : v.summary?.overallStatus === 'attention'
          ? 'overdue'
          : 'scheduled';

    const verifiedPetObj: DoctorPatientPet = {
      id: pet.id || '',
      ownerId: pet.ownerId || '',
      name: pet.name || 'Pet',
      species: pet.species || '',
      breed: pet.breed || '',
      gender: pet.gender || '',
      dateOfBirth: pet.dateOfBirth || '',
      microchip: pet.microchip || 'N/A',
      avatar: pet.avatar || '',
      history: Array.isArray(v.records)
        ? v.records.map((r: any) => ({
            id: r.id,
            vaccineId: r.vaccineId || '',
            vaccineName: r.vaccineName || 'Vaccine',
            manufacturerName: r.manufacturerName || '',
            givenDate: r.givenDate || null,
            nextDoseDate: r.nextDoseDate || null,
            expiryDate: r.expiryDate || null,
            status: r.status || 'completed',
            doseNumber: Number(r.doseNumber || 1),
            totalDoses: Number(r.totalDoses || 1),
            validityPeriod: r.validityPeriod || '1yr',
            doses: Array.isArray(r.doses) ? r.doses : [],
          }))
        : [],
    };
    const recordsSectionHtml = renderDoctorPetVaccinesSectionHtml(verifiedPetObj, {
      shareToken: v.token || '',
      returnTo: null,
      sectionKey: `verify_${pet.id || 'pet'}`.replace(/[^a-zA-Z0-9_]/g, ''),
    });

    verifiedSection = `
      <div style="background:var(--white);border:1.5px solid var(--gray-200);border-radius:18px;padding:1.1rem;margin-bottom:1rem;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.85rem;flex-wrap:wrap;padding-bottom:0.9rem;border-bottom:1px solid var(--gray-100);margin-bottom:0.45rem;">
          <div style="display:flex;align-items:center;gap:0.85rem;min-width:0;">
            <img src="${escHtml(pet.avatar || '')}" alt="${escHtml(pet.name || 'Pet')}" style="width:56px;height:56px;border-radius:14px;object-fit:cover;border:1.5px solid var(--gray-200);flex-shrink:0;">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                <span style="font-weight:900;font-size:1.1rem;color:var(--dark);">${escHtml(pet.name || '')}</span>
                <span class="history-status-badge ${statusCls}">${escHtml(v.summary?.overallLabel || 'Verified')}</span>
              </div>
              <div style="font-size:0.82rem;color:var(--gray-500);font-weight:600;margin-top:0.15rem;">${escHtml(pet.species || '')} &middot; ${escHtml(pet.breed || '')} &middot; Born ${formatDate(pet.dateOfBirth)}</div>
              <div style="font-size:0.78rem;color:var(--gray-500);margin-top:0.1rem;">Owner: ${escHtml(owner.name || '')} &middot; ${escHtml(owner.phone || '')}</div>
            </div>
          </div>
          <a href="/api/verify/${encodeURIComponent(v.token)}/pdf" target="_blank" class="admin-action-btn" style="text-decoration:none;"><i class="fas fa-file-pdf"></i> PDF Card</a>
        </div>
        ${recordsSectionHtml}
      </div>
    `;
  }

  const quickPatientsHtml =
    uniquePatients.size === 0
      ? `<div class="empty-state" style="padding:1.75rem 1rem;"><i class="fas fa-paw"></i><div class="empty-title">No active patient pets</div><div class="empty-desc">Verify any pet above using its QR pass token or book an appointment.</div></div>`
      : Array.from(uniquePatients.values())
          .map(
            ({ pet, ownerName }) => `
              <div class="doctor-apt-row" onclick="openDoctorPetVaccinesModal('${escHtml(pet.id)}')">
                <div class="doctor-apt-left">
                  <img src="${escHtml(pet.avatar)}" class="doctor-apt-avatar" alt="${escHtml(pet.name)}">
                  <div style="min-width:0;">
                    <div class="doctor-apt-title">${escHtml(pet.name)}</div>
                    <div class="doctor-apt-meta">${escHtml(pet.species)} &middot; ${escHtml(pet.breed)} &middot; Owner: ${escHtml(ownerName)}</div>
                  </div>
                </div>
                <i class="fas fa-chevron-right" style="color:var(--gray-300);font-size:0.8rem;"></i>
              </div>
            `
          )
          .join('');

  return `
    <div style="margin-bottom:1rem;">
      <div class="admin-page-heading">Certificate Lookup &amp; Administration</div>
      <div class="admin-page-sub">Verify a pet immunization pass by share token or click a patient record to view doses and administer vaccines</div>
    </div>

    <div style="background:var(--white);border:1.5px solid var(--gray-200);border-radius:18px;padding:1rem;margin-bottom:1rem;">
      <label class="inline-form-label" for="docVerifyTokenInput">QR Verification Token or URL</label>
      <div style="display:flex;gap:0.55rem;flex-wrap:wrap;">
        <input type="text" class="inline-form-input" id="docVerifyTokenInput" value="${escHtml(doctorState.verifyTokenInput)}" placeholder="Paste token (e.g., vsh_...) or /verify/..." style="flex:1;min-width:200px;" onkeydown="if(event.key==='Enter')submitDoctorVerifyLookup()">
        <button type="button" class="btn-primary-full" id="docVerifySubmitBtn" onclick="submitDoctorVerifyLookup()" style="width:auto;padding:0 1.25rem;height:46px;">Verify Pass</button>
      </div>
    </div>

    ${verifiedSection}

    <div style="font-size:0.76rem;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-400);margin-bottom:0.55rem;">Active Clinic Patients (${uniquePatients.size})</div>
    ${quickPatientsHtml}
  `;
}

async function submitDoctorVerifyLookup(): Promise<void> {
  const inputEl = document.getElementById('docVerifyTokenInput') as HTMLInputElement | null;
  const raw = (inputEl?.value || '').trim();
  doctorState.verifyTokenInput = raw;
  if (!raw) {
    doctorState.verifyError = 'Enter a QR verification token or verification link.';
    doctorState.verifiedData = null;
    renderDoctorWorkspace();
    return;
  }
  const btn = document.getElementById('docVerifySubmitBtn') as HTMLButtonElement | null;
  await withButtonSpinner(btn, async () => {
    try {
      const m = raw.match(/\/verify\/([A-Za-z0-9_-]+)/i);
      const token = m && m[1] ? m[1] : raw;
      const res = await doctorApiJson<{ verified: any }>(`/api/doctor/verify/${encodeURIComponent(token)}`);
      doctorState.verifiedData = res.verified || null;
      doctorState.verifyError = null;
    } catch (err) {
      doctorState.verifiedData = null;
      doctorState.verifyError = (err as Error).message;
    }
    renderDoctorWorkspace();
  });
}

function openDoctorVaccineDoseViewModal(
  petId: string,
  opts: {
    historyId?: string | null;
    vaccineId?: string | null;
    manufacturerId?: string | null;
    shareToken?: string;
    returnTo?: DoctorModalReturnTarget;
  }
): void {
  const found = findDoctorPetForAction(petId);
  if (!found) {
    showToast('Patient record not found', 'error');
    return;
  }
  const { pet, ownerName } = found;
  const ageDays = calculateAgeInDays(pet.dateOfBirth);
  const ageStr = ageDays !== null ? formatAge(ageDays) : 'Unknown age';

  const hist = opts.historyId ? pet.history.find((h) => h.id === opts.historyId) || null : null;
  const resolvedVacId = hist?.vaccineId || opts.vaccineId || '';
  const vacDef = resolvedVacId ? doctorState.vaccines.find((v) => v.id === resolvedVacId) || null : null;
  const vacName = hist?.vaccineName || vacDef?.name || 'Vaccine';
  const shareToken = opts.shareToken || '';
  const returnTo: DoctorModalReturnTarget = opts.returnTo !== undefined ? opts.returnTo : null;
  const backJs = buildDoctorReturnToJs(returnTo, shareToken);

  const petIdentityHtml = `
    <div style="display:flex;align-items:center;gap:0.75rem;padding:0.8rem 0.9rem;background:var(--gray-50);border:1px solid var(--gray-200);border-radius:14px;margin-bottom:0.9rem;">
      <img src="${escHtml(pet.avatar || '')}" alt="${escHtml(pet.name)}" style="width:44px;height:44px;border-radius:10px;object-fit:cover;border:1px solid var(--gray-200);flex-shrink:0;">
      <div style="min-width:0;flex:1;">
        <div style="font-weight:800;font-size:0.94rem;color:var(--dark);">${escHtml(pet.name)}</div>
        <div style="font-size:0.77rem;color:var(--gray-500);font-weight:600;">${escHtml(pet.species)} &middot; ${escHtml(pet.breed)} &middot; ${escHtml(ageStr)}</div>
        <div style="font-size:0.73rem;color:var(--gray-400);font-weight:600;">Owner: ${escHtml(ownerName)}</div>
      </div>
    </div>
  `;

  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

  if (hist) {
    const isExpired = isDoctorHistoryExpired(hist);
    const orig = getDoctorHistoryStatusInfo(hist);
    const status = hist.status === 'running' ? 'running' : 'completed';
    const brandSpec = getDoctorBrandScheduleSpec(hist.vaccineId, hist.manufacturerName);
    const vacGaps = brandSpec.doseIntervals;
    const totalDosesCount = hist.totalDoses || hist.doses?.length || 1;
    const brand = resolveDoctorBrandInfo(hist.vaccineId, hist.manufacturerName);
    const vacDisplayTitle = brand.tradeName || hist.vaccineName;
    const companyPairHtml = `<span class="mfg-company-pair">${renderCompanyLogoVisual(brand.company, brand.logo, 'inline')}<span>${escHtml(brand.company)}</span></span>`;
    const genericSuffixHtml = brand.tradeName ? `<span style="color:var(--gray-400);">&middot;</span><span>${escHtml(hist.vaccineName)}</span>` : '';

    let bannerRightHtml = '';
    if (isExpired) {
      bannerRightHtml = '<span class="banner-right expired">Expired</span>';
    } else if (orig.key === 'completed') {
      bannerRightHtml = '<span class="banner-right active">Active</span>';
    } else if (orig.key === 'scheduled') {
      bannerRightHtml = '<span class="banner-right running">Running</span>';
    }
    const bannerHtml = `<div class="modal-status-banner ${orig.bannerClass}"><div class="banner-left"><i class="fas fa-${orig.bannerIcon}"></i><span>Status: ${orig.bannerLabel}</span></div>${bannerRightHtml}</div>`;

    const doses = hist.doses || [];
    const nextPendingIndex = doses.findIndex((d) => d.status === 'overdue' || d.status === 'scheduled');
    const todayLocalStr = todayISOLocal();
    let doseHtml = '<div class="modal-dose-list">';
    doses.forEach((dose, doseIndex) => {
      const isBoosterDose = dose.doseNum === totalDosesCount && totalDosesCount > 1;
      const doseHeading = isBoosterDose ? 'Booster Dose' : `${ordinalLabels[dose.doseNum] || `${dose.doseNum}th`} Dose`;
      const prevOrdinal = ordinalLabels[dose.doseNum - 1] || `${dose.doseNum - 1}th`;
      const stepGapDays = dose.doseNum > 1 && doseIndex - 1 < vacGaps.length ? vacGaps[doseIndex - 1] : null;
      const gapDesc = stepGapDays !== null ? `${formatIntervalDuration(stepGapDays)} after ${prevOrdinal} dose` : null;

      let doseNumBadgeClass = 'not-eligible',
        statusClass = 'not-eligible',
        statusText = 'Not Given',
        displayDate = 'Not scheduled',
        subText: string | null = null;

      if (dose.status === 'given') {
        doseNumBadgeClass = 'completed';
        statusClass = 'given';
        statusText = 'Given';
        displayDate = `${doseHeading} · ${formatDate(dose.givenDate)}`;
      } else if (dose.status === 'given-late') {
        doseNumBadgeClass = 'given-late';
        statusClass = 'given-late';
        statusText = 'Given (Late)';
        const od = daysOverdue(dose.dueDate);
        displayDate = `${doseHeading} · ${formatDate(dose.givenDate)}`;
        subText = od ? `(Due: ${formatDate(dose.dueDate)}, ${od} days late)` : `(Due: ${formatDate(dose.dueDate)})`;
      } else if (dose.status === 'overdue') {
        doseNumBadgeClass = 'overdue';
        statusClass = 'overdue';
        statusText = 'Overdue';
        const od = daysOverdue(dose.dueDate);
        displayDate = `${doseHeading} · Due ${formatDate(dose.dueDate)}`;
        subText = [gapDesc, od ? `${od} days overdue` : 'Overdue'].filter(Boolean).join(' · ');
      } else if (dose.status === 'scheduled') {
        doseNumBadgeClass = 'upcoming';
        statusClass = 'scheduled';
        statusText = 'Upcoming';
        displayDate = dose.dueDate ? `${doseHeading} · Due ${formatDate(dose.dueDate)}` : `${doseHeading} · Upcoming`;
        if (gapDesc) subText = gapDesc;
      }

      const isUpcomingFuture = dose.status === 'scheduled' && (!dose.dueDate || dose.dueDate > todayLocalStr);
      let rowOnClick = '';
      if (dose.status === 'given' || dose.status === 'given-late') {
        rowOnClick = `openDoctorConfirmAdministrationModal(${doseIndex}, true)`;
      } else if (status === 'running' && nextPendingIndex >= 0 && doseIndex > nextPendingIndex) {
        const nextDoseObj = doses[nextPendingIndex];
        const nextIsBooster = nextDoseObj.doseNum === totalDosesCount && totalDosesCount > 1;
        const nextReqLabel = nextIsBooster ? 'Booster Dose' : `${ordinalLabels[nextDoseObj.doseNum] || `${nextDoseObj.doseNum}th`} Dose`;
        rowOnClick = `showToast('Please administer ${nextReqLabel} first', 'info')`;
      } else if (status === 'running' && doseIndex === nextPendingIndex) {
        if (isExpired) {
          rowOnClick = `openDoctorConfirmAdministrationModal(${doseIndex}, true)`;
        } else if (isUpcomingFuture) {
          const waitText = dose.dueDate
            ? `Upcoming date: please wait until the assigned date (${formatDate(dose.dueDate)}) arrives`
            : 'Upcoming date: please wait until the assigned date arrives';
          rowOnClick = `showToast('${waitText.replace(/'/g, "\\'")}', 'info')`;
        } else {
          rowOnClick = `openDoctorConfirmAdministrationModal(${doseIndex}, false)`;
        }
      } else if (isUpcomingFuture) {
        const waitText = dose.dueDate
          ? `Upcoming date: please wait until the assigned date (${formatDate(dose.dueDate)}) arrives`
          : 'Upcoming date: please wait until the assigned date arrives';
        rowOnClick = `showToast('${waitText.replace(/'/g, "\\'")}', 'info')`;
      } else {
        rowOnClick = `openDoctorConfirmAdministrationModal(${doseIndex}, true)`;
      }

      doseHtml += `<div class="modal-dose-item clickable" onclick="${rowOnClick}"><div class="modal-dose-num ${doseNumBadgeClass}">${dose.doseNum}</div><div class="modal-dose-info"><div class="modal-dose-date">${displayDate}</div>${subText ? `<div class="modal-dose-sub">${subText}</div>` : ''}</div><div class="dose-actions"><span class="modal-dose-status ${statusClass}">${statusText}</span><div class="dose-row-arrow"><i class="fas fa-chevron-right"></i></div></div></div>`;
    });
    doseHtml += '</div>';

    const canConfirmPending =
      !isExpired &&
      status === 'running' &&
      nextPendingIndex >= 0 &&
      (() => {
        const nd = doses[nextPendingIndex];
        return !(nd.status === 'scheduled' && (!nd.dueDate || nd.dueDate > todayLocalStr));
      })();

    const isExpiredReplaced =
      isExpired &&
      pet.history.some(
        (h) => h.id !== hist.id && h.vaccineId === hist.vaccineId && !isDoctorHistoryExpired(h)
      );

    let importantInfoHtml = '<div class="important-info-section" style="padding-bottom:0.5rem;"><div class="important-info-heading">Important Info</div><ul class="important-info-list">';
    if (isExpired) {
      importantInfoHtml += `<li><i class="fas fa-calendar-times"></i> <strong>Expired on:</strong> ${formatDate(hist.expiryDate)}</li><li><i class="fas fa-clock"></i> <strong>Validity:</strong> ${escHtml(hist.validityPeriod || 'Not specified')}</li><li><i class="fas fa-syringe"></i> <strong>Total doses:</strong> ${hist.totalDoses || 1}</li>${
        isExpiredReplaced
          ? ''
          : `<li><i class="fas fa-exclamation-circle"></i> <span class="revaccine-text">Please revaccinate ${escHtml(pet.name)}</span></li>`
      }`;
    } else if (status === 'completed') {
      const daysValid = daysFromNow(hist.expiryDate);
      importantInfoHtml += `<li><i class="fas fa-syringe"></i> <strong>Total doses:</strong> ${hist.totalDoses || 1}</li><li><i class="fas fa-clock"></i> <strong>Validity:</strong> ${escHtml(hist.validityPeriod || 'Not specified')}</li><li><i class="fas fa-calendar-check"></i> <strong>Valid till:</strong> ${formatDate(hist.expiryDate)}</li>${daysValid !== null && daysValid > 0 ? `<li><i class="fas fa-hourglass-half"></i> <strong>Activity remains:</strong> ${daysValid} days</li>` : ''}<li><i class="fas fa-shield-alt" style="color: var(--success);"></i> <span style="color: var(--success); font-weight: 700;">${escHtml(pet.name)} is protected now</span></li>`;
    } else {
      const daysValid = daysFromNow(hist.expiryDate);
      importantInfoHtml += `<li><i class="fas fa-syringe"></i> <strong>Doses completed:</strong> ${hist.doseNumber} of ${hist.totalDoses || 1}</li><li><i class="fas fa-clock"></i> <strong>Validity:</strong> ${escHtml(hist.validityPeriod || 'Not specified')}</li><li><i class="fas fa-calendar-check"></i> <strong>Expires:</strong> ${formatDate(hist.expiryDate)}</li>${daysValid !== null && daysValid > 0 ? `<li><i class="fas fa-hourglass-half"></i> <strong>Activity remains:</strong> ${daysValid} days</li>` : ''}<li><i class="fas fa-shield-alt" style="color: var(--info);"></i> <span style="color: var(--info); font-weight: 700;">${escHtml(pet.name)}&apos;s immunization is in progress</span></li>`;
    }
    importantInfoHtml += '</ul></div>';

    const actionFooterHtml = canConfirmPending
      ? `<button type="button" class="btn-primary-full" style="margin-top:0.75rem;" onclick="openDoctorConfirmAdministrationModal(${nextPendingIndex}, false)"><i class="fas fa-check" style="margin-right:0.45rem;"></i> Confirm Administration (Dose ${nextPendingIndex + 1})</button>`
      : isExpired && !isExpiredReplaced && vacDef
        ? `<button type="button" class="btn-primary-full" style="margin-top:0.75rem;" onclick="openDoctorVaccineDoseViewModal('${escHtml(pet.id)}', { vaccineId: '${escHtml(vacDef.id)}', shareToken: '${escHtml(shareToken)}', returnTo: ${returnTo ? JSON.stringify(returnTo).replace(/"/g, '&quot;') : 'null'} })"><i class="fas fa-redo" style="margin-right:0.45rem;"></i> Start Revaccination Dose</button>`
        : '';

    doctorDoseContext = {
      petId: pet.id,
      historyId: hist.id,
      vaccineId: hist.vaccineId,
      manufacturerId: brand.id,
      manufacturerName: hist.manufacturerName,
      shareToken,
      doseIndex: nextPendingIndex >= 0 ? nextPendingIndex : 0,
      viewMode: false,
      returnTo,
    };

    openDoctorModal(
      `${hist.vaccineName} · Dose View`,
      `
        ${petIdentityHtml}
        <div class="modal-vaccine-header">
          ${renderVaccineHeaderVisual(hist.vaccineId, hist.vaccineName, brand.brandPhoto, vacDisplayTitle)}
          <div style="min-width:0;flex:1;">
            <div class="modal-vaccine-title">${escHtml(vacDisplayTitle)}</div>
            <div class="modal-vaccine-manufacturer mfg-brand-row">${companyPairHtml}${genericSuffixHtml}</div>
          </div>
        </div>
        ${bannerHtml}
        ${doseHtml}
        ${actionFooterHtml}
        ${importantInfoHtml}
      `,
      { compact: true, onBackJs: backJs }
    );
    return;
  }

  // Unadministered / new vaccine series dose view
  if (!vacDef) {
    showToast('Vaccine definition not found', 'error');
    return;
  }
  const mfgs = vacDef.manufacturers || [];
  const selectedMfg =
    (opts.manufacturerId ? mfgs.find((m) => m.id === opts.manufacturerId) : undefined) ||
    mfgs[0] || {
      id: '',
      name: 'Standard Protocol',
      tradeName: '',
      code: '',
      minAgeDays: vacDef.minAgeDays,
      totalDoses: vacDef.totalDoses,
      intervalDays: vacDef.intervalDays ?? 0,
      doseIntervals: vacDef.doseIntervals ?? [],
      validityPeriod: vacDef.validityPeriod,
    };

  const brandSpec = getDoctorBrandScheduleSpec(vacDef.id, selectedMfg.name, selectedMfg);
  const brand = resolveDoctorBrandInfo(vacDef.id, selectedMfg.name, selectedMfg);
  const isSpeciesMismatch = !isVaccineForPetSpecies(vacDef as any, pet.species);
  const isPetIneligible = ageDays === null || ageDays < brandSpec.minAgeDays;
  const hasDuplicateActive = pet.history.some(
    (h) => h.vaccineId === vacDef.id && !isDoctorHistoryExpired(h)
  );

  doctorDoseContext = {
    petId: pet.id,
    historyId: null,
    vaccineId: vacDef.id,
    manufacturerId: selectedMfg.id || '',
    manufacturerName: selectedMfg.tradeName ? `${selectedMfg.name} (${selectedMfg.tradeName})` : selectedMfg.name,
    shareToken,
    doseIndex: 0,
    viewMode: false,
    returnTo,
  };

  const brandPickerHtml =
    mfgs.length > 1
      ? `<div class="inline-form-group" style="margin-bottom:0.85rem;">
          <label class="inline-form-label" for="docDoseBrandSelect">Vaccine Brand / Manufacturer</label>
          <select class="inline-form-input" id="docDoseBrandSelect" onchange="onDoctorDoseViewBrandChange(this.value)">
            ${mfgs
              .map(
                (m) =>
                  `<option value="${escHtml(m.id)}" ${m.id === selectedMfg.id ? 'selected' : ''}>${escHtml(
                    m.tradeName ? `${m.tradeName} (${m.name})` : m.name
                  )}</option>`
              )
              .join('')}
          </select>
        </div>`
      : '';

  const mfgBrandPairHtml = `<span class="mfg-company-pair">${renderCompanyLogoVisual(brand.company, brand.logo, 'inline')}<span>${escHtml(brand.company)}</span></span>`;
  const mfgGenericSuffixHtml = brand.tradeName ? `<span style="color:var(--gray-400);">&middot;</span><span>${escHtml(vacName)}</span>` : '';

  const bannerHtml = isSpeciesMismatch
    ? `<div class="modal-status-banner not-eligible"><div class="banner-left"><i class="fas fa-ban"></i><span>Species Mismatch</span></div><span class="banner-right not-given">${escHtml(formatVaccineSpeciesLabel(vacDef.targetSpecies))}</span></div>`
    : isPetIneligible
      ? `<div class="modal-status-banner not-eligible"><div class="banner-left"><i class="fas fa-exclamation-circle"></i><span>Status: Ineligible</span></div><span class="banner-right not-given">Not Given</span></div>`
      : `<div class="modal-status-banner eligible"><div class="banner-left"><i class="fas fa-check-circle"></i><span>Status: Eligible</span></div><span class="banner-right not-given">Not Given</span></div>`;

  const gaps = brandSpec.doseIntervals;
  let doseListHtml = '<div class="modal-dose-list">';
  for (let i = 1; i <= brandSpec.totalDoses; i++) {
    const isLastBooster = i === brandSpec.totalDoses && brandSpec.totalDoses > 1;
    const doseLabel = isLastBooster ? 'Booster' : ordinalLabels[i] || `${i}th`;
    const prevOrdinal = ordinalLabels[i - 1] || `${i - 1}th`;
    const stepGap = i > 1 ? gaps[i - 2] ?? brandSpec.intervalDays ?? 0 : 0;
    const doseDesc =
      i === 1
        ? 'Initial Dose'
        : isLastBooster
          ? `Booster · ${formatIntervalDuration(stepGap)} after ${prevOrdinal} dose`
          : `${formatIntervalDuration(stepGap)} after ${prevOrdinal} dose`;

    const rowOnClick = isSpeciesMismatch
      ? `showToast('This vaccine is only for ${escHtml(formatVaccineSpeciesLabel(vacDef.targetSpecies))}', 'error')`
      : isPetIneligible
        ? `showToast('${escHtml(pet.name)} is not eligible for it yet (minimum age: ${escHtml(formatAge(brandSpec.minAgeDays))})', 'info')`
        : hasDuplicateActive
          ? `showToast('An active record already exists for this vaccine', 'error')`
          : i === 1
            ? `openDoctorConfirmAdministrationModal(0, false)`
            : `showToast('Please administer 1st Dose first', 'info')`;

    doseListHtml += `<div class="modal-dose-item clickable" onclick="${rowOnClick}"><div class="modal-dose-num not-eligible">${i}</div><div class="modal-dose-info"><div class="modal-dose-date">${doseLabel} Dose</div><div class="modal-dose-sub">${doseDesc}</div></div><div class="dose-actions"><span class="modal-dose-status not-eligible">${i === 1 ? 'Not Given' : 'Scheduled'}</span><div class="dose-row-arrow"><i class="fas fa-chevron-right"></i></div></div></div>`;
  }
  doseListHtml += '</div>';

  const canConfirmFirst = !isSpeciesMismatch && !isPetIneligible && !hasDuplicateActive;
  const confirmBtnHtml = canConfirmFirst
    ? `<button type="button" class="btn-primary-full" style="margin-top:0.85rem;" onclick="openDoctorConfirmAdministrationModal(0, false)"><i class="fas fa-check" style="margin-right:0.45rem;"></i> Confirm Administration</button>`
    : '';

  let statusCalloutHtml = '';
  if (isSpeciesMismatch) {
    statusCalloutHtml = `<div style="margin-top:0.75rem;padding:0.85rem 1rem;border-radius:12px;background:#FEF2F2;border:1.5px solid rgba(220,38,38,0.3);color:#991B1B;font-size:0.84rem;font-weight:700;line-height:1.45;">${escHtml(vacDef.name)} is designated for ${escHtml(formatVaccineSpeciesLabel(vacDef.targetSpecies))} and is not applicable to ${escHtml(pet.species)} (${escHtml(pet.name)}).</div>`;
  } else if (isPetIneligible) {
    statusCalloutHtml = `<div style="margin-top:0.75rem;padding:0.85rem 1rem;border-radius:12px;background:var(--warning-light);border:1.5px solid rgba(245,158,11,0.35);color:#92400E;font-size:0.84rem;font-weight:700;line-height:1.45;">${escHtml(pet.name)} is not eligible yet (Minimum age: ${escHtml(formatAge(brandSpec.minAgeDays))}${ageDays !== null ? ` · Current age: ${escHtml(formatAge(ageDays))}` : ''}).</div>`;
  }

  const vacInfoHtml = `<div class="important-info-section" style="padding-bottom:0.5rem;"><div class="important-info-heading">Vaccine Information</div><ul class="important-info-list">${brand.tradeName ? `<li><i class="fas fa-prescription-bottle-alt"></i><strong>Trade Name:</strong> ${escHtml(brand.tradeName)}</li>` : ''}<li><i class="fas fa-industry"></i><strong>Manufacturer:</strong> <span style="display:inline-flex;align-items:center;gap:0.35rem;vertical-align:middle;">${renderCompanyLogoVisual(brand.company, brand.logo, 'inline')}<span>${escHtml(brand.company)}</span></span></li><li><i class="fas fa-vial"></i><strong>Generic Vaccine:</strong> ${escHtml(vacDef.name)}</li><li><i class="fas fa-paw"></i><strong>Target Species:</strong> ${escHtml(formatVaccineSpeciesLabel(vacDef.targetSpecies))}</li>${'code' in selectedMfg && selectedMfg.code ? `<li><i class="fas fa-tag"></i><strong>Code:</strong> ${escHtml(selectedMfg.code)}</li>` : ''}<li><i class="fas fa-shield-alt"></i><strong>Validity:</strong> ${formatValidityLabel(brandSpec.validityPeriod)}</li><li><i class="fas fa-syringe"></i><strong>Total Doses:</strong> ${brandSpec.totalDoses}</li><li><i class="fas fa-baby"></i><strong>Minimum Age:</strong> ${formatAge(brandSpec.minAgeDays)}</li></ul></div>`;

  openDoctorModal(
    `${vacDef.name} · Dose View`,
    `
      ${petIdentityHtml}
      ${brandPickerHtml}
      <div class="modal-vaccine-header">
        ${renderVaccineHeaderVisual(vacDef.id, vacDef.name, brand.brandPhoto, brand.tradeName || vacDef.name)}
        <div style="min-width:0;flex:1;">
          <div class="modal-vaccine-title">${escHtml(brand.tradeName || vacDef.name)}</div>
          <div class="modal-vaccine-manufacturer mfg-brand-row">${mfgBrandPairHtml}${mfgGenericSuffixHtml}</div>
        </div>
      </div>
      ${bannerHtml}
      ${doseListHtml}
      ${confirmBtnHtml}
      ${statusCalloutHtml}
      ${vacInfoHtml}
    `,
    { compact: true, onBackJs: backJs }
  );
}

function onDoctorDoseViewBrandChange(manufacturerId: string): void {
  if (!doctorDoseContext) return;
  openDoctorVaccineDoseViewModal(doctorDoseContext.petId, {
    vaccineId: doctorDoseContext.vaccineId,
    manufacturerId,
    shareToken: doctorDoseContext.shareToken,
    returnTo: doctorDoseContext.returnTo,
  });
}

function openDoctorConfirmAdministrationModal(doseIndex: number, viewMode = false): void {
  if (!doctorDoseContext) return;
  doctorDoseContext.doseIndex = doseIndex;
  doctorDoseContext.viewMode = viewMode;
  const ctx = doctorDoseContext;
  const found = findDoctorPetForAction(ctx.petId);
  if (!found) {
    showToast('Patient record not found', 'error');
    return;
  }
  const { pet } = found;
  const hist = ctx.historyId ? pet.history.find((h) => h.id === ctx.historyId) || null : null;
  const vacDef = doctorState.vaccines.find((v) => v.id === ctx.vaccineId) || null;
  const vacName = hist?.vaccineName || vacDef?.name || 'Vaccine';
  const brand = resolveDoctorBrandInfo(ctx.vaccineId, hist?.manufacturerName || ctx.manufacturerName, {
    id: ctx.manufacturerId,
    name: ctx.manufacturerName,
  });
  const brandSpec = getDoctorBrandScheduleSpec(ctx.vaccineId, hist?.manufacturerName || ctx.manufacturerName, {
    id: ctx.manufacturerId,
    name: ctx.manufacturerName,
  });
  const effTotalDoses = hist?.totalDoses || brandSpec.totalDoses || 1;
  const targetDose = hist && doseIndex >= 0 ? hist.doses?.[doseIndex] : null;
  const isExistingGivenDose = Boolean(targetDose && (targetDose.status === 'given' || targetDose.status === 'given-late'));

  const eligibleDate = pet.dateOfBirth ? addDays(pet.dateOfBirth, brandSpec.minAgeDays) : '';
  const minAllowedDate = pet.dateOfBirth ? (eligibleDate > pet.dateOfBirth ? eligibleDate : pet.dateOfBirth) : '';
  const todayStr = todayISOLocal();
  const isCurrentlyIneligible = Boolean(!viewMode && !isExistingGivenDose && minAllowedDate && todayStr < minAllowedDate);

  const prefill = {
    date: targetDose?.givenDate || todayStr,
    batch: targetDose?.batchNo || targetDose?.lotNo || '',
    clinic: targetDose?.clinicName || doctorState.doctor?.clinicName || '',
    vet: targetDose?.vetName || doctorState.doctor?.name || '',
  };

  const isDateLocked = viewMode || isExistingGivenDose;
  const dateReadonlyAttr = isDateLocked
    ? 'readonly tabindex="-1"'
    : minAllowedDate
      ? `min="${escHtml(minAllowedDate)}" max="${todayStr}"`
      : `max="${todayStr}"`;
  const dateInputClass = isDateLocked ? 'inline-form-input locked-date-input' : 'inline-form-input';
  const eligibilityNote =
    !isDateLocked && minAllowedDate && pet.dateOfBirth
      ? ` Valid from ${formatDate(minAllowedDate)} (Pet DOB: ${formatDate(pet.dateOfBirth)}).`
      : '';
  const dateHelperHtml = isDateLocked
    ? '<span class="admin-date-locked-note"><i class="fas fa-lock"></i> Date cannot be changed</span>'
    : isCurrentlyIneligible
      ? `<span class="admin-date-warning"><i class="fas fa-exclamation-triangle"></i> ${escHtml(pet.name)} is not eligible until ${formatDate(minAllowedDate)}.</span>`
      : `<span class="admin-date-warning"><i class="fas fa-exclamation-triangle"></i> Administration date cannot be changed once saved.${escHtml(eligibilityNote)}</span>`;

  const adminSubTitle = brand.tradeName
    ? `${vacName} · ${brand.company} · Dose ${doseIndex + 1} of ${effTotalDoses}`
    : `${brand.company} · Dose ${doseIndex + 1} of ${effTotalDoses}`;

  const backToDoseViewJs = `openDoctorVaccineDoseViewModal('${escHtml(pet.id)}', { historyId: ${ctx.historyId ? `'${escHtml(ctx.historyId)}'` : 'null'}, vaccineId: '${escHtml(ctx.vaccineId)}', manufacturerId: '${escHtml(ctx.manufacturerId)}', shareToken: '${escHtml(ctx.shareToken)}', returnTo: ${ctx.returnTo ? JSON.stringify(ctx.returnTo).replace(/"/g, '&quot;') : 'null'} })`;

  openDoctorModal(
    viewMode ? 'Dose Details' : `Administer ${vacName}`,
    `
      <div class="modal-vaccine-header">
        ${renderVaccineHeaderVisual(ctx.vaccineId, vacName, brand.brandPhoto, brand.tradeName || vacName)}
        <div style="min-width:0;flex:1;">
          <div class="modal-vaccine-title">${escHtml(brand.tradeName || vacName)}</div>
          <div class="modal-vaccine-manufacturer">${escHtml(adminSubTitle)}</div>
        </div>
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label" for="docConfirmAdmDate">Date Administered *</label>
        <input type="date" class="${dateInputClass}" id="docConfirmAdmDate" value="${escHtml(prefill.date)}" ${dateReadonlyAttr}>
        ${dateHelperHtml}
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label" for="docConfirmAdmBatch">Batch Number</label>
        <input type="text" class="inline-form-input" id="docConfirmAdmBatch" placeholder="${viewMode ? 'Not specified' : 'Optional'}" value="${escHtml(prefill.batch)}" ${viewMode ? 'readonly' : ''}>
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label" for="docConfirmAdmClinic">Clinic Name</label>
        <input type="text" class="inline-form-input" id="docConfirmAdmClinic" value="${escHtml(prefill.clinic)}" readonly>
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label" for="docConfirmAdmVet">Vet Name</label>
        <input type="text" class="inline-form-input" id="docConfirmAdmVet" value="${escHtml(prefill.vet)}" readonly>
      </div>
      ${
        viewMode
          ? `<button type="button" class="btn-secondary-full" onclick="${backToDoseViewJs}" style="margin-top:0.5rem;">Back to Dose View</button>`
          : `<div style="display:flex;gap:0.65rem;margin-top:0.5rem;">
              <button type="button" class="btn-secondary-full" onclick="${backToDoseViewJs}" style="flex:1;">Cancel</button>
              <button type="button" class="btn-primary-full" id="docConfirmAdmBtn" onclick="saveDoctorConfirmAdministration(this)" style="flex:1.4;"><i class="fas fa-check" style="margin-right:0.45rem;"></i> Confirm Administration</button>
            </div>`
      }
    `,
    { compact: true, onBackJs: backToDoseViewJs }
  );
}

async function saveDoctorConfirmAdministration(btn?: HTMLButtonElement | null): Promise<void> {
  if (!doctorDoseContext) return;
  const ctx = doctorDoseContext;
  const found = findDoctorPetForAction(ctx.petId);
  const pet = found?.pet;
  const dateInput = document.getElementById('docConfirmAdmDate') as HTMLInputElement | null;
  const batchInput = document.getElementById('docConfirmAdmBatch') as HTMLInputElement | null;
  const date = (dateInput?.value || '').trim();
  const batch = (batchInput?.value || '').trim();

  if (!date) {
    showToast('Administration date is required', 'error');
    return;
  }
  const todayStr = todayISOLocal();
  if (date > todayStr) {
    showToast('Administration date cannot be in the future', 'error');
    return;
  }
  const minAttr = dateInput?.getAttribute('min') || '';
  if (minAttr && date < minAttr) {
    showToast(`${pet?.name || 'Pet'} is not eligible before ${formatDate(minAttr)}`, 'error');
    return;
  }

  try {
    await withButtonSpinner(btn, async () => {
      const res = await doctorApiJson<{ record?: { id?: string } }>('/api/doctor/vaccines/administer', {
        method: 'POST',
        body: JSON.stringify({
          petId: ctx.petId,
          vaccineId: ctx.vaccineId,
          manufacturerId: ctx.manufacturerId || undefined,
          manufacturerName: ctx.manufacturerName || undefined,
          date,
          batch: batch || undefined,
          doseIndex: ctx.doseIndex,
          historyItemId: ctx.historyId || undefined,
          shareToken: ctx.shareToken || undefined,
        }),
      });
      await refreshDoctorWorkspace();
      if (ctx.shareToken) {
        try {
          const vRes = await doctorApiJson<{ verified: any }>(`/api/doctor/verify/${encodeURIComponent(ctx.shareToken)}`);
          doctorState.verifiedData = vRes.verified || null;
          renderDoctorWorkspace();
        } catch {
          // ignore
        }
      }
      const nextHistoryId = res.record?.id || ctx.historyId || null;
      openDoctorVaccineDoseViewModal(ctx.petId, {
        historyId: nextHistoryId,
        vaccineId: ctx.vaccineId,
        manufacturerId: ctx.manufacturerId,
        shareToken: ctx.shareToken,
        returnTo: ctx.returnTo,
      });
      showToast('Vaccination recorded successfully', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function renderDoctorReviewsTab(): string {
  const doc = doctorState.doctor!;
  const revs = doctorState.reviews;
  const total = revs.length;
  const counts = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: revs.filter((r) => Math.round(Number(r.rating || 0)) === star).length,
  }));

  const barsHtml = counts
    .map((c) => {
      const pct = total > 0 ? Math.round((c.count / total) * 100) : 0;
      return `
        <div class="doctor-rating-bar-row">
          <span style="width:32px;">${c.star} <i class="fas fa-star" style="color:var(--warning);font-size:0.68rem;"></i></span>
          <div class="doctor-rating-track"><div class="doctor-rating-fill" style="width:${pct}%;"></div></div>
          <span style="width:24px;text-align:right;color:var(--gray-500);">${c.count}</span>
        </div>
      `;
    })
    .join('');

  const listHtml =
    revs.length === 0
      ? `<div class="empty-state"><i class="far fa-comment-dots"></i><div class="empty-title">No patient reviews yet</div><div class="empty-desc">Reviews left by pet owners after appointments will appear here.</div></div>`
      : revs
          .map(
            (r) => `
              <div class="profile-review-card" style="margin:0 0 0.75rem;">
                <div class="profile-review-header">
                  <img src="${escHtml(r.avatar)}" class="profile-review-avatar" alt="${escHtml(r.name)}">
                  <div>
                    <div class="profile-review-name">${escHtml(r.name)}</div>
                    <div class="profile-review-date">${formatDate(r.date)}</div>
                  </div>
                  <div class="profile-review-rating">${renderRatingStars(r.rating)}</div>
                </div>
                <div class="profile-review-text">${escHtml(r.text)}</div>
              </div>
            `
          )
          .join('');

  return `
    <div style="margin-bottom:1rem;">
      <div class="admin-page-heading">Patient Reviews</div>
      <div class="admin-page-sub">Feedback submitted by pet owners on your public directory profile</div>
    </div>

    <div class="doctor-rating-breakdown">
      <div style="text-align:center;">
        <div style="font-size:2.35rem;font-weight:900;color:var(--dark);line-height:1;font-variant-numeric:tabular-nums;">${Number(doc.rating || 0).toFixed(1)}</div>
        <div style="margin:0.35rem 0;color:var(--warning);font-size:0.85rem;">${renderRatingStars(Math.round(Number(doc.rating || 5)))}</div>
        <div style="font-size:0.78rem;color:var(--gray-500);font-weight:600;font-variant-numeric:tabular-nums;">${total} ${total === 1 ? 'review' : 'reviews'}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:0.35rem;">
        ${barsHtml}
      </div>
    </div>

    ${listHtml}
  `;
}

function renderDoctorSettingsTab(): string {
  const doc = doctorState.doctor!;
  const statusLabel = doc.status === 'available' ? 'Available' : doc.status === 'busy' ? 'Busy' : 'Offline';
  const statusCls = doc.status === 'available' ? 'completed' : doc.status === 'busy' ? 'scheduled' : 'overdue';
  const fullAvatarUrl = getFullPhotoUrl(doc.avatar || '');
  const safeAvatarJs = escHtml(fullAvatarUrl).replace(/'/g, "\\'");
  const safeNameJs = escHtml(doc.name || 'Doctor').replace(/'/g, "\\'");
  const credParts = [doc.degree, doc.university, doc.experience ? `${doc.experience} experience` : ''].filter(Boolean);

  return `
    <div style="max-width:740px;">
      <div style="margin-bottom:1rem;">
        <div class="admin-page-heading">Account &amp; Practice Settings</div>
        <div class="admin-page-sub">Manage your credentials, clinic affiliation, availability, and password</div>
      </div>

      <div class="settings-owner-card">
        <div class="settings-owner-top">
          <img src="${escHtml(doc.avatar)}" class="settings-owner-avatar" alt="${escHtml(doc.name)}" onclick="openPhotoViewer('${safeAvatarJs}', '${safeNameJs}')">
          <div class="settings-owner-identity">
            <div class="settings-owner-name">${escHtml(doc.name)}</div>
            <div class="settings-owner-role">${escHtml(doc.specialty || 'Veterinary Practitioner')}</div>
            <div style="margin-top:0.35rem;display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
              <span class="history-status-badge ${statusCls}">${statusLabel}</span>
              <span style="font-size:0.75rem;color:var(--gray-500);font-weight:600;font-variant-numeric:tabular-nums;">${escHtml(doc.id)}</span>
            </div>
          </div>
          <button type="button" class="settings-owner-edit-btn" onclick="openDoctorEditProfileModal()" title="Edit Profile" aria-label="Edit Profile">
            <i class="fas fa-pen"></i>
          </button>
        </div>
        <div class="settings-owner-details">
          <div class="settings-owner-detail-row">
            <div class="settings-owner-detail-icon"><i class="fas fa-hospital"></i></div>
            <div style="min-width:0;flex:1;">
              <span class="settings-owner-detail-label">Affiliated Clinic</span>
              <span class="settings-owner-detail-val">${escHtml(doc.clinicName || 'Not assigned')}</span>
            </div>
          </div>
          <div class="settings-owner-detail-row">
            <div class="settings-owner-detail-icon"><i class="fas fa-envelope"></i></div>
            <div style="min-width:0;flex:1;">
              <span class="settings-owner-detail-label">Work Email</span>
              <span class="settings-owner-detail-val">${escHtml(doc.email || 'Not provided')}</span>
            </div>
          </div>
          <div class="settings-owner-detail-row">
            <div class="settings-owner-detail-icon"><i class="fas fa-phone"></i></div>
            <div style="min-width:0;flex:1;">
              <span class="settings-owner-detail-label">WhatsApp / Contact</span>
              <span class="settings-owner-detail-val">${escHtml(doc.whatsapp || 'Not provided')}</span>
            </div>
          </div>
          ${
            credParts.length > 0
              ? `<div class="settings-owner-detail-row">
                  <div class="settings-owner-detail-icon"><i class="fas fa-graduation-cap"></i></div>
                  <div style="min-width:0;flex:1;">
                    <span class="settings-owner-detail-label">Credentials</span>
                    <span class="settings-owner-detail-val">${escHtml(credParts.join(' · '))}</span>
                  </div>
                </div>`
              : ''
          }
        </div>
      </div>

      <div class="settings-owner-card" style="padding:1rem 1.15rem;display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
        <div>
          <div style="font-weight:800;font-size:0.94rem;color:var(--dark);">Directory Availability</div>
          <div style="font-size:0.78rem;color:var(--gray-500);font-weight:500;">Shown live to pet owners booking appointments</div>
        </div>
        <div class="doctor-status-switch" role="group" aria-label="Directory availability">
          <button type="button" class="doctor-status-btn ${doc.status === 'available' ? 'active-available' : ''}" onclick="doctorSetAvailabilityStatus('available')">Available</button>
          <button type="button" class="doctor-status-btn ${doc.status === 'busy' ? 'active-busy' : ''}" onclick="doctorSetAvailabilityStatus('busy')">Busy</button>
          <button type="button" class="doctor-status-btn ${doc.status === 'offline' ? 'active-offline' : ''}" onclick="doctorSetAvailabilityStatus('offline')">Offline</button>
        </div>
      </div>

      <div class="settings-actions-section-label">Security</div>

      <button type="button" class="settings-action-card" onclick="openDoctorChangePasswordModal()">
        <div class="settings-action-icon info"><i class="fas fa-key"></i></div>
        <div class="settings-action-info">
          <div class="settings-action-title">Change Password</div>
          <div class="settings-action-desc">Update your practitioner sign-in password</div>
        </div>
        <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
      </button>

      <div class="settings-actions-section-label" style="margin-top:0.35rem;">Session</div>

      <button type="button" class="settings-action-card danger" onclick="openDoctorLogoutModal()">
        <div class="settings-action-icon danger"><i class="fas fa-sign-out-alt"></i></div>
        <div class="settings-action-info">
          <div class="settings-action-title">Log Out</div>
          <div class="settings-action-desc">Sign out of your doctor account on this device</div>
        </div>
        <div class="settings-action-arrow"><i class="fas fa-chevron-right"></i></div>
      </button>
    </div>
  `;
}

function handleDoctorAvatarUpload(input: HTMLInputElement): void {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please select a valid image file', 'error');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 320;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        const valInput = document.getElementById('docProfAvatar') as HTMLInputElement | null;
        const previewEl = document.getElementById('docProfAvatarPreview') as HTMLImageElement | null;
        if (valInput) valInput.value = compressed;
        if (previewEl) previewEl.src = compressed;
        input.value = '';
      }
    };
    img.onerror = () => {
      showToast('Unable to read selected image file', 'error');
      input.value = '';
    };
    img.src = String(reader.result || '');
  };
  reader.readAsDataURL(file);
}

function openDoctorEditProfileModal(): void {
  const doc = doctorState.doctor;
  if (!doc) return;
  const clinicOptions = doctorState.clinics
    .map((c) => `<option value="${escHtml(c.id)}" ${c.id === doc.clinicId ? 'selected' : ''}>${escHtml(c.name)}</option>`)
    .join('');

  openDoctorModal(
    'Edit Doctor Profile',
    `
      <div style="display:flex;align-items:center;gap:0.85rem;margin-bottom:1rem;padding:0.75rem;background:var(--gray-50);border:1.5px solid var(--gray-200);border-radius:14px;">
        <img id="docProfAvatarPreview" src="${escHtml(doc.avatar)}" alt="${escHtml(doc.name)}" style="width:58px;height:58px;border-radius:14px;object-fit:cover;border:1.5px solid var(--gray-200);flex-shrink:0;">
        <div style="flex:1;min-width:0;">
          <input type="file" id="docProfAvatarFile" accept="image/*" style="display:none;" onchange="handleDoctorAvatarUpload(this)">
          <button type="button" class="admin-action-btn" onclick="document.getElementById('docProfAvatarFile').click()"><i class="fas fa-camera"></i> Change Photo</button>
          <input type="hidden" id="docProfAvatar" value="${escHtml(doc.avatar)}">
        </div>
      </div>
      <div class="inline-form-group"><label class="inline-form-label" for="docProfName">Full Name *</label><input type="text" class="inline-form-input" id="docProfName" value="${escHtml(doc.name)}"></div>
      <div class="inline-form-group"><label class="inline-form-label" for="docProfEmail">Work Email *</label><input type="email" class="inline-form-input" id="docProfEmail" value="${escHtml(doc.email)}"></div>
      <div class="inline-form-group"><label class="inline-form-label" for="docProfClinic">Affiliated Clinic *</label><select class="inline-form-input" id="docProfClinic">${clinicOptions}</select></div>
      <div class="admin-form-grid-2">
        <div class="inline-form-group"><label class="inline-form-label" for="docProfSpec">Specialty</label><input type="text" class="inline-form-input" id="docProfSpec" value="${escHtml(doc.specialty)}"></div>
        <div class="inline-form-group"><label class="inline-form-label" for="docProfDeg">Degree</label><input type="text" class="inline-form-input" id="docProfDeg" value="${escHtml(doc.degree)}"></div>
        <div class="inline-form-group"><label class="inline-form-label" for="docProfUni">University</label><input type="text" class="inline-form-input" id="docProfUni" value="${escHtml(doc.university)}"></div>
        <div class="inline-form-group"><label class="inline-form-label" for="docProfExp">Experience</label><input type="text" class="inline-form-input" id="docProfExp" value="${escHtml(doc.experience)}"></div>
        <div class="inline-form-group"><label class="inline-form-label" for="docProfWa">WhatsApp</label><input type="text" class="inline-form-input" id="docProfWa" value="${escHtml(doc.whatsapp)}"></div>
        <div class="inline-form-group"><label class="inline-form-label" for="docProfFb">Facebook URL</label><input type="text" class="inline-form-input" id="docProfFb" value="${escHtml(doc.facebook)}"></div>
      </div>
      <div class="inline-form-group"><label class="inline-form-label" for="docProfAbout">Practice Bio</label><textarea class="review-textarea" id="docProfAbout" style="min-height:85px;margin-bottom:0;">${escHtml(doc.about)}</textarea></div>
      <div style="display:flex;gap:0.65rem;margin-top:0.75rem;">
        <button type="button" class="btn-secondary-full" onclick="closeDoctorModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveDoctorProfileSettings()" style="flex:1.2;">Save Profile</button>
      </div>
    `
  );
}

async function saveDoctorProfileSettings(): Promise<void> {
  const btn = document.querySelector('#doctorModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const name = ((document.getElementById('docProfName') as HTMLInputElement | null)?.value || '').trim();
      const email = ((document.getElementById('docProfEmail') as HTMLInputElement | null)?.value || '').trim();
      const clinicId = ((document.getElementById('docProfClinic') as HTMLSelectElement | null)?.value || '').trim();
      if (!name || !email || !clinicId) {
        showToast('Name, email, and clinic are required', 'error');
        return;
      }
      await doctorApiJson('/api/doctor/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          email,
          clinicId,
          avatar: ((document.getElementById('docProfAvatar') as HTMLInputElement | null)?.value || '').trim() || undefined,
          specialty: ((document.getElementById('docProfSpec') as HTMLInputElement | null)?.value || '').trim(),
          degree: ((document.getElementById('docProfDeg') as HTMLInputElement | null)?.value || '').trim(),
          university: ((document.getElementById('docProfUni') as HTMLInputElement | null)?.value || '').trim(),
          experience: ((document.getElementById('docProfExp') as HTMLInputElement | null)?.value || '').trim(),
          whatsapp: ((document.getElementById('docProfWa') as HTMLInputElement | null)?.value || '').trim(),
          facebook: ((document.getElementById('docProfFb') as HTMLInputElement | null)?.value || '').trim(),
          about: ((document.getElementById('docProfAbout') as HTMLTextAreaElement | null)?.value || '').trim(),
        }),
      });
      try {
        localStorage.removeItem(CACHE_KEYS.DIRECTORY);
      } catch {
        // ignore
      }
      closeDoctorModal();
      await refreshDoctorWorkspace();
      showToast('Profile updated', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openDoctorChangePasswordModal(): void {
  openDoctorModal(
    'Change Password',
    `
      <div class="inline-form-group">
        <label class="inline-form-label" for="docPassCur">Current Password *</label>
        <div class="password-input-wrap">
          <input type="password" class="inline-form-input" id="docPassCur" placeholder="Enter current password" autocomplete="current-password">
          <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('docPassCur', this)"><i class="fas fa-eye"></i></button>
        </div>
      </div>
      <div class="inline-form-group">
        <label class="inline-form-label" for="docPassNew">New Password (min 6 chars) *</label>
        <div class="password-input-wrap">
          <input type="password" class="inline-form-input" id="docPassNew" placeholder="Enter new password" autocomplete="new-password">
          <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('docPassNew', this)"><i class="fas fa-eye"></i></button>
        </div>
      </div>
      <div class="inline-form-group" style="margin-bottom:1.15rem;">
        <label class="inline-form-label" for="docPassConfirm">Confirm New Password *</label>
        <div class="password-input-wrap">
          <input type="password" class="inline-form-input" id="docPassConfirm" placeholder="Re-enter new password" autocomplete="new-password" onkeydown="if(event.key==='Enter')saveDoctorPasswordSettings()">
          <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('docPassConfirm', this)"><i class="fas fa-eye"></i></button>
        </div>
      </div>
      <div style="display:flex;gap:0.65rem;">
        <button type="button" class="btn-secondary-full" onclick="closeDoctorModal()" style="flex:1;">Cancel</button>
        <button type="button" class="btn-primary-full" onclick="saveDoctorPasswordSettings()" style="flex:1.2;">Update Password</button>
      </div>
    `,
    { compact: true }
  );
}

async function saveDoctorPasswordSettings(): Promise<void> {
  const btn = document.querySelector('#doctorModalCard .btn-primary-full') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(btn, async () => {
      const currentPassword = (document.getElementById('docPassCur') as HTMLInputElement | null)?.value || '';
      const newPassword = (document.getElementById('docPassNew') as HTMLInputElement | null)?.value || '';
      const confirmPassword = (document.getElementById('docPassConfirm') as HTMLInputElement | null)?.value || '';
      if (!currentPassword) {
        showToast('Please enter your current password', 'error');
        return;
      }
      if (newPassword.length < 6) {
        showToast('New password must be at least 6 characters', 'error');
        return;
      }
      if (newPassword !== confirmPassword) {
        showToast('New password and confirmation do not match', 'error');
        return;
      }
      await doctorApiJson('/api/doctor/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      closeDoctorModal();
      showToast('Password updated successfully', 'success');
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

// ==================== LOGOUT MODAL ====================
function openLogoutModal(): void {
  const curHash = window.location.hash || '';
  if (curHash !== '#logout') {
    (window as any).__prevHashBeforeLogout = curHash;
  }
  document.getElementById('logoutOverlay')?.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('logout');
}
function closeLogoutModal(): void {
  const prev = (window as any).__prevHashBeforeLogout as string | undefined;
  if (window.location.hash === '#logout') {
    try {
      history.replaceState(
        null,
        '',
        prev && prev !== '#logout' ? prev : window.location.pathname + window.location.search
      );
    } catch {
      popHashIf('logout');
    }
  }
  hideLogoutUI();
}
function hideLogoutUI(): void {
  const overlay = document.getElementById('logoutOverlay');
  if (!overlay || !overlay.classList.contains('active') || overlay.classList.contains('closing')) return;
  overlay.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 250);
}
async function confirmLogout(): Promise<void> {
  const logoutBtn = document.getElementById('logoutConfirmBtn') as HTMLButtonElement | null;
  await withButtonSpinner(logoutBtn, async () => {
    clearClientCache();
    try {
      await Promise.allSettled([
        apiJson('/api/auth/logout', { method: 'POST' }),
        signOut(firebaseAuth),
      ]);
    } catch (err) {
      console.error(err);
    }
    const overlay = document.getElementById('logoutOverlay');
    overlay?.classList.remove('active', 'closing');
    popHashIf('logout');
    markLoggedOutState();
    resetClientUserState();
    closeAllOverlays();
    document.getElementById('sidebar')?.classList.remove('active', 'closing');
    document.getElementById('sidebarOverlay')?.classList.remove('active', 'closing');
    openAuthPage();
    showToast('Logged out successfully', 'success');
  });
}

// ==================== DELETE MODAL ====================
function openDeleteModal(
  title: string,
  text: string,
  type: 'pet' | 'owner' | 'vaccine-history' | 'vaccine-dose' | 'review',
  id: string | null,
  meta?: { historyId?: string; doseIndex?: number; vaccineName?: string; petName?: string; doseLabel?: string; reviewId?: number; doctorId?: string }
): void {
  const curHash = window.location.hash || '';
  if (!curHash.startsWith('#delete-modal')) {
    (window as any).__prevHashBeforeDeleteModal = curHash;
    (window as any).__pushedDeleteModalHash = true;
  } else {
    (window as any).__pushedDeleteModalHash = false;
  }
  deleteActionContext = { type, id, meta };
  const pageTitle = document.getElementById('deletePageTitle');
  const delTitle = document.getElementById('deleteSuccessTitle');
  const delText = document.getElementById('deleteSuccessText');
  const confirmBtn = document.getElementById('deleteModalConfirmBtn') as HTMLButtonElement | null;
  const inputWrap = document.getElementById('deleteConfirmInputWrap');
  const warningCard = document.getElementById('deleteWarningCard');
  if (pageTitle) {
    pageTitle.textContent =
      type === 'vaccine-history'
        ? 'Delete Vaccine'
        : type === 'vaccine-dose'
          ? 'Delete Vaccine Dose'
          : 'Delete';
  }
  if (delTitle) delTitle.textContent = title;
  if (delText) {
    if (type === 'vaccine-history') {
      const vacHtml = `<strong style="color:var(--dark);font-weight:700;">${escHtml(meta?.vaccineName || 'this vaccine')}</strong>`;
      const petHtml = `<strong style="color:var(--dark);font-weight:700;">${escHtml(meta?.petName || 'your pet')}</strong>`;
      delText.innerHTML = `This action cannot be undone. All dose records for ${vacHtml} (${petHtml}) will be permanently removed.`;
    } else if (type === 'vaccine-dose') {
      const doseHtml = `<strong style="color:var(--dark);font-weight:700;">${escHtml((meta?.doseLabel || 'dose').toLowerCase())}</strong>`;
      const vacHtml = `<strong style="color:var(--dark);font-weight:700;">${escHtml(meta?.vaccineName || 'this vaccine')}</strong>`;
      const petHtml = `<strong style="color:var(--dark);font-weight:700;">${escHtml(meta?.petName || 'your pet')}</strong>`;
      delText.innerHTML = `This will remove the administered ${doseHtml} details for ${vacHtml} (${petHtml}).`;
    } else if (type === 'pet') {
      const petName = meta?.petName || petsData.find((p) => p.id === id)?.name || 'this pet';
      const petHtml = `<strong style="color:var(--dark);font-weight:700;">${escHtml(petName)}</strong>`;
      delText.innerHTML = `This action cannot be undone. All vaccination records and history for ${petHtml} will be permanently removed.`;
    } else {
      delText.textContent = text;
    }
  }
  if (warningCard) {
    warningCard.style.display = type === 'vaccine-history' || type === 'vaccine-dose' ? 'none' : 'flex';
  }
  if (inputWrap) {
    if (type === 'owner') {
      const isGoogle = ownerData.authProvider === 'google';
      inputWrap.style.display = 'block';
      inputWrap.innerHTML = `
        <label class="inline-form-label" style="margin-bottom:0.4rem;">${
          isGoogle
            ? 'Confirm Password (if set for email login)'
            : 'Enter Your Account Password *'
        }</label>
        <div class="password-input-wrap">
          <input type="password" class="inline-form-input" id="deleteConfirmInput" placeholder="${
            isGoogle ? 'Enter password (optional if Google-only)' : 'Enter your password'
          }" autocomplete="current-password">
          <button type="button" class="password-toggle-btn" aria-label="Show password" title="Show password" onclick="togglePasswordVisibility('deleteConfirmInput', this)">
            <i class="fas fa-eye"></i>
          </button>
        </div>
      `;
    } else if (type === 'pet') {
      const petName = meta?.petName || petsData.find((p) => p.id === id)?.name || 'Pet';
      const expectedPhrase = `DELETE-${petName}`;
      inputWrap.style.display = 'block';
      inputWrap.innerHTML = `
        <label class="inline-form-label" style="margin-bottom:0.4rem;">Type <strong>${escHtml(expectedPhrase)}</strong> to confirm *</label>
        <input type="text" class="inline-form-input" id="deleteConfirmInput" placeholder="${escHtml(expectedPhrase)}" autocomplete="off">
      `;
    } else {
      inputWrap.style.display = 'none';
      inputWrap.innerHTML = '';
    }
  }
  if (confirmBtn) {
    confirmBtn.innerHTML = '<i class="fas fa-trash-alt" style="margin-right:0.4rem;"></i> Delete';
    confirmBtn.disabled = false;
  }
  const cState = document.getElementById('deleteConfirmState');
  const sState = document.getElementById('deleteSuccessState');
  if (cState) cState.style.display = 'block';
  if (sState) sState.style.display = 'none';
  const page = document.getElementById('deleteSuccessPage');
  page?.classList.remove('closing');
  page?.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('delete-modal');
}
function closeDeleteModal(): void {
  closeDeleteSuccessPage();
}
function hideDeleteModalUI(): void {
  const page = document.getElementById('deleteSuccessPage');
  (window as any).__pushedDeleteModalHash = false;
  deleteActionContext = null;
  if (!page || !page.classList.contains('active') || page.classList.contains('closing')) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    const cState = document.getElementById('deleteConfirmState');
    const sState = document.getElementById('deleteSuccessState');
    const inputWrap = document.getElementById('deleteConfirmInputWrap');
    if (cState) cState.style.display = 'block';
    if (sState) sState.style.display = 'none';
    if (inputWrap) {
      inputWrap.style.display = 'none';
      inputWrap.innerHTML = '';
    }
    if (!document.querySelector('.full-page-overlay.active') && !document.getElementById('logoutOverlay')?.classList.contains('active')) {
      document.body.style.overflow = '';
    }
  }, 300);
}
function syncDeleteModalWithHash(): void {
  if (!isHashRoute('delete-modal') && !isHashRoute('delete-success')) {
    hideDeleteModalUI();
  }
}
async function confirmDeleteAction(): Promise<void> {
  if (!deleteActionContext) return;
  const { type, id, meta } = deleteActionContext;
  const confirmInput = document.getElementById('deleteConfirmInput') as HTMLInputElement | null;

  if (type === 'pet' && id) {
    const pet = petsData.find((p) => p.id === id);
    const petName = meta?.petName || pet?.name || 'Pet';
    const expectedPhrase = `DELETE-${petName}`;
    const typedVal = (confirmInput?.value || '').trim();
    if (typedVal !== expectedPhrase) {
      showToast(`Please type ${expectedPhrase} to confirm deletion`, 'error');
      confirmInput?.focus();
      return;
    }
  } else if (type === 'owner') {
    const passwordVal = confirmInput?.value || '';
    if (ownerData.authProvider !== 'google' && !passwordVal) {
      showToast('Please enter your password to confirm account deletion', 'error');
      confirmInput?.focus();
      return;
    }
  }

  const confirmBtn = document.getElementById('deleteModalConfirmBtn') as HTMLButtonElement | null;
  if (confirmBtn) {
    confirmBtn.innerHTML =
      '<div style="width:16px;height:16px;border:2px solid rgba(255,255,255,0.3);border-top-color:var(--white);border-radius:50%;animation:spin 0.8s linear infinite;margin:0 auto;"></div>';
    confirmBtn.disabled = true;
  }

  try {
    if (type === 'pet' && id) {
      const pet = petsData.find((p) => p.id === id);
      const petName = pet ? pet.name : 'Pet';
      await apiJson(`/api/pets/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refreshBootstrap();

      document.getElementById('petHistoryModalPage')?.classList.remove('active');
      document.getElementById('petIneligibleModalPage')?.classList.remove('active');
      const petDetailPage = document.getElementById('petDetailPage');
      if (petDetailPage && petDetailPage.classList.contains('active')) {
        petDetailPage.classList.remove('active');
        clearHashIf('pet-detail');
      }
      if (document.getElementById('managePetsPage')?.classList.contains('active')) {
        renderManagePetsPage();
        (window as any).__prevHashBeforeDeleteModal = '#manage-pets';
      } else if (document.getElementById('petsListPage')?.classList.contains('active')) {
        (window as any).__prevHashBeforeDeleteModal = '#pets-list';
      } else {
        (window as any).__prevHashBeforeDeleteModal = '';
      }
      if (document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
      }
      renderPetsList();
      renderDashboard();

      deleteActionContext = null;
      const pageTitle = document.getElementById('deletePageTitle');
      const doneTitle = document.getElementById('deleteDoneTitle');
      const doneText = document.getElementById('deleteDoneText');
      if (pageTitle) pageTitle.textContent = 'Deleted';
      if (doneTitle) doneTitle.textContent = `${petName} Deleted Successfully!`;
      if (doneText) doneText.textContent = `All records for ${petName} have been removed.`;
      const cState = document.getElementById('deleteConfirmState');
      const sState = document.getElementById('deleteSuccessState');
      if (cState) cState.style.display = 'none';
      if (sState) sState.style.display = 'block';
    } else if (type === 'vaccine-history' && id) {
      const vacName = meta?.vaccineName || 'Vaccine';
      const petName = meta?.petName || 'your pet';
      const res = await apiJson<{ deleted: boolean; historyId: string; petId: string }>(
        `/api/vaccines/history/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      await refreshBootstrap();

      const historyOpen = document.getElementById('historyFullPage')?.classList.contains('active');
      if (historyOpen) {
        closeHistoryFullPage();
      }
      if (document.getElementById('petHistoryModalPage')?.classList.contains('active') && selectedPetId) {
        (window as any).__prevHashBeforeDeleteModal = `#pet-history/${selectedPetId}`;
        renderPetHistoryModal(selectedPetId);
      } else if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
        (window as any).__prevHashBeforeDeleteModal = `#pet-detail/${selectedPetId}`;
        renderPetDetailContent(selectedPetId);
      } else {
        (window as any).__prevHashBeforeDeleteModal = '';
      }
      if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
        renderPetDetailContent(selectedPetId);
      }
      renderDashboard();

      deleteActionContext = null;
      const pageTitle = document.getElementById('deletePageTitle');
      const doneTitle = document.getElementById('deleteDoneTitle');
      const doneText = document.getElementById('deleteDoneText');
      if (pageTitle) pageTitle.textContent = 'Deleted';
      if (doneTitle) doneTitle.textContent = `${vacName} Record Deleted!`;
      if (doneText) doneText.textContent = `The vaccination record for ${petName} has been removed.`;
      const cState = document.getElementById('deleteConfirmState');
      const sState = document.getElementById('deleteSuccessState');
      if (cState) cState.style.display = 'none';
      if (sState) sState.style.display = 'block';
    } else if (type === 'vaccine-dose' && meta?.historyId && typeof meta.doseIndex === 'number') {
      const historyId = meta.historyId;
      const doseIndex = meta.doseIndex;
      const vacName = meta.vaccineName || 'Vaccine';
      const doseLabel = meta.doseLabel || `Dose ${doseIndex + 1}`;
      const res = await apiJson<{ deleted: boolean; deletedHistory: boolean; historyId: string; petId: string }>(
        `/api/vaccines/history/${encodeURIComponent(historyId)}/doses/${doseIndex}`,
        { method: 'DELETE' }
      );
      await refreshBootstrap();

      closeAdministerVaccinePage();

      const historyOpen = document.getElementById('historyFullPage')?.classList.contains('active');
      const detailOpen = document.getElementById('history-full-step-detail')?.classList.contains('active');
      if (historyOpen) {
        if (res.deletedHistory) {
          closeHistoryFullPage();
          (window as any).__prevHashBeforeDeleteModal = selectedPetId ? `#pet-detail/${selectedPetId}` : '';
        } else if (detailOpen) {
          const freshItem = vaccineHistory.find((h) => h.id === historyId);
          const detailEl = document.getElementById('historyFullVaccineDetailContent');
          if (freshItem && detailEl) {
            detailEl.innerHTML = renderVaccineDetailContent(freshItem);
          }
          (window as any).__prevHashBeforeDeleteModal = `#history-detail/${historyId}`;
        }
      } else if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
        (window as any).__prevHashBeforeDeleteModal = `#pet-detail/${selectedPetId}`;
      } else {
        (window as any).__prevHashBeforeDeleteModal = '';
      }

      if (document.getElementById('petHistoryModalPage')?.classList.contains('active') && selectedPetId) {
        renderPetHistoryModal(selectedPetId);
      }
      if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
        renderPetDetailContent(selectedPetId);
      }
      renderDashboard();

      deleteActionContext = null;
      const pageTitle = document.getElementById('deletePageTitle');
      const doneTitle = document.getElementById('deleteDoneTitle');
      const doneText = document.getElementById('deleteDoneText');
      if (pageTitle) pageTitle.textContent = 'Deleted';
      if (doneTitle) {
        doneTitle.textContent = res.deletedHistory ? `${vacName} Record Deleted!` : `${doseLabel} Deleted!`;
      }
      if (doneText) {
        doneText.textContent = res.deletedHistory
          ? `No administered doses remained, so the ${vacName} record was removed.`
          : `${doseLabel} for ${vacName} has been removed.`;
      }
      const cState = document.getElementById('deleteConfirmState');
      const sState = document.getElementById('deleteSuccessState');
      if (cState) cState.style.display = 'none';
      if (sState) sState.style.display = 'block';
    } else if (type === 'review' && meta?.reviewId) {
      const reviewId = meta.reviewId;
      await apiJson(`/api/reviews/${encodeURIComponent(String(reviewId))}`, { method: 'DELETE' });
      try {
        localStorage.removeItem(CACHE_KEYS.DIRECTORY);
      } catch {
        // ignore
      }
      await Promise.all([refreshBootstrap(), ensureDirectoryLoaded(true)]);

      if (document.getElementById('doctorProfilePage')?.classList.contains('active') && activeDoctorProfileId) {
        renderDoctorProfileContent(activeDoctorProfileId);
      }
      if (document.getElementById('clinicProfilePage')?.classList.contains('active') && activeClinicProfileId) {
        renderClinicProfileContent(activeClinicProfileId);
      }
      if (document.getElementById('userReviewsPage')?.classList.contains('active')) {
        renderUserReviewsPage();
        (window as any).__prevHashBeforeDeleteModal = '#user-reviews';
      } else if (document.getElementById('doctorProfilePage')?.classList.contains('active') && activeDoctorProfileId) {
        (window as any).__prevHashBeforeDeleteModal = `#doctor-profile/${activeDoctorProfileId}`;
      } else if (document.getElementById('clinicProfilePage')?.classList.contains('active') && activeClinicProfileId) {
        (window as any).__prevHashBeforeDeleteModal = `#clinic-profile/${activeClinicProfileId}`;
      } else {
        (window as any).__prevHashBeforeDeleteModal = '';
      }
      if (document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
      }

      deleteActionContext = null;
      const pageTitle = document.getElementById('deletePageTitle');
      const doneTitle = document.getElementById('deleteDoneTitle');
      const doneText = document.getElementById('deleteDoneText');
      if (pageTitle) pageTitle.textContent = 'Deleted';
      if (doneTitle) doneTitle.textContent = 'Review Deleted!';
      if (doneText) doneText.textContent = 'Your review has been removed.';
      const cState = document.getElementById('deleteConfirmState');
      const sState = document.getElementById('deleteSuccessState');
      if (cState) cState.style.display = 'none';
      if (sState) sState.style.display = 'block';
    } else if (type === 'owner') {
      const password = confirmInput?.value || '';
      await apiJson('/api/owner', {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      await signOut(firebaseAuth).catch(() => {});
      clearClientCache();
      markLoggedOutState();
      resetClientUserState();
      deleteActionContext = null;
      (window as any).__prevHashBeforeDeleteModal = '';
      closeDeleteSuccessPage();
      closeAllOverlays();
      openAuthPage();
      showToast('Profile deleted permanently', 'info');
    }
  } catch (err) {
    showToast((err as Error).message, 'error');
    if (confirmBtn) {
      confirmBtn.innerHTML = '<i class="fas fa-trash-alt" style="margin-right:0.4rem;"></i> Delete';
      confirmBtn.disabled = false;
    }
  }
}
function closeDeleteSuccessPage(): void {
  const page = document.getElementById('deleteSuccessPage');
  const pushed = Boolean((window as any).__pushedDeleteModalHash);
  const restoreTo = String((window as any).__prevHashBeforeDeleteModal || '');
  (window as any).__prevHashBeforeDeleteModal = '';
  if (page && page.classList.contains('active')) {
    hideDeleteModalUI();
  }
  if (window.location.hash.startsWith('#delete-modal') || window.location.hash.startsWith('#delete-success')) {
    if (pushed && !restoreTo.startsWith('#delete-')) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    if (restoreTo) {
      try {
        history.replaceState(null, '', restoreTo);
      } catch {
        window.location.hash = restoreTo.replace(/^#/, '');
      }
    } else if (document.getElementById('settingsPage')?.classList.contains('active')) {
      try {
        history.replaceState(null, '', '#settings');
      } catch {
        window.location.hash = 'settings';
      }
    } else {
      clearHashIf('delete-success');
      clearHashIf('delete-modal');
    }
  } else {
    clearHashIf('delete-success');
    clearHashIf('delete-modal');
  }
}

// ==================== OWNER PROFILE EDIT & DELETE ====================
function updateOwnerFormAvatarPreview(): void {
  const customAvatar = ((document.getElementById('ownerFormAvatar') as HTMLInputElement | null)?.value || '').trim();
  const preview = document.getElementById('ownerFormAvatarPreview') as HTMLImageElement | null;
  const resetBtn = document.getElementById('ownerAvatarResetBtn') as HTMLButtonElement | null;
  const hint = document.getElementById('ownerAvatarHint');
  if (preview) {
    preview.src = customAvatar || DEFAULT_OWNER_AVATAR;
  }
  if (resetBtn) {
    resetBtn.style.display = customAvatar ? 'inline-flex' : 'none';
  }
  if (hint) {
    hint.textContent = customAvatar
      ? 'Custom photo ready — click Save Changes to apply'
      : 'Default avatar will be shown if no photo is uploaded';
  }
}

function resetOwnerAvatarToDefault(): void {
  const avatarInput = document.getElementById('ownerFormAvatar') as HTMLInputElement | null;
  const fileInput = document.getElementById('ownerFormAvatarFile') as HTMLInputElement | null;
  if (avatarInput) avatarInput.value = '';
  if (fileInput) fileInput.value = '';
  updateOwnerFormAvatarPreview();
}

function handleOwnerAvatarUpload(input: HTMLInputElement): void {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please select a valid image file', 'error');
    input.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 320;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.8);
        const avatarInput = document.getElementById('ownerFormAvatar') as HTMLInputElement | null;
        if (avatarInput) avatarInput.value = compressed;
        updateOwnerFormAvatarPreview();
        input.value = '';
        showToast('Photo selected. Click Save Changes to upload.', 'info');
      }
    };
    img.onerror = () => {
      input.value = '';
      showToast('Could not read the selected image', 'error');
    };
    img.src = String(reader.result || '');
  };
  reader.onerror = () => {
    input.value = '';
    showToast('Could not read the selected file', 'error');
  };
  reader.readAsDataURL(file);
}

function initSelect2Field(
  el: HTMLSelectElement | null,
  options: { placeholder: string; tags?: boolean; allowClear?: boolean }
): void {
  if (!el) return;
  const $el = $(el) as any;
  if (typeof $el.select2 === 'function') {
    if ($el.hasClass('select2-hidden-accessible')) {
      $el.select2('destroy');
    }
    $el.select2({
      width: '100%',
      minimumResultsForSearch: 0,
      tags: Boolean(options.tags),
      allowClear: Boolean(options.allowClear),
      placeholder: options.placeholder,
      dropdownParent: $('#ownerFormPage'),
    });
  }
}

function populateOwnerPostOfficeSelect(division: string, district: string, selectedPostOffice = ''): void {
  const poEl = document.getElementById('ownerFormPostOffice') as HTMLSelectElement | null;
  if (!poEl) return;
  const formattedSelected = formatPostOfficeDisplay(selectedPostOffice);
  const suggestions = district ? [...getBdPostOfficesForDistrict(division, district)] : [];
  if (formattedSelected && !suggestions.some((po) => po.toLowerCase() === formattedSelected.toLowerCase())) {
    suggestions.unshift(formattedSelected);
  }
  poEl.innerHTML =
    `<option value=""></option>` +
    suggestions.map((po) => `<option value="${escHtml(po)}">${escHtml(po)}</option>`).join('');
  poEl.disabled = !district;
  const match = suggestions.find((po) => po.toLowerCase() === formattedSelected.toLowerCase()) || '';
  poEl.value = match;
  initSelect2Field(poEl, {
    placeholder: district ? 'Select or type Post Office - PostCode...' : 'Select District first',
    tags: true,
    allowClear: true,
  });
  if (match && typeof ($(poEl) as any).select2 === 'function') {
    ($(poEl) as any).val(match).trigger('change.select2');
  }
}

function populateOwnerUpazilaSelect(
  division: string,
  district: string,
  selectedUpazila = '',
  selectedPostOffice = ''
): void {
  const upazilaEl = document.getElementById('ownerFormUpazila') as HTMLSelectElement | null;
  if (!upazilaEl) return;
  const list = district ? [...getBdUpazilasForDistrict(division, district)] : [];
  if (selectedUpazila && !list.some((u) => u.toLowerCase() === selectedUpazila.toLowerCase())) {
    list.unshift(selectedUpazila);
  }
  upazilaEl.innerHTML =
    `<option value=""></option>` +
    list.map((u) => `<option value="${escHtml(u)}">${escHtml(u)}</option>`).join('');
  upazilaEl.disabled = !district;
  const match = list.find((u) => u.toLowerCase() === selectedUpazila.toLowerCase()) || '';
  upazilaEl.value = match;
  initSelect2Field(upazilaEl, {
    placeholder: district ? 'Select Upazila / Thana...' : 'Select District first',
  });
  if (match && typeof ($(upazilaEl) as any).select2 === 'function') {
    ($(upazilaEl) as any).val(match).trigger('change.select2');
  }
  populateOwnerPostOfficeSelect(division, district, selectedPostOffice);
}

function populateOwnerDistrictSelect(
  division: string,
  selectedDistrict = '',
  selectedUpazila = '',
  selectedPostOffice = ''
): void {
  const distEl = document.getElementById('ownerFormDistrict') as HTMLSelectElement | null;
  if (!distEl) return;
  const districts = division ? getBdDistrictsForDivision(division) : [];
  distEl.innerHTML =
    `<option value=""></option>` +
    districts.map((d) => `<option value="${escHtml(d.name)}">${escHtml(d.name)}</option>`).join('');
  distEl.disabled = !division;
  const match = districts.find((d) => d.name.toLowerCase() === normalizeBdName(selectedDistrict).toLowerCase())?.name || '';
  distEl.value = match;
  initSelect2Field(distEl, {
    placeholder: division ? 'Select District...' : 'Select Division first',
  });
  if (match && typeof ($(distEl) as any).select2 === 'function') {
    ($(distEl) as any).val(match).trigger('change.select2');
  }
  populateOwnerUpazilaSelect(division, match, selectedUpazila, selectedPostOffice);
}

function openOwnerProfileForm(): void {
  const curHash = window.location.hash || '';
  if (curHash !== '#owner-form') {
    (window as any).__pushedOwnerFormHash = true;
  } else {
    (window as any).__pushedOwnerFormHash = false;
  }
  document.getElementById('ownerFormPage')?.classList.add('active');
  const title = document.getElementById('ownerFormTitle');
  if (title) title.textContent = 'Edit Profile';
  const body = document.getElementById('ownerFormBody');
  const currentAvatar = normalizeOwnerAvatar(ownerData.avatar);
  const storedCustomAvatar = currentAvatar !== DEFAULT_OWNER_AVATAR ? currentAvatar : '';
  const inferred = inferBdFieldsFromLocation(ownerData.location || '');
  const initDivision = normalizeBdName(ownerData.division || inferred.division);
  const initDistrict = normalizeBdName(ownerData.district || inferred.district);
  const initUpazila = normalizeBdName(ownerData.upazila || inferred.upazila);
  const initPostOffice = formatPostOfficeDisplay((ownerData.postOffice || inferred.postOffice || '').trim());
  const divisions = getBdDivisionNames();

  if (body) {
    body.innerHTML = `
      <div class="inline-form-group">
        <label class="inline-form-label">Profile Photo</label>
        <input type="hidden" id="ownerFormAvatar" value="${escHtml(storedCustomAvatar)}">
        <input type="file" id="ownerFormAvatarFile" accept="image/*" style="display:none;" onchange="handleOwnerAvatarUpload(this)">
        <div class="pet-avatar-upload-card">
          <img id="ownerFormAvatarPreview" class="pet-avatar-preview" src="${escHtml(storedCustomAvatar || DEFAULT_OWNER_AVATAR)}" alt="Profile preview" style="border-radius:50%;">
          <div class="pet-avatar-upload-actions">
            <div class="pet-avatar-btn-row">
              <button type="button" class="pet-upload-btn" id="ownerUploadPhotoBtn" onclick="document.getElementById('ownerFormAvatarFile').click()">
                <i class="fas fa-cloud-upload-alt"></i> Upload Photo
              </button>
              <button type="button" class="pet-reset-btn" id="ownerAvatarResetBtn" style="display:${storedCustomAvatar ? 'inline-flex' : 'none'};" onclick="resetOwnerAvatarToDefault()">
                <i class="fas fa-undo"></i> Default
              </button>
            </div>
            <span id="ownerAvatarHint" style="font-size:0.75rem;color:var(--gray-500);font-weight:500;">${
              storedCustomAvatar ? 'Custom photo ready to save' : 'Default avatar will be shown if no photo is uploaded'
            }</span>
          </div>
        </div>
      </div>
      <div class="inline-form-group"><label class="inline-form-label" for="ownerFormName">Full Name *</label><input type="text" class="inline-form-input" id="ownerFormName" value="${escHtml(ownerData.name || '')}"></div>
      <div class="inline-form-group">
        <label class="inline-form-label" for="ownerFormEmail">Email</label>
        <input type="email" class="inline-form-input" id="ownerFormEmail" value="${escHtml(ownerData.email || '')}" readonly style="background:var(--gray-100);color:var(--gray-600);cursor:not-allowed;">
      </div>
      <div class="inline-form-group"><label class="inline-form-label" for="ownerFormPhone">Mobile Number</label><input type="tel" class="inline-form-input" id="ownerFormPhone" value="${escHtml(ownerData.phone === 'Not provided' ? '' : ownerData.phone || '')}" placeholder="e.g. +880 1712-345678"></div>
      <div style="margin-top:0.25rem;padding:0.9rem;border:1.5px solid var(--gray-200);border-radius:14px;background:var(--gray-50);margin-bottom:0.9rem;">
        <div style="font-size:0.8rem;font-weight:800;color:var(--dark);margin-bottom:0.65rem;display:flex;align-items:center;gap:0.4rem;">
          <i class="fas fa-map-marker-alt" style="color:var(--primary);"></i> Address in Bangladesh
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label" for="ownerFormDivision">Division</label>
          <select class="inline-form-input" id="ownerFormDivision">
            <option value=""></option>
            ${divisions.map((div) => `<option value="${escHtml(div)}" ${div.toLowerCase() === initDivision.toLowerCase() ? 'selected' : ''}>${escHtml(div)}</option>`).join('')}
          </select>
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label" for="ownerFormDistrict">District</label>
          <select class="inline-form-input" id="ownerFormDistrict"></select>
        </div>
        <div class="inline-form-group">
          <label class="inline-form-label" for="ownerFormUpazila">Upazila / Thana</label>
          <select class="inline-form-input" id="ownerFormUpazila"></select>
        </div>
        <div class="inline-form-group" style="margin-bottom:0;">
          <label class="inline-form-label" for="ownerFormPostOffice">Post Office (postoffice - postcode)</label>
          <select class="inline-form-input" id="ownerFormPostOffice"></select>
        </div>
      </div>
      <button class="btn-primary-full" id="ownerSaveBtn" onclick="saveOwnerProfile()" style="margin-top:0.25rem;"><i class="fas fa-save" style="margin-right:0.5rem;"></i> Save Changes</button>
    `;

    const divEl = document.getElementById('ownerFormDivision') as HTMLSelectElement | null;
    const distEl = document.getElementById('ownerFormDistrict') as HTMLSelectElement | null;

    initSelect2Field(divEl, { placeholder: 'Select Division...' });
    populateOwnerDistrictSelect(initDivision, initDistrict, initUpazila, initPostOffice);

    if (divEl) {
      $(divEl)
        .off('change.ownerLoc')
        .on('change.ownerLoc', function () {
          const nextDiv = String($(divEl).val() || '');
          populateOwnerDistrictSelect(nextDiv, '', '', '');
        });
    }
    if (distEl) {
      $(distEl)
        .off('change.ownerLoc')
        .on('change.ownerLoc', function () {
          const curDiv = String((divEl ? $(divEl).val() : '') || divEl?.value || '');
          const nextDist = String($(distEl).val() || '');
          populateOwnerUpazilaSelect(curDiv, nextDist, '', '');
        });
    }
  }
  document.body.style.overflow = 'hidden';
  pushHash('owner-form');
}
function closeOwnerFormPage(): void {
  const page = document.getElementById('ownerFormPage');
  if (!page) return;
  const pushed = Boolean((window as any).__pushedOwnerFormHash);
  (window as any).__pushedOwnerFormHash = false;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  if (window.location.hash === '#owner-form') {
    if (pushed) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      try {
        history.replaceState(null, '', '#settings');
      } catch {
        window.location.hash = 'settings';
      }
    } else {
      clearHashIf('owner-form');
    }
  }
}
async function saveOwnerProfile(): Promise<void> {
  const name = ((document.getElementById('ownerFormName') as HTMLInputElement | null)?.value || '').trim();
  const email = (ownerData.email || (document.getElementById('ownerFormEmail') as HTMLInputElement | null)?.value || '').trim();
  if (!name || !email) {
    showToast('Name and email are required', 'error');
    return;
  }
  const phone = ((document.getElementById('ownerFormPhone') as HTMLInputElement | null)?.value || '').trim() || 'Not provided';
  const division = String($('#ownerFormDivision').val() ?? (document.getElementById('ownerFormDivision') as HTMLSelectElement | null)?.value ?? '').trim();
  const district = String($('#ownerFormDistrict').val() ?? (document.getElementById('ownerFormDistrict') as HTMLSelectElement | null)?.value ?? '').trim();
  const upazila = String($('#ownerFormUpazila').val() ?? (document.getElementById('ownerFormUpazila') as HTMLSelectElement | null)?.value ?? '').trim();
  const rawPostOffice = String($('#ownerFormPostOffice').val() ?? (document.getElementById('ownerFormPostOffice') as HTMLSelectElement | null)?.value ?? '').trim();
  const postOffice = formatPostOfficeDisplay(rawPostOffice);
  const location = formatBdLocationString({
    postOffice,
    upazila,
    district,
    division,
    fallbackLocation: 'Not provided',
  });
  const customAvatar = ((document.getElementById('ownerFormAvatar') as HTMLInputElement | null)?.value || '').trim();
  const avatar = customAvatar || DEFAULT_OWNER_AVATAR;

  const saveBtn = document.getElementById('ownerSaveBtn') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(saveBtn, async () => {
      const res = await apiJson<{ owner: Owner }>('/api/owner', {
        method: 'PUT',
        body: JSON.stringify({ name, email, phone, location, division, district, upazila, postOffice, avatar }),
      });
      ownerData = {
        ...res.owner,
        avatar: normalizeOwnerAvatar(res.owner?.avatar),
      };
      try {
        localStorage.removeItem(CACHE_KEYS.DIRECTORY);
      } catch {
        // ignore
      }
      syncOwnerHeaderAndSidebar();
      await Promise.all([refreshBootstrap(), ensureDirectoryLoaded(true)]);
      if (document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
      }
      if (document.getElementById('userReviewsPage')?.classList.contains('active')) {
        renderUserReviewsPage();
      }
      if (document.getElementById('doctorProfilePage')?.classList.contains('active') && activeDoctorProfileId) {
        renderDoctorProfileContent(activeDoctorProfileId);
      }
      if (document.getElementById('clinicProfilePage')?.classList.contains('active') && activeClinicProfileId) {
        renderClinicProfileContent(activeClinicProfileId);
      }
      showToast('Profile updated successfully', 'success');
      closeOwnerFormPage();
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}
function openOwnerDeleteModal(): void {
  openDeleteModal(
    'Delete Your Profile?',
    'This action cannot be undone. All your data, pets, and vaccination records will be permanently removed.',
    'owner',
    null
  );
}

// ==================== PETS LIST / DETAIL / FORM ====================
function openPetsListPage(): void {
  petsListCurrentPage = 1;
  petsListSearchTerm = '';
  renderPetsList();
  document.getElementById('petsListPage')?.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('pets-list');
}
function closePetsListPage(): void {
  const page = document.getElementById('petsListPage');
  if (!page) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    document.body.style.overflow = '';
  }, 300);
  clearHashIf('pets-list');
}
function renderPetsList(): void {
  const searchContainer = document.getElementById('petsListSearchContainer');
  const container = document.getElementById('petsListContent');
  const paginationContainer = document.getElementById('petsListPagination');
  const paginationInfo = document.getElementById('petsListPaginationInfo');
  if (!searchContainer || !container || !paginationContainer || !paginationInfo) return;

  if (!document.getElementById('petsListSearchInput')) {
    searchContainer.innerHTML = `
      <div class="pets-list-search-bar">
        <i class="fas fa-search"></i>
        <input type="text" id="petsListSearchInput" placeholder="Search pets by name, breed, species...">
        <button class="clear-search-btn hidden" id="petsListSearchClear"><i class="fas fa-times"></i></button>
      </div>
    `;
    const input = document.getElementById('petsListSearchInput') as HTMLInputElement;
    const clear = document.getElementById('petsListSearchClear') as HTMLButtonElement;
    input.addEventListener('input', function () {
      petsListSearchTerm = this.value;
      petsListCurrentPage = 1;
      renderPetsList();
    });
    clear.addEventListener('click', function () {
      petsListSearchTerm = '';
      input.value = '';
      petsListCurrentPage = 1;
      renderPetsList();
    });
  }

  const searchInput = document.getElementById('petsListSearchInput') as HTMLInputElement | null;
  const clearBtn = document.getElementById('petsListSearchClear');
  if (searchInput && searchInput.value !== petsListSearchTerm) searchInput.value = petsListSearchTerm;
  if (clearBtn) clearBtn.classList.toggle('hidden', !petsListSearchTerm);

  let filteredPets = petsData;
  if (petsListSearchTerm) {
    const term = petsListSearchTerm.toLowerCase().trim();
    filteredPets = petsData.filter(
      (pet) =>
        (pet.name || '').toLowerCase().includes(term) ||
        (pet.breed || '').toLowerCase().includes(term) ||
        (pet.species || '').toLowerCase().includes(term)
    );
  }

  if (filteredPets.length === 0 && petsListSearchTerm) {
    container.innerHTML =
      '<div class="empty-state"><i class="fas fa-paw"></i><div class="empty-title">No pets found</div><div class="empty-desc">Try a different search term or add a new pet.</div></div>';
    paginationContainer.innerHTML = '';
    paginationInfo.textContent = '';
    return;
  }

  container.innerHTML = buildPetCardsGridHtml(filteredPets, !petsListSearchTerm || filteredPets.length > 0);
  paginationContainer.innerHTML = '';
  paginationInfo.textContent = '';
}
function goToPetsListPage(page: number): void {
  petsListCurrentPage = page;
  renderPetsList();
}

function openPetDetailPage(petId: string, replacePreviousHash = false): void {
  const pet = petsData.find((p) => p.id === petId);
  if (!pet) return;
  selectedPetId = petId;
  const page = document.getElementById('petDetailPage');
  if (!page) return;
  renderPetDetailContent(petId);
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  if (replacePreviousHash) {
    try {
      history.replaceState(null, '', '#pet-detail/' + petId);
    } catch {
      pushHash('pet-detail/' + petId);
    }
  } else {
    pushHash('pet-detail/' + petId);
  }
}

function renderPetDetailContent(petId: string): void {
  const pet = petsData.find((p) => p.id === petId);
  const body = document.getElementById('petDetailBody');
  const title = document.getElementById('petDetailTitle');
  if (!pet || !body || !title) return;

  title.textContent = pet.name;
  const avatarSrc = getPetAvatarUrl(pet);
  const fullAvatarUrl = getFullPhotoUrl(avatarSrc);
  const safeAvatarJs = escHtml(fullAvatarUrl).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const safeNameJs = escHtml(pet.name || 'Pet').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const statusInfo = getPetVaccinationStatusInfo(pet);
  const ageText = statusInfo.ageDays !== null ? formatAge(statusInfo.ageDays) : 'Unknown';
  const metaSummary = [pet.species, pet.breed, pet.gender].filter(Boolean).join(' · ');

  const petHistory = vaccineHistory.filter((h) => h.petId === pet.id);
  const expiredCount = petHistory.filter((h) => isHistoryRecordExpired(h)).length;
  const completedCount = petHistory.filter((h) => h.status === 'completed' && !isHistoryRecordExpired(h)).length;
  const runningCount = petHistory.filter((h) => h.status === 'running' && !isHistoryRecordExpired(h)).length;

  const historySummary =
    petHistory.length === 0
      ? 'No vaccination records yet'
      : `${completedCount} completed · ${runningCount} running · ${expiredCount} expired`;

  const ineligibleCount = vaccines.filter((vaccine) => {
    if (!isVaccineForPetSpecies(vaccine, pet.species)) return false;
    const mfgs = vaccineManufacturers[vaccine.id] || [];
    if (mfgs.length === 0) return false;
    return statusInfo.ageDays === null || statusInfo.ageDays < getVaccineEffectiveMinAgeDays(vaccine);
  }).length;
  const ineligibleSummary =
    ineligibleCount === 0
      ? 'All vaccines are eligible for this pet'
      : `${ineligibleCount} vaccine${ineligibleCount === 1 ? '' : 's'} awaiting minimum age`;

  const petReminders = getReminders().filter((r) => r.petId === pet.id || r.historyItem?.petId === pet.id);
  const remindersSectionHtml =
    petReminders.length > 0
      ? `<div class="pet-records-heading">Reminders</div>
      <div class="pet-reminders-stack">
        ${petReminders
          .map((reminder) => {
            if (reminder.type === 'success') {
              return `<div class="pet-reminder-item success">
                <div class="pet-reminder-icon"><i class="fas ${reminder.icon}"></i></div>
                <div class="pet-reminder-info">
                  <div class="pet-reminder-title">${escHtml(reminder.title)}</div>
                  <div class="pet-reminder-meta">${escHtml(reminder.meta)}</div>
                </div>
              </div>`;
            }
            if (reminder.kind === 'eligible' && reminder.petId && reminder.vaccineId) {
              return `<div class="pet-reminder-item" onclick="openManufacturerStepForPet('${escHtml(reminder.petId)}', '${escHtml(reminder.vaccineId)}')">
                <div class="pet-reminder-icon"><i class="fas ${reminder.icon}"></i></div>
                <div class="pet-reminder-info">
                  <div class="pet-reminder-title">${escHtml(reminder.title)}</div>
                  <div class="pet-reminder-meta">${escHtml(reminder.meta)}</div>
                </div>
                <div class="pet-reminder-arrow"><i class="fas fa-chevron-right"></i></div>
              </div>`;
            }
            const isDanger = reminder.type === 'danger';
            return `<div class="pet-reminder-item ${isDanger ? 'danger' : ''}" onclick='openReminderVaccineDetail(${JSON.stringify(reminder.historyItem).replace(/'/g, '&apos;')})'>
              <div class="pet-reminder-icon"><i class="fas ${reminder.icon}"></i></div>
              <div class="pet-reminder-info">
                <div class="pet-reminder-title">${escHtml(reminder.title)}</div>
                <div class="pet-reminder-meta">${escHtml(reminder.meta)}</div>
              </div>
              <div class="pet-reminder-arrow"><i class="fas fa-chevron-right"></i></div>
            </div>`;
          })
          .join('')}
      </div>`
      : '';

  body.innerHTML = `
    <div class="pet-profile-shell">
      <div class="pet-profile-card">
        <div class="pet-profile-top">
          <button type="button" class="pet-profile-avatar-btn" onclick="openPhotoViewer('${safeAvatarJs}', '${safeNameJs}')" aria-label="View ${escHtml(pet.name)} photo">
            <img src="${escHtml(avatarSrc)}" class="pet-profile-avatar" alt="${escHtml(pet.name)}">
          </button>
          <div class="pet-profile-title-col">
            <div class="pet-profile-name">${escHtml(pet.name)}</div>
            <div class="pet-profile-meta-line">${escHtml(metaSummary)}</div>
            <div class="pet-profile-status-line ${statusInfo.cardState}">
              <i class="fas ${statusInfo.badgeIcon}"></i>
              <span>${escHtml(statusInfo.statusText)}</span>
            </div>
          </div>
        </div>

        <div class="pet-profile-specs">
          <div class="pet-profile-spec">
            <span class="pet-profile-spec-label"><i class="fas fa-birthday-cake"></i> Date of Birth</span>
            <span class="pet-profile-spec-val">${escHtml(formatDate(pet.dateOfBirth))}</span>
          </div>
          <div class="pet-profile-spec">
            <span class="pet-profile-spec-label"><i class="fas fa-hourglass-half"></i> Age</span>
            <span class="pet-profile-spec-val">${escHtml(ageText)}</span>
          </div>
          <div class="pet-profile-spec">
            <span class="pet-profile-spec-label"><i class="fas fa-microchip"></i> Microchip</span>
            <span class="pet-profile-spec-val">${escHtml(pet.microchip || 'Not registered')}</span>
          </div>
          <div class="pet-profile-spec">
            <span class="pet-profile-spec-label"><i class="fas fa-venus-mars"></i> Species &amp; Gender</span>
            <span class="pet-profile-spec-val">${escHtml(pet.species)} · ${escHtml(pet.gender)}</span>
          </div>
        </div>
      </div>

      ${remindersSectionHtml}

      <div class="pet-records-heading">Vaccination Records</div>
      <div class="pet-category-stack">
        <button type="button" class="pet-category-card" onclick="openPetHistoryModal('${escHtml(pet.id)}')">
          <div class="pet-category-icon history"><i class="fas fa-file-medical"></i></div>
          <div class="pet-category-info">
            <div class="pet-category-title">History</div>
            <div class="pet-category-sub">${escHtml(historySummary)}</div>
          </div>
          <div class="pet-category-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>

        <button type="button" class="pet-category-card" onclick="openPetIneligibleModal('${escHtml(pet.id)}')">
          <div class="pet-category-icon ineligible"><i class="fas fa-hourglass-half"></i></div>
          <div class="pet-category-info">
            <div class="pet-category-title">Ineligible</div>
            <div class="pet-category-sub">${escHtml(ineligibleSummary)}</div>
          </div>
          <div class="pet-category-arrow"><i class="fas fa-chevron-right"></i></div>
        </button>
      </div>
    </div>
  `;
}

function openPetHistoryModal(petId: string): void {
  const pet = petsData.find((p) => p.id === petId);
  if (!pet) return;
  selectedPetId = petId;
  const page = document.getElementById('petHistoryModalPage');
  if (!page) return;
  petDetailHistoryTab = 'completed';
  renderPetHistoryModal(petId);
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('pet-history/' + petId);
}

function renderPetHistoryModal(petId: string): void {
  const pet = petsData.find((p) => p.id === petId);
  const body = document.getElementById('petHistoryModalBody');
  const title = document.getElementById('petHistoryModalTitle');
  if (!pet || !body || !title) return;

  title.textContent = `${pet.name} · History`;
  const avatarSrc = getPetAvatarUrl(pet);
  const petHistory = vaccineHistory.filter((h) => h.petId === petId);
  const expired = petHistory.filter((h) => isHistoryRecordExpired(h));
  const completed = petHistory.filter((h) => h.status === 'completed' && !isHistoryRecordExpired(h));
  const running = petHistory.filter((h) => h.status === 'running' && !isHistoryRecordExpired(h));
  petDetailHistoryData = { completed, running, expired };

  const identityHtml = `
    <div class="pet-modal-identity-strip">
      <img src="${escHtml(avatarSrc)}" class="pet-modal-identity-avatar" alt="${escHtml(pet.name)}">
      <div class="pet-modal-identity-info">
        <div class="pet-modal-identity-name">${escHtml(pet.name)}</div>
        <div class="pet-modal-identity-sub">${escHtml(pet.species)} &middot; ${escHtml(pet.breed || 'Unknown breed')} &middot; ${petHistory.length} ${petHistory.length === 1 ? 'record' : 'records'}</div>
      </div>
    </div>
  `;

  if (petHistory.length === 0) {
    body.innerHTML = `<div class="pet-modal-body-inner">${identityHtml}<div class="empty-state"><i class="fas fa-syringe"></i><div class="empty-title">No vaccination history</div><div class="empty-desc">${escHtml(pet.name)} has no vaccination records yet.</div></div></div>`;
    return;
  }

  body.innerHTML = `
    <div class="pet-modal-body-inner">
      ${identityHtml}
      <div class="tab-bar" style="margin-bottom:1rem;">
        <button class="tab-btn ${petDetailHistoryTab === 'completed' ? 'active' : ''}" onclick="switchPetDetailHistoryTab(this,'completed')">Completed</button>
        <button class="tab-btn ${petDetailHistoryTab === 'running' ? 'active' : ''}" onclick="switchPetDetailHistoryTab(this,'running')">Running</button>
        <button class="tab-btn ${petDetailHistoryTab === 'expired' ? 'active' : ''}" onclick="switchPetDetailHistoryTab(this,'expired')">Expired</button>
      </div>
      <div id="pet-detail-history-content"></div>
      <div style="margin-top:1.1rem;">
        <button type="button" class="history-download-btn" onclick="openPetCardDownloadFromDetail('${escHtml(petId)}', this)" style="margin-bottom:0;">
          <i class="fas fa-id-card"></i> Download ${escHtml(pet.name)}'s Vaccine Card
        </button>
      </div>
    </div>
  `;
  renderPetDetailHistoryContent();
}

function closePetHistoryModal(): void {
  const page = document.getElementById('petHistoryModalPage');
  if (!page || !page.classList.contains('active')) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  if (window.location.hash.startsWith('#pet-history')) {
    if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
      try {
        history.replaceState(null, '', `#pet-detail/${selectedPetId}`);
      } catch {
        window.location.hash = `pet-detail/${selectedPetId}`;
      }
    } else {
      clearHashIf('pet-history');
    }
  }
}

function openPetIneligibleModal(petId: string): void {
  const pet = petsData.find((p) => p.id === petId);
  if (!pet) return;
  selectedPetId = petId;
  const page = document.getElementById('petIneligibleModalPage');
  if (!page) return;
  renderPetIneligibleModal(petId);
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('pet-ineligible/' + petId);
}

function renderPetIneligibleModal(petId: string): void {
  const pet = petsData.find((p) => p.id === petId);
  const body = document.getElementById('petIneligibleModalBody');
  const title = document.getElementById('petIneligibleModalTitle');
  if (!pet || !body || !title) return;

  title.textContent = `${pet.name} · Ineligible`;
  const petAgeDays = calculateAgeInDays(pet.dateOfBirth);
  const ageText = petAgeDays !== null ? formatAge(petAgeDays) : 'Unknown age';
  const avatarSrc = getPetAvatarUrl(pet);
  const ineligibleVaccines = vaccines.filter((vaccine) => {
    if (!isVaccineForPetSpecies(vaccine, pet.species)) return false;
    const mfgs = vaccineManufacturers[vaccine.id] || [];
    if (mfgs.length === 0) return false;
    return petAgeDays === null || petAgeDays < getVaccineEffectiveMinAgeDays(vaccine);
  });

  const identityHtml = `
    <div class="pet-modal-identity-strip">
      <img src="${escHtml(avatarSrc)}" class="pet-modal-identity-avatar" alt="${escHtml(pet.name)}">
      <div class="pet-modal-identity-info">
        <div class="pet-modal-identity-name">${escHtml(pet.name)}</div>
        <div class="pet-modal-identity-sub">${escHtml(pet.species)} &middot; Current age: ${escHtml(ageText)}</div>
      </div>
    </div>
  `;

  if (ineligibleVaccines.length === 0) {
    body.innerHTML = `<div class="pet-modal-body-inner">${identityHtml}<div class="empty-state"><i class="fas fa-info-circle"></i><div class="empty-title">No ineligible vaccines</div><div class="empty-desc">All vaccines are eligible for ${escHtml(pet.name)}!</div></div></div>`;
    return;
  }

  const listHtml = ineligibleVaccines
    .map((vaccine) => {
      const mfgs = vaccineManufacturers[vaccine.id] || [];
      const effMinAge = getVaccineEffectiveMinAgeDays(vaccine);
      let priceHtml = '';
      let doseText = 'Schedule pending';
      let validText = '';
      if (mfgs.length > 0) {
        const minP = Math.min(...mfgs.map((m) => m.minPrice));
        const maxP = Math.max(...mfgs.map((m) => m.maxPrice));
        priceHtml = ` · ৳${minP} - ৳${maxP}`;
        const dosesList = mfgs.map((m) => Number(m.totalDoses ?? vaccine.totalDoses ?? 1));
        const minD = Math.min(...dosesList);
        const maxD = Math.max(...dosesList);
        doseText = minD === maxD ? `${minD} dose${minD > 1 ? 's' : ''}` : `${minD}-${maxD} doses`;
        const uniqueValids = [...new Set(mfgs.map((m) => m.validityPeriod || vaccine.validityPeriod || '1yr'))];
        validText =
          uniqueValids.length === 1
            ? ` · Valid ${formatValidityLabel(uniqueValids[0]).toLowerCase()}`
            : ' · Validity varies by brand';
      }
      let extraMeta = '';
      if (petAgeDays !== null) {
        const daysUntilEligible = Math.max(0, effMinAge - petAgeDays);
        const monthsUntil = Math.floor(daysUntilEligible / 30);
        const daysUntil = daysUntilEligible % 30;
        let timeUntilText = '';
        if (monthsUntil > 0) {
          timeUntilText = `${monthsUntil} month${monthsUntil > 1 ? 's' : ''}`;
          if (daysUntil > 0) timeUntilText += ` ${daysUntil}d`;
        } else {
          timeUntilText = `${daysUntilEligible} day${daysUntilEligible === 1 ? '' : 's'}`;
        }
        extraMeta = `Required age: ${formatAge(effMinAge)} · Eligible in ${timeUntilText} · `;
      }
      return `<div class="vaccine-card" onclick="openManufacturerStepForPet('${escHtml(petId)}', '${escHtml(vaccine.id)}')">
        <div class="vaccine-icon"><i class="fas fa-syringe"></i></div>
        <div class="vaccine-info">
          <div class="vaccine-name">${escHtml(vaccine.name)}</div>
          <div class="vaccine-meta">${doseText}${validText}${priceHtml}</div>
          <div class="vaccine-meta" style="color:var(--warning);font-weight:600;margin-top:0.2rem;">${extraMeta}You are not eligible for it till now</div>
        </div>
        <div class="vaccine-arrow"><i class="fas fa-chevron-right"></i></div>
      </div>`;
    })
    .join('');

  body.innerHTML = `<div class="pet-modal-body-inner">${identityHtml}${listHtml}</div>`;
}

function closePetIneligibleModal(): void {
  const page = document.getElementById('petIneligibleModalPage');
  if (!page || !page.classList.contains('active')) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  if (window.location.hash.startsWith('#pet-ineligible')) {
    if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
      try {
        history.replaceState(null, '', `#pet-detail/${selectedPetId}`);
      } catch {
        window.location.hash = `pet-detail/${selectedPetId}`;
      }
    } else {
      clearHashIf('pet-ineligible');
    }
  }
}

function switchPetDetailHistoryTab(btn: HTMLElement, tab: 'completed' | 'running' | 'expired'): void {
  petDetailHistoryTab = tab;
  const bar = btn.parentElement;
  if (bar) bar.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  renderPetDetailHistoryContent();
}

function renderPetDetailHistoryContent(): void {
  const container = document.getElementById('pet-detail-history-content');
  if (!container) return;
  const items = petDetailHistoryData[petDetailHistoryTab] || [];
  container.innerHTML = renderHistoryFullItems(items, petDetailHistoryTab, false);
}

function closePetDetailPage(): void {
  const page = document.getElementById('petDetailPage');
  if (!page) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  if (window.location.hash.startsWith('#pet-detail')) {
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      try {
        history.replaceState(null, '', '#settings');
      } catch {
        window.location.hash = 'settings';
      }
    } else {
      clearHashIf('pet-detail');
    }
  }
}
function editPetFromDetail(): void {
  if (!selectedPetId) return;
  const targetPetId = selectedPetId;
  const detailPage = document.getElementById('petDetailPage');
  if (detailPage) {
    detailPage.classList.remove('active', 'closing');
  }
  (window as any).__petFormReturnPetId = targetPetId;
  openPetForm(targetPetId);
}
function openAddPetForm(): void {
  (window as any).__petFormReturnPetId = null;
  openPetForm(null);
}
function populatePetBreedSelect(species: string, selectedBreed = ''): void {
  const breedEl = document.getElementById('petFormBreed') as HTMLSelectElement | null;
  if (!breedEl) return;
  const breeds = [...(SPECIES_BREEDS[species] || SPECIES_BREEDS.Dog)];
  if (selectedBreed && !breeds.some((b) => b.toLowerCase() === selectedBreed.toLowerCase())) {
    breeds.unshift(selectedBreed);
  }
  breedEl.innerHTML =
    `<option value="">Select breed...</option>` +
    breeds.map((b) => `<option value="${b}">${b}</option>`).join('');

  const matchVal =
    breeds.find((b) => b.toLowerCase() === selectedBreed.toLowerCase()) || selectedBreed || '';
  breedEl.value = matchVal;

  const $el = $(breedEl) as any;
  if (typeof $el.select2 === 'function') {
    if ($el.hasClass('select2-hidden-accessible')) {
      $el.select2('destroy');
    }
    $el.select2({
      width: '100%',
      tags: true,
      placeholder: `Choose ${species} breed...`,
      dropdownParent: $('#petFormPage'),
    });
    if (matchVal) $el.val(matchVal).trigger('change');
  }
}

function selectPetGender(gender: string, btn?: HTMLElement): void {
  const input = document.getElementById('petFormGender') as HTMLInputElement | null;
  if (input) input.value = gender;
  document.querySelectorAll('#petGenderBtnGrid .gender-option-btn').forEach((el) => {
    el.classList.toggle('active', el === btn || el.getAttribute('data-gender') === gender);
  });
}

function updatePetFormAvatarPreview(): void {
  const species = ((document.getElementById('petFormSpecies') as HTMLSelectElement | null)?.value || 'Dog').trim();
  const customAvatar = ((document.getElementById('petFormAvatar') as HTMLInputElement | null)?.value || '').trim();
  const preview = document.getElementById('petFormAvatarPreview') as HTMLImageElement | null;
  const resetBtn = document.getElementById('petAvatarResetBtn') as HTMLButtonElement | null;
  const hint = document.getElementById('petAvatarHint');
  if (preview) {
    preview.src = customAvatar || getSpeciesDefaultAvatar(species);
  }
  if (resetBtn) {
    resetBtn.style.display = customAvatar ? 'inline-flex' : 'none';
  }
  if (hint) {
    hint.textContent = customAvatar
      ? 'Custom photo ready to save'
      : `Default ${species} photo will be used if not uploaded`;
  }
}

function resetPetAvatarToDefault(): void {
  const avatarInput = document.getElementById('petFormAvatar') as HTMLInputElement | null;
  const fileInput = document.getElementById('petFormAvatarFile') as HTMLInputElement | null;
  if (avatarInput) avatarInput.value = '';
  if (fileInput) fileInput.value = '';
  updatePetFormAvatarPreview();
}

function handlePetAvatarUpload(input: HTMLInputElement): void {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please select a valid image file', 'error');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 320;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', 0.8);
        const avatarInput = document.getElementById('petFormAvatar') as HTMLInputElement | null;
        if (avatarInput) avatarInput.value = compressed;
        updatePetFormAvatarPreview();
        input.value = '';
        showToast('Pet photo selected. Save pet to upload.', 'info');
      }
    };
    img.onerror = () => {
      input.value = '';
      showToast('Could not read the selected image', 'error');
    };
    img.src = String(reader.result || '');
  };
  reader.onerror = () => {
    input.value = '';
    showToast('Could not read the selected file', 'error');
  };
  reader.readAsDataURL(file);
}

function openPetForm(petId: string | null): void {
  editingPetId = petId;
  const page = document.getElementById('petFormPage');
  const body = document.getElementById('petFormBody');
  const title = document.getElementById('petFormTitle');
  if (!page || !body || !title) return;
  const pet = petId ? petsData.find((p) => p.id === petId) : null;
  title.textContent = pet ? 'Edit Pet' : 'Add Pet';

  const initialSpecies =
    PET_SPECIES_LIST.find((s) => s.toLowerCase() === (pet?.species || '').trim().toLowerCase()) || 'Dog';
  const initialGenderRaw = (pet?.gender || 'Male').trim();
  const initialGender =
    ['Male', 'Female', 'Neutered'].find((g) => g.toLowerCase() === initialGenderRaw.toLowerCase()) || 'Male';
  const defaultSpeciesImg = getSpeciesDefaultAvatar(initialSpecies);
  const petAvatar = pet?.avatar || '';
  const isCustomAvatar = Boolean(petAvatar) && !Object.values(SPECIES_DEFAULT_AVATARS).includes(petAvatar);
  const storedCustomValue = isCustomAvatar ? petAvatar : '';

  body.innerHTML = `
    <div class="inline-form-group"><label class="inline-form-label">Name *</label><input type="text" class="inline-form-input" id="petFormName" placeholder="Pet name" value="${pet ? pet.name : ''}"></div>
    <div class="inline-form-group"><label class="inline-form-label">Date of Birth *</label><input type="date" class="inline-form-input" id="petFormDob" value="${pet ? pet.dateOfBirth : ''}"></div>
    <div class="inline-form-group">
      <label class="inline-form-label">Species *</label>
      <select class="inline-form-input" id="petFormSpecies">
        ${PET_SPECIES_LIST.map((sp) => `<option value="${sp}" ${sp === initialSpecies ? 'selected' : ''}>${sp}</option>`).join('')}
      </select>
    </div>
    <div class="inline-form-group">
      <label class="inline-form-label">Breed</label>
      <select class="inline-form-input" id="petFormBreed"></select>
    </div>
    <div class="inline-form-group">
      <label class="inline-form-label">Gender *</label>
      <input type="hidden" id="petFormGender" value="${initialGender}">
      <div class="gender-select-grid" id="petGenderBtnGrid">
        <button type="button" class="gender-option-btn ${initialGender === 'Male' ? 'active' : ''}" data-gender="Male" onclick="selectPetGender('Male', this)">
          <i class="fas fa-mars"></i><span>Male</span>
        </button>
        <button type="button" class="gender-option-btn ${initialGender === 'Female' ? 'active' : ''}" data-gender="Female" onclick="selectPetGender('Female', this)">
          <i class="fas fa-venus"></i><span>Female</span>
        </button>
        <button type="button" class="gender-option-btn ${initialGender === 'Neutered' ? 'active' : ''}" data-gender="Neutered" onclick="selectPetGender('Neutered', this)">
          <i class="fas fa-shield-alt"></i><span>Neutered</span>
        </button>
      </div>
    </div>
    <div class="inline-form-group"><label class="inline-form-label">Microchip</label><input type="text" class="inline-form-input" id="petFormMicrochip" placeholder="Microchip number" value="${pet ? pet.microchip : ''}"></div>
    <div class="inline-form-group">
      <label class="inline-form-label">Pet Avatar</label>
      <input type="hidden" id="petFormAvatar" value="${storedCustomValue}">
      <input type="file" id="petFormAvatarFile" accept="image/*" style="display:none;" onchange="handlePetAvatarUpload(this)">
      <div class="pet-avatar-upload-card">
        <img id="petFormAvatarPreview" class="pet-avatar-preview" src="${storedCustomValue || defaultSpeciesImg}" alt="Pet preview">
        <div class="pet-avatar-upload-actions">
          <div class="pet-avatar-btn-row">
            <button type="button" class="pet-upload-btn" onclick="document.getElementById('petFormAvatarFile').click()">
              <i class="fas fa-cloud-upload-alt"></i> Upload Image
            </button>
            <button type="button" class="pet-reset-btn" id="petAvatarResetBtn" style="display:${storedCustomValue ? 'inline-flex' : 'none'};" onclick="resetPetAvatarToDefault()">
              <i class="fas fa-undo"></i> Default
            </button>
          </div>
          <span id="petAvatarHint" style="font-size:0.75rem;color:var(--gray-500);font-weight:500;">${
            storedCustomValue ? 'Custom photo ready to save' : `Default ${initialSpecies} photo will be used if not uploaded`
          }</span>
        </div>
      </div>
    </div>
    <button class="btn-primary-full" id="petSaveBtn" onclick="savePetForm()" style="margin-top:0.5rem;"><i class="fas fa-save" style="margin-right:0.5rem;"></i> ${pet ? 'Update Pet' : 'Add Pet'}</button>
  `;

  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('pet-form' + (petId ? '/' + petId : ''));

  const $speciesEl = $('#petFormSpecies') as any;
  if (typeof $speciesEl.select2 === 'function') {
    $speciesEl.select2({
      width: '100%',
      minimumResultsForSearch: 0,
      placeholder: 'Select species...',
      dropdownParent: $('#petFormPage'),
    });
    $speciesEl.on('change', function (this: HTMLSelectElement) {
      const nextSpecies = $(this).val() as string;
      populatePetBreedSelect(nextSpecies, '');
      updatePetFormAvatarPreview();
    });
  } else {
    document.getElementById('petFormSpecies')?.addEventListener('change', (ev) => {
      const nextSpecies = (ev.target as HTMLSelectElement).value;
      populatePetBreedSelect(nextSpecies, '');
      updatePetFormAvatarPreview();
    });
  }
  populatePetBreedSelect(initialSpecies, pet ? pet.breed : '');
}
function closePetFormPage(skipReturnToDetail = false): void {
  const page = document.getElementById('petFormPage');
  const returnPetId = !skipReturnToDetail ? ((window as any).__petFormReturnPetId as string | null | undefined) : null;
  (window as any).__petFormReturnPetId = null;
  if (!page) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  if (returnPetId && petsData.some((p) => p.id === returnPetId)) {
    openPetDetailPage(returnPetId, true);
  } else {
    clearHashIf('pet-form');
  }
}
async function savePetForm(): Promise<void> {
  const name = (document.getElementById('petFormName') as HTMLInputElement).value.trim();
  const dateOfBirth = (document.getElementById('petFormDob') as HTMLInputElement).value;
  const species = ((document.getElementById('petFormSpecies') as HTMLSelectElement | null)?.value || '').trim();
  if (!name || !dateOfBirth || !species) {
    showToast('Please fill required fields', 'error');
    return;
  }
  const breed = ((document.getElementById('petFormBreed') as HTMLSelectElement | null)?.value || '').trim() || 'Unknown';
  const gender = ((document.getElementById('petFormGender') as HTMLInputElement | null)?.value || '').trim() || 'Male';
  const microchip = (document.getElementById('petFormMicrochip') as HTMLInputElement).value.trim() || 'N/A';
  const customAvatar = ((document.getElementById('petFormAvatar') as HTMLInputElement | null)?.value || '').trim();
  const avatar = customAvatar || getSpeciesDefaultAvatar(species);

  const saveBtn = document.getElementById('petSaveBtn') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(saveBtn, async () => {
      const editedId = editingPetId;
      let savedPet: Pet;
      if (editedId) {
        const res = await apiJson<{ pet: Pet }>(`/api/pets/${encodeURIComponent(editedId)}`, {
          method: 'PUT',
          body: JSON.stringify({ name, dateOfBirth, species, breed, gender, microchip, avatar }),
        });
        savedPet = res.pet;
        showToast('Pet updated successfully', 'success');
      } else {
        const res = await apiJson<{ pet: Pet }>('/api/pets', {
          method: 'POST',
          body: JSON.stringify({ name, dateOfBirth, species, breed, gender, microchip, avatar }),
        });
        savedPet = res.pet;
        showToast('Pet added successfully', 'success');
      }
      await refreshBootstrap();
      closePetFormPage(true);
      setTimeout(() => {
        renderPetsList();
        if (editedId) openPetDetailPage(editedId, true);
        editingPetId = null;
      }, 350);
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}
function openPetDeleteModal(petId: string): void {
  const pet = petsData.find((p) => p.id === petId);
  if (!pet) return;
  openDeleteModal(
    `Delete ${pet.name}?`,
    `This action cannot be undone. All vaccination records and history for ${pet.name} will be permanently removed.`,
    'pet',
    petId,
    { petName: pet.name }
  );
}

// ==================== VACCINE ADMINISTRATION ====================
function destroyAdministerSelect2(): void {
  ['adminClinic', 'adminVet'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const $el = $(el) as any;
    if (typeof $el.select2 === 'function' && $el.hasClass('select2-hidden-accessible')) {
      $el.select2('destroy');
    }
  });
}

function initAdministerVetSelect2(disabled: boolean, hasClinicSelected: boolean): void {
  const vetEl = document.getElementById('adminVet') as HTMLSelectElement | null;
  if (!vetEl) return;
  vetEl.disabled = disabled;
  const $vetEl = $(vetEl) as any;
  if (typeof $vetEl.select2 === 'function') {
    if ($vetEl.hasClass('select2-hidden-accessible')) {
      $vetEl.select2('destroy');
    }
    $vetEl.select2({
      width: '100%',
      tags: true,
      allowClear: false,
      placeholder: hasClinicSelected ? 'Select or type vet' : 'Select a clinic first',
      dropdownParent: $('#administerVaccinePage'),
      disabled,
    });
  }
}

function initAdministerSelect2(disabled: boolean): void {
  const clinicEl = document.getElementById('adminClinic') as HTMLSelectElement | null;
  const selectedClinic = clinicEl ? (($(clinicEl) as any).val() || clinicEl.value || '').toString().trim() : '';
  if (clinicEl) {
    clinicEl.disabled = disabled;
    const $clinicEl = $(clinicEl) as any;
    if (typeof $clinicEl.select2 === 'function') {
      if ($clinicEl.hasClass('select2-hidden-accessible')) {
        $clinicEl.select2('destroy');
      }
      $clinicEl.select2({
        width: '100%',
        tags: true,
        allowClear: false,
        placeholder: 'Select or type clinic',
        dropdownParent: $('#administerVaccinePage'),
        disabled,
      });
      $clinicEl.off('change.animedClinic').on('change.animedClinic', () => {
        const nextClinic = ($clinicEl.val() || clinicEl.value || '').toString().trim();
        const vetEl = document.getElementById('adminVet') as HTMLSelectElement | null;
        if (!vetEl) return;
        const validVets = getVetNamesForClinic(nextClinic);
        const curVet = (($(vetEl) as any).val() || vetEl.value || '').toString().trim();
        const keepVet = validVets.find((v) => v.toLowerCase() === curVet.toLowerCase()) || '';
        vetEl.innerHTML = buildSelect2OptionsHtml(validVets, keepVet);
        initAdministerVetSelect2(Boolean(vetEl.disabled), Boolean(nextClinic));
      });
    }
  }
  initAdministerVetSelect2(disabled, Boolean(selectedClinic));
}

async function openAdministerVaccine(
  vaccineId: string,
  manufacturer: VaccineManufacturer,
  petId: string,
  doseIndex: number,
  historyItemId: string | null,
  viewMode = false
): Promise<void> {
  const vaccine = vaccines.find((v) => v.id === vaccineId);
  if (!vaccine) return;
  if (!directoryLoaded) {
    ensureDirectoryLoaded().then(() => {
      const pageEl = document.getElementById('administerVaccinePage');
      if (!pageEl || !pageEl.classList.contains('active')) return;
      const clinicEl = document.getElementById('adminClinic') as HTMLSelectElement | null;
      const vetEl = document.getElementById('adminVet') as HTMLSelectElement | null;
      const isDisabled = Boolean(clinicEl?.disabled);
      const curClinic = clinicEl ? (($(clinicEl) as any).val() || clinicEl.value || '').toString().trim() : '';
      if (clinicEl) {
        clinicEl.innerHTML = buildSelect2OptionsHtml(getClinicNames(), curClinic);
      }
      if (vetEl) {
        const curVet = (($(vetEl) as any).val() || vetEl.value || '').toString().trim();
        vetEl.innerHTML = buildSelect2OptionsHtml(getVetNamesForClinic(curClinic), curVet);
      }
      initAdministerSelect2(isDisabled);
    });
  }

  adminContext = { vaccineId, manufacturer, petId, doseIndex, historyItemId, viewMode };
  const page = document.getElementById('administerVaccinePage');
  const body = document.getElementById('administerVaccineBody');
  const title = document.getElementById('administerVaccineTitle');
  const deleteNavBtn = document.getElementById('administerDeleteNavBtn');
  if (!page || !body || !title) return;
  title.textContent = viewMode ? 'Dose Details' : `Administer ${vaccine.name}`;

  const pet = petsData.find((p) => p.id === petId);
  const hist = historyItemId && historyItemId !== 'none' ? vaccineHistory.find((h) => h.id === historyItemId) : null;
  const isExpiredRecord = Boolean(hist && isHistoryRecordExpired(hist));
  const isRevaccination = Boolean(!viewMode && isExpiredRecord);
  const targetDose = hist && !isRevaccination && doseIndex >= 0 ? hist.doses?.[doseIndex] : null;
  const isExistingGivenDose = Boolean(targetDose && (targetDose.status === 'given' || targetDose.status === 'given-late'));

  if (!viewMode && !isExistingGivenDose && pet && !isVaccineForPetSpecies(vaccine, pet.species)) {
    showToast(
      `${vaccine.name} is designated for ${formatVaccineSpeciesLabel(vaccine.targetSpecies)} and not applicable to ${pet.species}.`,
      'error'
    );
    return;
  }

  if (!viewMode && !isExistingGivenDose && hasActiveVaccineRecord(petId, vaccineId, hist && !isRevaccination ? hist.id : null)) {
    showToast(`Duplicate prevented: ${pet?.name || 'this pet'} already has an active or ongoing record for ${vaccine.name}`, 'error');
    return;
  }

  if (deleteNavBtn) {
    deleteNavBtn.style.display = viewMode && hist && targetDose && isExistingGivenDose ? 'inline-flex' : 'none';
  }

  const brandSpec = getBrandScheduleSpec(vaccine, manufacturer);
  const eligibleDate = pet?.dateOfBirth ? addDays(pet.dateOfBirth, brandSpec.minAgeDays) : '';
  const minAllowedDate = pet?.dateOfBirth ? (eligibleDate > pet.dateOfBirth ? eligibleDate : pet.dateOfBirth) : '';
  const todayStr = todayISOLocal();
  const isCurrentlyIneligible = Boolean(!viewMode && !isExistingGivenDose && minAllowedDate && todayStr < minAllowedDate);

  const prefill = { date: todayStr, batch: '', clinic: '', vet: '' };
  if (targetDose) {
    if (targetDose.givenDate) prefill.date = targetDose.givenDate;
    prefill.batch = targetDose.batchNo || '';
    prefill.clinic = targetDose.clinicName || '';
    prefill.vet = targetDose.vetName || '';
  }

  const isReadonly = viewMode ? 'readonly' : '';
  const isDateLocked = viewMode || isExistingGivenDose;
  const dateReadonlyAttr = isDateLocked ? 'readonly tabindex="-1"' : minAllowedDate ? `min="${escHtml(minAllowedDate)}"` : '';
  const dateInputClass = isDateLocked ? 'inline-form-input locked-date-input' : 'inline-form-input';
  const eligibilityNote =
    !isDateLocked && minAllowedDate && pet?.dateOfBirth
      ? ` Valid from ${formatDate(minAllowedDate)} (Pet DOB: ${formatDate(pet.dateOfBirth)}).`
      : '';
  const dateHelperHtml = isDateLocked
    ? '<span class="admin-date-locked-note"><i class="fas fa-lock"></i> Date cannot be changed</span>'
    : isCurrentlyIneligible
      ? `<span class="admin-date-warning"><i class="fas fa-exclamation-triangle"></i> ${escHtml(pet?.name || 'Pet')} is not eligible until ${formatDate(minAllowedDate)}.</span>`
      : `<span class="admin-date-warning"><i class="fas fa-exclamation-triangle"></i> Administration date cannot be changed once saved.${escHtml(eligibilityNote)}</span>`;

  const brandInfo = resolveVaccineBrandInfo(vaccine.id, manufacturer.name, manufacturer);
  const effTotalDoses = (hist && !isRevaccination ? hist.totalDoses : null) || brandSpec.totalDoses || 1;
  const adminSubTitle = brandInfo.tradeName
    ? `${vaccine.name} · ${brandInfo.company} · Dose ${doseIndex + 1} of ${effTotalDoses}`
    : `${brandInfo.company} · Dose ${doseIndex + 1} of ${effTotalDoses}`;

  body.innerHTML = `
    <div class="modal-vaccine-header">
      ${renderVaccineHeaderVisual(vaccine.id, vaccine.name, brandInfo.brandPhoto, brandInfo.tradeName || vaccine.name)}
      <div>
        <div class="modal-vaccine-title">${escHtml(brandInfo.tradeName || vaccine.name)}</div>
        <div class="modal-vaccine-manufacturer">${escHtml(adminSubTitle)}</div>
      </div>
    </div>
    <div class="inline-form-group">
      <label class="inline-form-label">Date Administered *</label>
      <input type="date" class="${dateInputClass}" id="adminDate" value="${prefill.date}" ${dateReadonlyAttr}>
      ${dateHelperHtml}
    </div>
    <div class="inline-form-group">
      <label class="inline-form-label">Batch Number</label>
      <input type="text" class="inline-form-input" id="adminBatch" placeholder="Optional" value="${escHtml(prefill.batch)}" ${isReadonly}>
    </div>
    <div class="inline-form-group">
      <label class="inline-form-label">Clinic Name</label>
      <select class="inline-form-input" id="adminClinic" ${viewMode ? 'disabled' : ''}>
        ${buildSelect2OptionsHtml(getClinicNames(), prefill.clinic)}
      </select>
      ${viewMode ? '' : '<span class="autocomplete-hint">Suggestions from registered clinics</span>'}
    </div>
    <div class="inline-form-group">
      <label class="inline-form-label">Vet Name</label>
      <select class="inline-form-input" id="adminVet" ${viewMode ? 'disabled' : ''}>
        ${buildSelect2OptionsHtml(getVetNamesForClinic(prefill.clinic), prefill.vet)}
      </select>
      ${viewMode ? '' : '<span class="autocomplete-hint">Showing vets for the selected clinic</span>'}
    </div>
    ${
      viewMode
        ? isExpiredRecord
          ? ''
          : `
      <div id="viewModeActions" style="display:flex; gap:0.65rem; margin-top:1rem;">
        <button class="btn-primary-full" style="flex:1;" onclick="enableAdminEditMode()"><i class="fas fa-edit" style="margin-right:0.4rem;"></i> Edit</button>
      </div>
      <div id="editModeActions" style="display:none; gap:0.75rem; margin-top:1rem;">
        <button class="btn-secondary-full" onclick="cancelAdminEditMode()">Cancel</button>
        <button class="btn-primary-full" id="adminUpdateBtn" onclick="saveAdministration(true, this)"><i class="fas fa-check" style="margin-right:0.5rem;"></i> Update</button>
      </div>
    `
        : `<button class="btn-primary-full" id="adminSubmitBtn" onclick="saveAdministration(${isExistingGivenDose ? 'true' : 'false'}, this)" style="margin-top:0.5rem;"><i class="fas fa-check" style="margin-right:0.5rem;"></i> ${isExistingGivenDose ? 'Update Dose' : 'Confirm Administration'}</button>`
    }
  `;
  initAdministerSelect2(Boolean(viewMode));
  page.style.zIndex = '2500';
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  const curHash = window.location.hash || '';
  if (!curHash.startsWith('#administer')) {
    (window as any).__prevHashBeforeAdminister = curHash;
  }
  pushHash('administer/' + vaccineId + '/' + petId + '/' + doseIndex + '/' + (historyItemId || 'none'));
}

function closeAdministerVaccinePage(): void {
  const page = document.getElementById('administerVaccinePage');
  if (!page || !page.classList.contains('active')) return;
  const deleteNavBtn = document.getElementById('administerDeleteNavBtn');
  if (deleteNavBtn) deleteNavBtn.style.display = 'none';
  page.classList.add('closing');
  setTimeout(() => {
    destroyAdministerSelect2();
    page.classList.remove('active', 'closing');
    adminContext = null;
    const anyOpen = document.querySelector('.full-page-overlay.active');
    document.body.style.overflow = anyOpen ? 'hidden' : '';
  }, 300);
  if (window.location.hash.startsWith('#administer')) {
    const restoreTo = String((window as any).__prevHashBeforeAdminister || '');
    (window as any).__prevHashBeforeAdminister = '';
    if (restoreTo) {
      try {
        history.replaceState(null, '', restoreTo);
      } catch {
        window.location.hash = restoreTo.replace(/^#/, '');
      }
    } else {
      clearHashIf('administer');
    }
  }
}

function enableAdminEditMode(): void {
  if (adminContext?.historyItemId && adminContext.historyItemId !== 'none') {
    const h = vaccineHistory.find((x) => x.id === adminContext!.historyItemId);
    if (h && isHistoryRecordExpired(h)) return;
  }
  const batchEl = document.getElementById('adminBatch');
  if (batchEl) batchEl.removeAttribute('readonly');
  ['adminClinic', 'adminVet'].forEach((id) => {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (el) el.removeAttribute('disabled');
  });
  initAdministerSelect2(false);
  const v = document.getElementById('viewModeActions');
  const e = document.getElementById('editModeActions');
  if (v) v.style.display = 'none';
  if (e) e.style.display = 'flex';
}
function cancelAdminEditMode(): void {
  if (!adminContext) return;
  const { vaccineId, manufacturer, petId, doseIndex, historyItemId } = adminContext;
  openAdministerVaccine(vaccineId, manufacturer, petId, doseIndex, historyItemId, true);
}
function openDoseDeleteModal(): void {
  if (!adminContext || !adminContext.historyItemId || adminContext.historyItemId === 'none') return;
  const hist = vaccineHistory.find((h) => h.id === adminContext!.historyItemId);
  const vac = vaccines.find((v) => v.id === adminContext!.vaccineId);
  const pet = petsData.find((p) => p.id === adminContext!.petId);
  const totalDosesCount = hist?.totalDoses || vac?.totalDoses || hist?.doses?.length || 1;
  const doseNum = adminContext.doseIndex + 1;
  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const isBooster = doseNum === totalDosesCount && totalDosesCount > 1;
  const doseLabel = isBooster ? 'Booster Dose' : `${ordinalLabels[doseNum] || `${doseNum}th`} Dose`;
  const vaccineName = hist?.vaccineName || vac?.name || 'Vaccine';
  const petName = pet?.name || 'your pet';

  openDeleteModal(
    `Delete ${doseLabel}?`,
    `This will remove the administered ${doseLabel.toLowerCase()} details for ${vaccineName} (${petName}).`,
    'vaccine-dose',
    null,
    {
      historyId: adminContext.historyItemId,
      doseIndex: adminContext.doseIndex,
      vaccineName,
      petName,
      doseLabel,
    }
  );
}

async function saveAdministration(isEdit: boolean, triggerBtn?: HTMLButtonElement | null): Promise<void> {
  if (!adminContext) return;
  const date = (document.getElementById('adminDate') as HTMLInputElement).value;
  if (!date) {
    showToast('Date is required', 'error');
    return;
  }
  const { vaccineId, manufacturer, petId, doseIndex, historyItemId } = adminContext;
  const pet = petsData.find((p) => p.id === petId);
  const vaccine = vaccines.find((v) => v.id === vaccineId);
  const hist = historyItemId && historyItemId !== 'none' ? vaccineHistory.find((h) => h.id === historyItemId) : null;
  if (isEdit && hist && isHistoryRecordExpired(hist)) {
    showToast('Expired vaccine doses cannot be edited', 'error');
    return;
  }
  const isRevaccination = Boolean(hist && isHistoryRecordExpired(hist));
  const targetDose = hist && !isRevaccination && doseIndex >= 0 ? hist.doses?.[doseIndex] : null;
  const isExistingGivenDose = Boolean(targetDose && (targetDose.status === 'given' || targetDose.status === 'given-late'));

  const brandSpec = getBrandScheduleSpec(vaccine, manufacturer);
  if (!isExistingGivenDose && pet && vaccine) {
    if (pet.dateOfBirth && date < pet.dateOfBirth) {
      showToast(`Administration date cannot be before ${pet.name}'s birth date (${formatDate(pet.dateOfBirth)})`, 'error');
      return;
    }
    const eligibleDate = pet.dateOfBirth ? addDays(pet.dateOfBirth, brandSpec.minAgeDays) : '';
    if (eligibleDate && date < eligibleDate) {
      showToast(
        `${pet.name} was not eligible on ${formatDate(date)}. Minimum age (${formatAge(brandSpec.minAgeDays)}) starts on ${formatDate(eligibleDate)}.`,
        'error'
      );
      return;
    }
    if (hasActiveVaccineRecord(petId, vaccineId, hist && !isRevaccination ? hist.id : null)) {
      showToast(`Duplicate prevented: ${pet.name} already has an active or ongoing record for ${vaccine.name}`, 'error');
      return;
    }
  }

  const lot = '';
  const batch = ((document.getElementById('adminBatch') as HTMLInputElement | null)?.value || '').trim();
  const clinicEl = document.getElementById('adminClinic') as HTMLSelectElement | null;
  const vetEl = document.getElementById('adminVet') as HTMLSelectElement | null;
  const clinic = ((clinicEl ? ($(clinicEl) as any).val() : '') || clinicEl?.value || '').toString().trim() || 'Not specified';
  const vet = ((vetEl ? ($(vetEl) as any).val() : '') || vetEl?.value || '').toString().trim() || 'Not specified';

  const btnEl =
    triggerBtn ||
    ((document.getElementById('adminSubmitBtn') || document.getElementById('adminUpdateBtn')) as HTMLButtonElement | null);

  try {
    await withButtonSpinner(btnEl, async () => {
      const brandInfo = resolveVaccineBrandInfo(vaccineId, manufacturer.name, manufacturer);
      const canonicalMfgName = brandInfo.tradeName ? `${brandInfo.company} (${brandInfo.tradeName})` : brandInfo.company;
      const res = await apiJson<{ success: boolean; historyId: string; revaccinated: boolean }>('/api/vaccines/administer', {
        method: 'POST',
        body: JSON.stringify({
          vaccineId,
          petId,
          manufacturerId: brandSpec.id || manufacturer.id,
          manufacturerName: canonicalMfgName,
          date,
          lot,
          batch,
          clinic,
          vet,
          doseIndex,
          historyItemId,
        }),
      });

      await refreshBootstrap();
      showToast(
        res.revaccinated
          ? 'Revaccination recorded. Previous expired record kept in history.'
          : isEdit
          ? 'Dose updated successfully!'
          : 'Vaccine administered and record added!',
        'success'
      );

      closeAdministerVaccinePage();
      setTimeout(() => {
        const historyOpen = document.getElementById('historyFullPage')?.classList.contains('active');
        if (historyOpen) {
          const detailOpen = document.getElementById('history-full-step-detail')?.classList.contains('active');
          if (detailOpen) {
            const freshItem = vaccineHistory.find((h) => h.id === res.historyId);
            const detailEl = document.getElementById('historyFullVaccineDetailContent');
            if (freshItem && detailEl) detailEl.innerHTML = renderVaccineDetailContent(freshItem);
          }
        }
        if (document.getElementById('checkVaccineFullPage')?.classList.contains('active') && !isEdit) {
          closeCheckVaccineFullPage();
        }
        if (document.getElementById('petHistoryModalPage')?.classList.contains('active') && selectedPetId) {
          renderPetHistoryModal(selectedPetId);
        }
        if (document.getElementById('petIneligibleModalPage')?.classList.contains('active') && selectedPetId) {
          renderPetIneligibleModal(selectedPetId);
        }
        if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
          renderPetDetailContent(selectedPetId);
        }
        renderDashboard();
      }, 350);
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

// ==================== VACCINE MANUFACTURER & DETAIL FLOW (FROM PET DETAIL) ====================
function openManufacturerStepForPet(petId: string, vaccineId: string): void {
  const pet = petsData.find((p) => p.id === petId);
  const vaccine = vaccines.find((v) => v.id === vaccineId);
  if (pet && vaccine && !isVaccineForPetSpecies(vaccine, pet.species)) {
    showToast(
      `${vaccine.name} is designated for ${formatVaccineSpeciesLabel(vaccine.targetSpecies)} and not applicable to ${pet.species}.`,
      'error'
    );
    return;
  }
  if (hasActiveVaccineRecord(petId, vaccineId)) {
    const existing = vaccineHistory.find((h) => h.petId === petId && h.vaccineId === vaccineId && !isHistoryRecordExpired(h));
    showToast('This pet already has an active or ongoing record for this vaccine', 'info');
    if (existing) {
      openVaccineFullDetailView(existing);
    }
    return;
  }
  checkFullSelectedPetId = petId;
  checkFullSelectedVaccineId = vaccineId;
  document.querySelectorAll('#checkVaccineFullBody .step-section').forEach((s) => s.classList.remove('active'));
  loadCheckFullManufacturerStep(vaccineId);
  goToCheckFullStep('check-full-step-manufacturer');
  document.getElementById('checkVaccineFullPage')?.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('check-vaccine');
}
function handleCheckVaccineFullBack(): void {
  if (document.getElementById('check-full-step-mfg-detail')?.classList.contains('active')) {
    goToCheckFullStep('check-full-step-manufacturer');
    return;
  }
  closeCheckVaccineFullPage();
}
function closeCheckVaccineFullPage(): void {
  const page = document.getElementById('checkVaccineFullPage');
  if (!page) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  if (window.location.hash === '#check-vaccine') {
    if (document.getElementById('petIneligibleModalPage')?.classList.contains('active') && selectedPetId) {
      try {
        history.replaceState(null, '', `#pet-ineligible/${selectedPetId}`);
      } catch {
        window.location.hash = `pet-ineligible/${selectedPetId}`;
      }
    } else if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
      try {
        history.replaceState(null, '', `#pet-detail/${selectedPetId}`);
      } catch {
        window.location.hash = `pet-detail/${selectedPetId}`;
      }
    } else {
      clearHashIf('check-vaccine');
    }
  }
}
function goToCheckFullStep(stepId: string): void {
  document.querySelectorAll('#checkVaccineFullBody .step-section').forEach((s) => s.classList.remove('active'));
  document.getElementById(stepId)?.classList.add('active');
  const fullBody = document.getElementById('checkVaccineFullBody');
  if (fullBody) fullBody.scrollTop = 0;
  const title = document.getElementById('checkVaccineFullTitle');
  if (!title) return;
  if (stepId === 'check-full-step-manufacturer') {
    title.textContent = 'Manufacturer Info';
  } else if (stepId === 'check-full-step-mfg-detail') {
    title.textContent = 'Vaccine Details';
  }
}

function getCompanyMonogramInfo(companyName: string): { initials: string; bg: string } {
  const clean = String(companyName || 'Company').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? (words[0][0] + words[1][0]).toUpperCase()
      : clean.slice(0, 2).toUpperCase() || 'CO';
  const palette = [
    'linear-gradient(135deg,#0EA5E9,#0284C7)',
    'linear-gradient(135deg,#8B5CF6,#6D28D9)',
    'linear-gradient(135deg,#10B981,#059669)',
    'linear-gradient(135deg,#F59E0B,#D97706)',
    'linear-gradient(135deg,#EC4899,#DB2777)',
    'linear-gradient(135deg,#FF6B4A,#E55A3B)',
  ];
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return { initials, bg: palette[hash % palette.length] };
}

function renderCompanyLogoVisual(
  companyName: string,
  logoUrl?: string | null,
  variant: 'tile' | 'inline' = 'tile',
  allowZoom = true
): string {
  const cleanLogo = String(logoUrl || '').trim();
  const cls = variant === 'inline' ? 'mfg-inline-logo' : 'mfg-logo-tile';
  const safeCompany = escHtml(companyName || 'Manufacturer');
  if (cleanLogo) {
    const zoomAttr = allowZoom
      ? ` onclick="event.stopPropagation(); openPhotoViewer('${escHtml(getFullPhotoUrl(cleanLogo))}', '${safeCompany}')" style="cursor:pointer;"`
      : '';
    return `<span class="${cls}" title="${safeCompany}"${zoomAttr}><img src="${escHtml(cleanLogo)}" alt="${safeCompany}" referrerpolicy="no-referrer"></span>`;
  }
  const mono = getCompanyMonogramInfo(companyName);
  return `<span class="${cls}" title="${safeCompany}"><span class="mfg-logo-monogram" style="background:${mono.bg};">${escHtml(mono.initials)}</span></span>`;
}

function renderPetModalIdentityCard(petId?: string | null, customSub?: string): string {
  if (!petId) return '';
  const pet = petsData.find((p) => p.id === petId);
  if (!pet) return '';
  const ageDays = calculateAgeInDays(pet.dateOfBirth);
  const ageText = ageDays !== null ? formatAge(ageDays) : '';
  const defaultSub = [pet.species, pet.breed || 'Unknown breed', ageText].filter(Boolean).join(' · ');
  const avatarSrc = getPetAvatarUrl(pet);
  return `
    <div class="pet-modal-identity-strip">
      <img src="${escHtml(avatarSrc)}" class="pet-modal-identity-avatar" alt="${escHtml(pet.name)}">
      <div class="pet-modal-identity-info">
        <div class="pet-modal-identity-name">${escHtml(pet.name)}</div>
        <div class="pet-modal-identity-sub">${escHtml(customSub || defaultSub)}</div>
      </div>
    </div>
  `;
}

function resolveVaccineBrandInfo(
  vaccineId?: string | null,
  manufacturerName?: string | null,
  mfgObj?: Partial<VaccineManufacturer> | null
): { company: string; tradeName: string; displayLabel: string; logo: string | null; brandPhoto: string | null } {
  const rawName = String(mfgObj?.name || manufacturerName || '').trim();
  let company = rawName;
  let tradeName = String(mfgObj?.tradeName || '').trim();
  let logo: string | null = (mfgObj?.logo || '').trim() || null;
  let brandPhoto: string | null = (mfgObj?.brandPhoto || '').trim() || null;
  const parenMatch = rawName.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    company = parenMatch[1].trim();
    if (!tradeName) tradeName = parenMatch[2].trim();
  }
  if (vaccineId && vaccineManufacturers[vaccineId]) {
    const list = vaccineManufacturers[vaccineId];
    const rawLower = rawName.toLowerCase();
    const companyLower = company.toLowerCase();
    const tradeLower = tradeName.toLowerCase();
    const matched =
      (mfgObj?.id ? list.find((m) => m.id === mfgObj.id) : undefined) ||
      (tradeLower
        ? list.find(
            (m) =>
              m.name.trim().toLowerCase() === companyLower &&
              String(m.tradeName || '').trim().toLowerCase() === tradeLower
          )
        : undefined) ||
      list.find((m) => m.tradeName && `${m.name} (${m.tradeName})`.toLowerCase() === rawLower) ||
      list.find(
        (m) =>
          m.tradeName &&
          (m.tradeName.trim().toLowerCase() === rawLower || (tradeLower && m.tradeName.trim().toLowerCase() === tradeLower))
      ) ||
      (!tradeLower ? list.find((m) => m.name.trim().toLowerCase() === companyLower) : undefined) ||
      list.find((m) => m.name.trim().toLowerCase() === rawLower);
    if (matched) {
      company = matched.name;
      if (!tradeName) tradeName = String(matched.tradeName || '').trim();
      logo = matched.logo ? String(matched.logo).trim() || null : null;
      brandPhoto = matched.brandPhoto ? String(matched.brandPhoto).trim() || null : null;
    }
  }
  const displayLabel = tradeName && company ? `${tradeName} (${company})` : tradeName || company || 'Unknown';
  return { company: company || 'Unknown', tradeName, displayLabel, logo, brandPhoto };
}

function loadCheckFullManufacturerStep(vaccineId: string): void {
  const vaccine = vaccines.find((v) => v.id === vaccineId);
  if (!vaccine) return;
  const manufacturers = vaccineManufacturers[vaccineId] || [];
  const petCardWrap = document.getElementById('checkFullMfgPetCard');
  const vacVisualWrap = document.getElementById('checkFullMfgVaccineVisual');
  const nameEl = document.getElementById('checkFullMfgVaccineName');
  const subEl = nameEl?.nextElementSibling as HTMLElement | null;
  const listContainer = document.getElementById('checkFullManufacturerList');

  if (petCardWrap) {
    const petCardHtml = renderPetModalIdentityCard(checkFullSelectedPetId);
    petCardWrap.innerHTML = petCardHtml;
    petCardWrap.style.display = petCardHtml ? 'block' : 'none';
  }
  if (vacVisualWrap) {
    vacVisualWrap.innerHTML = '<div class="modal-vaccine-icon vaccine-default"><i class="fas fa-syringe"></i></div>';
  }
  if (nameEl) nameEl.textContent = vaccine.name;
  if (subEl) subEl.textContent = 'Available manufacturers & trade names';
  if (!listContainer) return;
  if (manufacturers.length === 0) {
    listContainer.innerHTML =
      '<div class="empty-state"><i class="fas fa-flask"></i><div class="empty-title">No manufacturers available</div><div class="empty-desc">No manufacturer information is registered for this vaccine.</div></div>';
    return;
  }
  const selectedPet = checkFullSelectedPetId ? petsData.find((p) => p.id === checkFullSelectedPetId) : null;
  const petAgeDays = selectedPet ? calculateAgeInDays(selectedPet.dateOfBirth) : null;
  listContainer.innerHTML = manufacturers
    .map((mfg) => {
      const brand = resolveVaccineBrandInfo(vaccineId, mfg.name, mfg);
      const brandSpec = getBrandScheduleSpec(vaccine, mfg);
      const brandIneligible = selectedPet ? petAgeDays === null || petAgeDays < brandSpec.minAgeDays : false;
      const schedLine = `${brandSpec.totalDoses} dose${brandSpec.totalDoses > 1 ? 's' : ''} · Valid ${formatValidityLabel(brandSpec.validityPeriod)} · Min age: ${formatAge(brandSpec.minAgeDays)}`;
      const eligNoteHtml = brandIneligible
        ? `<div style="font-size:0.74rem;color:var(--warning);font-weight:700;margin-top:0.2rem;"><i class="fas fa-hourglass-half" style="margin-right:0.25rem;"></i>Eligible at ${formatAge(brandSpec.minAgeDays)}</div>`
        : '';
      return `
      <div class="manufacturer-card" onclick='openManufacturerDetailView(${JSON.stringify(vaccine).replace(/'/g, '&apos;')}, ${JSON.stringify(mfg).replace(/'/g, '&apos;')})'>
        ${renderCompanyLogoVisual(brand.tradeName || brand.company, brand.brandPhoto || brand.logo, 'tile')}
        <div class="manufacturer-info">
          <div class="manufacturer-name-row"><div class="manufacturer-name">${escHtml(brand.tradeName || brand.company)}</div></div>
          ${brand.tradeName ? `<div style="display:flex;align-items:center;gap:0.35rem;font-size:0.78rem;color:var(--gray-500);font-weight:700;margin-top:0.15rem;">${renderCompanyLogoVisual(brand.company, brand.logo, 'inline')}<span>${escHtml(brand.company)}</span></div>` : ''}
          <div style="font-size:0.76rem;color:var(--gray-500);font-weight:600;margin-top:0.22rem;">${escHtml(schedLine)}</div>
          <div class="manufacturer-price-range" style="margin-top: 0.25rem;">৳${mfg.minPrice} - ৳${mfg.maxPrice}</div>
          ${eligNoteHtml}
        </div>
        <div class="list-card-arrow" style="width: 28px; height: 28px; border-radius: 50%; background: var(--primary-light); color: var(--primary); display: flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 0.75rem;"><i class="fas fa-chevron-right"></i></div>
      </div>`;
    })
    .join('');
}
function openManufacturerDetailView(vaccine: Vaccine | string, manufacturer: VaccineManufacturer | string): void {
  if (typeof vaccine === 'string') vaccine = JSON.parse(vaccine) as Vaccine;
  if (typeof manufacturer === 'string') manufacturer = JSON.parse(manufacturer) as VaccineManufacturer;
  vaccine = vaccines.find((v) => v.id === (vaccine as Vaccine).id) || vaccine;
  const detailContent = document.getElementById('checkFullMfgDetailContent');
  if (!detailContent) return;

  const brandSpec = getBrandScheduleSpec(vaccine, manufacturer);
  const selectedPet = checkFullSelectedPetId ? petsData.find((p) => p.id === checkFullSelectedPetId) : null;
  const petAgeDays = selectedPet ? calculateAgeInDays(selectedPet.dateOfBirth) : null;
  const isSpeciesMismatch = selectedPet ? !isVaccineForPetSpecies(vaccine, selectedPet.species) : false;
  const isPetIneligible = selectedPet ? petAgeDays === null || petAgeDays < brandSpec.minAgeDays : false;
  const hasDuplicateActive = selectedPet ? hasActiveVaccineRecord(selectedPet.id, vaccine.id) : false;
  const brand = resolveVaccineBrandInfo(vaccine.id, manufacturer.name, manufacturer);

  let html = renderPetModalIdentityCard(checkFullSelectedPetId);
  const mfgBrandPairHtml = `<span class="mfg-company-pair">${renderCompanyLogoVisual(brand.company, brand.logo, 'inline')}<span>${escHtml(brand.company)}</span></span>`;
  const mfgGenericSuffixHtml = brand.tradeName ? `<span style="color:var(--gray-400);">&middot;</span><span>${escHtml(vaccine.name)}</span>` : '';
  html += `<div class="modal-vaccine-header">${renderVaccineHeaderVisual(vaccine.id, vaccine.name, brand.brandPhoto, brand.tradeName || vaccine.name)}<div style="min-width:0;flex:1;"><div class="modal-vaccine-title">${escHtml(brand.tradeName || vaccine.name)}</div><div class="modal-vaccine-manufacturer mfg-brand-row">${mfgBrandPairHtml}${mfgGenericSuffixHtml}</div></div></div>`;
  html += isSpeciesMismatch
    ? `<div class="modal-status-banner not-eligible"><div class="banner-left"><i class="fas fa-ban"></i><span>Species Mismatch</span></div><span class="banner-right not-given">${escHtml(formatVaccineSpeciesLabel(vaccine.targetSpecies))}</span></div><div class="modal-dose-list">`
    : isPetIneligible
      ? `<div class="modal-status-banner not-eligible"><div class="banner-left"><i class="fas fa-exclamation-circle"></i><span>Status: Ineligible</span></div><span class="banner-right not-given">Not Given</span></div><div class="modal-dose-list">`
      : `<div class="modal-status-banner eligible"><div class="banner-left"><i class="fas fa-check-circle"></i><span>Status: Eligible</span></div><span class="banner-right not-given">Not Given</span></div><div class="modal-dose-list">`;
  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const gaps = brandSpec.doseIntervals;
  const mfgArg = JSON.stringify(manufacturer).replace(/"/g, '&quot;');
  for (let i = 1; i <= brandSpec.totalDoses; i++) {
    const isLastBooster = i === brandSpec.totalDoses && brandSpec.totalDoses > 1;
    const doseLabel = isLastBooster ? 'Booster' : ordinalLabels[i] || `${i}th`;
    const prevOrdinal = ordinalLabels[i - 1] || `${i - 1}th`;
    const stepGap = i > 1 ? gaps[i - 2] ?? brandSpec.intervalDays ?? 0 : 0;
    const doseDesc =
      i === 1
        ? 'Initial Dose'
        : isLastBooster
          ? `Booster · ${formatIntervalDuration(stepGap)} after ${prevOrdinal} dose`
          : `${formatIntervalDuration(stepGap)} after ${prevOrdinal} dose`;
    const rowOnClick = isSpeciesMismatch
      ? `showToast('This vaccine is only for ${escHtml(formatVaccineSpeciesLabel(vaccine.targetSpecies))}', 'error')`
      : isPetIneligible
        ? `showToast('You are not eligible for it till now', 'info')`
        : hasDuplicateActive
          ? `showToast('Duplicate prevented: an active record already exists for this vaccine', 'error')`
          : i === 1
            ? `openAdministerVaccine('${vaccine.id}', ${mfgArg}, '${checkFullSelectedPetId}', 0, null)`
            : `showToast('Please administer 1st Dose first', 'info')`;
    html += `<div class="modal-dose-item clickable" onclick="${rowOnClick}"><div class="modal-dose-num not-eligible">${i}</div><div class="modal-dose-info"><div class="modal-dose-date">${doseLabel} Dose</div><div class="modal-dose-sub">${doseDesc}</div></div><div class="dose-actions"><span class="modal-dose-status not-eligible">Scheduled</span><div class="dose-row-arrow"><i class="fas fa-chevron-right"></i></div></div></div>`;
  }
  html += `</div>`;
  html += `<div class="important-info-section" style="padding-bottom:1rem;"><div class="important-info-heading">Vaccine Information</div><ul class="important-info-list">${brand.tradeName ? `<li><i class="fas fa-prescription-bottle-alt"></i><strong>Trade Name:</strong> ${escHtml(brand.tradeName)}</li>` : ''}<li><i class="fas fa-industry"></i><strong>Manufacturer:</strong> <span style="display:inline-flex;align-items:center;gap:0.35rem;vertical-align:middle;">${renderCompanyLogoVisual(brand.company, brand.logo, 'inline')}<span>${escHtml(brand.company)}</span></span></li><li><i class="fas fa-vial"></i><strong>Generic Vaccine:</strong> ${escHtml(vaccine.name)}</li><li><i class="fas fa-paw"></i><strong>Target Species:</strong> ${escHtml(formatVaccineSpeciesLabel(vaccine.targetSpecies))}</li><li><i class="fas fa-tag"></i><strong>Code:</strong> ${escHtml(manufacturer.code)}</li><li><i class="fas fa-money-bill-wave"></i><strong>Price Range:</strong> ৳${manufacturer.minPrice} - ৳${manufacturer.maxPrice}</li><li><i class="fas fa-shield-alt"></i><strong>Validity:</strong> ${formatValidityLabel(brandSpec.validityPeriod)}</li><li><i class="fas fa-syringe"></i><strong>Total Doses:</strong> ${brandSpec.totalDoses}</li><li><i class="fas fa-baby"></i><strong>Minimum Age:</strong> ${formatAge(brandSpec.minAgeDays)}</li></ul></div>`;

  if (isSpeciesMismatch && selectedPet) {
    html += `<div style="margin-top:0.5rem;padding:0.85rem 1rem;border-radius:12px;background:#FEF2F2;border:1.5px solid rgba(220,38,38,0.3);color:#991B1B;font-size:0.84rem;font-weight:700;line-height:1.45;">${escHtml(vaccine.name)} is designated for ${escHtml(formatVaccineSpeciesLabel(vaccine.targetSpecies))} and is not applicable to ${escHtml(selectedPet.species)} (${escHtml(selectedPet.name)}).</div>`;
  } else if (isPetIneligible) {
    let timeInfo = '';
    if (petAgeDays !== null) {
      const daysUntilEligible = Math.max(0, brandSpec.minAgeDays - petAgeDays);
      const monthsUntil = Math.floor(daysUntilEligible / 30);
      const daysUntil = daysUntilEligible % 30;
      const timeUntilText =
        monthsUntil > 0
          ? `${monthsUntil} month${monthsUntil > 1 ? 's' : ''}${daysUntil > 0 ? ` ${daysUntil}d` : ''}`
          : `${daysUntilEligible} day${daysUntilEligible === 1 ? '' : 's'}`;
      timeInfo = ` (Required age: ${formatAge(brandSpec.minAgeDays)} · Current age: ${formatAge(petAgeDays)} · Eligible in: ${timeUntilText})`;
    }
    html += `<div style="margin-top:0.5rem;padding:0.85rem 1rem;border-radius:12px;background:var(--warning-light);border:1.5px solid rgba(245,158,11,0.35);color:#92400E;font-size:0.84rem;font-weight:700;line-height:1.45;">You are not eligible for it till now.${escHtml(timeInfo)}</div>`;
  } else if (selectedPet) {
    html += `<div style="margin-top:0.5rem;padding:0.85rem 1rem;border-radius:12px;background:var(--success-light);border:1.5px solid rgba(16,185,129,0.35);color:#065F46;font-size:0.84rem;font-weight:700;line-height:1.45;"><i class="fas fa-syringe" style="margin-right:0.45rem;"></i>${escHtml(selectedPet.name)} is now eligible for this vaccine. Please schedule their vaccination at your earliest convenience.</div>`;
  }

  detailContent.innerHTML = html;
  goToCheckFullStep('check-full-step-mfg-detail');
}

// ==================== VACCINE DETAILS & CARD DOWNLOAD (FROM PET DETAIL / REMINDERS) ====================
function handleHistoryFullBack(): void {
  const downloadStep = document.getElementById('history-full-step-download');
  if (downloadStep?.classList.contains('active')) {
    if (historyFullActiveDetailId) {
      goToHistoryFullStep('history-full-step-detail');
      return;
    }
    closeHistoryFullPage();
    return;
  }
  closeHistoryFullPage();
}
async function openPetCardDownloadFromDetail(petId: string, triggerBtn?: HTMLButtonElement | null): Promise<void> {
  const pet = petsData.find((p) => p.id === petId);
  const petName = pet ? pet.name : 'Your Pet';
  showToast(`Generating PDF vaccine card for ${petName}…`, 'info');
  try {
    await withButtonSpinner(triggerBtn, async () => {
      await downloadPdfVaccineCard(petId, petName);
    });
    showToast(`PDF vaccine card for ${petName} downloaded successfully!`, 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}
function closeHistoryFullPage(): void {
  const page = document.getElementById('historyFullPage');
  if (!page || !page.classList.contains('active')) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    const anyOtherOpen = document.querySelector('.full-page-overlay.active');
    document.body.style.overflow = anyOtherOpen ? 'hidden' : '';
    historyFullSelectedPetId = null;
    historyFullActiveDetailId = null;
    document.querySelectorAll('#historyFullBody .step-section').forEach((s) => s.classList.remove('active'));
    document.getElementById('history-full-step-detail')?.classList.add('active');
    const title = document.getElementById('historyFullTitle');
    if (title) title.textContent = 'Vaccine Details';
    const delNavBtn = document.getElementById('historyFullDeleteNavBtn');
    if (delNavBtn) delNavBtn.style.display = 'none';
  }, 300);
  if (window.location.hash.startsWith('#history-detail')) {
    if (document.getElementById('petHistoryModalPage')?.classList.contains('active') && selectedPetId) {
      try {
        history.replaceState(null, '', `#pet-history/${selectedPetId}`);
      } catch {
        window.location.hash = `pet-history/${selectedPetId}`;
      }
    } else if (document.getElementById('petDetailPage')?.classList.contains('active') && selectedPetId) {
      try {
        history.replaceState(null, '', `#pet-detail/${selectedPetId}`);
      } catch {
        window.location.hash = `pet-detail/${selectedPetId}`;
      }
    } else {
      clearHashIf('history-detail');
    }
  }
}
function goToHistoryFullStep(stepId: string): void {
  document.querySelectorAll('#historyFullBody .step-section').forEach((s) => s.classList.remove('active'));
  document.getElementById(stepId)?.classList.add('active');
  const fullBody = document.getElementById('historyFullBody');
  if (fullBody) fullBody.scrollTop = 0;
  const delNavBtn = document.getElementById('historyFullDeleteNavBtn');
  if (delNavBtn) {
    delNavBtn.style.display = stepId === 'history-full-step-detail' && Boolean(historyFullActiveDetailId) ? '' : 'none';
  }
  const title = document.getElementById('historyFullTitle');
  if (!title) return;
  if (stepId === 'history-full-step-detail') title.textContent = 'Vaccine Details';
  else if (stepId === 'history-full-step-download') title.textContent = 'Share';
}
async function downloadPdfVaccineCard(petId: string, petName: string, historyId?: string, vaccineLabel?: string): Promise<void> {
  const baseUrl = resolveApiUrl(`/api/vaccine-card/${encodeURIComponent(petId)}`);
  const params: string[] = [];
  if (historyId) params.push(`historyId=${encodeURIComponent(historyId)}`);
  const url = params.length > 0 ? baseUrl + (baseUrl.includes('?') ? '&' : '?') + params.join('&') : baseUrl;

  const headers: Record<string, string> = {};
  const tok = getStoredSessionToken();
  if (tok) headers['X-Animed-Session'] = tok;

  let res = await fetch(url, { credentials: 'same-origin', headers, cache: 'no-store' });
  if (res.status === 401 && !isExplicitlyLoggedOut() && firebaseAuth.currentUser) {
    const recovered = await recoverGoogleSqlSession(firebaseAuth.currentUser);
    if (recovered) {
      const nextTok = getStoredSessionToken();
      if (nextTok) headers['X-Animed-Session'] = nextTok;
      res = await fetch(url, { credentials: 'same-origin', headers, cache: 'no-store' });
    }
  }
  if (!res.ok) {
    throw new Error(`Failed to generate PDF vaccine card (${res.status})`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const safeName = (petName || 'Pet').replace(/[^a-z0-9]/gi, '_');
  const safeVac = vaccineLabel ? `-${vaccineLabel.replace(/[^a-z0-9]/gi, '_')}` : '';
  const link = document.createElement('a');
  link.href = objUrl;
  link.download = `AniMed-${safeName}${safeVac}-VaccineCard.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
}
function openHistoryFullDownloadConfirm(_filterHistoryId = ''): void {
  if (!historyFullSelectedPetId) return;
  const confirmContent = document.getElementById('historyFullDownloadConfirmContent');
  if (!confirmContent) return;
  confirmContent.innerHTML = `<div id="historyQrShareArea"></div>`;
  goToHistoryFullStep('history-full-step-download');
}

async function confirmHistoryFullDownload(filterHistoryId = ''): Promise<void> {
  const btn = document.getElementById('historyFullDownloadActionBtn') as HTMLButtonElement | null;
  if (btn) {
    btn.innerHTML =
      '<div style="width: 16px; height: 16px; border: 2px solid rgba(255,255,255,0.3); border-top-color: var(--white); border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto;"></div>';
    btn.disabled = true;
  }
  try {
    let petName = 'Pet';
    if (historyFullSelectedPetId) {
      const pet = petsData.find((p) => p.id === historyFullSelectedPetId);
      petName = pet ? pet.name : 'Pet';
      await downloadPdfVaccineCard(historyFullSelectedPetId, petName, filterHistoryId || undefined);
    }
    showToast(`PDF vaccine card for ${petName} downloaded successfully!`, 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<span class="btn-text"><i class="fas fa-file-pdf" style="margin-right:0.35rem;"></i> Download PDF</span>';
    }
  }
}

async function openQrShareSection(petId: string, historyId = '', regenerate = false): Promise<void> {
  const area = document.getElementById('historyQrShareArea');
  if (!area) return;
  area.innerHTML = `
    <div class="qr-share-panel">
      <div style="padding:1.25rem 0; color:var(--gray-500); font-weight:700; font-size:0.9rem;">
        <i class="fas fa-spinner fa-spin" style="color:var(--primary); margin-right:0.45rem;"></i> Generating scannable QR code...
      </div>
    </div>
  `;

  try {
    const res = await apiJson<{
      token: string;
      shareUrl: string;
      expiresAt: string;
      scanCount: number;
      historyId: string | null;
      ownerDisplayName?: string;
      pet: Pet;
      summary: { overallStatus: string; overallLabel: string; counts: { total: number; completed: number; running: number; expired: number; overdueDoses: number } };
      records?: Array<Record<string, unknown>>;
    }>(`/api/vaccine-card/${encodeURIComponent(petId)}/share`, {
      method: 'POST',
      body: JSON.stringify({ historyId: historyId || null, regenerate }),
    });

    const qrDataUrl = await QRCode.toDataURL(res.shareUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    });

    const statusClass = res.summary.overallStatus || 'none';

    area.innerHTML = `
      <div class="qr-share-panel">
        <div class="qr-share-header">
          <div>
            <div class="qr-share-title"><i class="fas fa-qrcode" style="color:var(--primary); margin-right:0.35rem;"></i> ${escHtml(res.pet.name)}</div>
            <div class="qr-share-sub">${escHtml(res.pet.species)} · ${escHtml(res.pet.breed)} · Microchip: ${escHtml(res.pet.microchip || 'N/A')}</div>
          </div>
          <span class="qr-status-pill ${statusClass}">${escHtml(res.summary.overallLabel)}</span>
        </div>

        <div class="qr-code-frame">
          <img src="${qrDataUrl}" alt="Vaccination QR Code for ${escHtml(res.pet.name)}" class="qr-code-img" />
        </div>

        <div class="qr-url-preview">${escHtml(res.shareUrl)}</div>

        <div class="qr-action-grid">
          <button class="qr-action-btn primary" onclick="copyQrShareLink('${res.shareUrl.replace(/'/g, "\\'")}')">
            <i class="fas fa-copy"></i> Copy Link
          </button>
          <button class="qr-action-btn" onclick="nativeShareQrLink('${res.shareUrl.replace(/'/g, "\\'")}', '${(res.pet.name || 'Pet').replace(/'/g, "\\'")}')">
            <i class="fas fa-share-alt" style="color:var(--primary);"></i> Share
          </button>
        </div>
      </div>
    `;
  } catch (err) {
    area.innerHTML = `
      <div class="qr-share-panel">
        <div style="color:var(--danger); font-weight:700; font-size:0.88rem; margin-bottom:0.65rem;">${escHtml((err as Error).message)}</div>
        <button class="qr-action-btn" onclick="openQrShareSection('${escHtml(petId)}', '${escHtml(historyId)}')">Retry QR Generation</button>
      </div>
    `;
  }
}

function openQrShareFromDetail(petId: string, historyId: string): void {
  historyFullSelectedPetId = petId;
  if (historyId) historyFullActiveDetailId = historyId;
  openHistoryFullDownloadConfirm(historyId);
  void openQrShareSection(petId, historyId);
}

async function copyQrShareLink(url: string): Promise<void> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
    } else {
      const tmp = document.createElement('input');
      tmp.value = url;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand('copy');
      tmp.remove();
    }
    showToast('Verification link copied to clipboard!', 'success');
  } catch {
    showToast('Unable to copy link automatically', 'error');
  }
}

async function nativeShareQrLink(url: string, petName: string): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function') {
    try {
      await (navigator as any).share({
        title: `${petName} · AniMed+ Vaccination Status`,
        text: `Scan or open to verify ${petName}'s official vaccination certificate.`,
        url,
      });
      return;
    } catch {
      // Fall back to clipboard copy if user dismissed native share
    }
  }
  await copyQrShareLink(url);
}

async function regenerateQrShare(petId: string, historyId = ''): Promise<void> {
  await openQrShareSection(petId, historyId, true);
  showToast('Generated a fresh QR code! Previous code invalidated.', 'success');
}

async function revokeQrShare(petId: string, historyId = ''): Promise<void> {
  try {
    const qs = historyId ? `?historyId=${encodeURIComponent(historyId)}` : '';
    await apiJson(`/api/vaccine-card/${encodeURIComponent(petId)}/share${qs}`, { method: 'DELETE' });
    const area = document.getElementById('historyQrShareArea');
    if (area) {
      area.innerHTML = `
        <div class="qr-share-panel">
          <div style="font-weight:800; font-size:0.95rem; color:var(--dark); margin-bottom:0.3rem;">QR Link Revoked</div>
          <div style="font-size:0.82rem; color:var(--gray-500); margin-bottom:0.85rem;">Previously scanned links are no longer valid.</div>
          <button class="qr-action-btn primary" style="width:100%;" onclick="openQrShareSection('${petId}', '${historyId}')">
            <i class="fas fa-qrcode"></i> Generate New QR Code
          </button>
        </div>
      `;
    }
    showToast('QR share link revoked', 'info');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

async function openQrVetPreview(token: string): Promise<void> {
  const page = document.getElementById('qrVetPreviewPage');
  const body = document.getElementById('qrVetPreviewBody');
  if (!page || !body) return;
  body.innerHTML = `<div class="empty-state"><i class="fas fa-spinner fa-spin"></i><div class="empty-title">Loading Vet Pass...</div></div>`;
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('qr-vet-preview/' + token);

  try {
    const data = await apiJson<{
      certificateId: string;
      pet: Pet;
      owner: { name: string; phone: string; location: string };
      summary: { overallStatus: string; overallLabel: string; counts: { total: number; completed: number; running: number; expired: number } };
      records: Array<VaccineHistoryItem & { doses: VaccineDose[] }>;
    }>(`/api/verify/${encodeURIComponent(token)}`);

    const statusCls = data.summary.overallStatus || 'none';
    const counts = data.summary.counts;
    const recordsHtml =
      data.records.length === 0
        ? `<div class="empty-state"><i class="fas fa-syringe"></i><div class="empty-title">No records logged yet</div></div>`
        : data.records
            .map((rec) => {
              const badgeCls = rec.status === 'expired' ? 'expired' : rec.status === 'running' ? 'partial' : 'protected';
              const badgeLabel =
                rec.status === 'expired' ? 'EXPIRED' : rec.status === 'running' ? `RUNNING (${rec.doseNumber}/${rec.totalDoses})` : 'PROTECTED';
              const dosesHtml = (rec.doses || [])
                .map((d) => {
                  const when = d.givenDate ? `Given: ${d.givenDate}` : `Due: ${d.dueDate || '-'}`;
                  return `<div style="display:flex;justify-content:space-between;align-items:center;padding:0.4rem 0.6rem;background:var(--gray-50);border-radius:10px;font-size:0.78rem;margin-top:0.35rem;">
                    <span><strong>Dose ${d.doseNum}</strong> · ${when}${d.vetName ? ` · Vet: ${d.vetName}` : ''}</span>
                    <span class="qr-status-pill ${d.status === 'overdue' ? 'overdue' : d.status === 'scheduled' ? 'partial' : 'protected'}" style="font-size:0.68rem;">${d.status}</span>
                  </div>`;
                })
                .join('');
              return `
                <div class="qr-vet-card">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
                    <div>
                      <div style="font-weight:800;font-size:0.98rem;color:var(--dark);">${rec.vaccineName}</div>
                      <div style="font-size:0.78rem;color:var(--gray-500);font-weight:600;">${rec.manufacturerName} · ${rec.clinicName}</div>
                    </div>
                    <span class="qr-status-pill ${badgeCls}">${badgeLabel}</span>
                  </div>
                  <div style="font-size:0.78rem;color:var(--gray-600);font-weight:600;margin-top:0.5rem;">
                    Given: <strong>${rec.givenDate || '-'}</strong> &nbsp;·&nbsp; Expires: <strong>${rec.expiryDate || '-'}</strong>
                  </div>
                  ${dosesHtml}
                </div>
              `;
            })
            .join('');

    body.innerHTML = `
      <div class="qr-vet-banner ${statusCls}">
        <div>
          <div style="font-size:0.7rem;font-weight:800;text-transform:uppercase;opacity:0.85;">Overall Vaccination Status</div>
          <div style="font-size:1.05rem;font-weight:800;">${data.summary.overallLabel}</div>
        </div>
        <div style="text-align:right;font-size:0.76rem;font-weight:700;">
          <div>${counts.completed} Completed</div>
          <div>${counts.running} Running · ${counts.expired} Expired</div>
        </div>
      </div>

      <div class="qr-vet-card">
        <div style="display:flex;align-items:center;gap:0.85rem;">
          <img src="${getPetAvatarUrl(data.pet)}" alt="${data.pet.name}" style="width:60px;height:60px;border-radius:14px;object-fit:cover;">
          <div>
            <div style="font-weight:900;font-size:1.15rem;color:var(--dark);">${data.pet.name}</div>
            <div style="font-size:0.82rem;color:var(--gray-500);font-weight:600;">${data.pet.species} · ${data.pet.breed}</div>
            <div style="font-size:0.76rem;color:var(--gray-600);font-weight:600;">Microchip: ${data.pet.microchip || 'N/A'} · DOB: ${data.pet.dateOfBirth}</div>
          </div>
        </div>
        <div style="margin-top:0.75rem;padding-top:0.65rem;border-top:1px solid var(--gray-100);font-size:0.8rem;color:var(--gray-600);font-weight:600;">
          Owner: <strong>${data.owner.name}</strong> · ${data.owner.phone} · Certificate <strong>${data.certificateId}</strong>
        </div>
      </div>

      <div style="font-weight:800;font-size:0.95rem;color:var(--dark);margin-bottom:0.6rem;">Immunization Records (${data.records.length})</div>
      ${recordsHtml}
      <a href="${
        (window as any).__ANIMED_CONFIG__?.mode === 'php'
          ? `verify.php?token=${encodeURIComponent(token)}&format=pdf`
          : `/verify/${encodeURIComponent(token)}/pdf`
      }" download class="btn-primary-full" style="display:block;text-align:center;text-decoration:none;margin-top:0.5rem;">
        <i class="fas fa-file-pdf" style="margin-right:0.4rem;"></i> Download Official PDF Certificate
      </a>
    `;
  } catch (err) {
    body.innerHTML = `<div class="empty-state"><i class="fas fa-exclamation-triangle"></i><div class="empty-title">Pass Unavailable</div><div class="empty-desc">${(err as Error).message}</div></div>`;
  }
}

function closeQrVetPreview(): void {
  const page = document.getElementById('qrVetPreviewPage');
  if (!page || !page.classList.contains('active')) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    if (!document.querySelector('.full-page-overlay.active')) {
      document.body.style.overflow = '';
    }
  }, 300);
  clearHashIf('qr-vet-preview');
}
function getOriginalHistoryStatusInfo(item: VaccineHistoryItem): {
  key: 'completed' | 'overdue' | 'scheduled' | 'running';
  icon: string;
  label: string;
  bannerClass: 'completed' | 'upcoming' | 'overdue';
  bannerIcon: string;
  bannerLabel: string;
} {
  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const totalDosesCount = item.totalDoses || item.doses?.length || 1;
  if (item.status === 'running') {
    const nextDose = item.doses?.find((d) => d.status === 'scheduled' || d.status === 'overdue');
    const hasOverdueDose = item.doses?.some((d) => d.status === 'overdue');
    const hasUpcomingDose = item.doses?.some((d) => d.status === 'scheduled');
    const isBooster = nextDose ? nextDose.doseNum === totalDosesCount && totalDosesCount > 1 : false;
    const doseLabel = nextDose ? (isBooster ? 'Booster' : ordinalLabels[nextDose.doseNum] || `${nextDose.doseNum}th`) : '';

    if (hasOverdueDose || nextDose?.status === 'overdue') {
      return {
        key: 'overdue',
        icon: 'fa-exclamation-triangle',
        label: 'Overdue',
        bannerClass: 'overdue',
        bannerIcon: 'exclamation-triangle',
        bannerLabel: doseLabel ? `${doseLabel} Dose Overdue` : 'Overdue',
      };
    }
    if (hasUpcomingDose || nextDose?.status === 'scheduled') {
      return {
        key: 'scheduled',
        icon: 'fa-calendar-alt',
        label: 'Upcoming',
        bannerClass: 'upcoming',
        bannerIcon: 'clock',
        bannerLabel: doseLabel ? `${doseLabel} Dose Upcoming` : 'Upcoming',
      };
    }
    return {
      key: 'running',
      icon: 'fa-clock',
      label: 'Running',
      bannerClass: 'upcoming',
      bannerIcon: 'clock',
      bannerLabel: 'Running',
    };
  }
  return {
    key: 'completed',
    icon: 'fa-check-circle',
    label: 'Completed',
    bannerClass: 'completed',
    bannerIcon: 'check-circle',
    bannerLabel: 'Completed',
  };
}

function renderVaccineHeaderVisual(
  _vaccineId?: string | null,
  _vaccineName?: string | null,
  brandPhotoUrl?: string | null,
  brandLabel?: string | null
): string {
  const cleanPhoto = String(brandPhotoUrl || '').trim();
  if (cleanPhoto) {
    const caption = escHtml(brandLabel || _vaccineName || 'Vaccine Brand');
    return `<div class="modal-vaccine-icon" style="padding:0;background:var(--white);border:1.5px solid var(--gray-200);overflow:hidden;cursor:pointer;" onclick="event.stopPropagation(); openPhotoViewer('${escHtml(getFullPhotoUrl(cleanPhoto))}', '${caption}')"><img src="${escHtml(cleanPhoto)}" alt="${caption}" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;"></div>`;
  }
  return `<div class="modal-vaccine-icon vaccine-default"><i class="fas fa-syringe"></i></div>`;
}

function renderHistoryFullItems(items: VaccineHistoryItem[], status: string, _showEditButton = true): string {
  if (items.length === 0) {
    const emptyIcons: Record<string, string> = { completed: 'fa-check-circle', running: 'fa-clock', expired: 'fa-exclamation-circle' };
    const emptyTitles: Record<string, string> = {
      completed: 'No completed vaccines',
      running: 'No running vaccines',
      expired: 'No expired vaccines',
    };
    return `<div class="empty-state"><i class="fas ${emptyIcons[status] || 'fa-info-circle'}"></i><div class="empty-title">${emptyTitles[status]}</div><div class="empty-desc">No records found in this category.</div></div>`;
  }
  return items
    .map((item) => {
      const orig = getOriginalHistoryStatusInfo(item);
      const isExpired = isHistoryRecordExpired(item);
      const expiredMeta = isExpired && item.expiryDate ? ` · Expired ${formatDate(item.expiryDate)}` : '';
      const brand = resolveVaccineBrandInfo(item.vaccineId, item.manufacturerName);
      const metaBrand = brand.tradeName ? `${brand.tradeName} · ${brand.company}` : brand.company;
      const badgesHtml = `<div class="history-status-badges"><span class="history-status-badge ${orig.key}">${orig.label}</span>${
        !isExpired && item.status === 'running' && orig.key === 'scheduled'
          ? `<span class="history-status-badge running">Running</span>`
          : ''
      }${
        isExpired ? `<span class="history-status-badge expired">Expired</span>` : ''
      }</div>`;
      return `<div class="history-item ${orig.key}" onclick='openVaccineFullDetailView(${JSON.stringify(item).replace(/'/g, '&apos;')})'><div class="history-icon"><i class="fas ${orig.icon}"></i></div><div class="history-info"><div class="history-name">${escHtml(item.vaccineName)}</div><div class="history-meta">${escHtml(metaBrand)}${expiredMeta}</div>${badgesHtml}</div><div class="history-arrow"><i class="fas fa-chevron-right"></i></div></div>`;
    })
    .join('');
}

function openEditVaccineEntry(historyId: string): void {
  const item = vaccineHistory.find((h) => h.id === historyId);
  if (!item) return;
  let doseIndex = 0;
  if (item.doses && item.doses.length > 0) {
    const givenIdx = item.doses.findIndex((d) => d.status === 'given' || d.status === 'given-late');
    doseIndex = givenIdx >= 0 ? givenIdx : 0;
  }
  const mfgObj: VaccineManufacturer = { name: item.manufacturerName, minPrice: 0, maxPrice: 0, code: '' };
  openAdministerVaccine(item.vaccineId, mfgObj, item.petId, doseIndex, item.id, true);
}

function deleteActiveVaccineHistory(): void {
  if (!historyFullActiveDetailId) return;
  openVaccineHistoryDeleteModal(historyFullActiveDetailId);
}

function openVaccineFullDetailView(historyItem: VaccineHistoryItem): void {
  historyItem = vaccineHistory.find((h) => h.id === historyItem.id) || historyItem;
  historyFullSelectedPetId = historyItem.petId;
  historyFullActiveDetailId = historyItem.id;
  historyFullCurrentTab = isHistoryRecordExpired(historyItem)
    ? 'expired'
    : historyItem.status === 'running'
      ? 'running'
      : 'completed';
  const detailContent = document.getElementById('historyFullVaccineDetailContent');
  if (!detailContent) return;
  detailContent.innerHTML = renderVaccineDetailContent(historyItem);
  document.querySelectorAll('#historyFullBody .step-section').forEach((s) => s.classList.remove('active'));
  document.getElementById('history-full-step-detail')?.classList.add('active');
  document.getElementById('historyFullPage')?.classList.add('active');
  document.body.style.overflow = 'hidden';
  const title = document.getElementById('historyFullTitle');
  if (title) title.textContent = 'Vaccine Details';
  const delNavBtn = document.getElementById('historyFullDeleteNavBtn');
  if (delNavBtn) delNavBtn.style.display = '';
  pushHash('history-detail/' + historyItem.id);
}

function renderVaccineDetailContent(item: VaccineHistoryItem): string {
  const isExpired = isHistoryRecordExpired(item);
  const orig = getOriginalHistoryStatusInfo(item);
  const status = item.status === 'running' ? 'running' : 'completed';
  const pet = petsData.find((p) => p.id === item.petId);
  const vacDef = vaccines.find((v) => v.id === item.vaccineId);
  const brandSpec = getBrandScheduleSpec(vacDef, { name: item.manufacturerName });
  const vacGaps = brandSpec.doseIntervals;
  const ordinalLabels = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const totalDosesCount = item.totalDoses || item.doses?.length || 1;
  let bannerRightHtml = '';
  if (isExpired) {
    bannerRightHtml = '<span class="banner-right expired">Expired</span>';
  } else if (orig.key === 'completed') {
    bannerRightHtml = '<span class="banner-right active">Active</span>';
  } else if (orig.key === 'scheduled') {
    bannerRightHtml = '<span class="banner-right running">Running</span>';
  }
  const bannerHtml = `<div class="modal-status-banner ${orig.bannerClass}"><div class="banner-left"><i class="fas fa-${orig.bannerIcon}"></i><span>Status: ${orig.bannerLabel}</span></div>${bannerRightHtml}</div>`;

  let doseHtml = '<div class="modal-dose-list">';
  const doses = item.doses || [];
  const nextPendingIndex = doses.findIndex((d) => d.status === 'overdue' || d.status === 'scheduled');
  if (doses.length > 0) {
    doses.forEach((dose, doseIndex) => {
      const isBoosterDose = dose.doseNum === totalDosesCount && totalDosesCount > 1;
      const doseHeading = isBoosterDose ? 'Booster Dose' : `${ordinalLabels[dose.doseNum] || `${dose.doseNum}th`} Dose`;
      const prevOrdinal = ordinalLabels[dose.doseNum - 1] || `${dose.doseNum - 1}th`;
      const stepGapDays = dose.doseNum > 1 && doseIndex - 1 < vacGaps.length ? vacGaps[doseIndex - 1] : null;
      const gapDesc = stepGapDays !== null ? `${formatIntervalDuration(stepGapDays)} after ${prevOrdinal} dose` : null;

      let doseNumBadgeClass = 'not-eligible',
        statusClass = 'not-eligible',
        statusText = 'Not Given',
        displayDate = 'Not scheduled',
        subText: string | null = null;
      if (dose.status === 'given') {
        doseNumBadgeClass = 'completed';
        statusClass = 'given';
        statusText = 'Given';
        displayDate = `${doseHeading} · ${formatDate(dose.givenDate)}`;
      } else if (dose.status === 'given-late') {
        doseNumBadgeClass = 'given-late';
        statusClass = 'given-late';
        statusText = 'Given (Late)';
        const od = daysOverdue(dose.dueDate);
        displayDate = `${doseHeading} · ${formatDate(dose.givenDate)}`;
        subText = od ? `(Due: ${formatDate(dose.dueDate)}, ${od} days late)` : `(Due: ${formatDate(dose.dueDate)})`;
      } else if (dose.status === 'overdue') {
        doseNumBadgeClass = 'overdue';
        statusClass = 'overdue';
        statusText = 'Overdue';
        const od = daysOverdue(dose.dueDate);
        displayDate = `${doseHeading} · Due ${formatDate(dose.dueDate)}`;
        subText = [gapDesc, od ? `${od} days overdue` : 'Overdue'].filter(Boolean).join(' · ');
      } else if (dose.status === 'scheduled') {
        doseNumBadgeClass = 'upcoming';
        statusClass = 'scheduled';
        statusText = 'Upcoming';
        displayDate = dose.dueDate ? `${doseHeading} · Due ${formatDate(dose.dueDate)}` : `${doseHeading} · Upcoming`;
        if (gapDesc) subText = gapDesc;
      }
      const mfgArg = JSON.stringify({ name: item.manufacturerName, minPrice: 0, maxPrice: 0, code: '' }).replace(/"/g, '&quot;');
      const nowLocal = new Date();
      const todayLocalStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
      const isUpcomingFuture = dose.status === 'scheduled' && (!dose.dueDate || dose.dueDate > todayLocalStr);
      let rowOnClick = '';
      if (dose.status === 'given' || dose.status === 'given-late') {
        rowOnClick = `openAdministerVaccine('${item.vaccineId}', ${mfgArg}, '${item.petId}', ${doseIndex}, '${item.id}', true)`;
      } else if (status === 'running' && nextPendingIndex >= 0 && doseIndex > nextPendingIndex) {
        const nextDoseObj = doses[nextPendingIndex];
        const nextIsBooster = nextDoseObj.doseNum === totalDosesCount && totalDosesCount > 1;
        const nextReqLabel = nextIsBooster ? 'Booster Dose' : `${ordinalLabels[nextDoseObj.doseNum] || `${nextDoseObj.doseNum}th`} Dose`;
        rowOnClick = `showToast('Please administer ${nextReqLabel} first', 'info')`;
      } else if (status === 'running' && doseIndex === nextPendingIndex) {
        if (isExpired) {
          rowOnClick = `openAdministerVaccine('${item.vaccineId}', ${mfgArg}, '${item.petId}', ${doseIndex}, '${item.id}', true)`;
        } else if (isUpcomingFuture) {
          const waitText = dose.dueDate
            ? `Upcoming date: please wait until the assigned date (${formatDate(dose.dueDate)}) arrives`
            : 'Upcoming date: please wait until the assigned date arrives';
          rowOnClick = `showToast('${waitText.replace(/'/g, "\\'")}', 'info')`;
        } else {
          rowOnClick = `openAdministerVaccine('${item.vaccineId}', ${mfgArg}, '${item.petId}', ${doseIndex}, '${item.id}')`;
        }
      } else if (isUpcomingFuture) {
        const waitText = dose.dueDate
          ? `Upcoming date: please wait until the assigned date (${formatDate(dose.dueDate)}) arrives`
          : 'Upcoming date: please wait until the assigned date arrives';
        rowOnClick = `showToast('${waitText.replace(/'/g, "\\'")}', 'info')`;
      } else {
        rowOnClick = `openAdministerVaccine('${item.vaccineId}', ${mfgArg}, '${item.petId}', ${doseIndex}, '${item.id}', true)`;
      }
      doseHtml += `<div class="modal-dose-item clickable" onclick="${rowOnClick}"><div class="modal-dose-num ${doseNumBadgeClass}">${dose.doseNum}</div><div class="modal-dose-info"><div class="modal-dose-date">${displayDate}</div>${subText ? `<div class="modal-dose-sub">${subText}</div>` : ''}</div><div class="dose-actions"><span class="modal-dose-status ${statusClass}">${statusText}</span><div class="dose-row-arrow"><i class="fas fa-chevron-right"></i></div></div></div>`;
    });
  }
  doseHtml += '</div>';

  const isExpiredReplaced =
    isExpired &&
    vaccineHistory.some((h) => {
      if (h.id === item.id || h.petId !== item.petId || h.vaccineId !== item.vaccineId) return false;
      if (isHistoryRecordExpired(h)) return false;
      if (item.givenDate && h.givenDate && h.givenDate < item.givenDate) return false;
      if (h.status === 'completed') return true;
      if (h.status === 'running') {
        return Array.isArray(h.doses) && h.doses.some((d) => d.status === 'given' || d.status === 'given-late');
      }
      return false;
    });

  let importantInfoHtml = '<div class="important-info-section"><div class="important-info-heading">Important Info</div><ul class="important-info-list">';
  if (isExpired) {
    importantInfoHtml += `<li><i class="fas fa-calendar-times"></i> <strong>Expired on:</strong> ${formatDate(item.expiryDate)}</li><li><i class="fas fa-clock"></i> <strong>Validity:</strong> ${item.validityPeriod || 'Not specified'}</li><li><i class="fas fa-syringe"></i> <strong>Total doses:</strong> ${item.totalDoses || 1}</li>${
      isExpiredReplaced
        ? ''
        : `<li><i class="fas fa-exclamation-circle"></i> <span class="revaccine-text">Please revaccinate ${pet ? escHtml(pet.name) : 'your pet'}</span></li>`
    }`;
  } else if (status === 'completed') {
    const daysValid = daysFromNow(item.expiryDate);
    importantInfoHtml += `<li><i class="fas fa-syringe"></i> <strong>Total doses:</strong> ${item.totalDoses || 1}</li><li><i class="fas fa-clock"></i> <strong>Validity:</strong> ${item.validityPeriod || 'Not specified'}</li><li><i class="fas fa-calendar-check"></i> <strong>Valid till:</strong> ${formatDate(item.expiryDate)}</li>${daysValid !== null && daysValid > 0 ? `<li><i class="fas fa-hourglass-half"></i> <strong>Activity remains:</strong> ${daysValid} days</li>` : ''}<li><i class="fas fa-shield-alt" style="color: var(--success);"></i> <span style="color: var(--success); font-weight: 700;">${pet ? escHtml(pet.name) : 'Pet'} is protected now</span></li>`;
  } else if (status === 'running') {
    const daysValid = daysFromNow(item.expiryDate);
    const petPossessive = pet ? `${escHtml(pet.name)}&apos;s` : 'Pet&apos;s';
    importantInfoHtml += `<li><i class="fas fa-syringe"></i> <strong>Doses completed:</strong> ${item.doseNumber} of ${item.totalDoses || 1}</li><li><i class="fas fa-clock"></i> <strong>Validity:</strong> ${item.validityPeriod || 'Not specified'}</li><li><i class="fas fa-calendar-check"></i> <strong>Expires:</strong> ${formatDate(item.expiryDate)}</li>${daysValid !== null && daysValid > 0 ? `<li><i class="fas fa-hourglass-half"></i> <strong>Activity remains:</strong> ${daysValid} days</li>` : ''}<li><i class="fas fa-shield-alt" style="color: var(--info);"></i> <span style="color: var(--info); font-weight: 700;">${petPossessive} immunization is in progress</span></li>`;
  }
  importantInfoHtml += '</ul></div>';

  const downloadBtnHtml = `
    <div style="display: flex; align-items: stretch; gap: 0.6rem; margin: 0.75rem 0 0;">
      <button class="history-download-btn" style="flex: 1; min-width: 0; margin: 0; white-space: nowrap;" onclick="event.stopPropagation(); downloadIndividualVaccineCard('${item.id}', this)"><i class="fas fa-id-card"></i> Download Card</button>
      <button class="btn-secondary-full" style="flex: 0 0 auto; width: auto; padding: 0.85rem 1rem; white-space: nowrap; border-color: var(--primary); color: var(--primary); display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem;" onclick="event.stopPropagation(); openQrShareFromDetail('${item.petId}', '${item.id}')"><i class="fas fa-share-alt"></i> Share</button>
    </div>
  `;
  const petCardHtml = renderPetModalIdentityCard(item.petId);
  const brand = resolveVaccineBrandInfo(item.vaccineId, item.manufacturerName);
  const vacDisplayTitle = brand.tradeName || item.vaccineName;
  const companyPairHtml = `<span class="mfg-company-pair">${renderCompanyLogoVisual(brand.company, brand.logo, 'inline')}<span>${escHtml(brand.company)}</span></span>`;
  const genericSuffixHtml = brand.tradeName ? `<span style="color:var(--gray-400);">&middot;</span><span>${escHtml(item.vaccineName)}</span>` : '';
  return `${petCardHtml}<div class="modal-vaccine-header">${renderVaccineHeaderVisual(item.vaccineId, item.vaccineName, brand.brandPhoto, vacDisplayTitle)}<div style="min-width:0;flex:1;"><div class="modal-vaccine-title">${escHtml(vacDisplayTitle)}</div><div class="modal-vaccine-manufacturer mfg-brand-row">${companyPairHtml}${genericSuffixHtml}</div></div></div>${bannerHtml}${doseHtml}${importantInfoHtml}${downloadBtnHtml}`;
}

function openVaccineHistoryDeleteModal(historyId: string): void {
  const item = vaccineHistory.find((h) => h.id === historyId);
  if (!item) return;
  const pet = petsData.find((p) => p.id === item.petId);
  const petName = pet ? pet.name : 'your pet';
  openDeleteModal(
    `Delete ${item.vaccineName} Record?`,
    `This action cannot be undone. All dose records for ${item.vaccineName} (${petName}) will be permanently removed.`,
    'vaccine-history',
    item.id,
    { vaccineName: item.vaccineName, petName }
  );
}

async function downloadIndividualVaccineCard(historyId: string, triggerBtn?: HTMLButtonElement | null): Promise<void> {
  const item = vaccineHistory.find((h) => h.id === historyId);
  if (!item) {
    showToast('Record not found', 'error');
    return;
  }
  const pet = petsData.find((p) => p.id === item.petId);
  const petName = pet ? pet.name : 'Your Pet';
  const brand = resolveVaccineBrandInfo(item.vaccineId, item.manufacturerName);
  const vacLabel = brand.tradeName || item.vaccineName;
  showToast(`Generating PDF vaccine card for ${vacLabel} (${petName})…`, 'info');
  try {
    await withButtonSpinner(triggerBtn, async () => {
      await downloadPdfVaccineCard(item.petId, petName, item.id, vacLabel);
    });
    showToast(`PDF vaccine card for ${vacLabel} (${petName}) downloaded successfully!`, 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

// ==================== UNIFIED FIND DIRECTORY (DOCTOR / CLINIC / CAMPAIGN) ====================
function updateFindTabUI(): void {
  const tabs: Array<{ key: 'doctor' | 'clinic' | 'campaign'; id: string; placeholder: string }> = [
    { key: 'doctor', id: 'findTabDoctor', placeholder: 'Search doctors by name, specialty, clinic...' },
    { key: 'clinic', id: 'findTabClinic', placeholder: 'Search clinics by name, location...' },
    { key: 'campaign', id: 'findTabCampaign', placeholder: 'Search campaigns by name, organizer, type...' },
  ];
  tabs.forEach((t) => {
    document.getElementById(t.id)?.classList.toggle('active', findCurrentTab === t.key);
  });
  const activeMeta = tabs.find((t) => t.key === findCurrentTab) || tabs[0];
  const searchInput = document.getElementById('findSearchInput') as HTMLInputElement | null;
  if (searchInput) searchInput.placeholder = activeMeta.placeholder;
}

async function openFindPage(tab: 'doctor' | 'clinic' | 'campaign' = 'doctor', pushRoute = true): Promise<void> {
  findCurrentTab = tab;
  findSearchTerm = '';
  clinicsCurrentPage = 1;
  doctorsCurrentPage = 1;
  campaignsCurrentPage = 1;

  const page = document.getElementById('findPage');
  if (page) {
    page.classList.remove('closing');
    page.classList.add('active');
  }
  document.body.style.overflow = 'hidden';
  updateActiveNavState('find');
  updateFindTabUI();

  const input = document.getElementById('findSearchInput') as HTMLInputElement | null;
  if (input) input.value = '';
  document.getElementById('findSearchClear')?.classList.add('hidden');

  if (pushRoute) {
    pushHash(`find/${tab}`);
  }

  if (!directoryLoaded) {
    const container = document.getElementById('findListContent');
    if (container) {
      const label = tab === 'doctor' ? 'doctors' : tab === 'clinic' ? 'clinics' : 'campaigns';
      container.innerHTML = `<div class="empty-state"><i class="fas fa-spinner fa-spin"></i><div class="empty-title">Loading ${label}...</div></div>`;
    }
    const p = document.getElementById('findPagination');
    const pi = document.getElementById('findPaginationInfo');
    if (p) p.innerHTML = '';
    if (pi) pi.textContent = '';
    await ensureDirectoryLoaded();
  }
  handleFindSearch('');
}

function closeFindPage(): void {
  const page = document.getElementById('findPage');
  if (page && page.classList.contains('active')) {
    page.classList.add('closing');
    setTimeout(() => {
      page.classList.remove('active', 'closing');
      if (!document.querySelector('.full-page-overlay.active')) {
        document.body.style.overflow = '';
      }
    }, 300);
  }
  if (document.getElementById('settingsPage')?.classList.contains('active')) {
    updateActiveNavState('settings');
  } else {
    updateActiveNavState('home');
  }
  clearHashIf('find');
  clearHashIf('clinics-list');
  clearHashIf('doctors-list');
  clearHashIf('campaigns-list');
}

async function switchFindTab(tab: 'doctor' | 'clinic' | 'campaign', pushRoute = true): Promise<void> {
  findCurrentTab = tab;
  findSearchTerm = '';
  clinicsCurrentPage = 1;
  doctorsCurrentPage = 1;
  campaignsCurrentPage = 1;
  const input = document.getElementById('findSearchInput') as HTMLInputElement | null;
  if (input) input.value = '';
  document.getElementById('findSearchClear')?.classList.add('hidden');
  updateFindTabUI();
  if (pushRoute) {
    try {
      history.replaceState(null, '', `#find/${tab}`);
    } catch {
      pushHash(`find/${tab}`);
    }
  }
  if (!directoryLoaded) {
    const container = document.getElementById('findListContent');
    if (container) container.innerHTML = '<div class="empty-state"><i class="fas fa-spinner fa-spin"></i><div class="empty-title">Loading...</div></div>';
    await ensureDirectoryLoaded();
  }
  handleFindSearch('');
}

function handleFindSearch(searchTerm: string): void {
  findSearchTerm = searchTerm;
  const term = searchTerm.toLowerCase().trim();
  document.getElementById('findSearchClear')?.classList.toggle('hidden', !term);

  doctorsFilteredData = term
    ? doctorsData.filter(
        (d) =>
          d.name.toLowerCase().includes(term) ||
          d.specialty.toLowerCase().includes(term) ||
          d.clinicName.toLowerCase().includes(term)
      )
    : [...doctorsData];

  clinicsFilteredData = term
    ? clinicsData.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          c.division.toLowerCase().includes(term) ||
          c.district.toLowerCase().includes(term) ||
          c.upazila.toLowerCase().includes(term) ||
          c.address.toLowerCase().includes(term)
      )
    : [...clinicsData];

  campaignsFilteredData = term
    ? campaignsData.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          c.organizer.toLowerCase().includes(term) ||
          c.division.toLowerCase().includes(term) ||
          c.type.toLowerCase().includes(term)
      )
    : [...campaignsData];

  clinicsCurrentPage = 1;
  doctorsCurrentPage = 1;
  campaignsCurrentPage = 1;
  renderFindList();
}

function renderFindList(): void {
  const container = document.getElementById('findListContent');
  const paginationEl = document.getElementById('findPagination');
  const paginationInfoEl = document.getElementById('findPaginationInfo');
  if (!container) return;

  if (findCurrentTab === 'doctor') {
    const { items, totalPages } = paginateData(doctorsFilteredData, doctorsCurrentPage);
    if (items.length === 0) {
      container.innerHTML = `<div class="empty-state"><i class="fas fa-user-md"></i><div class="empty-title">No doctors found</div><div class="empty-desc">Try a different search term.</div></div>`;
      if (paginationEl) paginationEl.innerHTML = '';
      if (paginationInfoEl) paginationInfoEl.textContent = '';
      return;
    }
    container.innerHTML = items
      .map((doctor) => {
        const statusText = doctor.status === 'available' ? 'Available' : doctor.status === 'busy' ? 'Busy' : 'Offline';
        return `<div class="standard-list-card" onclick="openDoctorProfile('${doctor.id}')"><img src="${doctor.avatar}" class="list-card-logo" alt="${escHtml(doctor.name)}" style="border-radius: 50%; cursor: pointer;" onclick="event.stopPropagation(); openPhotoViewer('${doctor.avatar.replace('w=200&h=200', 'w=800&h=800')}', '${escHtml(doctor.name)}')"><div class="list-card-info"><div class="list-card-title">${escHtml(doctor.name)}</div><div class="list-card-desc">${escHtml(doctor.specialty)} · ${escHtml(doctor.clinicName)}</div><div class="list-card-meta"><span class="rating-stars">${renderRatingStars(doctor.rating)}</span><span style="font-size: 0.78rem; color: var(--gray-500); font-weight: 600;">${doctor.rating} (${doctor.totalReviews})</span><span class="doctor-status ${doctor.status}"><i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${statusText}</span></div></div><div class="list-card-arrow"><i class="fas fa-chevron-right"></i></div></div>`;
      })
      .join('');
    renderPagination('findPagination', 'findPaginationInfo', doctorsCurrentPage, totalPages, doctorsFilteredData.length, 'goToFindPage');
    return;
  }

  if (findCurrentTab === 'clinic') {
    const { items, totalPages } = paginateData(clinicsFilteredData, clinicsCurrentPage);
    if (items.length === 0) {
      container.innerHTML = `<div class="empty-state"><i class="fas fa-hospital"></i><div class="empty-title">No clinics found</div><div class="empty-desc">Try a different search term.</div></div>`;
      if (paginationEl) paginationEl.innerHTML = '';
      if (paginationInfoEl) paginationInfoEl.textContent = '';
      return;
    }
    container.innerHTML = items
      .map((clinic) => {
        const openStatusClass = clinic.isOpen ? 'open' : 'closed';
        const openStatusText = clinic.isOpen ? 'Open Now' : 'Closed';
        return `<div class="standard-list-card" onclick="openClinicProfile('${clinic.id}')"><img src="${clinic.logo}" class="list-card-logo" alt="${escHtml(clinic.name)}"><div class="list-card-info"><div class="list-card-title">${escHtml(clinic.name)}</div><div class="list-card-desc">${escHtml(clinic.address)}</div><div class="list-card-meta"><span class="clinic-rating-badge"><i class="fas fa-star"></i> ${clinic.rating}</span><span class="open-status-badge ${openStatusClass}"><i class="fas fa-clock"></i> ${openStatusText}</span></div></div><div class="list-card-arrow"><i class="fas fa-chevron-right"></i></div></div>`;
      })
      .join('');
    renderPagination('findPagination', 'findPaginationInfo', clinicsCurrentPage, totalPages, clinicsFilteredData.length, 'goToFindPage');
    return;
  }

  const { items, totalPages } = paginateData(campaignsFilteredData, campaignsCurrentPage);
  if (items.length === 0) {
    container.innerHTML = `<div class="empty-state"><i class="fas fa-bullhorn"></i><div class="empty-title">No campaigns found</div><div class="empty-desc">Try a different search term.</div></div>`;
    if (paginationEl) paginationEl.innerHTML = '';
    if (paginationInfoEl) paginationInfoEl.textContent = '';
    return;
  }
  container.innerHTML = items
    .map((campaign) => {
      const statusText = campaign.status === 'upcoming' ? 'Upcoming' : campaign.status === 'ongoing' ? 'Ongoing' : 'Ended';
      const typeLabel = campaign.type === 'free' ? 'Free' : 'Discounted';
      const typeIcon = campaign.type === 'free' ? 'fa-gift' : 'fa-tag';
      return `<div class="campaign-list-card" onclick="openCampaignDetailInline('${campaign.id}')"><div class="campaign-top"><div class="campaign-icon"><i class="fas fa-bullhorn"></i></div><div class="campaign-info"><div class="campaign-title">${escHtml(campaign.name)}</div><div class="campaign-desc">${escHtml(campaign.organizer)} · ${formatDate(campaign.startDate)} - ${formatDate(campaign.endDate)}</div><div class="campaign-meta"><span class="campaign-status-badge ${campaign.status}"><i class="fas fa-clock"></i> ${statusText}</span><span style="display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.75rem; font-weight: 700; color: var(--primary); background: var(--primary-light); padding: 0.2rem 0.6rem; border-radius: 50px;"><i class="fas ${typeIcon}"></i> ${typeLabel}</span></div></div><div class="list-card-arrow" style="margin-left: 0.5rem;"><i class="fas fa-chevron-right"></i></div></div></div>`;
    })
    .join('');
  renderPagination('findPagination', 'findPaginationInfo', campaignsCurrentPage, totalPages, campaignsFilteredData.length, 'goToFindPage');
}

function goToFindPage(page: number): void {
  if (findCurrentTab === 'doctor') doctorsCurrentPage = page;
  else if (findCurrentTab === 'clinic') clinicsCurrentPage = page;
  else campaignsCurrentPage = page;
  renderFindList();
}

async function openClinicsFullPage(): Promise<void> {
  await openFindPage('clinic');
}
function closeClinicsFullPage(): void {
  closeFindPage();
}
function handleClinicsSearch(searchTerm: string): void {
  handleFindSearch(searchTerm);
}
function renderClinicsList(): void {
  renderFindList();
}
function goToClinicsPage(page: number): void {
  clinicsCurrentPage = page;
  renderFindList();
}

async function openDoctorsFullPage(): Promise<void> {
  await openFindPage('doctor');
}
function closeDoctorsFullPage(): void {
  closeFindPage();
}
function handleDoctorsSearch(searchTerm: string): void {
  handleFindSearch(searchTerm);
}
function renderDoctorsList(): void {
  renderFindList();
}
function goToDoctorsPage(page: number): void {
  doctorsCurrentPage = page;
  renderFindList();
}

async function openCampaignsFullPage(): Promise<void> {
  await openFindPage('campaign');
}
function closeCampaignsFullPage(): void {
  closeFindPage();
}
function handleCampaignsSearch(searchTerm: string): void {
  handleFindSearch(searchTerm);
}
function renderCampaignsList(): void {
  renderFindList();
}
function goToCampaignsPage(page: number): void {
  campaignsCurrentPage = page;
  renderFindList();
}
async function joinCampaign(campaignId: string, triggerBtn?: HTMLButtonElement | null): Promise<void> {
  const campaign = campaignsData.find((c) => c.id === campaignId);
  if (!campaign) return;
  if (campaign.status === 'ended') {
    showToast('This campaign has ended', 'error');
    return;
  }
  try {
    await withButtonSpinner(triggerBtn, async () => {
      await apiJson('/api/campaigns/join', {
        method: 'POST',
        body: JSON.stringify({ campaignId }),
      });
      if (!registeredCampaignIds.includes(campaignId)) registeredCampaignIds.push(campaignId);
      if (!registeredCampaignEntries.some((c) => c.id === campaignId)) {
        registeredCampaignEntries.unshift({ id: campaignId, date: todayISOLocal() });
      }
      await refreshBootstrap();
      if (document.getElementById('userAppointmentsPage')?.classList.contains('active')) {
        renderUserAppointmentsPage();
      }
      if (document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
      }
      if (document.getElementById('findPage')?.classList.contains('active') && findCurrentTab === 'campaign') {
        renderFindList();
      }
      showToast(`Successfully registered for ${campaign.name}!`, 'success');
      openCampaignDetailInline(campaignId);
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}
function openCampaignDetailInline(campaignId: string): void {
  const campaign = campaignsData.find((c) => c.id === campaignId);
  if (!campaign) return;
  const isJoinable = campaign.status === 'upcoming' || campaign.status === 'ongoing';
  const alreadyJoined = registeredCampaignIds.includes(campaignId);
  const statusText = campaign.status === 'upcoming' ? 'Upcoming' : campaign.status === 'ongoing' ? 'Ongoing' : 'Ended';
  const typeLabel = campaign.type === 'free' ? 'Free' : 'Discounted';
  const typeIcon = campaign.type === 'free' ? 'fa-gift' : 'fa-tag';
  const imagesHtml =
    campaign.images?.length > 0
      ? `<div class="profile-photo-grid">${campaign.images.map((img) => `<img src="${img}" class="profile-photo-thumb" alt="Campaign" onclick="event.stopPropagation(); openPhotoViewer('${img}', '${campaign.name}')">`).join('')}</div>`
      : '';
  const vaccinesHtml = campaign.vaccines.map((vaccine) => `<span class="profile-service-tag"><i class="fas fa-syringe"></i> ${vaccine}</span>`).join('');
  const detailHtml = `<div class="profile-hero" style="background: linear-gradient(135deg, var(--primary) 0%, #FF8E72 50%, var(--secondary) 100%); height: 150px;"><div class="profile-hero-pattern"></div></div><div class="profile-avatar-wrap"><div class="profile-avatar clinic-avatar" style="display: flex; align-items: center; justify-content: center; background: var(--primary-gradient); color: var(--white); font-size: 2.5rem;"><i class="fas fa-bullhorn"></i></div><div class="profile-name-section"><div class="profile-name">${campaign.name}</div><div class="profile-subtitle"><span class="campaign-status-badge ${campaign.status}"><i class="fas fa-clock"></i> ${statusText}</span><span style="margin-left: 0.5rem; display: inline-flex; align-items: center; gap: 0.3rem; font-size: 0.78rem; font-weight: 700; color: var(--primary); background: var(--primary-light); padding: 0.2rem 0.6rem; border-radius: 50px;"><i class="fas ${typeIcon}"></i> ${typeLabel}</span></div></div></div><div class="profile-actions"><button class="profile-btn-primary ${alreadyJoined ? 'sent' : ''}" onclick="joinCampaign('${campaign.id}', this)" ${!isJoinable || alreadyJoined ? 'disabled' : ''}><i class="fas fa-${alreadyJoined ? 'check' : 'calendar-check'}"></i> ${alreadyJoined ? 'Registered' : isJoinable ? 'Join Campaign' : 'Registration Closed'}</button><button class="profile-btn-secondary" onclick="window.open('tel:${campaign.phone.replace(/\s/g, '')}')"><i class="fas fa-phone"></i> Call</button></div><div class="profile-info"><div class="profile-info-row"><i class="fas fa-building"></i><span><strong>Organizer:</strong> ${campaign.organizer}</span></div><div class="profile-info-row"><i class="fas fa-map-marker-alt"></i><span>${campaign.address}</span></div><div class="profile-info-row"><i class="fas fa-phone"></i><span><strong>${campaign.phone}</strong></span></div><div class="profile-info-row"><i class="fas fa-envelope"></i><span>${campaign.email}</span></div><div class="profile-info-row"><i class="fas fa-calendar-alt"></i><span><strong>Duration:</strong> ${formatDate(campaign.startDate)} - ${formatDate(campaign.endDate)}</span></div><div class="profile-info-row"><i class="fas fa-clock"></i><span><strong>Time:</strong> ${campaign.startTime} - ${campaign.endTime}</span></div><div class="profile-info-row"><i class="fas fa-paw"></i><span><strong>Target Pets:</strong> ${campaign.targetPets}</span></div><div class="profile-info-row"><i class="fas fa-map"></i><span><strong>Location:</strong> ${campaign.upazila}, ${campaign.district}, ${campaign.division}</span></div></div>${imagesHtml ? `<div class="profile-divider"></div><div class="profile-section-title">Photos</div>` + imagesHtml : ''}<div class="profile-divider"></div><div class="profile-section-title">Vaccines Offered</div><div class="profile-services-wrap">${vaccinesHtml}</div><div class="profile-divider"></div><div class="profile-section-title">Description</div><div style="font-size: 0.88rem; color: var(--gray-600); font-weight: 500; line-height: 1.5; padding: 0 1.25rem;">${campaign.description}</div>`;

  const page = document.getElementById('clinicProfilePage');
  const body = document.getElementById('clinicProfileBody');
  const title = document.getElementById('clinicProfileTitle');
  if (!page || !body || !title) return;
  title.textContent = 'Campaign Details';
  body.innerHTML = detailHtml;
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('campaign-detail/' + campaignId);
}

function destroyClinicInlineDoctorSelect2(): void {
  const docSelect = document.getElementById('clinicInlineDoctorSelect') as HTMLSelectElement | null;
  if (!docSelect) return;
  const $docEl = $(docSelect) as any;
  if (typeof $docEl.select2 === 'function' && $docEl.hasClass('select2-hidden-accessible')) {
    $docEl.select2('destroy');
  }
}

function renderClinicProfileContent(clinicId: string): void {
  const clinic = clinicsData.find((c) => c.id === clinicId);
  if (!clinic) return;
  const body = document.getElementById('clinicProfileBody');
  const title = document.getElementById('clinicProfileTitle');
  if (!body || !title) return;
  destroyClinicInlineDoctorSelect2();
  activeClinicProfileId = clinicId;
  inlineClinicReviewRating = 0;
  title.textContent = clinic.name;
  const clinicDoctors = doctorsData.filter((d) => d.clinicId === clinicId);
  const openStatusClass = clinic.isOpen ? 'open' : 'closed';
  const openStatusText = clinic.isOpen ? 'Open Now' : 'Closed';
  const alreadyBooked = canReview('clinic', clinicId);
  const imagesHtml =
    clinic.images?.length > 0
      ? `<div class="profile-photo-grid">${clinic.images.map((img) => `<img src="${img}" class="profile-photo-thumb" alt="Clinic" onclick="event.stopPropagation(); openPhotoViewer('${img}', '${clinic.name}')">`).join('')}</div>`
      : '';
  const servicesHtml = clinic.services.map((service) => `<span class="profile-service-tag"><i class="fas fa-check"></i> ${service}</span>`).join('');
  const doctorsListHtml =
    clinicDoctors.length > 0
      ? clinicDoctors
          .map((doc) => {
            const statusText = doc.status === 'available' ? 'Available' : doc.status === 'busy' ? 'Busy' : 'Offline';
            return `<div class="profile-doctor-list-item" onclick="openDoctorProfile('${doc.id}')"><img src="${doc.avatar}" class="profile-doctor-list-avatar" alt="${doc.name}"><div class="profile-doctor-list-info"><div class="profile-doctor-list-name">${doc.name}</div><div class="profile-doctor-list-specialty">${doc.specialty}</div><div class="profile-doctor-list-meta"><span class="rating-stars">${renderRatingStars(doc.rating)}</span><span style="margin-left: 0.3rem; color: var(--gray-500);">${doc.rating}</span><span class="profile-status-badge ${doc.status}" style="margin-left: 0.5rem;"><i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${statusText}</span></div></div><div class="profile-doctor-list-arrow"><i class="fas fa-chevron-right"></i></div></div>`;
          })
          .join('')
      : `<div class="empty-state" style="padding: 2rem 1rem;"><i class="fas fa-user-md"></i><div class="empty-title">No doctors listed</div><div class="empty-desc">No doctors are currently registered at this clinic.</div></div>`;

  const clinicReviews: Array<DoctorReview & { doctorId: string; doctorName: string }> = [];
  clinicDoctors.forEach((doc) =>
    doc.reviews.forEach((rev) => clinicReviews.push({ ...rev, doctorId: doc.id, doctorName: doc.name }))
  );
  clinicReviews.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || 0) - (a.id || 0));
  const reviewsHtml =
    clinicReviews.length > 0
      ? clinicReviews
          .map((review) => {
            const actionsHtml = isMyReviewId(review.id)
              ? `<div class="review-card-actions"><button type="button" class="review-action-btn edit" onclick="event.stopPropagation(); openEditReviewForm(${review.id}, '${escHtml(review.doctorId)}')"><i class="fas fa-pen"></i> Edit</button><button type="button" class="review-action-btn delete" onclick="event.stopPropagation(); openDeleteReviewModal(${review.id})"><i class="fas fa-trash-alt"></i> Delete</button></div>`
              : '';
            return `<div class="profile-review-card"><div class="profile-review-header"><img src="${review.avatar}" class="profile-review-avatar" alt="${escHtml(review.name)}" onclick="event.stopPropagation(); openPhotoViewer('${review.avatar.replace('w=50&h=50', 'w=400&h=400')}', '${escHtml(review.name)}')" style="cursor: pointer;"><div><div class="profile-review-name">${escHtml(review.name)}</div><div class="profile-review-date">${formatDate(review.date)} · ${escHtml(review.doctorName)}</div></div><div class="profile-review-rating">${renderRatingStars(review.rating)}</div></div><div class="profile-review-text">${escHtml(review.text)}</div>${actionsHtml}</div>`;
          })
          .join('')
      : `<div class="empty-state" style="padding: 1.5rem 1rem;"><i class="far fa-comment-dots"></i><div class="empty-title">No reviews yet</div><div class="empty-desc">Be the first to share your experience.</div></div>`;

  const doctorOptionsHtml =
    clinicDoctors.length > 0
      ? `<option value=""></option>` +
        clinicDoctors.map((d) => `<option value="${escHtml(d.id)}">${escHtml(d.name)} (${escHtml(d.specialty)})</option>`).join('')
      : `<option value="">No doctors available at this clinic</option>`;

  const inlineReviewBoxHtml = `
    <div class="profile-section-title" style="margin-top:0.25rem;">Write a Review</div>
    <div id="clinicInlineReviewBox" style="margin:0 1.25rem 0.5rem; padding:1rem; border-radius:14px; border:1.5px solid var(--gray-200); background:var(--gray-50);">
      <div class="inline-form-group" style="margin-bottom:0.75rem;">
        <label class="inline-form-label" style="margin-bottom:0.35rem;">Select Doctor *</label>
        <select class="inline-form-input" id="clinicInlineDoctorSelect">${doctorOptionsHtml}</select>
      </div>
      <div class="star-rating-input" id="clinicInlineStarRating" style="justify-content:flex-start; margin-bottom:0.75rem;">
        <i class="fas fa-star" data-rating="1" onclick="setInlineClinicReviewRating(1)"></i>
        <i class="fas fa-star" data-rating="2" onclick="setInlineClinicReviewRating(2)"></i>
        <i class="fas fa-star" data-rating="3" onclick="setInlineClinicReviewRating(3)"></i>
        <i class="fas fa-star" data-rating="4" onclick="setInlineClinicReviewRating(4)"></i>
        <i class="fas fa-star" data-rating="5" onclick="setInlineClinicReviewRating(5)"></i>
      </div>
      <textarea class="review-textarea" id="clinicInlineReviewText" placeholder="Share your experience with ${escHtml(clinic.name)}..." style="min-height:92px; margin-bottom:0.75rem;"></textarea>
      <button type="button" class="review-submit-btn" id="clinicInlineReviewSubmitBtn" onclick="submitInlineClinicReview('${escHtml(clinic.id)}')" ${clinicDoctors.length === 0 ? 'disabled' : ''}><i class="fas fa-paper-plane" style="margin-right:0.5rem;"></i> Submit Review</button>
    </div>
  `;

  body.innerHTML = `<div class="profile-hero"><div class="profile-hero-pattern"></div></div><div class="profile-avatar-wrap"><img src="${clinic.logo}" class="profile-avatar clinic-avatar" alt="${clinic.name}" onclick="openPhotoViewer('${clinic.logo.replace('w=100&h=100', 'w=800&h=800')}', '${clinic.name}')" style="cursor: pointer;"><div class="profile-name-section"><div class="profile-name">${clinic.name}<span class="verified-tick"><i class="fas fa-check"></i></span></div><div class="profile-subtitle"><span class="profile-rating-badge"><i class="fas fa-star"></i> ${clinic.rating}</span><span style="margin-left: 0.5rem; color: var(--gray-500);">(${clinic.totalReviews} reviews)</span></div></div></div><div class="profile-actions"><button class="profile-btn-primary ${alreadyBooked ? 'sent' : ''}" id="clinicBookBtn" onclick="openClinicAppointmentConfirm('${clinic.id}')" ${alreadyBooked ? 'disabled' : ''}><i class="fas fa-${alreadyBooked ? 'check' : 'calendar-check'}"></i> ${alreadyBooked ? 'Appointment Sent' : 'Book Appointment'}</button><button class="profile-btn-secondary" onclick="window.open('tel:${clinic.phone.replace(/\s/g, '')}')"><i class="fas fa-phone"></i> Call</button></div><div class="profile-info"><div class="profile-info-row"><i class="fas fa-map-marker-alt"></i><span>${clinic.address}</span></div><div class="profile-info-row"><i class="fas fa-map"></i><span>${clinic.upazila}, ${clinic.district}, ${clinic.division}</span></div><div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('tel:${clinic.phone.replace(/[^0-9+]/g, '')}', '_blank')"><i class="fas fa-phone"></i><span style="color: var(--primary); text-decoration: underline;"><strong>${clinic.phone}</strong></span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div><div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('mailto:${clinic.email}', '_blank')"><i class="fas fa-envelope"></i><span style="color: var(--primary); text-decoration: underline;">${clinic.email}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div><div class="profile-info-row"><i class="fas fa-clock"></i><span class="profile-status-badge ${openStatusClass}"><i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${openStatusText}</span><span style="margin-left: 0.5rem; color: var(--gray-500);">${clinic.openHours}</span></div><div class="profile-info-row"><i class="fas fa-hashtag"></i><span>ID: <strong>${clinic.id}</strong></span></div></div>${imagesHtml ? `<div class="profile-divider"></div><div class="profile-section-title">Photos</div>` + imagesHtml : ''}<div class="profile-divider"></div><div class="profile-section-title">Services</div><div class="profile-services-wrap">${servicesHtml}</div><div class="profile-divider"></div><div class="profile-section-title">Doctors (${clinicDoctors.length})</div>${doctorsListHtml}<div class="profile-divider"></div>${inlineReviewBoxHtml}<div class="profile-divider"></div><div class="profile-section-title">Reviews (${clinicReviews.length})</div>${reviewsHtml}`;

  const inlineDocSelect = document.getElementById('clinicInlineDoctorSelect') as HTMLSelectElement | null;
  if (inlineDocSelect && clinicDoctors.length > 0) {
    const $docEl = $(inlineDocSelect) as any;
    if (typeof $docEl.select2 === 'function') {
      $docEl.select2({
        width: '100%',
        minimumResultsForSearch: 0,
        placeholder: '-- Select a Doctor --',
        dropdownParent: $('#clinicProfilePage'),
      });
    }
  }
}

function openClinicProfile(clinicId: string): void {
  const clinic = clinicsData.find((c) => c.id === clinicId);
  if (!clinic) return;
  const page = document.getElementById('clinicProfilePage');
  if (!page) return;
  const curHash = window.location.hash || '';
  if (!curHash.startsWith('#clinic-profile/')) {
    (window as any).__prevHashBeforeClinicProfile = curHash;
    (window as any).__pushedClinicProfileHash = true;
  } else {
    (window as any).__pushedClinicProfileHash = false;
  }
  renderClinicProfileContent(clinicId);
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('clinic-profile/' + clinicId);
}
function closeClinicProfile(): void {
  const page = document.getElementById('clinicProfilePage');
  const pushed = Boolean((window as any).__pushedClinicProfileHash);
  const prev = String((window as any).__prevHashBeforeClinicProfile || '');
  (window as any).__pushedClinicProfileHash = false;
  (window as any).__prevHashBeforeClinicProfile = '';
  destroyClinicInlineDoctorSelect2();
  activeClinicProfileId = null;
  if (page && page.classList.contains('active')) {
    page.classList.add('closing');
    setTimeout(() => {
      page.classList.remove('active', 'closing');
      if (!document.querySelector('.full-page-overlay.active')) {
        document.body.style.overflow = '';
      }
    }, 300);
  }
  if (window.location.hash.startsWith('#clinic-profile/') || window.location.hash.startsWith('#campaign-detail/')) {
    if (pushed && prev) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    const fallbackHash = document.getElementById('userAppointmentsPage')?.classList.contains('active')
      ? '#user-appointments'
      : document.getElementById('findPage')?.classList.contains('active')
        ? `#find/${findCurrentTab}`
        : prev;
    if (fallbackHash) {
      try {
        history.replaceState(null, '', fallbackHash);
      } catch {
        window.location.hash = fallbackHash.replace(/^#/, '');
      }
    } else {
      clearHashIf('clinic-profile');
      clearHashIf('campaign-detail');
    }
  }
}

function renderDoctorProfileContent(doctorId: string): void {
  const doctor = doctorsData.find((d) => d.id === doctorId);
  if (!doctor) return;
  const body = document.getElementById('doctorProfileBody');
  const title = document.getElementById('doctorProfileTitle');
  if (!body || !title) return;
  activeDoctorProfileId = doctorId;
  title.textContent = doctor.name;
  inlineDoctorReviewRating = 0;
  const statusText = doctor.status === 'available' ? 'Available' : doctor.status === 'busy' ? 'Busy' : 'Offline';
  const alreadyBooked = canReview('doctor', doctorId);
  const reviewsHtml =
    doctor.reviews.length > 0
      ? doctor.reviews
          .map((review) => {
            const actionsHtml = isMyReviewId(review.id)
              ? `<div class="review-card-actions"><button type="button" class="review-action-btn edit" onclick="event.stopPropagation(); openEditReviewForm(${review.id}, '${escHtml(doctor.id)}')"><i class="fas fa-pen"></i> Edit</button><button type="button" class="review-action-btn delete" onclick="event.stopPropagation(); openDeleteReviewModal(${review.id})"><i class="fas fa-trash-alt"></i> Delete</button></div>`
              : '';
            return `<div class="profile-review-card"><div class="profile-review-header"><img src="${review.avatar}" class="profile-review-avatar" alt="${escHtml(review.name)}" onclick="event.stopPropagation(); openPhotoViewer('${review.avatar.replace('w=50&h=50', 'w=400&h=400')}', '${escHtml(review.name)}')" style="cursor: pointer;"><div><div class="profile-review-name">${escHtml(review.name)}</div><div class="profile-review-date">${formatDate(review.date)}</div></div><div class="profile-review-rating">${renderRatingStars(review.rating)}</div></div><div class="profile-review-text">${escHtml(review.text)}</div>${actionsHtml}</div>`;
          })
          .join('')
      : `<div class="empty-state" style="padding: 1.5rem 1rem;"><i class="far fa-comment-dots"></i><div class="empty-title">No reviews yet</div><div class="empty-desc">Be the first to share your experience.</div></div>`;

  const inlineReviewBoxHtml = `
    <div class="profile-section-title" style="margin-top:0.25rem;">Write a Review</div>
    <div id="doctorInlineReviewBox" style="margin:0 1.25rem 0.5rem; padding:1rem; border-radius:14px; border:1.5px solid var(--gray-200); background:var(--gray-50);">
      <div class="star-rating-input" id="doctorInlineStarRating" style="justify-content:flex-start; margin-bottom:0.75rem;">
        <i class="fas fa-star" data-rating="1" onclick="setInlineDoctorReviewRating(1)"></i>
        <i class="fas fa-star" data-rating="2" onclick="setInlineDoctorReviewRating(2)"></i>
        <i class="fas fa-star" data-rating="3" onclick="setInlineDoctorReviewRating(3)"></i>
        <i class="fas fa-star" data-rating="4" onclick="setInlineDoctorReviewRating(4)"></i>
        <i class="fas fa-star" data-rating="5" onclick="setInlineDoctorReviewRating(5)"></i>
      </div>
      <textarea class="review-textarea" id="doctorInlineReviewText" placeholder="Share your experience with ${escHtml(doctor.name)}..." style="min-height:92px; margin-bottom:0.75rem;"></textarea>
      <button type="button" class="review-submit-btn" id="doctorInlineReviewSubmitBtn" onclick="submitInlineDoctorReview('${doctor.id}')"><i class="fas fa-paper-plane" style="margin-right:0.5rem;"></i> Submit Review</button>
    </div>
  `;

  body.innerHTML = `<div class="profile-hero"><div class="profile-hero-pattern"></div></div><div class="profile-avatar-wrap"><img src="${doctor.avatar}" class="profile-avatar" alt="${doctor.name}" onclick="openPhotoViewer('${doctor.avatar.replace('w=200&h=200', 'w=800&h=800')}', '${doctor.name}')" style="cursor: pointer;"><div class="profile-name-section"><div class="profile-name">${doctor.name}<span class="verified-tick"><i class="fas fa-check"></i></span></div><div class="profile-subtitle">${doctor.specialty}</div><div style="margin-top: 0.3rem; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;"><span class="rating-stars">${renderRatingStars(doctor.rating)}</span><span style="color: var(--gray-500); font-size: 0.85rem; font-weight: 600;">${doctor.rating} (${doctor.totalReviews})</span><span class="profile-status-badge ${doctor.status}"><i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${statusText}</span></div></div></div><div class="profile-actions"><button class="profile-btn-primary ${alreadyBooked ? 'sent' : ''}" id="doctorBookBtn" onclick="openDoctorAppointmentConfirm('${doctor.id}')" ${alreadyBooked ? 'disabled' : ''}><i class="fas fa-${alreadyBooked ? 'check' : 'calendar-check'}"></i> ${alreadyBooked ? 'Appointment Sent' : 'Book Appointment'}</button><button class="profile-btn-secondary" onclick="window.open('https://wa.me/${doctor.whatsapp.replace(/[^0-9]/g, '')}', '_blank')"><i class="fab fa-whatsapp"></i> WhatsApp</button></div><div class="profile-info"><div class="profile-info-row"><i class="fas fa-graduation-cap"></i><span><strong>${doctor.degree}</strong></span></div><div class="profile-info-row"><i class="fas fa-university"></i><span>${doctor.university}</span></div><div class="profile-info-row"><i class="fas fa-briefcase"></i><span><strong>${doctor.experience}</strong> experience</span></div><div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); closeDoctorProfile(); setTimeout(() => openClinicProfile('${doctor.clinicId}'), 350);"><i class="fas fa-hospital"></i><span>Consults at <strong style="color: var(--primary); text-decoration: underline;">${doctor.clinicName}</strong></span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div><div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('mailto:${doctor.email}', '_blank')"><i class="fas fa-envelope"></i><span style="color: var(--primary); text-decoration: underline;">${doctor.email}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div><div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('https://wa.me/${doctor.whatsapp.replace(/[^0-9]/g, '')}', '_blank')"><i class="fab fa-whatsapp" style="color: #25D366;"></i><span style="color: var(--primary); text-decoration: underline;">${doctor.whatsapp}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div><div class="profile-info-row" style="cursor: pointer;" onclick="event.stopPropagation(); window.open('${doctor.facebook}', '_blank')"><i class="fab fa-facebook" style="color: #1877F2;"></i><span style="color: var(--primary); text-decoration: underline;">${doctor.facebook.replace('https://facebook.com/', '@')}</span><i class="fas fa-external-link-alt" style="font-size: 0.75rem; color: var(--primary); margin-left: auto;"></i></div></div><div class="profile-divider"></div><div class="profile-section-title">About</div><div class="profile-about-text">${doctor.about}</div><div class="profile-divider"></div>${inlineReviewBoxHtml}<div class="profile-divider"></div><div class="profile-section-title">Reviews (${doctor.reviews.length})</div>${reviewsHtml}`;
}

function openDoctorProfile(doctorId: string): void {
  const doctor = doctorsData.find((d) => d.id === doctorId);
  if (!doctor) return;
  const page = document.getElementById('doctorProfilePage');
  if (!page) return;
  const curHash = window.location.hash || '';
  if (!curHash.startsWith('#doctor-profile/')) {
    (window as any).__prevHashBeforeDoctorProfile = curHash;
    (window as any).__pushedDoctorProfileHash = true;
  } else {
    (window as any).__pushedDoctorProfileHash = false;
  }
  renderDoctorProfileContent(doctorId);
  page.classList.remove('closing');
  page.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushHash('doctor-profile/' + doctorId);
}
function closeDoctorProfile(): void {
  const page = document.getElementById('doctorProfilePage');
  const pushed = Boolean((window as any).__pushedDoctorProfileHash);
  const prev = String((window as any).__prevHashBeforeDoctorProfile || '');
  (window as any).__pushedDoctorProfileHash = false;
  (window as any).__prevHashBeforeDoctorProfile = '';
  activeDoctorProfileId = null;
  if (page && page.classList.contains('active')) {
    page.classList.add('closing');
    setTimeout(() => {
      page.classList.remove('active', 'closing');
      if (!document.querySelector('.full-page-overlay.active')) {
        document.body.style.overflow = '';
      }
    }, 300);
  }
  if (window.location.hash.startsWith('#doctor-profile/')) {
    if (pushed && prev) {
      try {
        history.back();
        return;
      } catch {
        // fallback below
      }
    }
    const fallbackHash = document.getElementById('userReviewsPage')?.classList.contains('active')
      ? '#user-reviews'
      : document.getElementById('userAppointmentsPage')?.classList.contains('active')
        ? '#user-appointments'
        : document.getElementById('findPage')?.classList.contains('active')
          ? `#find/${findCurrentTab}`
          : prev;
    if (fallbackHash) {
      try {
        history.replaceState(null, '', fallbackHash);
      } catch {
        window.location.hash = fallbackHash.replace(/^#/, '');
      }
    } else {
      clearHashIf('doctor-profile');
    }
  }
}
function setInlineDoctorReviewRating(rating: number): void {
  inlineDoctorReviewRating = rating;
  document.querySelectorAll('#doctorInlineStarRating i').forEach((star, index) => {
    star.classList.toggle('active', index < rating);
  });
}
async function submitInlineDoctorReview(doctorId: string): Promise<void> {
  const txtEl = document.getElementById('doctorInlineReviewText') as HTMLTextAreaElement | null;
  const btnEl = document.getElementById('doctorInlineReviewSubmitBtn') as HTMLButtonElement | null;
  const text = (txtEl?.value || '').trim();
  if (inlineDoctorReviewRating === 0) {
    showToast('Please select a star rating', 'error');
    return;
  }
  if (!text) {
    showToast('Please write a review', 'error');
    return;
  }

  try {
    await withButtonSpinner(btnEl, async () => {
      await apiJson('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({ type: 'doctor', targetId: doctorId, rating: inlineDoctorReviewRating, text }),
      });
      inlineDoctorReviewRating = 0;
      try {
        localStorage.removeItem(CACHE_KEYS.DIRECTORY);
      } catch {
        // ignore
      }
      await Promise.all([refreshBootstrap(), ensureDirectoryLoaded(true)]);
      showToast('Review submitted successfully!', 'success');
      renderDoctorProfileContent(doctorId);
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function setInlineClinicReviewRating(rating: number): void {
  inlineClinicReviewRating = rating;
  document.querySelectorAll('#clinicInlineStarRating i').forEach((star, index) => {
    star.classList.toggle('active', index < rating);
  });
}

async function submitInlineClinicReview(clinicId: string): Promise<void> {
  const docSelectEl = document.getElementById('clinicInlineDoctorSelect') as HTMLSelectElement | null;
  const doctorId = docSelectEl ? String(($(docSelectEl) as any).val() ?? docSelectEl.value ?? '').trim() : '';
  const txtEl = document.getElementById('clinicInlineReviewText') as HTMLTextAreaElement | null;
  const btnEl = document.getElementById('clinicInlineReviewSubmitBtn') as HTMLButtonElement | null;
  const text = (txtEl?.value || '').trim();
  if (!doctorId) {
    showToast('Please select a doctor to review', 'error');
    return;
  }
  if (inlineClinicReviewRating === 0) {
    showToast('Please select a star rating', 'error');
    return;
  }
  if (!text) {
    showToast('Please write a review', 'error');
    return;
  }

  try {
    await withButtonSpinner(btnEl, async () => {
      await apiJson('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          type: 'clinic',
          targetId: clinicId,
          doctorId,
          rating: inlineClinicReviewRating,
          text,
        }),
      });
      inlineClinicReviewRating = 0;
      try {
        localStorage.removeItem(CACHE_KEYS.DIRECTORY);
      } catch {
        // ignore
      }
      await Promise.all([refreshBootstrap(), ensureDirectoryLoaded(true)]);
      showToast('Review submitted successfully!', 'success');
      renderClinicProfileContent(clinicId);
    });
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openAppointmentConfirm(type: 'clinic' | 'doctor', id: string): void {
  if (canReview(type, id)) return;
  let subtitleText = '';
  if (type === 'doctor') {
    const doctor = doctorsData.find((d) => d.id === id);
    if (!doctor) return;
    subtitleText = [doctor.name, doctor.clinicName || doctor.specialty].filter(Boolean).join(' · ');
  } else {
    const clinic = clinicsData.find((c) => c.id === id);
    if (!clinic) return;
    subtitleText = [clinic.name, clinic.district || clinic.address].filter(Boolean).join(' · ');
  }
  pendingAppointmentTarget = { type, id };
  const nameEl = document.getElementById('appointmentConfirmDoctorName');
  const textEl = document.getElementById('appointmentConfirmText');
  const btnEl = document.getElementById('appointmentConfirmSubmitBtn') as HTMLButtonElement | null;
  if (nameEl) nameEl.textContent = subtitleText;
  const phone = ownerData.phone && ownerData.phone !== 'Not provided' ? ownerData.phone.trim() : '';
  if (textEl) {
    textEl.innerHTML = phone
      ? `If you send this appointment, you may receive a call from us to your WhatsApp number: <strong>${escHtml(phone)}</strong>.`
      : `If you send this appointment, you may receive a call from us on your WhatsApp number. (Please keep your phone number updated in Settings.)`;
  }
  if (btnEl) {
    btnEl.disabled = false;
    btnEl.innerHTML = '<i class="fas fa-calendar-check" style="margin-right:0.45rem;"></i> Confirm &amp; Send';
  }
  const overlay = document.getElementById('appointmentConfirmOverlay');
  const container = document.getElementById('appointmentConfirmContainer');
  overlay?.classList.remove('closing');
  container?.classList.remove('closing');
  overlay?.classList.add('active');
}

function openDoctorAppointmentConfirm(doctorId: string): void {
  openAppointmentConfirm('doctor', doctorId);
}

function openClinicAppointmentConfirm(clinicId: string): void {
  openAppointmentConfirm('clinic', clinicId);
}

function hideAppointmentConfirmUI(): void {
  pendingAppointmentTarget = null;
  const overlay = document.getElementById('appointmentConfirmOverlay');
  const container = document.getElementById('appointmentConfirmContainer');
  if (!overlay || !container || !overlay.classList.contains('active')) return;
  overlay.classList.add('closing');
  container.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    container.classList.remove('closing');
  }, 300);
}

function closeAppointmentConfirmModal(): void {
  hideAppointmentConfirmUI();
}

async function confirmPendingAppointment(): Promise<void> {
  const target = pendingAppointmentTarget;
  if (!target) return;
  const confirmBtn = document.getElementById('appointmentConfirmSubmitBtn') as HTMLButtonElement | null;
  const bookBtn = document.getElementById(target.type === 'doctor' ? 'doctorBookBtn' : 'clinicBookBtn') as HTMLButtonElement | null;
  await withButtonSpinner(confirmBtn, async () => {
    await bookAppointment(target.type, target.id, bookBtn || undefined);
  });
  hideAppointmentConfirmUI();
}

async function confirmDoctorAppointment(): Promise<void> {
  await confirmPendingAppointment();
}

async function bookAppointment(type: 'clinic' | 'doctor', id: string, btnElement?: HTMLButtonElement | null): Promise<void> {
  currentAppointmentClinic = type === 'clinic' ? id : null;
  currentAppointmentDoctor = type === 'doctor' ? id : null;
  if (btnElement) {
    btnElement.innerHTML = '<i class="fas fa-check"></i> Appointment Sent';
    btnElement.classList.add('sent');
    btnElement.disabled = true;
  }

  try {
    const res = await apiJson<{ appointment: { type: string; id: string; targetId: string; status: string; date: string } }>('/api/appointments', {
      method: 'POST',
      body: JSON.stringify({ type, targetId: id }),
    });
    appointmentHistory.unshift({ type, id, status: res.appointment.status, date: res.appointment.date });
    const targetName =
      type === 'doctor' ? doctorsData.find((d) => d.id === id)?.name || 'the doctor' : clinicsData.find((c) => c.id === id)?.name || 'the clinic';
    showToast(`Appointment request sent to ${targetName}!`, 'success');
    await refreshBootstrap();
    if (type === 'doctor' && document.getElementById('doctorProfilePage')?.classList.contains('active')) {
      renderDoctorProfileContent(id);
    } else if (type === 'clinic' && document.getElementById('clinicProfilePage')?.classList.contains('active')) {
      renderClinicProfileContent(id);
    }
    if (document.getElementById('userAppointmentsPage')?.classList.contains('active')) {
      renderUserAppointmentsPage();
    }
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      renderSettingsPage();
    }
  } catch (err) {
    if (btnElement) {
      btnElement.disabled = false;
      btnElement.classList.remove('sent');
      btnElement.innerHTML = '<i class="fas fa-calendar-check"></i> Book Appointment';
    }
    showToast((err as Error).message, 'error');
  } finally {
    currentAppointmentClinic = null;
    currentAppointmentDoctor = null;
  }
}

function closeAppointmentSuccess(): void {
  const page = document.getElementById('appointmentSuccessPage');
  if (!page) return;
  page.classList.add('closing');
  setTimeout(() => {
    page.classList.remove('active', 'closing');
    document.body.style.overflow = '';
  }, 300);
  clearHashIf('appointment-success');
}
function canReview(type: 'clinic' | 'doctor', id: string): boolean {
  return appointmentHistory.some((a) => a.type === type && a.id === id && a.status === 'accepted');
}
function destroyReviewDoctorSelect2(): void {
  const docSelect = document.getElementById('reviewDoctorSelect') as HTMLSelectElement | null;
  if (!docSelect) return;
  const $docEl = $(docSelect) as any;
  if (typeof $docEl.select2 === 'function' && $docEl.hasClass('select2-hidden-accessible')) {
    $docEl.select2('destroy');
  }
}
function openReviewForm(type: 'clinic' | 'doctor', id: string): void {
  editingReviewId = null;
  reviewTargetType = type;
  reviewTargetId = id;
  reviewRating = 0;
  const targetName = type === 'doctor' ? doctorsData.find((d) => d.id === id)?.name || 'Doctor' : clinicsData.find((c) => c.id === id)?.name || 'Clinic';
  const titleEl = document.getElementById('reviewFormTitle');
  const submitEl = document.getElementById('reviewSubmitBtn');
  const nameEl = document.getElementById('reviewTargetName');
  const txtEl = document.getElementById('reviewTextInput') as HTMLTextAreaElement | null;
  const docWrap = document.getElementById('reviewDoctorSelectWrap');
  const docSelect = document.getElementById('reviewDoctorSelect') as HTMLSelectElement | null;
  if (titleEl) titleEl.textContent = 'Write a Review';
  if (submitEl) submitEl.innerHTML = '<i class="fas fa-paper-plane" style="margin-right: 0.5rem;"></i> Submit Review';
  if (nameEl) nameEl.textContent = targetName;
  if (txtEl) txtEl.value = '';
  destroyReviewDoctorSelect2();
  if (docWrap && docSelect) {
    if (type === 'clinic') {
      const clinicDoctors = doctorsData.filter((d) => d.clinicId === id);
      if (clinicDoctors.length > 0) {
        docSelect.innerHTML =
          `<option value=""></option>` +
          clinicDoctors.map((d) => `<option value="${escHtml(d.id)}">${escHtml(d.name)} (${escHtml(d.specialty)})</option>`).join('');
      } else {
        docSelect.innerHTML = `<option value="">No doctors available at this clinic</option>`;
      }
      docWrap.style.display = 'block';
      const $docEl = $(docSelect) as any;
      if (typeof $docEl.select2 === 'function') {
        $docEl.select2({
          width: '100%',
          minimumResultsForSearch: 0,
          placeholder: '-- Select a Doctor --',
          dropdownParent: $('#reviewFormContainer'),
        });
      }
    } else {
      docSelect.innerHTML = '';
      docWrap.style.display = 'none';
    }
  }
  updateStarDisplay(0);
  document.getElementById('reviewFormOverlay')?.classList.add('active');
}
function openEditReviewForm(reviewId: number, doctorId: string): void {
  const myRev = myReviewsData.find((r) => r.id === reviewId);
  const doc = doctorsData.find((d) => d.id === doctorId);
  const docRev = doc?.reviews.find((r) => r.id === reviewId);
  const currentRating = myRev?.rating ?? docRev?.rating ?? 5;
  const currentText = myRev?.text ?? docRev?.text ?? '';
  const targetName = doc?.name || myRev?.doctorName || 'Doctor Review';

  editingReviewId = reviewId;
  reviewTargetType = 'doctor';
  reviewTargetId = doctorId;
  reviewRating = currentRating;

  const titleEl = document.getElementById('reviewFormTitle');
  const submitEl = document.getElementById('reviewSubmitBtn');
  const nameEl = document.getElementById('reviewTargetName');
  const txtEl = document.getElementById('reviewTextInput') as HTMLTextAreaElement | null;
  const docWrap = document.getElementById('reviewDoctorSelectWrap');
  const docSelect = document.getElementById('reviewDoctorSelect') as HTMLSelectElement | null;

  if (titleEl) titleEl.textContent = 'Edit Review';
  if (submitEl) submitEl.innerHTML = '<i class="fas fa-save" style="margin-right: 0.5rem;"></i> Save Changes';
  if (nameEl) nameEl.textContent = targetName;
  if (txtEl) txtEl.value = currentText;
  destroyReviewDoctorSelect2();
  if (docWrap) docWrap.style.display = 'none';
  if (docSelect) docSelect.innerHTML = '';
  updateStarDisplay(currentRating);
  document.getElementById('reviewFormOverlay')?.classList.add('active');
}
function openDeleteReviewModal(reviewId: number): void {
  pendingDeleteReviewId = reviewId;
  const overlay = document.getElementById('deleteReviewOverlay');
  const container = document.getElementById('deleteReviewContainer');
  const confirmBtn = document.getElementById('reviewDeleteConfirmBtn') as HTMLButtonElement | null;
  if (confirmBtn) {
    confirmBtn.disabled = false;
    confirmBtn.innerHTML = '<i class="fas fa-trash-alt" style="margin-right:0.4rem;"></i> Delete';
  }
  overlay?.classList.remove('closing');
  container?.classList.remove('closing');
  overlay?.classList.add('active');
}
function hideDeleteReviewUI(): void {
  pendingDeleteReviewId = null;
  const overlay = document.getElementById('deleteReviewOverlay');
  const container = document.getElementById('deleteReviewContainer');
  if (!overlay || !container || !overlay.classList.contains('active')) return;
  overlay.classList.add('closing');
  container.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    container.classList.remove('closing');
  }, 300);
}
function closeDeleteReviewModal(): void {
  hideDeleteReviewUI();
}
async function confirmDeleteReview(): Promise<void> {
  const reviewId = pendingDeleteReviewId;
  if (!reviewId) return;
  const confirmBtn = document.getElementById('reviewDeleteConfirmBtn') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(confirmBtn, async () => {
      await apiJson(`/api/reviews/${encodeURIComponent(String(reviewId))}`, { method: 'DELETE' });
      try {
        localStorage.removeItem(CACHE_KEYS.DIRECTORY);
      } catch {
        // ignore
      }
      await Promise.all([refreshBootstrap(), ensureDirectoryLoaded(true)]);
      if (document.getElementById('doctorProfilePage')?.classList.contains('active') && activeDoctorProfileId) {
        renderDoctorProfileContent(activeDoctorProfileId);
      }
      if (document.getElementById('clinicProfilePage')?.classList.contains('active') && activeClinicProfileId) {
        renderClinicProfileContent(activeClinicProfileId);
      }
      if (document.getElementById('userReviewsPage')?.classList.contains('active')) {
        renderUserReviewsPage();
      }
      if (document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
      }
    });
    hideDeleteReviewUI();
    showToast('Review deleted successfully!', 'success');
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}
function closeReviewForm(): void {
  const overlay = document.getElementById('reviewFormOverlay');
  const container = document.getElementById('reviewFormContainer');
  if (!overlay || !container) return;
  overlay.classList.add('closing');
  container.classList.add('closing');
  setTimeout(() => {
    overlay.classList.remove('active', 'closing');
    container.classList.remove('closing');
    editingReviewId = null;
    reviewTargetType = null;
    reviewTargetId = null;
    reviewRating = 0;
    destroyReviewDoctorSelect2();
    const docWrap = document.getElementById('reviewDoctorSelectWrap');
    const docSelect = document.getElementById('reviewDoctorSelect') as HTMLSelectElement | null;
    if (docWrap) docWrap.style.display = 'none';
    if (docSelect) docSelect.innerHTML = '';
  }, 300);
}
function setReviewRating(rating: number): void {
  reviewRating = rating;
  updateStarDisplay(rating);
}
function updateStarDisplay(rating: number): void {
  document.querySelectorAll('#starRatingInput i').forEach((star, index) => {
    star.classList.toggle('active', index < rating);
  });
}
async function submitReview(): Promise<void> {
  const text = ((document.getElementById('reviewTextInput') as HTMLTextAreaElement | null)?.value || '').trim();
  const isEdit = typeof editingReviewId === 'number' && editingReviewId > 0;
  const docSelectEl = document.getElementById('reviewDoctorSelect') as HTMLSelectElement | null;
  const doctorId =
    !isEdit && reviewTargetType === 'clinic' && docSelectEl
      ? String(($(docSelectEl) as any).val() ?? docSelectEl.value ?? '').trim()
      : '';
  if (!isEdit && reviewTargetType === 'clinic' && !doctorId) {
    showToast('Please select a doctor to review', 'error');
    return;
  }
  if (reviewRating === 0) {
    showToast('Please select a star rating', 'error');
    return;
  }
  if (!text) {
    showToast('Please write a review', 'error');
    return;
  }
  if (!isEdit && (!reviewTargetType || !reviewTargetId)) return;

  const tType = reviewTargetType;
  const tId = reviewTargetId;
  const editId = editingReviewId;
  const submitBtn = document.getElementById('reviewSubmitBtn') as HTMLButtonElement | null;
  try {
    await withButtonSpinner(submitBtn, async () => {
      if (isEdit && editId) {
        await apiJson(`/api/reviews/${encodeURIComponent(String(editId))}`, {
          method: 'PUT',
          body: JSON.stringify({ rating: reviewRating, text }),
        });
      } else {
        await apiJson('/api/reviews', {
          method: 'POST',
          body: JSON.stringify({
            type: tType,
            targetId: tId,
            doctorId: tType === 'clinic' ? doctorId : undefined,
            rating: reviewRating,
            text,
          }),
        });
      }
      try {
        localStorage.removeItem(CACHE_KEYS.DIRECTORY);
      } catch {
        // ignore
      }
      await Promise.all([refreshBootstrap(), ensureDirectoryLoaded(true)]);
    });
    showToast(isEdit ? 'Review updated successfully!' : 'Review submitted successfully!', 'success');
    closeReviewForm();
    if (document.getElementById('doctorProfilePage')?.classList.contains('active') && activeDoctorProfileId) {
      renderDoctorProfileContent(activeDoctorProfileId);
    }
    if (document.getElementById('clinicProfilePage')?.classList.contains('active') && activeClinicProfileId) {
      renderClinicProfileContent(activeClinicProfileId);
    }
    if (document.getElementById('userReviewsPage')?.classList.contains('active')) {
      renderUserReviewsPage();
    }
    if (document.getElementById('settingsPage')?.classList.contains('active')) {
      renderSettingsPage();
    }
  } catch (err) {
    showToast((err as Error).message, 'error');
  }
}

function openReminderVaccineDetail(historyItem: VaccineHistoryItem): void {
  const fresh = vaccineHistory.find((h) => h.id === historyItem.id) || historyItem;
  if (isHistoryRecordExpired(fresh) && fresh.petId && fresh.vaccineId) {
    openManufacturerStepForPet(fresh.petId, fresh.vaccineId);
    return;
  }
  openVaccineFullDetailView(fresh);
}

// ==================== HASH RESTORE & SYNC ====================
async function restoreFromHash(): Promise<void> {
  const { route, parts } = parseHash();
  if (!route) return;
  if (route === 'admin') {
    if (adminState.authenticated) {
      openAdminPanel(false);
    } else if (getStoredAdminToken() && !isAdminExplicitlyLoggedOut()) {
      const ok = await refreshAdminConsole();
      if (ok) openAdminPanel(false);
      else openAuthPage('admin-login', false);
    } else {
      openAuthPage('admin-login', false);
    }
    return;
  }
  if (route === 'doctor') {
    if (doctorState.authenticated) {
      openDoctorPanel(false);
    } else if (getStoredDoctorToken() && !isDoctorExplicitlyLoggedOut()) {
      const ok = await refreshDoctorWorkspace();
      if (ok) openDoctorPanel(false);
      else openAuthPage('doctor-login', false);
    } else {
      openAuthPage('doctor-login', false);
    }
    return;
  }
  if (route === 'create-account' || route === 'login' || route === 'doctor-login' || route === 'clinic-login' || route === 'admin-login') {
    if (document.getElementById('authPage')?.classList.contains('active')) {
      renderAuthPage(routeToAuthMode(route), false);
    }
    return;
  }
  if (['find', 'clinics-list', 'doctors-list', 'campaigns-list', 'clinic-profile', 'doctor-profile', 'campaign-detail'].includes(route)) {
    await ensureDirectoryLoaded();
  }
  switch (route) {
    case 'settings':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) openSettingsPage();
      break;
    case 'pets-list':
      if (!document.getElementById('petsListPage')?.classList.contains('active')) openPetsListPage();
      break;
    case 'pet-detail':
      if (parts[0] && petsData.find((p) => p.id === parts[0]) && !document.getElementById('petDetailPage')?.classList.contains('active')) {
        openPetDetailPage(parts[0]);
      }
      break;
    case 'pet-history':
      if (parts[0] && petsData.find((p) => p.id === parts[0])) {
        if (!document.getElementById('petDetailPage')?.classList.contains('active')) {
          openPetDetailPage(parts[0]);
        }
        if (!document.getElementById('petHistoryModalPage')?.classList.contains('active')) {
          openPetHistoryModal(parts[0]);
        }
      }
      break;
    case 'pet-ineligible':
      if (parts[0] && petsData.find((p) => p.id === parts[0])) {
        if (!document.getElementById('petDetailPage')?.classList.contains('active')) {
          openPetDetailPage(parts[0]);
        }
        if (!document.getElementById('petIneligibleModalPage')?.classList.contains('active')) {
          openPetIneligibleModal(parts[0]);
        }
      }
      break;
    case 'pet-form':
      if (!document.getElementById('petFormPage')?.classList.contains('active')) openPetForm(parts[0] || null);
      break;
    case 'owner-form':
      if (!document.getElementById('ownerFormPage')?.classList.contains('active')) openOwnerProfileForm();
      break;
    case 'find': {
      const targetTab = parts[0] === 'clinic' || parts[0] === 'campaign' ? parts[0] : 'doctor';
      if (!document.getElementById('findPage')?.classList.contains('active')) {
        await openFindPage(targetTab, false);
      } else if (findCurrentTab !== targetTab) {
        await switchFindTab(targetTab, false);
      }
      break;
    }
    case 'clinics-list':
      if (!document.getElementById('findPage')?.classList.contains('active')) await openFindPage('clinic', false);
      else if (findCurrentTab !== 'clinic') await switchFindTab('clinic', false);
      break;
    case 'clinic-profile':
      if (parts[0] && clinicsData.find((c) => c.id === parts[0]) && !document.getElementById('clinicProfilePage')?.classList.contains('active')) {
        openClinicProfile(parts[0]);
      }
      break;
    case 'campaign-detail':
      if (parts[0] && campaignsData.find((c) => c.id === parts[0]) && !document.getElementById('clinicProfilePage')?.classList.contains('active')) {
        openCampaignDetailInline(parts[0]);
      }
      break;
    case 'doctors-list':
      if (!document.getElementById('findPage')?.classList.contains('active')) await openFindPage('doctor', false);
      else if (findCurrentTab !== 'doctor') await switchFindTab('doctor', false);
      break;
    case 'doctor-profile':
      if (parts[0] && doctorsData.find((d) => d.id === parts[0]) && !document.getElementById('doctorProfilePage')?.classList.contains('active')) {
        openDoctorProfile(parts[0]);
      }
      break;
    case 'campaigns-list':
      if (!document.getElementById('findPage')?.classList.contains('active')) await openFindPage('campaign', false);
      else if (findCurrentTab !== 'campaign') await switchFindTab('campaign', false);
      break;
    case 'history-detail': {
      const item = parts[0] ? vaccineHistory.find((h) => h.id === parts[0]) : null;
      if (item && !document.getElementById('historyFullPage')?.classList.contains('active')) openVaccineFullDetailView(item);
      break;
    }
    case 'logout':
      if (!document.getElementById('logoutOverlay')?.classList.contains('active')) {
        document.getElementById('logoutOverlay')?.classList.add('active');
        document.body.style.overflow = 'hidden';
      }
      break;
    case 'change-password':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
        document.getElementById('settingsPage')?.classList.add('active');
      }
      if (!document.getElementById('changePasswordOverlay')?.classList.contains('active')) {
        openChangePasswordModal();
      }
      break;
    case 'notifications':
      if (!document.getElementById('notificationsPage')?.classList.contains('active')) {
        openNotificationsModal();
      }
      break;
    case 'user-reviews':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
        document.getElementById('settingsPage')?.classList.add('active');
      }
      if (!document.getElementById('userReviewsPage')?.classList.contains('active')) {
        openUserReviewsPage();
      }
      break;
    case 'user-appointments':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
        document.getElementById('settingsPage')?.classList.add('active');
      }
      if (!document.getElementById('userAppointmentsPage')?.classList.contains('active')) {
        openUserAppointmentsPage();
      }
      break;
    case 'manage-pets':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
        document.getElementById('settingsPage')?.classList.add('active');
      }
      if (!document.getElementById('managePetsPage')?.classList.contains('active')) {
        openManagePetsPage();
      }
      break;
    case 'about-us':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
        document.getElementById('settingsPage')?.classList.add('active');
      }
      if (!document.getElementById('aboutUsPage')?.classList.contains('active')) {
        openAboutUsPage();
      }
      break;
    case 'privacy-policy':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
        document.getElementById('settingsPage')?.classList.add('active');
      }
      if (!document.getElementById('privacyPolicyPage')?.classList.contains('active')) {
        openPrivacyPolicyPage();
      }
      break;
    case 'terms':
      if (!document.getElementById('settingsPage')?.classList.contains('active')) {
        renderSettingsPage();
        document.getElementById('settingsPage')?.classList.add('active');
      }
      if (!document.getElementById('termsPage')?.classList.contains('active')) {
        openTermsPage();
      }
      break;
    case 'help-support':
      if (!document.getElementById('helpSupportPage')?.classList.contains('active')) {
        openHelpSupportPage();
      }
      break;
  }
}

function syncOverlaysWithHash(): void {
  const { route } = parseHash();
  if (document.getElementById('adminPanelPage')?.classList.contains('active')) {
    if (route !== 'admin') {
      closeAdminPanel();
    }
    return;
  }
  if (document.getElementById('doctorPanelPage')?.classList.contains('active')) {
    if (route !== 'doctor') {
      closeDoctorPanel();
    }
    return;
  }
  if (document.getElementById('authPage')?.classList.contains('active')) {
    renderAuthPage(routeToAuthMode(route), false);
    return;
  }
  if (route !== 'notifications' && document.getElementById('notificationsPage')?.classList.contains('active')) {
    hideNotificationsUI();
  }
  if (route !== 'change-password' && document.getElementById('changePasswordOverlay')?.classList.contains('active')) {
    hideChangePasswordUI();
  }
  if (
    route !== 'user-reviews' &&
    route !== 'doctor-profile' &&
    route !== 'delete-modal' &&
    route !== 'photo-viewer' &&
    document.getElementById('userReviewsPage')?.classList.contains('active')
  ) {
    closeUserReviewsPage();
  }
  if (
    route !== 'user-appointments' &&
    route !== 'doctor-profile' &&
    route !== 'clinic-profile' &&
    route !== 'campaign-detail' &&
    route !== 'photo-viewer' &&
    document.getElementById('userAppointmentsPage')?.classList.contains('active')
  ) {
    closeUserAppointmentsPage();
  }
  if (
    route !== 'manage-pets' &&
    route !== 'delete-modal' &&
    route !== 'photo-viewer' &&
    document.getElementById('managePetsPage')?.classList.contains('active')
  ) {
    closeManagePetsPage();
  }
  if (route !== 'about-us' && document.getElementById('aboutUsPage')?.classList.contains('active')) {
    closeAboutUsPage();
  }
  if (route !== 'privacy-policy' && document.getElementById('privacyPolicyPage')?.classList.contains('active')) {
    closePrivacyPolicyPage();
  }
  if (route !== 'terms' && document.getElementById('termsPage')?.classList.contains('active')) {
    closeTermsPage();
  }
  if (route !== 'help-support' && document.getElementById('helpSupportPage')?.classList.contains('active')) {
    closeHelpSupportPage();
  }
  if (
    route !== 'settings' &&
    route !== 'logout' &&
    route !== 'delete-modal' &&
    route !== 'change-password' &&
    route !== 'photo-viewer' &&
    route !== 'owner-form' &&
    route !== 'user-reviews' &&
    route !== 'user-appointments' &&
    route !== 'manage-pets' &&
    route !== 'about-us' &&
    route !== 'privacy-policy' &&
    route !== 'terms' &&
    route !== 'help-support' &&
    route !== 'pet-detail' &&
    route !== 'pet-history' &&
    route !== 'pet-ineligible' &&
    route !== 'doctor-profile' &&
    route !== 'clinic-profile' &&
    document.getElementById('settingsPage')?.classList.contains('active')
  ) {
    closeSettingsPage();
  }
  if (route !== 'pets-list' && document.getElementById('petsListPage')?.classList.contains('active')) closePetsListPage();
  if (
    route !== 'pet-history' &&
    route !== 'history-detail' &&
    route !== 'administer' &&
    route !== 'delete-modal' &&
    route !== 'photo-viewer' &&
    document.getElementById('petHistoryModalPage')?.classList.contains('active')
  ) {
    closePetHistoryModal();
  }
  if (
    route !== 'pet-ineligible' &&
    route !== 'check-vaccine' &&
    route !== 'administer' &&
    route !== 'photo-viewer' &&
    document.getElementById('petIneligibleModalPage')?.classList.contains('active')
  ) {
    closePetIneligibleModal();
  }
  if (
    route !== 'pet-detail' &&
    route !== 'pet-history' &&
    route !== 'pet-ineligible' &&
    route !== 'check-vaccine' &&
    route !== 'history-detail' &&
    route !== 'administer' &&
    route !== 'delete-modal' &&
    route !== 'photo-viewer' &&
    document.getElementById('petDetailPage')?.classList.contains('active')
  ) {
    closePetDetailPage();
  }
  if (route !== 'pet-form' && document.getElementById('petFormPage')?.classList.contains('active')) closePetFormPage();
  if (route !== 'owner-form' && document.getElementById('ownerFormPage')?.classList.contains('active')) closeOwnerFormPage();
  if (
    route !== 'find' &&
    route !== 'clinics-list' &&
    route !== 'doctors-list' &&
    route !== 'campaigns-list' &&
    route !== 'clinic-profile' &&
    route !== 'doctor-profile' &&
    route !== 'campaign-detail' &&
    route !== 'delete-modal' &&
    route !== 'photo-viewer' &&
    document.getElementById('findPage')?.classList.contains('active')
  ) {
    closeFindPage();
  }
  if (
    route !== 'clinic-profile' &&
    route !== 'campaign-detail' &&
    route !== 'delete-modal' &&
    route !== 'photo-viewer' &&
    document.getElementById('clinicProfilePage')?.classList.contains('active')
  ) {
    closeClinicProfile();
  }
  if (
    route !== 'doctor-profile' &&
    route !== 'delete-modal' &&
    route !== 'photo-viewer' &&
    document.getElementById('doctorProfilePage')?.classList.contains('active')
  ) {
    closeDoctorProfile();
  }
  if (route !== 'check-vaccine' && route !== 'administer' && document.getElementById('checkVaccineFullPage')?.classList.contains('active')) closeCheckVaccineFullPage();
  if (route !== 'history-detail' && route !== 'administer' && route !== 'delete-modal' && document.getElementById('historyFullPage')?.classList.contains('active')) closeHistoryFullPage();
  if (route !== 'administer' && document.getElementById('administerVaccinePage')?.classList.contains('active')) closeAdministerVaccinePage();
  if (route !== 'appointment-success' && document.getElementById('appointmentSuccessPage')?.classList.contains('active')) closeAppointmentSuccess();
  if (route !== 'qr-vet-preview' && document.getElementById('qrVetPreviewPage')?.classList.contains('active')) closeQrVetPreview();
  if (route !== 'review-form' && document.getElementById('reviewFormOverlay')?.classList.contains('active')) closeReviewForm();
  if (route !== 'photo-viewer' && document.getElementById('photoViewerOverlay')?.classList.contains('active')) closePhotoViewer();
}

// ==================== EXPOSE HANDLERS FOR INLINE DOM EVENTS ====================
Object.assign(window, {
  openSidebar,
  closeSidebar,
  closeAllOverlays,
  openPhotoViewer,
  closePhotoViewer,
  openLogoutModal,
  closeLogoutModal,
  confirmLogout,
  openDeleteModal,
  closeDeleteModal,
  confirmDeleteAction,
  closeDeleteSuccessPage,
  openOwnerProfileForm,
  closeOwnerFormPage,
  handleOwnerAvatarUpload,
  resetOwnerAvatarToDefault,
  saveOwnerProfile,
  openOwnerDeleteModal,
  openPetsListPage,
  closePetsListPage,
  goToPetsListPage,
  openPetDetailPage,
  openPetFromManagePets,
  closePetDetailPage,
  openPetHistoryModal,
  closePetHistoryModal,
  openPetIneligibleModal,
  closePetIneligibleModal,
  switchPetDetailHistoryTab,
  editPetFromDetail,
  openAddPetForm,
  openPetForm,
  closePetFormPage,
  savePetForm,
  selectPetGender,
  handlePetAvatarUpload,
  resetPetAvatarToDefault,
  openPetDeleteModal,
  openAdministerVaccine,
  closeAdministerVaccinePage,
  enableAdminEditMode,
  cancelAdminEditMode,
  openDoseDeleteModal,
  openVaccineHistoryDeleteModal,
  deleteActiveVaccineHistory,
  saveAdministration,
  openManufacturerStepForPet,
  handleCheckVaccineFullBack,
  closeCheckVaccineFullPage,
  goToCheckFullStep,
  openManufacturerDetailView,
  openPetCardDownloadFromDetail,
  closeHistoryFullPage,
  handleHistoryFullBack,
  goToHistoryFullStep,
  openHistoryFullDownloadConfirm,
  confirmHistoryFullDownload,
  openQrShareSection,
  openQrShareFromDetail,
  copyQrShareLink,
  nativeShareQrLink,
  regenerateQrShare,
  revokeQrShare,
  openQrVetPreview,
  closeQrVetPreview,
  openEditVaccineEntry,
  openVaccineFullDetailView,
  downloadIndividualVaccineCard,
  openFindPage,
  closeFindPage,
  switchFindTab,
  handleFindSearch,
  goToFindPage,
  openClinicsFullPage,
  closeClinicsFullPage,
  handleClinicsSearch,
  goToClinicsPage,
  openDoctorsFullPage,
  closeDoctorsFullPage,
  handleDoctorsSearch,
  goToDoctorsPage,
  openCampaignsFullPage,
  closeCampaignsFullPage,
  handleCampaignsSearch,
  goToCampaignsPage,
  joinCampaign,
  openCampaignDetailInline,
  openClinicProfile,
  closeClinicProfile,
  openDoctorProfile,
  closeDoctorProfile,
  openAppointmentConfirm,
  openDoctorAppointmentConfirm,
  openClinicAppointmentConfirm,
  closeAppointmentConfirmModal,
  confirmPendingAppointment,
  confirmDoctorAppointment,
  bookAppointment,
  closeAppointmentSuccess,
  openReviewForm,
  openEditReviewForm,
  openDeleteReviewModal,
  closeDeleteReviewModal,
  confirmDeleteReview,
  closeReviewForm,
  setReviewRating,
  submitReview,
  setInlineDoctorReviewRating,
  submitInlineDoctorReview,
  setInlineClinicReviewRating,
  submitInlineClinicReview,
  openReminderVaccineDetail,
  openNotificationsModal,
  closeNotificationsModal,
  openNotificationDetail,
  openSettingsPage,
  closeSettingsPage,
  openUserReviewsPage,
  closeUserReviewsPage,
  openUserAppointmentsPage,
  closeUserAppointmentsPage,
  openManagePetsPage,
  closeManagePetsPage,
  openAboutUsPage,
  closeAboutUsPage,
  openPrivacyPolicyPage,
  closePrivacyPolicyPage,
  openTermsPage,
  closeTermsPage,
  openHelpSupportPage,
  closeHelpSupportPage,
  submitSupportTicket,
  openChangePasswordModal,
  closeChangePasswordModal,
  submitChangePassword,
  renderAuthPage,
  switchAuthPortal,
  fillDevAdminCredentials,
  submitAdminLogin,
  refreshAdminConsole,
  adminLogout,
  adminSwitchTab,
  adminSelectVaccine,
  adminSetVacSpeciesFilter,
  adminSwitchDirTab,
  adminSetVacSearch,
  adminClearVacSearch,
  adminSetUserSearch,
  adminClearUserSearch,
  adminSetUserStatusFilter,
  adminSetDirSearch,
  adminClearDirSearch,
  adminToggleDirectoryStatus,
  openAdminClinicProfile,
  openAdminDoctorProfile,
  openAdminCampaignProfile,
  closeAdminModal,
  openAdminVaccineModal,
  onAdminVacSpeciesAllToggle,
  onAdminVacSpeciesItemToggle,
  openAdminBrandDetailModal,
  openAdminVaccineDetailModal,
  onAdminVacTotalDosesChange,
  onAdminDoseIntervalInput,
  setAdminDoseIntervalPreset,
  saveAdminVaccine,
  confirmDeleteAdminVaccine,
  executeDeleteAdminVaccine,
  openAdminMfgModal,
  handleAdminMfgLogoUpload,
  clearAdminMfgLogo,
  handleAdminMfgPhotoUpload,
  clearAdminMfgPhoto,
  saveAdminMfg,
  confirmDeleteAdminMfg,
  executeDeleteAdminMfg,
  openAdminUserDetail,
  openAdminUserCreateModal,
  saveNewAdminUser,
  openAdminUserEditModal,
  saveEditedAdminUser,
  adminToggleUserStatus,
  confirmDeleteAdminUser,
  executeDeleteAdminUser,
  openAdminClinicModal,
  saveAdminClinic,
  confirmDeleteAdminClinic,
  executeDeleteAdminClinic,
  openAdminDoctorModal,
  saveAdminDoctor,
  confirmDeleteAdminDoctor,
  executeDeleteAdminDoctor,
  openAdminCampaignModal,
  saveAdminCampaign,
  confirmDeleteAdminCampaign,
  executeDeleteAdminCampaign,
  adminChangeAppointmentStatus,
  openAdminSidebar,
  closeAdminSidebar,
  openAdminSettingModal,
  handleAdminAppLogoUpload,
  clearAdminAppLogo,
  adminAddAboutFeatureRow,
  adminRemoveAboutFeatureRow,
  adminAddSectionRow,
  adminRemoveSectionRow,
  saveAdminSiteSettingsSection,
  saveAdminProfileSettings,
  saveAdminPasswordSettings,
  openAdminLogoutModal,
  closeAdminLogoutModal,
  confirmAdminLogoutModal,
  adminChangeSupportTicketStatus,
  submitLogin,
  submitGoogleLogin,
  submitRegister,
  switchDoctorAuthSubMode,
  fillDevDoctorCredentials,
  submitDoctorLogin,
  submitDoctorRegister,
  openDoctorSidebar,
  closeDoctorSidebar,
  refreshDoctorWorkspace,
  doctorLogout,
  openDoctorLogoutModal,
  closeDoctorLogoutModal,
  confirmDoctorLogoutModal,
  doctorSwitchTab,
  doctorSetAvailabilityStatus,
  doctorSetAptFilter,
  doctorSetAptSearch,
  doctorClearAptSearch,
  doctorChangeAppointmentStatus,
  openDoctorAppointmentDetailModal,
  openDoctorPetVaccinesModal,
  openDoctorVaccineDoseViewModal,
  onDoctorDoseViewBrandChange,
  openDoctorConfirmAdministrationModal,
  saveDoctorConfirmAdministration,
  toggleDoctorUnstartedVaccines,
  submitDoctorVerifyLookup,
  closeDoctorModal,
  openDoctorEditProfileModal,
  handleDoctorAvatarUpload,
  saveDoctorProfileSettings,
  openDoctorChangePasswordModal,
  saveDoctorPasswordSettings,
  togglePasswordVisibility,
  showToast,
});

// ==================== ASYNCHRONOUS BOOTSTRAP & IDLE PREFETCH ====================
async function bootApp(): Promise<void> {
  injectAddonControlStyles();
  const initialRoute = parseHash().route;
  const initialAuthMode = routeToAuthMode(initialRoute);

  rawApiJson<any>('/api/site-settings')
    .then((r) => {
      if (r?.data?.siteSettings) {
        applySiteSettings(r.data.siteSettings);
        if (document.getElementById('authPage')?.classList.contains('active')) {
          renderAuthPage(currentAuthMode, false);
        }
      }
    })
    .catch(() => {});

  // Check if an active Admin Console session exists or #admin was requested
  if ((initialRoute === 'admin' || getStoredAdminToken()) && !isAdminExplicitlyLoggedOut()) {
    const adminOk = await refreshAdminConsole();
    if (adminOk) {
      openAdminPanel(initialRoute !== 'admin');
      return;
    }
  } else {
    adminApiJson<any>('/api/admin/bootstrap')
      .then((d) => {
        if (d?.devAdminHint) cachedDevAdminHint = d.devAdminHint;
        if (d?.siteSettings) applySiteSettings(d.siteSettings);
      })
      .catch(() => {});
  }

  // Check if an active Doctor Workspace session exists or #doctor was requested
  if ((initialRoute === 'doctor' || getStoredDoctorToken()) && !isDoctorExplicitlyLoggedOut()) {
    const docOk = await refreshDoctorWorkspace();
    if (docOk) {
      openDoctorPanel(initialRoute !== 'doctor');
      return;
    }
  } else {
    doctorApiJson<any>('/api/doctor/bootstrap')
      .then((d) => {
        if (d?.devDoctorHint) cachedDevDoctorHint = d.devDoctorHint;
        if (Array.isArray(d?.clinics)) cachedDoctorAuthClinics = d.clinics;
        if (d?.siteSettings) applySiteSettings(d.siteSettings);
      })
      .catch(() => {});
  }

  await firebaseAuth.authStateReady();

  if (isExplicitlyLoggedOut()) {
    resetClientUserState();
    openAuthPage(initialAuthMode, !['login', 'create-account', 'doctor-login', 'clinic-login', 'admin-login'].includes(initialRoute || ''));
    return;
  }

  // Keep auth shell visible silently until server or Firebase confirms session
  const storedToken = getStoredSessionToken();
  const cachedBootstrap = storedToken ? loadBootstrapFromClientCache() : null;
  if (cachedBootstrap && cachedBootstrap.authenticated !== false) {
    applyBootstrapPayload(cachedBootstrap);
  } else {
    openAuthPage(initialAuthMode, false);
  }

  const cachedDir = loadDirectoryFromClientCache();
  if (cachedDir) {
    if (Array.isArray(cachedDir.clinics)) clinicsData = cachedDir.clinics;
    if (Array.isArray(cachedDir.doctors)) doctorsData = cachedDir.doctors;
    if (Array.isArray(cachedDir.campaigns)) campaignsData = cachedDir.campaigns;
    directoryLoaded = true;
  }

  // 2. Async background revalidation of SQL session & user/pet/vaccine payload
  try {
    const bootRes = await rawApiJson<any>('/api/bootstrap');
    const bootData = bootRes.data;
    if (bootData.authenticated === false) {
      if (firebaseAuth.currentUser) {
        const recovered = await recoverGoogleSqlSession(firebaseAuth.currentUser);
        if (recovered) {
          await refreshBootstrap();
        } else {
          applyBootstrapPayload(bootData);
        }
      } else {
        applyBootstrapPayload(bootData);
      }
    } else {
      applyBootstrapPayload(bootData);
      saveBootstrapToClientCache(bootData);
    }
  } catch (err) {
    if (firebaseAuth.currentUser) {
      const recovered = await recoverGoogleSqlSession(firebaseAuth.currentUser);
      if (recovered) {
        try {
          await refreshBootstrap();
        } catch {
          // ignore
        }
      }
    } else if (!cachedBootstrap && getStoredSessionToken()) {
      showToast('Unable to load vaccination data. Retrying...', 'error');
    }
    console.error(err);
  }

  // 3. Restore deep link hash if authenticated
  if (!isExplicitlyLoggedOut() && !document.getElementById('authPage')?.classList.contains('active')) {
    await restoreFromHash();
  }
  syncDeleteModalWithHash();
  if (!isHashRoute('logout')) hideLogoutUI();

  // 4. Asynchronous idle prefetch of directory (clinics, doctors, campaigns)
  const scheduleIdle = (window as any).requestIdleCallback || ((cb: () => void) => setTimeout(cb, 150));
  scheduleIdle(() => {
    ensureDirectoryLoaded().catch(() => {
      // non-fatal background prefetch
    });
  });
}

window.addEventListener('DOMContentLoaded', () => {
  void bootApp();
});
window.addEventListener('hashchange', () => {
  syncDeleteModalWithHash();
  if (!isHashRoute('logout')) hideLogoutUI();
  syncOverlaysWithHash();
  void restoreFromHash();
});
window.addEventListener('popstate', () => {
  syncDeleteModalWithHash();
  if (!isHashRoute('logout')) hideLogoutUI();
  syncOverlaysWithHash();
  void restoreFromHash();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.getElementById('doctorLogoutOverlay')?.classList.contains('active')) {
    closeDoctorLogoutModal();
    return;
  }
  if (document.getElementById('doctorModalOverlay')?.classList.contains('active')) {
    closeDoctorModal();
    return;
  }
  if (document.getElementById('adminLogoutOverlay')?.classList.contains('active')) {
    closeAdminLogoutModal();
    return;
  }
  if (document.getElementById('adminModalOverlay')?.classList.contains('active')) {
    closeAdminModal();
    return;
  }
  if (document.getElementById('photoViewerOverlay')?.classList.contains('active')) {
    closePhotoViewer();
    return;
  }
  if (document.getElementById('notificationsPage')?.classList.contains('active')) {
    closeNotificationsModal();
    return;
  }
  if (document.getElementById('deleteSuccessPage')?.classList.contains('active')) {
    closeDeleteSuccessPage();
    return;
  }
  if (document.getElementById('deleteOverlay')?.classList.contains('active')) {
    closeDeleteModal();
    return;
  }
  if (document.getElementById('logoutOverlay')?.classList.contains('active')) {
    closeLogoutModal();
    return;
  }
  if (document.getElementById('changePasswordOverlay')?.classList.contains('active')) {
    closeChangePasswordModal();
    return;
  }
  if (document.getElementById('deleteReviewOverlay')?.classList.contains('active')) {
    closeDeleteReviewModal();
    return;
  }
  if (document.getElementById('appointmentConfirmOverlay')?.classList.contains('active')) {
    closeAppointmentConfirmModal();
    return;
  }
  if (document.getElementById('reviewFormOverlay')?.classList.contains('active')) {
    closeReviewForm();
    return;
  }
  if (document.getElementById('qrVetPreviewPage')?.classList.contains('active')) {
    closeQrVetPreview();
    return;
  }
  if (document.getElementById('appointmentSuccessPage')?.classList.contains('active')) {
    closeAppointmentSuccess();
    return;
  }
  if (document.getElementById('administerVaccinePage')?.classList.contains('active')) {
    closeAdministerVaccinePage();
    return;
  }
  if (document.getElementById('petFormPage')?.classList.contains('active')) {
    closePetFormPage();
    return;
  }
  if (document.getElementById('ownerFormPage')?.classList.contains('active')) {
    closeOwnerFormPage();
    return;
  }
  if (document.getElementById('historyFullPage')?.classList.contains('active')) {
    handleHistoryFullBack();
    return;
  }
  if (document.getElementById('checkVaccineFullPage')?.classList.contains('active')) {
    handleCheckVaccineFullBack();
    return;
  }
  if (document.getElementById('petDetailPage')?.classList.contains('active')) {
    closePetDetailPage();
    return;
  }
  if (document.getElementById('petsListPage')?.classList.contains('active')) {
    closePetsListPage();
    return;
  }
  if (document.getElementById('clinicProfilePage')?.classList.contains('active')) {
    closeClinicProfile();
    return;
  }
  if (document.getElementById('doctorProfilePage')?.classList.contains('active')) {
    closeDoctorProfile();
    return;
  }
  if (document.getElementById('findPage')?.classList.contains('active')) {
    closeFindPage();
    return;
  }
  if (document.getElementById('userReviewsPage')?.classList.contains('active')) {
    closeUserReviewsPage();
    return;
  }
  if (document.getElementById('userAppointmentsPage')?.classList.contains('active')) {
    closeUserAppointmentsPage();
    return;
  }
  if (document.getElementById('managePetsPage')?.classList.contains('active')) {
    closeManagePetsPage();
    return;
  }
  if (document.getElementById('aboutUsPage')?.classList.contains('active')) {
    closeAboutUsPage();
    return;
  }
  if (document.getElementById('privacyPolicyPage')?.classList.contains('active')) {
    closePrivacyPolicyPage();
    return;
  }
  if (document.getElementById('termsPage')?.classList.contains('active')) {
    closeTermsPage();
    return;
  }
  if (document.getElementById('helpSupportPage')?.classList.contains('active')) {
    closeHelpSupportPage();
    return;
  }
  if (document.getElementById('settingsPage')?.classList.contains('active')) {
    closeSettingsPage();
    return;
  }
  closeSidebar();
});
