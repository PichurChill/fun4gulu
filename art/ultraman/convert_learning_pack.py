"""
Blender 5.2 无头脚本：将奥特曼高清学习包中的盖亚 V2、布莱泽、罗索、布鲁 PMX 模型
批量转换为游戏标准高保真 GLB，并同步渲染昭和剧照风格半身胸像 WebP。

尺寸与朝向契约：
- 模型底面严格贴合 Blender Z = 0（导出 export_yup=True 后对应 Three.js Y = 0），水平中心对齐原点 (0, 0)
- 总高归一化至 3.1m（与 tiga.glb / zero.glb / dyna.glb / zeta.glb 完全一致）
- 正面朝向 Blender -Y（导出 Y-Up GLB 后对应 Three.js +Z，front facingYaw = 0）
- 统一 51 骨 `ultraBones` 骨架（含双锁骨、30 根 3 节指骨、双脚尖与 `bone_tips` 自定义属性）

输出资产：
- ui/public/models/ultraman/gaia.glb    （リンドウ式ガイア V2）
- ui/public/models/ultraman/blazar.glb  （れもんしばい式ウルトラマンブレーザー 2.0）
- ui/public/models/ultraman/rosso.glb   （れもんしばい式ウルトラマンロッソ 烈火形态）
- ui/public/models/ultraman/blu.glb     （れもんしばい式ウルトラマンブル 跃水形态）
- ui/public/images/ultraman/roster/{gaia,blazar,rosso,blu}.webp （400x280 透明底胸像）
"""
import math
import os
import struct
import tempfile
import unicodedata
import bpy
import numpy as np
from mathutils import Vector

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(BASE_DIR, "../.."))
PACK_ROOT = os.environ.get("ULTRA_PACK_ROOT", os.path.join(REPO_ROOT, "资源/奥特曼高清学习包"))
OUT_MODEL_DIR = os.path.join(REPO_ROOT, "ui/public/models/ultraman")
OUT_ROSTER_DIR = os.path.join(REPO_ROOT, "ui/public/images/ultraman/roster")

MAX_TEX_DIM = 1024

# 统一 MMD 骨骼 -> 游戏标准 ultraBones 骨名映射（覆盖リンドウ式与れもんしばい式）
PMX_TO_STD_BONE = {
    "下半身": "hip",
    "上半身": "spineLower",
    "上半身１ーA": "spineLower",
    "上半身１ーB": "spineLower",
    "上半身１ーC": "spineChest",
    "上半身１ーD": "spineChest",
    "上半身2": "spineChest",
    "上半身2先": "spineChest",
    "首": "neckUpper",
    "頭": "head",
    # 双臂与扭转/肩甲/袖口辅助骨
    "左肩": "Collar_L",
    "左肩パッド": "UpperArm_L",
    "左腕": "UpperArm_L",
    "左腕捩": "UpperArm_L",
    "左腕捩1": "UpperArm_L",
    "左腕捩2": "UpperArm_L",
    "左腕捩3": "UpperArm_L",
    "左ひじ": "LowerArm_L",
    "左手捩": "LowerArm_L",
    "左手捩1": "LowerArm_L",
    "左手捩2": "LowerArm_L",
    "左手捩3": "LowerArm_L",
    "左袖": "LowerArm_L",
    "左手首": "Hand_L",
    "右肩": "Collar_R",
    "右肩パッド": "UpperArm_R",
    "右腕": "UpperArm_R",
    "右腕捩": "UpperArm_R",
    "右腕捩1": "UpperArm_R",
    "右腕捩2": "UpperArm_R",
    "右腕捩3": "UpperArm_R",
    "右ひじ": "LowerArm_R",
    "右手捩": "LowerArm_R",
    "右手捩1": "LowerArm_R",
    "右手捩2": "LowerArm_R",
    "右手捩3": "LowerArm_R",
    "右袖": "LowerArm_R",
    "右手首": "Hand_R",
    # 双腿（兼容リンドウ式直连与れもんしばい式 D 变形骨）
    "左足": "Thigh_L",
    "左足D": "Thigh_L",
    "左ひざ": "Shin_L",
    "左ひざD": "Shin_L",
    "左足首": "Foot_L",
    "左足首D": "Foot_L",
    "左足先EX": "Toe_L",
    "右足": "Thigh_R",
    "右足D": "Thigh_R",
    "右ひざ": "Shin_R",
    "右ひざD": "Shin_R",
    "右足首": "Foot_R",
    "右足首D": "Foot_R",
    "右足先EX": "Toe_R",
    # 30 根 3 节指骨（兼容半角 0 与全角 ０）
    "左親指0": "Thumb1_L", "左親指０": "Thumb1_L", "左親指１": "Thumb2_L", "左親指２": "Thumb3_L",
    "左人指１": "Index1_L", "左人指２": "Index2_L", "左人指３": "Index3_L",
    "左中指１": "Mid1_L",   "左中指２": "Mid2_L",   "左中指３": "Mid3_L",
    "左薬指１": "Ring1_L",  "左薬指２": "Ring2_L",  "左薬指３": "Ring3_L",
    "左小指１": "Pinky1_L", "左小指２": "Pinky2_L", "左小指３": "Pinky3_L",
    "右親指0": "Thumb1_R", "右親指０": "Thumb1_R", "右親指１": "Thumb2_R", "右親指２": "Thumb3_R",
    "右人指１": "Index1_R", "右人指２": "Index2_R", "右人指３": "Index3_R",
    "右中指１": "Mid1_R",   "右中指２": "Mid2_R",   "右中指３": "Mid3_R",
    "右薬指１": "Ring1_R",  "右薬指２": "Ring2_R",  "右薬指３": "Ring3_R",
    "右小指１": "Pinky1_R", "右小指２": "Pinky2_R", "右小指３": "Pinky3_R",
}


def resolve_nfc_path(root: str, rel: str) -> str:
    """兼容 Windows 反斜杠与 macOS NFD 文件名规范化解析路径"""
    cur = root
    norm_rel = rel.replace("\\", "/")
    for part in norm_rel.split("/"):
        if not part or part == ".":
            continue
        target = unicodedata.normalize("NFC", part)
        direct = os.path.join(cur, part)
        if os.path.exists(direct):
            cur = direct
            continue
        found = None
        for item in os.listdir(cur):
            if unicodedata.normalize("NFC", item) == target:
                found = os.path.join(cur, item)
                break
        if found is None:
            raise FileNotFoundError(f"找不到路径节点 {part!r} (位于 {cur})")
        cur = found
    return cur


def parse_pmx(path: str):
    """完整解析 PMX 2.0 顶点、法线、UV、蒙皮权重、三角形、材质与骨骼"""
    with open(path, "rb") as f:
        sig = f.read(4)
        if sig != b"PMX ":
            raise ValueError(f"非法 PMX 文件头: {sig!r}")
        _ver = struct.unpack("<f", f.read(4))[0]
        g_cnt = struct.unpack("<B", f.read(1))[0]
        g = list(f.read(g_cnt))
        enc = "utf-16-le" if g[0] == 0 else "utf-8"
        add_uv, v_sz, t_sz, m_sz, b_sz = g[1:6]

        def read_text() -> str:
            n = struct.unpack("<i", f.read(4))[0]
            return f.read(n).decode(enc, errors="replace")

        def read_idx(sz: int, unsigned: bool = False) -> int:
            if sz == 1:
                return struct.unpack("<B" if unsigned else "<b", f.read(1))[0]
            if sz == 2:
                return struct.unpack("<H" if unsigned else "<h", f.read(2))[0]
            return struct.unpack("<i", f.read(4))[0]

        read_text(); read_text(); read_text(); read_text()
        v_cnt = struct.unpack("<i", f.read(4))[0]
        verts, normals, uvs, weights = [], [], [], []
        for _ in range(v_cnt):
            x, y, z, nx, ny, nz, u, v = struct.unpack("<8f", f.read(32))
            if add_uv > 0:
                f.read(16 * add_uv)
            wt = struct.unpack("<B", f.read(1))[0]
            w_list = []
            if wt == 0:
                b0 = read_idx(b_sz)
                if b0 >= 0:
                    w_list.append((b0, 1.0))
            elif wt == 1:
                b0, b1 = read_idx(b_sz), read_idx(b_sz)
                w0 = struct.unpack("<f", f.read(4))[0]
                if b0 >= 0 and w0 > 1e-6:
                    w_list.append((b0, w0))
                if b1 >= 0 and (1.0 - w0) > 1e-6:
                    w_list.append((b1, 1.0 - w0))
            elif wt in (2, 4):
                bs = [read_idx(b_sz) for _ in range(4)]
                ws = struct.unpack("<4f", f.read(16))
                for b, w in zip(bs, ws):
                    if b >= 0 and w > 1e-6:
                        w_list.append((b, w))
            elif wt == 3:
                b0, b1 = read_idx(b_sz), read_idx(b_sz)
                w0 = struct.unpack("<f", f.read(4))[0]
                f.read(36)
                if b0 >= 0 and w0 > 1e-6:
                    w_list.append((b0, w0))
                if b1 >= 0 and (1.0 - w0) > 1e-6:
                    w_list.append((b1, 1.0 - w0))
            f.read(4)
            verts.append((x, y, z))
            normals.append((nx, ny, nz))
            uvs.append((u, v))
            weights.append(w_list)

        i_cnt = struct.unpack("<i", f.read(4))[0]
        indices = [read_idx(v_sz, unsigned=True) for _ in range(i_cnt)]
        tex_cnt = struct.unpack("<i", f.read(4))[0]
        textures = [read_text() for _ in range(tex_cnt)]

        mat_cnt = struct.unpack("<i", f.read(4))[0]
        materials = []
        cursor = 0
        for _ in range(mat_cnt):
            mn = read_text(); read_text()
            diff = struct.unpack("<4f", f.read(16))
            f.read(12 + 4 + 12 + 1 + 20)
            tex_i = read_idx(t_sz); read_idx(t_sz); f.read(1)
            tf = struct.unpack("<B", f.read(1))[0]
            if tf == 1:
                f.read(1)
            else:
                read_idx(t_sz)
            read_text()
            fcnt = struct.unpack("<i", f.read(4))[0]
            materials.append({
                "name": mn,
                "diffuse": diff,
                "texture": textures[tex_i] if 0 <= tex_i < len(textures) else None,
                "index_start": cursor,
                "index_count": fcnt,
            })
            cursor += fcnt

        bone_cnt = struct.unpack("<i", f.read(4))[0]
        bones = []
        for idx in range(bone_cnt):
            bn = read_text(); read_text()
            pos = struct.unpack("<3f", f.read(12))
            parent = read_idx(b_sz); f.read(4)
            flag = struct.unpack("<H", f.read(2))[0]
            if flag & 0x0001:
                read_idx(b_sz)
            else:
                f.read(12)
            if (flag & 0x0100) or (flag & 0x0200):
                read_idx(b_sz); f.read(4)
            if flag & 0x0400:
                f.read(12)
            if flag & 0x0800:
                f.read(24)
            if flag & 0x2000:
                f.read(4)
            if flag & 0x0020:
                read_idx(b_sz); f.read(8)
                lcnt = struct.unpack("<i", f.read(4))[0]
                for _ in range(lcnt):
                    read_idx(b_sz)
                    if struct.unpack("<B", f.read(1))[0]:
                        f.read(24)
            bones.append({"idx": idx, "name": bn, "pos": pos, "parent": parent})

    return {
        "verts": verts,
        "normals": normals,
        "uvs": uvs,
        "weights": weights,
        "indices": indices,
        "materials": materials,
        "bones": bones,
    }


# ---------- 纯 numpy 图像处理工具 ----------

def load_rgba_array(pmx_dir: str, rel_filename: str, max_dim: int = MAX_TEX_DIM) -> np.ndarray:
    path = resolve_nfc_path(pmx_dir, rel_filename)
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    if max(w, h) > max_dim:
        ratio = max_dim / float(max(w, h))
        nw = max(16, int(round(w * ratio)))
        nh = max(16, int(round(h * ratio)))
        img.scale(nw, nh)
        w, h = img.size
    arr = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(img)
    return arr


def make_blender_image(name: str, rgba: np.ndarray, tmp_dir: str, colorspace: str = "sRGB") -> bpy.types.Image:
    h, w, _ = rgba.shape
    tmp_img = bpy.data.images.new(name=f"_tmp_{name}", width=w, height=h, alpha=True, float_buffer=False)
    tmp_img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    out_path = os.path.join(tmp_dir, f"{name}.png")
    tmp_img.filepath_raw = out_path
    tmp_img.file_format = "PNG"
    tmp_img.save()
    bpy.data.images.remove(tmp_img)

    img = bpy.data.images.load(out_path, check_existing=False)
    img.name = name
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    img.pack()
    return img


def box_blur_2d(arr: np.ndarray, radius: int, passes: int = 2) -> np.ndarray:
    out = arr.astype(np.float32)
    if radius <= 0:
        return out
    k = 2 * radius + 1
    for _ in range(passes):
        p = np.pad(out, ((0, 0), (radius, radius)), mode="edge")
        cs = np.cumsum(np.pad(p, ((0, 0), (1, 0)), mode="constant"), axis=1)
        out = (cs[:, k:] - cs[:, :-k]) / k
        p = np.pad(out, ((radius, radius), (0, 0)), mode="edge")
        cs = np.cumsum(np.pad(p, ((1, 0), (0, 0)), mode="constant"), axis=0)
        out = (cs[k:, :] - cs[:-k, :]) / k
    return out


def height_to_normal_rgba(height_map: np.ndarray, strength: float = 2.0) -> np.ndarray:
    gx = np.roll(height_map, -1, axis=1) - np.roll(height_map, 1, axis=1)
    gy = np.roll(height_map, -1, axis=0) - np.roll(height_map, 1, axis=0)
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(height_map, dtype=np.float32)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    h, w = height_map.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = nx * inv * 0.5 + 0.5
    rgba[:, :, 1] = ny * inv * 0.5 + 0.5
    rgba[:, :, 2] = nz * inv * 0.5 + 0.5
    return rgba


def set_bsdf(bsdf, name: str, value):
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = value


def reset_mat(name: str):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
    return mat, nt, bsdf


def link_pbr_maps(nt, bsdf, img_albedo, img_orm=None, img_normal=None, normal_strength=0.4, img_emissive=None):
    if img_albedo is not None:
        t_c = nt.nodes.new("ShaderNodeTexImage"); t_c.image = img_albedo
        nt.links.new(t_c.outputs["Color"], bsdf.inputs["Base Color"])
    if img_orm is not None:
        t_o = nt.nodes.new("ShaderNodeTexImage"); t_o.image = img_orm
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t_o.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    if img_normal is not None:
        t_n = nt.nodes.new("ShaderNodeTexImage"); t_n.image = img_normal
        nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(t_n.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if img_emissive is not None:
        t_e = nt.nodes.new("ShaderNodeTexImage"); t_e.image = img_emissive
        nt.links.new(t_e.outputs["Color"], bsdf.inputs["Emission Color"])


def make_adaptive_pbr_mat(
    pmx_dir: str,
    rel_tex: str,
    mat_name: str,
    tmp_dir: str,
    is_armor: bool = False,
    dark_floor: float = 0.075,
    max_dim: int = MAX_TEX_DIM,
):
    """
    通用高保真奥特曼贴图 PBR 校色：
    - 忠实保留原贴图所有线描、不对称花纹与高光层次
    - 自动识别银灰金属区、炭黑暗甲区与彩色皮套区，生成对应粗糙度/金属度 ORM 贴图
    """
    src = load_rgba_array(pmx_dir, rel_tex, max_dim=max_dim)
    r, g, b = src[:, :, 0], src[:, :, 1], src[:, :, 2]
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    sat = max_c - min_c
    lum = (r + g + b) / 3.0

    is_dark = np.clip((0.18 - max_c) / 0.14, 0.0, 1.0)
    is_color = np.clip((sat - 0.14) / 0.20, 0.0, 1.0) * (1.0 - is_dark)
    is_silver = np.clip(1.0 - np.maximum(is_dark, is_color), 0.0, 1.0)

    rgb = src[:, :, :3].copy()
    # 银色区适度提亮并偏冷钛白，彩色区微增鲜明度，深黑区抬升底噪防死黑
    silver_rgb = np.clip(rgb * 1.08 + np.array([0.03, 0.04, 0.06], dtype=np.float32), 0.0, 0.96)
    color_rgb = np.clip(rgb * 1.05, 0.0, 0.96)
    dark_rgb = np.clip(rgb * 0.65 + dark_floor, dark_floor, 0.22)

    out_rgb = (
        is_silver[:, :, None] * silver_rgb
        + is_color[:, :, None] * color_rgb
        + is_dark[:, :, None] * dark_rgb
    )
    albedo = np.ones_like(src)
    albedo[:, :, :3] = np.clip(out_rgb, 0.0, 1.0)

    orm = np.ones_like(src)
    orm[:, :, 0] = 1.0
    if is_armor:
        orm[:, :, 1] = np.clip(is_silver * 0.22 + is_color * 0.26 + is_dark * 0.42, 0.16, 0.72)
        orm[:, :, 2] = np.clip(is_silver * 0.76 + is_color * 0.36 + is_dark * 0.28, 0.08, 0.88)
    else:
        orm[:, :, 1] = np.clip(is_silver * 0.28 + is_color * 0.40 + is_dark * 0.48, 0.20, 0.78)
        orm[:, :, 2] = np.clip(is_silver * 0.54 + is_color * 0.12 + is_dark * 0.18, 0.04, 0.82)

    tag = "".join(ch if ch.isalnum() else "_" for ch in mat_name.lower())
    img_a = make_blender_image(f"{tag}_albedo", albedo, tmp_dir, "sRGB")
    img_o = make_blender_image(f"{tag}_orm", orm, tmp_dir, "Non-Color")

    mat, nt, bsdf = reset_mat(mat_name)
    link_pbr_maps(nt, bsdf, img_a, img_o)
    if is_armor:
        set_bsdf(bsdf, "Coat Weight", 0.36)
        set_bsdf(bsdf, "Coat Roughness", 0.12)
    else:
        set_bsdf(bsdf, "Coat Weight", 0.16)
        set_bsdf(bsdf, "Coat Roughness", 0.30)
    return mat


def make_metal_mat(mat_name: str, base_rgba, roughness=0.22, metallic=0.80, coat=0.38):
    mat, _, bsdf = reset_mat(mat_name)
    set_bsdf(bsdf, "Base Color", base_rgba)
    set_bsdf(bsdf, "Roughness", roughness)
    set_bsdf(bsdf, "Metallic", metallic)
    set_bsdf(bsdf, "Coat Weight", coat)
    set_bsdf(bsdf, "Coat Roughness", 0.10)
    return mat


# ---------- 统一骨架与网格构建 ----------

def build_armature(pmx_bones: list[dict], arm_name: str, scale: float, min_y: float, cx: float, cz: float, *, thumb_segments=3):
    by_name = {b["name"]: b for b in pmx_bones}

    def pick_bone(*candidates: str) -> dict:
        for name in candidates:
            if name in by_name:
                return by_name[name]
        raise KeyError(f"{arm_name} 缺少关键骨骼候选: {candidates}")

    def pos_of(*candidates: str) -> Vector:
        p = pick_bone(*candidates)["pos"]
        return Vector(((p[0] - cx) * scale, (p[2] - cz) * scale, (p[1] - min_y) * scale))

    hip_head = pos_of("腰", "下半身")
    spine_lower = pos_of("上半身")
    spine_chest = pos_of("上半身2")
    neck = pos_of("首")
    head_p = pos_of("頭")
    head_tip = pos_of("頭先") if "頭先" in by_name else (head_p + Vector((0.0, 0.0, 0.35)))

    bone_specs = [
        ("hip", None, hip_head, spine_lower),
        ("spineLower", "hip", spine_lower, spine_chest),
        ("spineChest", "spineLower", spine_chest, neck),
        ("neckUpper", "spineChest", neck, head_p),
        ("head", "neckUpper", head_p, head_tip),
    ]

    for side, jp in (("L", "左"), ("R", "右")):
        thigh = pos_of(f"{jp}足", f"{jp}足D")
        shin = pos_of(f"{jp}ひざ", f"{jp}ひざD")
        foot = pos_of(f"{jp}足首", f"{jp}足首D")
        toe = pos_of(f"{jp}足先EX", f"{jp}つま先")
        bone_specs.extend([
            (f"Thigh_{side}", "hip", thigh, shin),
            (f"Shin_{side}", f"Thigh_{side}", shin, foot),
            (f"Foot_{side}", f"Shin_{side}", foot, toe),
            (f"Toe_{side}", f"Foot_{side}", toe, toe + Vector((0.0, -0.08, 0.0))),
        ])

    for side, jp in (("L", "左"), ("R", "右")):
        collar = pos_of(f"{jp}肩")
        upper = pos_of(f"{jp}腕")
        lower = pos_of(f"{jp}ひじ")
        hand = pos_of(f"{jp}手首")
        hand_tip = pos_of(f"{jp}中指１")
        bone_specs.extend([
            (f"Collar_{side}", "spineChest", collar, upper),
            (f"UpperArm_{side}", f"Collar_{side}", upper, lower),
            (f"LowerArm_{side}", f"UpperArm_{side}", lower, hand),
            (f"Hand_{side}", f"LowerArm_{side}", hand, hand_tip),
        ])
        finger_defs = [
            ("Thumb", [(f"{jp}親指0", f"{jp}親指０"), (f"{jp}親指１",), (f"{jp}親指２",)], (f"{jp}親指先",)),
            ("Index", [(f"{jp}人指１",), (f"{jp}人指２",), (f"{jp}人指３",)], (f"{jp}人差指先",)),
            ("Mid",   [(f"{jp}中指１",), (f"{jp}中指２",), (f"{jp}中指３",)], (f"{jp}中指先",)),
            ("Ring",  [(f"{jp}薬指１",), (f"{jp}薬指２",), (f"{jp}薬指３",)], (f"{jp}薬指先",)),
            ("Pinky", [(f"{jp}小指１",), (f"{jp}小指２",), (f"{jp}小指３",)], (f"{jp}小指先",)),
        ]
        for fname, seg_cands, tip_cands in finger_defs:
            first = 3 - thumb_segments if fname == "Thumb" else 0
            pts = [pos_of(*c) for c in seg_cands[first:]] + [pos_of(*tip_cands)]
            for i in range(first, 3):
                bname = f"{fname}{i + 1}_{side}"
                pname = f"Hand_{side}" if i == first else f"{fname}{i}_{side}"
                hp, tp = pts[i - first], pts[i - first + 1]
                if (tp - hp).length < 1e-4:
                    tp = hp + Vector((0.02 if side == "L" else -0.02, 0.0, -0.02))
                bone_specs.append((bname, pname, hp, tp))

    arm_data = bpy.data.armatures.new(arm_name)
    arm_obj = bpy.data.objects.new(arm_name, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    edit_bones = {}
    bone_tips_gltf = {}
    for bname, pname, hp, tp in bone_specs:
        eb = arm_data.edit_bones.new(bname)
        eb.head = hp
        eb.tail = tp
        if pname and pname in edit_bones:
            eb.parent = edit_bones[pname]
            eb.use_connect = False
        edit_bones[bname] = eb
        bone_tips_gltf[bname] = [round(float(tp.x), 5), round(float(tp.z), 5), round(float(-tp.y), 5)]

    bpy.ops.object.mode_set(mode="OBJECT")
    arm_obj["bone_tips"] = bone_tips_gltf
    return arm_obj


def collect_active_vertex_bounds(pmx: dict, skip_mats: set[str]):
    """仅基于保留材质的有效顶点计算包围盒，排除孤立废点对身高与接地的影响"""
    verts, indices = pmx["verts"], pmx["indices"]
    used = set()
    for m in pmx["materials"]:
        if m["name"] in skip_mats:
            continue
        start, count = m["index_start"], m["index_count"]
        for k in range(start, start + count, 3):
            i0, i1, i2 = indices[k], indices[k + 1], indices[k + 2]
            if i0 == i1 or i1 == i2 or i2 == i0:
                continue
            used.add(i0); used.add(i1); used.add(i2)
    xs = [verts[i][0] for i in used]
    ys = [verts[i][1] for i in used]
    zs = [verts[i][2] for i in used]
    min_y, max_y = min(ys), max(ys)
    cx = (min(xs) + max(xs)) * 0.5
    cz = (min(zs) + max(zs)) * 0.5
    return min_y, max_y, cx, cz


def build_mesh(
    pmx: dict,
    mesh_name: str,
    arm_obj: bpy.types.Object,
    mat_map: dict,
    skip_mats: set[str],
    scale: float,
    min_y: float,
    cx: float,
    cz: float,
):
    verts, normals, uvs, weights, indices = pmx["verts"], pmx["normals"], pmx["uvs"], pmx["weights"], pmx["indices"]
    pmx_bones = pmx["bones"]

    used_old, old_to_new, faces_new, face_slots = [], {}, [], []
    slot_mats, mat_to_slot = [], {}
    seen_tris = set()

    for m in pmx["materials"]:
        mn = m["name"]
        if mn in skip_mats:
            continue
        bl_mat = mat_map.get(mn)
        if bl_mat is None:
            raise ValueError(f"{mesh_name} 缺少 PMX 材质映射: {mn}")
        if bl_mat.name not in mat_to_slot:
            mat_to_slot[bl_mat.name] = len(slot_mats)
            slot_mats.append(bl_mat)
        s_idx = mat_to_slot[bl_mat.name]

        start, count = m["index_start"], m["index_count"]
        for k in range(start, start + count, 3):
            i0, i1, i2 = indices[k], indices[k + 1], indices[k + 2]
            if i0 == i1 or i1 == i2 or i2 == i0:
                continue
            key = tuple(sorted((i0, i1, i2)))
            if key in seen_tris:
                continue
            seen_tris.add(key)
            tri = []
            for ov in (i0, i2, i1):
                nv = old_to_new.get(ov)
                if nv is None:
                    nv = len(used_old)
                    old_to_new[ov] = nv
                    used_old.append(ov)
                tri.append(nv)
            faces_new.append(tuple(tri))
            face_slots.append(s_idx)

    bl_verts, bl_normals = [], []
    for ov in used_old:
        px, py, pz = verts[ov]
        bl_verts.append(((px - cx) * scale, (pz - cz) * scale, (py - min_y) * scale))
        nx, ny, nz = normals[ov]
        nv = Vector((nx, nz, ny))
        nv = nv.normalized() if nv.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
        bl_normals.append((nv.x, nv.y, nv.z))

    mesh = bpy.data.meshes.new(mesh_name)
    mesh.from_pydata(bl_verts, [], faces_new)
    mesh.update()
    for bm in slot_mats:
        mesh.materials.append(bm)
    mesh.polygons.foreach_set("material_index", face_slots)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    uv_layer = mesh.uv_layers.new(name="UVMap")
    uv_data = uv_layer.data
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            ov = used_old[mesh.loops[li].vertex_index]
            u, v = uvs[ov]
            uv_data[li].uv = (u, 1.0 - v)

    aligned = 0
    for poly in mesh.polygons:
        n_avg = Vector((0.0, 0.0, 0.0))
        for vi in poly.vertices:
            n_avg += Vector(bl_normals[vi])
        if poly.normal.dot(n_avg) > 0:
            aligned += 1
    ratio = aligned / max(1, len(mesh.polygons))
    if ratio < 0.85:
        raise RuntimeError(f"{mesh_name} 面绕序与法线一致性过低: {ratio:.3f}")

    mesh.normals_split_custom_set_from_vertices(bl_normals)
    mesh.update()

    obj = bpy.data.objects.new(mesh_name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    bone_idx_to_std = {b["idx"]: PMX_TO_STD_BONE[b["name"]] for b in pmx_bones if b["name"] in PMX_TO_STD_BONE}
    vgroups = {s: obj.vertex_groups.new(name=s) for s in set(bone_idx_to_std.values())}

    unmapped = set()
    for nv, ov in enumerate(used_old):
        acc = {}
        for b_idx, w in weights[ov]:
            sn = bone_idx_to_std.get(b_idx)
            if not sn:
                unmapped.add(pmx_bones[b_idx]["name"])
                continue
            acc[sn] = acc.get(sn, 0.0) + w
        tw = sum(acc.values())
        if tw > 1e-6:
            for sn, w in acc.items():
                vgroups[sn].add([nv], w / tw, "REPLACE")
    if unmapped:
        raise RuntimeError(f"{mesh_name} 存在未映射带权重骨骼: {sorted(unmapped)}")
    return obj


def export_glb(out_path: str):
    bpy.context.view_layer.update()
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=90,
        export_skins=True,
        export_animations=False,
        export_extras=True,
        export_attributes=True,
    )


def render_roster_portrait(out_webp: str):
    """使用与现有 roster 胸像一致的 400x280 透明底柔和布光渲染半身像"""
    scene = bpy.context.scene
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        try:
            scene.render.engine = eng
            break
        except Exception:
            continue

    scene.render.resolution_x = 400
    scene.render.resolution_y = 280
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.quality = 90
    for vt in ("AgX", "Filmic", "Standard"):
        try:
            scene.view_settings.view_transform = vt
            break
        except Exception:
            continue
    scene.view_settings.exposure = -0.15

    world = bpy.data.worlds.new("RosterWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.72, 0.76, 0.84, 1.0)
        bg.inputs[1].default_value = 0.65

    # 三点柔和摄影棚光（保留银色面具雕塑明暗，不过曝）
    lights = [
        ("KeyLight", "AREA", (1.8, -2.8, 3.6), (math.radians(66), 0.0, math.radians(32)), 75.0, (1.0, 0.97, 0.94)),
        ("FillLight", "AREA", (-2.2, -2.0, 2.6), (math.radians(78), 0.0, math.radians(-46)), 36.0, (0.86, 0.92, 1.0)),
        ("RimLight", "AREA", (0.0, 2.4, 3.6), (math.radians(62), 0.0, math.radians(180)), 48.0, (0.95, 0.98, 1.0)),
    ]
    for lname, ltype, loc, rot, energy, col in lights:
        ld = bpy.data.lights.new(lname, type=ltype)
        ld.energy = energy
        ld.color = col
        ld.size = 2.6
        lo = bpy.data.objects.new(lname, ld)
        lo.location = loc
        lo.rotation_euler = rot
        bpy.context.collection.objects.link(lo)

    cam_data = bpy.data.cameras.new("RosterCam")
    cam_data.lens = 54.0
    cam_obj = bpy.data.objects.new("RosterCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    # 对准胸肩与完整头冠：模型高 3.1m，焦点 z=2.55m，留出头角上方安全留白
    target = Vector((0.0, 0.0, 2.54))
    cam_pos = Vector((0.38, -2.42, 2.74))
    cam_obj.location = cam_pos
    direction = target - cam_pos
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    os.makedirs(os.path.dirname(out_webp), exist_ok=True)
    scene.render.filepath = out_webp
    bpy.ops.render.render(write_still=True)


# ---------- 1. 盖亚奥特曼 V2 (gaia.glb) ----------

def build_gaia_materials(pmx_dir: str, tmp_dir: str):
    mats = {}

    # 1. 主贴图 テクスチャ１.png（大地深红 + 冷钛银，含接缝微凹槽法线）
    tex1 = load_rgba_array(pmx_dir, "テクスチャ１.png")
    r, g, b = tex1[:, :, 0], tex1[:, :, 1], tex1[:, :, 2]
    w_red = np.clip((r - np.maximum(g, b) - 0.14) / 0.22, 0.0, 1.0)
    w_silver = np.clip(1.0 - w_red, 0.0, 1.0)

    col_red = np.array([0.74, 0.10, 0.11], dtype=np.float32)     # 盖亚经典大地深红
    col_silver = np.array([0.85, 0.88, 0.92], dtype=np.float32)  # 亮冷钛银
    base_rgb = w_red[:, :, None] * col_red + w_silver[:, :, None] * col_silver

    label = (w_red > 0.5).astype(np.int32)
    seam = np.zeros(r.shape, dtype=np.float32)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        seam = np.maximum(seam, (label != np.roll(np.roll(label, dy, axis=0), dx, axis=1)).astype(np.float32))
    seam_groove = np.clip(box_blur_2d(seam, radius=2, passes=2) * 1.8, 0.0, 1.0)
    seam_ao = np.clip(1.0 - seam_groove * 0.12, 0.84, 1.0)

    suit_albedo = np.ones_like(tex1)
    suit_albedo[:, :, :3] = np.clip(base_rgb * seam_ao[:, :, None], 0.0, 1.0)
    img_suit = make_blender_image("gaia_suit_albedo", suit_albedo, tmp_dir, "sRGB")
    img_suit_n = make_blender_image("gaia_suit_normal", height_to_normal_rgba(-seam_groove * 0.18, strength=1.8), tmp_dir, "Non-Color")

    suit_orm = np.ones_like(tex1)
    suit_orm[:, :, 0] = seam_ao
    suit_orm[:, :, 1] = np.clip(w_silver * 0.26 + w_red * 0.40 + seam_groove * 0.10, 0.18, 0.85)
    suit_orm[:, :, 2] = np.clip(w_silver * 0.56 + w_red * 0.08, 0.02, 0.85)
    img_suit_orm = make_blender_image("gaia_suit_orm", suit_orm, tmp_dir, "Non-Color")

    mask_orm = np.ones_like(tex1)
    mask_orm[:, :, 0] = seam_ao
    mask_orm[:, :, 1] = np.clip(w_silver * 0.21 + w_red * 0.26, 0.14, 0.80)
    mask_orm[:, :, 2] = np.clip(w_silver * 0.80 + w_red * 0.32, 0.10, 0.90)
    img_mask_orm = make_blender_image("gaia_mask_orm", mask_orm, tmp_dir, "Non-Color")

    mat_suit, nt, bsdf = reset_mat("Gaia body suit")
    link_pbr_maps(nt, bsdf, img_suit, img_suit_orm, img_suit_n, 0.28)
    set_bsdf(bsdf, "Coat Weight", 0.16); set_bsdf(bsdf, "Coat Roughness", 0.28)

    mat_mask, nt, bsdf = reset_mat("Gaia head mask")
    link_pbr_maps(nt, bsdf, img_suit, img_mask_orm, img_suit_n, 0.24)
    set_bsdf(bsdf, "Coat Weight", 0.38); set_bsdf(bsdf, "Coat Roughness", 0.11)

    # 2. V2 黑金胸甲贴图 テクスチャ２.png（上半 24K 金 + 下半碳黑亮甲）
    tex2 = load_rgba_array(pmx_dir, "テクスチャ２.png")
    t2_lum = tex2[:, :, :3].mean(axis=2)
    is_blk = np.clip((0.18 - t2_lum) / 0.12, 0.0, 1.0)
    is_gold = 1.0 - is_blk
    col_gold = np.array([0.96, 0.76, 0.24], dtype=np.float32)
    col_blk = np.array([0.07, 0.08, 0.10], dtype=np.float32)
    t2_out = np.ones_like(tex2)
    t2_out[:, :, :3] = is_gold[:, :, None] * col_gold + is_blk[:, :, None] * col_blk
    t2_orm = np.ones_like(tex2)
    t2_orm[:, :, 0] = 1.0
    t2_orm[:, :, 1] = np.clip(is_gold * 0.20 + is_blk * 0.28, 0.15, 0.65)
    t2_orm[:, :, 2] = np.clip(is_gold * 0.88 + is_blk * 0.35, 0.15, 0.94)
    img_t2 = make_blender_image("gaia_v2_armor_albedo", t2_out, tmp_dir, "sRGB")
    img_t2_orm = make_blender_image("gaia_v2_armor_orm", t2_orm, tmp_dir, "Non-Color")

    mat_v2_gold, nt, bsdf = reset_mat("Gaia gold protector")
    link_pbr_maps(nt, bsdf, img_t2, img_t2_orm)
    set_bsdf(bsdf, "Coat Weight", 0.42); set_bsdf(bsdf, "Coat Roughness", 0.10)

    # 3. 手部贴图 hand.png
    mat_hand = make_adaptive_pbr_mat(pmx_dir, "hand.png", "Gaia hands", tmp_dir, is_armor=False)

    # 4. 纯黑眼底槽
    mat_hole, _, bsdf = reset_mat("Gaia eye rim")
    set_bsdf(bsdf, "Base Color", (0.04, 0.04, 0.06, 1.0))
    set_bsdf(bsdf, "Roughness", 0.45); set_bsdf(bsdf, "Metallic", 0.25)

    # 5. 盖亚暖金白发光复眼 (Gaia eyes)
    mat_eye, _, bsdf = reset_mat("Gaia eyes")
    set_bsdf(bsdf, "Base Color", (1.0, 0.96, 0.80, 1.0))
    set_bsdf(bsdf, "Emission Color", (1.0, 0.93, 0.72, 1.0))
    set_bsdf(bsdf, "Emission Strength", 1.10)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.04)
    set_bsdf(bsdf, "Coat Weight", 1.0); set_bsdf(bsdf, "Coat Roughness", 0.04)

    # 6. 盖亚生命计时器 (Gaia color timer)
    ct_src = load_rgba_array(pmx_dir, "CT灰.png")
    ct_lum = ct_src[:, :, :3].mean(axis=2)
    ct_bright = np.clip(0.55 + ct_lum * 0.55, 0.38, 1.0)
    ct_col = np.ones_like(ct_src)
    ct_col[:, :, 0] = ct_bright * 0.82; ct_col[:, :, 1] = ct_bright * 0.95; ct_col[:, :, 2] = ct_bright
    img_ct = make_blender_image("gaia_timer_albedo", ct_col, tmp_dir, "sRGB")
    img_ct_n = make_blender_image("gaia_timer_normal", height_to_normal_rgba(ct_lum * 0.42, strength=2.4), tmp_dir, "Non-Color")

    mat_timer, nt, bsdf = reset_mat("Gaia color timer")
    link_pbr_maps(nt, bsdf, img_ct, None, img_ct_n, 0.58)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.08)
    set_bsdf(bsdf, "Emission Color", (0.20, 0.86, 1.0, 1.0)); set_bsdf(bsdf, "Emission Strength", 1.48)
    set_bsdf(bsdf, "Coat Weight", 1.0); set_bsdf(bsdf, "Coat Roughness", 0.04)

    mats.update({
        "手": mat_hand,
        "マスク": mat_mask,
        "目": mat_eye,
        "のぞき穴": mat_hole,
        "金パーツ": mat_v2_gold,
        "体": mat_suit,
        "プロテクター": mat_v2_gold,
        "新規材質1": mat_v2_gold,
        "CT": mat_timer,
    })
    return mats


# ---------- 2. 布莱泽奥特曼 (blazar.glb) ----------

def build_blazar_materials(pmx_dir: str, tmp_dir: str):
    mats = {}

    mat_face = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/顔.jpg", "Blazar head mask", tmp_dir, is_armor=True, max_dim=512)
    mat_body = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/ボディ2.jpg", "Blazar body suit", tmp_dir, is_armor=False, dark_floor=0.08, max_dim=1024)
    mat_prot = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/プロテクタ.jpg", "Blazar chest armor", tmp_dir, is_armor=True, dark_floor=0.08, max_dim=768)
    mat_prot2 = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/身体プロテクタ２.jpg", "Blazar body armor", tmp_dir, is_armor=True, dark_floor=0.08, max_dim=768)
    mat_boots = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/靴.jpg", "Blazar boots", tmp_dir, is_armor=True, dark_floor=0.08, max_dim=512)
    mat_hand_l = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/左手.jpg", "Blazar hand L", tmp_dir, is_armor=False, dark_floor=0.08, max_dim=512)
    mat_hand_r = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/手.jpg", "Blazar hand R", tmp_dir, is_armor=False, dark_floor=0.08, max_dim=512)

    # 共享発光贴图 目ーCTー発光.jpg（包含左脸银河蓝水晶、眼睛、圆形计时器）
    glow_src = load_rgba_array(pmx_dir, "テクスチャ/目ーCTー発光.jpg", max_dim=768)
    img_glow = make_blender_image("blazar_glow_albedo", glow_src, tmp_dir, "sRGB")

    # 左半脸发光银河蓝水晶 (Blazar forehead crystal)
    mat_crystal, nt, bsdf = reset_mat("Blazar forehead crystal")
    link_pbr_maps(nt, bsdf, img_glow, None, None, 0.0, img_glow)
    set_bsdf(bsdf, "Roughness", 0.08); set_bsdf(bsdf, "Metallic", 0.14)
    set_bsdf(bsdf, "Emission Strength", 1.38)
    set_bsdf(bsdf, "Coat Weight", 1.0); set_bsdf(bsdf, "Coat Roughness", 0.04)

    # 布莱泽发光复眼 (Blazar eyes)
    mat_eye, nt, bsdf = reset_mat("Blazar eyes")
    link_pbr_maps(nt, bsdf, img_glow, None, None, 0.0, img_glow)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.06)
    set_bsdf(bsdf, "Emission Strength", 1.15)
    set_bsdf(bsdf, "Coat Weight", 1.0); set_bsdf(bsdf, "Coat Roughness", 0.04)

    # 布莱泽彩色计时器 (Blazar color timer)
    mat_timer, nt, bsdf = reset_mat("Blazar color timer")
    link_pbr_maps(nt, bsdf, img_glow, None, None, 0.0, img_glow)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.08)
    set_bsdf(bsdf, "Emission Strength", 1.45)
    set_bsdf(bsdf, "Coat Weight", 1.0); set_bsdf(bsdf, "Coat Roughness", 0.04)

    mats.update({
        "顔": mat_face,
        "顔２": mat_face,
        "顔発光": mat_crystal,
        "目": mat_eye,
        "ボディ": mat_body,
        "ねじれ": mat_body,
        "靴": mat_boots,
        "胸プロテクタ": mat_prot,
        "肩パッド": mat_prot,
        "身体プロテクタ2+胸膝": mat_prot2,
        "身体プロテクタ2": mat_prot2,
        "腰": mat_prot2,
        "カラータイマー": mat_timer,
        "背びれ": mat_hand_r,
        "左手": mat_hand_l,
        "右手": mat_hand_r,
    })
    return mats


# ---------- 3. 罗索奥特曼·烈火形态 (rosso.glb) ----------

def build_rosso_materials(pmx_dir: str, tmp_dir: str):
    mats = {}

    mat_silver = make_metal_mat("Rosso silver armor", (0.84, 0.87, 0.91, 1.0), roughness=0.22, metallic=0.78)
    mat_gold = make_metal_mat("Rosso gold armor", (0.95, 0.76, 0.28, 1.0), roughness=0.20, metallic=0.88)

    mat_body = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/ロッソ/ロッソフレイムボディ.jpg", "Rosso body suit", tmp_dir, is_armor=False, max_dim=1024)
    mat_face = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/ロッソ/ロッソ顔.jpg", "Rosso head face", tmp_dir, is_armor=True, max_dim=512)
    mat_head = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/ロッソ/ロッソフレイム頭.jpg", "Rosso head crest", tmp_dir, is_armor=True, max_dim=512)
    mat_chest = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/胸アーマーフレイム.jpg", "Rosso chest element", tmp_dir, is_armor=True, max_dim=512)
    mat_chest2 = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/胸アーマー2.jpg", "Rosso chest dark", tmp_dir, is_armor=True, max_dim=512)
    mat_shoulder = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/肩パッド.jpg", "Rosso shoulder pad", tmp_dir, is_armor=True, max_dim=512)
    mat_arm = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/腕パッドフレイム.jpg", "Rosso arm pad", tmp_dir, is_armor=True, max_dim=512)
    mat_shin = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/脛パッドフレイム.jpg", "Rosso shin pad", tmp_dir, is_armor=True, max_dim=512)
    mat_deco = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/装飾フレイム.jpg", "Rosso flame deco", tmp_dir, is_armor=True, max_dim=512)
    mat_boots = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/靴.jpg", "Rosso boots", tmp_dir, is_armor=True, max_dim=512)
    mat_hands = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/グレー.jpg", "Rosso hands", tmp_dir, is_armor=False, max_dim=256)

    # 罗索复眼 (Rosso eyes)
    eye_src = load_rgba_array(pmx_dir, "テクスチャ/ロッソ/ロッソ目.jpg", max_dim=512)
    eye_col = np.ones_like(eye_src)
    eye_col[:, :, :3] = np.clip(eye_src[:, :, :3] * 1.08 + 0.04, 0.0, 1.0)
    img_eye = make_blender_image("rosso_eye_albedo", eye_col, tmp_dir, "sRGB")
    mat_eye, nt, bsdf = reset_mat("Rosso eyes")
    link_pbr_maps(nt, bsdf, img_eye, None, None, 0.0, img_eye)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.04)
    set_bsdf(bsdf, "Emission Strength", 1.15); set_bsdf(bsdf, "Coat Weight", 1.0)

    # 罗索彩色计时器 (Rosso color timer)
    ct_src = load_rgba_array(pmx_dir, "テクスチャ/カラータイマー青.jpg", max_dim=512)
    img_ct = make_blender_image("rosso_timer_albedo", ct_src, tmp_dir, "sRGB")
    mat_timer, nt, bsdf = reset_mat("Rosso color timer")
    link_pbr_maps(nt, bsdf, img_ct, None, None, 0.0, img_ct)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.08)
    set_bsdf(bsdf, "Emission Color", (0.20, 0.88, 1.0, 1.0))
    set_bsdf(bsdf, "Emission Strength", 1.45); set_bsdf(bsdf, "Coat Weight", 1.0)

    mats.update({
        "ロッソボディ": mat_body,
        "靴": mat_boots,
        "ロッソ顔": mat_face,
        "ロッソ顔金": mat_gold,
        "ロッソ目": mat_eye,
        "ロッソ頭": mat_head,
        "胸属性": mat_chest,
        "胸アーマー1": mat_silver,
        "金": mat_gold,
        "胸アーマー2": mat_chest2,
        "カラータイマーふち": mat_silver,
        "カラータイマー青": mat_timer,
        "肩パッド": mat_shoulder,
        "腕パッド": mat_arm,
        "脛パッド": mat_shin,
        "背びれ": mat_silver,
        "左手": mat_hands,
        "右手": mat_hands,
        "装飾フレイム": mat_deco,
    })
    return mats


# ---------- 4. 布鲁奥特曼·跃水形态 (blu.glb) ----------

def build_blu_materials(pmx_dir: str, tmp_dir: str):
    mats = {}

    mat_silver = make_metal_mat("Blu silver armor", (0.84, 0.88, 0.93, 1.0), roughness=0.22, metallic=0.78)
    mat_body = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/ブル/ブルアクアボディ.jpg", "Blu body suit", tmp_dir, is_armor=False, max_dim=1024)
    mat_head = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/ブル/ブルアクア頭.jpg", "Blu head crest", tmp_dir, is_armor=True, max_dim=512)
    mat_chest = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/胸アーマーアクア.jpg", "Blu chest element", tmp_dir, is_armor=True, max_dim=512)
    mat_chest2 = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/胸アーマー2.jpg", "Blu chest dark", tmp_dir, is_armor=True, max_dim=512)
    mat_shoulder = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/肩パッド.jpg", "Blu shoulder pad", tmp_dir, is_armor=True, max_dim=512)
    mat_arm = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/腕パッドアクア.jpg", "Blu arm pad", tmp_dir, is_armor=True, max_dim=512)
    mat_shin = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/脛パッドアクア.jpg", "Blu shin pad", tmp_dir, is_armor=True, max_dim=512)
    mat_deco = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/装飾アクア.jpg", "Blu aqua deco", tmp_dir, is_armor=True, max_dim=512)
    mat_boots = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/靴.jpg", "Blu boots", tmp_dir, is_armor=True, max_dim=512)
    mat_hands = make_adaptive_pbr_mat(pmx_dir, "テクスチャ/グレー.jpg", "Blu hands", tmp_dir, is_armor=False, max_dim=256)

    # 布鲁复眼 (Blu eyes)
    eye_src = load_rgba_array(pmx_dir, "テクスチャ/ブル/ブル目.jpg", max_dim=512)
    eye_col = np.ones_like(eye_src)
    eye_col[:, :, :3] = np.clip(eye_src[:, :, :3] * 1.08 + 0.04, 0.0, 1.0)
    img_eye = make_blender_image("blu_eye_albedo", eye_col, tmp_dir, "sRGB")
    mat_eye, nt, bsdf = reset_mat("Blu eyes")
    link_pbr_maps(nt, bsdf, img_eye, None, None, 0.0, img_eye)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.04)
    set_bsdf(bsdf, "Emission Strength", 1.15); set_bsdf(bsdf, "Coat Weight", 1.0)

    # 布鲁彩色计时器 (Blu color timer)
    ct_src = load_rgba_array(pmx_dir, "テクスチャ/カラータイマー青.jpg", max_dim=512)
    img_ct = make_blender_image("blu_timer_albedo", ct_src, tmp_dir, "sRGB")
    mat_timer, nt, bsdf = reset_mat("Blu color timer")
    link_pbr_maps(nt, bsdf, img_ct, None, None, 0.0, img_ct)
    set_bsdf(bsdf, "Roughness", 0.10); set_bsdf(bsdf, "Metallic", 0.08)
    set_bsdf(bsdf, "Emission Color", (0.20, 0.88, 1.0, 1.0))
    set_bsdf(bsdf, "Emission Strength", 1.45); set_bsdf(bsdf, "Coat Weight", 1.0)

    mats.update({
        "ブルボディ": mat_body,
        "ブル顔": mat_silver,
        "ブル顔黒": mat_hands,
        "ブル頭": mat_head,
        "ブル目": mat_eye,
        "靴": mat_boots,
        "胸属性": mat_chest,
        "胸アーマー1": mat_silver,
        "銀": mat_silver,
        "胸アーマー2": mat_chest2,
        "カラータイマーふち": mat_silver,
        "カラータイマー青": mat_timer,
        "肩パッド": mat_shoulder,
        "腕パッド": mat_arm,
        "脛パッド": mat_shin,
        "背びれ": mat_silver,
        "左手": mat_hands,
        "右手": mat_hands,
        "装飾アクア": mat_deco,
    })
    return mats


def convert_hero(hero_id: str, rel_pmx: str, mesh_name: str, arm_name: str, skip_mats: set[str], mat_builder):
    pmx_path = resolve_nfc_path(PACK_ROOT, rel_pmx)
    pmx_dir = os.path.dirname(pmx_path)
    out_glb = os.path.join(OUT_MODEL_DIR, f"{hero_id}.glb")
    out_webp = os.path.join(OUT_ROSTER_DIR, f"{hero_id}.webp")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    pmx = parse_pmx(pmx_path)
    min_y, max_y, cx, cz = collect_active_vertex_bounds(pmx, skip_mats)
    scale = 3.1 / (max_y - min_y)

    with tempfile.TemporaryDirectory(prefix=f"ultrapack_{hero_id}_") as tmp_dir:
        mat_map = mat_builder(pmx_dir, tmp_dir)
        arm_obj = build_armature(pmx["bones"], arm_name, scale, min_y, cx, cz)
        body_obj = build_mesh(pmx, mesh_name, arm_obj, mat_map, skip_mats, scale, min_y, cx, cz)
        export_glb(out_glb)
        print(
            f"✓ {hero_id}.glb 导出完成: {os.path.getsize(out_glb) // 1024} KB "
            f"(verts={len(body_obj.data.vertices)}, tris={len(body_obj.data.polygons)}, "
            f"mats={len(body_obj.data.materials)}, bones={len(arm_obj.data.bones)})"
        )
        render_roster_portrait(out_webp)
        print(f"✓ roster/{hero_id}.webp 渲染完成: {os.path.getsize(out_webp) // 1024} KB")


def main():
    convert_hero(
        hero_id="gaia",
        rel_pmx="01_盖亚_リンドウ式ガイア/リンドウ式ガイア/ガイアV2.pmx",
        mesh_name="GaiaBody",
        arm_name="GaiaArmature",
        skip_mats={"CT赤", "CT灰", "クリアパーツ"},
        mat_builder=build_gaia_materials,
    )
    convert_hero(
        hero_id="blazar",
        rel_pmx="02_布莱泽_ウルトラマンブレーザー2.0/れもんしばい式ウルトラマンブレーザー-2.0/ウルトラマンブレーザー.pmx",
        mesh_name="BlazarBody",
        arm_name="BlazarArmature",
        skip_mats={"カラータイマー+", "左握り拳", "右握り拳"},
        mat_builder=build_blazar_materials,
    )
    convert_hero(
        hero_id="rosso",
        rel_pmx="03_罗索布鲁_ウルトラマンロッソ＆ブル1.7/れもんしばい式ウルトラマンロッソ＆ブル-1.7/ウルトラマンロッソ .pmx",
        mesh_name="RossoBody",
        arm_name="RossoArmature",
        skip_mats={"カラータイマー赤", "カラータイマー消", "左握り拳", "右握り拳"},
        mat_builder=build_rosso_materials,
    )
    convert_hero(
        hero_id="blu",
        rel_pmx="03_罗索布鲁_ウルトラマンロッソ＆ブル1.7/れもんしばい式ウルトラマンロッソ＆ブル-1.7/ウルトラマンブル .pmx",
        mesh_name="BluBody",
        arm_name="BluArmature",
        skip_mats={"カラータイマー赤", "カラータイマー消", "左握り拳", "右握り拳"},
        mat_builder=build_blu_materials,
    )


if __name__ == "__main__":
    main()
