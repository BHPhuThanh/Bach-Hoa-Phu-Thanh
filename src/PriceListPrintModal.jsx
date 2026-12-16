import { useEffect, useState } from 'react'
import './App.css'
import { exportPriceListXlsx, priceListLineText } from './exportPriceListExcel.js'

/**
 * Xem trước bảng giá (lưới 3 cột giống bản in) — bỏ bớt ô rồi xuất file Excel để in.
 * Chỉ đọc dữ liệu, không ghi gì lên Supabase.
 * @param {{ items: Array<{ key: string, code: string, name: string, lines: Array<{ label: string|null, price: number }> }>, onClose: () => void }} props
 */
export default function PriceListPrintModal({ items, onClose }) {
  const [list, setList] = useState(items)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  const removeItem = (key) => setList((l) => l.filter((it) => it.key !== key))

  const handleExport = async () => {
    if (!list.length || busy) return
    setBusy(true)
    try {
      await exportPriceListXlsx(list)
      onClose()
    } catch (err) {
      console.error(err)
      alert('Không xuất được file bảng giá.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="app-low-stock-detail-backdrop"
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div
        className="app-low-stock-detail-modal ah-price-list-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ah-price-list-title"
      >
        <header className="app-low-stock-detail-head">
          <h2 id="ah-price-list-title" className="app-low-stock-detail-title">
            In bảng giá — {list.length} ô
            <span className="ah-price-list-sub">
              Mỗi ô 1 sản phẩm, chỉ in các ĐVT đã tick. Bấm × để bỏ bớt, rồi xuất Excel để in.
            </span>
          </h2>
          <button type="button" className="app-low-stock-detail-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="app-low-stock-detail-body">
          {list.length ? (
            <div className="ah-price-list-grid">
              {list.map((it) => (
                <div key={it.key} className="ah-price-list-cell" title={it.code}>
                  <button
                    type="button"
                    className="ah-price-list-cell-remove"
                    aria-label={`Bỏ ${it.name}`}
                    onClick={() => removeItem(it.key)}
                  >
                    ×
                  </button>
                  <div className="ah-price-list-cell-name">{it.name}</div>
                  {it.lines.map((ln, i) => (
                    <div key={`${ln.label ?? ''}-${i}`} className="ah-price-list-cell-price">
                      {priceListLineText(ln)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <p className="app-low-stock-detail-empty">Đã bỏ hết sản phẩm.</p>
          )}
        </div>
        <footer className="app-low-stock-detail-foot">
          <button type="button" className="app-low-stock-detail-btn" onClick={onClose} disabled={busy}>
            Hủy
          </button>
          <button
            type="button"
            className="app-low-stock-detail-btn app-low-stock-detail-btn--primary"
            onClick={handleExport}
            disabled={!list.length || busy}
          >
            {busy ? 'Đang xuất…' : 'Xuất Excel (.xlsx)'}
          </button>
        </footer>
      </div>
    </div>
  )
}
