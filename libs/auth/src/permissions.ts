export const merchantPermissions = [
  'orders:read_details',
  'orders:read_masked',
  'orders:read_assigned',
  'orders:create',
  'orders:retry_approved',
  'devices:read_status',
  'devices:manage',
  'outcomes:read',
  'reviews:read',
  'reviews:resolve_assigned',
  'campaigns:pause',
  'organization:manage',
  'members:manage',
  'integrations:manage',
  'billing:manage',
  'analytics:read_aggregate',
] as const;

export type MerchantPermission = (typeof merchantPermissions)[number];
export type MerchantRole = 'owner' | 'operations_manager' | 'operator' | 'viewer';

const rolePermissions: Readonly<Record<MerchantRole, ReadonlySet<MerchantPermission>>> = {
  owner: new Set(merchantPermissions),
  operations_manager: new Set([
    'orders:read_details', 'orders:create', 'orders:retry_approved', 'devices:read_status',
    'devices:manage', 'outcomes:read', 'reviews:read', 'reviews:resolve_assigned', 'campaigns:pause',
    'analytics:read_aggregate',
  ]),
  operator: new Set([
    'orders:read_assigned', 'orders:retry_approved', 'outcomes:read', 'reviews:read',
    'reviews:resolve_assigned', 'analytics:read_aggregate',
  ]),
  viewer: new Set([
    'orders:read_masked', 'analytics:read_aggregate',
  ]),
};

export function hasMerchantPermission(roleValue: string, permission: MerchantPermission): boolean {
  return roleValue.split(',').some((entry) => {
    const role = entry.trim() as MerchantRole;
    return Object.hasOwn(rolePermissions, role) && rolePermissions[role].has(permission);
  });
}

export function merchantRoleForDisplay(roleValue: string): MerchantRole | null {
  const role = roleValue.trim() as MerchantRole;
  return Object.hasOwn(rolePermissions, role) ? role : null;
}
