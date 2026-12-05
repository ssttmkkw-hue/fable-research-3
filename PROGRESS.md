# PROGRESS — 星陨战记 精品化升级（Fable 研究 3）

> 云端任务中断后从这里恢复。每完成一个阶段更新本文件并提交。

## 基线

- 原版仓库：`ssttmkkw-hue/ForClaudeGame`，基线提交 `5e9254f14b84597006b3f203f1aa4e617ca16065`
- `baseline/`：原版只读快照（不要改）；仓库根目录：升级版
- 原版仓库与线上部署未被触碰；本仓库没有公开部署
- 工作分支：`claude/keen-clarke-x1pe21`

## 启动

```bash
python3 -m http.server 8000
```

- 升级版：`http://localhost:8000/`　原版对照：`http://localhost:8000/baseline/`　渲染原型 A：`http://localhost:8000/prototypes/a-canvas-light/`
- 测试工具默认访问 `http://127.0.0.1:8765/`，跑工具前改用 `python3 -m http.server 8765 --bind 127.0.0.1`
- 自动试玩：`BUILD=melee node tools/sim.js skilled meadow kane out 11 1280x720`
- 真实输入测试：`node tools/input-test.js docs/input-test`
- 性能测量：`node tools/perf.js http://127.0.0.1:8765/index.html meadow aileen 60 1280x720`

## 已完成

- [x] 阶段 0：导入基线、原版自动试玩数据与截图 → `docs/baseline/`、`docs/AUDIT.md`
- [x] 渲染方案原型对比（A：Canvas2D + 光照贴图；B：WebGL2 像素风，已采用）→ `docs/PROTOTYPES.md`
- [x] P0 画面：WebGL2 低分辨率像素管线、法线光照、泛光、程序化像素美术、HUD 重做、震屏/闪光/命中停顿/画质选项
- [x] P0 操作：双摇杆 + 键鼠瞄准、普攻、5 选 2 主动技能、能量终结技、闪避与完美闪避、输入缓冲、范围预览、取消
- [x] P0 Boss：重甲兽、雷霆机关、古树守卫 → `docs/DESIGN.md`
- [x] P1 关卡节奏：翡翠草原完整流程，通关用时约 7:50–8:30
- [x] P1 平衡：三种配置 × 四种操作水平 × 两个种子共 24 局 → `docs/BALANCE.md`、`docs/balance/*.json`
- [x] 存档：新存档键，只读导入原版存档
- [x] 四轮画面迭代 + 三轮玩法迭代 → `docs/ITERATIONS.md`
- [x] 截图、36 秒战斗录像、输入测试 → `docs/shots/`、`docs/media/`、`docs/input-test/`
- [x] 性能数据（仅软件渲染）→ `docs/PROTOTYPES.md` 第 2 节
- [x] 已知问题与下一步 → `docs/KNOWN_ISSUES.md`

## 下一步（按优先级）

1. 真机测试（低端安卓、iPhone、微信内置浏览器），校准自动画质阈值
2. 调平翡翠草原 6:05 前后的难度尖峰
3. 真人试玩，验证技能拖拽瞄准与右摇杆的手感
4. 其余六关的 Boss 按新设计重做并重新校准数值
5. 局外 UI 的 emoji 换成像素图标
6. P2（灵魂收集、装备、技能分支、探索）尚未开始

## 阻塞 / 未验证

- 云端只有无头 Chromium + SwiftShader 软件渲染：真机、微信内置浏览器、真实 GPU 帧率、音频解锁全部**未验证**
- 平衡数据来自脚本机器人，不代替真人试玩
- 没有外部依赖阻塞；没有购买任何素材或服务
