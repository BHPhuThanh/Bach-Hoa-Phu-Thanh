/**
 * Nối lại thành phần combo với biến thể catalog theo MÃ HÀNG.
 *
 * `combo_bom` lưu `variantId` dạng `sb-{vị trí dòng}-{mã}`; vị trí đổi mỗi khi thêm / xóa sản phẩm
 * (danh mục đọc theo mới nhất trước) nên id đã lưu sẽ lệch → giá thành phần về 0 và không trừ / hoàn tồn.
 * `codeSnap` (mã hàng) mới là khóa bền. Không tìm thấy mã → giữ nguyên `variantId`.
 */

export function comboBomRowCode(row) {
  return String(row?.codeSnap ?? row?.ma_hang ?? row?.code ?? '').trim()
}

/** @param {(code: string) => string} findVariantIdByCode — trả '' nếu không có */
export function relinkComboBomRows(bom, findVariantIdByCode) {
  if (!Array.isArray(bom) || bom.length === 0) return bom
  let changed = false
  const next = bom.map((row) => {
    const code = comboBomRowCode(row)
    const id = code ? String(findVariantIdByCode(code) ?? '') : ''
    if (!id || id === String(row.variantId ?? '')) return row
    changed = true
    return { ...row, variantId: id }
  })
  return changed ? next : bom
}

/** Áp cho mọi combo trong catalog; giữ nguyên tham chiếu các sản phẩm không đổi. */
export function relinkCatalogComboBoms(products) {
  if (!Array.isArray(products)) return products
  const hasBom = (x) => Array.isArray(x?.comboBom) && x.comboBom.length > 0
  if (!products.some((p) => hasBom(p) || p?.groupVariants?.some(hasBom))) return products

  const idByCode = new Map()
  for (const p of products) {
    for (const v of p.groupVariants || [p]) {
      const key = String(v.code ?? '').trim().toLowerCase()
      if (key && !idByCode.has(key)) idByCode.set(key, String(v.id ?? ''))
    }
  }
  const find = (code) => idByCode.get(code.toLowerCase()) ?? ''
  const relink = (x) => {
    if (!hasBom(x)) return x
    const comboBom = relinkComboBomRows(x.comboBom, find)
    return comboBom === x.comboBom ? x : { ...x, comboBom }
  }
  return products.map((p) => {
    const next = relink(p)
    if (!Array.isArray(next.groupVariants)) return next
    const groupVariants = next.groupVariants.map(relink)
    return groupVariants.some((v, i) => v !== next.groupVariants[i]) ? { ...next, groupVariants } : next
  })
}
