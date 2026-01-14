# 共享/投屏流程时序图（当前代码实现）

> 说明：当前项目采用**两层 WebRTC**：
>
> - **信令层**：Browser(Sender/Receiver) ↔ Server(wrtc) 先用 HTTP 完成 SDP 握手，再建立 `DataChannel("signaling")` 用于实时转发信令消息。
> - **媒体层**：Sender ↔ Receiver 点对点建立媒体 `RTCPeerConnection`，音视频轨道在 P2P 通道中传输；媒体层的 offer/answer/candidate 通过信令 DataChannel 由服务器转发。

---

## 1) 建立信令通道（Sender 加入房间）

```mermaid
sequenceDiagram
participant S as Sender(浏览器)
participant SV as Server(Node + wrtc)
S->>SV: HTTP POST /api/room/:roomId/join {role:"sender", sdp:offer}
SV->>SV: 创建 sender 信令PC；setRemote(offer)；createAnswer+setLocal
SV-->>S: HTTP 200 {type:"answer", sdp:answer}
S->>S: setRemote(answer)
Note over S,SV: WebRTC 信令PC 连接建立
Note over S,SV: DataChannel "signaling" open
SV-->>S: DC {type:"receiver_count_update", count:0}
```

## 2) Receiver 加入房间（建立 Receiver↔Server 的信令 DataChannel）

```mermaid
sequenceDiagram
participant S as Sender(浏览器)
participant R as Receiver(浏览器)
participant SV as Server(Node + wrtc)
R->>SV: HTTP POST /api/room/:roomId/join {role:"receiver"}
SV->>SV: 创建 receiver 信令PC + (服务器侧)createDataChannel("signaling")
SV->>SV: createOffer+setLocal(offer)
SV-->>R: HTTP 200 {type:"offer", sdp:offer, clientId:receiverId}
R->>R: setRemote(offer)；createAnswer+setLocal(answer)
R->>SV: HTTP POST /api/room/:roomId/answer {role:"receiver", receiverId, sdp:answer}
Note over R,SV: WebRTC 信令PC 连接建立
Note over R,SV: DataChannel "signaling" open
SV-->>R: DC {type:"receiver_id", receiverId}
SV-->>S: DC {type:"new_receiver", receiverId, count:+1}
alt Sender 正在共享
SV-->>S: DC {type:"create_connection_for_receiver", receiverId}
end
```

## 3) 媒体共享建立（每个 Receiver 一条媒体 PeerConnection，信令经 DataChannel 转发）

```mermaid
sequenceDiagram
participant S as Sender(浏览器)
participant SV as Server(仅转发DC消息)
participant R as Receiver(浏览器)

S->>S: getDisplayMedia/getUserMedia 获取 stream
S-->>SV: DC {type:"sender_sharing_started"}

S->>S: 为 receiverId 创建媒体PC；addTrack(stream)
S->>S: createOffer+setLocal(offer)
S-->>SV: DC {type:"offer", receiverId, sdp:offer}
SV-->>R: DC {type:"offer", receiverId, sdp:offer}

R->>R: setRemote(offer)；createAnswer+setLocal(answer)
R-->>SV: DC {type:"answer", sdp:answer}
SV-->>S: DC {type:"answer", receiverId, sdp:answer}
S->>S: setRemote(answer)

par ICE 候选交换（媒体层，trickle，经DC转发）
S-->>SV: DC {type:"candidate", receiverId, candidate}
SV-->>R: DC {type:"candidate", candidate}
R-->>SV: DC {type:"candidate", candidate}
SV-->>S: DC {type:"candidate", receiverId, candidate}
end

Note over S,R: WebRTC 媒体流(P2P) 传输（video/audio tracks）
```

## 4) 停止共享 / 断开

```mermaid
sequenceDiagram
participant S as Sender(浏览器)
participant SV as Server
participant R as Receiver(浏览器)

S-->>SV: DC {type:"sender_sharing_stopped"}
SV-->>R: DC {type:"sender_stopped"}
R->>R: 1秒后 leaveRoom()；关闭信令PC/DC与媒体PC
S->>S: stop tracks；关闭所有媒体PC
opt Sender 信令断开
SV-->>R: DC {type:"sender_disconnected"}
end
```
