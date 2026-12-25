import { chromium, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.on('console', (m) => console.log(m.text().slice(0, 400)));
    page.on('pageerror', (e) => console.log(e));
    await page.goto(pathToFileURL('build/demo/梦柒兮工作台.html').href);
    await page.waitForTimeout(400);
    console.log((await page.locator('body').innerText()).slice(0, 230));
    await page.screenshot({ path: `build/playwright/${engine.name()}.png` });
  } finally {
    await browser.close();
  }
}
