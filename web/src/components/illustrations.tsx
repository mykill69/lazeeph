/**
 * Flat illustrated service icons, drawn for LazeePH. One shared palette so the home grid reads as a set:
 * brand oranges, sunshine yellow, terracotta, cream and a dark outline. 48×48 viewBox, meant for 32–44 px.
 */
const C = {
  ink: '#4A2511', green: '#EE6A12', leaf: '#4CAF6E', mint: '#FFE4CC', yellow: '#FFB627', terra: '#E0673C',
  cream: '#FFF1D6', kraft: '#C98A4B', kraftDark: '#A66B33', white: '#FFFFFF', red: '#E5483B', sky: '#7CC4E8',
}
type P = { size?: number; className?: string }
const svg = (size = 40, className = '') => ({ width: size, height: size, viewBox: '0 0 48 48', fill: 'none', className, 'aria-hidden': true })

/** Sakay: a Negros-style tricycle (motorbike with a covered sidecar). */
export const ArtTricycle = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    {/* roof over sidecar and driver */}
    <path d="M4 13c0-2 1.6-3 3.5-3H34c1.6 0 2.6 1.3 2.2 2.8L35.6 15H4v-2z" fill={C.yellow} />
    <path d="M7 15v6M33 15v7" stroke={C.ink} strokeWidth="1.8" strokeLinecap="round" />
    {/* sidecar */}
    <path d="M4 21h20c1.6 0 2.8 1.1 3 2.6l.8 6.4H6a2 2 0 01-2-2v-7z" fill={C.green} />
    <rect x="7" y="16.5" width="10" height="4" rx="1" fill={C.sky} />
    <path d="M6 25h18" stroke={C.mint} strokeWidth="1.6" strokeLinecap="round" />
    {/* motorcycle */}
    <path d="M26 30l5-8h6l3 4" stroke={C.ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M29 22.5c1.5-1.5 5-1.5 7 0" stroke={C.terra} strokeWidth="3.4" strokeLinecap="round" />
    <path d="M36 22l2-5h3" stroke={C.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="41.5" cy="20" r="1.6" fill={C.yellow} />
    <circle cx="12" cy="33" r="5" fill={C.ink} /><circle cx="12" cy="33" r="2" fill={C.white} />
    <circle cx="39" cy="33" r="5" fill={C.ink} /><circle cx="39" cy="33" r="2" fill={C.white} />
    <circle cx="27" cy="33" r="3.6" fill={C.ink} />
  </svg>
)

/** Kaon: a bowl of rice with ulam and steam. */
export const ArtFood = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <path d="M17 8c-1.5 2 1.5 3 0 5M24 6c-1.5 2 1.5 3 0 5M31 8c-1.5 2 1.5 3 0 5" stroke={C.leaf} strokeWidth="2" strokeLinecap="round" />
    <ellipse cx="24" cy="22" rx="15" ry="5" fill={C.cream} />
    <circle cx="19" cy="20" r="3.2" fill={C.terra} /><circle cx="27" cy="19.5" r="3" fill={C.kraft} /><path d="M30 21.5c2-1.5 4-1 5 0" stroke={C.leaf} strokeWidth="2.4" strokeLinecap="round" />
    <path d="M8 23h32c0 8-7 14-16 14S8 31 8 23z" fill={C.yellow} />
    <path d="M13 28h22" stroke={C.white} strokeWidth="2" strokeLinecap="round" opacity=".55" />
    <rect x="17" y="37" width="14" height="3" rx="1.5" fill={C.kraftDark} />
  </svg>
)

/** Pabakal: a market bag with a receipt. */
export const ArtShopping = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <path d="M18 16v-3a6 6 0 0112 0v3" stroke={C.ink} strokeWidth="2.4" strokeLinecap="round" />
    <path d="M10 16h28l-2.2 22.2A2 2 0 0133.8 40H14.2a2 2 0 01-2-1.8L10 16z" fill={C.green} />
    <path d="M10 16h28l-.5 5H10.5L10 16z" fill={C.leaf} />
    <path d="M29 26h9v15l-2-1.3-2.2 1.3-2.3-1.3-2.5 1.3V26z" fill={C.white} />
    <path d="M31.5 30h4M31.5 33.5h4" stroke={C.ink} strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="18" cy="18.5" r="1.4" fill={C.ink} /><circle cx="30" cy="18.5" r="1.4" fill={C.ink} />
  </svg>
)

/** Padala: a taped parcel on the move. */
export const ArtParcel = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <path d="M14 15l12-6 14 6v17l-14 7-12-7V15z" fill={C.kraft} />
    <path d="M26 21l14-6v17l-14 7V21z" fill={C.kraftDark} />
    <path d="M14 15l12 6 14-6" stroke={C.cream} strokeWidth="1.2" />
    <path d="M19 12.5l14 6v6" stroke={C.yellow} strokeWidth="3" strokeLinejoin="round" />
    <path d="M4 22h6M2 27h8M5 32h5" stroke={C.green} strokeWidth="2.4" strokeLinecap="round" />
  </svg>
)

/** Grocery: a basket of vegetables (palengke). */
export const ArtGrocery = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <path d="M27 9c3 0 5 3 4 7l-6-1c-1-3 0-6 2-6z" fill={C.leaf} />
    <path d="M28 14l3 9-6 1z" fill={C.terra} />
    <circle cx="18" cy="18" r="5.5" fill={C.red} /><path d="M17 12.5c1 .6 2 .6 3-.3" stroke={C.green} strokeWidth="1.8" strokeLinecap="round" />
    <ellipse cx="34" cy="20" rx="4" ry="3.5" fill={C.yellow} />
    <path d="M7 22h34l-3.2 14.4A3 3 0 0134.9 39H13.1a3 3 0 01-2.9-2.6L7 22z" fill={C.green} />
    <path d="M17 27v7M24 27v7M31 27v7" stroke={C.mint} strokeWidth="2.2" strokeLinecap="round" />
    <rect x="5" y="20" width="38" height="4" rx="2" fill={C.ink} />
  </svg>
)

/** Botika: a medicine bottle with a cross, and a capsule. */
export const ArtPharmacy = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <rect x="12" y="8" width="16" height="6" rx="2" fill={C.green} />
    <path d="M11 17a3 3 0 013-3h12a3 3 0 013 3v19a3 3 0 01-3 3H14a3 3 0 01-3-3V17z" fill={C.white} stroke={C.ink} strokeWidth="2" />
    <rect x="11" y="21" width="18" height="11" fill={C.mint} />
    <path d="M20 23.5v6M17 26.5h6" stroke={C.green} strokeWidth="2.6" strokeLinecap="round" />
    <g transform="rotate(-40 36 31)"><rect x="29" y="27.5" width="14" height="7" rx="3.5" fill={C.terra} /><path d="M36 27.5h3.5a3.5 3.5 0 010 7H36z" fill={C.yellow} /></g>
  </svg>
)

/** Deals: a voucher ticket. */
export const ArtDeals = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <path d="M7 15a2 2 0 012-2h30a2 2 0 012 2v5a4 4 0 000 8v5a2 2 0 01-2 2H9a2 2 0 01-2-2v-5a4 4 0 000-8v-5z" fill={C.yellow} />
    <path d="M31 14v20" stroke={C.white} strokeWidth="2" strokeDasharray="2.5 2.5" />
    <path d="M14 29l10-10" stroke={C.ink} strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="15.5" cy="20.5" r="2.4" fill={C.ink} /><circle cx="22.5" cy="27.5" r="2.4" fill={C.ink} />
    <circle cx="36" cy="24" r="2" fill={C.terra} />
  </svg>
)

/** More: four rounded tiles - a deal tag, a hotline dot and two plain tiles. */
export const ArtMore = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <rect x="7" y="7" width="15" height="15" rx="4.5" fill={C.yellow} />
    <path d="M11.5 17.5l6-6" stroke={C.ink} strokeWidth="1.8" strokeLinecap="round" /><circle cx="12.5" cy="12.5" r="1.5" fill={C.ink} /><circle cx="16.5" cy="16.5" r="1.5" fill={C.ink} />
    <rect x="26" y="7" width="15" height="15" rx="4.5" fill={C.green} />
    <circle cx="33.5" cy="14.5" r="3" fill={C.white} />
    <rect x="7" y="26" width="15" height="15" rx="4.5" fill={C.kraft} />
    <rect x="26" y="26" width="15" height="15" rx="4.5" fill={C.ink} />
    <path d="M30 33.5h7M33.5 30v7" stroke={C.white} strokeWidth="2" strokeLinecap="round" />
  </svg>
)

/** Wallet: a kraft wallet with a card peeking out and a clasp. */
/** Support LazeePH: a heart held in an open hand, with a coin. */
export const ArtSupport = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <path d="M24 30c-7-4.6-11-8.6-11-13a6 6 0 0111-3.3A6 6 0 0135 17c0 4.4-4 8.4-11 13z" fill={C.red} />
    <path d="M6 33c4-1.5 7-1 10 .5l6 2.5h8a2.5 2.5 0 010 5H19" stroke={C.ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 43h8l10 1 14-6a2.6 2.6 0 00-2-4.8L30 36" stroke={C.ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="38" cy="10" r="5" fill={C.yellow} /><path d="M38 7.5v5" stroke={C.kraftDark} strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

export const ArtWallet = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <rect x="12" y="9" width="24" height="14" rx="3" transform="rotate(-10 24 16)" fill={C.yellow} />
    <rect x="6" y="15" width="36" height="25" rx="5" fill={C.green} />
    <path d="M6 21h36" stroke={C.terra} strokeWidth="2" />
    <rect x="28" y="24" width="14" height="9" rx="4.5" fill={C.ink} />
    <circle cx="33" cy="28.5" r="2" fill={C.yellow} />
  </svg>
)

/** Hotlines: a handset with an alert light. */
export const ArtHotline = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <path d="M30 7a6 6 0 0112 0v4H30V7z" fill={C.red} /><rect x="28" y="11" width="16" height="3" rx="1.5" fill={C.ink} />
    <path d="M35 3V1M42 5l1.5-1.5M28 5l-1.5-1.5" stroke={C.red} strokeWidth="1.8" strokeLinecap="round" />
    <path d="M13 13c1.5-1.5 4-1.3 5.2.4l2.6 3.8c.9 1.3.7 3-.4 4.1l-2 2a19 19 0 008.3 8.3l2-2c1.1-1.1 2.8-1.3 4.1-.4l3.8 2.6c1.7 1.2 1.9 3.7.4 5.2l-2 2c-2 2-5 2.4-7.5 1.2A38 38 0 0110 25.5C8.8 23 9.2 20 11.2 18L13 13z" fill={C.green} />
    <path d="M14.5 16.5l2.5 3.6" stroke={C.mint} strokeWidth="2" strokeLinecap="round" />
  </svg>
)

/** iLista: a clipboard list with two items ticked and a small bell for reminders. */
export const ArtIlista = ({ size, className }: P) => (
  <svg {...svg(size, className)}>
    <rect x="9" y="8" width="26" height="33" rx="3" fill={C.cream} />
    <rect x="9" y="8" width="26" height="33" rx="3" stroke={C.ink} strokeWidth="2" />
    <rect x="16" y="5" width="12" height="6" rx="2" fill={C.green} />
    <path d="M14 18l2 2 3.5-4M14 26l2 2 3.5-4" stroke={C.green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M22.5 18h7M22.5 26h7M14 33.5h15.5" stroke={C.ink} strokeWidth="2" strokeLinecap="round" />
    <path d="M37 27a5 5 0 0110 0v4l1.5 2.5h-13L37 31v-4z" fill={C.yellow} />
    <path d="M40.5 36a1.8 1.8 0 003 0" stroke={C.ink} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)

/** Placeholder art for a store without a cover photo, by store type. */
export function StoreArt({ type, size }: { type?: string; size?: number }) {
  if (type === 'pharmacy') return <ArtPharmacy size={size} />
  if (type === 'grocery') return <ArtGrocery size={size} />
  return <ArtFood size={size} />
}
