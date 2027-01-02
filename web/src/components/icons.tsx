// Original SVG icon set (no emoji as icons). One outline family: 24 px grid, 1.5 px stroke, round caps and joins,
// colour from currentColor so icons take the text colour. All decorative unless given a title by the caller.
import type { SVGProps } from 'react'
import { MARK } from './brandPaths'
type P = SVGProps<SVGSVGElement> & { size?: number }
const base = (size = 20, p: P) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...p, style: { flexShrink: 0, ...p.style } })

export const IconBack = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M15 18l-6-6 6-6" /></svg>
export const IconMenu = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M4 7h16M4 12h16M4 17h10" /></svg>
export const IconSearch = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
export const IconPhone = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8 9.8a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z" /></svg>
export const IconChat = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z" /></svg>
export const IconX = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M18 6L6 18M6 6l12 12" /></svg>
export const IconCheck = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M20 6L9 17l-5-5" /></svg>
export const IconStar = ({ size, filled, ...p }: P & { filled?: boolean }) => <svg {...base(size, p)} fill={filled ? 'currentColor' : 'none'}><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" /></svg>
export const IconShield = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></svg>
export const IconAlert = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /><path d="M12 9v4M12 17h.01" /></svg>
export const IconSend = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" /></svg>
export const IconClock = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
export const IconHistory = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8" /><path d="M3 3v5h5M12 7v5l4 2" /></svg>
export const IconUser = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></svg>
export const IconLogout = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" /></svg>
export const IconMail = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
export const IconCrosshair = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="12" cy="12" r="8" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
export const IconQr = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" /></svg>
export const IconChevronRight = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M9 6l6 6-6 6" /></svg>
export const IconPin = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M12 22s7-6.2 7-12a7 7 0 10-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>
export const IconBowl = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 11h18a9 9 0 01-18 0zM7.5 20h9M9 3c-.8 1.2.8 2.3 0 3.5M13 3c-.8 1.2.8 2.3 0 3.5M17 4c-.6 1 .6 1.8 0 2.8" /></svg>
export const IconBox = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8M7.5 5.5l9 5" /></svg>
export const IconStore = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M4 10v10h16V10M3 10l1.5-6h15L21 10a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0zM10 20v-5h4v5" /></svg>
export const IconHome = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-6h4v6" /></svg>
export const IconReceipt = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" /></svg>
export const IconPlus = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M12 5v14M5 12h14" /></svg>
export const IconMinus = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M5 12h14" /></svg>
export const IconCart = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 4h2l2.4 11.2a2 2 0 002 1.6h7.7a2 2 0 002-1.5L21 8H6.2" /><circle cx="10" cy="20.5" r="1" /><circle cx="17" cy="20.5" r="1" /></svg>
export const IconMegaphone = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 11v3a1 1 0 001 1h2l5 4V6L6 10H4a1 1 0 00-1 1zM15 8.5a5 5 0 010 7M18 6a8.5 8.5 0 010 12" /></svg>
export const IconChevronUp =({ size, ...p }: P) => <svg {...base(size, p)}><path d="M6 15l6-6 6 6" /></svg>
export const IconFlag = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M4 22V4M4 4h12l-2 4 2 4H4" /></svg>
export const IconPlay = ({ size, ...p }: P) => <svg {...base(size, p)} fill="currentColor" stroke="none"><path d="M8 5v14l11-7z" /></svg>
export const IconDashboard = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>
export const IconMap = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" /></svg>
export const IconFile = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>
export const IconUsers = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="9" cy="8" r="3.5" /><path d="M2 20a7 7 0 0114 0M16 4.5a3.5 3.5 0 010 7M22 20a7 7 0 00-4.5-6.5" /></svg>
export const IconRoute = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="5" r="2.5" /><path d="M8.5 19H17a3.5 3.5 0 000-7H7a3.5 3.5 0 010-7h8.5" /></svg>
export const IconCopy = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 012-2h10" /></svg>
export const IconBell = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" /></svg>
export const IconChart = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 3v18h18M7 15l4-4 3 3 5-6" /></svg>
export const IconSettings = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></svg>
export const IconList = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>
export const IconDownload = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>
export const IconPrinter = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6z" /></svg>

/** Top-down tricycle (motorcycle + sidecar), pointing north. Original artwork. */
export const TRIKE_SVG = (fill = 'currentColor') =>
  `<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><rect x="8.5" y="4" width="7" height="24" rx="3.5" fill="${fill}"/><rect x="5" y="8" width="14" height="2.6" rx="1.3" fill="${fill}"/><rect x="17" y="10.5" width="9.5" height="15" rx="3.2" fill="${fill}" opacity=".7"/><circle cx="12" cy="16" r="2" fill="#fff"/></svg>`

/** A motorcycle seen from above, nose up (riders on the map; turned to their heading like the tricycle). */
export const MOTO_SVG = (fill = 'currentColor') =>
  `<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><rect x="13.8" y="2" width="4.4" height="8" rx="2.2" fill="${fill}"/><rect x="7.5" y="9" width="17" height="2.6" rx="1.3" fill="${fill}"/><rect x="11.5" y="10.5" width="9" height="13" rx="4.5" fill="${fill}"/><rect x="13.8" y="22" width="4.4" height="8" rx="2.2" fill="${fill}" opacity=".7"/><circle cx="16" cy="15.5" r="2" fill="#fff"/></svg>`

/** Which map icon a courier gets: tricycle drivers and riders on a tricycle get the tricycle, every other rider the motorcycle. */
export const vehicleOf = (c: { kind?: string | null; vehicle?: string | null; vehicle_type?: string | null } | null | undefined): 'trike' | 'moto' =>
  c && c.kind === 'rider' && !/tricycle/i.test(c.vehicle_type ?? c.vehicle ?? '') ? 'moto' : 'trike'

export function TrikeIcon({ size = 24, className }: { size?: number; className?: string }) {
  return <span className={className} style={{ display: 'inline-flex', width: size, height: size }} dangerouslySetInnerHTML={{ __html: TRIKE_SVG().replace('width="22" height="22"', `width="${size}" height="${size}"`) }} />
}
export const IconGlobe = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" /></svg>
export const IconWallet = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 7a2 2 0 012-2h13v4M3 7v11a2 2 0 002 2h15V9H5a2 2 0 01-2-2z" /><circle cx="16" cy="14.5" r="1.2" /></svg>
export const IconBike = ({ size, ...p }: P) => <svg {...base(size, p)}><circle cx="5.5" cy="17" r="3" /><circle cx="18.5" cy="17" r="3" /><path d="M5.5 17l4-7h5l4 7M9.5 10L8 6H5.5M14.5 10l-2 7" /></svg>
/** LazeePH mark: the sleepy "e" from the wordmark with its sparks, all in the current colour (the eye shows the tile behind). */
export const LogoMark = ({ size = 24, ...p }: P) => <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden {...p}><path fill="currentColor" fillRule="evenodd" d={MARK.brown} /><path fill="currentColor" d={MARK.yellow} /></svg>
export const IconParcel = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 8l9-5 9 5v8l-9 5-9-5z" /><path d="M3 8l9 5 9-5M12 13v8M7.5 5.5l9 5" /></svg>
export const IconBasket = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M3 10h18l-1.6 9.2a2 2 0 01-2 1.8H6.6a2 2 0 01-2-1.8z" /><path d="M8 10l3-6M16 10l-3-6M9 14v3M15 14v3" /></svg>
export const IconPill = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-45 12 12)" /><path d="M8.6 8.6l6.8 6.8" /></svg>
export const IconTag = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></svg>
export const IconCalendar = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>
export const IconCamera = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M4 8a2 2 0 012-2h1.5l1.5-2h6l1.5 2H18a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2z" /><circle cx="12" cy="13" r="3.5" /></svg>
export const IconArrowLeft = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
export const IconArrowRight = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
export const IconMore = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth={2.5} /></svg>
export const IconGift = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13M19 12v7a2 2 0 01-2 2H7a2 2 0 01-2-2v-7M7.5 8a2.5 2.5 0 010-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 010 5" /></svg>
// Organizer and action icons (iLista and the feature screens), same outline family.
export const IconSparkle = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M12 3l1.8 4.9L18.7 9.7l-4.9 1.8L12 16.4l-1.8-4.9L5.3 9.7l4.9-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg>
export const IconSliders = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
export const IconTrash = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" /></svg>
export const IconPencil = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
export const IconArchive = ({ size, ...p }: P) => <svg {...base(size, p)}><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v9a2 2 0 002 2h10a2 2 0 002-2V9M10 13h4" /></svg>
export const IconRepeat = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M17 2l3 3-3 3" /><path d="M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3" /><path d="M20 13v2a4 4 0 01-4 4H4" /></svg>
export const IconNote = ({ size, ...p }: P) => <svg {...base(size, p)}><path d="M5 4h14a1 1 0 011 1v10l-5 5H5a1 1 0 01-1-1V5a1 1 0 011-1z" /><path d="M15 20v-5h5M8 9h8M8 13h5" /></svg>
