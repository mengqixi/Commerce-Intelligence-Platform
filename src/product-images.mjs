// Product images are presentation data. They are kept in the local profile and
// never become part of analytics rows or the public build.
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

const normalize = (value) =>
  String(value ?? '')
    .trim()
    .replace(/^shopify_us_/i, 'shopify_US_')
    .replace(/^gmc_us_/i, 'gmc_US_')
    .toLowerCase();

function localImage(value) {
  const images = window.__local?.productImages;
  if (!images || value == null) return '';
  const entry = images[normalize(value)];
  return typeof entry === 'string' ? entry : entry?.dataUrl || '';
}

function aliases(value, variantId) {
  const values = [value, variantId];
  const text = String(value ?? '');
  if (text) {
    values.push(text.replace(/^shopify_US_\d+_/i, ''));
    values.push(text.replace(/^gmc_US_/i, ''));
    const match = text.match(/^(?:shopify|gmc)_[A-Z]{2}_(\d+)(?:_(\d+))?$/i);
    if (match) {
      values.push(match[1]);
      if (match[2]) values.push(match[2]);
    }
  }
  return [...new Set(values.filter((x) => String(x ?? '').trim()).map(normalize))];
}

export function productImageKeys(product = {}) {
  return [
    product.sku === '未标注' ? null : product.sku,
    product.slug,
    product.spu,
    product.productId,
    product.variantId,
    product.title,
    product.name,
  ]
    .flatMap((value) => aliases(value))
    .filter(Boolean)
    .filter((value, i, all) => all.indexOf(value) === i);
}

export function productImageData(value, variantId) {
  for (const key of aliases(value, variantId)) {
    const data = localImage(key);
    if (data) return data;
  }
  return '';
}

export function productImageButton(product, esc, options = {}) {
  const key = (product.sku !== '未标注' && product.sku) || product.variantId || product.productId || product.title || '';
  const image = productImageData(key, product.variantId);
  const platform = image ? '' : thumbnail(key, esc, product.variantId);
  const label = image || platform ? '更换商品图片' : '上传商品图片';
  const source = image
    ? `<img class="product-thumb" width="42" height="42" loading="lazy" decoding="async" alt="" src="${esc(image)}">`
    : platform || '<span class="product-image-empty" aria-hidden="true">＋</span>';
  return `<button type="button" class="product-image-button${image ? ' has-image' : ''}" data-product-image="${esc(
    JSON.stringify({
      keys: productImageKeys(product),
      label: product.title || product.name || product.sku || '',
    }),
  )}" aria-label="${label}" title="${label}">${source}</button>`;
}

export async function prepareProductImage(file) {
  if (!file || !/^image\/(?:jpe?g|png|webp)$/i.test(file.type))
    throw Error('请选择 JPG、PNG 或 WEBP 图片。');
  const read = () =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('图片读取失败。'));
      reader.readAsDataURL(file);
    });
  if (!window.createImageBitmap) return read();
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('无法读取这张图片，请更换有效的 JPG、PNG 或 WEBP 文件。');
  });
  const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.84);
}

let inventory, bySku, inventoryByProduct;
export function thumbnailSource(offer, variantId) {
  const { gmc, shop } = window.__local || {};
  const inv = shop?.inv;
  if (inventory !== inv) {
    inventory = inv;
    bySku = new Map();
    inventoryByProduct = new Map();
    for (const r of inv?.rows || []) {
      if (r.sku && r.sku !== '未标注')
        bySku.set(r.sku, bySku.has(r.sku) ? null : r.variantId);
      if (r.productId && r.variantId) inventoryByProduct.set(r.productId, r.variantId);
    }
  }
  const key = String(offer === '未标注' ? '' : offer || '').replace(/^shopify_us_/i, 'shopify_US_');
  const id =
    variantId ||
    key.match(/^shopify_[a-z]{2}_\d+_(\d+)$/i)?.[1] ||
    bySku?.get(key) ||
    inventoryByProduct?.get(key);
  return productImageData(key, id) ||
    thumbnailURL(id && inv?.images?.[id]) ||
    thumbnailURL(gmc?.images?.[key]);
}
export function thumbnail(offer, esc, variantId) {
  const url = thumbnailSource(offer, variantId);
  return url ? `<img class="product-thumb" width="38" height="38" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="${esc(url)}">` : '';
}
