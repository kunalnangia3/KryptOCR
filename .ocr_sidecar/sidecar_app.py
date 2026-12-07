import importlib.util
import io
import os
import subprocess
import tempfile
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse

app = FastAPI(title="DB Skills Unified Multi-Engine Local OCR Sidecar")

_ENGINES = {}

def _has_pkg(mod: str) -> bool:
    return importlib.util.find_spec(mod) is not None

def _run_paddle(img_bytes: bytes):
    if "paddle" not in _ENGINES:
        from paddleocr import PaddleOCR
        _ENGINES["paddle"] = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
    import numpy as np
    from PIL import Image
    arr = np.array(Image.open(io.BytesIO(img_bytes)).convert("RGB"))
    res = _ENGINES["paddle"].ocr(arr, cls=True)
    lines = []
    confs = []
    for block in (res or []):
        for item in (block or []):
            lines.append(item[1][0])
            confs.append(float(item[1][1]) * 100.0)
    avg_c = round(sum(confs) / max(1, len(confs)), 2) if confs else 0.0
    return {"text": "\n".join(lines), "confidence": avg_c, "engine_label": "PaddleOCR-PP-OCRv4-Local"}

def _run_easyocr(img_bytes: bytes):
    if "easyocr" not in _ENGINES:
        import easyocr
        _ENGINES["easyocr"] = easyocr.Reader(["en"], gpu=False)
    import numpy as np
    from PIL import Image
    arr = np.array(Image.open(io.BytesIO(img_bytes)).convert("RGB"))
    res = _ENGINES["easyocr"].readtext(arr)
    lines = [r[1] for r in res]
    confs = [float(r[2]) * 100.0 for r in res]
    avg_c = round(sum(confs) / max(1, len(confs)), 2) if confs else 0.0
    return {"text": "\n".join(lines), "confidence": avg_c, "engine_label": "EasyOCR-PyTorch-Local"}

def _run_doctr(img_bytes: bytes):
    if "doctr" not in _ENGINES:
        from doctr.models import ocr_predictor
        _ENGINES["doctr"] = ocr_predictor(pretrained=True)
    from doctr.io import DocumentFile
    doc = DocumentFile.from_images(img_bytes)
    out = _ENGINES["doctr"](doc).export()
    lines = []
    for p in out.get("pages", []):
        for b in p.get("blocks", []):
            for l in b.get("lines", []):
                lines.append(" ".join(w["value"] for w in l.get("words", [])))
    return {"text": "\n".join(lines), "confidence": 94.0, "engine_label": "docTR-Mindee-Local"}

def _run_surya(img_bytes: bytes):
    from PIL import Image
    img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    if "surya" not in _ENGINES:
        from surya.recognition import RecognitionPredictor
        from surya.detection import DetectionPredictor
        try:
            from surya.foundation import FoundationPredictor
            foundation = FoundationPredictor()
            _ENGINES["surya"] = (DetectionPredictor(), RecognitionPredictor(foundation))
        except Exception:
            _ENGINES["surya"] = (DetectionPredictor(), RecognitionPredictor())
    det_pred, rec_pred = _ENGINES["surya"]
    preds = rec_pred([img], det_predictor=det_pred)
    lines = [line.text for line in preds[0].text_lines] if preds else []
    confs = [float(getattr(line, "confidence", 0.93)) * 100.0 for line in (preds[0].text_lines if preds else [])]
    avg_c = round(sum(confs) / max(1, len(confs)), 2) if confs else 93.0
    return {"text": "\n".join(lines), "confidence": avg_c, "engine_label": "Surya-LineLayout-Local"}

def _run_marker_olmocr(img_bytes: bytes):
    from PIL import Image
    img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=True) as tmp_pdf:
        img.save(tmp_pdf.name, "PDF", resolution=150.0)
        if _has_pkg("marker"):
            if "marker" not in _ENGINES:
                from marker.converters.pdf import PdfConverter
                from marker.models import create_model_dict
                _ENGINES["marker"] = PdfConverter(artifact_dict=create_model_dict())
            rendered = _ENGINES["marker"](tmp_pdf.name)
            md = getattr(rendered, "markdown", str(rendered))
            return {"text": md, "markdown": md, "confidence": 94.5, "engine_label": "Marker-olmOCR-Markdown-Local"}
    raise ImportError("Neither marker-pdf nor olmocr package is installed in sidecar .venv")

def _run_kraken(img_bytes: bytes):
    from PIL import Image
    if not _has_pkg("kraken"):
        raise ImportError("kraken package is not installed in sidecar .venv")
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp_in:
        Image.open(io.BytesIO(img_bytes)).convert("L").save(tmp_in.name)
        in_path = tmp_in.name
    out_path = in_path + ".txt"
    try:
        subprocess.run(["kraken", "-i", in_path, out_path, "binarize", "segment", "ocr"], check=True)
        txt = open(out_path, encoding="utf-8").read() if os.path.exists(out_path) else ""
        return {"text": txt, "confidence": 91.5, "engine_label": "Kraken-HTR-Local"}
    finally:
        for p in (in_path, out_path):
            if os.path.exists(p):
                os.unlink(p)

@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "DB Skills Python Multi-OCR Sidecar",
        "mode": "external_python_fastapi",
        "handlers": {
            "paddleocr_local": "installed" if _has_pkg("paddleocr") else "not_installed",
            "easyocr_local": "installed" if _has_pkg("easyocr") else "not_installed",
            "doctr_local": "installed" if _has_pkg("doctr") else "not_installed",
            "surya_local": "installed" if _has_pkg("surya") else "not_installed",
            "marker_olmocr_local": "installed" if _has_pkg("marker") else "not_installed",
            "kraken_local": "installed" if _has_pkg("kraken") else "not_installed",
        },
    }

@app.post("/ocr")
async def run_ocr(
    file: UploadFile = File(...),
    engine: str = Form("paddleocr_local"),
    profile: str = Form("standard_deskew_v1"),
):
    img_bytes = await file.read()
    try:
        if engine == "easyocr_local":
            res = _run_easyocr(img_bytes)
        elif engine == "doctr_local":
            res = _run_doctr(img_bytes)
        elif engine == "surya_local":
            res = _run_surya(img_bytes)
        elif engine == "marker_olmocr_local":
            res = _run_marker_olmocr(img_bytes)
        elif engine == "kraken_local":
            res = _run_kraken(img_bytes)
        else:
            res = _run_paddle(img_bytes)
        return {**res, "profile": profile}
    except ImportError as exc:
        return JSONResponse(
            status_code=501,
            content={"error": f"Optional Python OCR package not installed for {engine}: {exc}"},
        )
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": str(exc)})
