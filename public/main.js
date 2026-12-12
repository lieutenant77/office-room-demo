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
    // Ассистент и Менеджер говорят разными голосами, если их в системе несколько
    u.voice = ruVoices[agentName === 'Менеджер' ? Math.min(1, ruVoices.length - 1) : 0];
  }
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

const AGENT_IDS   = { 'agent-assistant': 'Ассистент', 'agent-manager': 'Менеджер' };
const AGENT_NAMES = { 'Ассистент': 'agent-assistant', 'Менеджер': 'agent-manager' };

// ================== Чат ==================
const chatLog = document.getElementById('chatLog');
function appendChat(name, text){
  const div = document.createElement('div');
  div.className = 'chatline';
  div.textContent = name + ': ' + text;
  chatLog.appendChild(div);
  while (chatLog.children.length > 60) chatLog.removeChild(chatLog.firstChild);
  chatLog.scrollTop = chatLog.scrollHeight;
  const clean = name.replace(/ \(-> .*\)$/, '');
  if (AGENT_NAMES[clean]) speak(clean, text);
}

// ================== Экран входа ==================
const loginScreen = document.getElementById('loginScreen');
const nameInput = document.getElementById('nameInput');
const loginBtn = document.getElementById('loginBtn');
nameInput.value = localStorage.getItem('officeName') || '';

loginBtn.onclick = function(){
  const name = (nameInput.value.trim() || 'Гость').slice(0, 20);
  localStorage.setItem('officeName', name);
  loginScreen.style.display = 'none';
  startClient(name);
};
nameInput.addEventListener('keydown', function(e){ if (e.key === 'Enter') loginBtn.onclick(); });

function startClient(myName){

const statusEl = document.getElementById('netStatus');
const hintEl = document.getElementById('hint');
const inputEl = document.getElementById('chatInput');

let room = null;
let me = null;
let currentAgent = null; // имя агента при разговоре через E
let pcActive = false;    // сидим за ПК
let onlineCount = 1;

const players = {}; // id -> { name, x, y, color, mesh }

function setStatus(t){ statusEl.textContent = t; }
function updateCount(){ setStatus('Подключено! В сети: ' + onlineCount); }

// ================== Панель ПК ==================
const pcPanel = document.getElementById('pcPanel');
const pcTitle = document.getElementById('pcTitle');
const pcChatArea = document.getElementById('pcChatArea');
const pcInput = document.getElementById('pcInput');
const pcOnlineList = document.getElementById('onlineList');

const pcTabs = {}; // tab -> [{name, text}]
const TAB_IDS = { assistant: 'Ассистент', manager: 'Менеджер', general: 'Общий чат' };
let activeTab = 'general';

function renderPcMsg(name, text, isAgent){
  const div = document.createElement('div');
  div.className = 'pcmsg' + (isAgent ? ' agent' : '');
  const b = document.createElement('b');
  b.textContent = name + ': ';
  div.appendChild(b);
  div.appendChild(document.createTextNode(text));
  pcChatArea.appendChild(div);
  while (pcChatArea.children.length > 100) pcChatArea.removeChild(pcChatArea.firstChild);
  pcChatArea.scrollTop = pcChatArea.scrollHeight;
}

function pcAddMsg(tab, name, text, isAgent){
  if (!pcTabs[tab]) pcTabs[tab] = [];
  const arr = pcTabs[tab];
  arr.push({ name: name, text: text });
  if (arr.length > 100) arr.shift();
  if (tab === activeTab && pcActive) renderPcMsg(name, text, isAgent);
}

function selectTab(tab){
  activeTab = tab;
  pcTitle.textContent = TAB_IDS[tab];
  pcChatArea.innerHTML = '';
  (pcTabs[tab] || []).forEach(m => renderPcMsg(m.name, m.text, !!AGENT_NAMES[m.name]));
  document.querySelectorAll('.contact').forEach(el => el.classList.toggle('active', el.dataset.tab === tab));
  pcInput.focus();
}
document.querySelectorAll('.contact').forEach(function(el){ el.onclick = function(){ selectTab(el.dataset.tab); }; });

function updateOnlineList(){
  pcOnlineList.innerHTML = '';
  for (const id of Object.keys(players)){
    const p = players[id];
    const div = document.createElement('div');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    div.appendChild(dot);
    div.appendChild(document.createTextNode(p.name + (id === me ? ' (вы)' : '')));
    pcOnlineList.appendChild(div);
  }
}

function openPC(){
  pcActive = true;
  currentAgent = null;
  pcPanel.classList.add('open');
  hintEl.classList.add('hidden');
  selectTab(activeTab);
}
function closePC(){
  pcActive = false;
  pcPanel.classList.remove('open');
  if (window.speechSynthesis) speechSynthesis.cancel();
}

// ================== Сцена ==================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x808a97);
const camera = new THREE.PerspectiveCamera(60, innerWidth/innerHeight, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true });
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
[[-8,-6],[0,-6],[8,-6],[-4,0],[4,0]].forEach(function(pos){
  const t = new THREE.Mesh(
    new THREE.BoxGeometry(3, 1.2, 1.5),
    new THREE.MeshLambertMaterial({ color: 0xb07a3f })
  );
  t.position.set(pos[0], 0.6, pos[1]); scene.add(t);
});

// Рабочая станция
const WORKSTATION = { x: 0, y: -11 };
const pcDesk = new THREE.Mesh(
  new THREE.BoxGeometry(4, 1.2, 1.6),
  new THREE.MeshLambertMaterial({ color: 0x3a3f45 })
);
pcDesk.position.set(WORKSTATION.x, 0.6, WORKSTATION.y); scene.add(pcDesk);
const monitor = new THREE.Mesh(
  new THREE.BoxGeometry(2.2, 1.4, 0.15),
  new THREE.MeshLambertMaterial({ color: 0x111418 })
);
monitor.position.set(WORKSTATION.x, 1.8, WORKSTATION.y - 0.6); scene.add(monitor);
const screenMesh = new THREE.Mesh(
  new THREE.BoxGeometry(2, 1.2, 0.05),
  new THREE.MeshLambertMaterial({ color: 0x39b7e8 })
);
screenMesh.position.set(WORKSTATION.x, 1.8, WORKSTATION.y - 0.5); scene.add(screenMesh);

function label(text){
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

const pcSign = label('Рабочая станция');
pcSign.position.set(WORKSTATION.x, 3.2, WORKSTATION.y);
scene.add(pcSign);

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

function addPlayer(id, name, x, y, color){
  if (players[id]) return;
  const mesh = makeCharacter(color);
  mesh.add(label(name));
  mesh.position.set(x, 0, y);
  players[id] = { name: name, x: x, y: y, color: color, mesh: mesh };
  updateOnlineList();
}

function removePlayer(id){
  const p = players[id];
  if (!p) return;
  scene.remove(p.mesh);
  delete players[id];
  updateOnlineList();
}

// ================== Комната ==================
const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
const client = new Colyseus.Client(proto + location.host);

client.joinOrCreate('office-room', { name: myName }).then(function(r){
  room = r;
  r.onMessage('welcome', function(msg){
    me = msg.id;
    addPlayer(me, myName, 0, 3, msg.color);
    updateCount();
  });
  r.onMessage('join', function(m){ addPlayer(m.id, m.name, m.x, m.y, m.color); });
  r.onMessage('leave', function(m){ removePlayer(m.id); });
  r.onMessage('players', function(m){ onlineCount = m.count; updateCount(); });
  r.onMessage('move', function(m){
    const p = players[m.id];
    if (p){ p.x = m.x; p.y = m.y; p.mesh.position.set(m.x, 0, m.y); }
  });
  r.onMessage('chat', function(msg){
    appendChat(msg.player, msg.message);
    // Маршрутизация в панель ПК
    let tab = 'general';
    if (AGENT_NAMES[msg.player]){
      tab = msg.player === 'Ассистент' ? 'assistant' : 'manager';
    } else {
      const m = msg.player.match(/\(-> (.+)\)$/);
      if (m && AGENT_NAMES[m[1]]) tab = m[1] === 'Ассистент' ? 'assistant' : 'manager';
    }
    pcAddMsg(tab, msg.player, msg.message, tab !== 'general');
  });
}).catch(function(e){ setStatus('Ошибка подключения: ' + e.message); });

// ================== Камера (орбита) ==================
let camTheta = Math.PI; // угол вокруг персонажа
let camPhi = 0.55;      // высота камеры
let camDist = 9;
let dragging = false;
let lastX = 0, lastY = 0;

renderer.domElement.addEventListener('pointerdown', function(e){
  if (pcActive) return;
  dragging = true; lastX = e.clientX; lastY = e.clientY;
});
addEventListener('pointerup', function(){ dragging = false; });
addEventListener('pointermove', function(e){
  if (!dragging) return;
  camTheta -= (e.clientX - lastX) * 0.005;
  camPhi = Math.max(0.15, Math.min(1.3, camPhi + (e.clientY - lastY) * 0.004));
  lastX = e.clientX; lastY = e.clientY;
});
addEventListener('wheel', function(e){
  if (pcActive) return;
  camDist = Math.max(3, Math.min(16, camDist + Math.sign(e.deltaY) * 0.8));
}, { passive: true });

// ================== Управление ==================
const keys = {};
let lastSent = 0;

function nearestAgent(){
  const mine = players[me];
  if (!mine) return null;
  let best = null, bd = 2.5;
  for (const id of Object.keys(players)){
    if (!AGENT_IDS[id]) continue;
    const d = Math.hypot(mine.x - players[id].x, mine.y - players[id].y);
    if (d < bd){ bd = d; best = players[id]; }
  }
  return best;
}

function nearWorkstation(){
  const mine = players[me];
  if (!mine) return false;
  return Math.hypot(mine.x - WORKSTATION.x, mine.y - WORKSTATION.y) < 3;
}

function endTalk(){
  currentAgent = null;
  inputEl.blur();
  hintEl.classList.add('hidden');
}

document.addEventListener('keydown', function(e){
  if (e.key === 'Escape'){
    if (pcActive){ closePC(); return; }
    if (currentAgent){ endTalk(); return; }
    if (document.activeElement === inputEl) inputEl.blur();
    return;
  }
  if (pcActive) return;
  if (document.activeElement === inputEl || document.activeElement === pcInput) return;
  keys[e.code] = true;
  if (e.code === 'KeyE'){
    if (nearWorkstation()){ openPC(); return; }
    const agent = nearestAgent();
    if (agent){
      currentAgent = agent.name;
      hintEl.textContent = 'Разговор с ' + agent.name + ' (Esc — закончить)';
      inputEl.focus();
    }
  }
});
document.addEventListener('keyup', function(e){ keys[e.code] = false; });
addEventListener('blur', function(){ for (const k of Object.keys(keys)) keys[k] = false; });

// ================== Отправка ==================
function sendWorld(){
  const text = inputEl.value.trim();
  if (!text || !room) return;
  if (currentAgent && AGENT_NAMES[currentAgent]){
    room.send('agentChat', { agentId: AGENT_NAMES[currentAgent], message: text.slice(0, 300) });
  } else {
    room.send('chat', { message: text.slice(0, 200) });
  }
  inputEl.value = '';
}
function sendPC(){
  const text = pcInput.value.trim();
  if (!text || !room) return;
  if (activeTab === 'general'){
    room.send('chat', { message: text.slice(0, 200) });
    pcAddMsg('general', myName, text, false);
  } else {
    const agentId = activeTab === 'assistant' ? 'agent-assistant' : 'agent-manager';
    room.send('agentChat', { agentId: agentId, message: text.slice(0, 300) });
    pcAddMsg(activeTab, myName + ' (-> ' + TAB_IDS[activeTab] + ')', text, false);
  }
  pcInput.value = '';
}
document.getElementById('sendBtn').onclick = sendWorld;
inputEl.addEventListener('keydown', function(e){ if (e.key === 'Enter') sendWorld(); });
document.getElementById('pcSend').onclick = sendPC;
pcInput.addEventListener('keydown', function(e){ if (e.key === 'Enter') sendPC(); });
document.getElementById('pcExit').onclick = closePC;

// ================== Кнопка голоса ==================
const voiceBtn = document.getElementById('voiceToggle');
voiceBtn.onclick = function(){
  voiceEnabled = !voiceEnabled;
  voiceBtn.textContent = voiceEnabled ? '🔊' : '🔇';
  if (!voiceEnabled && window.speechSynthesis) speechSynthesis.cancel();
};

// ================== Цикл ==================
addEventListener('resize', function(){
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

function animate(t){
  requestAnimationFrame(animate);
  const mine = players[me];
  if (mine){
    if (!pcActive){
      const speed = 0.08;
      const fx = -Math.sin(camTheta), fz = -Math.cos(camTheta);
      let dx = 0, dz = 0;
      if (keys['KeyW'] || keys['ArrowUp'])   { dx += fx * speed; dz += fz * speed; }
      if (keys['KeyS'] || keys['ArrowDown']) { dx -= fx * speed; dz -= fz * speed; }
      if (keys['KeyD'] || keys['ArrowRight']){ dx += Math.cos(camTheta) * speed; dz -= Math.sin(camTheta) * speed; }
      if (keys['KeyA'] || keys['ArrowLeft']) { dx -= Math.cos(camTheta) * speed; dz += Math.sin(camTheta) * speed; }
      if (dx || dz){
        mine.x = Math.max(-14, Math.min(14, mine.x + dx));
        mine.y = Math.max(-14, Math.min(14, mine.y + dz));
        mine.mesh.position.set(mine.x, 0, mine.y);
        if (t - lastSent > 100 && room){
          lastSent = t;
          room.send('move', { x: mine.x, y: mine.y });
        }
      }
      const cx = mine.x + Math.sin(camTheta) * Math.cos(camPhi) * camDist;
      const cz = mine.y + Math.cos(camTheta) * Math.cos(camPhi) * camDist;
      const cy = 1 + Math.sin(camPhi) * camDist;
      camera.position.set(cx, cy, cz);
      camera.lookAt(mine.x, 1, mine.y);

      if (!currentAgent){
        if (nearWorkstation()){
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
    } else {
      // Вид из-за ПК: смотрим на монитор
      camera.position.set(WORKSTATION.x, 2.2, WORKSTATION.y + 2.2);
      camera.lookAt(WORKSTATION.x, 1.8, WORKSTATION.y - 0.5);
    }
  }
  renderer.render(scene, camera);
}
animate(0);

} // конец startClient
