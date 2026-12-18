"""用 Blender 后台转换高清合集。参数 -- 后可指定要转换的角色 ID。"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import convert_learning_pack as hero
import convert_hd_monsters as monster

ROOT = Path(hero.REPO_ROOT) / "资源/奥特曼与怪兽高清大合集"
HEROES = {
    "zoffy": "ゾフィー",
    "ultraseven": "ウルトラセブン",
    "jack": "ウルトラマンジャック",
    "ace": "ウルトラマンエース",
    "taro": "ウルトラマンタロウ",
    "fatherUltra": "ウルトラの父",
    "motherUltra": "ウルトラの母",
    "leo": "ウルトラマンレオ",
    "astra": "アストラ",
    "king": "ウルトラマンキング（マントなし）",
    "ultra80": "ウルトラマン80",
    "yullian": "ユリアン",
    "joneus": "ウルトラマンジョーニアス",
    "ultraman": "ウルトラマン-Ctype",
    "triggerTruth": "トリガートゥルース",
    "neos": "ウルトラマンネオス",
    "seven21": "ウルトラセブン21",
    "agul": "ウルトラマンアグルV2",
    "max": "ウルトラマンマックス",
    "triggerDark": "トリガーダーク",
    "xenon": "ウルトラマンゼノン",
    "decker": "ウルトラマンデッカー　フラッシュタイプ",
    "deckerDynamic": "ウルトラマンデッカー　ダイナミックタイプ",
    "zeroBeyond": "ウルトラマンゼロビヨンド",
    "saga": "ウルトラマンサーガ",
    "dinas": "ウルトラマンディナス",
    "fuma": "ウルトラマンフーマ",
    "tregear": "ウルトラマントレギア",
    "regulos": "ウルトラマンレグロス",
    "jeanBot": "ジャンボット",
    "jeanNine": "ジャンナイン",
    "hudram": "俊敏策士　ヒュドラム",
    "carmeara": "妖艶戦士　カルミラ",
    "darrgon": "剛力闘士　ダーゴン",
    "great": "ウルトラマングレート",
    "titan": "究極生命体　アブソリュートティターン",
    "diavolo": "究極生命体　アブソリュートディアボロ",
    "tartarus": "究極生命体　アブソリュートタルタロス",
    "arc": "ウルトラマンアーク",
    "omega": "ウルトラマンオメガ",
    "grigio": "ウルトラウーマングリージョ",
    "evilTiga": "イーヴィルティガ",
    "camearra": "愛憎戦士　カミーラ",
    "darramb": "剛力戦士　ダーラム",
    "hudra": "俊敏戦士　ヒュドラ",
    "evilTrigger": "イーヴィルトリガー",
    "guilArc": "闇戦士　ギルアーク",
}
MONSTERS = {
    "verokron": "ミサイル超獣ベロクロン",
    "doragory": "蛾超獣ドラゴリー",
    "gomora2005": "古代怪獣ゴモラ（2005）",
    "reibrad": "究極生命体 レイブラッド星人",
    "redKing2": "どくろ怪獣　レッドキング二代目（爆弾なし）",
    "redKing3": "どくろ怪獣　レッドキング三代目",
    "golza": "超古代怪獣　ゴルザ",
    "melba": "超古代竜メルバ",
    "geronimon": "怪獣酋長 ジェロニモン",
    "keronia": "吸血植物　ケロニア",
    "baltan2": "宇宙忍者バルタン星人二代目",
    "pandon": "双頭怪獣　パンドン",
    "gamedon": "メテオカイジュウ　ガメドン",
    "valgeness": "メテオカイジュウ　ヴァルジェネス",
    "trigaron": "メテオカイジュウ　トライガロン",
    "rekiness": "メテオカイジュウ　レキネス",
    "shepardon": "地底聖獣　シェパードン",
}


FBX = {
    "earthGaron": "EarthGaron-LOH2-Fixup",
    "eleking": "ElekingUlbat-Rig",
    "fiveKing": "FiveKing",
    "gomora": "GomoraLoH2-Rerig",
    "gudon": "Gudon-NewEyes",
    "lunatyx": "JJJ-and-MMDCharizard-Lunatyx-FIN",
    "belial": "Ultraman_Belial",
    "atrocious": "Ultraman_Belial_Atrocious",
    "darkZagi": "Ultraman_Dark_Zagi",
    "rivalMax": "Race_301",
    "ruebe": "Ultraman_Ruebe",
    "rivalSaga": "Ultraman_Saga",
    "ultramanX": "Race_190",
}


def convert_fbx(key, path):
    import re
    bpy.ops.wm.fbx_import(filepath=str(path))
    # FBX 中独立的道具和招式光效不属于角色身体。
    bodies = {
        "belial": "Race_1165", "atrocious": "Race_1163", "rivalMax": "max",
        "ruebe": "Race_1237", "rivalSaga": "Race_1180",
    }
    for obj in list(bpy.context.scene.objects):
        if obj.type == "MESH" and key in bodies and obj.name != bodies[key]:
            bpy.data.objects.remove(obj, do_unlink=True)
        elif obj.type == "ARMATURE" and key in ("rivalMax", "ultramanX"):
            for bone in obj.data.bones:
                bone.name = re.sub(r"_\d+$", "", bone.name)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    for image in bpy.data.images:
        if image.name == "Gudon_nrm.png":
            normal, = path.parent.rglob("Gudon_nrm2.png")
            image.filepath = str(normal)
            image.reload()
        w, h = image.size
        if not w or not h:
            raise ValueError(image.name)
        if max(w, h) > 1024:
            image.scale(w * 1024 // max(w, h), h * 1024 // max(w, h))
    monster.normalize_root_and_export(key + ".glb", 3.1)


def material(name, color, path):
    mat, nodes, bsdf = hero.reset_mat(name)
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Metallic"].default_value = 0.28
    bsdf.inputs["Roughness"].default_value = 0.48
    if path:
        tex = nodes.nodes.new("ShaderNodeTexImage")
        tex.image = monster.load_packed_image(str(path))
        if not tex.image.size[0]:
            raise ValueError(path)
        nodes.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if name in ("目", "両目", "カラータイマー", "パワータイマー", "ライフゲージ", "CT青"):
        bsdf.inputs["Emission Color"].default_value = color
        bsdf.inputs["Emission Strength"].default_value = 1.2
    return mat


def convert_pmx(key, path):
    data = hero.parse_pmx(str(path))
    data["materials"] = [m for m in data["materials"] if m["diffuse"][3] > 0]
    for m in data["materials"]:
        if m["texture"]:
            directory = path.parent
            if key == "leo" and m["name"] == "顔":
                # 同包双人模型共用脸部与腹部的银色材质，雷欧仍引用旧文件名。
                m["texture"] = r"テクスチャ\顔・腹部.jpg"
            if key == "deckerDynamic" and m["name"] == "背びれ":
                # 动态型背鳍引用同系列闪亮型的原贴图。
                flash, = ROOT.rglob(HEROES["decker"] + ".pmx")
                directory = flash.parent
            m["texture"] = hero.resolve_nfc_path(str(directory), m["texture"])

    def build(m):
        return material(m["name"], m["diffuse"], m["texture"])

    if key in MONSTERS:
        # 保持与英雄一致的 X 轴及面绕序，抵消怪兽导入器内的 X 翻转。
        data["verts"] = [(-x, y, z) for x, y, z in data["verts"]]
        for bone in data["bones"]:
            x, y, z = bone["pos"]
            bone["pos"] = (-x, y, z)
        _, mesh = monster.build_pmx_armature_and_mesh(data, key, build)
        mesh.data.validate()
        mesh.data.normals_split_custom_set_from_vertices([(x, z, y) for x, y, z in data["normals"]])
        monster.normalize_root_and_export(key + ".glb", 3.1)
        return

    # 附属装甲、披挂沿源骨链合并到标准骨架中对应的父骨。
    bones = data["bones"]
    for weights in data["weights"]:
        for j, (index, weight) in enumerate(weights):
            while bones[index]["name"] not in hero.PMX_TO_STD_BONE:
                # 标准骨架以 hip 承接源模型的骨盆和中心节点。
                if (key, bones[index]["name"]) in {("king", "腰"), ("yullian", "センター"), ("regulos", "移動")}:
                    index = next(b["idx"] for b in bones if b["name"] == "下半身")
                    break
                index = bones[index]["parent"]
                if index < 0:
                    raise ValueError((key, weights))
            weights[j] = index, weight
    mats = {m["name"]: build(m) for m in data["materials"]}
    low, high, x, z = hero.collect_active_vertex_bounds(data, set())
    scale = 3.1 / (high - low)
    arm = hero.build_armature(bones, key + "Rig", scale, low, x, z,
                              thumb_segments=2 if key in ("jeanBot", "jeanNine") else 3)
    hero.build_mesh(data, key, arm, mats, set(), scale, low, x, z)
    hero.export_glb(str(Path(hero.OUT_MODEL_DIR) / (key + ".glb")))
    hero.render_roster_portrait(str(Path(hero.OUT_ROSTER_DIR) / (key + ".webp")))


if __name__ == "__main__":
    selected = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [*HEROES, *MONSTERS, *FBX]
    for key in selected:
        print("转换", key, flush=True)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if key in FBX:
            path, = ROOT.rglob(FBX[key] + ".fbx")
            convert_fbx(key, path)
        else:
            path, = ROOT.rglob((HEROES | MONSTERS)[key] + ".pmx")
            convert_pmx(key, path)
