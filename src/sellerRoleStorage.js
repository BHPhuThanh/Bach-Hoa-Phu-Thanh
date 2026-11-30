/** Đồng bộ vai trò POS giữa các tab (Admin / Nhân viên) — không thay thế xác thực máy chủ */

export const POS_ACTIVE_SELLER_STORAGE_KEY = 'csv-preview-pos-active-seller-id-v1'

export function readStoredSellerId() {
  try {
    const v = localStorage.getItem(POS_ACTIVE_SELLER_STORAGE_KEY)
    if (v === 'admin' || v === 'staff') return v
  } catch {
    /* ignore */
  }
  return null
}

export function writeStoredSellerId(id) {
  try {
    if (id === 'admin' || id === 'staff') {
      localStorage.setItem(POS_ACTIVE_SELLER_STORAGE_KEY, id)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('csv-preview-seller-role-changed'))
      }
    }
  } catch {
    /* ignore */
  }
}

function absUrlUnderBase(slug) {
  const base = import.meta.env.BASE_URL || '/'
  const root = new URL(base, window.location.href)
  const prefix = root.pathname.replace(/\/$/, '')
  const path = `${prefix}/${slug}`.replace(/\/+/g, '/')
  return `${root.origin}${path}`
}

/** URL tuyệt đối tới trang báo cáo (tôn trọng import.meta.env.BASE_URL). */
export function getDoanhThuAbsUrl() {
  return absUrlUnderBase('doanh-thu')
}

/** Màn tạo phiếu điều chỉnh giá vốn — tab mới. */
export function getCostAdjustCreateAbsUrl() {
  return absUrlUnderBase('dieu-chinh-gia/tao-moi')
}

/** Màn tạo phiếu kiểm hàng — tab mới. */
export function getStockCheckCreateAbsUrl() {
  return absUrlUnderBase('kiem-hang/tao-moi')
}

/** URL danh sách phiếu kiểm hàng trong Admin Hub. */
export function getStockCheckListAbsUrl() {
  return absUrlUnderBase('kiem-hang')
}

/** URL danh sách phiếu điều chỉnh giá vốn trong Admin Hub. */
export function getCostAdjustListAbsUrl() {
  return absUrlUnderBase('dieu-chinh-gia')
}

/** URL danh sách phiếu nhập hàng trong Admin Hub. */
export function getInboundListAbsUrl() {
  return absUrlUnderBase('nhap-hang')
}

/**
 * Rời trang «tạo mới» mở bằng tab riêng.
 * Desktop: đóng tab. Điện thoại / app cài ra màn hình chính: `window.close()` sẽ tắt luôn app
 * (trang mở ngay trong cửa sổ app), nên chuyển về `fallbackUrl` thay vì đóng.
 */
export function leaveStandaloneCreatePage(fallbackUrl) {
  let inAppWindow = false
  try {
    inAppWindow =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      window.navigator.standalone === true ||
      window.matchMedia?.('(pointer: coarse)').matches ||
      window.history.length > 1
  } catch {
    inAppWindow = true
  }
  if (!inAppWindow) {
    window.close()
    // Trình duyệt không cho đóng (tab không do script mở) → vẫn về danh sách.
    window.setTimeout(() => {
      if (!window.closed) window.location.replace(fallbackUrl)
    }, 300)
    return
  }
  window.location.replace(fallbackUrl)
}

/** Màn tạo đơn nhập hàng — tab mới. */
export function getInboundCreateAbsUrl() {
  return absUrlUnderBase('nhap-hang/tao-moi')
}

/** Mở Admin Hub tab Đơn hàng — tab mới, không rời POS (slug SPA). */
export function getHubDanhSachDonHangAbsUrl() {
  return absUrlUnderBase('danh-sach-don-hang')
}

/** Mở Admin Hub tab Doanh thu (bảng có hoàn trả) — tab mới cho luồng đổi trả. */
export function getHubDoiTraHangAbsUrl() {
  return absUrlUnderBase('doi-tra-hang')
}

/** Danh sách đơn (Admin Hub) — đường dẫn chuẩn SPA `/admin/orders`. */
export function getAdminOrdersAbsUrl() {
  return absUrlUnderBase('admin/orders')
}

/**
 * Chi tiết đơn để đổi trả — `/admin/return-order/:orderId` (mở hub chi tiết đơn POS).
 * @param {string} orderId
 */
export function getAdminReturnOrderAbsUrl(orderId) {
  const id = String(orderId ?? '').trim()
  if (!id) return getAdminOrdersAbsUrl()
  const base = import.meta.env.BASE_URL || '/'
  const root = new URL(base, window.location.href)
  const prefix = root.pathname.replace(/\/$/, '')
  const path = `${prefix}/admin/return-order/${encodeURIComponent(id)}`.replace(/\/+/g, '/')
  return `${root.origin}${path}`
}
