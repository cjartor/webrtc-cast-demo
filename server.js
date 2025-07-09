// 安装依赖：npm install ws express
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// 提供静态文件服务
app.use(express.static(__dirname));

let receiver = null;
let sender = null;

wss.on('connection', ws => {
  console.log('WebSocket connection established');

  ws.on('message', message => {
    try {
      const msg = JSON.parse(message);
      console.log('Received message:', msg.type);

      if (msg.type === 'sender') {
        sender = ws;
        ws.role = 'sender';
        console.log('Sender connected');
      } else if (msg.type === 'receiver') {
        receiver = ws;
        ws.role = 'receiver';
        console.log('Receiver connected');
      } else {
        // 中继 SDP / ICE 信息
        const target = ws.role === 'sender' ? receiver : sender;
        if (target && target.readyState === WebSocket.OPEN) {
          console.log(`Relaying ${msg.type} from ${ws.role} to ${target.role}`);
          target.send(message);
        } else {
          console.log(`Target not available for ${msg.type} from ${ws.role}`);
        }
      }
    } catch (error) {
      console.error('Error parsing message:', error);
    }
  });

  ws.on('close', () => {
    console.log(`WebSocket connection closed for ${ws.role}`);
    if (ws.role === 'sender') {
      sender = null;
    } else if (ws.role === 'receiver') {
      receiver = null;
    }
  });

  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
  });
});

server.listen(3000, () => {
  console.log('Server running at http://localhost:3000');
  console.log('Access sender: http://localhost:3000/sender.html');
  console.log('Access receiver: http://localhost:3000/receiver.html');
});
