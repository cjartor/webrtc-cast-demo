# WebRTC Data Channel 信令方案

## 🎯 核心创新

**使用 WebRTC Data Channel 传输 WebRTC 信令！**

- ❌ 不需要轮询
- ❌ 不需要 SSE
- ❌ 不需要 WebSocket
- ✅ 使用 WebRTC Data Channel 实现双向实时通信

## 🏗️ 架构设计

### 两层 WebRTC 连接

```
Layer 1: 信令层（Signaling Layer）
┌─────────────────────────────────────┐
│  Sender ←─ Data Channel ─→ Server  │
│  (信令连接 - 用于传输信令消息)       │
└─────────────────────────────────────┘

Layer 2: 媒体层（Media Layer）
┌─────────────────────────────────────┐
│  Sender ←─ Media Track ─→ Receiver │
│  (媒体连接 - 用于传输音视频)        │
└─────────────────────────────────────┘
```

### 连接建立流程

```
步骤1: 建立信令Data Channel
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Sender                 Server
  │                      │
  │─── POST /join ─────→│  (role: sender, roomId)
  │                      │
  │←── SDP Offer ───────│  (带Data Channel的offer)
  │                      │
  │─── SDP Answer ─────→│
  │                      │
  ├════ Data Channel ═══┤  ✅ 信令通道建立！
  │                      │

步骤2: Receiver加入
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Receiver               Server
  │                      │
  │─── POST /join ─────→│  (role: receiver, roomId)
  │                      │
  │←── SDP Offer ───────│
  │                      │
  │─── SDP Answer ─────→│
  │                      │
  ├════ Data Channel ═══┤  ✅ 接收者信令通道建立！
  │                      │

服务器通过Data Channel通知Sender有新Receiver
Server ─── DC Message ──→ Sender: {type: 'new_receiver'}

步骤3: 建立媒体连接
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Sender                 Server                Receiver
  │                      │                      │
  │─ DC: offer ─────────→│─ DC: offer ────────→│
  │                      │                      │
  │←─ DC: answer ────────│←─ DC: answer ───────│
  │                      │                      │
  ├═══════════ Media Connection ══════════════┤
  │          (音视频传输)                       │
```

## 💾 服务器端实现

### 核心概念

```javascript
// Room类管理所有连接
class Room {
  constructor(roomId) {
    this.roomId = roomId;
    this.sender = null; // { dataChannel, peerConnection }
    this.receivers = new Map(); // Map<receiverId, { dataChannel, pc }>
  }

  // 通过Data Channel发送消息
  sendToSender(message) {
    if (this.sender && this.sender.dataChannel.readyState === 'open') {
      this.sender.dataChannel.send(JSON.stringify(message));
    }
  }

  sendToReceiver(receiverId, message) {
    const receiver = this.receivers.get(receiverId);
    if (receiver && receiver.dataChannel.readyState === 'open') {
      receiver.dataChannel.send(JSON.stringify(message));
    }
  }
}
```

### API 端点

```
POST /api/room/:roomId/join
- 请求体: { role: 'sender' | 'receiver', sdp: '...' }
- 返回: { sdp: '...', receiverId?: number }
- 功能: 建立信令Data Channel连接

POST /api/room/:roomId/answer
- 请求体: { role: 'sender' | 'receiver', receiverId?: number, sdp: '...' }
- 返回: { success: true }
- 功能: 完成WebRTC握手
```

## 🖥️ 客户端实现

### Sender 端

```javascript
// 1. 创建信令PeerConnection
const signalingPC = new RTCPeerConnection();

// 2. 创建Data Channel
const dataChannel = signalingPC.createDataChannel('signaling');

dataChannel.onopen = () => {
  console.log('信令通道已打开');
};

dataChannel.onmessage = (event) => {
  const message = JSON.parse(event.data);
  handleSignalingMessage(message);
};

// 3. 创建offer并发送到服务器
const offer = await signalingPC.createOffer();
await signalingPC.setLocalDescription(offer);

const response = await fetch(`/api/room/${roomId}/join`, {
  method: 'POST',
  body: JSON.stringify({
    role: 'sender',
    sdp: offer.sdp,
  }),
});

const { sdp: answerSdp } = await response.json();

// 4. 设置服务器的answer
await signalingPC.setRemoteDescription({
  type: 'answer',
  sdp: answerSdp,
});

// 5. 现在可以通过Data Channel发送信令了！
function sendSignaling(message) {
  dataChannel.send(JSON.stringify(message));
}
```

### Receiver 端

```javascript
// 1. 创建信令PeerConnection
const signalingPC = new RTCPeerConnection();

// 2. 监听Data Channel（服务器创建）
signalingPC.ondatachannel = (event) => {
  const dataChannel = event.channel;

  dataChannel.onmessage = (event) => {
    const message = JSON.parse(event.data);
    handleSignalingMessage(message);
  };
};

// 3. 从服务器获取offer
const response = await fetch(`/api/room/${roomId}/join`, {
  method: 'POST',
  body: JSON.stringify({ role: 'receiver' }),
});

const { sdp: offerSdp, receiverId } = await response.json();

// 4. 设置remote description并创建answer
await signalingPC.setRemoteDescription({
  type: 'offer',
  sdp: offerSdp,
});

const answer = await signalingPC.createAnswer();
await signalingPC.setLocalDescription(answer);

// 5. 发送answer到服务器
await fetch(`/api/room/${roomId}/answer`, {
  method: 'POST',
  body: JSON.stringify({
    role: 'receiver',
    receiverId: receiverId,
    sdp: answer.sdp,
  }),
});
```

## 📊 消息流示例

### 场景：Receiver 加入已有的 Sender

```
1. Server → Sender (via Data Channel):
{
  "type": "new_receiver",
  "receiverId": 1
}

2. Sender → Server (via Data Channel):
{
  "type": "media_offer",
  "receiverId": 1,
  "sdp": "v=0..."
}

3. Server → Receiver (via Data Channel):
{
  "type": "media_offer",
  "sdp": "v=0..."
}

4. Receiver → Server (via Data Channel):
{
  "type": "media_answer",
  "sdp": "v=0..."
}

5. Server → Sender (via Data Channel):
{
  "type": "media_answer",
  "receiverId": 1,
  "sdp": "v=0..."
}
```

## ✨ 方案优势

### 1. 完全实时

- ✅ Data Channel 是双向的
- ✅ 延迟极低（几毫秒）
- ✅ 不需要轮询或服务器推送

### 2. 简化架构

- ✅ 不需要 WebSocket 服务器
- ✅ 不需要 SSE 长连接
- ✅ 服务器只需要处理简单的 HTTP 请求

### 3. 天然适配 WebRTC

- ✅ 使用相同的技术栈
- ✅ 复用 ICE 候选者收集
- ✅ 统一的连接管理

### 4. 扩展性好

- ✅ Data Channel 可以传输任意数据
- ✅ 可以添加文件传输、聊天等功能
- ✅ 支持多路复用

## 🔄 完整工作流程

### 场景：1 个 Sender，2 个 Receiver

```
时间线：
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

T=0s
  Sender 加入房间
  └─→ POST /join (role: sender)
      └─→ 服务器创建Room
          └─→ 返回SDP offer
              └─→ Sender发送answer
                  └─→ ✅ 信令Data Channel建立

T=5s
  Sender 开始共享屏幕
  └─→ 通过Data Channel: {type: 'sharing_started'}

T=10s
  Receiver 1 加入房间
  └─→ POST /join (role: receiver)
      └─→ 返回SDP offer + receiverId: 1
          └─→ Receiver 1发送answer
              └─→ ✅ Receiver 1信令Data Channel建立

  服务器通过Data Channel通知Sender
  └─→ DC Message: {type: 'new_receiver', receiverId: 1}

  Sender创建媒体PeerConnection
  └─→ 通过Data Channel发送media offer
      └─→ 服务器转发给Receiver 1
          └─→ Receiver 1通过Data Channel发送answer
              └─→ 服务器转发给Sender
                  └─→ ✅ 媒体连接建立，开始传输视频

T=20s
  Receiver 2 加入房间
  └─→ 重复上述流程
      └─→ ✅ Receiver 2也开始接收视频

T=60s
  Sender 停止共享
  └─→ 通过Data Channel: {type: 'sharing_stopped'}
      └─→ 服务器转发给所有Receiver
```

## 🎛️ 技术细节

### Data Channel 配置

```javascript
const dataChannelConfig = {
  ordered: true, // 保证消息顺序
  maxRetransmits: 3, // 最多重传3次
  label: 'signaling', // 标识为信令通道
};

const dataChannel = pc.createDataChannel('signaling', dataChannelConfig);
```

### 错误处理

```javascript
dataChannel.onerror = (error) => {
  console.error('Data Channel错误:', error);
  // 回退到HTTP信令
  fallbackToHttpSignaling();
};

dataChannel.onclose = () => {
  console.log('Data Channel关闭');
  // 尝试重连
  reconnectSignalingChannel();
};
```

### 消息队列

```javascript
// 在Data Channel打开前缓存消息
const messageQueue = [];

function sendMessage(message) {
  if (dataChannel.readyState === 'open') {
    dataChannel.send(JSON.stringify(message));
  } else {
    messageQueue.push(message);
  }
}

dataChannel.onopen = () => {
  // 发送缓存的消息
  messageQueue.forEach((msg) => {
    dataChannel.send(JSON.stringify(msg));
  });
  messageQueue.length = 0;
};
```

## 🆚 方案对比

| 特性       | WebSocket | SSE     | HTTP 轮询 | **Data Channel** |
| ---------- | --------- | ------- | --------- | ---------------- |
| 实时性     | ⚡ 即时   | ⚡ 即时 | 🐌 500ms  | ⚡⚡ 最快        |
| 双向通信   | ✅        | ❌      | ✅        | ✅               |
| 服务器负载 | 低        | 低      | 高        | **最低**         |
| 部署复杂度 | 中        | 低      | 低        | **低**           |
| 浏览器支持 | 广泛      | 广泛    | 通用      | 广泛             |
| 防火墙穿透 | 中        | 好      | 好        | **最好**         |
| 延迟       | <50ms     | <100ms  | 500ms     | **<10ms**        |
| 带宽效率   | 高        | 中      | 低        | **最高**         |

## 🚀 使用场景

### 适用场景

- ✅ WebRTC 应用（天然契合）
- ✅ 需要极低延迟
- ✅ 需要穿透 NAT
- ✅ P2P 架构优先

### 不适用场景

- ❌ 纯 HTTP 应用
- ❌ 不支持 WebRTC 的环境
- ❌ 需要服务器持久化所有消息

## 🎯 方案总结

这个方案的核心思想是：

> **用 WebRTC 来传输 WebRTC 的信令！**

优势：

1. ✅ 完全不需要轮询
2. ✅ 完全不需要 SSE
3. ✅ 完全不需要 WebSocket
4. ✅ 只需要简单的 HTTP API
5. ✅ 实时性最好
6. ✅ 服务器负载最低
7. ✅ 天然支持 P2P

这是一个优雅的"自举"方案 - 用最少的 HTTP 请求建立 Data Channel，然后所有通信都通过 Data Channel 进行！
