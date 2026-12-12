const express = require('express');
const http = require('http');
const { Server: GameServer, Room } = require('colyseus');

const app = express();
app.use(express.static('public'));

const httpServer = http.createServer(app);
const gameServer = new GameServer({ server: httpServer });

const MODEL = 'llama3.1';
const OLLAMA_URL = 'http://localhost:11434/api/chat';

// ====== Агенты офиса ======
const AGENTS = [
  {
    id: 'agent-assistant',
    name: 'Ассистент',
    color: '#2ecc71',
    x: -4, y: -2.6,
    system: 'Ты Ассистент — дружелюбный ИИ-сотрудник в 3D-офисе. Отвечай коротко, 1-2 предложения, на русском языке. Обращайся к собеседнику по имени.'
  },
  {
    id: 'agent-manager',
    name: 'Менеджер',
    color: '#e67e22',
    x: 4, y: -2.6,
    system: 'Ты Менеджер — деловой ИИ-сотрудник в 3D-офисе, помогаешь с планированием и задачами. Отвечай коротко, 1-2 предложения, на русском языке, по существу.'
  }
];
const AGENT_MAP = {};
AGENTS.forEach(a => { AGENT_MAP[a.id] = a; });

// Память разговоров: agentId -> sessionId игрока -> реплики
const chatMemory = {};

function askOllama(agent, playerName, history, message) {
  const messages = [{
    role: 'system',
    content: agent.system + ' Собеседника зовут ' + playerName + '.'
  }];
  for (const h of history) messages.push(h);
  messages.push({ role: 'user', content: message });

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

    this.onMessage('move', (client, data) => {
      const p = this.players[client.sessionId];
      if (!p) return;
      p.x = data.x; p.y = data.y;
      this.broadcast('move', { id: client.sessionId, x: data.x, y: data.y }, { except: client });
    });

    this.onMessage('chat', (client, data) => {
      const p = this.players[client.sessionId];
      this.broadcast('chat', {
        player: p ? p.name : 'Гость',
        message: String(data.message).slice(0, 200)
      });
    });

    // Личный чат с агентом
    this.onMessage('agentChat', (client, data) => {
      const agent = AGENT_MAP[data.agentId];
      const p = this.players[client.sessionId];
      if (!agent || !p) return;
      const message = String(data.message).slice(0, 300);

      if (!chatMemory[agent.id]) {
        chatMemory[agent.id] = {};
      }
      if (!chatMemory[agent.id][client.sessionId]) {
        chatMemory[agent.id][client.sessionId] = [];
      }
      const hist = chatMemory[agent.id][client.sessionId];
      hist.push({ role: 'user', content: message });

      // Эхо своего сообщения с пометкой
      client.send('chat', { player: p.name + ' (→ ' + agent.name + ')', message: message });

      askOllama(agent, p.name, hist.slice(-12), message).then(reply => {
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
});
