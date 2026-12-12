// ====== OFFICE SERVER v5 ======
console.log('OFFICE SERVER v5: Private chats, bubbles, clean logic');

const express = require('express');
const http = require('http');
const { Server: GameServer, Room } = require('colyseus');

const app = express();
app.use(express.static('public'));
const httpServer = http.createServer(app);
const gameServer = new GameServer({ server: httpServer });

// ====== Настройки мозга ======
const BRAIN_MODE = process.env.BRAIN_MODE || 'ollama';
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434/api/chat';
const MODEL      = process.env.MODEL      || 'llama3.1';
const OPENAI_URL = process.env.OPENAI_URL || 'https://api.groq.com/openai/v1/chat/completions';
const API_KEY    = process.env.API_KEY    || '';
const AUTH_SCHEME    = process.env.AUTH_SCHEME    || 'Bearer';
const OPENAI_PROJECT = process.env.OPENAI_PROJECT || '';

// ====== Агенты ======
const AGENTS = [
  { id:'agent-assistant', name:'Ассистент', color:'#2ecc71', x:-4, y:-2.6,
    system:'Ты Ассистент — дружелюбный ИИ-сотрудник в 3D-офисе. Отвечай коротко, 1-2 предложения, на русском языке. Обращайся к собеседнику по имени. Если спрашивают о чужих разговорах — честно скажи, что не в курсе.' },
  { id:'agent-manager', name:'Менеджер', color:'#e67e22', x:4, y:-2.6,
    system:'Ты Менеджер — деловой ИИ-сотрудник в 3D-офисе, помогаешь с планированием и задачами. Отвечай коротко, 1-2 предложения, на русском языке, по существу. Если спрашивают о чужих разговорах — честно скажи, что не видишь чужих переписок.' }
];

// ====== Комната ======
class OfficeRoom extends Room {
  async onCreate(options) {
    this.setState({ players: {} });
    this.setSimulationInterval(this.update.bind(this), 1000);
    
    // Создаем агентов
    AGENTS.forEach(a => {
      this.state.players[a.id] = { id: a.id, name: a.name, x: a.x, y: a.y, color: a.color };
    });

    // Обработчик общего чата
    this.onMessage('chat', async (client, message) => {
      const player = this.clients.find(c => c.sessionId === client.sessionId);
      if (!player) return;
      const name = player.sessionId === this.ownerID ? 'Вы' : player.sessionId.substring(0, 6);
      this.broadcast('chat', { player: name, message: message.message });
    });

    // Обработчик личного чата с агентом
    this.onMessage('agentChat', async (client, message) => {
      const player = this.clients.find(c => c.sessionId === client.sessionId);
      if (!player) return;
      
      const agent = AGENTS.find(a => a.id === message.agentId);
      if (!agent) return;

      const name = player.sessionId === this.ownerID ? 'Вы' : player.sessionId.substring(0, 6);
      const userText = message.message;

      // 1. Отправляем сообщение пользователя в личную вкладку агента
      this.broadcast('agentMsg', { 
        agentId: agent.id, 
        player: name, 
        message: userText, 
        mine: player.sessionId === this.ownerID 
      });

      // 2. Показываем облачко над головой игрока (все видят)
      this.broadcast('bubble', { id: player.sessionId, text: userText });

      // 3. Генерируем ответ агента
      try {
        const response = await this.askAgent(agent, userText, name);
        
        // 4. Отправляем ответ в личную вкладку
        this.broadcast('agentMsg', { 
          agentId: agent.id, 
          player: agent.name, 
          message: response, 
          mine: false 
        });

        // 5. Показываем облачко над головой агента (все видят)
        this.broadcast('bubble', { id: agent.id, text: response });

      } catch (e) {
        console.error('Agent error:', e);
        this.broadcast('agentMsg', { 
          agentId: agent.id, 
          player: agent.name, 
          message: 'Извините, сейчас не могу ответить.', 
          mine: false 
        });
      }
    });

    this.onMessage('move', (client, data) => {
      const player = this.clients.find(c => c.sessionId === client.sessionId);
      if (player) {
        this.state.players[player.sessionId].x = data.x;
        this.state.players[player.sessionId].y = data.y;
      }
    });
  }

  async askAgent(agent, prompt, userName) {
    if (BRAIN_MODE === 'ollama') {
      const res = await fetch(OLLAMA_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: 'system', content: agent.system },
            { role: 'user', content: `Пользователь ${userName} спрашивает: ${prompt}` }
          ],
          stream: false
        })
      });
      const data = await res.json();
      return data.message.content;
    } else {
      const res = await fetch(OPENAI_URL, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `${AUTH_SCHEME} ${API_KEY}`
        },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            { role: 'system', content: agent.system },
            { role: 'user', content: `Пользователь ${userName} спрашивает: ${prompt}` }
          ]
        })
      });
      const data = await res.json();
      return data.choices.message.content;
    }
  }

  update(deltaTime) {
    const count = Object.keys(this.state.players).length;
    this.broadcast('players', { count: count });
  }

  onJoin(client, options) {
    const color = `hsl(\${Math.random() * 360}, 70%, 50%)`;
    const player = { id: client.sessionId, name: options.name || 'Гость', x: 0, y: 3, color: color };
    this.state.players[client.sessionId] = player;
    this.send(client.sessionId, 'welcome', player);
    this.broadcast('join', player);
  }

  onLeave(client, reason) {
    this.broadcast('leave', { id: client.sessionId });
    delete this.state.players[client.sessionId];
  }
}

gameServer.define('office-room', OfficeRoom);

httpServer.listen(process.env.PORT || 3000);
console.log('Server started on port', process.env.PORT || 3000);
