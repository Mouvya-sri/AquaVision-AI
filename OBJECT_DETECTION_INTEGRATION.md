# AquaSentinel Object Detection integration

This update keeps the existing application and adds a dedicated upload path inside the existing Object Detection workspace.

## What changed
- `New scan` now opens an image upload panel inside Object Detection. It no longer navigates to Analyze/Image Enhancement.
- Detection-only uploads call the existing authenticated `/api/analyze` endpoint with `enhance=false`.
- The backend now respects `enhance=false` for image uploads and stores the original image without running the enhancement pipeline.
- Source image dimensions are read for detection-only uploads so model bounding boxes can be scaled correctly.
- The newly uploaded scan is sent through the Node.js `/api/analyses/:id/detect` route to the existing FastAPI service at `http://127.0.0.1:8001/detect`.
- The Object Detection page displays the actual annotated image, detected names, confidence percentages, object categories, and count. It also reports when the model finds no objects.
- Existing Analyze, enhancement, history, annotation, and account workflows are otherwise retained.

## Detection service
The existing FastAPI service uses the Roboflow model already configured in `detection-service`. Start that service before using **Detect Objects**. The Node.js backend forwards the image to:

```env
DETECTION_SERVICE_URL=http://127.0.0.1:8001/detect
```

The value above is the backend default. Set it in `backend/.env` only if FastAPI listens at another URL. The Roboflow key remains in `detection-service/.env`; do not move it to the frontend or commit it.

Start the service from `detection-service` with the project's existing environment:

```powershell
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001
```

## Run
From the project root, install dependencies if needed, then run:

```bash
npm run dev:full
```

If your dependencies are already installed, this starts the existing API and Vite frontend together.
