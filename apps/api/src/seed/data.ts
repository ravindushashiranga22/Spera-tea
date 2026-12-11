import type { LocalizedExtras, PermissionCode } from '@spera-tea/shared';
import { PERMISSION_CODES } from '@spera-tea/shared';

/**
 * Initial reference data (docs/rbac.md#seed-roles). These are starting values only: after the first
 * seed, administrators own them and the seed never overwrites their changes.
 */

const EMPLOYEE: PermissionCode[] = ['CREATE_TEA_REQUEST', 'VIEW_OWN_REQUESTS', 'CANCEL_OWN_REQUEST'];
const TEA_MAKER: PermissionCode[] = [
  'VIEW_ALL_REQUESTS',
  'MANAGE_TEA_REQUESTS',
  'ACCEPT_TEA_REQUEST',
  'REJECT_TEA_REQUEST',
  'UPDATE_REQUEST_STATUS',
];

/** Plain employee roles start open for self-registration (new installs only); admins can switch it off. */
export const SEED_ROLES: { name: string; description: string; permissionCodes: PermissionCode[]; selfRegistration?: boolean }[] = [
  { name: 'Software Engineer', description: 'Employee – can order tea.', permissionCodes: EMPLOYEE, selfRegistration: true },
  { name: 'QA Engineer', description: 'Employee – can order tea.', permissionCodes: EMPLOYEE, selfRegistration: true },
  { name: 'Business Analyst', description: 'Employee – can order tea.', permissionCodes: EMPLOYEE, selfRegistration: true },
  { name: 'Robotic Engineer', description: 'Employee – can order tea.', permissionCodes: EMPLOYEE, selfRegistration: true },
  { name: 'HR Manager', description: 'Employee – can order tea.', permissionCodes: EMPLOYEE, selfRegistration: true },
  { name: 'Assistant HR', description: 'Employee – can order tea.', permissionCodes: EMPLOYEE, selfRegistration: true },
  { name: 'Graphic Designer', description: 'Employee – can order tea.', permissionCodes: EMPLOYEE, selfRegistration: true },
  { name: 'Tea Maker / Shop Operator', description: 'Runs the tea shop queue.', permissionCodes: TEA_MAKER },
  { name: 'Admin', description: 'Full administrative access.', permissionCodes: [...PERMISSION_CODES] },
];

/** Sinhala and Tamil names are only written when a record is first created (new installs). */
export const SEED_DEPARTMENTS: { name: string; nameI18n?: LocalizedExtras; description: string }[] = [
  { name: 'Engineering', nameI18n: { si: 'ඉංජිනේරු', ta: 'பொறியியல்' }, description: 'Software and robotics engineering.' },
  { name: 'Quality Assurance', nameI18n: { si: 'තත්ත්ව සහතිකය', ta: 'தர உறுதி' }, description: 'Testing and quality.' },
  { name: 'Business Analysis', nameI18n: { si: 'ව්‍යාපාර විශ්ලේෂණය', ta: 'வணிகப் பகுப்பாய்வு' }, description: 'Requirements and analysis.' },
  { name: 'Human Resources', nameI18n: { si: 'මානව සම්පත්', ta: 'மனித வளம்' }, description: 'People operations.' },
  { name: 'Design', nameI18n: { si: 'නිර්මාණ', ta: 'வடிவமைப்பு' }, description: 'Graphic and product design.' },
  { name: 'Operations', nameI18n: { si: 'මෙහෙයුම්', ta: 'செயல்பாடுகள்' }, description: 'Office operations, including the tea shop.' },
  { name: 'Administration', nameI18n: { si: 'පරිපාලනය', ta: 'நிர்வாகம்' }, description: 'System administration.' },
];

/** Image paths are served by the web app from apps/web/public/images/menu (copied from legacy-cra). */
export const SEED_TEA_ITEMS: {
  name: string;
  nameI18n?: LocalizedExtras;
  description: string;
  descriptionI18n?: LocalizedExtras;
  imageUrl?: string;
  sortOrder: number;
}[] = [
  { name: 'Plain Tea', nameI18n: { si: 'සාමාන්‍ය තේ', ta: 'வெறும் தேநீர்' }, descriptionI18n: { si: 'කිරි නැති කළු තේ.', ta: 'பால் இல்லாத கருப்புத் தேநீர்.' }, description: 'Black tea, no milk.', imageUrl: '/images/menu/plain-tea.png', sortOrder: 10 },
  { name: 'Milk Tea', nameI18n: { si: 'කිරි තේ', ta: 'பால் தேநீர்' }, descriptionI18n: { si: 'කිරි සහිත තේ.', ta: 'பாலுடன் தேநீர்.' }, description: 'Tea with milk.', imageUrl: '/images/menu/milk-tea.png', sortOrder: 20 },
  { name: 'Black Coffee', nameI18n: { si: 'කළු කෝපි', ta: 'கருப்புக் காபி' }, descriptionI18n: { si: 'කිරි නැති කෝපි.', ta: 'பால் இல்லாத காபி.' }, description: 'Coffee, no milk.', imageUrl: '/images/menu/black-coffee.png', sortOrder: 30 },
  { name: 'Milk Coffee', nameI18n: { si: 'කිරි කෝපි', ta: 'பால் காபி' }, descriptionI18n: { si: 'කිරි සහිත කෝපි.', ta: 'பாலுடன் காபி.' }, description: 'Coffee with milk.', imageUrl: '/images/menu/milk-coffee.png', sortOrder: 40 },
  { name: 'Green Tea', nameI18n: { si: 'කොළ තේ', ta: 'கிரீன் டீ' }, descriptionI18n: { si: 'කොළ තේ.', ta: 'கிரீன் டீ.' }, description: 'Green tea.', sortOrder: 50 },
];

/** First request number will be TEA_REQUEST_COUNTER_START + 1. */
export const TEA_REQUEST_COUNTER = 'teaRequest';
export const TEA_REQUEST_COUNTER_START = 1000;
