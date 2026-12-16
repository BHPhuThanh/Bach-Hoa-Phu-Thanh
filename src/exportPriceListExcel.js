/**
 * «In bảng giá» — xuất file Excel bảng giá dán kệ, theo mẫu sheet 8 của «Bang gia s2.xlsx»:
 * lưới 3 cột ô vuông có viền (Times New Roman 16, căn giữa, ngắt dòng), mỗi ô 1 sản phẩm:
 *   Tên sản phẩm (thường)
 *   15,000đ               (đậm — giá đơn vị cơ bản)
 *   Lốc - 84,000đ         (đậm — mỗi đơn vị quy đổi 1 dòng)
 * Chỉ đọc danh mục, không ghi gì lên Supabase.
 */
import { catalogQuyDoiFactorToBase, normalizeGroupRoot } from './productUnits.js'

/* ---- Kích thước / trang in giống sheet 8 ---- */
const COL_WIDTHS = [28.28515625, 28.28515625, 28.140625]
const ROW_HEIGHT_PT = 102
const FONT_NAME = 'Times New Roman'
const BASE_FONT_SIZE = 16
/** Cỡ chữ thử lần lượt khi nội dung không vừa ô 102pt. */
const FONT_SIZE_STEPS = [16, 15, 14, 13, 12]
const MARGIN_IN = 0.19685039370078741
const HEADER_FOOTER_IN = 0.31496062992125984
const THIN = { style: 'thin', color: { indexed: 64 } }
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN }
const ALIGN = { horizontal: 'center', vertical: 'middle', wrapText: true }

/** Bề rộng chữ dùng được trong 1 ô (pt) ≈ 28.28 ký tự chuẩn × 7px + 5px, trừ lề trong ô. */
const CELL_TEXT_WIDTH_PT = ((28.14 * 7 + 5) * 0.75) - 6
/** Bề rộng trung bình 1 ký tự Times New Roman (em). Hơi rộng tay để dự phòng chữ hoa/dấu. */
const AVG_CHAR_EM = 0.45
const BOLD_CHAR_EM = 0.5
const LINE_HEIGHT_EM = 1.15
/** Chừa khoảng trên/dưới trong ô (pt) để chữ không sát viền. */
const CELL_VPAD_PT = 12

function variantFactor(v) {
  return catalogQuyDoiFactorToBase(v)
}

function sortSmallestUnitFirst(variants) {
  return [...variants].sort((a, b) => {
    const fa = variantFactor(a)
    const fb = variantFactor(b)
    if (fa !== fb) return fa - fb
    return String(a.code ?? '').localeCompare(String(b.code ?? ''), 'vi')
  })
}

/** «lóc» → «Lóc» như mẫu; «10 gói» giữ nguyên. */
function capitalizeFirst(s) {
  return s ? s.charAt(0).toLocaleUpperCase('vi') + s.slice(1) : s
}

export function formatPriceListMoney(n) {
  const v = Math.round(Number(n) || 0)
  return `${v.toLocaleString('en-US')}đ`
}

/**
 * Gom các biến thể đang tick thành từng ô bảng giá (1 nhóm ĐVT = 1 ô), CHỈ in các ĐVT được tick.
 * Dòng giá của đơn vị cơ bản (quy đổi nhỏ nhất của nhóm) in không kèm ĐVT («15,000đ»);
 * các ĐVT khác in «Lốc - 84,000đ».
 * @param {Array<object>} catalogList danh mục hiển thị (mỗi phần tử có `groupVariants`)
 * @param {Iterable<string>} selectedIds id biến thể đang tick, theo thứ tự muốn in
 * @returns {Array<{ key: string, code: string, name: string, lines: Array<{ label: string|null, price: number }> }>}
 */
export function buildPriceListItems(catalogList, selectedIds) {
  /** root → các biến thể (gom trên toàn danh mục, phòng khi 1 nhóm bị tách thành nhiều dòng). */
  const byRoot = new Map()
  const rootOfId = new Map()
  for (const p of catalogList || []) {
    const vars = Array.isArray(p.groupVariants) && p.groupVariants.length ? p.groupVariants : [p]
    for (const v of vars) {
      if (!v) continue
      const id = String(v.id ?? '').trim()
      const root = String(p.groupRoot ?? '').trim() || normalizeGroupRoot(v.code, v.linkedMasterCode)
      if (!byRoot.has(root)) byRoot.set(root, new Map())
      const bucket = byRoot.get(root)
      const k = id || `${v.code}|${v.unitLabel}`
      if (!bucket.has(k)) bucket.set(k, v)
      if (id && !rootOfId.has(id)) rootOfId.set(id, root)
    }
  }

  /** Thứ tự nhóm = thứ tự tick đầu tiên của nhóm; ghi nhận các id được tick trong từng nhóm. */
  const rootOrder = []
  const pickedByRoot = new Map()
  for (const rawId of selectedIds || []) {
    const id = String(rawId ?? '').trim()
    const root = rootOfId.get(id)
    if (root == null) continue
    if (!pickedByRoot.has(root)) {
      pickedByRoot.set(root, new Set())
      rootOrder.push(root)
    }
    pickedByRoot.get(root).add(id)
  }

  const out = []
  for (const root of rootOrder) {
    const picked = pickedByRoot.get(root)
    const variants = sortSmallestUnitFirst([...byRoot.get(root).values()])
    const base = variants[0]
    const chosen = variants.filter((v) => picked.has(String(v.id ?? '').trim()))
    if (!chosen.length) continue
    const name =
      String(base?.name || base?.nameRaw || '').trim() ||
      String(variants.find((v) => String(v.name || '').trim())?.name || '').trim() ||
      String(base?.code || '')
    const lines = chosen.map((v) => ({
      label: v === base ? null : capitalizeFirst(String(v.unitLabel || '').trim()) || 'ĐVT',
      price: Number(v.price) || 0,
    }))
    out.push({ key: root, code: String(base?.code ?? root), name, lines })
  }
  return out
}

/** Ước số dòng khi ngắt chữ theo từ trong bề rộng ô. */
function estimateWrappedLines(text, fontSize, charEm) {
  const maxChars = Math.max(6, Math.floor(CELL_TEXT_WIDTH_PT / (fontSize * charEm)))
  let lines = 0
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean)
    if (!words.length) {
      lines += 1
      continue
    }
    let cur = 0
    let n = 1
    for (const w of words) {
      const len = w.length
      if (cur === 0) {
        cur = len
      } else if (cur + 1 + len <= maxChars) {
        cur += 1 + len
      } else {
        n += 1
        cur = len
      }
      while (cur > maxChars) {
        n += 1
        cur -= maxChars
      }
    }
    lines += n
  }
  return lines
}

export function priceListLineText(line) {
  const money = formatPriceListMoney(line.price)
  return line.label ? `${line.label} - ${money}` : money
}

function priceLinesText(item) {
  return item.lines.map(priceListLineText).join('\n')
}

/** Chiều cao cần (pt) cho 1 ô ở cỡ chữ cho trước. */
function neededHeightPt(item, fontSize) {
  const nameLines = estimateWrappedLines(item.name, fontSize, AVG_CHAR_EM)
  const priceLines = estimateWrappedLines(priceLinesText(item), fontSize, BOLD_CHAR_EM)
  return (nameLines + priceLines) * fontSize * LINE_HEIGHT_EM + CELL_VPAD_PT
}

/** Chọn cỡ chữ lớn nhất (≤16) vừa ô 102pt; nếu cỡ nhỏ nhất vẫn không vừa → trả về chiều cao cần. */
export function fitPriceListCell(item) {
  for (const size of FONT_SIZE_STEPS) {
    const h = neededHeightPt(item, size)
    if (h <= ROW_HEIGHT_PT) return { fontSize: size, heightPt: ROW_HEIGHT_PT }
  }
  const size = FONT_SIZE_STEPS[FONT_SIZE_STEPS.length - 1]
  return { fontSize: size, heightPt: Math.ceil(neededHeightPt(item, size)) }
}

function fileStamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`
}

/** Tạo workbook bảng giá (ExcelJS). Tách riêng để kiểm thử ngoài trình duyệt. */
export async function buildPriceListWorkbook(items, ExcelJSModule) {
  const ExcelJS = ExcelJSModule || (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Bách Hóa Phú Thành'
  const ws = wb.addWorksheet('Bảng giá', {
    properties: { defaultRowHeight: ROW_HEIGHT_PT },
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      horizontalCentered: true,
      verticalCentered: true,
      margins: {
        left: MARGIN_IN,
        right: MARGIN_IN,
        top: MARGIN_IN,
        bottom: MARGIN_IN,
        header: HEADER_FOOTER_IN,
        footer: HEADER_FOOTER_IN,
      },
    },
    views: [{ showGridLines: true }],
  })
  ws.columns = COL_WIDTHS.map((width) => ({
    width,
    style: { font: { name: FONT_NAME, size: BASE_FONT_SIZE }, alignment: { horizontal: 'center', vertical: 'middle' } },
  }))

  const rowCount = Math.max(1, Math.ceil(items.length / 3))
  for (let r = 0; r < rowCount; r++) {
    const row = ws.getRow(r + 1)
    let height = ROW_HEIGHT_PT
    for (let c = 0; c < 3; c++) {
      const item = items[r * 3 + c]
      const cell = row.getCell(c + 1)
      cell.border = BORDER
      cell.alignment = ALIGN
      if (!item) {
        cell.font = { name: FONT_NAME, size: BASE_FONT_SIZE }
        continue
      }
      const fit = fitPriceListCell(item)
      height = Math.max(height, fit.heightPt)
      const regular = { name: FONT_NAME, size: fit.fontSize, color: { theme: 1 }, family: 1 }
      const bold = { ...regular, bold: true }
      cell.font = regular
      cell.value = {
        richText: [
          { text: `${item.name}\n`, font: regular },
          { text: priceLinesText(item), font: bold },
        ],
      }
    }
    row.height = height
  }
  ws.pageSetup.printArea = `A1:C${rowCount}`
  return wb
}

/** Xuất & tải file .xlsx bảng giá. */
export async function exportPriceListXlsx(items) {
  if (!items?.length) throw new Error('Không có sản phẩm để in bảng giá.')
  const wb = await buildPriceListWorkbook(items)
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `BangGia_${fileStamp()}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
