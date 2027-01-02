import * as I from '../../components/icons'

export const ROLE_LABEL: Record<string, string> = { super_admin: 'Super admin', city_admin: 'City admin', ctramo_admin: 'CTRAMO admin', responder: 'Responder', commerce_admin: 'Business admin', lazee_staff: 'LazeePH staff', partner: 'Partner' }
export type NavItem = { to: string; label: string; perm: string; group: string; icon: (p: { size?: number }) => React.ReactElement }
/** Every console page, in sections. Each role sees only the items its permissions allow. */
export const NAV: NavItem[] = [
  { to: 'platform', label: 'Universal dashboard', perm: 'platform.view', group: 'Platform', icon: I.IconGlobe },
  { to: 'income', label: 'Income and reports', perm: 'platform.view', group: 'Platform', icon: I.IconChart },
  { to: 'advisor', label: 'Lazee assistant', perm: 'advisor.use', group: 'Platform', icon: I.IconChat },
  { to: 'lazee-promos', label: 'LazeePH promos', perm: 'promos.platform', group: 'Platform', icon: I.IconGift },
  { to: 'wallet', label: 'E-wallet cash-ins', perm: 'wallet.view', group: 'Platform', icon: I.IconWallet },
  { to: 'donations', label: 'Donations', perm: 'donations.view', group: 'Platform', icon: I.IconGift },
  { to: 'dashboard', label: 'Overview', perm: 'dashboard.view', group: 'Tricycles and safety', icon: I.IconDashboard },
  { to: 'live', label: 'Live tracking', perm: 'live.view', group: 'Tricycles and safety', icon: I.IconMap },
  { to: 'sos', label: 'Alerts and SOS', perm: 'sos.view', group: 'Tricycles and safety', icon: I.IconAlert },
  { to: 'applications', label: 'Driver applications', perm: 'applications.review', group: 'Tricycles and safety', icon: I.IconFile },
  { to: 'drivers', label: 'Drivers', perm: 'drivers.view', group: 'Tricycles and safety', icon: I.IconUsers },
  { to: 'bookings', label: 'Trips and bookings', perm: 'bookings.view', group: 'Tricycles and safety', icon: I.IconRoute },
  { to: 'reports', label: 'Reports', perm: 'reports.view', group: 'Tricycles and safety', icon: I.IconChart },
  { to: 'passenger-reviews', label: 'Flagged passengers', perm: 'bookings.view', group: 'Tricycles and safety', icon: I.IconFlag },
  { to: 'moderation', label: 'Ratings and reports', perm: 'ratings.moderate', group: 'Tricycles and safety', icon: I.IconStar },
  // Business admin (Kaon, Pabakal, ads) and LazeePH staff (riders), separate from the tricycle regulators
  { to: 'business', label: 'Business overview', perm: 'commerce.manage', group: 'Food and delivery', icon: I.IconDashboard },
  { to: 'merchants', label: 'Stores and stalls', perm: 'commerce.manage', group: 'Food and delivery', icon: I.IconStore },
  { to: 'food-orders', label: 'Food, Pabakal and Padala', perm: 'commerce.manage', group: 'Food and delivery', icon: I.IconBowl },
  { to: 'promos', label: 'Promos and referrals', perm: 'commerce.manage', group: 'Food and delivery', icon: I.IconTag },
  { to: 'riders', label: 'Riders', perm: 'riders.manage', group: 'Food and delivery', icon: I.IconBike },
  { to: 'delivery', label: 'Rider income', perm: 'delivery.analytics', group: 'Food and delivery', icon: I.IconWallet },
  { to: 'billing', label: 'LazeePH earnings and bills', perm: 'billing.manage', group: 'Food and delivery', icon: I.IconReceipt },
  { to: 'charge-rates', label: 'Charge rates', perm: 'billing.rates', group: 'Food and delivery', icon: I.IconReceipt },
  { to: 'ads', label: 'Ads and billing', perm: 'ads.manage', group: 'Advertising', icon: I.IconMegaphone },
  { to: 'inbox-news', label: 'Inbox news', perm: 'announcements.manage', group: 'Messages to users', icon: I.IconBell },
  { to: 'team', label: 'User management', perm: 'staff.view', group: 'Administration', icon: I.IconShield },
  { to: 'settings', label: 'City settings', perm: 'city.settings', group: 'Administration', icon: I.IconSettings },
  { to: 'audit', label: 'Audit trail', perm: 'audit.view', group: 'Administration', icon: I.IconHistory },
]
