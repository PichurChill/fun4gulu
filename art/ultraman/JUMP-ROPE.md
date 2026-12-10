# 光之跳绳：Switch 原版对照与验收

入口：奥特曼格斗大厅 →「光之跳绳」，也可直接打开 `/ultraman/rope`。它使用独立场景，不修改格斗判定或战斗存档。

## 对照资料

- [任天堂日版官网](https://www.nintendo.com/jp/switch/ayv2a/index.html)：双手像握住绳柄一样转动；可以配合起跳，也可以仅屈膝或摆臂，默认每日 100 次、上限 3000、本地两人合作。
- 官网的[普通跳绳动态图](https://www.nintendo.com/jp/switch/ayv2a/assets/img/top/feature-block--img01.gif?imbypass=true)展示真实手部动作与角色响应的关系；[双摇动态图](https://www.nintendo.com/jp/switch/ayv2a/assets/img/top/feature-block--sub--img01.gif?imbypass=true)展示一次腾空期间绳子经过两次，而不是把计数乘二。
- [任天堂美版商店](https://www.nintendo.com/US/store/products/jump-rope-challenge-switch/)官图显示大计数位于角色上方，计时和切换退至边缘；两人共享同一舞台及目标。实际操作流程亦见 [GIGAZINE 实机记录](https://gigazine.net/gsc_news/en/20200617-nintendo-switch-jump-rope-challenge/)。
- [官方更新记录](https://en-americas-support.nintendo.com/app/answers/detail/a_id/49886/p/989/c/950)：1.1 加入双摇、更多服装与 6 张背景；1.2 增加百日训练回顾与新周期。[官方 FAQ](https://en-americas-support.nintendo.com/app/answers/detail/a_id/49745/p/988)说明双人是同机合作，不是在线房间。

## 验收条件

| 原版体验 | 光之跳绳应做到 |
| --- | --- |
| 手势是主操作 | 入口直接开启摄像头校准，不用先改输入设置，不提供按跳键刷次数。相机看不到动作或权限失败时可重试，不偷偷改为按钮。 |
| 按自己节奏摇绳 | 在腰侧实际转动手臂才计数；安静模式允许不离地。普通静止、走动、举手换人以及只跳不摇不能误计。 |
| 双摇 | 清楚观察到同一次腾空中的两圈才按一跳两分；一个动作从未被观察到时不伪造。 |
| 二人挑战 | 同一个屏幕和日目标，各计各的动作，身份按站位区分。 |
| 换造型、换场景 | 用本项目的奥特曼和原创场景；按本项目要求，双手举过头顶后换下一位，双人各换自己的，举着不循环切。 |
| 每日目标与复盘 | 默认 100、最高 3000；达标后可继续或结束。日记保存在本机浏览器，记录次数、用时和成绩；练满 100 天可回顾并开启新周期。 |
| Joy-Con | 在支持 WebHID 的桌面浏览器中读取 Switch 一代 Joy-Con 的实际 IMU，不用 Gamepad 按键模拟。网页摄像头与手柄不是同一传感器，iPhone 走摄像头。 |

### 本次实测

- 逐帧用本项目同一 MediaPipe Lite 模型解析两段公开录像，再按原视频节奏回放： [cottonbro 的正面示例](https://www.pexels.com/video/woman-doing-jump-rope-exercise-2785538/) 7 次全中、起跳前静止 0 次；[Tima 的健身房示例](https://www.pexels.com/video/a-woman-doing-jump-rope-5751971/) 11 次全中。后者降到 12.5 帧每秒时只识别 6 次，说明快速小幅度动作仍需要足够的跟踪帧率。
- 两段正面画面合成同框后再送进双人模型，两个站位分别记录 6 次和 13 次，未出现跨站位计数。浏览器用姿态帧回放验证手机尺寸计分、举手只换一次、关停摄像头后得分和逐日历史保留。
- 原生手柄输入回放、摄像头双摇、举手及百日周期有自动化测试；未用实体 Joy-Con 或 iPhone 真机做动作精度验收。原版的 Nintendo 角色和素材换成了同项目的奥特曼与原创场景，不等同原作设备行为。

### 第二轮实机对照

- [GIGAZINE 的 Switch 实机画面](https://gigazine.net/gsc_news/en/20200617-nintendo-switch-jump-rope-challenge/)：核对教学、单人 70/100 次、双人共用 107 次、达标菜单及换装画面。原作保持同场，换背景可带不同音效；达标先开花，然后居中提示继续或结束。光之跳绳默认按本地日期轮换七景，也能在场内换景或固定一个场景；达标提示不重启摄像头，按继续或继续做动作都可续跳。
- [任天堂的单摇与双摇动态演示](https://www.nintendo.com/jp/switch/ayv2a/index.html)：重新把单摇绳子越过脚底的时刻放在腾空最高点，双摇则放在同一次腾空的上升和下降阶段；两次均有足够离地间隙。
- [任天堂 FAQ](https://en-americas-support.nintendo.com/app/answers/detail/a_id/49745/p/988)：握住 Joy-Con 上下摆臂可不跳。网页手柄模式增加实测加速度相反的两段摆臂识别，单次冲击或横晃不计；这是本项目的实现，不代表任天堂内部算法，也还未用真手柄标定。
