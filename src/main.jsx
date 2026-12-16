import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import CostAdjustCreatePage from './CostAdjustCreatePage.jsx'
import DoanhThuPage from './DoanhThuPage.jsx'
import StockCheckCreatePage from './StockCheckCreatePage.jsx'
import { clearCatalogBrowserCacheOnBoot } from './catalogCachePurgeBoot.js'
import { CatalogProvider } from './CatalogProvider.jsx'
import { NotificationsProvider } from './NotificationsProvider.jsx'
import { registerPwaServiceWorker } from './pwaRegister.js'
import { startEgressMonitorFlushing } from './egressMonitor.js'
import { setEntryScriptUrl } from './appUpdateCheck.js'

// Bundle JS đang chạy (để so với bản trên server — xem appUpdateCheck.js).
setEntryScriptUrl(import.meta.url)

/** Lớp 1: chặn Chrome Help — chỉ preventDefault, không stopPropagation (React vẫn nhận F1). */
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    function (e) {
      if (e.key === 'F1') {
        e.preventDefault()
      }
    },
    { capture: true }
  )
}

function appRouterBasename() {
  const raw = import.meta.env.BASE_URL || '/'
  if (raw === '/') return undefined
  return raw.replace(/\/$/, '') || undefined
}

/**
 * Dev (vite dev server): KHÔNG dùng Service Worker. SW cache-first giữ lại file nguồn `/src/*.js` và
 * `/node_modules/.vite/deps/*` cũ → trang lẫn 2 bản React ("Invalid hook call", màn hình đen).
 * Gỡ SW + xóa cache cũ rồi tải lại 1 lần. Viết thẳng ở đây (file .jsx không bị SW cache).
 * @returns {Promise<boolean>} true nếu đã yêu cầu tải lại trang
 */
async function devDisableServiceWorker() {
  if (!import.meta.env.DEV || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    const regs = await navigator.serviceWorker.getRegistrations()
    const hadController = !!navigator.serviceWorker.controller
    await Promise.all(regs.map((r) => r.unregister()))
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.startsWith('bhpt-')).map((k) => caches.delete(k)))
    }
    if (hadController) {
      window.location.reload()
      return true
    }
  } catch (err) {
    console.warn('[dev] Không gỡ được Service Worker:', err)
  }
  return false
}

async function boot() {
  if (await devDisableServiceWorker()) return
  await clearCatalogBrowserCacheOnBoot()
  if (!import.meta.env.DEV) registerPwaServiceWorker()
  startEgressMonitorFlushing()
  const el = document.getElementById('root')
  if (!el) return
  createRoot(el).render(
    <StrictMode>
      <CatalogProvider>
        <NotificationsProvider>
          <BrowserRouter basename={appRouterBasename()}>
            <Routes>
              <Route path="admin/goods" element={<App />} />
              <Route path="admin/inventory" element={<App />} />
              <Route path="dieu-chinh-gia/tao-moi" element={<CostAdjustCreatePage />} />
              <Route path="kiem-hang/tao-moi" element={<StockCheckCreatePage />} />
              <Route path="nhap-hang/tao-moi" element={<App standaloneInboundCreate />} />
              <Route path="doanh-thu" element={<DoanhThuPage />} />
              <Route path="*" element={<App />} />
            </Routes>
          </BrowserRouter>
        </NotificationsProvider>
      </CatalogProvider>
    </StrictMode>,
  )
}

boot()
