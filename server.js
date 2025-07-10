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
let senderState = { isSharing: false }; // 跟踪发送端状态

wss.on('connection', ws => {
  console.log('WebSocket connection established');

  ws.on('message', message => {
    try {
      const msg = JSON.parse(message);
      console.log('Received message:', msg.type, ws.role);

      if (msg.type === 'sender') {
        sender = ws;
        ws.role = 'sender';
        console.log('Sender connected');
      } else if (msg.type === 'receiver') {
        receiver = ws;
        ws.role = 'receiver';
        console.log('Receiver connected');

        // 如果发送端已经在共享屏幕，通知发送端重新发送offer
        if (sender && sender.readyState === WebSocket.OPEN && senderState.isSharing) {
          console.log('Notifying sender to resend offer for new receiver');
          sender.send(JSON.stringify({ type: 'resend_offer' }));
        }
      } else if (msg.type === 'sender_sharing_started') {
        // 发送端开始共享
        senderState.isSharing = true;
        console.log('Sender started sharing');
      } else if (msg.type === 'sender_sharing_stopped') {
        // 发送端停止共享
        senderState.isSharing = false;
        console.log('Sender stopped sharing');

        // 通知接收端发送端已停止共享
        if (receiver && receiver.readyState === WebSocket.OPEN) {
          console.log('Notifying receiver that sender stopped sharing');
          receiver.send(JSON.stringify({ type: 'sender_stopped' }));
        }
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
      senderState.isSharing = false;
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
