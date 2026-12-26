// Only fetch public Shopify thumbnails. Image metadata stays outside analytics and CSV rows.
export function thumbnailURL(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.origin !== 'https://cdn.shopify.com' || url.username || url.password) return '';
    url.searchParams.set('width', '96');
    return url.href;
  } catch {
    return '';
  }
}

let inventory, bySku;
export function thumbnail(offer, esc, variantId) {
  const { gmc, shop } = window.__local || {};
  const inv = shop?.inv;
  if (inventory !== inv) {
    inventory = inv;
    bySku = new Map();
    for (const r of inv?.rows || []) {
      if (r.sku && r.sku !== '未标注')
        bySku.set(r.sku, bySku.has(r.sku) ? null : r.variantId);
    }
  }
  const key = String(offer || '').replace(/^shopify_us_/i, 'shopify_US_');
  const id = variantId || key.match(/^shopify_US_\d+_(\d+)$/)?.[1] || bySku?.get(key);
  const url = thumbnailURL(id && inv?.images?.[id]) || thumbnailURL(gmc?.images?.[key]);
  return url ? `<img class="product-thumb" width="38" height="38" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="${esc(url)}">` : '';
}
