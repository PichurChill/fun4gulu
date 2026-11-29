"""
昭和奥特曼 / 迪迦・戴拿微缩实拍风格 12 套高精度 PBR 场景资产 Blender 5.2 无头生产脚本

核心美学定位（圆谷 1/25 特摄微缩摄影棚质感）：
- 淘汰暗夜赛博霓虹盒与体素积木车，全面转向 1970s~1990s 东京写实钢筋混凝土都市美学
- 内置 512x512 程序化旧化 PBR 贴图：浅暖风化混凝土（含板缝与雨渍垂流）、昭和淡砖/米白瓷砖、
  黄昏蓝灰反光办公窗幕（映天光与百叶窗，微弱克制室内暮灯）、复古低饱和印刷看板与高速绿白路牌、
  波纹旧化集装箱与玄武岩裂纹法线
- 都市 8 套精雕资产（含新增圆谷灵魂地标：高压输电铁塔）+ 海港龙门吊/集装箱 + 山谷 TPC 雷达前哨 + 火山玄武岩柱

坐标契约：
- 1 unit = 1m，底面严格接地 Blender Z = 0（Three.js Y = 0），水平居中 (0, 0)
- 正面朝向 Blender -Y（Three.js +Z）
"""

import math
import os
import random
import tempfile
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "ui", "public", "models", "ultraman", "city_hq")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def save_pack_tex(name: str, rgba: np.ndarray, tmp_dir: str, colorspace: str = "sRGB"):
    h, w, _ = rgba.shape
    tmp = bpy.data.images.new(f"_tmp_{name}", width=w, height=h, alpha=True)
    tmp.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    p = os.path.join(tmp_dir, f"{name}.png")
    tmp.filepath_raw = p
    tmp.file_format = "PNG"
    tmp.save()
    bpy.data.images.remove(tmp)
    img = bpy.data.images.load(p, check_existing=False)
    img.name = name
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    img.pack()
    return img


def height_to_normal(hmap: np.ndarray, strength: float = 2.0) -> np.ndarray:
    gx = np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)
    gy = np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(hmap, dtype=np.float32)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    h, w = hmap.shape
    out = np.ones((h, w, 4), dtype=np.float32)
    out[:, :, 0] = nx * inv * 0.5 + 0.5
    out[:, :, 1] = ny * inv * 0.5 + 0.5
    out[:, :, 2] = nz * inv * 0.5 + 0.5
    return out


def value_noise_2d(h: int, w: int, scale_y: int, scale_x: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((scale_y, scale_x), dtype=np.float32)
    ys = np.linspace(0, scale_y, h, endpoint=False)
    xs = np.linspace(0, scale_x, w, endpoint=False)
    y0 = np.floor(ys).astype(int) % scale_y
    x0 = np.floor(xs).astype(int) % scale_x
    y1 = (y0 + 1) % scale_y
    x1 = (x0 + 1) % scale_x
    fy = (ys - np.floor(ys))[:, None]
    fx = (xs - np.floor(xs))[None, :]
    fy = fy * fy * (3.0 - 2.0 * fy)
    fx = fx * fx * (3.0 - 2.0 * fx)
    v00 = grid[y0[:, None], x0[None, :]]
    v10 = grid[y0[:, None], x1[None, :]]
    v01 = grid[y1[:, None], x0[None, :]]
    v11 = grid[y1[:, None], x1[None, :]]
    return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy


def fbm_2d(h: int, w: int, base: int, seed: int) -> np.ndarray:
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    freq = base
    for k in range(4):
        acc += amp * value_noise_2d(h, w, freq, freq, seed + k * 37)
        freq = min(h // 2, freq * 2)
        amp *= 0.5
    return acc


def build_tex_bank(tmp_dir: str):
    """生成并打包 90 年代昭和/迪迦特摄微缩实拍级 PBR 贴图库"""
    bank = {}
    S = 512
    yy, xx = np.mgrid[0:S, 0:S]

    # 1. 东京风化预制混凝土外墙（浅暖灰基底 + 模板分缝 + 纵向雨水垂流旧化污渍 + 凹凸法线）
    n_macro = fbm_2d(S, S, 6, 11)
    n_micro = fbm_2d(S, S, 32, 23)
    grime = fbm_2d(S, S, 4, 71)
    # 垂流雨渍：在水平方向高频、竖直方向低频拉伸
    rain_streaks = value_noise_2d(S, S, 6, 64, 91) * value_noise_2d(S, S, 12, 32, 92)
    seam_h = ((yy % 64) < 3).astype(np.float32)
    seam_v = ((xx % 128) < 3).astype(np.float32)
    seams = np.maximum(seam_h, seam_v)
    tie_holes = (((yy % 64) == 32) & ((xx % 64) == 32)).astype(np.float32)

    height_c = np.clip(
        0.65 + (n_macro - 0.5) * 0.22 + (n_micro - 0.5) * 0.16 - seams * 0.34 - tie_holes * 0.4,
        0.0,
        1.0,
    )
    albedo_c = np.ones((S, S, 4), dtype=np.float32)
    # 浅暖灰混凝土明度落在 0.44~0.66，夕阳斜射下呈暖米灰、阴影面呈蓝灰，绝不死黑
    base_v = np.clip(
        0.54 + (n_macro - 0.5) * 0.14 + (n_micro - 0.5) * 0.08 - grime * 0.11 - rain_streaks * 0.14 - seams * 0.12,
        0.24,
        0.74,
    )
    albedo_c[:, :, 0] = base_v * 1.03
    albedo_c[:, :, 1] = base_v * 0.99
    albedo_c[:, :, 2] = base_v * 0.94
    bank["concrete_col"] = save_pack_tex("ShowaConcreteCol", albedo_c, tmp_dir, "sRGB")
    bank["concrete_nrm"] = save_pack_tex("ShowaConcreteNrm", height_to_normal(height_c[::2, ::2], 2.2), tmp_dir, "Non-Color")

    # 2. 昭和商业楼瓷砖外墙（暖米赭色细砖块 + 水平灰缝 + 岁月退色旧化）
    tile_h = ((yy % 16) < 2).astype(np.float32)
    row_id = (yy // 16) % 2
    tile_v = (((xx + row_id * 16) % 32) < 2).astype(np.float32)
    mortar = np.maximum(tile_h, tile_v)
    tile_var = value_noise_2d(S, S, 32, 16, 155)
    tile_col = np.ones((S, S, 4), dtype=np.float32)
    tv = np.clip(0.56 + (tile_var - 0.5) * 0.14 + (n_macro - 0.5) * 0.10 - rain_streaks * 0.14, 0.28, 0.76)
    tile_col[:, :, 0] = np.where(mortar > 0.5, 0.40, tv * 1.12)
    tile_col[:, :, 1] = np.where(mortar > 0.5, 0.38, tv * 0.95)
    tile_col[:, :, 2] = np.where(mortar > 0.5, 0.35, tv * 0.80)
    tile_hmap = np.clip(0.72 - mortar * 0.42 + (n_micro - 0.5) * 0.12, 0.0, 1.0)
    bank["tile_col"] = save_pack_tex("ShowaTileCol", tile_col, tmp_dir, "sRGB")
    bank["tile_nrm"] = save_pack_tex("ShowaTileNrm", height_to_normal(tile_hmap[::2, ::2], 2.4), tmp_dir, "Non-Color")

    # 3. 90年代日系写字楼反光窗幕（黄昏天光反射蓝灰玻璃 + 百叶窗帘变化 + 极克制室内暮灯）
    W, H = 512, 512
    win_col = np.zeros((H, W, 4), dtype=np.float32)
    win_em = np.zeros((H, W, 4), dtype=np.float32)
    win_h = np.ones((H, W), dtype=np.float32) * 0.85
    # 浅灰铝/混凝土窗间框底色
    win_col[:, :, 0] = 0.42
    win_col[:, :, 1] = 0.43
    win_col[:, :, 2] = 0.45
    win_col[:, :, 3] = 1.0
    win_em[:, :, 3] = 1.0

    rng = np.random.default_rng(1996)  # 迪迦开播年份
    cols, rows = 8, 12
    cw, ch = W // cols, H // rows
    for r in range(rows):
        floor_lit_prob = 0.24 if rng.random() < 0.65 else 0.08
        for c in range(cols):
            x0, x1 = c * cw + 6, (c + 1) * cw - 6
            y0, y1 = r * ch + 9, (r + 1) * ch - 7
            win_h[y0:y1, x0:x1] = 0.22
            # 窗玻璃上部反射钴蓝高空，下部反射黄昏暖霞灰
            vlin = np.linspace(0.0, 1.0, y1 - y0)[:, None]
            tint_shift = rng.uniform(-0.03, 0.04)
            sky_r = (0.16 + 0.16 * (1.0 - vlin)) + tint_shift
            sky_g = (0.22 + 0.11 * (1.0 - vlin)) + tint_shift * 0.7
            sky_b = (0.31 + 0.04 * (1.0 - vlin)) + tint_shift * 0.5
            win_col[y0:y1, x0:x1, 0] = np.clip(sky_r, 0.08, 0.46)
            win_col[y0:y1, x0:x1, 1] = np.clip(sky_g, 0.10, 0.44)
            win_col[y0:y1, x0:x1, 2] = np.clip(sky_b, 0.14, 0.48)

            # 约 35% 窗户拉下半截淡米色百叶窗（极富日系写字楼真实细节）
            if rng.random() < 0.36:
                blind_h = int((y1 - y0) * rng.uniform(0.28, 0.62))
                by0 = y1 - blind_h
                stripe = (np.arange(blind_h) % 3 == 0).astype(np.float32)[:, None] * 0.05
                win_col[by0:y1, x0:x1, 0] = 0.46 - stripe
                win_col[by0:y1, x0:x1, 1] = 0.44 - stripe
                win_col[by0:y1, x0:x1, 2] = 0.40 - stripe

            # 仅约 15~22% 房间亮起克制暮色灯光，绝不变成夜场黄像素块
            if rng.random() < floor_lit_prob:
                warm = rng.random() < 0.55
                bright = rng.uniform(0.32, 0.62)
                vgrad = np.linspace(0.35, 1.0, y1 - y0)[:, None]
                rgb = (0.98, 0.78, 0.46) if warm else (0.76, 0.88, 0.96)
                for ch_i in range(3):
                    win_em[y0:y1, x0:x1, ch_i] = bright * vgrad * rgb[ch_i]
                    win_col[y0:y1, x0:x1, ch_i] = np.clip(
                        win_col[y0:y1, x0:x1, ch_i] * 0.55 + bright * vgrad * rgb[ch_i] * 0.45,
                        0.0,
                        0.92,
                    )
            # 窗框中间细铝竖挺
            midx = (x0 + x1) // 2
            win_col[y0:y1, midx - 1 : midx + 1, 0:3] = 0.30
            win_em[y0:y1, midx - 1 : midx + 1, 0:3] = 0.0
            win_h[y0:y1, midx - 1 : midx + 1] = 0.65

    bank["facade_col"] = save_pack_tex("ShowaFacadeCol", win_col, tmp_dir, "sRGB")
    bank["facade_em"] = save_pack_tex("ShowaFacadeEm", win_em[::2, ::2], tmp_dir, "sRGB")
    bank["facade_nrm"] = save_pack_tex("ShowaFacadeNrm", height_to_normal(win_h[::2, ::2], 2.0), tmp_dir, "Non-Color")

    # 4. 昭和复古金属印刷招牌 & 日本高速绿底白边指路牌（低饱和胶片旧化，非霓虹发光）
    def make_retro_sign(name, bg_rgb, fg_rgb, accent_rgb, seed, vertical=True):
        sw, sh = (128, 256) if vertical else (256, 128)
        img = np.ones((sh, sw, 4), dtype=np.float32)
        n_wear = fbm_2d(sh, sw, 8, seed)
        for ch_i in range(3):
            img[:, :, ch_i] = np.clip(bg_rgb[ch_i] + (n_wear - 0.5) * 0.08, 0.05, 0.92)
        # 白色/浅米内嵌描边框
        b = 6
        img[b : b + 4, b:-b, 0:3] = fg_rgb
        img[-b - 4 : -b, b:-b, 0:3] = fg_rgb
        img[b:-b, b : b + 4, 0:3] = fg_rgb
        img[b:-b, -b - 4 : -b, 0:3] = fg_rgb

        r2 = np.random.default_rng(seed)
        if vertical:
            # 顶部圆标/徽章色块
            cy, cx = 36, sw // 2
            yy_s, xx_s = np.mgrid[0:sh, 0:sw]
            circle = ((yy_s - cy) ** 2 + (xx_s - cx) ** 2) < 18**2
            img[circle, 0:3] = accent_rgb
            y = 66
            while y < sh - 26:
                bh = int(r2.integers(24, 34))
                if y + bh > sh - 16:
                    break
                # 模拟粗体日文/汉字竖排印刷字形块
                for _ in range(3):
                    rx0 = int(r2.integers(24, sw - 52))
                    rw = int(r2.integers(20, sw - rx0 - 20))
                    ry0 = int(r2.integers(y + 2, y + bh - 8))
                    img[ry0 : ry0 + 6, rx0 : rx0 + rw, 0:3] = fg_rgb
                for _ in range(2):
                    rx0 = int(r2.integers(28, sw - 34))
                    img[y + 3 : y + bh - 3, rx0 : rx0 + 7, 0:3] = fg_rgb
                y += bh + 10
        else:
            # 横向高速路牌或昭和屋顶横幅（上下两行清晰符号块 + 指示箭头）
            img[22:36, 26:120, 0:3] = fg_rgb
            img[22:36, 140:215, 0:3] = fg_rgb
            img[50:62, 26:98, 0:3] = fg_rgb
            img[50:62, 114:224, 0:3] = fg_rgb
            # 底部箭头线与番号徽标
            img[84:96, 32:180, 0:3] = accent_rgb
            img[76:104, 194:224, 0:3] = fg_rgb

        # 轻微岁月褪色尘污
        dust_y = np.linspace(0.92, 1.02, sh)[:, None, None]
        img[:, :, 0:3] = np.clip(img[:, :, 0:3] * dust_y, 0.04, 0.92)
        return save_pack_tex(name, img, tmp_dir, "sRGB")

    bank["sign_red"] = make_retro_sign(
        "ShowaSignRed", (0.58, 0.18, 0.16), (0.88, 0.85, 0.78), (0.86, 0.68, 0.24), 101, vertical=True
    )
    bank["sign_blue"] = make_retro_sign(
        "ShowaSignBlue", (0.16, 0.29, 0.46), (0.88, 0.87, 0.82), (0.76, 0.26, 0.22), 202, vertical=True
    )
    bank["sign_cream"] = make_retro_sign(
        "ShowaSignCream", (0.74, 0.70, 0.60), (0.16, 0.22, 0.32), (0.64, 0.20, 0.16), 303, vertical=False
    )
    bank["sign_highway"] = make_retro_sign(
        "TokyoHighwaySign", (0.11, 0.36, 0.23), (0.88, 0.90, 0.86), (0.82, 0.66, 0.22), 404, vertical=False
    )

    # 5. 集装箱波纹肋板法线与海盐旧化纹理
    S2 = 256
    yy2, xx2 = np.mgrid[0:S2, 0:S2]
    n2 = fbm_2d(S2, S2, 16, 44)
    corrug = np.sin(xx2 * (2.0 * math.pi / 16.0)) * 0.5 + 0.5
    corrug_n = height_to_normal(corrug * 0.72 + n2 * 0.16, 2.8)
    bank["container_nrm"] = save_pack_tex("ContainerNrm", corrug_n, tmp_dir, "Non-Color")

    # 6. 山岩 / 玄武岩粗砺凹凸法线
    rock_h = np.clip(fbm_2d(S2, S2, 6, 88) * 0.7 + fbm_2d(S2, S2, 24, 99) * 0.3, 0, 1)
    bank["rock_nrm"] = save_pack_tex("RockNrm", height_to_normal(rock_h, 3.2), tmp_dir, "Non-Color")

    return bank


def make_pbr_mat(
    name: str,
    color=(0.5, 0.5, 0.5),
    roughness=0.78,
    metallic=0.08,
    col_img=None,
    nrm_img=None,
    nrm_strength=0.9,
    em_img=None,
    em_color=None,
    em_strength=0.0,
    uv_scale=(1.0, 1.0),
):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    if "Roughness" in bsdf.inputs:
        bsdf.inputs["Roughness"].default_value = roughness
    if "Metallic" in bsdf.inputs:
        bsdf.inputs["Metallic"].default_value = metallic

    mapping = None
    if col_img or nrm_img or em_img:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])

    if col_img is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = col_img
        nt.links.new(mapping.outputs["Vector"], t.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = (*color, 1.0)
        nt.links.new(t.outputs["Color"], mix.inputs["A"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    if nrm_img is not None:
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = nrm_img
        nt.links.new(mapping.outputs["Vector"], tn.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = nrm_strength
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    if em_img is not None and em_strength > 0:
        te = nt.nodes.new("ShaderNodeTexImage")
        te.image = em_img
        nt.links.new(mapping.outputs["Vector"], te.inputs["Vector"])
        nt.links.new(te.outputs["Color"], bsdf.inputs["Emission Color"])
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = em_strength
    elif em_color is not None and em_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*em_color, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = em_strength

    return mat


def build_palette(bank):
    """昭和/迪迦・戴拿 35mm 胶片实拍色卡材质库（暖灰混凝土、复古瓷砖、低饱和工业涂装）"""
    return {
        "concrete_light": make_pbr_mat(
            "ShowaConcreteLight", (1.0, 0.99, 0.96), 0.86, 0.04,
            col_img=bank["concrete_col"], nrm_img=bank["concrete_nrm"], nrm_strength=1.0, uv_scale=(1.0, 1.0),
        ),
        "concrete_mid": make_pbr_mat(
            "ShowaConcreteMid", (0.82, 0.81, 0.80), 0.88, 0.05,
            col_img=bank["concrete_col"], nrm_img=bank["concrete_nrm"], nrm_strength=1.15, uv_scale=(1.2, 1.2),
        ),
        "concrete_dark": make_pbr_mat(
            "ShowaConcreteDark", (0.56, 0.56, 0.58), 0.90, 0.06,
            col_img=bank["concrete_col"], nrm_img=bank["concrete_nrm"], nrm_strength=1.25, uv_scale=(1.4, 1.4),
        ),
        "concrete_soot": make_pbr_mat(
            "ShowaConcreteSoot", (0.48, 0.44, 0.40), 0.94, 0.04,
            col_img=bank["concrete_col"], nrm_img=bank["concrete_nrm"], nrm_strength=1.5, uv_scale=(1.6, 1.6),
        ),
        "showa_tile": make_pbr_mat(
            "ShowaTileFacade", (0.98, 0.95, 0.92), 0.80, 0.06,
            col_img=bank["tile_col"], nrm_img=bank["tile_nrm"], nrm_strength=1.05, uv_scale=(1.4, 1.4),
        ),
        "facade_glass": make_pbr_mat(
            "ShowaOfficeGlass", (0.96, 0.98, 1.0), 0.14, 0.62,
            col_img=bank["facade_col"], nrm_img=bank["facade_nrm"], nrm_strength=0.7,
            em_img=bank["facade_em"], em_strength=0.22, uv_scale=(1.0, 1.0),
        ),
        "steel_galv": make_pbr_mat(
            "GalvSteelPBR", (0.48, 0.51, 0.54), 0.46, 0.68,
            nrm_img=bank["concrete_nrm"], nrm_strength=0.28,
        ),
        "steel_dark": make_pbr_mat(
            "DarkIronPBR", (0.20, 0.22, 0.25), 0.48, 0.72,
            nrm_img=bank["concrete_nrm"], nrm_strength=0.35,
        ),
        "steel_rust": make_pbr_mat(
            "RustRebarPBR", (0.34, 0.16, 0.10), 0.80, 0.42,
            nrm_img=bank["rock_nrm"], nrm_strength=0.85,
        ),
        "pylon_red": make_pbr_mat(
            "PylonAviationRed", (0.66, 0.18, 0.14), 0.50, 0.45,
            nrm_img=bank["concrete_nrm"], nrm_strength=0.3,
        ),
        "pylon_white": make_pbr_mat(
            "PylonAviationWhite", (0.80, 0.79, 0.75), 0.54, 0.30,
        ),
        "glass_tint": make_pbr_mat(
            "CarGlassTint", (0.10, 0.16, 0.22), 0.08, 0.82,
        ),
        "sign_red": make_pbr_mat(
            "ShowaSignRedMat", (1.0, 1.0, 1.0), 0.56, 0.12, col_img=bank["sign_red"],
        ),
        "sign_blue": make_pbr_mat(
            "ShowaSignBlueMat", (1.0, 1.0, 1.0), 0.56, 0.12, col_img=bank["sign_blue"],
        ),
        "sign_cream": make_pbr_mat(
            "ShowaSignCreamMat", (1.0, 1.0, 1.0), 0.60, 0.10, col_img=bank["sign_cream"],
        ),
        "sign_highway": make_pbr_mat(
            "HighwaySignMat", (1.0, 1.0, 1.0), 0.46, 0.22, col_img=bank["sign_highway"],
        ),
        "beacon_red": make_pbr_mat(
            "BeaconRedPBR", (0.35, 0.04, 0.03), 0.22, 0.08, em_color=(1.0, 0.14, 0.10), em_strength=1.15,
        ),
        "lamp_sodium": make_pbr_mat(
            "SodiumLampPBR", (0.55, 0.38, 0.18), 0.24, 0.05, em_color=(1.0, 0.70, 0.30), em_strength=0.95,
        ),
        "signal_green": make_pbr_mat(
            "SignalGreenPBR", (0.06, 0.34, 0.26), 0.22, 0.08, em_color=(0.12, 0.86, 0.62), em_strength=0.85,
        ),
        # GUTS 夏洛克 / 90年代防卫队巡逻车涂装
        "guts_white": make_pbr_mat("GutsSherlockWhite", (0.76, 0.77, 0.75), 0.26, 0.38),
        "guts_yellow": make_pbr_mat("GutsYellowStripe", (0.82, 0.62, 0.10), 0.32, 0.24),
        "guts_red": make_pbr_mat("GutsRedAccent", (0.68, 0.14, 0.12), 0.32, 0.28),
        "tire_rubber": make_pbr_mat("TireRubberPBR", (0.09, 0.09, 0.10), 0.90, 0.04),
        "siren_blue": make_pbr_mat("SirenBluePBR", (0.08, 0.22, 0.48), 0.18, 0.12, em_color=(0.18, 0.52, 1.0), em_strength=0.95),
        "vending_blue": make_pbr_mat("VendingBluePBR", (0.14, 0.34, 0.56), 0.36, 0.35),
        # 海港 / 山区 / 火山写实旧化 PBR
        "crane_red": make_pbr_mat(
            "CraneRedPBR", (0.64, 0.17, 0.13), 0.48, 0.46,
            col_img=bank["concrete_col"], nrm_img=bank["concrete_nrm"], nrm_strength=0.4,
        ),
        "crane_white": make_pbr_mat("CraneWhitePBR", (0.76, 0.75, 0.72), 0.54, 0.28),
        "cont_red": make_pbr_mat("ContainerRedPBR", (0.54, 0.16, 0.13), 0.62, 0.38, nrm_img=bank["container_nrm"], nrm_strength=1.25),
        "cont_blue": make_pbr_mat("ContainerBluePBR", (0.16, 0.30, 0.48), 0.62, 0.38, nrm_img=bank["container_nrm"], nrm_strength=1.25),
        "cont_amber": make_pbr_mat("ContainerAmberPBR", (0.64, 0.42, 0.14), 0.62, 0.38, nrm_img=bank["container_nrm"], nrm_strength=1.25),
        "cont_teal": make_pbr_mat("ContainerTealPBR", (0.15, 0.36, 0.36), 0.62, 0.38, nrm_img=bank["container_nrm"], nrm_strength=1.25),
        "mountain_rock": make_pbr_mat("MountainRockPBR", (0.34, 0.34, 0.31), 0.92, 0.04, nrm_img=bank["rock_nrm"], nrm_strength=1.45),
        "pine_foliage": make_pbr_mat("PineFoliagePBR", (0.13, 0.24, 0.14), 0.88, 0.02),
        "pine_trunk": make_pbr_mat("PineTrunkPBR", (0.24, 0.17, 0.12), 0.92, 0.02),
        "basalt_rock": make_pbr_mat("BasaltRockPBR", (0.16, 0.15, 0.15), 0.86, 0.14, nrm_img=bank["rock_nrm"], nrm_strength=1.65),
        "lava_crack": make_pbr_mat("LavaCrackPBR", (0.38, 0.06, 0.02), 0.36, 0.05, em_color=(1.0, 0.34, 0.05), em_strength=1.45),
    }


def add_box(bm, center, size, mat_idx=0, rot_euler=None, bevel_width=0.0):
    mat = Matrix.Translation(center)
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    mat = mat @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        f.material_index = mat_idx
    if bevel_width > 0.0:
        edges = list({e for f in faces for e in f.edges})
        bmesh.ops.bevel(
            bm, geom=edges, offset=bevel_width, segments=1, affect="EDGES", clamp_overlap=True
        )
    return verts


def add_cylinder(bm, center, radius, depth, segments=14, mat_idx=0, rot_euler=None, r2=None):
    mat = Matrix.Translation(center)
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segments,
        radius1=radius, radius2=radius if r2 is None else r2, depth=depth, matrix=mat,
    )
    verts = ret["verts"]
    for v in verts:
        for f in v.link_faces:
            f.material_index = mat_idx
    return verts


def add_strut(bm, p1, p2, radius, mat_idx=0, segments=6):
    """在空间两点之间精确连接一根角钢/斜拉杆，零悬空零错位"""
    v1 = Vector(p1)
    v2 = Vector(p2)
    diff = v2 - v1
    length = diff.length
    if length < 1e-4:
        return []
    mid = (v1 + v2) * 0.5
    q = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    return add_cylinder(bm, tuple(mid), radius, length, segments=segments, mat_idx=mat_idx, rot_euler=q.to_euler("XYZ"))


def add_rock_chunk(bm, center, scale, rng, mat_idx=0, subdiv=2):
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=0.5)
    verts = ret["verts"]
    planes = []
    for _ in range(5):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
        d = rng.uniform(0.24, 0.42)
        planes.append((n, d))
    rot = Euler((rng.uniform(0, 6.28), rng.uniform(0, 6.28), rng.uniform(0, 6.28)), "XYZ").to_matrix()
    for v in verts:
        p = v.co.copy()
        for n, d in planes:
            dot = p.dot(n)
            if dot > d:
                p -= n * (dot - d) * 0.88
        p.x *= scale[0] * rng.uniform(0.92, 1.08)
        p.y *= scale[1] * rng.uniform(0.92, 1.08)
        p.z *= scale[2] * rng.uniform(0.92, 1.08)
        v.co = Vector(center) + (rot @ p)
    for v in verts:
        for f in v.link_faces:
            f.material_index = mat_idx
    return verts


def add_rooftop_parapet_and_details(bm, w, d, z_roof, idx_wall, idx_metal, idx_dark, idx_beacon, seed=1):
    """90年代东京建筑标配立体屋顶：凹陷女儿墙围栏 + 混凝土电梯机房 + 储水塔 + 成排空调外机 + 天线"""
    rng = random.Random(seed)
    # 四边凸起女儿墙（中间楼顶真实下凹，告别平顶积木感）
    pw = 0.55
    ph = 1.05
    add_box(bm, (0, -d * 0.5 + pw * 0.5, z_roof + ph * 0.5), (w, pw, ph), idx_wall, bevel_width=0.04)
    add_box(bm, (0, d * 0.5 - pw * 0.5, z_roof + ph * 0.5), (w, pw, ph), idx_wall, bevel_width=0.04)
    add_box(bm, (-w * 0.5 + pw * 0.5, 0, z_roof + ph * 0.5), (pw, d - pw * 2, ph), idx_wall, bevel_width=0.04)
    add_box(bm, (w * 0.5 - pw * 0.5, 0, z_roof + ph * 0.5), (pw, d - pw * 2, ph), idx_wall, bevel_width=0.04)

    # 混凝土电梯机房（配百叶通风格栅）
    ph_w, ph_d, ph_h = w * 0.34, d * 0.30, 2.8
    px, py = -w * 0.16, d * 0.14
    add_box(bm, (px, py, z_roof + ph_h * 0.5), (ph_w, ph_d, ph_h), idx_wall, bevel_width=0.06)
    add_box(bm, (px, py, z_roof + ph_h + 0.12), (ph_w + 0.35, ph_d + 0.35, 0.24), idx_dark)
    add_box(bm, (px, py - ph_d * 0.5 - 0.04, z_roof + 1.5), (ph_w * 0.55, 0.08, 1.1), idx_dark)

    # 标志性日系屋顶高架圆柱储水塔（四腿钢架支撑）
    tx, ty = w * 0.24, d * 0.20
    for lx in (-0.65, 0.65):
        for ly in (-0.65, 0.65):
            add_box(bm, (tx + lx, ty + ly, z_roof + 0.75), (0.14, 0.14, 1.5), idx_dark)
    add_box(bm, (tx, ty, z_roof + 1.5), (1.75, 1.75, 0.14), idx_dark)
    add_cylinder(bm, (tx, ty, z_roof + 2.75), 1.02, 2.35, segments=16, mat_idx=idx_metal)
    add_cylinder(bm, (tx, ty, z_roof + 4.02), 1.06, 0.22, segments=16, mat_idx=idx_metal, r2=0.35)

    # 成排空调冷却室外机组 + 银灰通风管道
    for ac_i in range(3):
        ax = -w * 0.26 + ac_i * 1.65
        ay = -d * 0.22
        add_box(bm, (ax, ay, z_roof + 0.62), (1.15, 0.95, 1.15), idx_metal, bevel_width=0.03)
        add_cylinder(bm, (ax, ay, z_roof + 1.24), 0.36, 0.12, segments=12, mat_idx=idx_dark)
    add_box(bm, (0.0, -d * 0.06, z_roof + 0.36), (w * 0.56, 0.45, 0.45), idx_metal)

    # 避雷针通信桅杆 + 顶部航空障碍红灯
    mx, my = px - ph_w * 0.25, py + ph_d * 0.25
    mast_h = rng.uniform(4.8, 6.6)
    add_cylinder(bm, (mx, my, z_roof + ph_h + mast_h * 0.5), 0.16, mast_h, segments=8, mat_idx=idx_metal, r2=0.05)
    add_box(bm, (mx, my, z_roof + ph_h + mast_h * 0.52), (1.8, 0.12, 0.12), idx_metal)
    add_box(bm, (mx, my, z_roof + ph_h + mast_h * 0.74), (1.2, 0.10, 0.10), idx_metal)
    add_cylinder(bm, (mx, my, z_roof + ph_h + mast_h + 0.18), 0.18, 0.28, segments=10, mat_idx=idx_beacon)


def apply_box_uv(mesh, tile_scale: float = 0.09):
    uv_layer = mesh.uv_layers.new(name="UVMap") if not mesh.uv_layers else mesh.uv_layers.active
    verts = mesh.vertices
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                u, v = co.x * tile_scale, co.y * tile_scale
            elif ax >= ay:
                u, v = co.y * tile_scale, co.z * tile_scale
            else:
                u, v = co.x * tile_scale, co.z * tile_scale
            uv_layer.data[li].uv = (u, v)


def apply_exact_panel_uv(mesh, mat_indices_set):
    uv_layer = mesh.uv_layers.active
    verts = mesh.vertices
    for poly in mesh.polygons:
        if poly.material_index not in mat_indices_set:
            continue
        coords = [verts[mesh.loops[li].vertex_index].co for li in poly.loop_indices]
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        us, vs = [], []
        for c in coords:
            if az >= ax and az >= ay:
                us.append(c.x); vs.append(c.y)
            elif ax >= ay:
                us.append(c.y); vs.append(c.z)
            else:
                us.append(c.x); vs.append(c.z)
        u0, u1 = min(us), max(us)
        v0, v1 = min(vs), max(vs)
        du = max(1e-4, u1 - u0)
        dv = max(1e-4, v1 - v0)
        for idx_l, li in enumerate(poly.loop_indices):
            uv_layer.data[li].uv = ((us[idx_l] - u0) / du, (vs[idx_l] - v0) / dv)


def finalize_and_export(bm, name, materials, out_filename, uv_tile=0.09, exact_uv_mats=None, smooth_mats=None):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bmesh.ops.dissolve_degenerate(bm, dist=0.0005, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    if len(bm.verts) > 0:
        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        zs = [v.co.z for v in bm.verts]
        cx = (min(xs) + max(xs)) * 0.5
        cy = (min(ys) + max(ys)) * 0.5
        min_z = min(zs)
        for v in bm.verts:
            v.co.x -= cx
            v.co.y -= cy
            v.co.z -= min_z

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in materials:
        mesh.materials.append(m)

    used_slots = {p.material_index for p in mesh.polygons}
    remap = {}
    if len(used_slots) < len(materials):
        orig_indices = [p.material_index for p in mesh.polygons]
        new_mats = []
        for idx, m in enumerate(materials):
            if idx in used_slots:
                remap[idx] = len(new_mats)
                new_mats.append(m)
        mesh.materials.clear()
        for m in new_mats:
            mesh.materials.append(m)
        for p, oi in zip(mesh.polygons, orig_indices):
            p.material_index = remap[oi]
    else:
        remap = {i: i for i in range(len(materials))}

    apply_box_uv(mesh, tile_scale=uv_tile)
    if exact_uv_mats:
        mapped_exact = {remap[i] for i in exact_uv_mats if i in remap}
        apply_exact_panel_uv(mesh, mapped_exact)

    smooth_mapped = {remap[i] for i in (smooth_mats or set()) if i in remap}
    mesh.polygons.foreach_set(
        "use_smooth",
        [p.material_index in smooth_mapped for p in mesh.polygons],
    )

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)

    out_path = os.path.join(OUT_DIR, out_filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        use_selection=True,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"[Exported] {out_filename:28s} | polys={len(mesh.polygons):5d} | mats={len(mesh.materials):2d} | size={size_kb:6.1f} KB")


def add_showa_concrete_grid_facade(bm, w, d, z_start, z_end, floor_h, idx_glass, idx_concrete, idx_spandrel, recess=0.38):
    """
    90年代新宿/丸之内典型深度立体混凝土框架幕墙：
    内缩窗玻璃芯体 + 凸出厚混凝土柱网 + 水平窗台腰墙（spandrel），
    在低角度夕阳斜照下会投射出极富真实感的层间水平凹影！
    """
    h = z_end - z_start
    zc = (z_start + z_end) * 0.5
    # 内缩窗芯体
    add_box(bm, (0, 0, zc), (w - recess * 2, d - recess * 2, h), idx_glass)

    # 每层厚实预制混凝土腰墙与挑檐遮阳板
    floors = max(1, int(round(h / floor_h)))
    actual_fh = h / floors
    for fi in range(floors + 1):
        z = z_start + fi * actual_fh
        add_box(bm, (0, 0, z), (w + 0.16, d + 0.16, 0.88), idx_spandrel, bevel_width=0.04)
        # 细微挑出遮阳窗台沿，夕阳下形成锐利层次线
        add_box(bm, (0, 0, z + 0.42), (w + 0.42, d + 0.42, 0.18), idx_concrete)

    # 四角实心混凝土转角大柱 + 中间承重立柱
    cols_x = max(3, int(round(w / 3.1)))
    cols_y = max(3, int(round(d / 3.1)))
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(bm, (sx * (w * 0.5 - 0.18), sy * (d * 0.5 - 0.18), zc), (1.05, 1.05, h), idx_concrete, bevel_width=0.05)
    for ci in range(1, cols_x):
        x = -w * 0.5 + ci * (w / cols_x)
        for sy in (-1, 1):
            add_box(bm, (x, sy * (d * 0.5 - 0.08), zc), (0.56, 0.58, h), idx_concrete)
    for ci in range(1, cols_y):
        y = -d * 0.5 + ci * (d / cols_y)
        for sx in (-1, 1):
            add_box(bm, (sx * (w * 0.5 - 0.08), y, zc), (0.58, 0.56, h), idx_concrete)


# ==================== 1~8. 昭和/迪迦・戴拿东京都市特摄高精资产 ====================

def build_tower_glass_hq(bank):
    """资产 1：90年代新宿/丸之内混凝土框架摩天办公楼（浅暖灰预制柱网 + 蓝灰偏光玻璃 + 立体屋顶水塔与机电层）"""
    pal = build_palette(bank)
    mats = [
        pal["concrete_light"], # 0 浅暖灰混凝土柱网
        pal["concrete_mid"],   # 1 层间腰墙/裙楼
        pal["facade_glass"],   # 2 黄昏反光蓝灰幕墙窗
        pal["steel_galv"],     # 3 镀锌金属/水塔/风管
        pal["steel_dark"],     # 4 窗框/百叶/栏杆
        pal["beacon_red"],     # 5 航空红灯
        pal["concrete_dark"],  # 6 基座石材与压顶
    ]
    bm = bmesh.new()

    # 挑高混凝土柱廊大堂裙楼（0~6.6m）
    add_box(bm, (0, 0, 0.4), (15.4, 15.4, 0.8), 6, bevel_width=0.06)
    add_box(bm, (0, 0, 3.6), (13.4, 13.4, 5.8), 2)
    add_box(bm, (0, 0, 6.45), (15.2, 15.2, 0.9), 1, bevel_width=0.06)
    for px in (-6.6, -3.3, 0.0, 3.3, 6.6):
        add_box(bm, (px, -7.1, 3.4), (0.82, 0.82, 6.0), 0, bevel_width=0.05)
        add_box(bm, (px, 7.1, 3.4), (0.82, 0.82, 6.0), 0, bevel_width=0.05)
    for py in (-3.3, 0.0, 3.3):
        add_box(bm, (-7.1, py, 3.4), (0.82, 0.82, 6.0), 0, bevel_width=0.05)
        add_box(bm, (7.1, py, 3.4), (0.82, 0.82, 6.0), 0, bevel_width=0.05)
    # 大堂入口悬挑混凝土雨棚
    add_box(bm, (0, -8.3, 4.9), (9.2, 2.2, 0.42), 6, bevel_width=0.05)

    # 下段主办公塔楼（6.9~30.5m）
    add_showa_concrete_grid_facade(bm, 13.6, 13.6, 6.9, 30.5, 3.35, 2, 0, 1)

    # 机电设备夹层（30.5~32.8m，深色百叶格栅带，极有日本超高层写字楼辨识度）
    add_box(bm, (0, 0, 31.65), (13.1, 13.1, 2.2), 4)
    add_box(bm, (0, 0, 30.65), (14.1, 14.1, 0.55), 0, bevel_width=0.05)
    add_box(bm, (0, 0, 32.75), (14.1, 14.1, 0.55), 0, bevel_width=0.05)

    # 上段退台塔楼（32.8~44.6m）
    add_showa_concrete_grid_facade(bm, 11.4, 11.4, 32.8, 44.6, 3.35, 2, 0, 1)

    # 立体女儿墙屋顶 + 电梯机房 + 圆形储水塔 + 空调外机 + 避雷天线
    add_box(bm, (0, 0, 44.8), (11.6, 11.6, 0.45), 6)
    add_rooftop_parapet_and_details(bm, 11.8, 11.8, 45.0, 0, 3, 4, 5, seed=11)

    finalize_and_export(bm, "ShowaOfficeTower", mats, "tower_glass_hq.glb", uv_tile=0.08)


def build_tower_cyber_neon(bank):
    """资产 2：昭和/平成东京商业杂居大楼（暖砖瓷砖外墙 + 退台阳台 + 复古钢架屋顶招牌 + 外置消防梯）"""
    pal = build_palette(bank)
    mats = [
        pal["showa_tile"],     # 0 暖米/砖色昭和瓷砖外墙
        pal["concrete_light"], # 1 水平挑板与混凝土框
        pal["facade_glass"],   # 2 商业玻璃窗
        pal["sign_red"],       # 3 复古朱红竖排招牌
        pal["sign_blue"],      # 4 复古绀青竖排招牌
        pal["sign_cream"],     # 5 复古米白屋顶横幅看板
        pal["steel_dark"],     # 6 招牌桁架/外置消防梯
        pal["steel_galv"],     # 7 屋顶水箱/空调机组
        pal["beacon_red"],     # 8 航空红灯
    ]
    bm = bmesh.new()

    # 底层两层商业骑楼裙房（0~7.6m）
    add_box(bm, (0, 0, 3.8), (13.8, 13.8, 7.6), 0, bevel_width=0.05)
    add_box(bm, (0, 0, 3.5), (14.0, 11.8, 5.2), 2)
    add_box(bm, (0, 0, 3.5), (11.8, 14.0, 5.2), 2)
    add_box(bm, (0, 0, 7.65), (14.4, 14.4, 0.55), 1, bevel_width=0.05)
    # 一层雨棚与复古横幅店招
    add_box(bm, (0, -7.45, 4.1), (12.8, 1.3, 0.28), 6, bevel_width=0.03)
    add_box(bm, (0, -7.25, 6.2), (11.2, 0.32, 1.8), 6)
    add_box(bm, (0, -7.44, 6.2), (10.6, 0.10, 1.5), 5)

    # 中段昭和杂居塔楼（7.9~28.8m，带层间凸出混凝土阳台挑檐）
    add_showa_concrete_grid_facade(bm, 12.0, 11.6, 7.9, 28.8, 3.0, 2, 0, 1, recess=0.35)

    # 上段不对称阶梯退台（28.8~36.8m，打破对称方盒感）
    add_box(bm, (-0.8, 0.5, 32.8), (9.6, 9.4, 8.0), 0, bevel_width=0.04)
    add_box(bm, (-0.8, 0.5, 32.8), (9.1, 9.65, 6.6), 2)
    add_box(bm, (-0.8, 0.5, 32.8), (9.85, 8.9, 6.6), 2)
    for z_ledge in (29.2, 32.6, 36.4):
        add_box(bm, (-0.8, 0.5, z_ledge), (10.2, 10.0, 0.52), 1, bevel_width=0.04)

    # 昭和商业街标志性外挂复古竖式铁艺招牌（无刺眼霓虹，低饱和印刷金属质感）
    sign_specs = [
        (-6.55, -2.6, 19.5, (0.48, 2.2, 11.8), 3),
        (6.55, 2.4, 21.0, (0.48, 2.1, 10.8), 4),
        (-3.2, -6.35, 22.0, (2.2, 0.48, 10.5), 4),
        (3.4, 6.35, 18.8, (2.1, 0.48, 9.8), 3),
    ]
    for sx, sy, sz, dim, s_idx in sign_specs:
        add_box(bm, (sx, sy, sz), dim, 6, bevel_width=0.03)
        inner = (
            dim[0] * 1.12 if dim[0] < dim[1] else dim[0] * 0.88,
            dim[1] * 1.12 if dim[1] < dim[0] else dim[1] * 0.88,
            dim[2] * 0.92,
        )
        add_box(bm, (sx, sy, sz), inner, s_idx)
        for dz in (-0.36, 0.0, 0.36):
            add_box(bm, (sx * 0.92, sy * 0.92, sz + dim[2] * dz), (0.85, 0.85, 0.22), 6)

    # 外挂钢制紧急消防梯（日系商业楼辨识度核心细节）
    for st in range(6):
        z = 9.4 + st * 3.1
        add_box(bm, (6.35, -2.4, z), (0.95, 2.3, 0.14), 6)
        add_box(bm, (6.35, -1.2, z + 1.5), (0.52, 2.6, 0.12), 6, rot_euler=(0.74, 0, 0))
        add_box(bm, (6.78, -2.4, z + 0.55), (0.08, 2.3, 0.08), 6)

    # 屋顶经典复古屋顶广告钢桁架 + 水箱 + 机房
    add_rooftop_parapet_and_details(bm, 9.8, 9.6, 36.8, 1, 7, 6, 8, seed=22)
    # 屋顶巨幅钢架看板（面向前方 -Y）
    for sx in (-4.0, -1.5, 1.5, 4.0):
        add_box(bm, (-0.8 + sx, -3.5, 39.8), (0.20, 0.20, 5.6), 6)
        add_strut(bm, (-0.8 + sx, -3.5, 42.0), (-0.8 + sx, -1.2, 37.0), 0.10, 6)
    add_box(bm, (-0.8, -3.65, 40.4), (9.2, 0.38, 4.0), 6, bevel_width=0.04)
    add_box(bm, (-0.8, -3.86, 40.4), (8.6, 0.10, 3.45), 5)

    finalize_and_export(
        bm, "ShowaCommercialTower", mats, "tower_cyber_neon.glb",
        uv_tile=0.09, exact_uv_mats={3, 4, 5},
    )


def build_building_ruined_hq(bank):
    """资产 3：圆谷特摄爆破半毁浅灰混凝土写字楼（锯齿断楼板 + 熏黑烟痕 + 扭曲锈钢筋 + 倾斜屋顶水塔）"""
    pal = build_palette(bank)
    mats = [
        pal["concrete_light"], # 0 完好段浅暖灰混凝土
        pal["concrete_soot"],  # 1 爆破熏黑断口水泥
        pal["steel_dark"],     # 2 室内钢架/窗框
        pal["steel_rust"],     # 3 扭曲外露锈钢筋
        pal["facade_glass"],   # 4 残存蓝灰窗幕
        pal["concrete_mid"],   # 5 断裂楼板与内墙
        pal["steel_galv"],     # 6 倾斜屋顶储水塔
    ]
    bm = bmesh.new()
    rng = random.Random(303)

    # 下部半完好混凝土楼体（0~12.6m）
    add_showa_concrete_grid_facade(bm, 12.6, 11.4, 0.2, 12.6, 3.1, 4, 0, 5, recess=0.35)

    # 中上段怪兽破坏锯齿状坍塌楼板与内隔墙（12.8~22.8m）
    floor_zs = [12.9, 15.9, 18.9, 21.9]
    for fi, z in enumerate(floor_zs):
        w_slab = 12.4 - fi * 2.1
        x_center = -fi * 0.98
        add_box(
            bm, (x_center, 0.0, z), (w_slab, 11.4, 0.56), 5,
            rot_euler=(rng.uniform(-0.04, 0.04), -0.04 * fi, 0.0), bevel_width=0.04,
        )
        if fi < len(floor_zs) - 1:
            z_mid = z + 1.5
            # 完整左侧剪力墙 + 暴露室内混凝土柱网与破碎窗台墙
            add_box(bm, (x_center - w_slab * 0.5 + 0.36, 0.0, z_mid), (0.72, 11.0, 2.85), 0)
            for sy in (-5.35, 5.35):
                col_cnt = max(2, int(w_slab / 2.8))
                for ci in range(col_cnt + 1):
                    cx = (x_center - w_slab * 0.5 + 0.45) + ci * ((w_slab - 0.9) / col_cnt)
                    add_box(bm, (cx, sy, z_mid), (0.52, 0.52, 2.85), 1)
                add_box(bm, (x_center, sy, z + 0.58), (w_slab, 0.44, 0.78), 1)
            # 室内电梯井核筒残垣
            add_box(bm, (x_center - 0.7, 0.4, z_mid), (max(2.5, w_slab * 0.5), 5.0, 2.75), 5)

    # 半倾倒的屋顶圆柱水塔（特摄微缩爆破名场面细节）
    add_cylinder(bm, (-3.6, 1.4, 23.6), 1.05, 2.3, segments=14, mat_idx=6, rot_euler=(0.35, 0.42, 0.1))

    # 断裂缘混凝土碎块与大量扭曲锈钢筋束
    fracture_anchors = [
        (-5.2, -4.8, 22.8), (-2.5, -4.6, 22.4), (-1.2, 1.8, 22.2),
        (0.8, -4.8, 19.3), (2.6, -2.2, 16.4), (4.6, 2.2, 16.3),
        (-3.6, 4.8, 22.3), (2.2, 4.6, 19.4),
    ]
    for fx, fy, fz in fracture_anchors:
        add_rock_chunk(bm, (fx, fy, fz - 0.35), (2.3, 1.9, 1.55), rng, 1)
        for _ in range(5):
            rx = fx + rng.uniform(-0.75, 0.75)
            ry = fy + rng.uniform(-0.75, 0.75)
            length = rng.uniform(1.6, 3.1)
            add_cylinder(
                bm, (rx, ry, fz + length * 0.35), 0.055, length, segments=6, mat_idx=3,
                rot_euler=(rng.uniform(-0.62, 0.62), rng.uniform(-0.62, 0.62), 0),
            )

    # 建筑脚下坍塌碎石堆
    for _ in range(22):
        ang = rng.uniform(0, math.pi * 2)
        rad = rng.uniform(5.8, 7.9)
        sx, sy, sz = rng.uniform(1.2, 2.5), rng.uniform(1.0, 2.1), rng.uniform(0.7, 1.7)
        add_rock_chunk(bm, (math.cos(ang) * rad, math.sin(ang) * rad, sz * 0.36), (sx, sy, sz), rng, 1)

    finalize_and_export(bm, "ShowaRuinedBuilding", mats, "building_ruined_hq.glb", uv_tile=0.10)


def build_overpass_broken(bank):
    """资产 4：东京首都高速断裂混凝土高架桥（粗壮双柱 T 墩 + 波形防音壁 + 绿白日本高速指路龙门牌）"""
    pal = build_palette(bank)
    mats = [
        pal["concrete_light"], # 0 预制混凝土箱梁/桥墩
        pal["concrete_soot"],  # 1 断裂口混凝土与碎渣
        pal["concrete_dark"],  # 2 柏油桥面
        pal["steel_galv"],     # 3 龙门架/护栏金属管
        pal["steel_rust"],     # 4 外露断裂钢筋
        pal["sign_highway"],   # 5 日本绿底白边高速指路牌
    ]
    bm = bmesh.new()
    rng = random.Random(404)

    # 重型混凝土承台与双柱抗震 T 型桥墩
    add_box(bm, (0, -4.2, 0.65), (6.2, 3.5, 1.3), 1, bevel_width=0.08)
    add_box(bm, (-1.9, -4.2, 4.4), (1.45, 1.65, 7.0), 0, bevel_width=0.06)
    add_box(bm, (1.9, -4.2, 4.4), (1.45, 1.65, 7.0), 0, bevel_width=0.06)
    add_box(bm, (0, -4.2, 8.2), (8.6, 2.25, 1.35), 0, bevel_width=0.08)

    # 完好半段箱梁 + 柏油路面 + 双侧混凝土防音护墙 + 镀锌管扶手
    add_box(bm, (0, -4.2, 9.35), (8.9, 7.4, 1.15), 0, bevel_width=0.06)
    add_box(bm, (0, -4.2, 9.98), (7.8, 7.4, 0.14), 2)
    for sx in (-4.18, 4.18):
        add_box(bm, (sx, -4.2, 10.4), (0.46, 7.4, 1.0), 0, bevel_width=0.05)
        add_box(bm, (sx, -4.2, 11.08), (0.14, 7.4, 0.14), 3)

    # 标志性日本首都高速龙门钢架 + 正反双面绿底白边指路牌（任意视角清晰可见）
    for sx in (-4.3, 4.3):
        add_cylinder(bm, (sx, -5.6, 12.6), 0.18, 5.2, segments=10, mat_idx=3)
    add_cylinder(bm, (0, -5.6, 14.95), 0.16, 8.8, segments=10, mat_idx=3, rot_euler=(0, math.pi * 0.5, 0))
    add_cylinder(bm, (0, -5.6, 13.75), 0.14, 8.8, segments=10, mat_idx=3, rot_euler=(0, math.pi * 0.5, 0))
    add_box(bm, (0, -5.6, 14.35), (6.4, 0.24, 2.0), 3, bevel_width=0.03)
    add_box(bm, (0, -5.75, 14.35), (6.1, 0.06, 1.8), 5)
    add_box(bm, (0, -5.45, 14.35), (6.1, 0.06, 1.8), 5)

    # 折断砸入地面的倾斜箱梁（实打实接地）
    slope_rot = (-0.75, 0.0, 0.0)
    add_box(bm, (0.0, 3.9, 4.75), (8.6, 12.2, 1.08), 1, rot_euler=slope_rot, bevel_width=0.06)
    rot_m = Euler(slope_rot, "XYZ").to_matrix()
    for sx in (-4.0, 4.0):
        guard_ctr = Vector((0.0, 3.9, 4.75)) + (rot_m @ Vector((sx, 0.0, 0.92)))
        add_box(bm, tuple(guard_ctr), (0.42, 12.0, 0.88), 0, rot_euler=slope_rot)
    for _ in range(20):
        sz = rng.uniform(0.65, 1.65)
        add_rock_chunk(
            bm,
            (rng.uniform(-4.8, 4.8), rng.uniform(6.2, 9.8), sz * 0.36),
            (rng.uniform(1.0, 2.4), rng.uniform(0.9, 2.1), sz),
            rng, 1,
        )

    for rx in (-3.6, -2.4, -1.2, 0.0, 1.2, 2.4, 3.6):
        for k in range(2):
            add_cylinder(
                bm, (rx + k * 0.28, -0.4, 9.25 - k * 0.28), 0.06, 2.3, segments=6, mat_idx=4,
                rot_euler=(math.pi * 0.5 + rng.uniform(-0.32, 0.36), rng.uniform(-0.22, 0.22), 0),
            )

    finalize_and_export(
        bm, "TokyoOverpassBroken", mats, "overpass_broken.glb",
        uv_tile=0.13, exact_uv_mats={5},
    )


def build_rubble_cluster_hq(bank):
    """资产 5：浅暖灰风化水泥残垣与钢筋碎石堆"""
    pal = build_palette(bank)
    mats = [
        pal["concrete_soot"],  # 0 熏灰水泥碎块
        pal["concrete_light"], # 1 断裂浅灰外墙块
        pal["steel_rust"],     # 2 外露锈钢筋
        pal["steel_dark"],     # 3 断裂工字钢梁
    ]
    bm = bmesh.new()
    rng = random.Random(505)

    wall_pivot = Vector((-0.3, 0.2, 0.0))
    wall_rot = Euler((0.14, -0.22, 0.22), "XYZ")
    wm = wall_rot.to_matrix()

    def add_wall_part(local_ctr, sz, mat_i):
        p = wall_pivot + (wm @ Vector(local_ctr))
        add_box(bm, tuple(p), sz, mat_i, rot_euler=wall_rot, bevel_width=0.05)

    add_wall_part((0.0, 0.0, 0.65), (4.0, 0.58, 1.3), 1)
    add_wall_part((-1.45, 0.0, 1.95), (1.1, 0.58, 1.35), 1)
    add_wall_part((1.45, 0.0, 1.95), (1.1, 0.58, 1.35), 1)
    add_wall_part((-0.25, 0.0, 2.95), (3.5, 0.58, 0.72), 1)
    add_wall_part((0.0, 0.0, 1.32), (1.85, 0.62, 0.1), 3)
    add_wall_part((-0.88, 0.0, 1.95), (0.1, 0.62, 1.25), 3)
    add_box(bm, (1.1, -0.5, 1.25), (0.32, 4.0, 0.32), 3, rot_euler=(0.56, 0.12, -0.48))

    for i in range(9):
        local_p = Vector((-1.6 + i * 0.4, 0.0, 3.45))
        wp = wall_pivot + (wm @ local_p)
        add_cylinder(
            bm, tuple(wp), 0.042, rng.uniform(0.95, 1.9), segments=6, mat_idx=2,
            rot_euler=(rng.uniform(-0.45, 0.45), rng.uniform(-0.45, 0.45), 0),
        )

    for _ in range(20):
        ang = rng.uniform(0, math.pi * 2)
        rad = rng.uniform(0.45, 2.9)
        sx, sy, sz = rng.uniform(0.7, 1.9), rng.uniform(0.65, 1.7), rng.uniform(0.48, 1.3)
        add_rock_chunk(bm, (math.cos(ang) * rad, math.sin(ang) * rad, sz * 0.34), (sx, sy, sz), rng, 0)

    finalize_and_export(bm, "ShowaRubbleCluster", mats, "rubble_cluster_hq.glb", uv_tile=0.22)


def build_street_props_hq(bank):
    """资产 6：昭和/90年代日本街景组合（混凝土电线杆 + 柱上变压器 + 瓷瓶横担 + 弧臂钠灯 + 横置信号灯 + 白色人行道护栏 + 街角贩卖机）"""
    pal = build_palette(bank)
    mats = [
        pal["concrete_light"], # 0 混凝土电线杆 & 基座
        pal["steel_galv"],     # 1 镀锌弧臂/横担/白铁护栏
        pal["steel_dark"],     # 2 信号灯箱/变压器支架
        pal["lamp_sodium"],    # 3 钠灯暖光灯罩
        pal["beacon_red"],     # 4 红灯/消防栓
        pal["signal_green"],   # 5 绿灯
        pal["vending_blue"],   # 6 经典蓝白饮料贩卖机
        pal["pylon_white"],    # 7 瓷瓶/白色人行道护栏
    ]
    bm = bmesh.new()

    # 1. 昭和标志性锥形钢筋混凝土电线杆（高 9.2m，微倾 2° 增添战损实拍感）
    add_box(bm, (0, 0, 0.25), (0.76, 0.76, 0.5), 0, bevel_width=0.05)
    add_cylinder(bm, (0, 0, 4.75), 0.20, 9.0, segments=12, mat_idx=0, rot_euler=(0.02, -0.03, 0), r2=0.11)
    # 杆身双层镀锌钢横担 + 6 只白色陶瓷绝缘子
    for hz, span in ((8.65, 2.15), (7.85, 1.85)):
        add_box(bm, (0.05, 0, hz), (0.12, span, 0.12), 1)
        for iy in (-span * 0.42, 0.0, span * 0.42):
            add_cylinder(bm, (0.05, iy, hz + 0.16), 0.08, 0.22, segments=8, mat_idx=7)
    # 柱上圆柱形配电变压器（灰银涂装）
    add_cylinder(bm, (0.52, 0.15, 6.65), 0.34, 1.15, segments=12, mat_idx=1)
    add_box(bm, (0.28, 0.15, 6.65), (0.38, 0.18, 0.14), 2)

    # 2. 弧形弯曲挑臂钠灯路灯（端点精确相连零缺口，并加斜撑）
    add_strut(bm, (-0.12, 0.0, 6.95), (-1.05, 0.0, 7.45), 0.062, 1, segments=10)
    add_strut(bm, (-1.02, 0.0, 7.44), (-2.12, 0.0, 7.56), 0.056, 1, segments=10)
    add_strut(bm, (-0.12, 0.0, 6.42), (-0.82, 0.0, 7.30), 0.038, 1, segments=8)
    add_box(bm, (-2.34, 0, 7.56), (0.86, 0.40, 0.18), 1, bevel_width=0.05)
    add_box(bm, (-2.34, 0, 7.45), (0.70, 0.28, 0.07), 3)

    # 3. 日本典型横置三色遮光交通信号灯（配遮光罩）
    add_box(bm, (-1.05, 0, 5.25), (2.05, 0.10, 0.10), 1)
    add_box(bm, (-1.45, 0, 5.22), (1.35, 0.36, 0.44), 2, bevel_width=0.04)
    for dx, m_i in ((-0.42, 5), (0.0, 3), (0.42, 4)):
        add_cylinder(bm, (-1.45 + dx, -0.20, 5.22), 0.12, 0.06, segments=12, mat_idx=m_i, rot_euler=(math.pi * 0.5, 0, 0))
        add_box(bm, (-1.45 + dx, -0.28, 5.34), (0.26, 0.18, 0.04), 2)

    # 4. 白色日本市政人行道防撞护栏 + 经典蓝白街角自动贩卖机 + 红色消防栓
    for hy in (-1.5, 0.0, 1.5):
        add_cylinder(bm, (-0.65, hy, 0.48), 0.045, 0.96, segments=8, mat_idx=7)
    add_cylinder(bm, (-0.65, 0.0, 0.92), 0.045, 3.1, segments=8, mat_idx=7, rot_euler=(math.pi * 0.5, 0, 0))
    add_cylinder(bm, (-0.65, 0.0, 0.52), 0.040, 3.1, segments=8, mat_idx=7, rot_euler=(math.pi * 0.5, 0, 0))

    add_box(bm, (1.15, 0.85, 0.95), (0.98, 0.72, 1.90), 6, bevel_width=0.04)
    add_box(bm, (1.15, 0.47, 1.22), (0.80, 0.06, 0.92), 7)
    add_box(bm, (1.15, 0.47, 0.42), (0.72, 0.08, 0.32), 2)

    add_cylinder(bm, (0.68, -1.05, 0.42), 0.14, 0.84, segments=10, mat_idx=4)
    add_cylinder(bm, (0.68, -1.05, 0.88), 0.18, 0.12, segments=10, mat_idx=4)

    finalize_and_export(bm, "ShowaStreetProps", mats, "street_props_hq.glb", uv_tile=0.35)


def build_guts_vehicle_wreck(bank):
    """
    资产 7：写实流线型《迪迦》GUTS 夏洛克高速巡逻车（彻底告别体素方盒！）：
    采用多段流线侧剖面挤出成形 + 圆滑斜引擎盖 + 45°挡风玻璃 + 真实宽幅橡胶胎与五辐轮毂 + 车顶双色警示灯排
    """
    pal = build_palette(bank)
    mats = [
        pal["guts_white"],   # 0 GUTS 银白流线车身
        pal["guts_yellow"],  # 1 GUTS 标志性黄黑防卫队高速拉花
        pal["glass_tint"],   # 2 深青反光风挡与车窗
        pal["steel_dark"],   # 3 底盘/保险杠/格栅/A-B-C柱
        pal["tire_rubber"],  # 4 宽胎橡胶
        pal["beacon_red"],   # 5 尾灯 & 红色警灯
        pal["siren_blue"],   # 6 蓝色警灯
        pal["lamp_sodium"],  # 7 车头大灯
        pal["steel_galv"],   # 8 银色合金轮毂
        pal["guts_red"],     # 9 车尾赤红识别饰带
    ]
    bm = bmesh.new()

    # 1. 使用 2D 流线轿跑/特摄巡逻车侧轮廓（YZ 平面）沿 X 轴挤出并做肩部收窄
    profile_yz = [
        (-2.46, 0.42),  # 前保险杠下沿
        (-2.52, 0.72),  # 尖锐前鼻锥
        (-2.18, 0.98),  # 斜切引擎盖前端
        (-1.12, 1.12),  # 引擎盖后沿/风挡根部
        (-0.36, 1.56),  # 前挡风玻璃顶端（流线 40° 倾角）
        (1.08, 1.56),   # 车顶后沿
        (1.92, 1.16),   # 溜背斜后窗底端
        (2.44, 1.08),   # 尾翼/后备箱沿
        (2.48, 0.62),   # 后保险杠
        (2.36, 0.40),   # 底部后扩散器
        (-2.32, 0.40),  # 平直底盘
    ]
    half_w = 1.02
    v_left = [bm.verts.new((-half_w, y, z)) for (y, z) in profile_yz]
    v_right = [bm.verts.new((half_w, y, z)) for (y, z) in profile_yz]
    # 对乘员舱上半部（顶点索引 4, 5）沿 X 轴向内收窄，打造真实立体汽车肩线！
    for idx_top in (4, 5):
        v_left[idx_top].co.x = -0.78
        v_right[idx_top].co.x = 0.78
    for idx_mid in (3, 6):
        v_left[idx_mid].co.x = -0.94
        v_right[idx_mid].co.x = 0.94

    n_p = len(profile_yz)
    body_faces = []
    # 左右侧板与环形蒙皮
    body_faces.append(bm.faces.new(list(reversed(v_left))))
    body_faces.append(bm.faces.new(v_right))
    for i in range(n_p):
        ni = (i + 1) % n_p
        f = bm.faces.new((v_left[i], v_left[ni], v_right[ni], v_right[i]))
        # 索引 3->4 为前挡风玻璃，5->6 为溜背后窗
        if i in (3, 5):
            f.material_index = 2
        elif i == 10:
            f.material_index = 3
        else:
            f.material_index = 0
        body_faces.append(f)
    body_faces[0].material_index = 0
    body_faces[1].material_index = 0

    # 对主车身硬棱做微倒角获得电影金属车漆高光
    body_edges = list({e for f in body_faces for e in f.edges})
    bmesh.ops.bevel(bm, geom=body_edges, offset=0.055, segments=2, affect="EDGES", clamp_overlap=True)

    # 2. 侧窗凹槽黑框玻璃 + A/B/C 柱（精确贴合车顶向内收窄斜角，严密无外探）
    for sx in (-1, 1):
        add_box(bm, (sx * 0.84, 0.34, 1.33), (0.06, 1.56, 0.33), 2, rot_euler=(0, -sx * 0.35, 0))
        add_box(bm, (sx * 0.85, 0.36, 1.33), (0.07, 0.11, 0.36), 3, rot_euler=(0, -sx * 0.35, 0))

    # 3. GUTS 经典黄/红双色机身侧拉花 + 车头格栅/前后保险杠 + 尾翼
    add_box(bm, (0, 0.0, 0.76), (2.08, 4.46, 0.16), 1, bevel_width=0.015)
    add_box(bm, (0, 0.0, 0.62), (2.06, 4.30, 0.08), 9)
    add_box(bm, (0, -2.50, 0.56), (2.04, 0.26, 0.28), 3, bevel_width=0.04)
    add_box(bm, (0, 2.48, 0.56), (2.04, 0.24, 0.28), 3, bevel_width=0.04)
    add_box(bm, (0, -2.42, 0.82), (1.12, 0.10, 0.18), 3)
    # 跑车式后定风尾翼（夏洛克巡逻车灵魂特征！）
    add_box(bm, (0, 2.26, 1.24), (1.88, 0.32, 0.07), 0, rot_euler=(-0.10, 0, 0), bevel_width=0.015)
    for sx in (-0.68, 0.68):
        add_box(bm, (sx, 2.24, 1.14), (0.08, 0.22, 0.18), 3)

    # 4. 前后灯组 + 车顶低风阻防卫队红蓝警灯排 + 通信天线
    for lx in (-0.72, 0.72):
        add_box(bm, (lx, -2.42, 0.84), (0.42, 0.10, 0.16), 7, bevel_width=0.02)
        add_box(bm, (lx, 2.44, 0.86), (0.44, 0.10, 0.15), 5, bevel_width=0.02)
    add_box(bm, (0, 0.16, 1.60), (1.18, 0.30, 0.08), 3, bevel_width=0.02)
    add_box(bm, (-0.34, 0.16, 1.69), (0.42, 0.24, 0.13), 5, bevel_width=0.03)
    add_box(bm, (0.34, 0.16, 1.69), (0.42, 0.24, 0.13), 6, bevel_width=0.03)
    add_cylinder(bm, (0.58, 1.65, 2.05), 0.022, 1.05, segments=8, mat_idx=8)

    # 5. 四只宽幅橡胶轮胎 + 轮眉拱 + 银色金属轮毂
    for wx in (-0.98, 0.98):
        for wy in (-1.46, 1.46):
            add_box(bm, (wx * 0.94, wy, 0.82), (0.24, 0.88, 0.12), 3, bevel_width=0.03)
            add_cylinder(bm, (wx, wy, 0.42), 0.42, 0.34, segments=20, mat_idx=4, rot_euler=(0, math.pi * 0.5, 0))
            add_cylinder(bm, (wx * 1.02, wy, 0.42), 0.26, 0.36, segments=16, mat_idx=8, rot_euler=(0, math.pi * 0.5, 0))
            add_cylinder(bm, (wx * 1.04, wy, 0.42), 0.10, 0.38, segments=10, mat_idx=3, rot_euler=(0, math.pi * 0.5, 0))

    # 轻微应急急停偏倾 2.5°
    tilt_m = Euler((0.02, 0.04, 0.0), "XYZ").to_matrix()
    for v in bm.verts:
        v.co = tilt_m @ v.co

    # 车身已做 2 段倒角，使用平面法线彻底避免大平面三角形折光波纹；轮胎与轮毂保留平滑法线
    finalize_and_export(
        bm, "GutsSherlockPatrol", mats, "guts_vehicle_wreck.glb",
        uv_tile=0.45, smooth_mats={4, 8},
    )


def build_tokyo_pylon_hq(bank):
    """
    资产 8（新增圆谷特摄灵魂地标）：34m 高东京红白/镀锌角钢桁架高压输电铁塔
    四足锥形主腿 + 7 层交叉 X 型桁架腹杆 + 三层悬挑横担 + 陶瓷绝缘子悬串 + 航空障碍红灯
    """
    pal = build_palette(bank)
    mats = [
        pal["pylon_red"],   # 0 航空警示红涂装段
        pal["pylon_white"], # 1 航空警示白涂装段
        pal["steel_galv"],  # 2 镀锌横担钢架
        pal["concrete_mid"],# 3 底部四座混凝土基础墩
        pal["beacon_red"],  # 4 塔顶航空红灯
    ]
    bm = bmesh.new()

    # 塔身 8 层分段高度与半宽（从 4.2m 优雅收束至 0.65m）
    tiers = [
        (0.0, 4.2),
        (5.5, 3.3),
        (11.0, 2.5),
        (16.5, 1.85),
        (21.5, 1.38),
        (26.0, 1.04),
        (30.2, 0.78),
        (33.8, 0.42),
    ]

    # 底部四座混凝土基础墩
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(bm, (sx * 4.2, sy * 4.2, 0.55), (1.35, 1.35, 1.1), 3, bevel_width=0.06)

    # 逐层构建红白相间的主角钢、水平框杆与四面 X 交叉斜腹杆
    for ti in range(len(tiers) - 1):
        z0, w0 = tiers[ti]
        z1, w1 = tiers[ti + 1]
        m_idx = 0 if ti % 2 == 0 else 1
        r_leg = 0.22 - ti * 0.018
        r_brace = 0.095 - ti * 0.006

        c0 = [(-w0, -w0, z0), (w0, -w0, z0), (w0, w0, z0), (-w0, w0, z0)]
        c1 = [(-w1, -w1, z1), (w1, -w1, z1), (w1, w1, z1), (-w1, w1, z1)]
        for k in range(4):
            nk = (k + 1) % 4
            # 四条斜向主腿
            add_strut(bm, c0[k], c1[k], r_leg, m_idx, segments=6)
            # 层顶水平框杆
            add_strut(bm, c1[k], c1[nk], r_brace * 1.15, m_idx, segments=6)
            # 四侧面 X 交叉桁架腹杆
            add_strut(bm, c0[k], c1[nk], r_brace, m_idx, segments=5)
            add_strut(bm, c0[nk], c1[k], r_brace, m_idx, segments=5)

    # 三层高压电缆悬挑横担 + 陶瓷绝缘子悬串（X 方向展翼）
    arm_specs = [
        (19.0, 1.60, 6.2, 1.45),
        (24.5, 1.18, 7.6, 1.35),
        (29.6, 0.84, 5.4, 1.20),
    ]
    for az, w_body, span, drop_h in arm_specs:
        for side in (-1, 1):
            tip = (side * span, 0.0, az + 0.15)
            for sy in (-1, 1):
                p_bot = (side * w_body, sy * w_body, az - drop_h * 0.5)
                p_top = (side * w_body, sy * w_body, az + drop_h * 0.55)
                add_strut(bm, p_bot, tip, 0.11, 2, segments=6)
                add_strut(bm, p_top, tip, 0.10, 2, segments=6)
            # 悬臂端瓷瓶绝缘子串
            add_cylinder(bm, (tip[0], 0.0, tip[2] - 0.85), 0.14, 1.6, segments=8, mat_idx=1)

    # 避雷针尖顶 + 双航空警示红灯
    for k in range(4):
        w_top = tiers[-1][1]
        z_top = tiers[-1][0]
        sx = -1 if k in (0, 3) else 1
        sy = -1 if k in (0, 1) else 1
        add_strut(bm, (sx * w_top, sy * w_top, z_top), (0, 0, z_top + 2.4), 0.09, 0, segments=6)
    add_cylinder(bm, (0, 0, 36.4), 0.24, 0.36, segments=10, mat_idx=4)

    finalize_and_export(bm, "TokyoTransmissionPylon", mats, "tokyo_pylon_hq.glb", uv_tile=0.14)


# ==================== 9~12. 海港 / 山区 / 火山写实特摄资产 ====================

def build_port_gantry_crane(bank):
    """资产 9：东京湾海港码头红白旧化岸桥龙门吊"""
    pal = build_palette(bank)
    mats = [
        pal["crane_red"],   # 0
        pal["crane_white"], # 1
        pal["steel_dark"],  # 2
        pal["beacon_red"],  # 3
        pal["lamp_sodium"], # 4
    ]
    bm = bmesh.new()

    for sx in (-5.5, 5.5):
        for sy in (-4.8, 4.8):
            add_box(bm, (sx, sy, 0.9), (1.6, 2.2, 1.8), 2, bevel_width=0.05)
            add_box(bm, (sx * 0.92, sy * 0.92, 9.6), (0.95, 0.95, 17.4), 0, rot_euler=(sy * -0.010, sx * 0.012, 0), bevel_width=0.04)
    for sy in (-4.8, 4.8):
        add_box(bm, (0, sy, 1.3), (11.2, 0.8, 0.9), 2)
    for hz in (8.6, 16.4):
        add_box(bm, (0, 0, hz), (10.8, 9.8, 0.85), 1, bevel_width=0.04)
    add_box(bm, (0, 2.2, 17.4), (2.4, 28.0, 1.4), 0, bevel_width=0.05)
    add_box(bm, (0, 0, 20.0), (8.4, 7.6, 3.8), 1, bevel_width=0.06)
    for sx in (-2.8, 2.8):
        add_box(bm, (sx, 0, 23.8), (0.72, 0.72, 4.2), 0, bevel_width=0.03)
    add_box(bm, (0, 0, 25.8), (6.4, 0.85, 0.72), 0, bevel_width=0.03)
    add_cylinder(bm, (0, 0, 26.45), 0.32, 0.56, segments=10, mat_idx=3)
    for sx in (-1.1, 1.1):
        p_top = (sx, 0.0, 25.6)
        for p_end in ((sx, 14.8, 18.0), (sx, -10.8, 18.0)):
            add_strut(bm, p_top, p_end, 0.10, 2, segments=8)
    add_box(bm, (0, 11.2, 15.8), (2.4, 3.0, 1.85), 2, bevel_width=0.05)
    add_box(bm, (0, 12.75, 15.6), (1.6, 0.14, 0.8), 4)

    finalize_and_export(bm, "PortGantryCrane", mats, "port_gantry_crane.glb", uv_tile=0.14)


def build_port_containers_hq(bank):
    """资产 10：海港波纹肋板旧化错层集装箱簇"""
    pal = build_palette(bank)
    mats = [
        pal["cont_red"],   # 0
        pal["cont_blue"],  # 1
        pal["cont_amber"], # 2
        pal["cont_teal"],  # 3
        pal["steel_dark"], # 4
    ]
    bm = bmesh.new()

    def add_container(cx, cy, cz, rot_z, m_idx):
        r = (0, 0, rot_z)
        add_box(bm, (cx, cy, cz), (2.6, 12.0, 2.72), m_idx, rot_euler=r, bevel_width=0.04)
        rm = Euler(r, "XYZ").to_matrix()
        for sx in (-1.32, 1.32):
            for sz in (-1.34, 1.34):
                p = Vector((cx, cy, cz)) + (rm @ Vector((sx, 0, sz)))
                add_box(bm, tuple(p), (0.14, 12.16, 0.14), 4, rot_euler=r)
            for sy in (-6.02, 6.02):
                p = Vector((cx, cy, cz)) + (rm @ Vector((sx, sy, 0)))
                add_box(bm, tuple(p), (0.16, 0.16, 2.8), 4, rot_euler=r)

    add_container(-3.0, 0.0, 1.4, 0.02, 0)
    add_container(0.0, 0.4, 1.4, -0.01, 1)
    add_container(3.1, -0.3, 1.4, 0.03, 3)
    add_container(-2.9, 0.2, 4.22, -0.02, 2)
    add_container(0.1, 0.3, 4.22, 0.01, 0)
    add_container(-2.85, 0.15, 7.04, 0.03, 1)

    finalize_and_export(bm, "PortContainersHQ", mats, "port_containers_hq.glb", uv_tile=0.22)


def build_mountain_radar_base(bank):
    """资产 11：日本雾峰山谷 TPC 防卫队混凝土掩体雷达前哨 + 冷杉松树群（去赛博灯条，换写实 TPC 涂装）"""
    pal = build_palette(bank)
    mats = [
        pal["mountain_rock"],  # 0 山体岩礁
        pal["concrete_light"], # 1 TPC 混凝土掩体
        pal["steel_galv"],     # 2 镀锌抛物面天线与支撑架
        pal["pine_foliage"],   # 3 日本冷杉松针
        pal["pine_trunk"],     # 4 树干
        pal["beacon_red"],     # 5 警示红灯
        pal["guts_yellow"],    # 6 TPC 警戒黄标识带
        pal["glass_tint"],     # 7 瞭望暗窗
    ]
    bm = bmesh.new()
    rng = random.Random(606)

    # 棱角山岩基底
    add_rock_chunk(bm, (0, 0, 2.2), (12.5, 10.5, 5.2), rng, 0)
    add_rock_chunk(bm, (-5.2, 2.4, 1.8), (6.5, 5.8, 4.2), rng, 0)
    add_rock_chunk(bm, (5.4, -1.8, 1.6), (6.0, 5.5, 3.8), rng, 0)

    # TPC 浅灰混凝土掩体 + 瞭望深色宽窗 + 警戒黄线
    add_box(bm, (0, 0, 5.2), (7.2, 6.4, 2.7), 1, bevel_width=0.08)
    add_box(bm, (0, -3.22, 5.65), (4.4, 0.14, 0.62), 7)
    add_box(bm, (0, -3.22, 4.85), (6.4, 0.12, 0.24), 6)
    add_cylinder(bm, (0, 0, 8.2), 1.85, 3.6, segments=14, mat_idx=1, r2=1.48)
    # 雷达锅（带背撑）
    add_cylinder(bm, (0, -0.4, 11.4), 2.9, 0.45, segments=18, mat_idx=2, rot_euler=(1.12, 0, 0), r2=0.85)
    add_cylinder(bm, (0, -1.6, 12.1), 0.12, 2.2, segments=8, mat_idx=2, rot_euler=(1.12, 0, 0))
    add_cylinder(bm, (0, -2.5, 12.5), 0.22, 0.32, segments=10, mat_idx=5)

    tree_spots = [(-6.8, -3.6, 1.1), (-8.4, 1.2, 1.3), (7.2, 2.6, 1.25), (6.5, -4.4, 0.95), (-4.2, 5.6, 1.15), (3.8, 5.4, 1.0)]
    for tx, ty, sc in tree_spots:
        add_cylinder(bm, (tx, ty, 1.5 * sc), 0.28 * sc, 3.0 * sc, segments=8, mat_idx=4, r2=0.14 * sc)
        for tier in range(3):
            z = (2.6 + tier * 1.45) * sc
            r1 = (2.1 - tier * 0.45) * sc
            add_cylinder(bm, (tx, ty, z), r1, 2.3 * sc, segments=9, mat_idx=3, r2=0.06)

    finalize_and_export(bm, "MountainRadarBase", mats, "mountain_radar_base.glb", uv_tile=0.16)


def build_volcano_basalt_spire(bank):
    """资产 12：火山六棱柱状节理玄武岩巨岩簇 + 炽热熔岩裂隙"""
    pal = build_palette(bank)
    mats = [
        pal["basalt_rock"], # 0
        pal["lava_crack"],  # 1
    ]
    bm = bmesh.new()
    rng = random.Random(707)

    columns = [
        (0.0, 0.0, 2.6, 15.5, 0.05, -0.04),
        (-2.8, 1.2, 2.1, 11.2, 0.14, 0.08),
        (2.6, 1.5, 2.0, 10.4, -0.12, 0.06),
        (-1.8, -2.6, 1.9, 8.8, 0.1, -0.12),
        (2.4, -2.2, 2.2, 7.6, -0.14, -0.08),
        (-4.6, -0.8, 1.6, 6.2, 0.18, 0.1),
        (4.4, 0.2, 1.7, 5.8, -0.16, 0.12),
    ]
    for cx, cy, rad, h, rx, ry in columns:
        add_cylinder(bm, (cx, cy, h * 0.48), rad, h, segments=6, mat_idx=0, rot_euler=(rx, ry, rng.uniform(0, 1)), r2=rad * 0.72)

    for ang in (0.3, 1.6, 2.9, 4.4, 5.5):
        px, py = math.cos(ang) * 2.8, math.sin(ang) * 2.4
        add_box(bm, (px, py, 1.8), (0.38, 3.6, 2.2), 1, rot_euler=(0.15, 0.1, ang))

    for _ in range(14):
        ang = rng.uniform(0, math.pi * 2)
        dist = rng.uniform(2.6, 6.2)
        sz = rng.uniform(1.0, 2.4)
        add_rock_chunk(bm, (math.cos(ang) * dist, math.sin(ang) * dist, sz * 0.4), (sz * 1.4, sz * 1.3, sz), rng, 0)

    finalize_and_export(bm, "VolcanoBasaltSpire", mats, "volcano_basalt_spire.glb", uv_tile=0.14)


def main():
    with tempfile.TemporaryDirectory() as tmp_dir:
        for fn in (
            build_tower_glass_hq,
            build_tower_cyber_neon,
            build_building_ruined_hq,
            build_overpass_broken,
            build_rubble_cluster_hq,
            build_street_props_hq,
            build_guts_vehicle_wreck,
            build_tokyo_pylon_hq,
            build_port_gantry_crane,
            build_port_containers_hq,
            build_mountain_radar_base,
            build_volcano_basalt_spire,
        ):
            clear_scene()
            bank = build_tex_bank(tmp_dir)
            fn(bank)
    print("=== ALL 12 SHOWA / TIGA-DYNA TOKUSATSU ARENA ASSETS EXPORTED ===")


if __name__ == "__main__":
    main()
