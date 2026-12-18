/**
 * Tìm kiếm POS / Hàng hóa: `clean` + AND từ khóa trong tên; thêm khớp substring Mã hàng (cột A / code); ưu tiên khớp SKU khi sắp xếp.
 * Gợi ý POS: chấm điểm khớp (`rankProductNameSearchMatch`), cùng điểm thì bán chạy trước + giới hạn số dòng. Nhánh mã vạch/QR số dài (EAN…) giữ khớp 100% cột mã vạch.
 */

import { normalizeBarcodeValue } from './catalogCsv.js'
import { relinkCatalogComboBoms } from './comboBomRelink.js'
import { refreshCatalogSearchTexts, stripVietnameseAccentsManual } from './productUnits.js'
import { scoreCatalogProduct, sortProductsBySales } from './sellFrequency.js'

/** Số sản phẩm khớp tốt nhất giữ lại sau khi chấm điểm. */
export const POS_SUGGEST_SCAN_CAP = 120

/** Số dòng gợi ý tối đa trong dropdown POS. */
export const POS_SUGGEST_ROW_CAP = 15

/** Giống tên hàm user gọi: chỉ bỏ dấu TV, giữ khoảng trắng. */
function stripVietnameseAccents(s) {
  return stripVietnameseAccentsManual(s)
}

/** Chuẩn hóa cực mạnh: Trà C2, 455ml → tra c2 455ml */
function clean(str) {
  return stripVietnameseAccents(str).toLowerCase().replace(/[^a-z0-9]/g, ' ').trim()
}

/** Log thống nhất để xác nhận logic V9 trên toàn app (grep: SYSTEM-WIDE-SEARCH-V9). */
export function logSystemWideSearchV9(surface, payload) {
  console.log('[SYSTEM-WIDE-SEARCH-V9]', surface, payload)
}

/** Khớp chuỗi nhập với Mã hàng (cột A / code) — từng biến thể hoặc mã nhóm. */
function catalogEntitySkuClean(entity, fallbackCode = '') {
  return clean(String(entity?.code ?? entity?.id ?? fallbackCode ?? ''))
}

function productMatchesSkuSearchInput(product, searchInput) {
  if (!searchInput) return false
  const vars = product.groupVariants
  if (Array.isArray(vars) && vars.length > 0) {
    for (const v of vars) {
      const skuToSearch = catalogEntitySkuClean(v, product.code ?? product.id ?? '')
      if (skuToSearch.includes(searchInput)) return true
    }
    return false
  }
  return catalogEntitySkuClean(product).includes(searchInput)
}

/**
 * @returns {{ searchInput: string, keywords: string[] }}
 */
export function getCatalogSearchQueryParts(raw) {
  const searchInput = clean(String(raw ?? '').trim())
  const keywords = searchInput.split(' ').filter((k) => k)
  return { searchInput, keywords }
}

/**
 * Khớp tên biến thể (AND từ khóa) hoặc khớp Mã hàng/SKU (chuỗi đã `clean` chứa trong mã).
 * @param {string} [searchInput] — từ `getCatalogSearchQueryParts`; mặc định nối từ khóa (tương thích gọi cũ).
 */
export function variantDisplayMatchesPosKeywords(v, p, keywords, searchInput) {
  if (!Array.isArray(keywords) || keywords.length === 0) return false
  const si = typeof searchInput === 'string' && searchInput.length > 0 ? searchInput : keywords.join(' ')
  const productName = clean(String(v?.nameRaw || v?.name || p?.nameRaw || p?.name || ''))
  const isNameMatch = keywords.every((word) => productName.includes(word))
  const skuToSearch = catalogEntitySkuClean(v, p?.code ?? p?.id ?? '')
  const isSkuMatch = Boolean(si) && skuToSearch.includes(si)
  return isNameMatch || isSkuMatch
}

function stripLegacyCatalogKeys(p) {
  const {
    searchText,
    catalogNameNorm,
    catalogNameRawNorm,
    nameFixed,
    codesFixed,
    nameSearch,
    catalogVariantHaystackNorm,
    catalogSoloVariantHaystackNorm,
    groupVariants,
    ...rest
  } = p
  const next = { ...rest }
  if (Array.isArray(groupVariants)) {
    next.groupVariants = groupVariants.map((v) => {
      const { catalogVariantHaystackNorm: _h, ...vv } = v
      return vv
    })
  }
  return next
}

/** Chuẩn bị catalog: xóa cache cũ + gắn nameSearch một lần + nối lại thành phần combo theo mã hàng. */
export function prepareCatalogForPosSearch(products) {
  if (!Array.isArray(products) || products.length === 0) return []
  const stripped = products.map(stripLegacyCatalogKeys)
  return refreshCatalogSearchTexts(relinkCatalogComboBoms(stripped))
}

export function forceRebuildSearchCache(products) {
  return prepareCatalogForPosSearch(products)
}

/** Chuỗi tra cứu dạng một khối (bỏ mọi khoảng sau `clean`) — tương thích mã gọi cũ. */
export function normalizeSearchKeyword(raw) {
  const { searchInput } = getCatalogSearchQueryParts(raw)
  return searchInput.replace(/\s+/g, '')
}

/** Giống ô POS: sau chuẩn hóa mã chỉ còn ký tự mã (dùng cho nhánh quét mã vạch). */
export function posQueryLooksLikeBarcodeKeyInput(raw) {
  const t = String(raw ?? '').trim()
  if (!t) return false
  const n = String(normalizeBarcodeValue(t))
  if (n.length < 1) return false
  return /^[\dA-Za-z._-]+$/.test(n)
}

/**
 * Chuỗi số dài kiểu EAN/UPC — chỉ được tra cột mã vạch, không dùng tên / mã hàng.
 * (EAN-8 trở lên; sau chuẩn hóa chỉ còn chữ số.)
 */
export function strictLongNumericBarcodeQuery(raw) {
  const n = String(normalizeBarcodeValue(raw))
  if (n.length < 8) return false
  return /^\d+$/.test(n)
}

/**
 * Bộ nhớ quét: mảng đã sắp bán chạy, mỗi phần tử có `hay` = nameSearch (chuẩn hóa một lần khi nạp catalog).
 * @param {Array<object>} products
 * @param {Record<string, number>} codeQty
 * @returns {Array<{ hay: string, product: object }>}
 */
export function buildPosTextSearchScanList(products, codeQty = {}) {
  if (!Array.isArray(products) || products.length === 0) return []
  const sorted = sortProductsBySales(products, codeQty)
  return sorted.map((product) => ({
    hay: String(product.nameSearch ?? ''),
    product,
  }))
}

/**
 * Chấm điểm mọi sản phẩm khớp, xếp theo điểm → bán chạy (thứ tự `scanList`), rồi mới cắt còn `maxProducts`.
 * Không dừng sớm: từ ngắn («trà», «mì») khớp hàng trăm dòng, dừng sớm sẽ bỏ sót đúng món cần tìm.
 */
export function scanPosTextMatches(scanList, rawQuery, maxProducts = POS_SUGGEST_SCAN_CAP) {
  const query = parseRankQuery(rawQuery)
  if (query.words.length === 0 || !Array.isArray(scanList) || maxProducts < 1) return []
  const out = []
  for (let scanIdx = 0; scanIdx < scanList.length; scanIdx++) {
    const product = scanList[scanIdx].product
    const rank = rankProductForQuery(product, query)
    if (rank > 0) out.push({ product, rank, scanIdx })
  }
  out.sort((a, b) => b.rank - a.rank || a.scanIdx - b.scanIdx)
  const products = out.slice(0, maxProducts).map((x) => x.product)
  logSystemWideSearchV9('pos-scanPosTextMatches', {
    searchInput: query.searchInput,
    hits: products.length,
    candidatesBeforeCap: out.length,
  })
  return products
}

/**
 * Danh sách sản phẩm cho gợi ý: mã vạch O(1) / quét tên theo bộ nhớ bán chạy (không filter cả 10k mỗi phím).
 * @param {{ products: object[], posScanList: { hay: string, product: object }[], rawQuery: string, productsByBarcodeKey?: Map<string, object[]> | null }} opts
 */
export function resolvePosSuggestCatalog({
  products,
  posScanList,
  rawQuery,
  productsByBarcodeKey = null,
}) {
  const q = String(rawQuery ?? '').trim()
  if (!q) return posScanList.map((r) => r.product)

  const trimmed = q
  const { searchInput, keywords } = getCatalogSearchQueryParts(trimmed)

  /** Chỉ dãy số dài (EAN/UPC/QR số) — không dùng posQueryLooksLikeBarcode (gõ chữ không dấu sẽ bị gộp khoảng → nhầm mã). */
  if (strictLongNumericBarcodeQuery(trimmed)) {
    const needleStr = String(normalizeBarcodeValue(trimmed))
    const byBarcode = productsByBarcodeKey?.get?.(needleStr)
    if (Array.isArray(byBarcode) && byBarcode.length > 0) {
      logSystemWideSearchV9('pos-resolvePosSuggestCatalog', {
        mode: 'barcode-long-numeric',
        hits: byBarcode.length,
        needle: needleStr,
        source: 'map',
      })
      return [...byBarcode]
    }
    const out = []
    for (const p of products) {
      const vars = p.groupVariants || [p]
      const hit = vars.some((v) => {
        const bc = String(normalizeBarcodeValue(v.barcode ?? ''))
        return bc.length > 0 && bc === needleStr
      })
      if (hit) out.push(p)
    }
    if (out.length > 0) {
      logSystemWideSearchV9('pos-resolvePosSuggestCatalog', {
        mode: 'barcode-long-numeric',
        hits: out.length,
        needle: needleStr,
        source: 'scan',
      })
      return out
    }
    /** Không gợi ý theo tên/mã chứa chuỗi con — tránh “8934…” khớp nhầm SKU/tên khác. */
    logSystemWideSearchV9('pos-resolvePosSuggestCatalog', {
      mode: 'barcode-long-numeric',
      hits: 0,
      needle: needleStr,
      source: 'none',
    })
    return []
  }

  if (!searchInput || keywords.length === 0) {
    logSystemWideSearchV9('pos-resolvePosSuggestCatalog', { mode: 'no-keywords', hits: 0, trimmed })
    return []
  }
  return scanPosTextMatches(posScanList, trimmed, POS_SUGGEST_SCAN_CAP)
}

/** Tách từ, giữ cả dạng có dấu (`raw`) và không dấu (`base`). */
function splitSearchWords(str) {
  return String(str ?? '')
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((raw) => ({ raw, base: clean(raw), toneKey: toneInsensitivePositionKey(raw) }))
    .filter((w) => w.base)
}

/** Cùng chữ cái + cùng dấu, bất kể đặt dấu ở nguyên âm nào («hoà» = «hòa»). */
function toneInsensitivePositionKey(word) {
  const nfd = word.normalize('NFD')
  return nfd.replace(/\p{M}/gu, '') + (nfd.match(/\p{M}/gu) || []).sort().join('')
}

function parseRankQuery(rawQuery) {
  const { searchInput } = getCatalogSearchQueryParts(rawQuery)
  return { searchInput, words: splitSearchWords(rawQuery) }
}

/** Từ đã tách của tên sản phẩm — nhớ theo object để không tách lại cả danh mục ở mỗi phím gõ. */
const nameWordsCache = new WeakMap()
function productNameWords(product) {
  const name = String(product.nameRaw || product.name || '')
  const cached = nameWordsCache.get(product)
  if (cached && cached.name === name) return cached.words
  const words = splitSearchWords(name)
  nameWordsCache.set(product, { name, words })
  return words
}

const MATCH_WHOLE_WORD = 3
const MATCH_WORD_PREFIX = 2
const MATCH_INSIDE_WORD = 1

function wordMatchLevel(nameWord, queryWord) {
  if (nameWord.base === queryWord.base) return MATCH_WHOLE_WORD
  if (nameWord.base.startsWith(queryWord.base)) return MATCH_WORD_PREFIX
  return nameWord.base.includes(queryWord.base) ? MATCH_INSIDE_WORD : 0
}

/** @returns {{ level: number, detail: number } | null} null khi tên thiếu ít nhất một từ khóa. */
function nameMatch(nameWords, queryWords) {
  let level = MATCH_WHOLE_WORD
  let accentHits = 0
  for (const qw of queryWords) {
    let best = 0
    let accentOk = false
    for (const nw of nameWords) {
      const lv = wordMatchLevel(nw, qw)
      if (lv === 0) continue
      if (lv > best) best = lv
      if (nw.toneKey === qw.toneKey || nw.raw.startsWith(qw.raw)) accentOk = true
    }
    if (best === 0) return null
    if (best < level) level = best
    if (accentOk) accentHits += 1
  }
  /** Các từ khóa đứng liền nhau, đúng thứ tự gõ. */
  let phraseAt = -1
  for (let i = 0; i + queryWords.length <= nameWords.length && phraseAt < 0; i++) {
    if (queryWords.every((qw, k) => wordMatchLevel(nameWords[i + k], qw) >= level)) phraseAt = i
  }
  const startsWithFirstWord = wordMatchLevel(nameWords[0], queryWords[0]) >= level
  const accent = Math.round((accentHits / queryWords.length) * 9)
  return { level, detail: accent * 10 + (phraseAt >= 0 ? 4 : 0) + (startsWithFirstWord ? 2 : 0) }
}

const SKU_EXACT = 3
const SKU_STRONG = 2
const SKU_LOOSE = 1

/** Khớp trọn mã (kể cả gõ mỗi phần số: 555 → HH0555) > chứa dãy số / đầu mã > lẫn giữa mã. */
function skuMatchLevel(product, searchInput) {
  if (!productMatchesSkuSearchInput(product, searchInput)) return 0
  const digitsOnly = /^\d+$/.test(searchInput)
  const vars = product.groupVariants?.length ? product.groupVariants : [product]
  let best = SKU_LOOSE
  for (const v of vars) {
    const sku = catalogEntitySkuClean(v, product.code ?? product.id ?? '')
    if (!sku.includes(searchInput)) continue
    if (sku === searchInput) return SKU_EXACT
    if (digitsOnly && sku.replace(/^[a-z]*0*/, '') === searchInput.replace(/^0+/, '')) return SKU_EXACT
    if (digitsOnly || (/\d/.test(searchInput) && sku.startsWith(searchInput))) best = SKU_STRONG
  }
  return best
}

function rankProductForQuery(product, query) {
  if (!query.searchInput || query.words.length === 0) return 0
  const name = nameMatch(productNameWords(product), query.words)
  const sku = skuMatchLevel(product, query.searchInput)
  if (!name && !sku) return 0
  let tier = 1
  if (sku === SKU_EXACT) tier = 6
  else if (name?.level === MATCH_WHOLE_WORD) tier = 5
  else if (sku === SKU_STRONG) tier = 4
  else if (name?.level === MATCH_WORD_PREFIX) tier = 3
  else if (name) tier = 2
  return tier * 1000 + (name?.detail ?? 0)
}

/** Chấm điểm riêng một ĐVT: tên / mã của chính nó, thiếu thì lấy theo sản phẩm. */
function rankVariantForQuery(variant, product, query) {
  if (variant === product || ((variant.nameRaw || variant.name) && variant.code != null)) {
    return rankProductForQuery(variant, query)
  }
  return rankProductForQuery(
    {
      name: variant.nameRaw || variant.name || product.nameRaw || product.name,
      code: variant.code ?? variant.id ?? product.code ?? product.id,
    },
    query
  )
}

/**
 * Điểm khớp (0 = không khớp), cao xếp trước: trọn mã hàng → tên có đủ từ nguyên vẹn → một phần mã hàng
 * → từ khóa là đầu từ → từ khóa lẫn trong từ khác («nhi» trong «nhịp» luôn sau «nhị»).
 * Cùng bậc: đúng dấu tiếng Việt → các từ đứng liền nhau → tên bắt đầu bằng từ khóa.
 */
export function rankProductNameSearchMatch(product, rawQuery) {
  return rankProductForQuery(product, parseRankQuery(rawQuery))
}

/**
 * Lọc catalog POS: tên sản phẩm (nameRaw / name) chứa đủ các từ khóa sau `clean` (AND).
 */
export function filterCatalogByQuery(products, raw) {
  const { searchInput, keywords } = getCatalogSearchQueryParts(raw)
  if (!Array.isArray(products)) {
    logSystemWideSearchV9('pos-filterCatalogByQuery', { hits: 0, reason: 'invalid-products' })
    return []
  }
  if (!searchInput || !keywords.length) {
    logSystemWideSearchV9('pos-filterCatalogByQuery', { hits: 0, reason: 'empty-query' })
    return []
  }
  let rowsWithSkuMatch = 0
  let rowsNameOnly = 0
  const res = products.filter((product) => {
    const productName = clean(String(product.nameRaw || product.name || ''))
    const isNameMatch = keywords.every((word) => productName.includes(word))
    const isSkuMatch = productMatchesSkuSearchInput(product, searchInput)
    if (!isNameMatch && !isSkuMatch) return false
    if (isSkuMatch) rowsWithSkuMatch += 1
    else rowsNameOnly += 1
    return true
  })
  logSystemWideSearchV9('pos-filterCatalogByQuery', {
    searchInput,
    hits: res.length,
    rowsWithSkuMatch,
    rowsNameOnly,
  })
  return res
}

/** Thứ tự hiển thị: điểm khớp (`rankProductNameSearchMatch`) → bán chạy → locale. */
export function sortCatalogProductsByQuery(products, raw, codeQty = {}) {
  if (!Array.isArray(products) || products.length === 0) return [...products]
  const query = parseRankQuery(raw)
  return products
    .map((product) => ({
      product,
      rank: rankProductForQuery(product, query),
      sold: scoreCatalogProduct(product, codeQty),
    }))
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        b.sold - a.sold ||
        String(a.product.name || '').localeCompare(String(b.product.name || ''), 'vi')
    )
    .map((x) => x.product)
}

/**
 * Tab Hàng hóa Admin / gợi ý combo — lọc + xếp hạng như POS (`rankProductNameSearchMatch`); EAN dài === cột B.
 * @param {{ surface?: string }} [opts] — nhãn log `[SYSTEM-WIDE-SEARCH-V9]` (mặc định `admin-goods-rows`).
 */
export function filterAndSortGoodsRowsSimple(rows, rawQuery, opts = null) {
  const surface = opts?.surface ?? 'admin-goods-rows'
  if (!Array.isArray(rows) || rows.length === 0) return rows || []
  const trimmed = String(rawQuery ?? '').trim()
  if (!trimmed) return rows || []

  if (strictLongNumericBarcodeQuery(trimmed)) {
    const needle = String(normalizeBarcodeValue(trimmed))
    if (!needle) {
      logSystemWideSearchV9(surface, { mode: 'barcode-long', hits: 0, reason: 'empty-needle' })
      return []
    }
    const hits = rows.filter((r) => String(normalizeBarcodeValue(r.barcode ?? '')) === needle)
    if (hits.length === 0) {
      logSystemWideSearchV9(surface, { mode: 'barcode-long', hits: 0, needle })
      return []
    }
    if (hits.length > 1) {
      console.warn(
        `[Hàng hóa] Trùng mã vạch "${needle}" trên ${hits.length} dòng — hiển thị theo dòng mới nhất trong file (createdAtMs / mã hàng).`
      )
    }
    const sorted = [...hits]
      .map((r) => ({ ...r }))
      .sort((a, b) => {
        const ta = Number(a.createdAtMs) || 0
        const tb = Number(b.createdAtMs) || 0
        if (tb !== ta) return tb - ta
        return String(b.code || '').localeCompare(String(a.code || ''), 'vi')
      })
    logSystemWideSearchV9(surface, { mode: 'barcode-long', hits: sorted.length, needle })
    return sorted
  }

  const query = parseRankQuery(trimmed)
  if (query.words.length === 0) {
    logSystemWideSearchV9(surface, { mode: 'name-sku', hits: 0, reason: 'no-keywords-after-clean' })
    return rows || []
  }

  /** Cùng điểm giữ thứ tự sẵn có của `rows` (sort ổn định). */
  const ranked = []
  for (const row of rows) {
    const rank = rankProductForQuery(row, query)
    if (rank > 0) ranked.push({ row, rank })
  }
  ranked.sort((a, b) => b.rank - a.rank)
  const out = ranked.map((x) => ({ ...x.row }))
  logSystemWideSearchV9(surface, { mode: 'name-sku', searchInput: query.searchInput, hits: out.length })
  return out
}

/**
 * Sau khi lọc tìm kiếm (hoặc không có query): sắp xếp danh sách hàng trong bộ nhớ — phản hồi tức thì.
 * @param {'latest'|'az'|'newest'|'name_az'} sortMode — hai giá trị sau tương thích cũ.
 */
export function applyGoodsListSort(rows, sortMode) {
  if (!Array.isArray(rows) || rows.length === 0) return rows || []
  const mode = sortMode === 'name_az' ? 'az' : sortMode === 'newest' ? 'latest' : sortMode
  if (mode === 'az') {
    return [...rows].sort((a, b) =>
      String(a.ten_hang ?? a.name ?? '').localeCompare(String(b.ten_hang ?? b.name ?? ''), 'vi', {
        sensitivity: 'base',
      })
    )
  }
  return [...rows].sort((a, b) => {
    const ta = Number(a.createdAtMs) || 0
    const tb = Number(b.createdAtMs) || 0
    if (tb !== ta) return tb - ta
    return String(a.code || '').localeCompare(String(b.code || ''), 'vi')
  })
}

/**
 * Giống filterAndSortGoodsRowsSimple; nếu không khớp (ví dụ lệch chuẩn gõ tên), lọc lỏng theo tên/mã/mã vạch hiển thị.
 */
export function filterAndSortGoodsRowsSimpleWithFallback(rows, rawQuery) {
  const trimmed = String(rawQuery ?? '').trim()
  if (!trimmed || !Array.isArray(rows) || rows.length === 0) return rows || []
  if (strictLongNumericBarcodeQuery(trimmed)) {
    return filterAndSortGoodsRowsSimple(rows, rawQuery)
  }
  const primary = filterAndSortGoodsRowsSimple(rows, rawQuery)
  if (primary.length > 0) return primary
  const { keywords: wordsFb } = getCatalogSearchQueryParts(trimmed)
  if (wordsFb.length === 0) return rows || []
  const loose = rows.filter((r) => {
    const name = clean(r.name)
    if (wordsFb.every((w) => name.includes(w))) return true
    const codeN = clean(String(r.code ?? ''))
    if (wordsFb.every((w) => codeN.includes(w))) return true
    const bc = clean(String(normalizeBarcodeValue(r.barcode ?? '')))
    if (bc && wordsFb.every((w) => bc.includes(w))) return true
    return false
  })
  logSystemWideSearchV9('admin-goods-rows-fallback-loose', {
    mode: 'fallback-loose',
    hits: loose.length,
    keywords: wordsFb,
  })
  return loose.sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'vi'))
}

/**
 * Gợi ý chọn { product, variant } (phiếu nhập, v.v.): barcode dài === cột B; còn lại lọc + xếp hạng như POS.
 * @param {object[]} catalogList
 * @param {string} rawQuery
 * @param {{ maxHits?: number, surface?: string }} [opts]
 * @returns {Array<{ product: object, variant: object }>}
 */
export function suggestCatalogVariantPairsV9(catalogList, rawQuery, opts = {}) {
  const maxHits = opts.maxHits ?? 20
  const surface = opts.surface ?? 'admin-inbound-product-suggest'
  const list = Array.isArray(catalogList) ? catalogList : []
  const trimmed = String(rawQuery ?? '').trim()
  if (!trimmed || list.length === 0) {
    logSystemWideSearchV9(surface, { hits: 0, mode: trimmed ? 'empty-catalog' : 'empty-query' })
    return []
  }

  if (strictLongNumericBarcodeQuery(trimmed)) {
    const needle = String(normalizeBarcodeValue(trimmed))
    const hits = []
    outer: for (const p of list) {
      for (const v of p.groupVariants || [p]) {
        const bc = String(normalizeBarcodeValue(v.barcode ?? ''))
        if (bc && bc === needle) {
          hits.push({ product: p, variant: v })
          if (hits.length >= maxHits) break outer
        }
      }
    }
    logSystemWideSearchV9(surface, { mode: 'barcode-exact', hits: hits.length, needle })
    return hits
  }

  const query = parseRankQuery(trimmed)
  if (query.words.length === 0) {
    logSystemWideSearchV9(surface, { mode: 'name-sku', hits: 0, reason: 'no-keywords-after-clean' })
    return []
  }

  const ranked = []
  for (const p of list) {
    for (const v of p.groupVariants || [p]) {
      const rank = rankVariantForQuery(v, p, query)
      if (rank > 0) ranked.push({ product: p, variant: v, rank })
    }
  }
  ranked.sort((a, b) => b.rank - a.rank)
  const out = ranked.slice(0, maxHits).map(({ product, variant }) => ({ product, variant }))
  logSystemWideSearchV9(surface, {
    mode: 'name-sku',
    searchInput: query.searchInput,
    hits: out.length,
    candidatesBeforeCap: ranked.length,
  })
  return out
}
