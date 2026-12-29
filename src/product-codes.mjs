// Google offer IDs identify a Shopify product and variant. They are not merchant SKUs.
const clean = value => String(value ?? '').trim();
function put(map, key, value) {
  if (!key || !value) return;
  map.set(key, map.has(key) && map.get(key) !== value ? null : value);
}

export function productCodes(inventory = [], base = [], history = []) {
  const variants = new Map(), products = new Map(), historical = new Map(), styles = new Map();
  const bySku = new Map(), stylesBySku = new Map(), productIds = new Set();
  const known = new Set(base.map(p => clean(p.spu)).filter(Boolean));
  for (const p of base) put(styles, clean(p.slug), clean(p.spu));
  for (const r of history) {
    const id = clean(r.H), sku = clean(r.E), spu = clean(r.B);
    if (id && sku) put(historical, id, sku);
    if (sku && spu && known.has(spu)) put(stylesBySku, sku, spu);
  }
  for (const row of inventory) {
    const product = clean(row.productId), variant = clean(row.variantId);
    const sku = row.sku === '未标注' ? '' : clean(row.sku);
    if (product) productIds.add(product);
    const existing = variants.get(variant);
    const record = existing && existing.product === product && existing.sku === sku
      ? existing : { product, sku };
    put(variants, variant, record);
    put(bySku, sku, record);
    const handle = clean(row.handle);
    const spu = styles.has(handle) ? styles.get(handle) : styleFor(sku);
    if (product && spu === null) products.set(product, null);
    else put(products, product, spu);
  }
  function styleFor(sku) {
    if (stylesBySku.has(sku)) return stylesBySku.get(sku);
    // Same fixed-width code used by the tracking workbook. Require a known style.
    const code = /^[a-z]\d{2}[a-z]\d{7}[a-z]{2}$/i.test(sku) && sku.slice(6, 11);
    return known.has(code) ? code : '';
  }
  return offer => {
    const id = clean(offer);
    const match = /^shopify_[a-z]{2}_(\d+)_(\d+)$/i.exec(id);
    const variant = match?.[2] || id;
    if (!match && [bySku.has(id), variants.has(id) || historical.has(id), productIds.has(id)].filter(Boolean).length > 1)
      return {};
    const row = !match && bySku.has(id) ? bySku.get(id) : variants.get(variant);
    if (row === null || (match && row && row.product !== match[1])) return {};
    const sku = row ? row.sku : historical.get(variant) || (!match && stylesBySku.has(id) ? id : '');
    const product = match?.[1] || row?.product || id;
    const spu = products.has(product) ? products.get(product) : styleFor(sku);
    return { sku, spu: spu || '' };
  };
}
