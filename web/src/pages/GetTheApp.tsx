import { Link } from 'react-router-dom'
import { useConfig } from '../lib/config'
import { Sloth } from '../components/Brand'

/**
 * The website is for the people who manage LazeePH (admin console, stores, rider group owners). Booking a ride, ordering
 * and taking jobs happen only in the phone apps, where location and fake-GPS checks protect drivers and riders.
 */
export default function GetTheApp({ partner = false, rider = false }: { partner?: boolean; rider?: boolean }) {
  const { city } = useConfig()
  const name = partner ? `${city.app_name} Partner` : city.app_name
  if (rider) return <BecomeRider app={name} office={city.office.short_name} />
  return (
    <main className="grid min-h-full place-items-center bg-paper px-6 py-12 text-center">
      <div className="max-w-md">
        <Sloth size={72} className="mx-auto mb-5 shadow-float" />
        <h1 className="text-2xl font-bold">Use the {name} app</h1>
        <p className="mt-3 text-[15px] text-ink-3">
          {partner
            ? 'Drivers and riders take trips and jobs in the LazeePH Partner app on their phone. It checks your location so passengers and customers can trust where you are.'
            : 'Booking a Sakay and ordering Pabakal, Padala or food are done in the LazeePH app on your phone. It checks locations so drivers and riders are never sent to a fake address.'}
        </p>
        <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm text-ink-2 shadow-sm">Coming soon to Google Play and the App Store. Ask the {city.office.short_name} office for the test app in the meantime.</p>
        <p className="mt-6 text-sm text-ink-3">Managing LazeePH? <Link to="/admin" className="link">Admin console</Link> · <Link to="/store" className="link">Store dashboard</Link></p>
        <p className="mt-2 text-sm"><Link to="/" className="link">Back to home</Link></p>
      </div>
    </main>
  )
}

/**
 * Riders sign up only in the Partner app, never on the website: the app takes the document photos with the camera
 * and runs the live face check, which a website can't do safely.
 */
function BecomeRider({ app, office }: { app: string; office: string }) {
  const steps = [
    ['Install the ' + app + ' app', 'Coming soon to Google Play. Ask the ' + office + ' office for the test app in the meantime.'],
    ['Choose "Delivery rider"', 'Sign in with your mobile number. We text you a code.'],
    ['Take photos with your phone camera', "Your driver's licence, and the OR and CR of the motorcycle you will use. It can be registered to a family member or friend. Photos are taken in the app; gallery pictures can't be used."],
    ['Do the 15-second face check', 'Look at the camera and turn your head when asked. It matches you with your licence photo.'],
    ['Start taking jobs', 'When your face matches your licence and your documents are valid, you are approved right away.'],
  ]
  return (
    <main className="min-h-full bg-paper px-6 py-12">
      <div className="mx-auto max-w-lg">
        <Sloth size={72} className="mb-5 shadow-float" />
        <p className="eyebrow">Deliver with {app.replace(' Partner', '')}</p>
        <h1 className="mt-1 text-[28px] font-bold leading-tight">Become a rider</h1>
        <p className="mt-2 text-[15px] text-ink-3">Deliver Kaon orders, Pabakal and Padala on your own time. Sign-up is done in the {app} app on your phone, not on this website.</p>
        <ol className="mt-6 space-y-3">
          {steps.map(([t, d], i) => (
            <li key={t} className="flex gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-white">{i + 1}</span>
              <span><span className="block font-semibold">{t}</span><span className="mt-0.5 block text-sm text-ink-3">{d}</span></span>
            </li>
          ))}
        </ol>
        <section className="mt-6 rounded-2xl bg-white p-4 text-sm shadow-sm">
          <h2 className="font-semibold">What you need</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">
            <li>Your own LTO driver's licence, not expired (a student permit can't be used)</li>
            <li>The OR and CR of the motorcycle or tricycle, registration not expired</li>
            <li>An Android phone with a working front and back camera</li>
          </ul>
        </section>
        <p className="mt-6 text-sm"><Link to="/" className="link">Back to home</Link></p>
      </div>
    </main>
  )
}
