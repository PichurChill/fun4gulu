# 光之跳绳：玩法参考与计数口径

入口：奥特曼格斗大厅 →「光之跳绳」，也可直接打开 `/ultraman/rope`。它使用独立场景，不改格斗判定或战斗存档。

## 来自原版的规则

- [任天堂日版官网](https://www.nintendo.com/jp/switch/ayv2a/index.html)：按自己的节奏跳，每日默认目标 100 次，可自定到 3000 次；记录每天的跳数；支持同屏双人合作；还能选择角色造型，并以屈膝等低冲击动作训练。
- [任天堂美版商店](https://www.nintendo.com/US/store/products/jump-rope-challenge-switch/)与[官方更新记录](https://en-americas-support.nintendo.com/app/answers/detail/a_id/49886/p/989/c/950)：原版有多种背景，1.1 加入双摇；1.2 新增百日回顾和新周期。
- [任天堂官方 FAQ](https://en-americas-support.nintendo.com/app/answers/detail/a_id/49745/p/988)：原版双人是本地合作、每人一个 Joy-Con，不是在线房间。

官图对照：[100 次达标画面](https://assets.nintendo.com/image/upload/w_960/store/software/switch/70010000032653/68d44fc4d39e2f1efd45678d8e5b2c4341dd4e81d49f1b5fec6e4cb8b862c238)和[双人画面](https://assets.nintendo.com/image/upload/w_960/store/software/switch/70010000032653/f7873317e71d4e448e5359ff836d849059a8448791e9dc26e00bb2d69355ab0b)均将总次数放在人物上方，计时和模式切换退到边缘；双人共享总数，不把舞台割成两屏。

## 本项目的取舍

- 使用仓库已有奥特曼模型与原创训练场，不引入任天堂的角色、背景、图标或音频。
- 日目标衡量跳数；积分衡量过绳次数。一次普通跳是一次跳数、一分，一次双摇仍只完成一次日目标计数，但获得两分。双人分别计数、共同推进目标；每日记录按本机日期保存在当前浏览器。
- 网页体感使用摄像头，不读取 Joy-Con 的陀螺仪。触屏和键盘可以不授权摄像头直接玩；同屏双人各有输入，不依赖在线服务。
- 双摇是可选玩法，不把身体摄像头误称为绳速传感器；体感识别的是双脚离地或落地屈膝，不判定手腕是否转了两圈。百日换周期和在线联机不在本模式范围内。

## 验证

- 通过生产构建、计分和存档测试、摄像头体感与释放测试、实际模型接地和双摇过脚测试。
- 本机 Chromium 从格斗大厅进入，单人／双人独立记数、换角色和背景、刷新保留每日记录；390×844 视口模拟双指触控。未测手机真机和真人摄像头识别精度。
