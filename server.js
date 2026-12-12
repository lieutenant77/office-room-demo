const express = require('express');
const http = require('http');
const { Server: GameServer, Room } = require('colyseus');

const app = express();
app.use(express.static('public'));

const httpServer = http.createServer(app);

const gameServer = new GameServer({ server: httpServer });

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
  }

  onJoin(client, options) {
    this.players[client.sessionId] = {
      name: String(options.name || 'Гость').slice(0, 20),
      x: 0, y: 0
    };
    this.broadcast('players', { count: Object.keys(this.players).length });
    console.log('Client connected: ' + client.sessionId);
  }

  onLeave(client) {
    delete this.players[client.sessionId];
    this.broadcast('players', { count: Object.keys(this.players).length });
    console.log('Client disconnected: ' + client.sessionId);
  }
}

gameServer.define('office-room', OfficeRoom);

const port = process.env.PORT || 3000;
httpServer.listen(port, () => {
  console.log('Server running on port ' + port);
});
