// ================== Голос агентов ==================
let voiceEnabled = true;
let ruVoices = [];
function loadVoices(){
  if (!window.speechSynthesis) return;
  ruVoices = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ru'));
}
if (window.speechSynthesis){
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}
function speak(agentName, text){
  if (!voiceEnabled || !window.speechSynthesis || !text) return;
  speechSynthesis.cancel(); // новая реплика перебивает недоговорённую
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ru-RU';
  if (ruVoices.length){
    u.voice = ruVoices[agentName === 'Менеджер' ? Math.min(1, ruVoices.length - 1) : 0];
  }
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

const AGENT_NAMES  = { 'Ассистент':'agent-assistant', 'Менеджер':'agent-manager' };
const AGENT_LABELS = { 'agent-assistant':'Ассистент', 'agent-manager':'Менеджер' };

// ================== Мировой чат ==================
const chatLog = document.getElementById('chatLog');
function appendWorldChat(name, text){
  const div = document.createElement('div');
  div.className = 'chatline';
  div.textContent = name + ': ' + text;
  chatLog.appendChild(div);
  while (chatLog.children.length > 60) chatLog.removeChild(chatLog.firstChild);
}

// ================== Панель рабочей станции ==================
const pcPanel   = document.getElementById('pcPanel');
const pcChatArea= document.getElementById('pcChatArea');
const pcTitle   = document.getElementById('pcTitle');
const pcInput   = document.getElementById('pcInput');
const onlineList= document.getElementById('onlineList');

let pcMode = false;
let activeTab = 'general';
const PC_POS = { x: 0, z: 7 };

const panelStore = { 'agent-assistant': [], 'agent-manager': [], 'general': [] };

function tabTitle(tab){
  return tab === 'general' ? 'Общий чат' : AGENT_LABELS[tab];
}

function renderPanel(){
  pcChatArea.innerHTML = '';
  pcTitle.textContent = tabTitle(activeTab);
  for (const m of panelStore[activeTab]){
    const div = document.createElement('div');
    div.className = 'pcmsg' + (AGENT_NAMES[m.name] ? ' agent' : '');
    const b = document.createElement('b');
    b.textContent = m.name + ':';
    div.appendChild(b);
    div.appendChild(document.createTextNode(' ' + m.text));
    pcChatArea.appendChild(div);
  }
  pcChatArea.scrollTop = pcChatArea.scrollHeight;
}

function addPanelMsg(tab, name, text){
  if (!panelStore[tab]) return;
  panelStore[tab].push({ name: name, text: text });
  if (panelStore[tab].length > 100) panelStore[tab].shift();
  if (pcMode && tab === activeTab) renderPanel();
}

function renderOnline(){
  onlineList.innerHTML = '';
  for (const id of Object.keys(players)){
    const p = players[id];
    const div = document.createElement('div');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    div.appendChild(dot);
    div.appendChild(document.createTextNode(p.name + (id === me ? ' (вы)' : '')));
    onlineList.appendChild(div);
  }
}

document.querySelectorAll('.contact').forEach(el => {
  el.onclick = () => {
    activeTab = el.dataset.tab;
    document.querySelectorAll('.contact').forEach(c => c.classList.toggle('active', c === el));
    renderPanel();
    pcInput.focus();
  };
});

function enterPC(){
  if (pcMode) return;
  pcMode = true;
  currentAgent = null;
  pcPanel.classList.add('open');
  hintEl.classList.add('hidden');
  renderPanel();
  renderOnline();
  setTimeout(() => pcInput.focus(), 100);
}

function exitPC(){
  if (!pcMode) return;
  pcMode = false;
  pcPanel.classList.remove('open');
  pcInput.blur();
}

document.getElementById('pcExit').onclick = exitPC;

function sendPC(){
  const text = pcInput.value.trim();
  if (!text || !room) return;
  if (activeTab === 'general'){
    room.send('chat', { message: text.slice(0, 200) });
  } else {
    room.send('agentChat', { agentId: activeTab, message: text.slice(0, 300) });
  }
  pcInput.value = '';
}
document.getElementById('pcSend').onclick = sendPC;
pcInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') sendPC();
  if (e.key === 'Escape') exitPC();
});

// ================== Подключение ==================
const statusEl = document.getElementById('netStatus');
const hintEl   = document.getElementById('hint');
const inputEl  = document.getElementById('chatInput');

let myName = localStorage.getItem('officeName');
if (!myName){
  myName = (prompt('Как вас зовут?', 'Гость') || 'Гость').slice(0, 20);
  localStorage.setItem('officeName', myName);
}

const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
const client = new Colyseus.Client(proto + location.host);

let room = null;
let me = null;
let currentAgent = null;
let onlineCount = 1;

const players = {}; // id -> { name, x, sy, color, mesh }

function setStatus(t){ statusEl.textContent = t; }
function updateCount(){ setStatus('Подключено! В сети: ' + onlineCount); }

// ================== Сцена ==================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x808a97);
const camera = new THREE.PerspectiveCamera(60, innerWidth/innerHeight, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias:true });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const dl = new THREE.DirectionalLight(0xffffff, 0.8);
dl.position.set(5, 10, 5); scene.add(dl);

// Пол
const floor = new THREE.Mesh(
  new THREE.BoxGeometry(30, 0.2, 30),
  new THREE.MeshLambertMaterial({ color: 0x9aa3ad })
);
floor.position.y = -0.1; scene.add(floor);

// Стены
const wallMat = new THREE.MeshLambertMaterial({ color: 0x8b939c });
const wall1 = new THREE.Mesh(new THREE.BoxGeometry(30, 3, 0.5), wallMat);
wall1.position.set(0, 1.5, -15); scene.add(wall1);
const wall2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, 30), wallMat);
wall2.position.set(-15, 1.5, 0); scene.add(wall2);

// Столы
[[-8,-6],[0,-6],[8,-6],[-4,0],[4,0]].forEach(([x, z]) => {
  const t = new THREE.Mesh(
    new THREE.BoxGeometry(3, 1.2, 1.5),
    new THREE.MeshLambertMaterial({ color: 0xb07a3f })
  );
  t.position.set(x, 0.6, z); scene.add(t);
});

// Рабочая станция: стол, монитор и светящийся экран
const pcDesk = new THREE.Mesh(
  new THREE.BoxGeometry(3.4, 1.2, 1.6),
  new THREE.MeshLambertMaterial({ color: 0x3b4a5a })
);
pcDesk.position.set(PC_POS.x, 0.6, PC_POS.z); scene.add(pcDesk);

const monitor = new THREE.Mesh(
  new THREE.BoxGeometry(2.2, 1.3, 0.12),
  new THREE.MeshLambertMaterial({ color: 0x101418 })
);
monitor.position.set(PC_POS.x, 1.9, PC_POS.z - 0.3); scene.add(monitor);

const screen = new THREE.Mesh(
  new THREE.PlaneGeometry(2.0, 1.1),
  new THREE.MeshBasicMaterial({ color: 0x39c2ff })
);
screen.position.set(PC_POS.x, 1.9, PC_POS.z - 0.23); scene.add(screen);

const pcLabel = label('Рабочая станция');
pcLabel.position.set(PC_POS.x, 3.1, PC_POS.z); scene.add(pcLabel);

function makeCharacter(color){
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.4, 1.1, 16),
    new THREE.MeshLambertMaterial({ color: color })
  );
  body.position.y = 0.55; g.add(body);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 16, 12),
    new THREE.MeshLambertMaterial({ color: 0xf5f5f5 })
  );
  head.position.y = 1.35; g.add(head);
  scene.add(g);
  return g;
}

function label(text){
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(20,20,20,0.85)'; ctx.fillRect(0, 0, 256, 64);
  ctx.font = 'bold 30px sans-serif'; ctx.fillStyle = '#fff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(3, 0.75, 1); s.position.y = 2.0;
  return s;
}

function addPlayer(id, name, x, sy, color){
  if (players[id]) return;
  const mesh = makeCharacter(color);
  mesh.add(label(name));
  mesh.position.set(x, 0, sy);
  players[id] = { name: name, x: x, sy: sy, color: color, mesh: mesh };
  if (pcMode) renderOnline();
}

function removePlayer(id){
  const p = players[id];
  if (!p) return;
  scene.remove(p.mesh);
  delete players[id];
  if (pcMode) renderOnline();
  if (id === me) me = null;
}

client.joinOrCreate('office-room', { name: myName }).then(r => {
  room = r;
  r.onMessage('welcome', msg => {
    me = msg.id;
    addPlayer(me, myName, 0, 3, msg.color);
    updateCount(); renderOnline();
  });
  r.onMessage('join', m => {
    if (!players[m.id]) addPlayer(m.id, m.name, m.x, m.y, m.color);
  });
  r.onMessage('leave', m => removePlayer(m.id));
  r.onMessage('players', m => { onlineCount = m.count; updateCount(); });
  r.onMessage('move', m => {
    const p = players[m.id];
    if (p){ p.x = m.x; p.sy = m.y; p.mesh.position.set(m.x, 0, m.y); }
  });
  r.onMessage('chat', msg => {
    appendWorldChat(msg.player, msg.message);
    if (AGENT_NAMES[msg.player]){
      // Реплика агента: в его личную вкладку панели
      addPanelMsg(AGENT_NAMES[msg.player], msg.player, msg.message);
      speak(msg.player, msg.message);
    } else if (msg.player.indexOf('(-> ') !== -1){
      // Эхо собственного сообщения агенту из поля панели
      const target = msg.player.indexOf('Ассистент') !== -1 ? 'agent-assistant' : 'agent-manager';
      addPanelMsg(target, myName, msg.message);
    } else {
      addPanelMsg('general', msg.player, msg.message);
    }
  });
}).catch(e => setStatus('Ошибка подключения: ' + e.message));

// ================== Управление ==================
const keys = {};
let lastSent = 0;

// Орбитальная камера
let camYaw = 0, camPitch = 0.55, camDist = 9;
let dragging = false, lastX = 0, lastY = 0;
const camTargetPos = new THREE.Vector3(0, 2.4, 10.6);
const camTargetLook = new THREE.Vector3(PC_POS.x, 1.6, PC_POS.z);

renderer.domElement.addEventListener('pointerdown', e => {
  dragging = true; lastX = e.clientX; lastY = e.clientY;
});
window.addEventListener('pointerup', () => dragging = false);
window.addEventListener('pointermove', e => {
  if (!dragging || pcMode) return;
  camYaw   -= (e.clientX - lastX) * 0.005;
  camPitch  = Math.max(0.15, Math.min(1.2, camPitch + (e.clientY - lastY) * 0.004));
  lastX = e.clientX; lastY = e.clientY;
});
renderer.domElement.addEventListener('wheel', e => {
  if (pcMode) return;
  e.preventDefault();
  camDist = Math.max(3, Math.min(16, camDist + e.deltaY * 0.01));
}, { passive: false });

function nearestAgent(){
  const mine = players[me];
  if (!mine) return null;
  let best = null, bd = 2.5;
  for (const id of Object.keys(players)){
    if (!AGENT_NAMES[players[id].name]) continue;
    const d = Math.hypot(mine.x - players[id].x, mine.sy - players[id].sy);
    if (d < bd){ bd = d; best = players[id]; }
  }
  return best;
}

function distToPC(){
  const mine = players[me];
  if (!mine) return 99;
  return Math.hypot(mine.x - PC_POS.x, mine.sy - PC_POS.z);
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape'){
    if (pcMode){ exitPC(); return; }
    if (currentAgent){
      currentAgent = null;
      hintEl.classList.add('hidden');
      inputEl.blur();
    }
    return;
  }
  if (pcMode) return; // за ПК движение не нужно
  if (document.activeElement === inputEl) return;

  keys[e.code] = true;
  if (e.code === 'KeyE'){
    if (distToPC() < 2.6){ enterPC(); return; }
    const agent = nearestAgent();
    if (agent){
      currentAgent = agent;
      hintEl.textContent = 'Разговор с ' + agent.name + ' (Esc — закончить)';
      hintEl.classList.remove('hidden');
      inputEl.focus();
    }
  }
});
document.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k of Object.keys(keys)) keys[k] = false; });

function sendMessage(){
  const text = inputEl.value.trim();
  if (!text || !room) return;
  if (currentAgent){
    room.send('agentChat', { agentId: AGENT_NAMES[currentAgent.name], message: text.slice(0, 300) });
  } else {
    room.send('chat', { message: text.slice(0, 200) });
  }
  inputEl.value = '';
}
document.getElementById('sendBtn').onclick = sendMessage;
inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') sendMessage(); });

// ================== Кнопка голоса ==================
const voiceBtn = document.getElementById('voiceToggle');
voiceBtn.onclick = () => {
  voiceEnabled = !voiceEnabled;
  voiceBtn.textContent = voiceEnabled ? '🔊' : '🔇';
  if (!voiceEnabled && window.speechSynthesis) speechSynthesis.cancel();
};

// ================== Цикл ==================
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

function animate(t){
  requestAnimationFrame(animate);
  const mine = players[me];

  if (pcMode){
    // Камера плавно вылетает к экрану рабочей станции
    camTargetPos.lerp(new THREE.Vector3(PC_POS.x, 2.4, PC_POS.z + 3.6), 0.08);
    camTargetLook.lerp(new THREE.Vector3(PC_POS.x, 1.6, PC_POS.z), 0.08);
    camera.position.copy(camTargetPos);
    camera.lookAt(camTargetLook);
  } else if (mine){
    // Движение относительно камеры
    const speed = 0.08;
    const fX = -Math.sin(camYaw), fZ = -Math.cos(camYaw);
    const rX = -fZ, rZ = fX;
    let dx = 0, dz = 0;
    if (keys['KeyW'] || keys['ArrowUp'])    { dx += fX * speed; dz += fZ * speed; }
    if (keys['KeyS'] || keys['ArrowDown'])  { dx -= fX * speed; dz -= fZ * speed; }
    if (keys['KeyD'] || keys['ArrowRight']) { dx += rX * speed; dz += rZ * speed; }
    if (keys['KeyA'] || keys['ArrowLeft'])  { dx -= rX * speed; dz -= rZ * speed; }
    if (dx || dz){
      mine.x  = Math.max(-14, Math.min(14, mine.x + dx));
      mine.sy = Math.max(-14, Math.min(14, mine.sy + dz));
      mine.mesh.position.set(mine.x, 0, mine.sy);
      if (t - lastSent > 100 && room){
        lastSent = t;
        room.send('move', { x: mine.x, y: mine.sy });
      }
    }

    // Орбитальная камера вокруг персонажа
    const offX = Math.sin(camYaw) * Math.cos(camPitch) * camDist;
    const offY = Math.sin(camPitch) * camDist;
    const offZ = Math.cos(camYaw) * Math.cos(camPitch) * camDist;
    camera.position.set(mine.x + offX, offY, mine.sy + offZ);
    camera.lookAt(mine.x, 1, mine.sy);

    // Подсказки: рабочая станция или агент
    if (!currentAgent){
      if (distToPC() < 2.6){
        hintEl.textContent = 'Нажмите E — сесть за ПК';
        hintEl.classList.remove('hidden');
      } else {
        const near = nearestAgent();
        if (near){
          hintEl.textContent = 'Нажмите E — поговорить с ' + near.name;
          hintEl.classList.remove('hidden');
        } else {
          hintEl.classList.add('hidden');
        }
      }
    }
  }
  renderer.render(scene, camera);
}
animate(0);
