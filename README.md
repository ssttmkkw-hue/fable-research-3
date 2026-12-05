# 星陨战记 Starfall Survivors — Fable 精品化升级版

手机网页上的俯视角割草动作游戏：双摇杆走位与瞄准、主动技能、闪避，对抗有预警、有弱点、可反制的 Boss。纯原生 JavaScript + WebGL2，无构建步骤，无运行时 AI，美术和音效全部由代码程序化生成。

- 基线：[`ssttmkkw-hue/ForClaudeGame`](https://github.com/ssttmkkw-hue/ForClaudeGame) @ `5e9254f14b84597006b3f203f1aa4e617ca16065`，原版快照在 `baseline/`
- 原仓库与原线上部署没有被改动；本版本**没有公开部署**
- 进度与恢复说明见 [`PROGRESS.md`](PROGRESS.md)

## 运行

```bash
python3 -m http.server 8000
```

- 升级版：`http://localhost:8000/`
- 原版对照：`http://localhost:8000/baseline/`
- 渲染原型 A：`http://localhost:8000/prototypes/a-canvas-light/`

需要支持 WebGL2 的浏览器。

## 操作速查

| | 手机 | PC |
|---|---|---|
| 移动 | 左半屏摇杆 | WASD |
| 瞄准 / 普攻 | 右半屏摇杆 | 鼠标 / 左键 |
| 技能 1、2 | 按住按钮拖动瞄准，松手释放 | 右键或 Q、E |
| 终结技 | 能量满后同上 | R |
| 闪避 | 闪避键 | 空格 / Shift |
| 取消技能 | 拖到「取消」区松手 | X |

完整说明见 [`docs/DESIGN.md`](docs/DESIGN.md)。

## 相比原版改了什么

| | 原版 | 升级版 |
|---|---|---|
| 画面 | Canvas2D 矢量 + emoji，无光照 | WebGL2 像素风，法线光照、动态点光源、泛光，统一调色板 |
| 瞄准 | 全自动索敌 | 手动瞄准（右摇杆 / 鼠标），普攻可辅助，技能必须手动 |
| 主动操作 | 冲刺 + 全屏自动必杀 | 普攻 + 2 个可配置技能（5 选 2）+ 能量终结技 + 闪避（含完美闪避） |
| Boss | 14 个共用 6 种通用招式 | 翡翠草原 3 个机制各不相同的 Boss：重甲兽、雷霆机关、古树守卫 |
| 被动武器 | 单独就能打通 | 伤害 ×0.55，定位为清杂和补伤害 |
| 设置 | — | 画质三档 + 自动、震屏强度、闪光、命中停顿、自动开火 |

## 交付物

| 内容 | 位置 |
|---|---|
| 可运行页面 | 仓库根目录 `index.html` |
| 基线审计与问题清单 | [`docs/AUDIT.md`](docs/AUDIT.md) |
| 操作、技能、Boss 设计，关卡节奏，存档 | [`docs/DESIGN.md`](docs/DESIGN.md) |
| 平衡测试（AFK / 只走位 / 主动 / 熟练 × 三种配置） | [`docs/BALANCE.md`](docs/BALANCE.md) |
| 渲染原型对比与性能数据 | [`docs/PROTOTYPES.md`](docs/PROTOTYPES.md) |
| 迭代记录 | [`docs/ITERATIONS.md`](docs/ITERATIONS.md) |
| 已知问题、未验证项、下一步 | [`docs/KNOWN_ISSUES.md`](docs/KNOWN_ISSUES.md) |
| 前后对比截图 | `docs/baseline/`（原版）、`docs/shots/`（升级版） |
| 战斗录像 | `docs/media/boss-beast-melee.mp4`（36 秒，脚本机器人操作的重甲兽战） |
| 输入测试截图 | `docs/input-test/` |

## 测试工具

都需要先在仓库根目录启动 `python3 -m http.server 8765 --bind 127.0.0.1`，并且本机装有 Playwright + Chromium。

```bash
node tools/sim.js skilled meadow kane out 11 1280x720
```

```bash
node tools/input-test.js
```

```bash
node tools/perf.js http://127.0.0.1:8765/index.html meadow aileen 60 1280x720
```

- `tools/sim.js`：固定随机种子的脚本机器人快进试玩，策略 `afk | kite | active | skilled`，环境变量 `BUILD=melee|ranged|control`、`SHOTS=120,300`、`BOSS=b_beast@3` 等
- `tools/input-test.js`：用真实键鼠事件和多点触控事件验证操作链路
- `tools/perf.js`：绘制耗时测量
- `tools/baseline-sim.js`：对原版做同样的自动试玩

## 重要的诚实说明

- 所有测试都在**云端无头 Chromium + 软件渲染**里完成，**没有做真机测试**，微信内置浏览器、真实 GPU 帧率、音频解锁都未验证
- 平衡数据来自脚本机器人，不能代替真人试玩
- 只有翡翠草原按新设计重做；其余六关可玩，但 Boss 仍是原版逻辑

## 目录

```
index.html, css/, js/     升级版
  js/gl.js                WebGL2 渲染器
  js/pix.js, art.js       程序化像素美术
  js/terrain.js           地形
  js/combat.js            普攻、技能、闪避、预警、打击感
  js/boss.js              三个 Boss
  js/input.js             双摇杆 / 键鼠 / 技能拖拽
baseline/                 原版快照（未改动）
prototypes/               渲染原型 A
tools/                    自动试玩、输入测试、性能测量
docs/                     文档、截图、录像
```
