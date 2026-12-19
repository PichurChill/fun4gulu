# 云朵小乐队 / Little Cloud Band

入口：首页第一张游戏卡片 →「云朵小乐队」，或 `/air-piano`。主要玩法文案为中文；首页卡片包含五种语言。保留 air-piano 路径，玩法已扩展为三乐器乐队。

## 玩法

- 面向 4–5 岁自由演奏，没有失败、评分、倒计时或必须跟上的节拍。五个大按钮有图形、名称和键位，不只靠颜色区分。
- **钢琴**：点击五个琴键，或食指抬到抬手线、向下越过轻点线。C–D–E–G–A 五声音阶。
- **吉他**：上下扫过六根琴弦，横向位置选音域；上扫/下扫具有不同琴弦顺序、速度和轻重。摄像头食指扫弦、触屏/鼠标拖动、五个大和弦按钮都能演奏。
- **架子鼓**：下点食指或点击五种鼓垫，分别发出大鼓、小鼓、踩镲、通鼓、拍手。
- **同屏双人**：太阳和月亮各选一种乐器。两人站在镜头左右两边，各举一只手；中间留空隙，最多识别两只手。竖屏演奏区上下排列，但摄像头仍按左右站位分配。无需摄像头也支持同屏多点触控、两套键盘：太阳 **A S D F G**，月亮 **J K L ; '**；吉他按住 Shift 为上扫。不是联网房间。
- 两人共享一条和声，每四次节拍推进 C6 / Am7 / Fadd9 / Gsus4(add9)。140ms 内同时输入可以各自发声，但和声只推进一次；中线不会分配给两人，保持手势/按住键不会连发，丢手后需重新起手。
- 音乐只由输入触发，不存在自动伴奏定时器。停下后声音自然衰减；停顿超过 2.4 秒重新从主和弦开始。可关闭伴奏或静音。
- 音色由本地 Web Audio 生成：柔和钢琴泛音、拨弦吉他、五种鼓的有限 PCM，不是上传音频/联网 AI/采样乐器。最多 32 个并发声部，主音量留余量并接压缩器。

## 摄像头与数据

复用仓库已有 `public/models/pose-landmarker/vision_bundle.mjs`、同目录 wasm 和 `public/models/hand-landmarker/hand-landmarker-v1.task`。无新增依赖，无 CDN 请求。只在大人明确开启后请求摄像头，`audio: false`；视频仅供本机 MediaPipe 推理，不录制、不上传。

网页需要浏览器认可的 HTTPS 或 localhost 才能调用摄像头。权限拒绝、没有摄像头或模型失败会明确显示原因，触屏/鼠标/键盘始终可用。关闭、取消初始化、页面隐藏、路由离开均释放媒体轨道、推理器、动画回调和音频资源。取消过程中晚到的模型也会关闭。

薄 loader 使用同源绝对 URL，避免 Vite dev 把 public `.mjs` 当源文件附加 `?import` 而拒绝加载。没有修改其它体感游戏的 loader。

官方 API 依据：[Google MediaPipe Hand Landmarker Web](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker?tab=Web)，`runningMode: VIDEO`、`detectForVideo(video, monotonicTimestamp)`；两只手，CPU 推理，约 22 FPS 上限，只处理新视频帧。

## 验证

从 `ui/` 运行：

```sh
corepack pnpm type-check
corepack pnpm build
node --experimental-transform-types --test tests/air-piano.test.ts tests/air-band-gesture.test.ts tests/air-band-audio.test.ts
```

21 个定向测试：8 项琴键/节奏/镜像；6 项扫弦、两人分区、中线、掉帧/换乐器重置；7 项实际生成 PCM 的音色区别、有限尾音、和弦内音、上下扫顺序、32 声部上限、停止重启、全部九种双人乐器组合混音余量。

浏览器 QA 包含真实首页入口、两套键盘同拍输出、同时多点触控、真实 Web Audio 节点、停奏无新增音符、真实页面上下扫弦、两只同侧手标签的合成关键点分配及中线静音；权限拒绝和取消/退出清理；真实 MediaPipe 本地资源在合成视频上初始化；桌面及 390px 竖屏/844px 横屏布局。合成输入验证不等于物理摄像头识别验收，未进行儿童实玩或真实 iPhone 测试。

全仓回归已知基线问题：`ultraman-rope-stage.test.mjs` 的真实模型靴底测试在 `stage.ts` 访问缺失骨骼的 `getWorldPosition` 失败；使用当前提交的 `git archive` 干净副本可复现，非本游戏改动。不修补无关代码。
