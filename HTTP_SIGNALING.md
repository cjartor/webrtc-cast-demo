# HTTP 信令服务器实现说明

## 🔄 架构变更

从 WebSocket 实时双向通信改为 HTTP 轮询方式实现信令服务器。

### 为什么使用 HTTP 轮询？

1. **更简单的部署**：不需要 WebSocket 支持，可以在任何 HTTP 服务器上运行
2. **更好的兼容性**：适用于不支持 WebSocket 的环境（某些代理、防火墙）
3. **更容易调试**：可以使用标准 HTTP 工具（curl、Postman 等）测试
4. **无状态设计**：更容易水平扩展（配合 Redis 等存储）

### 权衡考虑

- **延迟增加**：轮询间隔 500ms，比 WebSocket 慢
- **带宽消耗**：空轮询会产生额外请求
- **服务器负载**：需要处理更多 HTTP 请求

## 🏗️ 架构设计

### 服务器端

**核心组件：**

- `clients` Map：存储所有客户端信息
- `messageQueue`：每个客户端独立的消息队列
- 定时清理：自动移除 30 秒未轮询的客户端

**API 端点：**

```
POST /api/register
- 注册客户端（sender或receiver）
- 返回clientId
- 为receiver分配receiverId

GET /api/poll/:clientId
- 轮询获取消息
- 更新最后活动时间
- 返回消息队列中的所有消息

POST /api/message
- 发送消息到服务器
- 服务器根据消息类型路由到目标客户端
- 消息被加入目标客户端的队列

POST /api/disconnect
- 主动断开连接
- 清理客户端资源

GET /api/health
- 健康检查
- 返回服务器状态
```

### 客户端

**核心机制：**

- 500ms 轮询间隔
- 注册时获取 clientId
- 所有消息通过 POST 发送
- 定期轮询获取消息

**消息流：**

```
Sender端：
1. 注册为sender，获得clientId
2. 开始500ms轮询
3. 发送消息通过POST /api/message
4. 接收消息通过GET /api/poll/:clientId
5. 页面卸载时调用disconnect

Receiver端：
1. 点击"加入房间"
2. 注册为receiver，获得clientId和receiverId
3. 开始500ms轮询
4. 发送/接收消息同sender
5. 点击"退出房间"或页面卸载时断开
```

## 📡 API 详细说明

### 1. 注册客户端

```http
POST /api/register
Content-Type: application/json

{
  "role": "sender" | "receiver"
}

Response:
{
  "clientId": "client_1"
}
```

### 2. 轮询消息

```http
GET /api/poll/:clientId

Response:
{
  "messages": [
    {
      "type": "receiver_id",
      "receiverId": 1
    },
    {
      "type": "offer",
      "sdp": "...",
      "receiverId": 1
    }
  ]
}
```

### 3. 发送消息

```http
POST /api/message
Content-Type: application/json

{
  "clientId": "client_1",
  "message": {
    "type": "offer",
    "sdp": "...",
    "receiverId": 1
  }
}

Response:
{
  "success": true
}
```

### 4. 断开连接

```http
POST /api/disconnect
Content-Type: application/json

{
  "clientId": "client_1"
}

Response:
{
  "success": true
}
```

## 🔐 消息路由逻辑

### Sender → Receiver

```javascript
// Sender发送offer给特定receiver
{
  type: 'offer',
  sdp: '...',
  receiverId: 1  // 指定接收者ID
}

// 服务器将消息加入receiver 1的队列
```

### Receiver → Sender

```javascript
// Receiver发送answer
{
  type: 'answer',
  sdp: '...'
  // 不需要receiverId
}

// 服务器自动添加receiverId并路由到sender
{
  type: 'answer',
  sdp: '...',
  receiverId: 1  // 服务器添加
}
```

### 广播消息

```javascript
// Sender广播消息到所有receivers
{
  type: 'some_broadcast_message';
  // 不指定receiverId
}

// 服务器将消息加入所有receiver的队列
```

## ⚙️ 配置参数

### 客户端轮询间隔

```javascript
const POLL_INTERVAL = 500; // 500ms
```

**调整建议：**

- 低延迟需求：300-500ms
- 节省带宽：1000-2000ms
- 移动网络：1000-1500ms

### 服务器超时时间

```javascript
const TIMEOUT = 30000; // 30秒
```

**调整建议：**

- 频繁断网：增加到 60 秒
- 服务器资源紧张：减少到 15 秒

## 🚀 使用方法

### 启动服务器

```bash
npm start
```

### 测试 API

```bash
# 注册sender
curl -X POST http://localhost:3000/api/register \
  -H "Content-Type: application/json" \
  -d '{"role":"sender"}'

# 轮询消息
curl http://localhost:3000/api/poll/client_1

# 发送消息
curl -X POST http://localhost:3000/api/message \
  -H "Content-Type: application/json" \
  -d '{"clientId":"client_1","message":{"type":"test"}}'

# 健康检查
curl http://localhost:3000/api/health
```

## 🔍 调试技巧

### 查看客户端状态

```javascript
// 在浏览器控制台
console.log('ClientId:', clientId);
console.log('Polling:', pollInterval !== null);
```

### 查看服务器状态

访问：http://localhost:3000/api/health

```json
{
  "status": "ok",
  "clients": 3,
  "receivers": 2,
  "sender": "connected"
}
```

### 监控网络请求

1. 打开浏览器开发工具
2. 切换到 Network 标签
3. 过滤：`/api/`
4. 观察轮询请求和消息发送

## 🆚 与 WebSocket 对比

| 特性       | WebSocket  | HTTP 轮询  |
| ---------- | ---------- | ---------- |
| 实时性     | 即时       | 500ms 延迟 |
| 连接方式   | 持久连接   | 短连接     |
| 服务器负载 | 低         | 中等       |
| 带宽消耗   | 低         | 较高       |
| 部署难度   | 较难       | 简单       |
| 调试难度   | 较难       | 简单       |
| 兼容性     | 需要支持   | 通用       |
| 防火墙穿透 | 可能被阻止 | 通常可以   |

## 🔧 优化建议

### 1. 长轮询（Long Polling）

如果需要更好的实时性，可以改为长轮询：

```javascript
// 服务器端保持连接直到有消息或超时
app.get('/api/poll/:clientId', async (req, res) => {
  const timeout = setTimeout(() => {
    res.json({ messages: [] });
  }, 25000); // 25秒超时

  // 等待消息...
  const messages = await waitForMessages(clientId);
  clearTimeout(timeout);
  res.json({ messages });
});
```

### 2. 条件轮询

只在需要时轮询：

```javascript
// 只在WebRTC连接建立前高频轮询
if (pc.connectionState === 'connecting') {
  POLL_INTERVAL = 300;
} else {
  POLL_INTERVAL = 2000;
}
```

### 3. 消息压缩

减少 SDP 大小：

```javascript
// 发送前压缩
const compressed = LZString.compress(sdp);
sendMessage({ type: 'offer', sdp: compressed });
```

## 🐛 常见问题

### Q: 轮询停止了怎么办？

**A:** 检查：

- clientId 是否有效
- 是否调用了 stopPolling()
- 服务器是否返回 404（客户端超时被清理）

### Q: 消息丢失？

**A:** 可能原因：

- 客户端断开时消息在队列中
- 服务器重启消息队列被清空
- 轮询间隔太长，消息被后续消息覆盖

### Q: 延迟太高？

**A:** 优化方案：

- 减小轮询间隔（如 300ms）
- 使用长轮询
- 考虑切换回 WebSocket

## 📚 扩展阅读

- [Comet (programming)](<https://en.wikipedia.org/wiki/Comet_(programming)>)
- [Long polling vs WebSockets](https://ably.com/blog/websockets-vs-long-polling)
- [HTTP Polling Best Practices](https://javascript.info/long-polling)
