// ===== ตั้งค่า Blynk =====
const SERVER = 'https://sgp1.blynk.cloud/external/api';
const TOKEN = '-47yWtDexCyp5xS8LPXc8qCdGcXWGVoo';
const PINS = { hum: 'V0', temp: 'V1', led1: 'V2', led2: 'V3' };
const NAMES = { hum: 'Humidity', temp: 'Temperature', led1: 'LED 1', led2: 'LED 2' };
const INTERVAL = 3000; // อ่านค่าทุก 3 วินาที
const MAX_POINTS = 30;

const $ = id => document.getElementById(id);
const values = { hum: null, temp: null, led1: null, led2: null };
const history = []; // เก็บเฉพาะตั้งแต่เปิดหน้า
const busy = {};    // LED ที่กำลังส่งคำสั่ง
const version = { led1: 0, led2: 0 }; // กันค่าเก่ามาทับคำสั่งใหม่
let lastState = '';

async function api(path) {
  const res = await fetch(`${SERVER}/${path}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text}`);
  return text;
}

// รองรับคำตอบแบบ 25, "25" หรือ ["25"]
async function readPin(pin) {
  let data = (await api(`get?token=${TOKEN}&${pin}`)).trim();
  try { data = JSON.parse(data); } catch {}
  if (Array.isArray(data)) data = data[0];
  const n = Number(data);
  if (data === '' || data === null || !Number.isFinite(n)) throw new Error(`${pin} ไม่มีข้อมูล`);
  return n;
}

function addLog(message) {
  const li = document.createElement('li');
  li.textContent = message;
  const time = document.createElement('small');
  time.textContent = new Date().toLocaleTimeString('th-TH');
  li.append(time);
  $('log').prepend(li);
  while ($('log').children.length > 30) $('log').lastChild.remove();
}

function setState(state, message) {
  $('dot').className = `dot ${state}`;
  $('conn').textContent = message;
  if (message !== lastState) addLog(message);
  lastState = message;
}

async function refresh() {
  const keys = Object.keys(PINS);
  const before = { ...version };
  const [online, ...results] = await Promise.allSettled([
    api(`isHardwareConnected?token=${TOKEN}`),
    ...keys.map(k => readPin(PINS[k]))
  ]);

  keys.forEach((k, i) => {
    if (busy[k] || (k in version && before[k] !== version[k])) return;
    values[k] = results[i].status === 'fulfilled' ? results[i].value : null;
  });

  const failed = results.filter(r => r.status === 'rejected').length;
  const isOnline = online.status === 'fulfilled' && online.value.trim() === 'true';

  if (failed === keys.length) setState('off', 'เชื่อมต่อ Blynk ไม่ได้');
  else if (online.status !== 'fulfilled') setState('', 'ตรวจสถานะอุปกรณ์ไม่ได้');
  else if (!isOnline) setState('off', 'อุปกรณ์ออฟไลน์ (แสดงค่าล่าสุด)');
  else if (failed) setState('', 'อ่านค่าได้ไม่ครบ');
  else setState('on', 'อุปกรณ์ออนไลน์');

  if (failed < keys.length) $('updated').textContent = new Date().toLocaleTimeString('th-TH');

  // บันทึกกราฟเมื่ออ่านค่าได้ (ถ้าบอร์ดออฟไลน์ จะเป็นค่าล่าสุดที่ Blynk เก็บไว้)
  if (values.temp !== null || values.hum !== null) {
    history.push({ temp: values.temp, hum: values.hum });
    if (history.length > MAX_POINTS) history.shift();
  }
  render();
}

async function loop() {
  try { await refresh(); } finally { setTimeout(loop, INTERVAL); }
}

async function setLed(key, on) {
  busy[key] = true;
  version[key]++;
  $(key).disabled = true;
  try {
    await api(`update?token=${TOKEN}&${PINS[key]}=${on ? 1 : 0}`);
    values[key] = on ? 1 : 0;
    addLog(`สั่ง ${NAMES[key]} ${on ? 'เปิด' : 'ปิด'}`);
  } catch {
    addLog(`สั่ง ${NAMES[key]} ไม่สำเร็จ`);
  } finally {
    busy[key] = false;
    version[key]++;
    render();
  }
}

const fmt = (v, unit) => v === null ? '--' : `${Math.round(v * 10) / 10}${unit}`;
const onOff = v => v === null ? '--' : v > 0 ? 'ON' : 'OFF';

function setArc(id, percent) {
  const el = $(id);
  const p = Math.max(0, Math.min(100, percent ?? 0));
  el.style.opacity = p > 0 ? 1 : 0;
  el.style.strokeDasharray = `${p} 200`;
}

function render() {
  const { temp, hum } = values;
  $('sTemp').textContent = fmt(temp, ' °C');
  $('sHum').textContent = fmt(hum, ' %');
  $('hum').textContent = fmt(hum, '%');
  $('temp').textContent = fmt(temp, '');
  setArc('gHum', hum);
  setArc('gTemp', temp === null ? 0 : temp * 100 / 60); // เกจ 0-60 °C

  ['led1', 'led2'].forEach((k, i) => {
    $(`sLed${i + 1}`).textContent = onOff(values[k]);
    if (busy[k]) return;
    $(k).checked = values[k] > 0;
    $(k).disabled = values[k] === null;
  });

  $('rows').innerHTML = Object.keys(PINS).map(k => {
    const v = values[k];
    const shown = k.startsWith('led') ? onOff(v) : fmt(v, k === 'temp' ? ' °C' : ' %');
    return `<tr><td>${NAMES[k]}</td><td>${PINS[k]}</td><td>${shown}</td><td>${v === null ? 'ไม่มีข้อมูล' : `<progress max="${k.startsWith('led') ? 1 : k === 'temp' ? 60 : 100}" value="${v}"></progress>`}</td></tr>`;
  }).join('');

  for (const k of Object.keys(PINS)) {
    const v = values[k];
    $(`m${k}`).textContent = k.startsWith('led') ? onOff(v) : fmt(v, k === 'temp' ? '°C' : '%');
    $(`p${k}`).value = v === null ? 0 : v;
  }
  filterRows();

  drawLine();
  drawBars();
}

function filterRows() {
  const q = $('search').value.trim().toLowerCase();
  for (const row of $('rows').children) row.hidden = !row.textContent.toLowerCase().includes(q);
}

function drawLine() {
  const x = i => 35 + i * 555 / (MAX_POINTS - 1);
  const y = v => 200 - Math.max(0, Math.min(100, v)) * 1.9;
  let svg = '<defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0176fa" stop-opacity=".7"/><stop offset="1" stop-color="#0176fa" stop-opacity="0"/></linearGradient></defs>';
  for (let v = 0; v <= 100; v += 20)
    svg += `<line x1="35" x2="590" y1="${y(v)}" y2="${y(v)}" stroke="#ffffff22" stroke-dasharray="4"/><text x="5" y="${y(v) + 3}">${v}</text>`;

  for (const [key, color] of [['hum', '#3b8cff'], ['temp', '#2ee6ff']]) {
    const pts = history.map((d, i) => d[key] === null ? null : [x(i), y(d[key])]).filter(Boolean);
    if (!pts.length) continue;
    let d = `M${pts[0]}`;
    for (let i = 1; i < pts.length; i++) {
      const mid = (pts[i - 1][0] + pts[i][0]) / 2;
      d += ` C${mid},${pts[i - 1][1]} ${mid},${pts[i][1]} ${pts[i]}`;
    }
    if (key === 'hum') svg += `<path d="${d} L${pts.at(-1)[0]},200 L${pts[0][0]},200 Z" fill="url(#fill)"/>`;
    svg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="3.5" fill="${color}"/>`;
  }
  if (!history.length) svg += `<text x="300" y="105" text-anchor="middle">กำลังรอข้อมูล... (${$('conn').textContent})</text>`;
  $('line').innerHTML = svg;
}

function drawBars() {
  const temps = history.map(d => d.temp).filter(v => v !== null);
  let svg = '';
  for (let v = 0; v <= 60; v += 20)
    svg += `<text x="2" y="${118 - v * 1.8}">${v}</text>`;
  temps.slice(-9).forEach((v, i) => {
    const h = Math.max(0, Math.min(60, v)) * 1.8;
    svg += `<rect x="${35 + i * 29}" y="${115 - h}" width="5" height="${h}" rx="2.5" fill="#fff"/>`;
  });
  $('bars').innerHTML = svg;
}

['led1', 'led2'].forEach(k => $(k).addEventListener('change', e => setLed(k, e.target.checked)));
$('search').addEventListener('input', filterRows);
render();
loop();
