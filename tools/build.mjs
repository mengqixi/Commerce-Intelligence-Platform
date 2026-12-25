import { build } from 'esbuild';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(p, 'utf8');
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
  'lucide/LICENSE',
  'echarts/LICENSE',
  'echarts/NOTICE',
  'zrender/LICENSE',
  'tslib/LICENSE.txt',
  'tslib/CopyrightNotice.txt',
]
  .map((p) => p + '\n' + read('node_modules/' + p))
  .join('\n\n');
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none';base-uri 'none'"><title>梦柒兮 · 女包经营工作台</title><style>${read('src/styles.css')}</style></head><body><aside id="side"></aside><main><header id="top"></header><div id="main"><div id="heading"></div><div id="content">正在加载本地模拟数据…</div></div></main><dialog></dialog><div role="status" id="toast"></div><script>${js.replace(/<\/script/gi, '<\\/script')}</script><!-- ${notices.replaceAll('--', '—')} --></body></html>`;
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/梦柒兮工作台.html', page);
