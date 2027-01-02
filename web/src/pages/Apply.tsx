import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { shrinkPhotos } from '../lib/images'
import { useConfig } from '../lib/config'
import { Banner, Spinner } from '../components/ui'
import { LegalLink } from '../components/LegalSheet'

function Field({ errors, name, label, type = 'text', required = true, hint, ...rest }: { errors: Record<string, string[]>; name: string; label: string; type?: string; required?: boolean; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
return (
  <div>
    <label htmlFor={name} className="label">{label}{!required && <span className="font-normal text-ink-3"> (optional)</span>}</label>
    <input id={name} name={name} type={type} required={required} aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `${name}-err` : undefined}
      className={type === 'file' ? 'block w-full text-sm text-ink-3 file:mr-3 file:rounded-[10px] file:border file:border-solid file:border-line-2 file:bg-white file:px-4 file:py-2.5 file:font-semibold file:text-ink hover:file:bg-paper' : 'field'} {...rest} />
    {hint && !errors[name] && <p className="mt-1 text-xs text-ink-3">{hint}</p>}
    {errors[name] && <p id={`${name}-err`} className="mt-1 text-sm text-sos">{errors[name][0]}</p>}
  </div>
)
}

/** Public driver accreditation application. Files are stored privately and reviewed by the city office. */
export default function Apply() {
  const { city } = useConfig()
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<{ reference: string; message: string } | null>(null)

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true); setErr(null); setErrors({})
    const form = e.currentTarget
    try {
      const fd = await shrinkPhotos(new FormData(form))
      fd.set('city', city.slug)
      setDone(await api('/driver-applications', { body: fd })); window.scrollTo(0, 0) }
    catch (e: any) { setErr(e.message); setErrors(e.errors || {}) }
    finally { setBusy(false) }
  }

  if (done) return (
    <main className="grid min-h-full place-items-center bg-paper px-6">
      <div className="w-full max-w-sm">
        <p className="eyebrow text-brand-700">Received</p>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight">Application submitted</h1>
        <p className="mt-2 text-ink-2">{done.message}</p>
        <div className="mt-6 rounded-2xl border border-line bg-white p-4">
          <p className="text-xs text-ink-3">Your reference number</p>
          <p className="mt-1 font-mono text-xl font-semibold tracking-wide">{done.reference}</p>
        </div>
        <Link to="/" className="btn-ghost mt-6 w-full">Back to home</Link>
      </div>
    </main>
  )

  return (
    <main className="min-h-full bg-paper pb-16">
      <header className="sticky top-0 z-10 border-b border-line bg-paper/95 px-5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <p className="font-semibold">Driver application</p>
          <Link to="/" className="text-sm font-semibold text-ink-3 hover:text-ink">Close</Link>
        </div>
      </header>
      <form onSubmit={submit} className="mx-auto max-w-xl space-y-8 px-5 pt-8" noValidate={false}>
        <div>
          <p className="eyebrow">{city.app_name} · {city.name}</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-tight">Apply to drive</h1>
        </div>
        <Banner>Only drivers checked and approved by LazeePH can accept bookings. Bring the original documents when LazeePH contacts you.</Banner>
        {city.driver_requirements.length > 0 && (
          <section>
            <h2 className="border-b border-line pb-2 font-semibold">Requirements</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">{city.driver_requirements.map((r) => <li key={r}>{r}</li>)}</ul>
          </section>
        )}
        <section className="space-y-4">
          <h2 className="border-b border-line pb-2 font-semibold">Personal information</h2>
          <Field errors={errors} name="full_name" label="Full name" autoComplete="name" />
          <Field errors={errors} name="phone" label="Mobile number" type="tel" autoComplete="tel" hint="This number will be used to sign in to the driver app." />
          <Field errors={errors} name="address" label="Home address" autoComplete="street-address" />
          <div>
            <label htmlFor="barangay_id" className="label">Barangay</label>
            <select id="barangay_id" name="barangay_id" className="field" defaultValue="">
              <option value="">Select barangay</option>
              {city.barangays.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <Field errors={errors} name="photo" label="Your photo (face clearly visible)" type="file" accept="image/*" capture="user" />
        </section>
        <section className="space-y-4">
          <h2 className="border-b border-line pb-2 font-semibold">Driver's license</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field errors={errors} name="license_no" label="License number" />
            <Field errors={errors} name="license_expiry" label="Expiry date" type="date" />
          </div>
        </section>
        <section className="space-y-4">
          <h2 className="border-b border-line pb-2 font-semibold">Tricycle & franchise</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field errors={errors} name="plate_no" label="Plate number" />
            <Field errors={errors} name="body_no" label="Body number" required={false} />
            <Field errors={errors} name="franchise_no" label="Franchise / MTOP number" />
            <Field errors={errors} name="franchise_expiry" label="Franchise expiry" type="date" required={false} />
            <Field errors={errors} name="vehicle_make" label="Motorcycle make & model" required={false} />
            <Field errors={errors} name="vehicle_color" label="Color" required={false} />
          </div>
          <Field errors={errors} name="vehicle_photo" label="Photo of the tricycle (plate visible)" type="file" accept="image/*" capture="environment" />
          <Field errors={errors} name="documents[]" label="Supporting documents" type="file" accept="image/*,application/pdf" multiple required={false} hint="Up to 6 files: license, OR/CR, MTOP, clearances (JPG, PNG or PDF, max 6 MB each)." />
        </section>
        {err && <Banner tone="error">{err}</Banner>}
        <div className="text-sm text-ink-2">
          By submitting, you agree to the <LegalLink doc="terms" /> and confirm you have read the <LegalLink doc="privacy" />, including how
          your documents and photos are used.
        </div>
        <button className="btn-ink w-full" disabled={busy}>{busy ? <Spinner /> : 'Submit application'}</button>
        <p className="text-center text-xs text-ink-3">Your documents are visible only to authorized LazeePH staff.</p>
      </form>
    </main>
  )
}
