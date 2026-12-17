/**
 * Permission catalog (ADR-004).
 *
 * A permission is a capability that server code enforces, so the list of codes lives here, in code.
 * The seed upserts it into the `permissions` collection. Roles are fully dynamic data that reference
 * these codes; no code anywhere compares role names.
 */

export const PERMISSION_GROUPS = ['TEA_REQUESTS', 'TEA_QUEUE', 'ADMINISTRATION'] as const;
export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

/**
 * `code` is the internal identifier used by authorization checks and stored on roles: never shown to people.
 * `title` is the plain-English name every screen and message uses instead.
 */
export const PERMISSION_CATALOG = [
  { code: 'CREATE_TEA_REQUEST', title: 'Submit tea requests', group: 'TEA_REQUESTS', description: 'Submit a tea request for oneself.' },
  { code: 'VIEW_OWN_REQUESTS', title: 'View own request history', group: 'TEA_REQUESTS', description: 'List and read one\'s own tea requests.' },
  { code: 'CANCEL_OWN_REQUEST', title: 'Cancel own pending requests', group: 'TEA_REQUESTS', description: 'Cancel one\'s own request while it is pending.' },
  { code: 'VIEW_ALL_REQUESTS', title: 'View all office requests', group: 'TEA_REQUESTS', description: 'List and read every employee\'s tea requests.' },
  { code: 'MANAGE_TEA_REQUESTS', title: 'Manage the live tea shop queue', group: 'TEA_QUEUE', description: 'Access the tea shop queue and its real-time feed.' },
  { code: 'ACCEPT_TEA_REQUEST', title: 'Accept requests', group: 'TEA_QUEUE', description: 'Accept a pending request.' },
  { code: 'REJECT_TEA_REQUEST', title: 'Reject requests with a reason', group: 'TEA_QUEUE', description: 'Reject a pending request with a reason.' },
  { code: 'UPDATE_REQUEST_STATUS', title: 'Update preparation status', group: 'TEA_QUEUE', description: 'No longer used: an order ends when the tea shop accepts it.' },
  { code: 'MANAGE_EMPLOYEES', title: 'Manage employees', group: 'ADMINISTRATION', description: 'Create, edit, activate/deactivate employees and reset passwords.' },
  { code: 'MANAGE_ROLES', title: 'Manage roles', group: 'ADMINISTRATION', description: 'Create, edit and deactivate roles; assign roles to employees.' },
  { code: 'MANAGE_PERMISSIONS', title: 'Adjust role privileges', group: 'ADMINISTRATION', description: 'Change which permissions each role holds.' },
  { code: 'MANAGE_DEPARTMENTS', title: 'Manage departments', group: 'ADMINISTRATION', description: 'Create, edit and deactivate departments.' },
  { code: 'MANAGE_TEA_MENU', title: 'Manage the tea menu', group: 'ADMINISTRATION', description: 'Add and edit tea items and their availability.' },
  { code: 'VIEW_REPORTS', title: 'View reports and dashboards', group: 'ADMINISTRATION', description: 'View dashboards and reports.' },
  { code: 'MANAGE_SYSTEM_SETTINGS', title: 'Change system settings', group: 'ADMINISTRATION', description: 'Change system-wide settings.' },
  { code: 'VIEW_AUDIT_LOGS', title: 'View the audit log', group: 'ADMINISTRATION', description: 'Read the audit log of administrative actions.' },
] as const satisfies readonly { code: string; title: string; group: PermissionGroup; description: string }[];

export type PermissionCode = (typeof PERMISSION_CATALOG)[number]['code'];

export const PERMISSION_CODES: readonly PermissionCode[] = PERMISSION_CATALOG.map((p) => p.code);

const codeSet: ReadonlySet<string> = new Set(PERMISSION_CODES);
const titleByCode: ReadonlyMap<string, string> = new Map(PERMISSION_CATALOG.map((p) => [p.code, p.title]));

/** The human-readable name of a privilege (falls back to "Unknown privilege", never the raw code). */
export function permissionTitle(code: string): string {
  return titleByCode.get(code) ?? 'Unknown privilege';
}

export function isPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && codeSet.has(value);
}

/**
 * A user is an "administrator" for the last-administrator guard (docs/rbac.md) when their active roles
 * together grant every one of these. The system must always keep at least one such active user.
 */
export const ADMIN_CORE_PERMISSIONS = [
  'MANAGE_EMPLOYEES',
  'MANAGE_ROLES',
  'MANAGE_PERMISSIONS',
] as const satisfies readonly PermissionCode[];

/**
 * Whether someone's sighting of an order counts as the tea shop's (docs/order-seen.md#who-counts-as-the-tea-shop):
 * they work the queue and are not an administrator. Opening an order then tells the employee "Seen", and a
 * waiting order "Done". An administrator (anyone who can manage roles) can still run the queue, but looking at
 * orders changes nothing for the employee. Decided by permissions, never by role names.
 */
export function countsAsTeaShop(perms: { has(code: PermissionCode): boolean }): boolean {
  return perms.has('MANAGE_TEA_REQUESTS') && !perms.has('MANAGE_ROLES');
}

/** Union of permission codes held by a set of roles; inactive roles contribute nothing. */
export function effectivePermissions(
  roles: readonly { isActive: boolean; permissionCodes: readonly string[] }[],
): Set<PermissionCode> {
  const result = new Set<PermissionCode>();
  for (const role of roles) {
    if (!role.isActive) continue;
    for (const code of role.permissionCodes) {
      if (isPermissionCode(code)) result.add(code);
    }
  }
  return result;
}

/** Session cookie names (ADR-003). `__Host-` prefix requires Secure, Path=/ and no Domain. */
export const SESSION_COOKIE = { secure: '__Host-tea_sid', insecure: 'tea_sid' } as const;
