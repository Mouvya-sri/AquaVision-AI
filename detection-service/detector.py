
import os
import cv2
import base64
import numpy as np

from dotenv import load_dotenv
from inference import get_model
import supervision as sv

load_dotenv()

# ================= MODEL CONFIGURATION =================

API_KEY = os.getenv("ROBOFLOW_API_KEY")

if not API_KEY:
    raise RuntimeError("ROBOFLOW_API_KEY is missing from .env")

MODEL_ID = "underwater-bgelg-p8vdw/1"

model = get_model(
    model_id=MODEL_ID,
    api_key=API_KEY
)

# ================= DETECTION SETTINGS =================

MODE = "auto"

CLEAR_DEFAULT, MURKY_DEFAULT = 0.60, 0.30

CLEAR_CONF = {
    "tire": 0.40,
    "bottle": 0.50,
    "can": 0.10,
    "trash_rope": 0.30,
    "net": 0.50,
    "trash_unknown_instance": 0.60
}

MURKY_CONF = {
    "tire": 0.12,
    "bottle": 0.15,
    "can": 0.10,
    "trash_rope": 0.15,
    "net": 0.15,
    "trash_unknown_instance": 0.50
}

ANIMAL_CLEAR, ANIMAL_MURKY = 0.40, 0.25

STRONG = 0.35
MIN_VOTES = 2
CAN_MIN_VOTES = 3
PREFER_CAN = True
CROSS_IOU = 0.5

MIN_AREA = {"tire": 0.02}

MAX_AREA = {
    "can": 0.35,
    "trash_unknown_instance": 0.50
}

NEST_INSIDE = 0.7
NEST_WEAK = 0.5
MAX_SHOWN = 6

SHOW_ANIMALS = True

LABEL_NAMES = {
    "trash_unknown_instance": "unknown",
    "trash_rope": "rope"
}

IGNORE = {"rov", "Mask", "misc"}

MERGE = {
    "pbottle": "bottle",
    "gbottle": "bottle",
    "trash_bottle": "bottle",
    "trash_can": "can"
}

VIS_SHARPNESS_MIN = 60
VIS_CONTRAST_MIN = 25

USE_TILES = True

FONT = cv2.FONT_HERSHEY_SIMPLEX

COLORS = {
    "bottle": (255, 80, 80),
    "can": (0, 200, 255),
    "tire": (60, 60, 255),
    "net": (255, 160, 0),
    "trash_rope": (0, 220, 120),
    "trash_unknown_instance": (200, 200, 0)
}

ANIMAL_COLOR = (0, 170, 0)
DEFAULT_COLOR = (200, 200, 0)


# ================= IMAGE PROCESSING =================

def is_animal(name):
    return name.startswith("animal_") or name == "plant"


def clahe_img(img, clip=3.0):
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)

    l = cv2.createCLAHE(
        clipLimit=clip,
        tileGridSize=(8, 8)
    ).apply(l)

    return cv2.cvtColor(
        cv2.merge((l, a, b)),
        cv2.COLOR_LAB2BGR
    )


def gray_world(img):
    f = img.astype(np.float32)
    m = f.reshape(-1, 3).mean(0)

    return np.clip(
        f * (m.mean() / (m + 1e-6)),
        0, 255
    ).astype(np.uint8)


def sharpen(img):
    return cv2.addWeighted(
        img,
        1.8,
        cv2.GaussianBlur(img, (0, 0), 3),
        -0.8,
        0
    )


# ================= DETECTION HELPERS =================

def iou(a, b):
    x1 = max(a[0], b[0])
    y1 = max(a[1], b[1])

    x2 = min(a[2], b[2])
    y2 = min(a[3], b[3])

    inter = max(0, x2 - x1) * max(0, y2 - y1)

    union = (
        (a[2] - a[0]) * (a[3] - a[1])
        + (b[2] - b[0]) * (b[3] - b[1])
        - inter
    )

    return inter / union if union > 0 else 0


def tiles(img, n=2, overlap=0.25):
    H, W = img.shape[:2]

    th = int(H / n * (1 + overlap))
    tw = int(W / n * (1 + overlap))

    th = min(th, H)
    tw = min(tw, W)

    for y in np.linspace(0, H - th, n).astype(int):
        for x in np.linspace(0, W - tw, n).astype(int):
            yield img[y:y+th, x:x+tw], int(x), int(y)


def run_model(img, ox=0, oy=0, vid=0):

    result = model.infer(
        img,
        confidence=0.03
    )[0]

    detections = sv.Detections.from_inference(result)

    if len(detections) == 0:
        return []

    return [
        [
            float(b[0]) + ox,
            float(b[1]) + oy,
            float(b[2]) + ox,
            float(b[3]) + oy,
            float(c),
            MERGE.get(name, name),
            vid
        ]
        for name, c, b in zip(
            detections.data["class_name"],
            detections.confidence,
            detections.xyxy
        )
    ]


def keep_one_label(items, can_bonus):

    def priority(item):
        detection, votes = item

        bonus = (
            1.0
            if (
                can_bonus
                and PREFER_CAN
                and detection[5] == "can"
                and votes >= CAN_MIN_VOTES
            )
            else 0
        )

        return -(detection[4] + bonus)

    output = []

    for item in sorted(items, key=priority):

        if all(
            iou(item[0], other[0]) < CROSS_IOU
            for other in output
        ):
            output.append(item)

    return output


def drop_trash_overlapping_animals(trash, animals):
    return [
        item
        for item in trash
        if not any(
            iou(item[0], animal[0]) >= CROSS_IOU
            for animal in animals
        )
    ]


# ================= CATEGORY-AWARE NESTED FILTER =================

def drop_nested_by_category(items):

    """
    Remove weak nested detections only within the same category.

    Animal detections and trash detections are handled separately.
    A net must not suppress a fish detection.
    """

    output = []

    for item in items:

        detection = item[0]

        x1, y1, x2, y2 = detection[:4]

        area = (
            max(0.0, x2 - x1)
            * max(0.0, y2 - y1)
        )

        nested = False

        for other in items:

            other_detection = other[0]

            if other_detection is detection:
                continue

            # Never compare animals against trash.
            if (
                is_animal(other_detection[5])
                != is_animal(detection[5])
            ):
                continue

            ox1, oy1, ox2, oy2 = other_detection[:4]

            intersection = (
                max(0.0, min(x2, ox2) - max(x1, ox1))
                * max(0.0, min(y2, oy2) - max(y1, oy1))
            )

            other_area = (
                max(0.0, ox2 - ox1)
                * max(0.0, oy2 - oy1)
            )

            if (
                area > 0
                and intersection / area >= NEST_INSIDE
                and other_area > area
                and other_detection[4] > detection[4]
                and detection[4] < NEST_WEAK
            ):
                nested = True
                break

        if not nested:
            output.append(item)

    return output


# ================= DRAW BOUNDING BOX =================

def draw_box(img, detection, label, color, thick=None):

    H, W = img.shape[:2]

    scale = min(
        2.5,
        max(0.6, max(H, W) / 1400)
    )

    t_text = max(1, int(round(scale * 1.5)))

    t_box = (
        thick
        if thick
        else max(2, int(round(scale * 2)))
    )

    x1, y1, x2, y2 = [
        int(v) for v in detection[:4]
    ]

    cv2.rectangle(
        img,
        (x1, y1),
        (x2, y2),
        color,
        t_box
    )

    (tw, th), _ = cv2.getTextSize(
        label,
        FONT,
        scale,
        t_text
    )

    pad = int(5 * scale)

    ty = max(th + 2 * pad, y1)

    cv2.rectangle(
        img,
        (x1, ty - th - 2 * pad),
        (x1 + tw + 2 * pad, ty),
        color,
        -1
    )

    cv2.putText(
        img,
        label,
        (x1 + pad, ty - pad),
        FONT,
        scale,
        (255, 255, 255),
        t_text
    )


# ================= MAIN DETECTION FUNCTION =================

def detect_image(image_bytes):

    # Decode uploaded image.
    image_array = np.frombuffer(
        image_bytes,
        dtype=np.uint8
    )

    image = cv2.imdecode(
        image_array,
        cv2.IMREAD_COLOR
    )

    if image is None:
        raise ValueError("Invalid or unsupported image")

    h, w = image.shape[:2]

    # Image quality analysis.
    gray = cv2.cvtColor(
        image,
        cv2.COLOR_BGR2GRAY
    )

    sharpness = cv2.Laplacian(
        gray,
        cv2.CV_64F
    ).var()

    contrast = gray.std()

    murky = bool(
        MODE == "murky"
        or (
            MODE == "auto"
            and (
                sharpness < VIS_SHARPNESS_MIN
                or contrast < VIS_CONTRAST_MIN
            )
        )
    )

    conf = MURKY_CONF if murky else CLEAR_CONF

    default_conf = (
        MURKY_DEFAULT if murky else CLEAR_DEFAULT
    )

    animal_conf = (
        ANIMAL_MURKY if murky else ANIMAL_CLEAR
    )

    # ================= IMAGE VARIATIONS =================

    versions = [
        image,
        clahe_img(image, 3.0),
        sharpen(clahe_img(gray_world(image), 3.0)),
        clahe_img(image, 5.0)
    ]

    # ================= MODEL INFERENCE =================

    pool = []

    for vid, version in enumerate(versions):

        pool += run_model(
            version,
            vid=vid
        )

    # Additional tiles for murky images.
    if USE_TILES and murky:

        for k, (tile, ox, oy) in enumerate(
            tiles(versions[2])
        ):

            pool += run_model(
                tile,
                ox,
                oy,
                vid=10 + k
            )

    # ================= GROUP DUPLICATE DETECTIONS =================

    pool.sort(
        key=lambda d: -d[4]
    )

    used = [False] * len(pool)

    final = []

    for i, detection in enumerate(pool):

        if used[i]:
            continue

        group = [detection]

        used[i] = True

        for j in range(i + 1, len(pool)):

            if (
                not used[j]
                and pool[j][5] == detection[5]
                and iou(detection, pool[j]) > 0.4
            ):

                group.append(pool[j])

                used[j] = True

        final.append((
            detection,
            len({g[6] for g in group})
        ))

    # ================= RAW DETECTION DEBUGGING =================

    print("\n========== RAW MODEL DETECTIONS ==========")

    for detection, votes in final:

        print(
            f"Class: {detection[5]} | "
            f"Confidence: {float(detection[4]):.4f} | "
            f"Votes: {int(votes)}"
        )

    print("\n========== IMAGE QUALITY ==========")

    print("Murky:", bool(murky))
    print("Sharpness:", float(sharpness))
    print("Contrast:", float(contrast))

    # ================= APPLY FILTERING RULES =================

    trash = []
    animals = []

    for detection, votes in final:

        x1, y1, x2, y2, confidence, name, _ = detection

        area = (
            (x2 - x1) * (y2 - y1)
        ) / (w * h)

        if name in IGNORE:
            continue

        # Animal and plant filtering.
        if is_animal(name):

            if confidence >= animal_conf:

                animals.append(
                    (detection, votes)
                )

            continue

        # Trash confidence filtering.
        if confidence < conf.get(name, default_conf):
            continue

        if confidence < STRONG and votes < MIN_VOTES:
            continue

        if (
            area < MIN_AREA.get(name, 0)
            or area > MAX_AREA.get(name, 1.0)
        ):
            continue

        if name == "can" and votes < CAN_MIN_VOTES:
            continue

        trash.append(
            (detection, votes)
        )

    # ================= FILTER DEBUGGING =================

    print("\n========== FILTERED CANDIDATES ==========")

    print(
        "Trash:",
        [
            (
                item[0][5],
                round(float(item[0][4]), 4)
            )
            for item in trash
        ]
    )

    print(
        "Animals:",
        [
            (
                item[0][5],
                round(float(item[0][4]), 4)
            )
            for item in animals
        ]
    )

    # ================= REMOVE DUPLICATE TRASH LABELS =================

    trash = keep_one_label(
        trash,
        can_bonus=True
    )

    # Process animals independently.
    # A trash object cannot suppress an animal.
    animals = (
        keep_one_label(
            animals,
            can_bonus=False
        )
        if SHOW_ANIMALS
        else []
    )

    # Prefer an animal/plant label when both classes describe the same object.
    trash = drop_trash_overlapping_animals(
        trash,
        animals
    )

    # Combine both categories after separate filtering.
    kept = trash + animals

    # Category-aware nested-box filtering.
    kept = drop_nested_by_category(kept)

    # Show strongest detections first.
    kept = sorted(
        kept,
        key=lambda item: -item[0][4]
    )[:MAX_SHOWN]

    # ================= DRAW RESULTS =================

    output = image.copy()

    results = []

    for detection, votes in kept:

        x1, y1, x2, y2, confidence, name, _ = detection

        color = (
            ANIMAL_COLOR
            if is_animal(name)
            else COLORS.get(name, DEFAULT_COLOR)
        )

        label_name = LABEL_NAMES.get(
            name,
            name
        )

        label = (
            f"{label_name}"
            f"{'?' if confidence < STRONG else ''}"
            f" {confidence:.2f}"
        )

        draw_box(
            output,
            detection,
            label,
            color
        )

        results.append({

            "class_name": name,

            "label": label_name,

            "confidence": round(
                float(confidence),
                4
            ),

            "votes": int(votes),

            "bbox": {
                "x1": round(float(x1), 2),
                "y1": round(float(y1), 2),
                "x2": round(float(x2), 2),
                "y2": round(float(y2), 2)
            },

            "type": (
                "animal_or_plant"
                if is_animal(name)
                else "trash"
            )
        })

    # ================= ENCODE OUTPUT IMAGE =================

    success, encoded = cv2.imencode(
        ".jpg",
        output
    )

    if not success:
        raise RuntimeError(
            "Could not encode output image"
        )

    image_base64 = base64.b64encode(
        encoded.tobytes()
    ).decode("utf-8")

    # ================= RETURN API RESPONSE =================

    return {

        "detections": results,

        "image_base64": image_base64,

        "image_width": int(w),

        "image_height": int(h),

        "image_quality": {

            "sharpness": round(
                float(sharpness),
                2
            ),

            "contrast": round(
                float(contrast),
                2
            ),

            "murky_mode": bool(murky)
        },

        "total_detections": int(len(results))
    }
