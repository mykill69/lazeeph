import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, ApiError } from '../lib/api'
import { Avatar, Spinner } from '../components/ui'
import { IconStar } from '../components/icons'
import { dateTime } from '../lib/format'

export default function Verify() {
  const { token } = useParams()
  const [data, setData] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    api(`/verify/${token}`).then(setData).catch((e: ApiError) => { setErr(e.data?.message || e.message) })
  }, [token])

  if (!data && !err) return <div className="grid h-full place-items-center"><Spinner className="h-6 w-6 text-ink-3" /></div>
  const valid = data?.valid
  return (
    <main className="min-h-full bg-paper px-5 pb-10 pt-[max(2rem,env(safe-area-inset-top))]">
      <div className="mx-auto max-w-sm">
        <p className="eyebrow">Driver verification</p>
        <div className={`mt-3 rounded-2xl border-l-4 bg-white p-6 shadow-card ${valid ? 'border-l-brand' : 'border-l-sos'}`} role="status">
          <p className={`t-caption font-bold uppercase tracking-eyebrow ${valid ? 'text-brand-700' : 'text-sos'}`}>{valid ? 'Valid' : 'Not valid'}</p>
          <p className="mt-1 text-2xl font-semibold leading-tight">{err ? 'Not a registered driver' : data.status_label}</p>
          <p className="mt-1 text-sm text-ink-3">{err ?? `Checked live, ${dateTime(data.checked_at)}`}</p>
        </div>
        {data && (
          <div className="card mt-3 p-6">
            <div className="flex items-center gap-4">
              <Avatar name={data.driver.name} src={data.driver.photo_url} size={72} />
              <div className="min-w-0">
                <p className="text-lg font-semibold">{data.driver.name}</p>
                <p className="font-mono text-sm text-ink-2">{data.driver.driver_code}</p>
                {data.driver.rating_count > 0 && <p className="mt-0.5 text-sm text-ink-3"><span className="inline-flex items-center gap-1"><IconStar filled size={14} className="-mt-px inline-block align-middle text-accent-700" />{data.driver.rating_avg.toFixed(1)}</span> from {data.driver.rating_count} ratings</p>}
              </div>
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4 text-sm">
              <div><dt className="text-ink-3">Plate no.</dt><dd className="font-mono font-semibold">{data.driver.plate_no ?? '—'}</dd></div>
              <div><dt className="text-ink-3">Body no.</dt><dd className="font-semibold">{data.driver.body_no ?? '—'}</dd></div>
              <div><dt className="text-ink-3">Franchise</dt><dd className="font-semibold">{data.driver.franchise_no}</dd></div>
              <div><dt className="text-ink-3">Approved</dt><dd className="font-semibold">{data.accredited_at}</dd></div>
              <div className="col-span-2"><dt className="text-ink-3">Vehicle</dt><dd className="font-semibold">{data.driver.vehicle ?? '—'}</dd></div>
            </dl>
            {data.issues?.length > 0 && <ul className="mt-4 space-y-1 rounded-xl bg-sos-soft p-3 text-sm text-sos-dark">{data.issues.map((i: string) => <li key={i}>{i}</li>)}</ul>}
            <p className="mt-6 text-xs text-ink-3">Verified by LazeePH, {data.city.name}.</p>
          </div>
        )}
        {!valid && <p className="mt-4 text-sm text-ink-2">Do not ride with an unverified driver. Report it to LazeePH in the app.</p>}
      </div>
    </main>
  )
}
