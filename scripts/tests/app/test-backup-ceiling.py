"""Full HTTP round trip at both Atlas ZIP limits. Requires Python 3.11+ and a production build."""
import hashlib
import http.client
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
import zipfile
from contextlib import contextmanager
from pathlib import Path

APP = Path(__file__).resolve().parents[3] / "app"
DIST = os.getenv("ATLAS_DIST_DIR", "test-results/builds/ui-tools")
SIZE = 1024**3
COUNT = 40000
START = time.monotonic()


def log(*args):
    print(f"{time.monotonic()-START:.1f}s", *args, flush=True)


def env(folder):
    return dict(os.environ, DATA_DIR=str(folder), ATLAS_DIST_DIR=DIST,
                ATLAS_CLI_MANAGED="0", ATLAS_LIBRARY_MANAGER="0")


def initialize(folder):
    folder.mkdir()
    subprocess.run(["node", "../scripts/setup/bootstrap.mjs"], cwd=APP, env=env(folder), check=True)
    assert all((folder / item).exists() for item in ["docs", "history", "uploads", "db.json"])


def populate(folder):
    db = json.loads((folder / "db.json").read_bytes())
    db["folders"] = [{"path": "topic", "title": "Kiểm thử", "imageId": None}]
    db["assets"] = []
    used = 0
    (folder / "docs/topic").mkdir()
    for i in range(1000):
        name = f"doc-{i}"
        doc = folder / "docs/topic" / (name + ".md")
        used += doc.write_bytes(f"# Tài liệu {i}\n\nUnicode · 中文 · 日本語\n".encode())
        history = folder / "history/topic" / name
        history.mkdir(parents=True)
        for j in range(19 + (i < 488)):
            stem = history / f"2026-01-01T00-00-{j:02d}-000Z_{uuid.uuid4()}"
            used += stem.with_suffix(".md").write_bytes(f"# {name} version {j}\n".encode())
            meta = dict(capturedAt=f"2026-01-01T00:00:{j:02d}.000Z", reason="edit", pinned=j == 0)
            used += stem.with_suffix(".json").write_bytes(json.dumps(meta).encode())
        if i % 250 == 249:
            log("Documents written", i+1)
    for i in range(23):
        key = str(uuid.uuid4())
        db["assets"].append(dict(id=key, storedName=key+".txt", filename=f"sample-{i}.txt",
            size=45*1024**2, mimeType="text/plain", source="upload", alt="", createdAt="2026-01-01T00:00:00Z"))
    def encode():
        return json.dumps(db, ensure_ascii=False).encode()
    db["assets"][-1]["size"] += SIZE-used-len(encode())-sum(a["size"] for a in db["assets"])
    used += (folder / "db.json").write_bytes(encode())
    for i, asset in enumerate(db["assets"]):
        left = asset["size"]
        assert 0 < left <= 50*1024**2
        block = bytes([65+i])*1024**2
        with (folder / "uploads" / asset["storedName"]).open("xb") as out:
            while left:
                n = out.write(block[:left])
                used += n
                left -= n
    assert used == SIZE, used


def inventory(root):
    result = {}
    for name in ["db.json", "docs", "uploads", "history"]:
        base = root / name
        for file in ([base] if base.is_file() else base.rglob("*")):
            if file.is_file():
                with file.open("rb") as stream:
                    result[file.relative_to(root).as_posix()] = (
                        file.stat().st_size, hashlib.file_digest(stream, "sha256").hexdigest())
    return result


def compare(label, expected, actual):
    missing = sorted(expected.keys()-actual.keys())
    extra = sorted(actual.keys()-expected.keys())
    different = [f for f in expected.keys() & actual.keys() if expected[f] != actual[f]]
    log(label, "files", len(actual), "bytes", sum(x[0] for x in actual.values()),
        "missing", len(missing), "extra", len(extra), "mismatch", len(different))
    assert not (missing or extra or different), (missing[:5], extra[:5], different[:5])


@contextmanager
def server(root):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    proc = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "--hostname",
                             "127.0.0.1", "--port", str(port)], cwd=APP, env=env(root),
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        for _ in range(120):
            if proc.poll() is not None:
                raise RuntimeError("Atlas stopped")
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
            try:
                conn.request("GET", "/api/health")
                if conn.getresponse().status == 200:
                    break
            except OSError:
                pass
            finally:
                conn.close()
            time.sleep(.25)
        else:
            raise RuntimeError("Startup timed out")
        yield http.client.HTTPConnection("127.0.0.1", port, timeout=1800, blocksize=1024**2)
    finally:
        proc.terminate()
        proc.wait(timeout=30)


def run(work):
    source, target, archive = work/"source", work/"target", work/"library.zip"
    initialize(source)
    initialize(target)
    populate(source)
    log("Reading source hashes")
    before = inventory(source)
    assert len(before) == COUNT and sum(v[0] for v in before.values()) == SIZE
    log("Source", COUNT, SIZE)
    with server(source) as conn:
        conn.request("GET", "/api/backup?check=1")
        check = json.load(conn.getresponse())
        log("Preflight", check)
        assert check["ok"] and check["files"] == COUNT and check["uncompressedBytes"] == SIZE
        assert check["limits"]["maxDataFiles"] == COUNT and check["limits"]["maxUncompressedBytes"] == SIZE
        log("Export started")
        conn.request("GET", "/api/backup")
        response = conn.getresponse()
        if response.status != 200:
            raise RuntimeError(response.read(1000))
        with archive.open("xb") as out:
            shutil.copyfileobj(response, out, 1024**2)
        conn.close()
        assert archive.stat().st_size == int(response.getheader("content-length"))
        log("Export completed, ZIP bytes", archive.stat().st_size)
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        assert len(names) == len(set(names)) == COUNT+1
        manifest = json.loads(z.read("atlas-manifest.json"))["files"]
        assert manifest == {k: v[1] for k, v in before.items()}
        extracted = {}
        for item in z.infolist():
            if item.filename == "atlas-manifest.json":
                continue
            with z.open(item) as stream:
                extracted[item.filename] = (item.file_size, hashlib.file_digest(stream, "sha256").hexdigest())
        compare("ZIP", before, extracted)
    with server(target) as conn:
        log("Restore started")
        with archive.open("rb") as stream:
            conn.request("POST", "/api/backup", stream, {"Content-Type":"application/zip",
                         "Content-Length": str(archive.stat().st_size)})
            response = conn.getresponse()
            if response.status != 200:
                raise RuntimeError(response.read(1000))
            result = json.load(response)
        conn.close()
        log("Restore response", result["ok"], result["files"], result["uncompressedBytes"])
        assert result["ok"] and result["files"] == COUNT and result["uncompressedBytes"] == SIZE
        compare("Restored", before, inventory(target))
        assert not (target/".import-journal.json").exists()
    compare("Source after export", before, inventory(source))


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O so all checks are active")
    assert (APP/DIST/"BUILD_ID").exists(), "Build the app first and set ATLAS_DIST_DIR"
    assert shutil.disk_usage(tempfile.gettempdir()).free > 7*SIZE
    with tempfile.TemporaryDirectory(prefix="atlas-ceiling-") as tmp:
        log("Isolated workspace", tmp)
        run(Path(tmp))
    log("PASS: 1 GiB, 40,000 files, HTTP export and restore, path, length and SHA-256")
