# APEX LINK · 双端体感赛车（Web 端）

基于 **WiFi 热点 / 局域网** 的双端互联第一人称 3D Web 赛车项目：
- **显示端（PC / 平板主机）**：全新 **3D 实时旋转预览首页选图大厅** + **单人 / 双人分屏竞赛（左右/上下分屏）** + Three.js 第一人称 3D 驾驶舱视角（**实时中央内后视镜 + 左右外后视镜，挂 R 挡自动下翻辅助倒车入库**、联动旋转 3D 方向盘、实时车内仪表屏、动态 FOV 与弯心预瞄、飘移烟雾与尾焰、**三轴 G 值雷达 / 坡道重力防溜 / ABS 防抱死脉动 / 雨雾湿滑低抓地 / 多层路面振动**、程序化引擎与路感音效、**4 张含起伏上下坡的竞速赛道** + **科目二 / 科目三 / 科目四驾照模拟考场**）。
- **控制端（移动端手机）**：手机扫码 10 秒配对（**双人模式下支持两台手机分别扫独立二维码，自动识别 `P1 烈焰橙` / `P2 极光青` 并独立接收各自遥测与震动反馈**），利用 **旋转矢量传感器（四元数） / DeviceOrientation / IMU 互补滤波** 化身 60Hz 无线体感方向盘，配备双拇指多点触控线性油门/刹车踏板、一键归零校准、手感曲线调校、**ABS/坡溜/扣分/路肩多维震动反馈**，并支持 **科目四手机端远程 A/B/C/D 情景答题**。

---

## 在线体验（GitHub Pages）

- **显示端主机（PC / 平板打开）**：https://wanxing623-sketch.github.io/bishe/
- **控制端方向盘（手机扫码或直接打开输入 4 位房间码）**：https://wanxing623-sketch.github.io/bishe/?mode=controller

> GitHub Pages 版本通过 `.github/workflows/pages.yml` 自动部署，自带受信任 **HTTPS**（iOS 13+ / Android 可直接授权陀螺仪），并自动切换为 **WebRTC P2P (`PeerJS`)** 静态直连模式（同机弹窗模拟器自动走 `< 1ms` 的 `BroadcastChannel`）。建议手机与电脑连入**同一 WiFi / 热点**以获得最低 P2P 延迟；若需纯离线局域网 WebSocket 服务，仍可按下方说明运行 `npm run start:https`。

---

## 一、系统架构（方案 A）

```text
┌──────────────────────┐    WiFi 热点 / 局域网     ┌──────────────────────┐
│     控制端 (手机)     │ ◄──────────────────────► │     显示端 (主机)     │
│                      │  WebSocket (NoDelay)     │                      │
│ · 旋转矢量/四元数转向 │  + WebRTC UDP 自动升级    │ · Three.js 3D 驾驶舱 │
│ · 多点触控线性踏板    │       30 ~ 60 Hz         │ · 自行车模型车辆物理  │
│ · 震动/触觉音效反馈   │ ◄── 速度/挡位/事件回传 ── │ · 内嵌 Node Web 服务 │
└──────────────────────┘                          └──────────────────────┘
```

### 双通道低延迟传输
1. **WebSocket (`ws`)**：关闭压缩 (`perMessageDeflate: false`)、开启 `TCP_NODELAY`，并在发送缓冲区超过 4 KB 时采用 **丢旧保新（drop-don't-queue）** 策略，避免延迟累积。
2. **WebRTC DataChannel (`ordered: false, maxRetransmits: 0`)**：配对成功后通过同一 WebSocket 房间自动交换局域网 Host ICE 候选（无需外网 STUN，100% 离线热点可用），连通后自动升级为不可靠无序 UDP 语义直连，若受 NAT/代理限制则无感回退至 WebSocket。

---

## 二、轻量 JSON 通信协议

### 控制端 → 显示端（60Hz，单帧约 57 ~ 72 字节 < 100 B）
```json
{ "steer": -0.65, "throttle": 1.0, "brake": 0.0, "t": 1719900000123 }
```
*仅在用户点击复位、切换视角、发车或切换 D/R 挡时附带稀疏字段 `action` / `gearMode`。*

### 显示端 → 控制端（~12Hz 状态同步 + 事件即时推送）
```json
{ "speed": 87, "gear": "D", "event": "collision", "intensity": 0.78, "rpm": 4650, "lap": 1, "totalLaps": 3 }
```
支持事件：`collision`（护栏碰撞强震）、`curb`（路肩连续微震）、`offtrack`（驶离赛道）、`shift`（换挡轻震）、`countdown`（发车灯）、`lap` / `finish`（完圈/完赛提示）。

---

## 三、关键技术难点与实现

| 难点 | 对策与代码位置 |
| --- | --- |
| **陀螺仪漂移与握姿无关** | 优先读取 W3C `RelativeOrientationSensor` 旋转矢量四元数，回退 `DeviceOrientationEvent` 转四元数，使用 **Z 轴 Swing-Twist 分解** 提取屏幕法向旋转角；同时提供重力+陀螺仪 **互补滤波**（兼容 Android `+g` 与 iOS `-g` 符号差异）。见 `shared/steeringMath.ts`、`src/sensors/motionSensor.ts`。 |
| **手抖与转向手感** | 开机/一键「归零校准」锁定中立四元数 → 时间无关 **EMA 指数滑动平均滤波** → 无跳变连续死区 → **非线性曲线**（默认 `中心灵敏·大角度渐钝` 有理曲线 $y = \frac{k x}{1 + (k-1)|x|}$，支持实时 SVG 预览调校）。 |
| **延迟与防卡死保护** | 60Hz 发送、单帧 `< 100 B`、RTT 实时监控（目标 `< 80ms`）；主机端 **480ms 看门狗** 超时自动回中；手机端切后台/来电 (`visibilitychange`/`pagehide`) 立即释放踏板。 |
| **iOS 13+ 兼容性** | 单次按钮手势内触发 `DeviceOrientationEvent.requestPermission()` 与 `DeviceMotionEvent.requestPermission()`；内置 `--https` 自动生成带当前局域网 IP SAN 的自签名证书（缓存在 `.certs/`）；提供 Web Audio 触觉低频敲击弥补 iOS Safari 无 `navigator.vibrate`。 |
| **10 秒扫码配对体验** | 离线服务端生成 SVG 二维码（`/api/qr`）、自动识别 WiFi/热点网卡（支持一键切换）、4 位无歧义房间码（去除 `0/O/1/I/L`）、新手机扫码无缝接管、**单机模拟手机端** 一键弹出测试。 |

---

## 四、快速启动

```bash
# 1. 安装依赖
npm install

# 2. 构建前端与服务端
npm run build

# 3. 普通 HTTP 启动（适用于本机模拟测试，或外部已反代 HTTPS）
npm start

# 4. 局域网真机体感推荐：自签名 HTTPS 启动（解锁 iOS/Android 陀螺仪）
npm run start:https
```

开发热更新模式：
```bash
npm run dev        # HTTP 开发模式
npm run dev:https  # HTTPS 开发模式
```

运行类型检查与单元测试：
```bash
npm run typecheck
npm test
```

> **局域网自签名 HTTPS 首次扫码提示**：使用 `npm run start:https` 时，手机首次打开 `https://<电脑局域网IP>:3000/controller?room=XXXX` 会提示“证书不受信任”，点击 **高级 → 继续访问**（iOS Safari 点击 **显示详细信息 → 访问此网站**）即可解锁陀螺仪传感器。

---

## 五、公网部署上线指南（自带受信任 HTTPS，免证书弹窗）

本项目包含 Node.js 内嵌 WebSocket (`ws`) 服务，推荐部署到原生支持 **WebSocket (`wss://`) + 自动 HTTPS** 的平台。当电脑与手机连在**同一 WiFi / 热点**下访问公网 HTTPS 域名时，不仅免去自签名证书弹窗，还会自动通过 **WebRTC DataChannel (UDP)** 升级为局域网直连，兼具受信任证书与低延迟！

### 方案 1：Render（免费档 · 一键 Blueprint 上线，推荐）
仓库已内置 `render.yaml`（新加坡节点、自动 HTTPS、`wss://`、`/api/health` 健康检查）：
- 直接打开一键部署链接（将 PR 合并到 `main` 后）：
  `https://render.com/deploy?repo=https://github.com/wanxing623-sketch/bishe`
- 或在 Render 控制台选择 **New → Blueprint**，关联 `wanxing623-sketch/bishe` 即可自动构建上线。

### 方案 2：Railway（Dockerfile 一键上线）
仓库已内置 `railway.json` 与多阶段 `Dockerfile`：
1. 登录 [Railway](https://railway.com)，点击 **New Project → Deploy from GitHub repo**。
2. 选择 `wanxing623-sketch/bishe`，Railway 将自动读取 `Dockerfile` 与 `/api/health` 健康检查并分配 `https://*.up.railway.app` 域名。

### 方案 3：Fly.io（香港 `hkg` 边缘节点，延迟最低）
仓库已内置 `fly.toml`（默认 `primary_region = "hkg"`）：
```bash
fly auth login
fly launch --copy-config --name <你的唯一应用名>
fly deploy
```

### 方案 4：Docker / 自有云服务器（阿里云 · 腾讯云 · VPS）
```bash
docker compose up -d --build
```
Nginx 反向代理（开启 HTTPS + `/ws` WebSocket 升级）：
```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
}

location /ws {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_read_timeout 3600s;
}
```

---

## 六、页面路由与快捷键

- `/`（或 `/host`）：显示端 3D 赛车主机（自动弹出扫码配对窗）
  - `WASD` / 方向键：键盘备用试驾（`Space` 刹车）
  - `C`：切换视角（第一人称驾驶舱 / 引擎盖 / 追尾）
  - `T`：切换赛道地图（蔚蓝海岸 / 落日山谷 / 霓虹夜城 / 红岩大奖赛）与 AI 对手数量
  - `R`：复位赛车至赛道中心
  - `Shift`：切换 `D / R` 挡位（停稳后长按刹车亦会自动倒车）
  - `P` / `Q`：打开/关闭二维码配对窗口
  - `I`：打开/关闭 **通信协议与延迟遥测监视器**（实时 JSON 包、字节数、RTT 波动图、转向映射曲线）
  - `M`：静音/开启引擎音效
- `/controller?room=XXXX`：手机端体感方向盘（追加 `&sim=1` 进入触控模拟模式）

---

## 七、项目目录

```text
├── shared/
│   ├── protocol.ts          # 轻量 JSON 通信协议、房间码生成与数据校验
│   └── steeringMath.ts      # 四元数 Swing-Twist、重力互补滤波、死区/EMA/非线性曲线
├── server/
│   ├── index.ts             # 内嵌 Express + 可选 HTTPS + Raw WebSocket 服务与离线 QR API
│   ├── network.ts           # 局域网/热点 IPv4 自动发现与自签名证书生成
│   └── roomManager.ts       # 4 位房间码配对、丢旧保新转发、WebRTC 信令中继
├── src/
│   ├── pages/
│   │   ├── HostDisplayPage.tsx   # 显示端 3D 驾驶舱主界面与 HUD
│   │   └── ControllerPage.tsx    # 手机端横屏体感方向盘与手感调校抽屉
│   ├── components/
│   │   ├── PairingModal.tsx      # 10 秒扫码配对弹窗与网卡切换
│   │   ├── TelemetryInspector.tsx# 协议与延迟遥测监视器
│   │   ├── SteeringCurveChart.tsx# 实时非线性转向曲线 SVG
│   │   ├── TrackMinimap.tsx      # 赛道实时小地图（含 AI 对手位置）
│   │   └── TrackSelector.tsx     # 4 主题赛道地图与 AI 对手数量选择器
│   ├── game/
│   │   ├── track.ts              # 4 张主题 Catmull-Rom 闭环赛道与投影
│   │   ├── aiRacers.ts           # AI 对手赛车路径规划、避让超车、尾流与实时排名
│   │   ├── vehiclePhysics.ts     # GT 车辆物理、可控漂移、挡位、碰撞滑动与圈速计时
│   │   ├── raceScene.ts          # Three.js 多主题 3D 场景、AI 赛车、漂移烟雾与驾驶舱
│   │   └── audioEngine.ts        # Web Audio 程序化引擎与碰撞音效
│   ├── net/linkClient.ts         # WebSocket + WebRTC UDP 自动升级客户端
│   └── sensors/
│       ├── motionSensor.ts       # 三级传感器融合采集（旋转矢量/姿态/IMU互补/模拟）
│       └── haptics.ts            # Vibration API + Web Audio 触觉反馈
└── tests/                        # Vitest 单元测试
```

---

## 八、参考开源项目

- [dhruvilmodi111/GameController-APP](https://github.com/dhruvilmodi111/GameController-APP) — 60 FPS WebSocket 手机体感赛车方向盘架构参考
- [hansika06062008-glitch/tilt-rush](https://github.com/hansika06062008-glitch/tilt-rush) — 陀螺仪+加速度计互补滤波、丢旧保新流控与 `selfsigned` 本地 HTTPS 扫码实践
- [ItsStitchy/hys-very-cool-racing-game](https://github.com/ItsStitchy/hys-very-cool-racing-game) — 相对姿态归零校准（免依赖 iOS 屏幕方向锁）与轻量化房间机制
- [Chaudhary-Kaushal-195/remote-control](https://github.com/Chaudhary-Kaushal-195/remote-control) — Three.js + WebRTC DataChannel 低延迟手机方向盘
- [ArshPage/cnimun](https://github.com/ArshPage/cnimun) — 浏览器端扫码配对、看门狗防卡死、Wake Lock 与多端重连体验参考
