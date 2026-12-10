# 장비(라켓·셔틀·네트) bpy 스크립트 공용 도우미
# Blender 좌표: Z 위. glTF 내보내기 시 (x, y, z)_blender → (x, z, -y)_three 로 바뀐다.
import bpy
import numpy as np


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mesh_obj(name, verts, faces, mats=None, face_mats=None, uvs=None, smooth=True, angle=None, parent=None):
    """정점/면 목록으로 메시 오브젝트 생성.
    uvs: 면마다 꼭짓점별 (u, v) 목록(면과 같은 순서) 또는 정점별 (u, v) 목록(dict 아님, len == len(verts))."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    if uvs is not None:
        uvl = me.uv_layers.new(name='UVMap')
        per_vert = len(uvs) == len(verts) and not isinstance(uvs[0][0], (list, tuple))
        k = 0
        for p in me.polygons:
            for li, vi in zip(p.loop_indices, p.vertices):
                uvl.data[li].uv = uvs[vi] if per_vert else uvs[p.index][li - p.loop_start]
    if mats:
        for m in mats:
            me.materials.append(m)
    if face_mats is not None:
        me.polygons.foreach_set('material_index', list(face_mats))
    me.validate(clean_customdata=False)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if smooth:
        me.shade_smooth()
        if angle is not None:
            # 각도 기준 매끈하게: 날카로운 모서리 표시
            me.set_sharp_from_angle(angle=np.radians(angle))
    if parent is not None:
        ob.parent = parent
    return ob


def principled(name, color, rough=0.5, metal=0.0, image=None, alpha_from_image=False, coat=0.0, sheen=0.0,
               blend=False, double=False, transmission=0.0, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    c = color
    if isinstance(c, str):
        c = hex_rgb(c)
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat:
        b.inputs['Coat Weight'].default_value = coat
    if sheen:
        b.inputs['Sheen Weight'].default_value = sheen
    if transmission:
        b.inputs['Transmission Weight'].default_value = transmission
    if image is not None:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = image
        t.extension = 'REPEAT'
        uvn = nt.nodes.new('ShaderNodeUVMap')
        uvn.uv_map = 'UVMap'
        nt.links.new(uvn.outputs['UV'], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if alpha_from_image:
            nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    if blend or alpha_from_image:
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass
    m.use_backface_culling = not double
    m.diffuse_color = (*c, 1)
    return m


def hex_rgb(h):
    h = h.lstrip('#')
    s = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    # sRGB → 선형
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in s)


def image_from_array(name, arr):
    """arr: (H, W, 4) float 0..1, 행 0 = 위쪽. Blender 픽셀은 아래쪽부터이므로 뒤집는다."""
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).astype(np.float32).ravel())
    img.file_format = 'PNG'
    img.pack()
    return img


def sweep(path, profile, scale=None, closed=False, normals=None, binorm=(0, 1, 0), plane='xz'):
    """2D 경로(평면 xz 위 (x, z)) 를 따라 단면 profile[(r, d)] 를 쓸어 만든 정점/면.
    r = 경로 평면 안 바깥 법선 방향, d = binorm 방향(라켓 면의 법선).
    반환: verts, faces, seg_index(면마다 단면 구간 번호)"""
    P = np.asarray(path, float)
    n = len(P)
    if normals is None:
        T = np.zeros_like(P)
        if closed:
            T = np.roll(P, -1, 0) - np.roll(P, 1, 0)
        else:
            T[1:-1] = P[2:] - P[:-2]
            T[0] = P[1] - P[0]
            T[-1] = P[-1] - P[-2]
        T /= np.linalg.norm(T, axis=1)[:, None]
        N = np.stack([T[:, 1], -T[:, 0]], 1)
    else:
        N = np.asarray(normals, float)
    sc = np.ones(n) if scale is None else np.asarray(scale, float)
    B = np.asarray(binorm, float)
    m = len(profile)
    verts = []
    for i in range(n):
        for (r, d) in profile:
            x = P[i, 0] + N[i, 0] * r * sc[i]
            z = P[i, 1] + N[i, 1] * r * sc[i]
            verts.append((x + B[0] * d * sc[i], B[1] * d * sc[i], z + B[2] * d * sc[i]))
    faces, seg = [], []
    rng = n if closed else n - 1
    for i in range(rng):
        i2 = (i + 1) % n
        for j in range(m):
            j2 = (j + 1) % m
            faces.append((i * m + j, i2 * m + j, i2 * m + j2, i * m + j2))
            seg.append(j)
    return verts, faces, seg


def lathe(profile, segs, axis='z', r_fn=None):
    """회전체. profile = [(r, h)], 축 = z. r_fn(phi, h, r) 로 반지름 변조 가능."""
    verts, faces = [], []
    m = len(profile)
    for i in range(segs):
        a = 2 * np.pi * i / segs
        ca, sa = np.cos(a), np.sin(a)
        for (r, h) in profile:
            rr = r_fn(a, h, r) if r_fn else r
            verts.append((rr * ca, rr * sa, h))
    for i in range(segs):
        i2 = (i + 1) % segs
        for j in range(m - 1):
            faces.append((i * m + j, i2 * m + j, i2 * m + j + 1, i * m + j + 1))
    return verts, faces


def export_glb(path, objs=None):
    bpy.ops.object.select_all(action='DESELECT')
    if objs:
        for o in objs:
            o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=bool(objs),
                              export_yup=True, export_apply=True, export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_image_format='AUTO', export_cameras=False,
                              export_lights=False, export_extras=False)


def tri_count():
    n = 0
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            for p in o.data.polygons:
                n += len(p.vertices) - 2
    return n
