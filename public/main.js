// ====== OFFICE CLIENT v5 ======
console.log('OFFICE CLIENT v5: Private chats, bubbles, auto-routing');

// ====== Голос агентов ======
let voiceEnabled = true;
let ruVoices = ;
function loadVoices(){
  if (!window.speechSynthesis) return;
  ruVoices = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ru'));
}
if (window.speechSynthesis){ loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

const AGENT_ID_BY_NAME = { 'Ассистент':'agent-assistant', 'Менеджер':'agent-manager' };
const AGENT_NAME_BY_ID = { 'agent-assistant':'Ассистент', 'agent-manager':'Менеджер' };

function speak(agentName, text){
  if (!voiceEnabled || !window.speechSynthesis || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ru-RU';
  if (ruVoices.length) u.voice = ruVoices[agentName === 'Менеджер' ? Math.min(1, ruVoices.length - 1) : 0];
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

// ====== Элементы ======
const statusEl = document.getElementById('netStatus');
const hintEl = document.getElementById('hint');
const inputEl = document.getElementById('chatInput');
const chatLog = document.getElementById('chatLog');
const inputBar = document.getElementById('inputBar');
const pcPanel = document.getElementById('pcPanel');
const pcTitle = document.getElementById('pcTitle');
const pcInput = document.getElementById('pcInput');
const onlineList = document.getElementById('onlineList');
const chatAreas = {
  general: document.getElementById('chat-general'),
  'agent-assistant': document.getElementById('chat-agent-assistant'),
  'agent-manager': document.getElementById('chat-agent-manager')
};

// ====== Состояние ======
let room = null, me = null, myName = '';
let currentAgent = null, seated = false, activeTab = 'general', onlineCount = 1;
const players = {};

function setStatus(t){ statusEl.textContent = t; }
function updateCount(){ setStatus('Подключено! В сети: ' + onlineCount); }

// Нижний лог — ТОЛЬКО общий чат. Личные сообщения агентов сюда не попадают.
function appendWorld(name, text){
  const div = document.createElement('div');
  div.className = 'chatline';
  div.textContent = name + ': ' + text;
  chatLog.appendChild(div);
  while (chatLog.children.length > 60) chatLog.removeChild(chatLog.firstChild);
}

// ====== Панель ======
function pushPanelMsg(agentId, name, text, mine){
  const area = chatAreas[agentId];
  if (!area) return;
  const div = document.createElement('div');
  div.className = 'pcmsg' + (mine ? ' mine' : '');
  const b = document.createElement('b');
  b.textContent = name + ':';
  div.appendChild(b);
  div.appendChild(document.createTextNode(' ' + text));
  area.appendChild(div);
  while (area.children.length > 200) area.removeChild(area.firstChild);
  area.scrollTop = area.scrollHeight;
}

function setActiveTab(id){
  activeTab = id;
  document.querySelectorAll('.contact').forEach(el => el.classList.toggle('active', el.dataset.chat === id));
  Object.keys(chatAreas).forEach(k => { chatAreas[k].style.display = (k === id) ? 'block' : 'none'; });
  pcTitle.textContent = (id === 'general') ? 'Общий чат' : AGENT_NAME_BY_ID[id];
}
document.querySelectorAll('.contact').forEach(el => el.addEventListener('click', () => setActiveTab(el.dataset.chat)));

function openPanel(){
  seated = true;
  pcPanel.classList.add('open');
  inputBar.style.display = 'none';
  hintEl.classList.add('hidden');
  setActiveTab(activeTab);
  setTimeout(() => pcInput.focus(), 350);
}
function closePanel(){
  seated = false;
  pcPanel.classList.remove('open');
  inputBar.style.display = 'flex';
  pcInput.blur();
}
document.getElementById('pcExit').onclick = closePanel;

function sendFromPanel(){
  const text = pcInput.value.trim();
  if (!text || !room) return;
  if (activeTab === 'general') room.send('chat', { message: text.slice(0, 200) });
  else room.send('agentChat', { agentId: activeTab, message: text.slice(0, 300) });
  pcInput.value = '';
}
document.getElementById('pcSend').onclick = sendFromPanel;
pcInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendFromPanel(); });

// Нижняя строка: если стоим рядом с агентом (или уже говорим с ним) — личный чат, иначе общий
function sendFromBar(){
  const text = inputEl.value.trim();
  if (!text || !room) return;
  const agent = currentAgent ? { name: currentAgent } : nearestAgent();
  if (agent) room.send('agentChat', { agentId: AGENT_ID_BY_NAME[agent.name], message: text.slice(0, 300) });
  else room.send('chat', { message: text.slice(0, 200) });
  inputEl.value = '';
}
document.getElementById('sendBtn').onclick = sendFromBar;
inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') sendFromBar(); });

const voiceBtn = document.getElementById('voiceToggle');
voiceBtn.onclick = () => {
  voiceEnabled = !voiceEnabled;
  voiceBtn.textContent = voiceEnabled ? '🔊' : '🔇';
  if (!voiceEnabled && window.speechSynthesis) speechSynthesis.cancel();
};

// ====== Онлайн-список ======
function refreshOnline(){
  onlineList.innerHTML = '';
  for (const [id, p] of Object.entries(players)){
    const row = document.createElement('div');
    row.className = 'online-row';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    row.appendChild(dot);
    row.appendChild(document.createTextNode(p.name + (id === me ? ' (вы)' : '')));
    onlineList.appendChild(row);
  }
}

// ====== Сцена ======
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x808a97);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 5, 10);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const dl = new THREE.DirectionalLight(0xffffff, 0.8);
dl.position.set(5, 10, 5); scene.add(dl);

const floor = new THREE.Mesh(new THREE.BoxGeometry(30, 0.2, 30), new THREE.MeshLambertMaterial({ color: 0x9aa3ad }));
floor.position.y = -0.1; scene.add(floor);

const wallMat = new THREE.MeshLambertMaterial({ color: 0x8b939c });
const wall1 = new THREE.Mesh(new THREE.BoxGeometry(30, 3, 0.5), wallMat);
wall1.position.set(0, 1.5, -15); scene.add(wall1);
const wall2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, 30), wallMat);
wall2.position.set(-15, 1.5, 0); scene.add(wall2);

[[-8,-6],[0,-6],[8,-6],[-4,0],[4,0]].forEach(pair => {
  const t = new THREE.Mesh(new THREE.BoxGeometry(3, 1.2, 1.5), new THREE.MeshLambertMaterial({ color: 0xb07a3f }));
  t.position.set(pair, 0.6, pair); scene.add(t);
});

// Рабочая станция
const WS = { x: 0, y: -9.5 };
const wsDesk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 1.6), new THREE.MeshLambertMaterial({ color: 0x4a4f57 }));
wsDesk.position.set(WS.x, 0.6, WS.y); scene.add(wsDesk);
const wsMonitor = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.2, 0.12), new THREE.MeshLambertMaterial({ color: 0x22262c }));
wsMonitor.position.set(WS.x, 1.8, WS.y - 0.4); scene.add(wsMonitor);
const wsScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0), new THREE.MeshBasicMaterial({ color: 0x41d0ff }));
wsScreen.position.set(WS.x, 1.8, WS.y - 0.33); scene.add(wsScreen);

// ====== Персонажи ======
function makeCharacter(color){
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 1.1, 16), new THREE.MeshLambertMaterial({ color: color }));
  body.position.y = 0.55; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 16, 12), new THREE.MeshLambertMaterial({ color: 0xf5f5f5 }));
  head.position.y = 1.35; g.add(head);
  scene.add(g);
  return g;
}
function makeLabel(text){
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(20,20,20,0.85)'; ctx.fillRect(0, 0, 256, 64);
  ctx.font = 'bold 36px sans-serif'; ctx.fillStyle = '#fff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(3, 0.75, 1); s.position.y = 2.0;
  return s;
}
function addPlayer(id, name, x, sy, color){
  if (players[id]) return;
  const mesh = makeCharacter(color);
  mesh.add(makeLabel(name));
  mesh.position.set(x, 0, sy);
  players[id] = { id: id, name: name, x: x, sy: sy, color: color, mesh: mesh, bubble: null, bubbleTimer: null };
}
function removePlayer(id){
  const p = players[id];
  if (!p) return;
  scene.remove(p.mesh);
  delete players[id];
  if (id === me) me = null;
  refreshOnline();
}

// ====== Облачко над головой ======
function makeBubbleSprite(text){
  const c = document.createElement('canvas');
  const probe = c.getContext('2d');
  const font = '26px sans-serif';
  probe.font = font;
  const words = String(text).split(/\s+/);
  const lines = ; let line = '';
  for (const w of words){
    const test = line ? line + ' ' + w : w;
    if (probe.measureText(test).width > 380 && line){ lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  c.width = 512;
  c.height = Math.max(56, lines.length * 36 + 20);
  const ctx = c.getContext('2d');
  ctx.font = font;
  ctx.fillStyle = 'rgba(20,20,20,0.9)'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, c.width / 2, 34 + i * 36));
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(6, 6 * c.height / c.width, 1);
  return s;
}
function showBubble(id, text){
  const p = players[id];
  if (!p) return;
  if (p.bubble){ p.mesh.remove(p.bubble); p.bubble = null; }
  const s = makeBubbleSprite(text);
  s.position.set(0, 2.9, 0);
  p.mesh.add(s);
  p.bubble = s;
  clearTimeout(p.bubbleTimer);
  p.bubbleTimer = setTimeout(() => { if (p.bubble){ p.mesh.remove(p.bubble); p.bubble = null; } }, 8000);
}

// ====== Вход и подключение ======
const loginScreen = document.getElementById('loginScreen');
const nameInput = document.getElementById('nameInput');
nameInput.value = localStorage.getItem('officeName') || '';
function doLogin(){
  const n = (nameInput.value.trim() || 'Гость').slice(0, 20);
  localStorage.setItem('officeName', n);
  myName = n;
  loginScreen.style.display = 'none';
  connect();
}
document.getElementById('loginBtn').onclick = doLogin;
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

function connect(){
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const client = new Colyseus.Client(proto + location.host);
  client.joinOrCreate('office-room', { name: myName }).then(r => {
    room = r;
    r.onMessage('welcome', msg => {
      me = msg.id;
      addPlayer(me, myName, 0, 3, msg.color);
      updateCount(); refreshOnline();
    });
    r.onMessage('join', m => { if (!players[m.id]) addPlayer(m.id, m.name, m.x, m.y, m.color); refreshOnline(); });
    r.onMessage('leave', m => removePlayer(m.id));
    r.onMessage('players', m => { onlineCount = m.count; updateCount(); });
    r.onMessage('move', m => {
      const p = players[m.id];
      if (p){ p.x = m.x; p.sy = m.y; p.mesh.position.set(m.x, 0, m.y); }
    });
    // Общий чат: нижний лог + вкладка в панели
    r.onMessage('chat', m => {
      appendWorld(m.player, m.message);
      pushPanelMsg('general', m.player, m.message, m.player === myName);
    });
    // Личный чат: ТОЛЬКО в личную вкладку агента
    r.onMessage('agentMsg', m => {
      pushPanelMsg(m.agentId, m.player, m.message, m.mine);
      if (!m.mine) speak(AGENT_NAME_BY_ID[m.agentId] || '', m.message);
    });
    // Облачко над головой (и у агентов, и у игроков)
    r.onMessage('bubble', m => showBubble(m.id, m.text));
  }).catch(e => setStatus('Ошибка подключения: ' + e.message));
}

// ====== Управление ======
const keys = {};
let lastSent = 0;

function nearestAgent(){
  const mine = players[me];
  if (!mine) return null;
  let best = null, bd = 2.5;
  for (const id of Object.keys(players)){
    if (!AGENT_NAME_BY_ID[players[id].name]) continue;
    const d = Math.hypot(mine.x - players[id].x, mine.sy - players[id].sy);
    if (d < bd){ bd = d; best = players[id]; }
  }
  return best;
}
function nearWorkstation(){
  const mine = players[me];
  if (!mine) return false;
  return Math.hypot(mine.x - WS.x, mine.sy - WS.y) < 2.6;
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape'){
    if (seated){ closePanel(); return; }
    if (currentAgent){ currentAgent = null; hintEl.classList.add('hidden'); inputEl.blur(); return; }
    return;
  }
  const ae = document.activeElement;
  if (ae === inputEl || ae === pcInput || ae === nameInput) return;
  keys[e.code] = true;
  if (e.code === 'KeyE' && !seated){
    if (nearWorkstation()){ openPanel(); return; }
    const agent = nearestAgent();
    if (agent){
      currentAgent = agent.name;
      hintEl.textContent = 'Разговор с ' + agent.name + ' (Esc — закончить)';
      hintEl.classList.remove('hidden');
      inputEl.focus();
    }
  }
});
document.addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });

// ====== Орбитальная камера ======
let camTheta = 0, camPhi = 0.65, camDist = 8;
const camLook = new THREE.Vector3(0, 1, 3);
let dragging = false, lastX = 0, lastY = 0;
renderer.domElement.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointermove', e => {
  if (!dragging || seated) return;
  camTheta -= (e.clientX - lastX) * 0.005;
  camPhi = Math.max(0.1, Math.min(1.4, camPhi + (e.clientY - lastY) * 0.005));
  lastX = e.clientX; lastY = e.clientY;
});
addEventListener('wheel', e => {
  if (seated) return;
  camDist = Math.max(3, Math.min(16, camDist + e.deltaY * 0.01));
});

// ====== Цикл ======
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

function animate(t){
  requestAnimationFrame(animate);
  const mine = players[me];
  if (mine && !seated){
    const speed = 0.08;
    let dx = 0, dz = 0;
    if (keys['KeyW'] || keys['ArrowUp'])    { dx -= Math.sin(camTheta); dz -= Math.cos(camTheta); }
    if (keys['KeyS'] || keys['ArrowDown'])  { dx += Math.sin(camTheta); dz += Math.cos(camTheta); }
    if (keys['KeyA'] || keys['ArrowLeft'])  { dx -= Math.cos(camTheta); dz += Math.sin(camTheta); }
    if (keys['KeyD'] || keys['ArrowRight']) { dx += Math.cos(camTheta); dz -= Math.sin(camTheta); }
    const len = Math.hypot(dx, dz);
    if (len > 0){
      dx = dx / len * speed; dz = dz / len * speed;
      mine.x = Math.max(-14, Math.min(14, mine.x + dx));
      mine.sy = Math.max(-14, Math.min(14, mine.sy + dz));
      mine.mesh.position.set(mine.x, 0, mine.sy);
      if (t - lastSent > 100 && room){ lastSent = t; room.send('move', { x: mine.x, y: mine.sy }); }
    }
    const px = mine.x + Math.sin(camTheta) * Math.cos(camPhi) * camDist;
    const py = 1 + Math.sin(camPhi) * camDist;
    const pz = mine.sy + Math.cos(camTheta) * Math.cos(camPhi) * camDist;
    camera.position.lerp(new THREE.Vector3(px, py, pz), 0.15);
    camLook.lerp(new THREE.Vector3(mine.x, 1, mine.sy), 0.15);
    camera.lookAt(camLook);
    if (currentAgent){
      // Ушли от агента — разговор закончился
      const ag = nearestAgent();
      if (!ag || ag.name !== currentAgent){
        currentAgent = null;
        hintEl.classList.add('hidden');
        inputEl.blur();
      }
    } else {
      const near = nearestAgent();
      if (near){
        hintEl.textContent = 'Нажмите E — поговорить с ' + near.name;
        hintEl.classList.remove('hidden');
      } else if (nearWorkstation()){
        hintEl.textContent = 'Нажмите E — сесть за ПК';
        hintEl.classList.remove('hidden');
      } else {
        hintEl.classList.add('hidden');
      }
    }
  } else if (seated){
    camera.position.lerp(new THREE.Vector3(0, 1.8, -7.6), 0.12);
    camLook.lerp(new THREE.Vector3(0, 1.5, -9.5), 0.12);
    camera.lookAt(camLook);
  }
  renderer.render(scene, camera);
}
animate(0);
