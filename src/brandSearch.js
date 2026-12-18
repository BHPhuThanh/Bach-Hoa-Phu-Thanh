/** Tìm / lọc theo tên thương hiệu, NCC: không phân biệt hoa thường, dấu tiếng Việt, khoảng trắng thừa. */

import { normalizeCatalogSearchString } from './productUnits.js'

/** Giữ dấu, bỏ khác biệt hoa thường + khoảng trắng: «Kinh Đô» = «kinh đô». */
function accentedKey(name) {
  return String(name ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()
}

function plainKey(name) {
  return normalizeCatalogSearchString(accentedKey(name))
}

/** Gợi ý khớp chuỗi đã gõ: tên bắt đầu bằng chuỗi gõ trước, rồi đầu từ, rồi nằm giữa từ. */
export function filterBrandOptions(options, rawQuery, limit = Infinity) {
  const q = plainKey(rawQuery)
  if (!q) return options.slice(0, limit)
  const ranked = []
  for (const name of options) {
    const key = plainKey(name)
    if (!key.includes(q)) continue
    ranked.push({ name, rank: key.startsWith(q) ? 2 : key.includes(` ${q}`) ? 1 : 0 })
  }
  return ranked
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map((x) => x.name)
}

/**
 * Hàm lọc dòng hàng theo ô Thương hiệu. Gõ đúng tên một thương hiệu → chỉ thương hiệu đó (mọi kiểu viết hoa);
 * gõ dở / gõ một phần → mọi thương hiệu có chứa phần đã gõ.
 */
export function createBrandMatcher(rawQuery, options) {
  const accented = accentedKey(rawQuery)
  const plain = plainKey(rawQuery)
  if (!plain) return () => true
  if (options.some((b) => accentedKey(b) === accented)) return (brand) => accentedKey(brand) === accented
  if (options.some((b) => plainKey(b) === plain)) return (brand) => plainKey(brand) === plain
  return (brand) => plainKey(brand).includes(plain)
}
