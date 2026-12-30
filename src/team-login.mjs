const sessionName = 'mqx-team-session-v1';
const passwordName = 'mqx-team-password-v1';
const encoder = new TextEncoder();
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const encode = data => btoa(String.fromCharCode(...new Uint8Array(data)));
const weekKey = (date = new Date()) => {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const mondayOffset = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - mondayOffset + 3);
  const firstThursday = new Date(day.getFullYear(), 0, 4);
  const week = 1 + Math.round((day - firstThursday) / (7 * 24 * 60 * 60 * 1000));
  return `${day.getFullYear()}-${String(week).padStart(2, '0')}`;
};
const valid = (now, week) => typeof week === 'string' && week === weekKey(new Date(now));
const aesKey = (raw, uses) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, uses);
const derive = async (password, salt) => {
  const source = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, source, 256));
};
const passwordRecord = salt => `${passwordName}-${encode(salt)}`;
function rotationPassword(teamPasswords, now = new Date()) {
  if (!teamPasswords?.passwords?.length) return '';
  const start = String(teamPasswords.startMonth || '').match(/^(\d{4})-(\d{2})$/);
  if (!start) return '';
  const year = now.getFullYear();
  const monthNumber = now.getMonth() + 1;
  const month = (year - Number(start[1])) * 12 + monthNumber - Number(start[2]);
  const monthKey = `${year}-${String(monthNumber).padStart(2, '0')}`;
  const explicit = teamPasswords.passwords.find(item =>
    item && typeof item === 'object' && item.month === monthKey && typeof item.password === 'string');
  if (explicit?.password) return explicit.password;
  const legacy = teamPasswords.passwords[Math.max(0, month)];
  return (typeof legacy === 'string' ? legacy : legacy?.password) || teamPasswords.fallback || '';
}
function parseTeamPasswords(value) {
  if (!value) return null;
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value.trim()) : value;
    if (parsed?.passwords?.length && Array.isArray(parsed.passwords) &&
        parsed.admin && parsed.fallback && rotationPassword(parsed)) return parsed;
  } catch {}
  throw Error('团队密码配置无效');
}
function passwordCandidates(teamPasswords) {
  if (!teamPasswords) return [];
  const list = [];
  const add = value => {
    if (typeof value === 'string' && value && !list.includes(value)) list.push(value);
  };
  add(rotationPassword(teamPasswords));
  add(teamPasswords.fallback);
  add(teamPasswords.admin);
  return list;
}
const readPasswordRecord = salt => {
  try {
    const record = JSON.parse(localStorage.getItem(passwordRecord(salt)));
    if (
      record?.version !== 1 ||
      bytes(record.salt).length !== 16 ||
      bytes(record.iv).length !== 12 ||
      bytes(record.data).length <= 16
    ) return null;
    return record;
  } catch {
    return null;
  }
};
async function savePassword(raw, password, packageSalt) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(password, salt);
  try {
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await aesKey(key, ['encrypt']),
      raw,
    );
    localStorage.setItem(passwordRecord(packageSalt), JSON.stringify({
      version: 1,
      salt: encode(salt),
      iv: encode(iv),
      data: encode(data),
    }));
  } finally {
    key.fill(0);
  }
}

async function promptLogin(openBox, salt, teamPasswords) {
  const section = document.querySelector('#welcome section');
  const original = [...section.children];
  return new Promise(resolve => {
    const showLogin = message => {
      const form = document.createElement('form');
      form.id = 'teamLogin';
      form.innerHTML = `<div class="setupBrand"><span class="brandIcon" aria-hidden="true"></span>梦柒兮 · 团队版</div>
        <h1>登录工作台</h1>
        <input id="teamPassword" type="password" aria-label="团队密码" placeholder="请输入团队密码" autocomplete="off" required>
        <p role="alert">${message || ''}</p>
        <div class="teamLoginActions"><button class="primary" type="submit">登录</button><button id="changeTeamPassword" type="button">修改密码</button></div>`;
      section.replaceChildren(form);
      const input = form.querySelector('input');
      const button = form.querySelector('.primary');
      const status = form.querySelector('p');
      input.focus();
      form.onsubmit = async event => {
        event.preventDefault();
        if (button.disabled || !input.value) return;
        button.disabled = input.disabled = true;
        const password = input.value;
        input.value = '';
        let raw, buffer;
        try {
          const saved = readPasswordRecord(salt);
          if (saved) {
            const key = await derive(password, bytes(saved.salt));
            try {
              raw = new Uint8Array(await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: bytes(saved.iv) },
                await aesKey(key, ['decrypt']),
                bytes(saved.data),
              ));
            } finally {
              key.fill(0);
            }
            buffer = await openBox(raw);
          } else {
            if (!teamPasswords) {
              raw = await derive(password, salt);
              buffer = await openBox(raw);
            } else {
              const known = passwordCandidates(teamPasswords);
              if (password !== rotationPassword(teamPasswords) && password !== teamPasswords.admin)
                throw Error('invalid password');
              let lastError;
              for (const candidate of known) {
                const candidateRaw = await derive(candidate, salt);
                try {
                  const candidateBuffer = await openBox(candidateRaw);
                  raw = candidateRaw;
                  buffer = candidateBuffer;
                  break;
                } catch (error) {
                  lastError = error;
                  candidateRaw.fill(0);
                }
              }
              if (!buffer) throw lastError || Error('invalid password');
            }
          }
          section.replaceChildren(...original);
          resolve({ raw, buffer });
        } catch {
          raw?.fill(0);
          status.textContent = '密码不正确，请重新输入。';
          button.disabled = input.disabled = false;
          input.focus();
        }
      };
      form.querySelector('#changeTeamPassword').onclick = () => showChange();
    };
    const showChange = () => {
      const form = document.createElement('form');
      form.id = 'teamPasswordChange';
      form.innerHTML = `<div class="setupBrand"><span class="brandIcon" aria-hidden="true"></span>梦柒兮 · 团队版</div>
        <h1>修改团队密码</h1>
        <input id="teamMasterPassword" type="password" aria-label="默认密码" placeholder="请输入默认密码" autocomplete="off" required>
        <input id="teamNewPassword" type="password" aria-label="新密码" placeholder="请输入新密码（至少 8 位）" autocomplete="new-password" minlength="8" required>
        <input id="teamConfirmPassword" type="password" aria-label="确认新密码" placeholder="再次输入新密码" autocomplete="new-password" minlength="8" required>
        <p role="alert"></p>
        <div class="teamLoginActions"><button class="primary" type="submit">保存密码</button><button id="cancelTeamPassword" type="button">返回登录</button></div>`;
      section.replaceChildren(form);
      const master = form.querySelector('#teamMasterPassword');
      const next = form.querySelector('#teamNewPassword');
      const confirm = form.querySelector('#teamConfirmPassword');
      const button = form.querySelector('.primary');
      const status = form.querySelector('p');
      master.focus();
      form.querySelector('#cancelTeamPassword').onclick = () => showLogin();
      form.onsubmit = async event => {
        event.preventDefault();
        if (button.disabled) return;
        if (next.value.length < 8) {
          status.textContent = '新密码至少需要 8 位。';
          next.focus();
          return;
        }
        if (next.value !== confirm.value) {
          status.textContent = '两次输入的新密码不一致。';
          confirm.focus();
          return;
        }
        button.disabled = master.disabled = next.disabled = confirm.disabled = true;
        const password = master.value;
        const newPassword = next.value;
        master.value = next.value = confirm.value = '';
        let raw, verified = false;
        try {
          const known = teamPasswords ? passwordCandidates(teamPasswords) : [];
          if (teamPasswords && password !== teamPasswords.fallback && password !== teamPasswords.admin)
            throw Error('invalid password');
          const candidates = teamPasswords ? known : [password];
          let verifiedPassword = '';
          for (const candidate of candidates) {
            const candidateRaw = await derive(candidate, salt);
            try {
              const candidateBuffer = await openBox(candidateRaw);
              new Uint8Array(candidateBuffer).fill(0);
              raw = candidateRaw;
              verifiedPassword = candidate;
              break;
            } catch {
              candidateRaw.fill(0);
            }
          }
          if (!raw || !verifiedPassword) throw Error('invalid password');
          verified = true;
          await savePassword(raw, newPassword, salt);
          raw.fill(0);
          showLogin('密码已修改，请使用新密码登录。');
        } catch {
          raw?.fill(0);
          status.textContent = verified ? '密码保存失败，请检查本机存储权限。' : '默认密码不正确，密码未修改。';
          button.disabled = master.disabled = next.disabled = confirm.disabled = false;
          master.focus();
        }
      };
    };
    showLogin();
  });
}

// Only the encrypted session travels with the profile. The device key stays outside the delivery folder.
export async function unlockTeam({ salt, iv, box, deviceKey, teamPasswords }) {
  if (bytes(salt).length !== 16 || bytes(iv).length !== 12 || bytes(box).length <= 16)
    throw Error('团队授权格式无效');
  const openBox = async raw => crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(iv) }, await aesKey(raw, ['decrypt']), bytes(box));
  const sessionParams = (nonce, week) => ({
    name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(`${salt}:${week}`),
  });
  const device = deviceKey && await aesKey(bytes(deviceKey), ['encrypt', 'decrypt']);
  let raw, buffer;
  try {
    const saved = JSON.parse(localStorage.getItem(sessionName));
    if (device && saved && valid(Date.now(), saved.week)) {
      raw = new Uint8Array(await crypto.subtle.decrypt(
        sessionParams(bytes(saved.nonce), saved.week), device, bytes(saved.data)));
      buffer = await openBox(raw);
    }
  } catch {
    raw?.fill(0);
  }
  if (!buffer) {
    try { localStorage.removeItem(sessionName); } catch {}
    ({ raw, buffer } = await promptLogin(openBox, bytes(salt), parseTeamPasswords(teamPasswords)));
  }

  const sessionWeek = weekKey();
  let locked = false;
  if (device) {
    try {
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(sessionParams(nonce, sessionWeek), device, raw);
      localStorage.setItem(sessionName, JSON.stringify({ week: sessionWeek, nonce: encode(nonce), data: encode(data) }));
    } catch {} // If storage is unavailable, require a password on the next launch.
  }
  raw.fill(0);
  function check(event) {
    const now = Date.now();
    if (locked || sessionWeek !== weekKey(new Date(now))) {
      event?.stopImmediatePropagation();
      event?.preventDefault();
      if (locked) return;
      locked = true;
      document.documentElement.style.visibility = 'hidden';
      try { localStorage.removeItem(sessionName); } catch {}
      location.reload();
      return;
    }
    if (event) return;
    const next = new Date(now);
    const mondayOffset = (next.getDay() + 6) % 7;
    next.setHours(0, 0, 0, 0);
    next.setDate(next.getDate() + 7 - mondayOffset);
    setTimeout(check, Math.max(1000, next.getTime() - now + 50));
  }
  for (const type of ['keydown', 'pointerdown', 'wheel', 'input', 'focus', 'pageshow', 'visibilitychange',
    'mqx-before-sync', 'mqx-sync-tick'])
    window.addEventListener(type, check, true);
  check();
  return buffer;
}
