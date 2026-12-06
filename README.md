# VITURE Luma Ultra × vibeXR — 3A 微缩工艺游戏矩阵（八部曲）

八款专为 **VITURE Luma Ultra（52° 对角 FOV · 1200p/120Hz · 1500 nits Sony Micro-OLED 加色透视 · 真 6DoF + 裸手手势追踪）** 打造的独立单入口 WebXR 垂直切片合集，基于 **vibeXR v0.9.27**（Three.js r186 + WebGL 2，零构建纯 ESM）。

- **在线八合一总控试玩大厅（HTTPS WebXR 直连）**：`https://haner199022.github.io/vibexr-luma-arcade/`
- **光学透视模式（VITURE OST）**：任意游戏网址后加 `?display=ost` 即可切换纯黑加色透视预览（`RGB(0,0,0)` 在 Micro-OLED Birdbath 镜片上 100% 透明）

---

## 游戏矩阵总览（Season 2 第一梯队 + Season 1 五部曲）

| 批次 | 作品名称 | 核心类型 | GLB 体积 | 峰值 Draw Calls / Tris | 自动化验收 | 独立入口 |
| :--- | :--- | :--- | ---: | ---: | :---: | :--- |
| **S2·01** | **金缮棋阵 · KINTSUGI TACTICS** | 微缩立体战术战棋（推挤连锁） | 1.67 MB | `73` / `46,942` | Gate 1 + Gate 2 (`32/32`) | [`./kintsugi-tactics-xr/`](./kintsugi-tactics-xr/) |
| **S2·02** | **金秤密牌 V2 · GILDED SCALES** | 炼金小丑牌 × 发条面具 × 物理天平（Rule 66a 旗舰） | 2.54 MB (15件) | `76` / `24,944` | Gate 1 + Gate 2 (`32/32`) | [`./gilded-scales-xr/`](./gilded-scales-xr/) |
| **S2·03** | **深渊潜航 · ABYSSAL HELM** | 全通透钛合金深海科研驾驶舱 | 2.12 MB | `69` / `45,026` | Gate 1 + Gate 2 (`29/29`) | [`./abyssal-helm-xr/`](./abyssal-helm-xr/) |
| **S1·01** | **星仪密匣 · ASTROLABE ZERO** | 精密机械光学解谜盒 | 1.42 MB | `71` / `26,530` | Gate 1 + Gate 2 (`29/29`) | [`./astrolabe-zero-xr/`](./astrolabe-zero-xr/) |
| **S1·02** | **PIGMENT. 琉璃弹珠 XR** | 3D 发光立体琉璃弹珠台 | 0.90 MB | `62` / `24,417` | Gate 1 + Gate 2 (`29/29`) | [`./pigment-pinball-xr/`](./pigment-pinball-xr/) |
| **S1·03** | **光矢回响 · AEGIS PULSE** | 35° 纯正面子弹时间弹反 | 2.13 MB | `55` / `32,874` | Gate 1 + Gate 2 (`26/26`) | [`./aegis-pulse-xr/`](./aegis-pulse-xr/) |
| **S1·04** | **重屏灯匣 · LUMINA SCREEN** | 东方立体书 × 光影折屏解谜 | 1.94 MB | `60` / `22,778` | Gate 1 + Gate 2 (`29/29`) | [`./lumina-screen-xr/`](./lumina-screen-xr/) |
| **S1·00** | **云崖灯守 · LANTERN GUARD XR** | 宋代青绿仙崖立体塔防 | 3.29 MB | `67` / `38,268` | Gate 1 + Gate 2 (`28/28`) | [`./lantern-guard-xr/`](./lantern-guard-xr/) |

---

## Season 2 新作预览

### S2·01 · 金缮棋阵 · KINTSUGI TACTICS
24K 白瓷金缮战棋雕像 × 漆黑玄武岩熔裂沙盘。敌方 3D 红光抛物线意图 100% 透明，走位施放重盾冲拳、光矢贯穿与四邻震荡，将敌方推入熔岩秒杀或撞歪瞄准线使其打空/误伤友军。
![金缮棋阵影棚特写](./kintsugi-tactics-xr/test-artifacts/studio_hero.png)
![金缮棋阵击退改向](./kintsugi-tactics-xr/test-artifacts/03_combat_impact.png)

### S2·02 · 金秤密牌 V2 旗舰版 · GILDED SCALES（Alchemical Balatro）
Rule 66a 旗舰最高规格迭代版：悬空发条占星面具双红宝石眼球实时追踪手势与视线；7 张 6DoF 真视差全息烫金卡（支持鎏金/血晶/脆璃镀膜）凑 4 元素炼金阵式，桌沿 4 座独立 Cycles 精雕 3D 圣物雕像连环爆倍率；幽火铜盆烧牌、猩红血珀加码豪赌、敲响黄铜铃轰出 5,000+ 连击压碎黑曜大秤砣，闯关玄铁锁链 Boss 与无尽升天！
![金秤密牌 V2 影棚特写](./gilded-scales-xr/test-artifacts/studio_hero.png)
![金秤密牌 V2 面具与 6 尊圣物](./gilded-scales-xr/test-artifacts/studio_relics.png)
![金秤密牌 V2 镇秤破标与炼金工坊](./gilded-scales-xr/test-artifacts/03_scales_tipped_workshop.png)

### S2·03 · 深渊潜航 · ABYSSAL HELM
>82% 全通透拉丝钛合金球形深海驾驶舱，实体操控油门拉杆、双环陀螺声呐球与扫描柄。释放 3D 球面声呐脉冲照亮热泉峡谷，采集 0-骨骼柔美游动的深海幽光巨鲲、星脉水母与深渊鳐。
![深渊潜航声呐脉冲](./abyssal-helm-xr/test-artifacts/02_sonar_pulse.png)
![深渊潜航巨鲲扫描](./abyssal-helm-xr/test-artifacts/03_whale_scanning.png)

---

## Season 1 五部曲预览

| 星仪密匣 | PIGMENT. 琉璃弹珠 XR | 光矢回响 | 重屏灯匣 | 云崖灯守 |
| :---: | :---: | :---: | :---: | :---: |
| ![astrolabe](./astrolabe-zero-xr/test-artifacts/03_act3_unlocked.png) | ![pinball](./pigment-pinball-xr/test-artifacts/03_multiball_or_closeup.png) | ![aegis](./aegis-pulse-xr/test-artifacts/02_parry_combat.png) | ![lumina](./lumina-screen-xr/test-artifacts/studio_hero.png) | ![lantern](./lantern-guard-xr/test-artifacts/05_closeup_hero_towers.png) |

---

## 本地运行与同步

```bash
./sync_games.sh
python3 -m http.server 8080 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8080/
```
