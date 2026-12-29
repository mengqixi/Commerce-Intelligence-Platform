import { build } from 'esbuild';
import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
const read = (p) => fs.readFileSync(p, 'utf8');
// Use the same high-DPI PNG as the Windows executable, with no external assets.
const ico = fs.readFileSync('src/app.ico');
const entry = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => 6 + i * 16)
  .find((pos) => ico[pos] === 96 && ico[pos + 1] === 96);
if (entry === undefined) throw Error('Missing 96px application icon');
const offset = ico.readUInt32LE(entry + 12);
const logo = ico.subarray(offset, offset + ico.readUInt32LE(entry + 8));
if (logo.readUInt32BE(0) !== 0x89504e47) throw Error('Application icon must contain PNG data');
const js = (
  await build({
    entryPoints: ['src/app.mjs'],
    bundle: true,
    write: false,
    minify: true,
    target: ['safari15', 'chrome100'],
    legalComments: 'inline',
  })
).outputFiles[0].text;
const notices = [
  'fflate/LICENSE',
  'lucide/LICENSE',
  'echarts/LICENSE',
  'echarts/NOTICE',
  'zrender/LICENSE',
  'tslib/LICENSE.txt',
  'tslib/CopyrightNotice.txt',
]
  .map((p) => p + '\n' + read('node_modules/' + p))
  .join('\n\n');
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none';base-uri 'none'"><title>梦柒兮 · 女包经营工作台</title><style>:root{--brand-icon:url(data:image/png;base64,${logo.toString('base64')})}${read('src/styles.css')}</style></head><body><aside id="side"></aside><main><header id="top"></header><div id="main"><div id="heading"></div><div id="content">正在加载本地模拟数据…</div></div></main><dialog></dialog><div role="status" id="toast"></div><script>${js.replace(/<\/script/gi, '<\\/script')}</script><!-- ${notices.replaceAll('--', '—')} --></body></html>`;
const internal = process.argv.includes('--internal');
const local = process.argv.includes('--local');
if (internal && local) throw Error('Choose one distribution');
const folder = local ? 'build/client' : internal ? 'build/private/offline' : 'build/demo';
let output = page;
if (local) {
  // The native hosts send these static queries verbatim, outside the browser mocks.
  const queries = JSON.parse(read('src/shopify-queries.json'));
  for (const action of ['profile', 'sales', 'inventory', 'orders']) {
    const query = queries[action] || '';
    const stack = [];
    const pairs = { '(': ')', '{': '}', '[': ']' };
    for (const c of query) {
      if (pairs[c]) stack.push(pairs[c]);
      else if (')}]'.includes(c) && stack.pop() !== c) throw Error(`Shopify ${action} 查询括号不匹配`);
    }
    if (stack.length || !/^query\b.*\}\s*$/s.test(query)) throw Error(`Shopify ${action} 查询不完整`);
  }
  const client = (
    await build({
      entryPoints: ['src/local.mjs'],
      bundle: true,
      write: false,
      minify: true,
      target: ['safari16', 'chrome109'],
      format: 'iife',
      globalName: 'MQX',
    })
  ).outputFiles[0].text;
  const origins = ['oauth2', 'googleads', 'analyticsadmin', 'analyticsdata', 'searchconsole', 'merchantapi']
    .map((host) => `https://${host}.googleapis.com`)
    .join(' ');
  output = page
    .replace('img-src data: blob:', 'img-src data: blob: https://cdn.shopify.com')
    .replace("connect-src 'none'", `connect-src ${origins}; form-action 'none'; object-src 'none'`)
    .replace('</style>', () => read('src/local.css') + '</style>')
    .replace('正在加载本地模拟数据…', '正在读取本机数据…')
    .replace('<script>', () => `<script>${client.replace(/<\/script/gi, '<\\/script')}\nMQX.boot(()=>{`)
    .replace('</script>', '});</script>');
}
if (internal) {
  const raw = read('build/private/snapshot.json');
  const source = JSON.parse(raw);
  if (
    source.version !== 2 ||
    source.dates?.length !== 56 ||
    !source.reports?.hour?.length ||
    !source.site?.length ||
    !source.reports.organic?.length ||
    /private_key|access_token|BEGIN PRIVATE KEY/i.test(raw)
  )
    throw new Error('快照未通过检查，停止生成内部版');
  const encoded = gzipSync(raw).toString('base64');
  const loader = `async function openReport(){
    const packed = Uint8Array.from(atob('${encoded}'),c=>c.charCodeAt(0));
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    window.__report = await new Response(stream).json();
  }
  openReport().then(()=>{`;
  output = page
    .replace('正在加载本地模拟数据', '正在读取内部报表')
    .replace('<script>', () => `<script>${loader}`)
    .replace(
      '</script>',
      `}).catch(()=>{document.getElementById('content').textContent='报表加载失败，请使用新版 Chrome、Edge 或 Safari 重新打开。'});</script>`,
    );
}
fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(`${folder}/梦柒兮工作台.html`, output);
