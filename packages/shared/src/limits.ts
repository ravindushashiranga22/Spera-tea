/** Size limits shared by Zod schemas (API boundary) and Mongoose models (storage). */
export const LIMITS = {
  employeeIdMax: 32,
  fullNameMax: 120,
  emailMax: 254,
  passwordMin: 12,
  passwordMax: 128,
  phoneMax: 32,
  jobTitleMax: 80,
  rolesPerUserMax: 20,
  roleNameMax: 60,
  departmentNameMax: 80,
  descriptionMax: 300,
  teaItemNameMax: 60,
  imageUrlMax: 500,
  /** An uploaded menu picture as stored (the browser shrinks it to 512 px first). */
  menuImageBytesMax: 1_000_000,
  /** The picture an admin picks, before the browser shrinks it. */
  menuImageSourceBytesMax: 5_000_000,
  quantityPerItemMax: 20,
  requestItemsMax: 5,
  instructionsMax: 300,
  reasonMax: 300,
  statusHistoryMax: 20,
  maxOpenRequestsPerUserMax: 10,
  pageSizeMax: 100,
  searchMax: 100,
} as const;
