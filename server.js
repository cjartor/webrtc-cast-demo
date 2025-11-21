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

let receivers = new Map(); // 使用Map存储多个接收者，key为receiverId，value为ws连接
let sender = null;
let senderState = { isSharing: false }; // 跟踪发送端状态
let nextReceiverId = 1; // 用于生成唯一的接收者ID

wss.on('connection', ws => {
  console.log('WebSocket connection established');

  ws.on('message', message => {
    try {
      const msg = JSON.parse(message);
      console.log('Received message:', msg.type, ws.role, msg.receiverId || '');

      if (msg.type === 'sender') {
        sender = ws;
        ws.role = 'sender';
        console.log('Sender connected');

        // 通知发送端当前有多少个接收者
        sender.send(JSON.stringify({
          type: 'receiver_count_update',
          count: receivers.size
        }));

      } else if (msg.type === 'receiver') {
        // 为新接收者分配唯一ID
        const receiverId = nextReceiverId++;
        ws.receiverId = receiverId;
        ws.role = 'receiver';
        receivers.set(receiverId, ws);

        console.log(`Receiver ${receiverId} connected, total receivers: ${receivers.size}`);

        // 通知接收者它的ID
        ws.send(JSON.stringify({
          type: 'receiver_id',
          receiverId: receiverId
        }));

        // 通知发送端有新接收者加入
        if (sender && sender.readyState === WebSocket.OPEN) {
          sender.send(JSON.stringify({
            type: 'new_receiver',
            receiverId: receiverId,
            count: receivers.size
          }));

          // 如果发送端已经在共享屏幕，通知发送端为新接收者创建连接
          if (senderState.isSharing) {
            console.log(`Notifying sender to create connection for new receiver ${receiverId}`);
            sender.send(JSON.stringify({
              type: 'create_connection_for_receiver',
              receiverId: receiverId
            }));
          }
        }

      } else if (msg.type === 'sender_sharing_started') {
        // 发送端开始共享
        senderState.isSharing = true;
        console.log('Sender started sharing');

      } else if (msg.type === 'sender_sharing_stopped') {
        // 发送端停止共享
        senderState.isSharing = false;
        console.log('Sender stopped sharing');

        // 通知所有接收端发送端已停止共享
        receivers.forEach((receiverWs, receiverId) => {
          if (receiverWs.readyState === WebSocket.OPEN) {
            console.log(`Notifying receiver ${receiverId} that sender stopped sharing`);
            receiverWs.send(JSON.stringify({ type: 'sender_stopped' }));
          }
        });

      } else if (msg.receiverId) {
        // 带有receiverId的消息，路由到特定接收者
        if (ws.role === 'sender') {
          const targetReceiver = receivers.get(msg.receiverId);
          if (targetReceiver && targetReceiver.readyState === WebSocket.OPEN) {
            console.log(`Relaying ${msg.type} from sender to receiver ${msg.receiverId}`);
            targetReceiver.send(message);
          } else {
            console.log(`Receiver ${msg.receiverId} not available for ${msg.type}`);
          }
        } else if (ws.role === 'receiver') {
          // 从接收者发送到发送者，添加接收者ID
          if (sender && sender.readyState === WebSocket.OPEN) {
            const msgWithId = { ...msg, receiverId: ws.receiverId };
            console.log(`Relaying ${msg.type} from receiver ${ws.receiverId} to sender`);
            sender.send(JSON.stringify(msgWithId));
          } else {
            console.log(`Sender not available for ${msg.type} from receiver ${ws.receiverId}`);
          }
        }
      } else {
        // 不带receiverId的消息，使用旧的路由逻辑（向所有接收者广播）
        if (ws.role === 'sender') {
          receivers.forEach((receiverWs, receiverId) => {
            if (receiverWs.readyState === WebSocket.OPEN) {
              console.log(`Broadcasting ${msg.type} from sender to receiver ${receiverId}`);
              receiverWs.send(message);
            }
          });
        } else if (ws.role === 'receiver') {
          if (sender && sender.readyState === WebSocket.OPEN) {
            const msgWithId = { ...msg, receiverId: ws.receiverId };
            console.log(`Relaying ${msg.type} from receiver ${ws.receiverId} to sender`);
            sender.send(JSON.stringify(msgWithId));
          } else {
            console.log(`Sender not available for ${msg.type} from receiver ${ws.receiverId}`);
          }
        }
      }
    } catch (error) {
      console.error('Error parsing message:', error);
    }
  });

  ws.on('close', () => {
    console.log(`WebSocket connection closed for ${ws.role} ${ws.receiverId || ''}`);

    if (ws.role === 'sender') {
      sender = null;
      senderState.isSharing = false;

      // 通知所有接收者发送端已断开
      receivers.forEach((receiverWs, receiverId) => {
        if (receiverWs.readyState === WebSocket.OPEN) {
          receiverWs.send(JSON.stringify({ type: 'sender_disconnected' }));
        }
      });

    } else if (ws.role === 'receiver' && ws.receiverId) {
      receivers.delete(ws.receiverId);
      console.log(`Receiver ${ws.receiverId} disconnected, remaining receivers: ${receivers.size}`);

      // 通知发送端接收者已断开
      if (sender && sender.readyState === WebSocket.OPEN) {
        sender.send(JSON.stringify({
          type: 'receiver_disconnected',
          receiverId: ws.receiverId,
          count: receivers.size
        }));
      }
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
