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

const AGENT_NAMES = { 'Ассистент':'agent-assistant', 'Менеджер':'agent-manager' };

// ================== Чат ==================
const chatLog = document.getElementById('chatLog');
function appendChat(name, text){
  const div = document.createElement('div');
  div.className = 'chatline';
  div.textContent = name + ': ' + text;
  chatLog.appendChild(div);
  while (chatLog.children.length > 60) chatLog.removeChild(chatLog.firstChild);
  if (AGENT_NAMES[name]) speak(name, text);
}

// ================== Подключение ==================
const statusEl = document.getElementById('netStatus');
const hintEl = document.getElementById('hint');
const inputEl = document.getElementById('chatInput');

let myName = '';
let room = null;
let me = null;
let currentAgent = null;
let onlineCount = 1;
const players = {}; // id -> { name, x, sy, mesh }

function setStatus(t){ statusEl.textContent = t; }
function updateCount(){ setStatus('Подключено! В сети: ' + onlineCount); }

// Экран входа
const loginScreen = document.getElementById('loginScreen');
const nameInput = document.getElementById('nameInput');
const loginBtn = document.getElementById('loginBtn');
nameInput.value = localStorage.getItem('officeName') || '';

function connect(){
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const client = new Colyseus.Client(proto + location.host);

  client.joinOrCreate('office-room', { name: myName }).then(r => {
    room = r;
    r.onMessage('welcome', msg => {
      me = msg.id;
      addPlayer(me, myName, 0, 3, msg.color);
      updateCount();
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
    r.onMessage('chat', msg => appendChat(msg.player, msg.message));
  }).catch(e => setStatus('Ошибка подключения: ' + e.message));
}

loginBtn.onclick = () => {
  myName = (nameInput.value.trim() || 'Гость').slice(0, 20);
  localStorage.setItem('officeName', myName);
  loginScreen.style.display = 'none';
  connect();
};
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') loginBtn.click(); });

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
  mesh.add(label(name));
  mesh.position.set(x, 0, sy);
  players[id] = { name: name, x: x, sy: sy, mesh: mesh };
}

function removePlayer(id){
  const p = players[id];
  if (!p) return;
  scene.remove(p.mesh);
  delete players[id];
  if (id === me) me = null;
}

// ================== Камера ==================
let camYaw = 0;      // поворот камеры вокруг персонажа (радианы)
let camPitch = 0.55; // наклон (насколько высоко камера)
let camDist = 8;     // расстояние до персонажа
let dragging = false, lastPX = 0, lastPY = 0;

renderer.domElement.addEventListener('pointerdown', e => {
  dragging = true; lastPX = e.clientX; lastPY = e.clientY;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch(_) {}
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!dragging) return;
  camYaw -= (e.clientX - lastPX) * 0.005;
  camPitch = Math.max(0.2, Math.min(1.2, camPitch + (e.clientY - lastPY) * 0.003));
  lastPX = e.clientX; lastPY = e.clientY;
});
addEventListener('pointerup', () => { dragging = false; });
addEventListener('wheel', e => {
  camDist = Math.max(3, Math.min(16, camDist + (e.deltaY > 0 ? 1 : -1)));
}, { passive: true });

// ================== Управление ==================
const keys = {};
let lastSent = 0;

function endConversation(){
  currentAgent = null;
  inputEl.blur();
  inputEl.value = '';
  hintEl.classList.add('hidden');
}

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

document.addEventListener('keydown', e => {
  if (e.code === 'Escape'){ endConversation(); return; }
  if (document.activeElement === inputEl) return; // печатаем — двигаться не надо
  keys[e.code] = true;
  if (e.code === 'KeyE'){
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
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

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
  if (mine){
    const speed = 0.08;
    let dx = 0, dz = 0;
    // Движение относительно камеры: W — вперёд от камеры
    if (keys['KeyW'] || keys['ArrowUp'])   { dx += -Math.sin(camYaw); dz += -Math.cos(camYaw); }
    if (keys['KeyS'] || keys['ArrowDown']) { dx +=  Math.sin(camYaw); dz +=  Math.cos(camYaw); }
    if (keys['KeyA'] || keys['ArrowLeft']) { dx += -Math.cos(camYaw); dz +=  Math.sin(camYaw); }
    if (keys['KeyD'] || keys['ArrowRight']){ dx +=  Math.cos(camYaw); dz += -Math.sin(camYaw); }
    const len = Math.hypot(dx, dz);
    if (len > 0){
      dx = dx / len * speed; dz = dz / len * speed;
      mine.x  = Math.max(-14, Math.min(14, mine.x + dx));
      mine.sy = Math.max(-14, Math.min(14, mine.sy + dz));
      mine.mesh.position.set(mine.x, 0, mine.sy);
      if (t - lastSent > 100 && room){
        lastSent = t;
        room.send('move', { x: mine.x, y: mine.sy });
      }
    }
    // Камера вращается вокруг персонажа
    camera.position.set(
      mine.x + Math.sin(camYaw) * camDist,
      camDist * camPitch + 1.2,
      mine.sy + Math.cos(camYaw) * camDist
    );
    camera.lookAt(mine.x, 1, mine.sy);
    if (!currentAgent){
      const near = nearestAgent();
      if (near){
        hintEl.textContent = 'Нажмите E — поговорить с ' + near.name;
        hintEl.classList.remove('hidden');
      } else {
        hintEl.classList.add('hidden');
      }
    }
  }
  renderer.render(scene, camera);
}
animate(0);
