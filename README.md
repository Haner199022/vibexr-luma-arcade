# VITURE Luma Ultra × vibeXR — 3A 微缩工艺游戏矩阵

五款专为 **VITURE Luma Ultra（52° 对角 FOV · 1200p/120Hz · 1500 nits Sony Micro-OLED 加色透视 · 真 6DoF + 裸手手势追踪）** 打造的独立单入口 WebXR 垂直切片合集，基于 **vibeXR v0.9.27**（Three.js r186 + WebGL 2，零构建纯 ESM）。

- **在线总控试玩大厅（HTTPS WebXR 直连）**：`https://haner199022.github.io/vibexr-luma-arcade/`
- **光学透视模式（VITURE OST）**：任意游戏网址后加 `?display=ost` 即可切换纯黑加色透视预览（`RGB(0,0,0)` 在 Micro-OLED Birdbath 镜片上 100% 透明）

---

## 游戏矩阵总览

| 序号 | 作品名称 | 核心类型 | GLB 体积 | 峰值 Draw Calls / Tris | 自动化验收 | 独立入口 |
| :--- | :--- | :--- | ---: | ---: | :---: | :--- |
| **01** | **星仪密匣 · ASTROLABE ZERO** | 精密机械光学解谜盒 | 1.42 MB | `71` / `26,530` | Gate 1 + Gate 2 (`29/29`) | [`./astrolabe-zero-xr/`](./astrolabe-zero-xr/) |
| **02** | **PIGMENT. 琉璃弹珠 XR** | 3D 发光立体琉璃弹珠台 | 0.90 MB | `62` / `24,417` | Gate 1 + Gate 2 (`29/29`) | [`./pigment-pinball-xr/`](./pigment-pinball-xr/) |
| **03** | **光矢回响 · AEGIS PULSE** | 35° 纯正面子弹时间弹反 | 2.13 MB | `55` / `32,874` | Gate 1 + Gate 2 (`26/26`) | [`./aegis-pulse-xr/`](./aegis-pulse-xr/) |
| **04** | **重屏灯匣 · LUMINA SCREEN** | 东方立体书 × 光影折屏解谜 | 1.94 MB | `60` / `22,778` | Gate 1 + Gate 2 (`29/29`) | [`./lumina-screen-xr/`](./lumina-screen-xr/) |
| **00** | **云崖灯守 · LANTERN GUARD XR** | 宋代青绿仙崖立体塔防 | 3.29 MB | `67` / `38,268` | Gate 1 + Gate 2 (`28/28`) | [`./lantern-guard-xr/`](./lantern-guard-xr/) |

---

## 作品预览

### 01 · 星仪密匣 · ASTROLABE ZERO
眼前 0.58 m 单英雄级黄铜 × 玄铁 × 蓝宝石安提基特拉星象机关仪：三层咬合齿轮星环校准弹出隐藏抽屉暗匣、棱镜四折体积激光直击星核、最终唤醒全息金色星穹。
> 操控：点击 / 捏合星环与棱镜，或键盘 `1`/`2`/`3` 旋环、`Q`/`E` 调棱镜、`Space` 谐振星核。

![星仪密匣影棚特写](./astrolabe-zero-xr/test-artifacts/studio_hero.png)
![星仪密匣全息星穹](./astrolabe-zero-xr/test-artifacts/03_act3_unlocked.png)

### 02 · PIGMENT. 琉璃弹珠 XR
26.36° 黄金防卡球斜坡漏斗 + 8 子步确定性刚体弹珠物理。每次撞击莲花座水晶共振柱与宫商角徵羽五声编钟即在暗釉宣纸台面实时晕染发光水彩墨环，蓄满触发 **INK FEVER x8** 双球狂潮。
> 操控：点击台前左右 3D 发光翻板垫 / 拉杆，或键盘 `Space` 发球、`A`/`D`（`←`/`→`）翻板、`W` 轻推台身。

![PIGMENT. 琉璃弹珠 XR 影棚](./pigment-pinball-xr/test-artifacts/studio_hero.png)
![PIGMENT. 琉璃弹珠 XR INK FEVER](./pigment-pinball-xr/test-artifacts/03_multiball_or_closeup.png)

### 03 · 光矢回响 · AEGIS PULSE
专为 52° 窄视场设计的纯正面 35° 核心视锥子弹时间格挡弹反动作游戏。手/鼠标静止时时间放缓至 `0.22×`，挥动六角蜂窝能量盾迎击触发 60ms 顿帧与精准青金弹反，3 波递增直面 6 翼三护甲终焉炽天使 Boss。
> 操控：移动鼠标 / 裸手操控能量盾拦截来弹，满 3 次弹反按 `Space` 或点 HUD 释放 **AEGIS NOVA** 脉冲冲击波。

![光矢回响影棚合影](./aegis-pulse-xr/test-artifacts/studio_hero.png)
![光矢回响完美弹反](./aegis-pulse-xr/test-artifacts/02_parry_combat.png)

### 04 · 重屏灯匣 · LUMINA SCREEN
融合《影灯记》、巫鸿《重屏》与《阴翳礼赞》美学的宋代紫檀鎏金多宝灯匣。滑动与旋转三层镂空发光宣纸屏风贯通丁达尔金光，触发虹桥流水、飞檐古阁与青绿叠嶂逐层如立体书般平滑翻折展开。
> 操控：点击 / 拖拽屏风或右侧题签，或键盘 `1`/`2`/`3` 选屏、`A`/`D` 平移、`Q`/`E` 旋转对光。

![重屏灯匣影棚实拍](./lumina-screen-xr/test-artifacts/studio_hero.png)
![重屏灯匣终章全景](./lumina-screen-xr/test-artifacts/03_act3_panorama.png)

### 00 · 云崖灯守 · LANTERN GUARD XR
悬浮于眼前的宋代青绿仙崖立体盆景塔防：V3 手雕错缝石砖重炮台、八角箭塔、冰霜莲塔与可捏取投放的孔明灯星火弹幕。
> 操控：点击石坛布塔，键盘 `1`/`2`/`3` 切塔、`Space` 开启波次、`F` 倍速切换、拖拽孔明灯释放大招。

![云崖灯守 V3 重炮台影棚](./lantern-guard-xr/test-artifacts/cannon_v3_studio_render.png)
![云崖灯守实机特写](./lantern-guard-xr/test-artifacts/05_closeup_hero_towers.png)

---

## 技术架构与硬件适配工艺

- **零改官方框架**：五款作品全部完整保留 vibeXR v0.9.27 `<script type="module">` 内核（SHA-256 逐字节校验零修改）。
- **Blender 5.2.0 LTS Cycles METAL 烘焙管线**：金属与石/木分材质槽精雕烘焙（烘焙源 `Metallic=0.0` 完整保留 Albedo + Pointiness 边缘磨损 + 场景 AO，导出 glTF 恢复真实 `Metallic=0.82–0.88` + Tangent Normal Map）。
- **VITURE Luma Ultra OST 加色光学优化**：无死黑结构阴影、0 实时 ShadowMap、Procedural Studio PMREM + `ACESFilmicToneMapping` + 单 Pass `onBeforeCompile` OST Fresnel 轮廓微光。
- **纯 Web Audio API 实时音频**：零外部音频文件依赖，支持空间音效与主题算法配乐。

## 本地运行

```bash
python3 -m http.server 8080 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8080/
```
