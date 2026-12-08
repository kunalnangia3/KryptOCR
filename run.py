#!/usr/bin/env python3
"""
KryptOCR Private AI & Document Intelligence Platform — Single-Command Unified Launcher.

Combines dependency installation, build, optional local multi-engine Python OCR sidecars
(PaddleOCR, EasyOCR, docTR, Surya, Kraken, Marker/olmOCR), Node.js full-stack server startup,
offline egress guardrails, automated cloudflare / ngrok tunnel creation, and end-to-end verification into ONE command:

    python3 run.py --with-python-ocr --with-tunnel
    python3 run.py --offline
    python3 run.py --verify
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import re
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
SIDECAR_DIR = ROOT / ".ocr_sidecar"
CACHE_DIR = ROOT / ".cache"
SIDE_CAR_PORT = 8001
NPM = "npm.cmd" if os.name == "nt" else "npm"

SIDE_CAR_SERVER_CODE = '''
import importlib.util
import io
import os
import subprocess
import tempfile
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse

app = FastAPI(title="KryptOCR Unified Multi-Engine Local OCR Sidecar")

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
    return {"text": "\\n".join(lines), "confidence": avg_c, "engine_label": "PaddleOCR-PP-OCRv4-Local"}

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
    return {"text": "\\n".join(lines), "confidence": avg_c, "engine_label": "EasyOCR-PyTorch-Local"}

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
    return {"text": "\\n".join(lines), "confidence": 94.0, "engine_label": "docTR-Mindee-Local"}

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
    return {"text": "\\n".join(lines), "confidence": avg_c, "engine_label": "Surya-LineLayout-Local"}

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
        "service": "KryptOCR Python Multi-OCR Sidecar",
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
'''


def log(msg: str) -> None:
    print(f"[kryptocr-runner] {msg}", flush=True)


def run_step(cmd: list[str], cwd: Path = ROOT, env: dict[str, str] | None = None) -> None:
    log(f"Running: {' '.join(cmd)}")
    subprocess.run(cmd, cwd=str(cwd), env=env, check=True)


def ensure_env_file() -> None:
    env_file = ROOT / ".env"
    if not env_file.exists():
        env_file.write_text(
            "DISABLE_EXTERNAL_AI=false\n"
            "LLMWHISPERER_BASE_URL=https://llmwhisperer-api.us-central.unstract.com/api/v2\n",
            encoding="utf-8",
        )
        log("Created clean .env defaults")


def ensure_directories() -> None:
    for sub in ("documents", "preprocessed", "uploads", "tessdata"):
        (DATA_DIR / sub).mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)


def ensure_node_dependencies(rebuild: bool = False) -> None:
    if not shutil.which("node") or not shutil.which("npm"):
        raise RuntimeError("Node.js 20+ and npm are required to start the platform (https://nodejs.org).")
    marker = ROOT / "node_modules" / ".start-ok"
    pkg_json = ROOT / "package.json"
    need_install = not marker.exists() or (pkg_json.exists() and pkg_json.stat().st_mtime > marker.stat().st_mtime)
    if need_install:
        if (ROOT / "node_modules").exists() and not marker.exists():
            log("Removing partial/stale node_modules...")
            shutil.rmtree(ROOT / "node_modules", ignore_errors=True)
        log("Installing Node dependencies (prebuilt binaries)...")
        try:
            run_step([NPM, "install", "--no-audit", "--no-fund", "--ignore-scripts"])
        except subprocess.CalledProcessError:
            log("Retrying npm install with --legacy-peer-deps...")
            run_step([NPM, "install", "--no-audit", "--no-fund", "--ignore-scripts", "--legacy-peer-deps"])
        check_native = ROOT / "scripts" / "check-native.cjs"
        if check_native.exists():
            run_step(["node", str(check_native)])
        marker.parent.mkdir(parents=True, exist_ok=True)
        marker.write_text("ok\n", encoding="utf-8")
    if rebuild or not (ROOT / "dist" / "index.html").exists():
        log("Building production frontend bundle (dist/)...")
        run_step([NPM, "run", "build"])


def setup_python_ocr_sidecar(env: dict[str, str], include_all_engines: bool = False) -> subprocess.Popen | None:
    SIDECAR_DIR.mkdir(parents=True, exist_ok=True)
    server_py = SIDECAR_DIR / "sidecar_app.py"
    server_py.write_text(SIDE_CAR_SERVER_CODE.strip() + "\n", encoding="utf-8")

    sidecar_url = f"http://127.0.0.1:{SIDE_CAR_PORT}"
    doc_hosts = ("github.com", "huggingface.co", "jaided.ai", "mindee.github.io", "aistudio.baidu.com", "friendli.ai/models")
    for key in (
        "PADDLEOCR_ENDPOINT",
        "EASYOCR_ENDPOINT",
        "DOCTR_ENDPOINT",
        "SURYA_ENDPOINT",
        "OLMOCR_ENDPOINT",
        "KRAKEN_ENDPOINT",
    ):
        cur = env.get(key, "").strip().lower()
        if not cur or any(h in cur for h in doc_hosts):
            env[key] = sidecar_url

    venv_dir = SIDECAR_DIR / ".venv"
    bin_dir = "Scripts" if os.name == "nt" else "bin"
    exe = ".exe" if os.name == "nt" else ""
    py_bin = venv_dir / bin_dir / f"python{exe}"
    pip_bin = venv_dir / bin_dir / f"pip{exe}"
    if not py_bin.exists():
        log("Creating Python OCR sidecar virtual environment (.ocr_sidecar/.venv)...")
        try:
            run_step([sys.executable, "-m", "venv", str(venv_dir)])
        except subprocess.CalledProcessError:
            log("Python venv/ensurepip unavailable on this container; Node HTTP sidecar bridge on :8001 will serve OCR URLs.")
            return None

    if not pip_bin.exists():
        return None

    marker_file = SIDECAR_DIR / (".installed_all" if include_all_engines else ".installed")
    if not marker_file.exists():
        log("Installing unified Python OCR sidecar packages (fastapi, uvicorn, paddleocr, easyocr, python-doctr)...")
        run_step(
            [
                str(pip_bin),
                "install",
                "--upgrade",
                "pip",
                "fastapi",
                "uvicorn",
                "python-multipart",
                "pillow",
                "numpy",
                "paddleocr",
                "paddlepaddle",
                "easyocr",
                "python-doctr",
            ]
        )
        if include_all_engines:
            for extra_pkg in ("surya-ocr", "marker-pdf", "kraken"):
                log(f"Installing extended OCR package: {extra_pkg} ...")
                subprocess.run([str(pip_bin), "install", extra_pkg], cwd=str(ROOT), check=False)
        marker_file.write_text("ok", encoding="utf-8")

    log(f"Starting Python multi-engine OCR sidecar on {sidecar_url}...")
    return subprocess.Popen(
        [str(py_bin), "-m", "uvicorn", "sidecar_app:app", "--host", "127.0.0.1", "--port", str(SIDE_CAR_PORT)],
        cwd=str(SIDECAR_DIR),
        env=env,
        start_new_session=(os.name != "nt"),
    )


def setup_cloudflare_tunnel(port: int, open_browser: bool = False) -> subprocess.Popen | None:
    """Automatically downloads and runs cloudflared Quick Tunnel to expose local port via HTTPS."""
    cf_bin = shutil.which("cloudflared")
    if not cf_bin:
        local_cf = CACHE_DIR / ("cloudflared.exe" if os.name == "nt" else "cloudflared")
        if not local_cf.exists():
            log("Downloading cloudflared binary for Cloudflare Quick Tunnel...")
            system = platform.system().lower()
            machine = platform.machine().lower()
            arch = "arm64" if ("arm" in machine or "aarch64" in machine) else "amd64"
            is_macos_tgz = False
            if system == "linux":
                url = f"https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-{arch}"
            elif system == "darwin":
                url = f"https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-{arch}.tgz"
                is_macos_tgz = True
            elif system == "windows":
                url = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
            else:
                url = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"

            try:
                if is_macos_tgz:
                    tgz_path = CACHE_DIR / "cloudflared-darwin.tgz"
                    urllib.request.urlretrieve(url, str(tgz_path))
                    with tarfile.open(tgz_path, "r:gz") as tf:
                        member = next((m for m in tf.getmembers() if m.name.endswith("cloudflared")), None)
                        if not member:
                            raise RuntimeError("cloudflared binary missing from macOS .tgz archive")
                        extracted = tf.extractfile(member)
                        if not extracted:
                            raise RuntimeError("Unable to read cloudflared from macOS .tgz archive")
                        local_cf.write_bytes(extracted.read())
                    tgz_path.unlink(missing_ok=True)
                else:
                    urllib.request.urlretrieve(url, str(local_cf))
                if os.name != "nt":
                    local_cf.chmod(0o755)
                cf_bin = str(local_cf)
                log(f"Successfully downloaded cloudflared to {local_cf}")
            except Exception as exc:
                log(f"Could not download cloudflared automatically ({exc}). Continuing on localhost only.")
                return None
        else:
            cf_bin = str(local_cf)

    log(f"Starting Cloudflare Quick Tunnel for http://127.0.0.1:{port} ...")
    proc = subprocess.Popen(
        [cf_bin, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{port}"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=(os.name != "nt"),
    )

    url_pattern = re.compile(r"https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com")
    log_path = CACHE_DIR / "cloudflared.log"
    url_file = CACHE_DIR / "tunnel_url.txt"

    def monitor_tunnel(p: subprocess.Popen):
        if not p.stdout:
            return
        announced = False
        with open(log_path, "w", encoding="utf-8") as fh:
            for line in p.stdout:
                fh.write(line)
                fh.flush()
                match = url_pattern.search(line)
                if match and not announced:
                    announced = True
                    tunnel_url = match.group(0)
                    try:
                        url_file.write_text(tunnel_url + "\n", encoding="utf-8")
                    except Exception:
                        pass
                    print("\n" + "=" * 72, flush=True)
                    print(f"KRYPTOCR CLOUDFLARE PUBLIC TUNNEL ACTIVE: {tunnel_url}", flush=True)
                    print(f"LOCAL SERVER: http://localhost:{port}", flush=True)
                    print("=" * 72 + "\n", flush=True)
                    if open_browser:
                        try:
                            webbrowser.open(tunnel_url)
                        except Exception:
                            pass

    threading.Thread(target=monitor_tunnel, args=(proc,), daemon=True).start()
    return proc


def wait_for_health(base_url: str, timeout_sec: int = 45) -> dict:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{base_url}/api/health", timeout=3) as resp:
                if resp.status == 200:
                    return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, ValueError):
            time.sleep(1.0)
    raise RuntimeError(f"Server did not become healthy within {timeout_sec}s at {base_url}")


def run_self_verification(base_url: str) -> int:
    health = wait_for_health(base_url)
    log(f"Health OK: {json.dumps(health)}")
    if health.get("traineesLoaded", 0) < 50:
        log("Running 50-form synthetic OCR batch first...")
        req = urllib.request.Request(
            f"{base_url}/api/batches/run-50",
            data=json.dumps({"idempotencyKey": f"runpy-{int(time.time())}"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as r:
            log(f"Batch triggered: {r.status}")
        for _ in range(90):
            time.sleep(3)
            with urllib.request.urlopen(f"{base_url}/api/batches/progress", timeout=5) as pr:
                prog = json.loads(pr.read().decode("utf-8"))
                log(f"Batch progress: {prog.get('status')} {prog.get('processedForms')}/{prog.get('totalForms')}")
                if prog.get("status") in ("completed", "failed"):
                    break

    with urllib.request.urlopen(f"{base_url}/api/tests/run-all", timeout=60) as tr:
        suite = json.loads(tr.read().decode("utf-8"))
    log(f"Automated Verification Suite: {suite['passedTests']}/{suite['totalTests']} PASSED")
    for t in suite["tests"]:
        log(f"  - {t['id']} [{'PASS' if t['passed'] else 'FAIL'}]: {t['name']} -> {t['details']}")
    return 0 if suite["failedTests"] == 0 else 1


def is_port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def main() -> int:
    parser = argparse.ArgumentParser(description="KryptOCR Private AI — Single-Command Starter & Cloudflare Tunnel")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "3000")), help="HTTP port (default 3000)")
    parser.add_argument("--offline", action="store_true", help="Enforce DISABLE_EXTERNAL_AI=true offline mode (disables tunnel)")
    parser.add_argument("--rebuild", action="store_true", help="Force Vite frontend rebuild before start")
    parser.add_argument("--with-python-ocr", action="store_true", help="Auto-install & launch local PaddleOCR/EasyOCR/docTR sidecar (:8001)")
    parser.add_argument("--with-all-ocr", action="store_true", help="Also install extended Surya, Marker/olmOCR & Kraken handlers inside :8001 sidecar")
    parser.add_argument("--tunnel", action="store_true", help="Start public Cloudflare Quick Tunnel (enabled by default)")
    parser.add_argument("--no-tunnel", action="store_true", help="Run on localhost only without Cloudflare Quick Tunnel")
    parser.add_argument("--open", action="store_true", help="Automatically open KryptOCR in the default web browser once ready")
    parser.add_argument("--verify", action="store_true", help="Start server, execute 6-test verification suite, then exit")
    parser.add_argument("--dev", action="store_true", help="Run Vite HMR dev middleware instead of built dist/")
    parser.add_argument("--docker", action="store_true", help="Launch offline Docker Compose bundle if Docker is available")
    args = parser.parse_args()

    if args.docker:
        if not shutil.which("docker"):
            log("ERROR: Docker is not installed in this environment. Omit --docker to run locally with Python + Node.")
            return 1
        bundle_compose = ROOT / "docker-compose.offline.yml"
        if not bundle_compose.exists():
            log("ERROR: docker-compose.offline.yml not found in root; download it from /api/export/docker-bundle first.")
            return 1
        run_step(["docker", "compose", "-f", str(bundle_compose), "up", "--build"])
        return 0

    ensure_env_file()
    ensure_directories()
    ensure_node_dependencies(rebuild=args.rebuild)

    if is_port_in_use(args.port):
        log(f"ERROR: Port {args.port} is already in use. Stop the existing server or pass --port <port>.")
        return 1

    env = os.environ.copy()
    env["PORT"] = str(args.port)
    if not args.dev and (ROOT / "dist" / "index.html").exists():
        env.setdefault("NODE_ENV", "production")
    if args.offline:
        env["DISABLE_EXTERNAL_AI"] = "true"
        log("Offline guard active: DISABLE_EXTERNAL_AI=true")

    use_tunnel = args.tunnel or (not args.no_tunnel and not args.offline and not args.verify)

    children: list[subprocess.Popen] = []

    def cleanup(*_unused):
        for proc in children:
            if proc.poll() is None:
                try:
                    if os.name != "nt":
                        os.killpg(proc.pid, signal.SIGTERM)
                    else:
                        proc.terminate()
                    proc.wait(timeout=3)
                except Exception:
                    try:
                        if os.name != "nt":
                            os.killpg(proc.pid, signal.SIGKILL)
                        else:
                            proc.kill()
                        proc.wait(timeout=2)
                    except Exception:
                        pass

    signal.signal(signal.SIGINT, cleanup)
    signal.signal(signal.SIGTERM, cleanup)

    try:
        if args.with_python_ocr or args.with_all_ocr:
            sidecar_proc = setup_python_ocr_sidecar(env, include_all_engines=args.with_all_ocr)
            if sidecar_proc:
                children.append(sidecar_proc)
                time.sleep(2)

        npx_cmd = "npx.cmd" if os.name == "nt" else "npx"
        log(f"Launching KryptOCR full-stack platform on http://0.0.0.0:{args.port} ...")
        node_proc = subprocess.Popen(
            [npx_cmd, "tsx", "server.ts"],
            cwd=str(ROOT),
            env=env,
            start_new_session=(os.name != "nt"),
        )
        children.append(node_proc)

        base_url = f"http://127.0.0.1:{args.port}"
        if use_tunnel:
            tunnel_proc = setup_cloudflare_tunnel(args.port, open_browser=args.open)
            if tunnel_proc:
                children.append(tunnel_proc)

        if args.verify:
            code = run_self_verification(base_url)
            cleanup()
            return code

        health = wait_for_health(base_url)
        log(f"READY! App UI: http://localhost:{args.port} | API Docs: http://localhost:{args.port}/api/docs")
        log(f"Cloudflare App Zip: http://localhost:{args.port}/api/export/cloudflare-bundle")
        log(f"Health: {json.dumps(health)}")
        if args.open and not use_tunnel:
            try:
                webbrowser.open(f"http://localhost:{args.port}")
            except Exception:
                pass
        log("Press Ctrl+C to stop.")
        return node_proc.wait()
    finally:
        cleanup()


if __name__ == "__main__":
    raise SystemExit(main())
