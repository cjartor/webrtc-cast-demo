# SSE + 房间机制说明

## 🎯 新架构特点

### ✅ 优势

1. **无需轮询** - 使用 Server-Sent Events (SSE)，服务器主动推送消息
2. **房间隔离** - 支持多个独立的房间，每个房间独立运行
3. **即时通信** - 消息实时推送，延迟接近 WebSocket
4. **简单部署** - 基于 HTTP，不需要 WebSocket 支持
5. **自动重连** - 浏览器自动处理 SSE 断线重连

### 🏗️ 架构说明

```
┌─────────────────────────────────────────────┐
│              服务器 (server.js)              │
├─────────────────────────────────────────────┤
│                                             │
│  Room: default                              │
│  ├─ Sender (SSE连接)                       │
│  │   └─ isSharing: true                    │
│  └─ Receivers (SSE连接)                    │
│      ├─ Receiver 1                          │
│      ├─ Receiver 2                          │
│      └─ Receiver 3                          │
│                                             │
│  Room: meeting-room-1                       │
│  ├─ Sender (SSE连接)                       │
│  └─ Receivers (SSE连接)                    │
│      └─ Receiver 1                          │
│                                             │
└─────────────────────────────────────────────┘
```

## 📡 通信机制

### Server-Sent Events (SSE)

**什么是 SSE？**

- 基于 HTTP 的单向通信协议
- 服务器可以主动向客户端推送消息
- 客户端通过`EventSource` API 接收消息
- 浏览器自动处理重连

**SSE vs 轮询 vs WebSocket**

| 特性       | HTTP 轮询  | SSE             | WebSocket    |
| ---------- | ---------- | --------------- | ------------ |
| 实时性     | 500ms 延迟 | ⚡ 即时         | ⚡ 即时      |
| 通信方向   | 请求-响应  | 服务器 → 客户端 | 双向         |
| 客户端发送 | POST 请求  | POST 请求       | WebSocket 帧 |
| 服务器推送 | ❌ 需轮询  | ✅ 主动推送     | ✅ 主动推送  |
| 自动重连   | ❌ 需手动  | ✅ 浏览器自动   | ❌ 需手动    |
| 协议       | HTTP       | HTTP            | WebSocket    |
| 部署难度   | 简单       | 简单            | 较难         |
| 防火墙穿透 | ✅ 容易    | ✅ 容易         | ⚠️ 可能被阻  |

## 🏠 房间机制

### 房间概念

每个房间是一个独立的空间，包含：

- **1 个发送者 (Sender)** - 共享屏幕/摄像头
- **多个接收者 (Receivers)** - 观看共享内容
- **独立的消息路由** - 房间之间互不干扰

### 房间 ID

- 房间 ID 由用户指定（如：`default`, `meeting-room-1`）
- 发送者和接收者必须使用相同的房间 ID 才能通信
- 房间在第一个用户加入时自动创建
- 房间在最后一个用户离开后自动清理（10 分钟后）

### 房间生命周期

```
1. 用户加入 → 房间创建（如果不存在）
2. 建立SSE连接
3. 消息实时推送
4. 用户离开 → 关闭SSE连接
5. 房间为空 → 10分钟后自动清理
```

## 🔌 API 端点

### 1. 加入房间（Sender）

```
GET /api/room/:roomId/sender
```

**功能：**

- 建立 SSE 连接
- 注册为房间的发送者
- 接收服务器推送的消息

**响应格式：** `text/event-stream`

**示例消息：**

```javascript
// 连接成功
data: {"type":"connected","clientId":"sender_1"}

// 新接收者加入
data: {"type":"new_receiver","receiverId":1,"count":1}

// 接收者发送的answer
data: {"type":"answer","sdp":"...","receiverId":1}
```

**客户端代码：**

```javascript
const eventSource = new EventSource('/api/room/default/sender');

eventSource.onmessage = (event) => {
  const message = JSON.parse(event.data);
  console.log('收到消息:', message);
  // 处理消息...
};

eventSource.onerror = (error) => {
  console.error('SSE错误:', error);
};
```

### 2. 加入房间（Receiver）

```
GET /api/room/:roomId/receiver
```

**功能：**

- 建立 SSE 连接
- 注册为房间的接收者
- 获得唯一的 receiverId
- 接收服务器推送的消息

**响应格式：** `text/event-stream`

**示例消息：**

```javascript
// 连接成功
data: {"type":"connected","clientId":"receiver_1"}

// 分配receiverId
data: {"type":"receiver_id","receiverId":1}

// 发送者的offer
data: {"type":"offer","sdp":"...","receiverId":1}
```

### 3. 发送消息

```
POST /api/room/:roomId/message
Content-Type: application/json

{
  "role": "sender" | "receiver",
  "receiverId": 1,  // receiver发送时需要
  "message": {
    "type": "offer",
    "sdp": "...",
    "receiverId": 1  // sender发送时需要
  }
}
```

**功能：**

- 发送 WebRTC 信令消息
- 服务器自动路由到目标

**Sender 发送示例：**

```javascript
// 发送offer给特定receiver
await fetch(`/api/room/default/message`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    role: 'sender',
    message: {
      type: 'offer',
      sdp: '...',
      receiverId: 1,
    },
  }),
});
```

**Receiver 发送示例：**

```javascript
// 发送answer给sender
await fetch(`/api/room/default/message`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    role: 'receiver',
    receiverId: 1, // 自己的ID
    message: {
      type: 'answer',
      sdp: '...',
    },
  }),
});
```

### 4. 获取房间列表

```
GET /api/rooms

Response:
{
  "rooms": [
    {
      "roomId": "default",
      "hasSender": true,
      "isSharing": true,
      "receiverCount": 3,
      "createdAt": 1704067200000
    }
  ]
}
```

### 5. 健康检查

```
GET /api/health

Response:
{
  "status": "ok",
  "totalRooms": 2,
  "rooms": [
    {
      "roomId": "default",
      "hasSender": true,
      "receiverCount": 3
    }
  ]
}
```

## 🚀 使用方法

### 1. 启动服务器

```bash
npm start
```

输出：

```
SSE Signaling Server with Rooms running at http://localhost:3000
Access sender: http://localhost:3000/sender.html
Access receiver: http://localhost:3000/receiver.html

API endpoints:
  GET  /api/room/:roomId/sender - Join room as sender (SSE)
  GET  /api/room/:roomId/receiver - Join room as receiver (SSE)
  POST /api/room/:roomId/message - Send message to room
  GET  /api/rooms - List all rooms
  GET  /api/health - Health check

Features:
  ✓ Server-Sent Events (SSE) - No polling needed!
  ✓ Room-based isolation
  ✓ Multiple senders/receivers per room
  ✓ Auto cleanup empty rooms
```

### 2. 发送端使用

1. 打开 http://localhost:3000/sender.html
2. 输入房间 ID（默认：`default`）
3. 点击"加入房间"
4. 选择共享类型（屏幕/摄像头）
5. 点击"开始共享"

### 3. 接收端使用

1. 打开 http://localhost:3000/receiver.html
2. 输入**相同的房间 ID**
3. 点击"加入房间"
4. 自动接收共享内容

### 4. 多房间场景

**场景：公司有两个会议室**

**会议室 1（room-a）：**

- 发送端：输入 `room-a`
- 接收端 1：输入 `room-a`
- 接收端 2：输入 `room-a`

**会议室 2（room-b）：**

- 发送端：输入 `room-b`
- 接收端 1：输入 `room-b`

两个会议室完全独立，互不干扰！

## 🔍 技术细节

### SSE 连接管理

**服务器端：**

```javascript
app.get('/api/room/:roomId/sender', (req, res) => {
  // 设置SSE响应头
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  // 发送消息
  res.write(`data: ${JSON.stringify(message)}\n\n`);

  // 监听断开
  req.on('close', () => {
    // 清理资源
  });
});
```

**客户端：**

```javascript
const eventSource = new EventSource('/api/room/default/sender');

// 接收消息
eventSource.onmessage = (event) => {
  const data = JSON.parse(event.data);
  // 处理消息
};

// 自动重连（浏览器处理）
eventSource.onerror = (error) => {
  console.log('连接断开，浏览器会自动重连');
};

// 手动关闭
eventSource.close();
```

### 消息路由

**Sender → Receiver：**

```
Sender → POST /api/room/default/message → Room → SSE推送 → Receiver
```

**Receiver → Sender：**

```
Receiver → POST /api/room/default/message → Room → SSE推送 → Sender
```

### 自动清理

```javascript
// 10分钟清理空房间
setInterval(() => {
  rooms.forEach((room, roomId) => {
    if (room.isEmpty() && now - room.createdAt > 600000) {
      rooms.delete(roomId);
    }
  });
}, 60000);
```

## 🎯 优势总结

### 相比 HTTP 轮询

- ✅ **无需轮询** - 节省服务器资源和带宽
- ✅ **即时推送** - 延迟从 500ms 降至几乎为 0
- ✅ **自动重连** - 浏览器自动处理断线重连
- ✅ **更简洁** - 客户端代码更简单

### 相比 WebSocket

- ✅ **更简单** - 基于 HTTP，不需要特殊服务器配置
- ✅ **更兼容** - 更容易穿透防火墙和代理
- ✅ **单向推送** - 对于信令场景足够用（客户端 → 服务器用 POST）
- ⚠️ **单向限制** - 服务器只能推送，客户端需要 POST 发送

### 房间机制优势

- ✅ **隔离性** - 不同房间互不干扰
- ✅ **扩展性** - 支持多个独立会话
- ✅ **灵活性** - 用户自定义房间 ID
- ✅ **自动清理** - 无需手动管理房间生命周期

## 🐛 常见问题

### Q: SSE 连接频繁断开？

**A:** 可能原因：

- nginx/代理服务器缓冲问题
  - 解决：添加 `X-Accel-Buffering: no` 响应头
- 网络不稳定
  - 解决：浏览器会自动重连
- 服务器重启
  - 解决：客户端自动重连

### Q: 房间 ID 冲突？

**A:**

- 使用唯一的房间 ID（如 UUID、会议号等）
- 或实现房间密码机制

### Q: 如何实现房间密码？

**A:** 在服务器端添加验证：

```javascript
app.get('/api/room/:roomId/sender', (req, res) => {
  const password = req.headers['x-room-password'];
  if (!validatePassword(roomId, password)) {
    return res.status(401).end();
  }
  // 继续处理...
});
```

### Q: 如何限制房间人数？

**A:** 在 Room 类中添加限制：

```javascript
addReceiver(clientId, res) {
  if (this.receivers.size >= MAX_RECEIVERS) {
    res.status(403).end();
    return null;
  }
  // 继续处理...
}
```

## 📚 参考资料

- [Server-Sent Events (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events)
- [EventSource API](https://developer.mozilla.org/en-US/docs/Web/API/EventSource)
- [Using Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
