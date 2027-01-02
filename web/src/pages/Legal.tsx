import { useEffect, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useConfig } from '../lib/config'
import { BrandLockup } from '../components/Brand'
import { IconBack, IconFile, IconMail, IconShield } from '../components/icons'
import { LEGAL_LABELS, type LegalKey } from '../components/LegalSheet'

/**
 * Public legal documents: Terms of Service, Privacy Policy and the End User License Agreement (EULA) of the
 * LazeePH apps. Routes: /legal/terms, /legal/privacy, /legal/eula (web and inside both phone apps).
 * Google Play and the Data Privacy Act of 2012 (RA 10173) need the privacy policy at a public URL.
 *
 * The same text is shown in sheets inside the apps (components/LegalSheet.tsx), so it lives only here.
 * Every fact below was checked against the code on 2027-01-01 (config/trike.php, PruneData, AuthController::deleteAccount,
 * SecureFile, LocationGuard, face-service, BusinessAdvisor). When a number in config/trike.php changes
 * (fees, strikes, retention), change it here too and raise LEGAL_VERSION.
 *
 * TODO(owner): before launch fill in OWNER below: the registered business name (DTI/SEC), business address,
 * the Data Protection Officer's name and a real contact email, and the court venue. The placeholders are shown
 * to users on purpose so they are not forgotten.
 */
export const LEGAL_VERSION = '2027-01-02'
const UPDATED = 'January 2, 2027'

// TODO(owner): replace every value here with the real details before launch.
const OWNER = {
  business: 'LazeePH [registered business name — replace before launch]',
  address: '[business address, Kabankalan City, Negros Occidental — replace before launch]',
  dpo: '[Data Protection Officer name — replace before launch]',
  email: 'privacy@lazee.ph — replace before launch',
  venue: 'Kabankalan City, Negros Occidental', // TODO(owner): confirm the court venue with your lawyer
}

const LEGAL_TITLES = LEGAL_LABELS
const ORDER: LegalKey[] = ['terms', 'privacy', 'eula']
export const isLegalKey = (k: unknown): k is LegalKey => typeof k === 'string' && (ORDER as string[]).includes(k)

/* Small building blocks so the documents read the same everywhere. */
const H = ({ n, children }: { n: number; children: ReactNode }) => <h2 className="pt-6 text-base font-semibold text-ink">{n}. {children}</h2>
const H3 = ({ children }: { children: ReactNode }) => <h3 className="pt-3 text-sm font-semibold text-ink">{children}</h3>
const P = ({ children }: { children: ReactNode }) => <p className="pt-2">{children}</p>
const UL = ({ items }: { items: ReactNode[] }) => <ul className="list-disc space-y-1 pl-5 pt-2">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>

function Contact() {
  return (
    <>
      <P>{OWNER.business}<br />{OWNER.address}</P>
      <P>Data Protection Officer: {OWNER.dpo}<br />Email: {OWNER.email}</P>
      <P>You can also reach us through the Help section in the app.</P>
    </>
  )
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Terms of Service                                                                                              */
/* LAWYER REVIEW: this document must be reviewed by a lawyer admitted in the Philippines before launch.          */
/* ------------------------------------------------------------------------------------------------------------ */
function Terms({ city }: { city: string }) {
  let n = 0
  return (
    <>
      <P>These Terms are the agreement between you and LazeePH when you use the LazeePH app, the LazeePH Partner app or the LazeePH website. Please read them. By creating an account or using the service, you agree to them. If you don't agree, please don't use LazeePH.</P>

      <H n={++n}>What LazeePH is</H>
      <P>LazeePH is an app that connects people in {city} with:</P>
      <UL items={[
        <><b>Sakay</b>: tricycle rides with drivers checked and approved by LazeePH.</>,
        <><b>Kaon</b>: food and goods from local stores, delivered by riders.</>,
        <><b>Pabakal</b>: a rider buys items for you with a budget you set.</>,
        <><b>Padala</b>: a rider picks up a parcel and brings it to someone.</>,
      ]} />
      <P>LazeePH does not own tricycles, motorcycles or stores. Drivers, riders and stores are independent. They, not LazeePH, provide the ride, the delivery or the goods. LazeePH provides the app that connects you, keeps records, and adds safety tools.</P>

      <H n={++n}>Your account</H>
      <UL items={[
        'You must be at least 13 years old. If you are under 18, use LazeePH only with the knowledge and permission of your parent or guardian.',
        'Give your real name, birthdate and mobile number. One person, one account.',
        'You sign in with your mobile number and a one-time code, or with fingerprint or face unlock on your own phone, or with Google, Facebook or Apple if you linked them.',
        'Keep your phone and sign-in codes to yourself. You are responsible for what is done with your account.',
        'You can delete your account at any time in the app (Account, then Delete account).',
      ]} />

      <H n={++n}>Bookings and orders</H>
      <UL items={[
        'Book or order only when you really need it. Be at your pickup point on time.',
        'Give a correct pickup point, drop-off point and contact number.',
        'For Pabakal, set a budget you can pay. The rider buys only what you asked for and gives you the real receipt amount. If the price is higher than your budget, the rider asks you first in chat.',
        'For Padala, declare the parcel and its value truthfully. Do not send anything illegal, dangerous, or alive, or anything worth more than the limit shown in the app.',
        'A scheduled ride is a request, not a guarantee. If no driver accepts in time, we tell you.',
      ]} />

      <H n={++n}>Fares, fees and payment</H>
      <UL items={[
        'You pay in cash, directly to your driver, rider or store. LazeePH does not hold your money.',
        'Tricycle fares follow the city fare matrix. The fare shown in the app is an estimate. Students, senior citizens and persons with disability can ask for their discount by showing a valid ID.',
        'LazeePH does not charge passengers for tricycle rides.',
        'For deliveries, the delivery fee and the price of the order are shown before you confirm.',
        'Always ask for and keep your receipt.',
      ]} />

      <H n={++n}>Extra pickup fee</H>
      <P>Sometimes the nearest driver is far from your pickup point. A driver who is at least 1 km away may ask for an extra pickup fee before accepting, up to the limit shown in the app (now ₱50).</P>
      <UL items={[
        'You see the amount first. You choose to agree or decline.',
        'If you decline, or don’t answer in time, the request ends. You get no strike for declining.',
        'If you agree, the extra fee is added to the fare you pay the driver in cash.',
        'A driver must not ask for more than the amount you agreed to in the app.',
      ]} />

      <H n={++n}>Cancellations, no-shows and strikes</H>
      <P>Fake and careless bookings waste a driver's time and fuel. So:</P>
      <UL items={[
        'You can cancel for free within 2 minutes of booking, or if the driver is more than 15 minutes late.',
        'A cancel after a driver accepted (outside those cases) counts as a strike.',
        'If you are not at the pickup point and the driver waited there at least 5 minutes, the driver can report a no-show. The app checks the driver’s location. A no-show counts as a strike.',
        'Strikes pause booking for a while: 3 strikes in 7 days pause booking for 30 minutes, 5 strikes for 24 hours. 8 strikes in 30 days send the account to our staff for review, and booking stays paused until they clear it. New accounts reach each step one strike sooner.',
        'Booking with a fake location app is refused, and repeated tries put the account on hold.',
      ]} />
      <P>These numbers may change. The app always shows the rules that apply.</P>

      <H n={++n}>Safety and SOS</H>
      <UL items={[
        'Press SOS only in a real emergency. It alerts the LazeePH safety monitor on duty and shares your location and your emergency contact with responders.',
        'If you press SOS by mistake, cancel it right away in the app.',
        'False alarms are recorded. Repeated or deliberate false alarms can lead to suspension, and may be reported to the authorities.',
        'You can share a ride with trusted contacts so they can follow it live.',
        'Our safety tools help, but they do not replace your own care and the help of the police or emergency services.',
      ]} />

      <H n={++n}>How to behave</H>
      <P>You must not:</P>
      <UL items={[
        'Harass, threaten, discriminate against or hurt anyone, or damage a vehicle.',
        'Make fake bookings or orders, or use someone else’s account or number.',
        'Use fake GPS or mock location apps, or a rooted or modified phone to get around our checks.',
        'Use the app for anything illegal, including carrying illegal goods.',
        'Post false ratings or reports, or share another person’s personal data outside the trip or order.',
        'Copy, scrape or attack the app or its servers.',
      ]} />

      <H n={++n}>Tricycle drivers</H>
      <UL items={[
        'You must be approved by LazeePH, with a valid driver’s licence, franchise (MTOP) and registered tricycle.',
        'Keep your documents up to date. Drive safely and follow traffic laws and city rules.',
        'Charge only the city fare, plus any extra pickup fee or stop fee the passenger agreed to in the app.',
        'Go online only when you can take rides. Accept only rides you will do.',
        'Keep passengers’ names, numbers and addresses private. Use them only for the trip.',
      ]} />

      <H n={++n}>Delivery riders</H>
      <UL items={[
        'You must have your own valid LTO driver’s licence and the OR and CR of the vehicle you use, and pass the live face check.',
        'Your rider account works on one phone. Changing phones needs a new face check.',
        'Buy only what the customer asked for, give them the real receipt amount, and hand over orders and parcels in good condition.',
        'LazeePH charges a job fee for each delivery job (now ₱5, never more than that job’s delivery fee). Fees are billed weekly. If a bill is not paid within 7 days after the week ends, the account is paused until it is paid.',
        'When prepaid fee credits are available, they can be used only to pay LazeePH job fees. They cannot be cashed out, refunded as cash or sent to anyone.',
        'Keep customers’ addresses and numbers private.',
      ]} />

      <H n={++n}>Stores</H>
      <UL items={[
        'Give true business details and keep the permits your business needs.',
        'Keep your menu, prices, photos and opening hours correct. Prepare food safely.',
        'LazeePH charges a commission on food sales made through the app (now 10%). It is billed weekly. If a bill is not paid within 7 days after the week ends, the store is paused until it is paid.',
        'Honour the promos you create. You pay for the discount of your own promos.',
      ]} />

      <H n={++n}>Promos and vouchers</H>
      <UL items={[
        'Promos are paid for by the store that runs them, or by LazeePH when LazeePH runs them.',
        'Each promo has its own rules (minimum order, dates, limits). They are shown in the app.',
        'Promos have no cash value and cannot be sold or exchanged for cash.',
        'We can cancel a promo, or take back its value, if it was abused (for example with many accounts).',
      ]} />

      <H n={++n}>Ratings and reports</H>
      <P>Be honest and fair in ratings and reports. We may remove content that is false, abusive or shares personal data. We use ratings and reports to keep the service safe.</P>

      <H n={++n}>Suspension and closing accounts</H>
      <P>We may pause, limit or close an account that breaks these Terms, puts people at risk, uses fake locations or documents, does not pay its bills, or when the law requires it. When we can, we tell you why. You can ask us to review the decision by contacting us.</P>

      <H n={++n}>Limits of our responsibility</H>
      <UL items={[
        'We work to keep LazeePH running, but it can be slow, stop for a while, or have errors.',
        'Drivers, riders and stores are responsible for their own rides, deliveries and goods. As far as the law allows, LazeePH is not liable for their acts, or for indirect losses such as lost income.',
        'Nothing in these Terms takes away rights you have under Philippine law, including the Consumer Act of the Philippines, or limits liability that the law does not allow to be limited.',
      ]} />

      <H n={++n}>Changes to these Terms</H>
      <P>We may update these Terms. If a change is important, we tell you in the app before it applies. If you keep using LazeePH after that, the new Terms apply.</P>

      <H n={++n}>Governing law</H>
      <P>These Terms follow the laws of the Republic of the Philippines. We will first try to settle any problem with you directly. If we can't, the courts of {OWNER.venue} will decide, unless the law gives you the right to choose another court.</P>

      <H n={++n}>Contact us</H>
      <Contact />
    </>
  )
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Privacy Policy                                                                                                */
/* LAWYER REVIEW: this document must be reviewed by a lawyer admitted in the Philippines (and the DPO) before    */
/* launch. Also register the DPO and, if required, the processing systems with the National Privacy Commission.  */
/* If analytics (e.g. PostHog) or another email provider (e.g. Resend) are added, list them under "Who we share  */
/* it with" and raise LEGAL_VERSION.                                                                             */
/* ------------------------------------------------------------------------------------------------------------ */
function Privacy({ city }: { city: string }) {
  let n = 0
  return (
    <>
      <div className="mt-2 rounded-2xl bg-brand-50 p-4 text-ink">
        <p className="font-semibold">In short</p>
        <UL items={[
          'We collect what we need to give you rides and deliveries and keep everyone safe.',
          'We never sell your personal data.',
          'IDs, licences, selfies and face data are stored encrypted and seen only by authorised staff.',
          'You can see, correct or delete your data. You can delete your account in the app.',
        ]} />
      </div>

      <P>This policy explains how LazeePH collects, uses, shares and protects personal data, following the Data Privacy Act of 2012 (Republic Act No. 10173) and its rules. It applies to the LazeePH app, the LazeePH Partner app and the LazeePH website.</P>

      <H n={++n}>Who we are</H>
      <P>{OWNER.business} runs LazeePH in {city} and is the personal information controller for the data described here.</P>

      <H n={++n}>What we collect</H>
      <H3>Everyone who signs in</H3>
      <UL items={[
        'Mobile number (you sign in with a code we text to it).',
        'Sign-in records: date and time, IP address and the type of phone or browser, for security.',
        'A random ID for your app install and a notification token, so we can send you alerts.',
        'If you link Google, Facebook or Apple: an account ID from them, and the name and email they share. We never get your password.',
        'If you turn on fingerprint or face sign-in: your phone checks your fingerprint or face. We never receive it. We only keep a sign-in key for that phone.',
      ]} />
      <H3>Passengers and customers</H3>
      <UL items={[
        'Name, birthdate (to confirm you are 13 or older), and email if you add one.',
        'An emergency contact and trusted contacts, if you add them. Saved places, if you save them.',
        'Pickup and drop-off points, and your location while you book and during a ride or delivery.',
        'Trip and order records: date, time, places, distance, fare or price, driver, rider or store.',
        'Chat messages with your driver, rider or store. Ratings and safety reports you make.',
        'SOS alerts and your location while an SOS is open.',
        'Photos you send for an order, such as a prescription for a pharmacy order.',
        'Whether you want deal alerts (off unless you turn it on).',
      ]} />
      <H3>Tricycle drivers</H3>
      <UL items={[
        'From your driver application: full name, mobile number, home address, barangay, your photo, driver’s licence number and expiry, plate, body and franchise (MTOP) numbers, vehicle details and photo, and the documents you upload.',
        'Your location every few seconds while you are online, and whether your phone reports a fake (mock) location.',
        'Trips, ratings, reports and strikes.',
      ]} />
      <H3>Delivery riders</H3>
      <UL items={[
        'Name, mobile number, valid ID type and number, and a photo of your ID.',
        'Photos of your driver’s licence and of the OR and CR of your vehicle.',
        'Pictures from the live face check, and face data: a set of numbers that describes your face, made from those pictures. This is sensitive personal information. We process it only with your consent.',
        'A scrambled (hashed) form of your phone’s app ID, so your rider account works on one phone only.',
        'Your location every few seconds while you are online, whether it is a fake (mock) location, and whether the phone is rooted.',
        'Jobs, receipts and parcel photos you take, ratings, job fees and bills.',
      ]} />
      <H3>Stores</H3>
      <UL items={[
        'Business name, address and map location, owner name and contact details.',
        'Menu, prices, photos, opening hours, promos, orders and sales totals (to work out the commission).',
      ]} />

      <H n={++n}>Why we use it</H>
      <UL items={[
        <><b>To give you the service</b>: match you with a driver, rider or store, show the route and fare, let you chat, and keep a record of every trip and order.</>,
        <><b>For safety</b>: SOS, trip sharing, checking that drivers are verified and riders are who they say they are, and finding fake locations.</>,
        <><b>To stop fraud and abuse</b>: fake bookings, no-shows, one account per person, fake documents.</>,
        <><b>For billing</b>: store commissions and rider job fees.</>,
        <><b>To contact you</b>: sign-in codes, trip and order updates, email confirmation and receipts, and answers to your questions.</>,
        <><b>To follow the law</b> and answer lawful requests from the authorities.</>,
        <><b>For deals</b>: only if you turned on deal alerts. You can turn them off any time.</>,
      ]} />
      <P>We use your data because it is needed for our agreement with you (these services), because the law requires it, for our legitimate interest in keeping LazeePH safe and free of fraud, or because you gave your consent. We ask for consent for face data and documents before we collect them. You can withdraw consent; for riders this means you can no longer take jobs.</P>
      <P>We also look at totals (for example, number of trips per day) to run the business. Our business assistant tool runs on LazeePH's own computer and sees only totals and rates, never names, numbers, addresses, documents or chats.</P>

      <H n={++n}>Who we share it with</H>
      <UL items={[
        <><b>The other people in your trip or order.</b> Your driver or rider sees your name and pickup point. You and your driver or rider see each other’s mobile number only while the trip is active. A store sees what it needs to prepare your order.</>,
        <><b>People you choose.</b> Trusted contacts you share a ride with can follow it live until it ends.</>,
        <><b>In an emergency.</b> When you press SOS, the LazeePH safety monitor on duty and responders get your location, trip details and emergency contact.</>,
        <><b>Service providers</b> who work for us and may use the data only for that work: a text message (SMS) provider for sign-in codes (Semaphore); an email delivery provider (Brevo) for emails; Google Firebase Cloud Messaging and your browser’s push service for notifications; map services built on OpenStreetMap (OpenFreeMap for map images, OSRM for routes, Nominatim and Photon for address search), which receive map locations or search words and your IP address but not your name; Google, Facebook or Apple if you sign in with them; and our hosting provider. {/* TODO(owner): name the hosting provider. */}</>,
        <><b>Authorities</b>, when the law requires it or to protect someone’s life or safety.</>,
      ]} />
      <P>We do not sell your personal data. Sponsored cards in the app are shown to everyone in an area; they are not based on your personal data, and advertisers get only totals (how many times a card was seen or tapped).</P>
      <P>Face checks and document checks run on LazeePH’s own server. Your face data is not sent to any other company.</P>

      <H n={++n}>How long we keep it</H>
      <UL items={[
        'Sign-in codes: 1 day.',
        'Chat messages of a finished trip, and the location trail of a closed SOS: 90 days.',
        'Order chat and Pabakal receipts: 180 days.',
        'Padala parcel photos: 30 days after delivery. Prescription photos: 30 days.',
        'Documents of a rejected rider application: 90 days.',
        'In-app notices: 60 days after you read them, and never more than 180 days.',
        'Sign-in history and security logs: up to 1 year.',
        'SOS incident records: kept as evidence.',
        'Trip, order and billing records: kept as transaction records, as the law requires. When you delete your account, your name and number are removed from them.',
        'Approved driver records: while your driver account is open, and as the law requires.',
        'Everything else: while your account is open.',
      ]} />

      <H n={++n}>Deleting your account</H>
      <P>Go to Account, then Delete account. First finish or cancel any open trip or order. When you delete:</P>
      <UL items={[
        'You are signed out everywhere at once.',
        'Your name, mobile number, email, birthdate, emergency contact, saved places and linked Google, Facebook or Apple accounts are erased.',
        'Trusted-contact links, notification tokens and fingerprint sign-in are removed.',
        'A rider’s documents, photos and face data are deleted. A driver’s ID photo is deleted.',
        'Trip and order records stay, without your name or number.',
        'Exception: if a rider account was suspended for safety, its face data (without photos) is kept encrypted for 1 year, only to stop the same person opening a new account under another number.',
      ]} />

      <H n={++n}>How we protect it</H>
      <UL items={[
        'IDs, licences, OR/CR, selfies, receipts, parcel photos and prescriptions are stored encrypted (AES-256). Face data is encrypted too.',
        'Only authorised staff can open documents, and every view is logged.',
        'Staff accounts need two-step sign-in. Data travels over encrypted connections (HTTPS).',
        'The apps check for fake locations and rooted phones.',
      ]} />
      <P>No system is perfectly safe. If a breach puts you at real risk, we will tell you and the National Privacy Commission as the law requires.</P>

      <H n={++n}>Your rights</H>
      <P>Under the Data Privacy Act you have the right to:</P>
      <UL items={[
        <><b>Be informed</b> about how your data is used (this policy).</>,
        <><b>Access</b>: get a copy of your personal data.</>,
        <><b>Correct</b> data that is wrong. You can change most details yourself in Account.</>,
        <><b>Erase or block</b> data, including by deleting your account.</>,
        <><b>Object</b> to processing, and withdraw consent, for example for deal alerts or face data.</>,
        <><b>Data portability</b>: get your data in a common electronic format.</>,
        <><b>Damages</b>, if you were harmed by wrong use of your data.</>,
        <><b>Complain</b> to the National Privacy Commission (privacy.gov.ph).</>,
      ]} />
      <P>To use these rights, contact our Data Protection Officer (below). We may ask you to prove who you are first, to protect your data.</P>

      <H n={++n}>Children</H>
      <P>LazeePH is for people 13 years old and over. We don't knowingly collect data from children under 13. If you think a child under 13 has an account, contact us and we will delete it. Drivers, riders and store owners must be adults.</P>

      <H n={++n}>Phone permissions</H>
      <UL items={[
        <><b>Location</b>: to find your pickup point, show where your driver or rider is, and for SOS. Drivers and riders share location while online.</>,
        <><b>Camera</b>: for document photos, the face check, receipts and parcel photos.</>,
        <><b>Notifications</b>: for trip, order and safety alerts.</>,
        <><b>Fingerprint or face unlock</b>: only if you turn on quick sign-in. Checked by your phone.</>,
      ]} />
      <P>You can turn permissions off in your phone settings. Some features will not work without them.</P>

      <H n={++n}>Changes to this policy</H>
      <P>We may update this policy. The date and version at the top show the latest one. If a change is important, we tell you in the app first, and ask for your consent again when the law requires it.</P>

      <H n={++n}>Contact us</H>
      <Contact />
    </>
  )
}

/* ------------------------------------------------------------------------------------------------------------ */
/* End User License Agreement (LazeePH app ph.klik.app and LazeePH Partner app ph.klik.partner)                   */
/* LAWYER REVIEW: this document must be reviewed by a lawyer admitted in the Philippines before launch.          */
/* ------------------------------------------------------------------------------------------------------------ */
function Eula() {
  let n = 0
  return (
    <>
      <P>This agreement is between you and LazeePH for the LazeePH app and the LazeePH Partner app (the "apps"). By installing or using an app, you agree to it. The Terms of Service and the Privacy Policy also apply.</P>

      <H n={++n}>Your licence</H>
      <P>LazeePH gives you a personal, limited, non-exclusive, non-transferable licence to install and use the apps on phones you own or control, only to use LazeePH services. You may not sell, rent or give this licence to anyone else.</P>

      <H n={++n}>Who owns the apps</H>
      <P>LazeePH and its licensors own the apps, the LazeePH name, the sloth logo and all content in the apps. This agreement gives you a licence to use them, not ownership.</P>

      <H n={++n}>What you may not do</H>
      <UL items={[
        'Copy, change, or make new versions of the apps.',
        'Reverse engineer, decompile or take apart the apps, except where the law allows it.',
        'Use fake GPS, mock location apps, or tools that hide or change your location.',
        'Use a rooted, jailbroken or modified phone or app to get around security checks.',
        'Use bots, scripts, auto-clickers or other automation to book, accept jobs or use the apps.',
        'Get into parts of the apps or servers you are not allowed to, or overload or attack them.',
        'Remove copyright notices or pretend to be LazeePH.',
      ]} />

      <H n={++n}>Updates</H>
      <P>We update the apps to fix problems, improve safety and add features. Some updates are required: an old version may stop working until you update. Updates are covered by this agreement.</P>

      <H n={++n}>Third-party services</H>
      <P>The apps use services from other companies. Their own terms apply to them:</P>
      <UL items={[
        'Google Play and Google Play services (installing and updating the Partner and passenger apps on Android).',
        'Google Firebase Cloud Messaging (notifications).',
        'Maps: map data © OpenStreetMap contributors, map images from OpenFreeMap, routes from OSRM, address search from Nominatim and Photon.',
        'Google, Facebook and Apple sign-in, if you use them.',
      ]} />
      <P>Google, and any other app store, is not a party to this agreement and is not responsible for the apps or for support.</P>

      <H n={++n}>Open-source software</H>
      <P>The apps include open-source software. Its own licence terms apply to those parts.</P>

      <H n={++n}>Ending this agreement</H>
      <P>You can end this agreement at any time by deleting your account and uninstalling the apps. It ends on its own if you break it. We may also end it, or suspend your access, as the Terms of Service describe. When it ends, you must stop using the apps.</P>

      <H n={++n}>No warranty and limits</H>
      <P>The apps are provided "as is". As far as the law allows, LazeePH gives no other promises about them and is not liable for indirect losses from using them. Nothing here takes away rights you have under Philippine law.</P>

      <H n={++n}>Governing law</H>
      <P>This agreement follows the laws of the Republic of the Philippines.</P>

      <H n={++n}>Contact us</H>
      <Contact />
    </>
  )
}

/** The text of one legal document, with its title block. Used by the page and by the in-app sheets. */
export function LegalDoc({ doc, hideTitle = false }: { doc: LegalKey; hideTitle?: boolean }) {
  const { city } = useConfig()
  const place = city?.name || 'Kabankalan City'
  return (
    <article className="text-sm leading-relaxed text-ink-2">
      {!hideTitle && <h1 className="text-2xl font-bold leading-tight text-ink">{LEGAL_TITLES[doc]}</h1>}
      <p className="pt-1 text-xs text-ink-3">Last updated {UPDATED} · Version {LEGAL_VERSION}</p>
      {doc === 'terms' ? <Terms city={place} /> : doc === 'privacy' ? <Privacy city={place} /> : <Eula />}
    </article>
  )
}

const ICONS: Record<LegalKey, ReactNode> = {
  terms: <IconFile size={18} />,
  privacy: <IconShield size={18} />,
  eula: <IconFile size={18} />,
}

/** Public page: /legal/terms, /legal/privacy, /legal/eula. */
export default function Legal() {
  const { doc } = useParams()
  const navigate = useNavigate()
  const { city } = useConfig()
  useEffect(() => {
    if (isLegalKey(doc)) { document.title = `${LEGAL_TITLES[doc]} · ${city?.app_name || 'LazeePH'}`; window.scrollTo(0, 0) }
  }, [doc, city?.app_name])
  if (!isLegalKey(doc)) return <Navigate to="/legal/privacy" replace />
  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/'))
  return (
    <main className="min-h-full bg-paper pb-16">
      <header className="sticky top-0 z-10 border-b border-line bg-paper/90 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <button className="grid h-11 w-11 place-items-center rounded-full hover:bg-line" onClick={back} aria-label="Back"><IconBack size={22} /></button>
          <BrandLockup size={28} title={city?.app_name || 'LazeePH'} />
        </div>
        <nav className="mx-auto mt-2 flex max-w-2xl gap-2 overflow-x-auto px-1" aria-label="Legal documents">
          {ORDER.map((k) => (
            <Link key={k} to={`/legal/${k}`} replace aria-current={k === doc ? 'page' : undefined}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold ${k === doc ? 'bg-brand text-white' : 'text-ink-2 hover:bg-line'}`}>
              {ICONS[k]}{LEGAL_TITLES[k]}
            </Link>
          ))}
        </nav>
      </header>
      <div className="mx-auto max-w-2xl px-5 pt-6">
        <div className="card p-5 sm:p-8"><LegalDoc doc={doc} /></div>
        <p className="mt-6 flex items-center gap-2 text-xs text-ink-3"><IconMail size={16} />Questions about your data? Email {OWNER.email}</p>
      </div>
    </main>
  )
}
