#!/usr/bin/env python3
"""창밖 나무 흔들림용 레이어 생성기 (배경을 바꿀 때만 다시 실행).

    pip install opencv-python-headless
    python3 tools/build_tree_layers.py [미리보기_폴더]

입력 : assets/office.jpg, assets/window-mask.png
출력 : assets/window-trees.png  창 영역(996x700)의 앞쪽 소나무·침엽수만 남긴 RGBA
       assets/window-plate.jpg  같은 영역에서 그 나무를 지운 배경(하늘·산·안개)

scene.js 는 plate 를 깔고 그 위에 trees 를 가로 띠로 잘라 바람만큼 밀어 그린다.
정지 상태에서는 trees*alpha + plate*(1-alpha) 가 원본과 같아지도록 색을 맞춘다.
"""
import sys
import cv2
import numpy as np

PANE = (452, 0, 996, 700)          # scene.js 의 PANE 과 동일
px, py, W, H = PANE

full = cv2.imread('assets/office.jpg')
mask = cv2.imread('assets/window-mask.png', cv2.IMREAD_UNCHANGED)[py:py + H, px:px + W, 3]
im = full[py:py + H, px:px + W]
f = im.astype(np.float32)
glass = mask > 200
glass_in = cv2.erode(glass.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
frame = ~glass_in


def ss(e0, e1, x):
    t = np.clip((x - e0) / float(e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# 1) 창틀·소품을 지운 바깥 풍경만으로 나무를 가려낸다
view = cv2.inpaint(im, frame.astype(np.uint8) * 255, 5, cv2.INPAINT_TELEA)
lum = cv2.cvtColor(view, cv2.COLOR_BGR2GRAY).astype(np.float32)
k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (45, 45))
bg = cv2.GaussianBlur(cv2.morphologyEx(lum, cv2.MORPH_CLOSE, k), (0, 0), 8)
key_local = np.clip((bg - lum - 20) / 34.0, 0, 1)      # 주변보다 어두운 가는 것(가지·잎·줄기)
key_dark = np.clip((80 - lum) / 28.0, 0, 1)            # 빽빽한 수관

X, Y = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
# 큰 소나무는 하늘·산을 배경으로 선 윗부분만(아래 숲과 겹치는 밑동은 원본 그대로 둔다)
left = (1 - ss(335, 375, X)) * (1 - ss(340, 470, Y))
right = ss(795, 835, X) * (1 - ss(340, 470, Y))
# 안개 앞에 선 앞쪽 침엽수
front = ss(440, 490, Y) * ss(345, 385, X) * (1 - ss(785, 825, X))
reg = np.clip(left + right + front, 0, 1)
# 경계에서는 나무 알파(reg_a)가 먼저 다 차오른 뒤에야 배경 지우기(reg_p)가 시작된다
# → 경계 띠에서는 배경이 원본 그대로라 정지 상태가 항상 원본과 일치한다
reg_a = ss(0.0, 0.5, reg)
reg_p = ss(0.5, 1.0, reg)
key = np.maximum(key_local, key_dark * np.clip(left + right, 0, 1))
key = cv2.GaussianBlur(key, (0, 0), 0.7)
key[key < 0.03] = 0
alpha = key * reg_a

# 2) 나무를 지운 배경: 나무가 덜 덮인 화소일수록 큰 가중치로, 거친→고운 순서로 번지게 채움
vf = view.astype(np.float32)
known = ((1 - key) ** 2) * (~frame).astype(np.float32)
fill = None
for s in (160, 80, 40, 20, 10, 5, 2.5):
    wsum = cv2.GaussianBlur(known, (0, 0), s)
    est = cv2.GaussianBlur(vf * known[..., None], (0, 0), s) / np.maximum(wsum, 1e-5)[..., None]
    if fill is None:
        fill = est
    else:
        c = np.clip((wsum - 0.10) / 0.25, 0, 1)[..., None]
        fill = fill * (1 - c) + est * c
gone = cv2.dilate((key > 0.03).astype(np.uint8),
                  cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))).astype(np.float32)
um = (cv2.GaussianBlur(gone, (0, 0), 1.0) * reg_p)[..., None]
plate8 = np.clip(vf * (1 - um) + fill * um, 0, 255).astype(np.uint8)
plate = plate8.astype(np.float32)

# 3) 정지 상태 합성이 원본과 같아지는 나무 색
A = alpha[..., None]
F = np.where(A > 0.03, (vf - (1 - A) * plate) / np.maximum(A, 0.03), vf)
rgba = np.dstack([np.clip(F, 0, 255), alpha * 255]).astype(np.uint8)

# 4) 창틀 뒤로 나무를 이어 붙인다(휘면 창틀 뒤에서 가지가 밀려 나오므로)
#    좁은 틀(40px 이하)만 옆(또는 위아래) 유리의 무늬를 거울처럼 접어 채우고, 넓은 영역은 비운다
hole = ~glass


def mirror_fill(img, hole, done):
    hh, ww = hole.shape
    for y in range(hh):
        row = hole[y]
        x = 0
        while x < ww:
            if not row[x]:
                x += 1
                continue
            x0 = x
            while x < ww and row[x]:
                x += 1
            x1 = x
            n = x1 - x0
            if n > 40:
                continue
            if x0 == 0:
                mid = x0
            elif x1 == ww:
                mid = x1
            else:
                mid = x0 + n // 2
            for xx in range(x0, x1):
                src = (x0 - 1 - (xx - x0)) if xx < mid else (x1 + (x1 - 1 - xx))
                if 0 <= src < ww and not row[src]:
                    img[y, xx] = img[y, src]
                    done[y, xx] = True


done = np.zeros((H, W), bool)
mirror_fill(rgba, hole, done)
rt = np.ascontiguousarray(rgba.transpose(1, 0, 2))
dt = np.ascontiguousarray(done.T)
mirror_fill(rt, np.ascontiguousarray((hole & ~done).T), dt)
rgba = np.ascontiguousarray(rt.transpose(1, 0, 2))
done = dt.T
rgba[hole & ~done] = 0
rgba[rgba[..., 3] < 8] = 0

cv2.imwrite('assets/window-trees.png', rgba, [cv2.IMWRITE_PNG_COMPRESSION, 9])
cv2.imwrite('assets/window-plate.jpg', plate8, [cv2.IMWRITE_JPEG_QUALITY, 90])

Af = rgba[..., 3:4].astype(np.float32) / 255
rec = Af * rgba[..., :3] + (1 - Af) * plate
e = np.abs(rec - f)[glass_in]

print('정지 상태 오차(유리 안쪽): 평균 %.2f / 99%% %.1f' % (e.mean(), np.percentile(e, 99)))

if len(sys.argv) > 1:          # 미리보기: 9px 밀었을 때
    M = np.float32([[1, 0, 9], [0, 1, 0]])
    sh = cv2.warpAffine(rgba, M, (W, H))
    As = sh[..., 3:4].astype(np.float32) / 255
    comp = np.where(glass[..., None], As * sh[..., :3] + (1 - As) * plate, f)
    cv2.imwrite(sys.argv[1] + '/shift9.jpg', comp.astype(np.uint8))
    cv2.imwrite(sys.argv[1] + '/alpha.png', rgba[..., 3])
    cv2.imwrite(sys.argv[1] + '/plate.jpg', plate8)
