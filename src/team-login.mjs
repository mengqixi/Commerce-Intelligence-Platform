const idleLimit = 24 * 60 * 60 * 1000;
const sessionName = 'mqx-team-session-v1';
const encoder = new TextEncoder();
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const encode = data => btoa(String.fromCharCode(...new Uint8Array(data)));
const valid = (now, last) => Number.isSafeInteger(last) && now >= last && now - last < idleLimit;
const aesKey = (raw, uses) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, uses);

async function promptLogin(openBox, salt) {
  const section = document.querySelector('#welcome section');
  const original = [...section.children];
  const form = document.createElement('form');
  form.id = 'teamLogin';
  form.innerHTML = `<div class="setupBrand"><span class="brandIcon" aria-hidden="true"></span>梦柒兮 · 团队版</div>
    <h1>登录工作台</h1>
    <input id="teamPassword" type="password" aria-label="团队密码" placeholder="请输入团队密码" autocomplete="off" required>
    <p role="alert"></p><button class="primary" type="submit">登录</button>`;
  section.replaceChildren(form);
  const input = form.querySelector('input'), button = form.querySelector('button');
  input.focus();
  return new Promise(resolve => {
    form.onsubmit = async event => {
      event.preventDefault();
      if (button.disabled || !input.value) return;
      button.disabled = input.disabled = true;
      const password = encoder.encode(input.value);
      input.value = '';
      let raw;
      try {
        const source = await crypto.subtle.importKey('raw', password, 'PBKDF2', false, ['deriveBits']);
        raw = new Uint8Array(await crypto.subtle.deriveBits(
          { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, source, 256));
        const buffer = await openBox(raw);
        section.replaceChildren(...original);
        resolve({ raw, buffer });
      } catch {
        raw?.fill(0);
        form.querySelector('p').textContent = '密码不正确，请重新输入。';
        button.disabled = input.disabled = false;
        input.focus();
      } finally {
        password.fill(0);
      }
    };
  });
}

// Only the encrypted session travels with the profile. The device key stays outside the delivery folder.
export async function unlockTeam({ salt, iv, box, deviceKey }) {
  if (bytes(salt).length !== 16 || bytes(iv).length !== 12 || bytes(box).length <= 16)
    throw Error('团队授权格式无效');
  const openBox = async raw => crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(iv) }, await aesKey(raw, ['decrypt']), bytes(box));
  const sessionParams = (nonce, time) => ({
    name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(`${salt}:${time}`),
  });
  const device = deviceKey && await aesKey(bytes(deviceKey), ['encrypt', 'decrypt']);
  let raw, buffer;
  try {
    const saved = JSON.parse(localStorage.getItem(sessionName));
    if (device && saved && valid(Date.now(), saved.time)) {
      raw = new Uint8Array(await crypto.subtle.decrypt(
        sessionParams(bytes(saved.nonce), saved.time), device, bytes(saved.data)));
      buffer = await openBox(raw);
    }
  } catch {
    raw?.fill(0);
  }
  if (!buffer) {
    try { localStorage.removeItem(sessionName); } catch {}
    ({ raw, buffer } = await promptLogin(openBox, bytes(salt)));
  }

  let last = Date.now(), savedAt = 0, locked = false, timer;
  async function remember(time) {
    if (!device) return;
    savedAt = time;
    try {
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(sessionParams(nonce, time), device, raw);
      if (!locked && savedAt === time)
        localStorage.setItem(sessionName, JSON.stringify({ time, nonce: encode(nonce), data: encode(data) }));
    } catch {} // If storage is unavailable, require a password on the next launch.
  }
  function check(event) {
    const now = Date.now();
    if (locked || !valid(now, last)) {
      event?.stopImmediatePropagation();
      event?.preventDefault();
      if (locked) return;
      locked = true;
      raw.fill(0);
      document.documentElement.style.visibility = 'hidden';
      try { localStorage.removeItem(sessionName); } catch {}
      location.reload();
      return;
    }
    if (event?.isTrusted && ['keydown', 'pointerdown', 'wheel', 'input'].includes(event.type)) {
      last = now;
      if (now - savedAt >= 1000) void remember(now);
    }
    clearTimeout(timer);
    timer = setTimeout(check, idleLimit - (now - last));
  }
  await remember(last);
  for (const type of ['keydown', 'pointerdown', 'wheel', 'input', 'focus', 'pageshow', 'visibilitychange',
    'mqx-before-sync', 'mqx-sync-tick'])
    window.addEventListener(type, check, true);
  check();
  return buffer;
}
