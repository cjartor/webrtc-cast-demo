> 连接出错: Failed to execute 'addIceCandidate' on 'RTCPeerConnection': The remote description was null

这个错误是因为接收端在还没有设置远程描述（remote description）之前就收到了 ICE 候选者，导致 addIceCandidate 失败。这是 WebRTC 中常见的时序问题。
