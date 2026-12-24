
import logging

import numpy as np
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from detector import detect_image

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def to_python_types(value):
    if isinstance(value, np.ndarray):
        return to_python_types(value.tolist())

    if isinstance(value, np.generic):
        return to_python_types(value.item())

    if isinstance(value, dict):
        return {
            to_python_types(key): to_python_types(item)
            for key, item in value.items()
        }

    if isinstance(value, (list, tuple)):
        return [to_python_types(item) for item in value]

    return value


app = FastAPI(
    title="AquaSentinel Detection Service",
    description="Underwater object detection using a Roboflow-trained model",
    version="1.0.0"
)

# Allow local frontend development
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


@app.get("/")
def home():
    return {
        "message": "AquaSentinel Detection Service is running",
        "status": "active"
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "service": "object-detection"
    }


@app.post("/detect")
async def detect(file: UploadFile = File(...)):

    allowed_types = {
        "image/jpeg",
        "image/png",
        "image/jpg",
        "image/webp"
    }

    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail="Please upload a JPG, JPEG, PNG or WEBP image"
        )

    try:
        image_bytes = await file.read()

        if not image_bytes:
            raise HTTPException(
                status_code=400,
                detail="Uploaded image is empty"
            )

        if len(image_bytes) > 20 * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail="Image size must be below 20 MB"
            )

        result = detect_image(image_bytes)

        return to_python_types({
            "success": True,
            "message": "Object detection completed successfully",
            **result
        })

    except HTTPException:
        raise

    except Exception as error:
        logger.exception("Object detection failed")

        raise HTTPException(
            status_code=500,
            detail=f"Detection failed: {str(error)}"
        )

    finally:
        await file.close()
