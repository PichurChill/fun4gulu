# 3D 模型资源来源说明

本目录内所有 3D 模型仅用于个人非商业学习与家庭娱乐体验。

- **迪迦、赛罗、戴拿、泽塔、盖亚奥特曼（`tiga.glb`、`zero.glb`、`dyna.glb`、`zeta.glb`、`gaia.glb`）**：均基于 MMD 创作者 鏑木リンドウ 公开分享的非商用模型系列（*リンドウ式ウルトラマンティガ Ver3.1*、*リンドウ式ゼロ 2.0*、*リンドウ式ダイナ Ver2.1*、*リンドウ式ゼットオリジナル*、*リンドウ式ガイア V2*），经 Blender 统一标准化骨骼映射至 `ultraBones`（51 根骨骼含双锁骨、双脚尖与 30 根 3 节指骨）、保留原模锐边法线并校色重制全通道 PBR 材质及独立发光复眼/彩色计时器后导出为网页 GLB 资源。
- **布莱泽、罗索、布鲁奥特曼（`blazar.glb`、`rosso.glb`、`blu.glb`）**：基于 MMD 创作者 れもんしばい 公开分享的非商用模型系列（*れもんしばい式ウルトラマンブレーザー 2.0*、*れもんしばい式ウルトラマンロッソ＆ブル 1.7*），经 Blender 无头转换脚本统一映射至 51 根 `ultraBones` 标准骨架并重制 PBR 材质与独立发光复眼/彩色计时器后导出为网页 GLB 资源。
- **经典怪兽 (`baltan.glb`, `ganq.glb`, `zetton.glb`, `gomora-mecha.glb`, `gatanothor.glb`)**：源自公开社区非商用粉丝 MMD / Sketchfab 模型转换产物（源自 `adoin/IAmUltraman` 开源仓库）。
- **城市建筑 (`city/*.glb`, `city/Textures/colormap.png`)**：Kenney City Kit Commercial（CC0 公共领域许可，见 `city/License.txt`）。

## 第三人称格斗扩展角色

本批素材来自本地「奥特曼与怪兽高清大合集」。BowlRoll 的 26 套战士包与 12 套怪兽包提供了 34 名可操作角色和 15 个对手，DeviantArt 的 13 套 FBX 模型用于对手。麦克斯、赛迦各有两套独立模型。具体源文件与游戏 ID 的对应关系见 `art/ultraman/convert_collection.py`。

昭和系列来自本地合集第 05 目录的 11 个れもんしばい式模型包，包含佐菲、赛文、杰克、艾斯、泰罗、奥特之父、奥特之母、雷欧、阿斯特拉、奥特之王、爱迪、尤莉安、乔尼亚斯，以及超兽贝劳克恩和多拉格利。战斗使用无披风版奥特之王。雷欧的脸部材质使用同包的「顔・腹部.jpg」。

## 战场摄影资源

战场使用 Poly Haven 的 CC0 实景全景与地表扫描素材，已转换为随游戏分发的 WebP。

- 海港采用 [Small Harbor 01](https://polyhaven.com/a/small_harbor_01)。
- 都市采用 [Dresden Square](https://polyhaven.com/a/dresden_square)。
- 山区采用 [Alps Field](https://polyhaven.com/a/alps_field)。
- 火山口的远景取自 [Quarry 01](https://polyhaven.com/a/quarry_01)，岩壁使用 [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02) 的颜色与法线纹理。地形、熔流与光照由游戏绘制。
- 码头的近景铺装采用 [Asphalt 04](https://polyhaven.com/a/asphalt_04)。
