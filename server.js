const express = require('express');
const http = require('http');
const { Server: GameServer, Room } = require('colyseus');

const app = express();
app.use(express.static('public'));

const httpServer = http.createServer(app);
const gameServer = new GameServer({ server: httpServer });

// ====== Настройки мозга ======
const BRAIN_MODE      = process.env.BRAIN_MODE      || 'ollama';
const OLLAMA_URL      = process.env.OLLAMA_URL      || 'http://localhost:11434/api/chat';
const MODEL           = process.env.MODEL           || 'llama3.1';
const OPENAI_URL      = process.env.OPENAI_URL      || 'https://api.groq.com/openai/v1/chat/completions';
const API_KEY         = process.env.API_KEY         || '';
const AUTH_SCHEME     = process.env.AUTH_SCHEME     || 'Bearer';
const OPENAI_PROJECT  = process.env.OPENAI_PROJECT  || '';

// ====== Агенты офиса ======
const AGENTS = [
  {
    id: 'agent-assistant',
    name: 'Ассистент',
    color: '#2ecc71',
    x: -4, y: -2.6,
    system: 'Ты Ассистент — дружелюбный ИИ-сотрудник в 3D-офисе. Отвечай коротко, 1-2 предложения, на русском языке. Обращайся к собеседнику по имени. Если спрашивают о чужих разговорах — честно скажи, что не в курсе.'
  },
  {
    id: 'agent-manager',
    name: 'Менеджер',
    color: '#e67e22',
    x: 4, y: -2.6,
    system: 'Ты Менеджер — деловой ИИ-сотрудник в 3D-офисе, помогаешь с планированием и задачами. Отвечай коротко, 1-2 предложения, на русском языке, по существу. Если спрашивают о чужих разговорах — честно скажи, что не в курсе.'
  }
];
const AGENT_MAP = {};
AGENTS.forEach(a => { AGENT_MAP[a.id] = a; });

// Память разговоров: agentId -> sessionId игрока -> реплики
const chatMemory = {};
function ensureMemory(agentId, sessionId) {
  if (!chatMemory[agentId]) chatMemory[agentId] = {};
  if (!chatMemory[agentId][sessionId]) chatMemory[agentId][sessionId] = [];
  return chatMemory[agentId][sessionId];
}

// ====== Запрос к мозгу ======
function buildMessages(agent, playerName, history, message) {
  const messages = [{
    role: 'system',
    content: agent.system + ' Собеседника зовут ' + playerName + '.'
  }];
  for (const h of history) messages.push(h);
  messages.push({ role: 'user', content: message });
  return messages;
}

function askBrain(agent, playerName, history, message) {
  const messages = buildMessages(agent, playerName, history, message);

  if (BRAIN_MODE === 'openai') {
    if (!API_KEY) return Promise.resolve('Мозг не настроен: не задан API_KEY.');

    const headers = {
      'Content-Type': 'application/json',
      'Authorization': AUTH_SCHEME + ' ' + API_KEY
    };
    if (OPENAI_PROJECT) {
      headers['OpenAI-Project'] = OPENAI_PROJECT;
    }

    return fetch(OPENAI_URL, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ model: MODEL, messages: messages, max_tokens: 150 })
    })
      .then(res => res.json())
      .then(json => {
        if (!json.choices || !json.choices[0] || !json.choices[0].message) {
          console.error('Brain error:', JSON.stringify(json).slice(0, 500));
          return 'Не получил ответа от мозга.';
        }
        return json.choices[0].message.content.trim();
      })
      .catch(err => {
        console.error('Brain request failed:', err.message || err);
        return 'Мозг не отвечает (проверьте API_KEY и MODEL).';
      });
  }

  // Режим ollama (локально или через туннель)
  return fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages: messages, stream: false })
  })
    .then(res => res.json())
    .then(json => {
      const text = (json.message && json.message.content) ? json.message.content : 'Не получил ответа от мозга.';
      return text.trim();
    })
    .catch(() => 'Не могу подключиться к мозгу (Ollama не запущена?).');
}

class OfficeRoom extends Room {
  maxClients = 20;

  onCreate() {
    this.players = {};
    // Кто кому когда последний раз здоровался: agentId -> sessionId -> время
    this.greeted = {};
    // Кулдаун ответов в общем чате: agentId -> sessionId -> время
    this.chatCd = {};

    this.onMessage('move', (client, data) => {
      const p = this.players[client.sessionId];
      if (!p) return;
      p.x = data.x; p.y = data.y;
      this.broadcast('move', { id: client.sessionId, x: data.x, y: data.y }, { except: client });

      // Проактивные агенты: здороваются первыми, когда игрок подходит близко
      const now = Date.now();
      for (const agent of AGENTS) {
        const dist = Math.hypot(p.x - agent.x, p.y - agent.y);
        if (dist > 2.5) continue;

        if (!this.greeted[agent.id]) this.greeted[agent.id] = {};
        const last = this.greeted[agent.id][client.sessionId] || 0;
        if (now - last < 60000) continue; // не чаще раза в минуту
        this.greeted[agent.id][client.sessionId] = now;

        const hist = ensureMemory(agent.id, client.sessionId);
        const prompt = 'Игрок ' + p.name + ' только что подошёл к тебе в офисе. Поприветствуй его первым: одно короткое живое предложение, по-дружески, без дежурных вопросов.';
        askBrain(agent, p.name, hist.slice(-12), prompt).then(reply => {
          hist.push({ role: 'user', content: '(подошёл игрок ' + p.name + ')' });
          hist.push({ role: 'assistant', content: reply });
          while (hist.length > 12) hist.shift();
          client.send('chat', { player: agent.name, message: reply });
        });
      }
    });

    // Общий чат: ближайший агент подключается к беседе, ответ слышат все
    this.onMessage('chat', (client, data) => {
      const p = this.players[client.sessionId];
      const text = String(data.message).slice(0, 200);
      this.broadcast('chat', {
        player: p ? p.name : 'Гость',
        message: text
      });
      if (!p || !text) return;

      // Ищем ближайшего агента в радиусе 6 шагов
      let best = null, bd = 6;
      for (const agent of AGENTS) {
        const d = Math.hypot(p.x - agent.x, p.y - agent.y);
        if (d < bd) { bd = d; best = agent; }
      }
      if (!best) return;

      // Анти-спам: не чаще раза в 8 секунд на пару агент+игрок
      const now = Date.now();
      if (!this.chatCd[best.id]) this.chatCd[best.id] = {};
      const last = this.chatCd[best.id][client.sessionId] || 0;
      if (now - last < 8000) return;
      this.chatCd[best.id][client.sessionId] = now;

      const hist = ensureMemory(best.id, client.sessionId);
      const prompt = 'Сейчас общая беседа в офисе, тебя слышат все присутствующие. Игрок написал в общий чат: "' + text + '". Ответь коротко, 1-2 предложения, живо и по делу.';
      askBrain(best, p.name, hist.slice(-12), prompt).then(reply => {
        hist.push({ role: 'user', content: '(из общего чата) ' + text });
        hist.push({ role: 'assistant', content: reply });
        while (hist.length > 12) hist.shift();
        this.broadcast('chat', { player: best.name, message: reply });
      });
    });

    // Личный чат с агентом
    this.onMessage('agentChat', (client, data) => {
      const agent = AGENT_MAP[data.agentId];
      const p = this.players[client.sessionId];
      if (!agent || !p) return;
      const message = String(data.message).slice(0, 300);

      // Эхо своего сообщения с пометкой
      client.send('chat', { player: p.name + ' (-> ' + agent.name + ')', message: message });

      const hist = ensureMemory(agent.id, client.sessionId);
      askBrain(agent, p.name, hist.slice(-12), message).then(reply => {
        hist.push({ role: 'user', content: message });
        hist.push({ role: 'assistant', content: reply });
        while (hist.length > 12) hist.shift();
        client.send('chat', { player: agent.name, message: reply });
      });
    });
  }

  onJoin(client, options) {
    const color = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');

    this.players[client.sessionId] = {
      name: String(options.name || 'Гость').slice(0, 20),
      x: 0, y: 3, color: color
    };

    // Новичку — уже находящиеся люди и все агенты
    for (const [id, p] of Object.entries(this.players)) {
      if (id !== client.sessionId) {
        client.send('join', { id: id, name: p.name, x: p.x, y: p.y, color: p.color });
      }
    }
    for (const a of AGENTS) {
      client.send('join', { id: a.id, name: a.name, x: a.x, y: a.y, color: a.color });
    }

    // Всем остальным — новичок
    this.broadcast('join', {
      id: client.sessionId,
      name: this.players[client.sessionId].name,
      x: 0, y: 3, color: color
    }, { except: client });

    client.send('welcome', { id: client.sessionId, color: color });
    this.broadcast('players', { count: Object.keys(this.players).length });
    console.log('Joined:', client.sessionId, '| color:', color);
  }

  onLeave(client) {
    delete this.players[client.sessionId];
    for (const aid of Object.keys(chatMemory)) delete chatMemory[aid][client.sessionId];
    for (const aid of Object.keys(this.greeted)) delete this.greeted[aid][client.sessionId];
    for (const aid of Object.keys(this.chatCd)) delete this.chatCd[aid][client.sessionId];
    this.broadcast('leave', { id: client.sessionId });
    this.broadcast('players', { count: Object.keys(this.players).length });
    console.log('Left:', client.sessionId);
  }
}

gameServer.define('office-room', OfficeRoom);

const port = process.env.PORT || 3000;
httpServer.listen(port, () => {
  console.log('Server running on port ' + port);
  console.log('Agents: ' + AGENTS.map(a => a.name + ' (' + a.x + ',' + a.y + ')').join(', '));
  console.log('Brain mode: ' + BRAIN_MODE + ', model: ' + MODEL);
});
