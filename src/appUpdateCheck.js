/**
 * Phát hiện có bản build MỚI trên server (so với bản đang chạy trong tab) để nhắc tải lại.
 *
 * App này thường mở liên tục cả ngày (POS quầy thu ngân) — code JS đã tải vào tab KHÔNG tự đổi khi
 * có deploy mới, chỉ cập nhật khi tab thực sự tải lại (F5 / đóng mở lại). Từng gặp thật: fix egress
 * đã lên `main` từ trưa nhưng tab mở từ sáng vẫn âm thầm chạy bản cũ suốt buổi chiều, không ai biết
 * để tải lại. Module này bù đúng chỗ thiếu đó bằng cách tự dò bản mới rồi báo cho người dùng.
 *
 * Cách dò: `index.html` KHÔNG bị Service Worker cache (xem public/sw.js — chỉ cache JS/CSS/font),
 * nên fetch lại `index.html` (no-store) rồi so tên file bundle JS chính (Vite tự đổi hash tên file
 * mỗi lần build) với bundle đang chạy trong tab — khác nhau tức là có bản mới trên server.
 *
 * Ưu tiên mạnh cho di động: timer nền dễ bị hệ điều hành tạm dừng khi app xuống nền/khoá màn hình,
 * nên KHÔNG chỉ dựa vào setInterval — luôn dò lại ngay khi tab/app trở lại foreground
 * (visibilitychange), đúng lúc người dùng thật sự "chuyển qua lại" — cộng thêm tín hiệu
 * `controllerchange` của Service Worker làm lớp báo tức thời khi trình duyệt hỗ trợ.
 */
import { useEffect, useRef, useState } from 'react'

const MODULE_SRC_RE = /<script[^>]*type=["']module["'][^>]*\ssrc=["']([^"']+)["']/i
// 15 phút — chỉ cần đủ để không bỏ lỡ nguyên ca làm việc nếu tab không hề rời foreground, khỏi
// cộng thêm request thường xuyên (bản thân index.html rất nhỏ, không đáng ngại về egress).
const CHECK_INTERVAL_MS = 15 * 60 * 1000
// Thấy lệch lần đầu chưa báo ngay: đợi rồi dò lại, phải lệch đúng bundle đó lần nữa mới báo.
// Lúc app vừa từ nền lên (điện thoại) mạng thường chưa ổn — phản hồi lạ/chập chờn không còn bật banner.
const CONFIRM_DELAY_MS = 20 * 1000

/** URL bundle JS chính đang chạy — main.jsx gán bằng `import.meta.url` (không phụ thuộc DOM). */
let entryScriptUrl = ''
export function setEntryScriptUrl(url) {
  entryScriptUrl = String(url || '')
}

/** Chỉ lấy tên file (vd. `index-CGPvRYRw.js`) — bỏ khác biệt tương đối/tuyệt đối, query, origin. */
function bundleFileName(src) {
  if (!src) return ''
  try {
    const path = new URL(src, window.location.href).pathname
    return path.slice(path.lastIndexOf('/') + 1)
  } catch {
    return ''
  }
}

function currentBundleFileName() {
  // Ưu tiên `import.meta.url` của entry: trình duyệt/webview (Zalo, Facebook, dịch trang, chế độ
  // tối của Samsung…) có thể chèn script vào DOM, nhưng không đổi được file JS đang thực thi.
  const fromEntry = bundleFileName(entryScriptUrl)
  if (/\.m?js$/i.test(fromEntry)) return fromEntry
  return bundleFileName(document.querySelector('script[type="module"][src]')?.getAttribute('src') || '')
}

function appRootUrl() {
  const base = import.meta.env.BASE_URL || '/'
  const normalized = base.endsWith('/') ? base : `${base}/`
  return new URL(normalized, window.location.origin)
}

/** Tên bundle trong index.html mới nhất trên server; '' nếu phản hồi không chắc là index.html của app. */
async function fetchLatestBundle() {
  const root = appRootUrl()
  const res = await fetch(`${root.href}?_upd=${Date.now()}`, { cache: 'no-store', credentials: 'same-origin' })
  if (!res.ok) return null
  // Bị chuyển hướng sang chỗ khác (wifi đăng nhập, trang chặn của nhà mạng…) → bỏ qua.
  if (res.url && new URL(res.url).origin !== window.location.origin) return null
  if (!/text\/html/i.test(res.headers.get('content-type') || '')) return null
  const html = await res.text()
  // Phải đúng là index.html của app này (có manifest PWA), không phải trang HTML nào khác.
  if (!/rel=["']manifest["']/i.test(html)) return null
  const src = html.match(MODULE_SRC_RE)?.[1] || ''
  const name = bundleFileName(src)
  if (!name) return null
  return { name, url: new URL(src, root).href }
}

/** Bundle mới phải thật sự có trên server (là JS, không phải index.html trả về do rewrite SPA). */
async function bundleExistsOnServer(url) {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' })
    if (!res.ok) return false
    return /javascript/i.test(res.headers.get('content-type') || '')
  } catch {
    return false
  }
}

/** @returns {boolean} true khi phát hiện bản mới trên server, khác bản đang chạy trong tab này. */
export function useAppUpdateAvailable() {
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const baselineRef = useRef('')
  const checkingRef = useRef(false)
  const foundRef = useRef(false)
  /** Lần dò trước đã thấy lệch: { name, at } — chờ xác nhận. */
  const pendingRef = useRef(null)

  useEffect(() => {
    baselineRef.current = currentBundleFileName()
    // Dev server (vite) trả `/src/main.jsx` cho cả hai phía — không bao giờ lệch, tự tắt ở dev.

    let confirmTimer = 0

    const check = async () => {
      if (checkingRef.current || foundRef.current || !baselineRef.current) return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      checkingRef.current = true
      try {
        const latest = await fetchLatestBundle()
        if (!latest) return // phản hồi không đáng tin — giữ nguyên trạng thái, lần sau dò lại
        if (latest.name === baselineRef.current) {
          pendingRef.current = null
          return
        }
        const pending = pendingRef.current
        if (pending && pending.name === latest.name && Date.now() - pending.at >= CONFIRM_DELAY_MS - 1000) {
          if (await bundleExistsOnServer(latest.url)) {
            foundRef.current = true
            setUpdateAvailable(true)
          } else {
            pendingRef.current = null
          }
          return
        }
        pendingRef.current = { name: latest.name, at: Date.now() }
        window.clearTimeout(confirmTimer)
        confirmTimer = window.setTimeout(() => {
          if (document.visibilityState === 'visible') check()
        }, CONFIRM_DELAY_MS)
      } catch {
        /* mất mạng / offline — bỏ qua, lần dò sau thử lại */
      } finally {
        checkingRef.current = false
      }
    }

    const firstTimer = window.setTimeout(check, 8000) // đợi app ổn định, khỏi cộng dồn lúc mới mở

    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') check()
    }, CHECK_INTERVAL_MS)

    // `controllerchange` KHÔNG đồng nghĩa có bản mới (cũng nổ khi SW lần đầu `clients.claim()`
    // trang — rất hay gặp trên điện thoại). Chỉ coi là gợi ý dò lại `index.html`.
    let onControllerChange
    if ('serviceWorker' in navigator) {
      onControllerChange = () => {
        check()
      }
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    }

    return () => {
      window.clearTimeout(firstTimer)
      window.clearTimeout(confirmTimer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      if (onControllerChange) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      }
    }
  }, [])

  return updateAvailable
}
