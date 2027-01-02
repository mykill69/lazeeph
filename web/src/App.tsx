import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { ConfigProvider } from './lib/config'
import { appVariant, isNative } from './lib/native'
import Home from './pages/Home'
import { PathSkeleton } from './components/Skeleton'
import Verify from './pages/Verify'
import InAppBanner from './components/InAppBanner'
import Apply from './pages/Apply'
import PermissionGate from './components/PermissionGate'
import GetTheApp from './pages/GetTheApp'

// Each app is its own chunk: passengers never download the admin console.
const PassengerApp = lazy(() => import('./pages/passenger/PassengerApp'))
const DriverApp = lazy(() => import('./pages/driver/DriverApp'))
const AdminApp = lazy(() => import('./pages/admin/AdminApp'))
const StoreApp = lazy(() => import('./pages/store/StoreApp'))
const RiderApp = lazy(() => import('./pages/rider/RiderApp'))
const Partner = lazy(() => import('./pages/Partner'))
// Terms, Privacy Policy and EULA: public on the website and inside both apps (Google Play needs the privacy URL).
const Legal = lazy(() => import('./pages/Legal'))


/** Notification taps in the store apps arrive as a 'klik:navigate' event with the in-app path. */
function NativeLinks() {
  const navigate = useNavigate()
  useEffect(() => {
    const go = (e: Event) => navigate((e as CustomEvent<string>).detail || '/')
    window.addEventListener('klik:navigate', go)
    return () => window.removeEventListener('klik:navigate', go)
  }, [navigate])
  return null
}

export default function App() {
  // The store apps open straight into their app; the admin console stays web-only.
  const start = appVariant === 'passenger' ? <Navigate to="/ride" replace /> : appVariant === 'partner' ? <Partner /> : <Home />
  return (
    <ConfigProvider>
      <PermissionGate>
      <BrowserRouter basename={import.meta.env.VITE_BASENAME ?? '/klik'}>
        {isNative && <><NativeLinks /><InAppBanner /></>}
        <Suspense fallback={<PathSkeleton />}>
          <Routes>
            <Route path="/" element={start} />
            {/* Bookings, orders and jobs are app-only; the website keeps the dashboards for managing (store, admin). */}
            {appVariant !== 'partner' && <Route path="/ride/*" element={isNative ? <PassengerApp /> : <GetTheApp />} />}
            {appVariant !== 'passenger' && <>
              <Route path="/drive/*" element={isNative ? <DriverApp /> : <GetTheApp partner />} />
              <Route path="/apply" element={<Apply />} />
              <Route path="/store/*" element={<StoreApp />} />
              <Route path="/rider/*" element={isNative ? <RiderApp /> : <GetTheApp partner rider />} />
            </>}
            <Route path="/verify/:token" element={<Verify />} />
            <Route path="/legal/:doc" element={<Legal />} />
            {!isNative && <Route path="/admin/*" element={<AdminApp />} />}
            <Route path="*" element={start} />
          </Routes>
        </Suspense>
      </BrowserRouter>
      </PermissionGate>
    </ConfigProvider>
  )
}
