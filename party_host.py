"""Local hosting manager for the Hermes Party Node.js server.

Pure standard-library module shared by the agent tool (`__init__.py`) and the
Hermes Desktop / Dashboard REST router (`dashboard/plugin_api.py`).
"""
from __future__ import annotations

import atexit
import json
import os
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

APP_ROOT = Path(__file__).resolve().parent
SERVER_ENTRY = APP_ROOT / "server" / "index.mjs"
DEFAULT_PORT = 8765
MIN_PORT = 1024
MAX_PORT = 65535

_LOCK = threading.Lock()
_PROC: Optional[subprocess.Popen[bytes]] = None
_MANAGED_PORT: Optional[int] = None
_LAST_ERROR: Optional[str] = None


def find_node() -> Optional[str]:
    """Locate a Node.js executable, including common macOS/Linux user paths."""
    found = shutil.which("node")
    if found:
        return found
    candidates = [
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        "/usr/bin/node",
        str(Path.home() / ".volta" / "bin" / "node"),
        str(Path.home() / ".fnm" / "current" / "bin" / "node"),
    ]
    nvm_dir = Path.home() / ".nvm" / "versions" / "node"
    if nvm_dir.is_dir():
        for entry in sorted(nvm_dir.iterdir(), reverse=True):
            candidates.append(str(entry / "bin" / "node"))
    for path in candidates:
        if os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    return None


def _http_json(url: str, timeout: float = 0.8) -> Optional[Dict[str, Any]]:
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return None


def _probe_party(port: int) -> Optional[Dict[str, Any]]:
    health = _http_json(f"http://127.0.0.1:{port}/health")
    if not isinstance(health, dict) or health.get("ok") is not True:
        return None
    info = _http_json(f"http://127.0.0.1:{port}/api/info") or {}
    raw_lan = info.get("lanUrls")
    lan_urls: List[str] = [str(u) for u in raw_lan if isinstance(u, str)] if isinstance(raw_lan, list) else []
    return {
        "port": int(health.get("port", port)),
        "rooms": int(health.get("rooms", 0)),
        "peers": int(health.get("peers", 0)),
        "lanUrls": lan_urls,
    }


def _port_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.25)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def _pick_free_port(preferred: int = DEFAULT_PORT) -> int:
    for port in range(preferred, min(preferred + 25, MAX_PORT)):
        if not _port_open(port):
            return port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _validate_port(port: Optional[int]) -> Optional[int]:
    if port is None:
        return None
    if isinstance(port, bool) or not isinstance(port, int) or not (MIN_PORT <= port <= MAX_PORT):
        raise ValueError(f"port must be an integer between {MIN_PORT} and {MAX_PORT}")
    return port


def _cleanup_dead_locked() -> None:
    global _PROC, _MANAGED_PORT
    if _PROC is not None and _PROC.poll() is not None:
        _PROC = None
        _MANAGED_PORT = None


def get_status(port: Optional[int] = None) -> Dict[str, Any]:
    """Return live hosting state, URLs, room/peer counts, and diagnostics."""
    check_port = _validate_port(port)
    node_path = find_node()
    with _LOCK:
        _cleanup_dead_locked()
        managed = _PROC is not None
        pid = _PROC.pid if _PROC is not None else None
        active_port = check_port or _MANAGED_PORT or DEFAULT_PORT
        last_error = _LAST_ERROR

    probe = _probe_party(active_port)
    running = probe is not None
    actual_port = probe["port"] if probe else active_port
    local_url = f"http://127.0.0.1:{actual_port}" if running else None
    lan_urls: List[str] = probe["lanUrls"] if probe else []
    return {
        "ok": True,
        "running": running,
        "managed": managed and (_MANAGED_PORT == actual_port),
        "port": actual_port,
        "pid": pid if (managed and running) else None,
        "localUrl": local_url,
        "lanUrls": lan_urls,
        "rooms": probe["rooms"] if probe else 0,
        "peers": probe["peers"] if probe else 0,
        "nodeFound": bool(node_path),
        "serverPresent": SERVER_ENTRY.is_file(),
        "appRoot": str(APP_ROOT),
        "error": last_error if not running else None,
    }


def start_server(port: Optional[int] = None) -> Dict[str, Any]:
    """Start `node server/index.mjs` on localhost (reusing an existing instance if healthy)."""
    global _PROC, _MANAGED_PORT, _LAST_ERROR
    requested = _validate_port(port)

    with _LOCK:
        _cleanup_dead_locked()
        if _PROC is not None and _MANAGED_PORT is not None:
            if requested is None or requested == _MANAGED_PORT:
                existing = _probe_party(_MANAGED_PORT)
                if existing:
                    _LAST_ERROR = None
                    return get_status(_MANAGED_PORT)

        target_port = requested or DEFAULT_PORT
        existing = _probe_party(target_port)
        if existing:
            _LAST_ERROR = None
            return get_status(target_port)

        if _port_open(target_port):
            if requested is not None:
                _LAST_ERROR = f"Port {target_port} is already in use by another process."
                return {**get_status(target_port), "ok": False, "error": _LAST_ERROR}
            target_port = _pick_free_port(DEFAULT_PORT + 1)

        node_path = find_node()
        if not node_path:
            _LAST_ERROR = "Node.js executable not found. Install Node.js (v18+) to host Hermes Party."
            return {**get_status(target_port), "ok": False, "error": _LAST_ERROR}

        if not SERVER_ENTRY.is_file():
            _LAST_ERROR = f"Server entry not found at {SERVER_ENTRY}"
            return {**get_status(target_port), "ok": False, "error": _LAST_ERROR}

        env = os.environ.copy()
        env["PORT"] = str(target_port)
        env["HOST"] = "0.0.0.0"

        proc = subprocess.Popen(
            [node_path, str(SERVER_ENTRY)],
            cwd=str(APP_ROOT),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        _PROC = proc
        _MANAGED_PORT = target_port
        _LAST_ERROR = None

    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            stderr_msg = ""
            if proc.stderr is not None:
                try:
                    stderr_msg = proc.stderr.read().decode("utf-8", errors="replace").strip()
                except OSError:
                    stderr_msg = ""
            with _LOCK:
                if _PROC is proc:
                    _PROC = None
                    _MANAGED_PORT = None
                _LAST_ERROR = stderr_msg or f"Hermes Party server exited with code {proc.returncode}"
            return {**get_status(target_port), "ok": False, "error": _LAST_ERROR}
        if _probe_party(target_port):
            return get_status(target_port)
        time.sleep(0.1)

    with _LOCK:
        _LAST_ERROR = f"Timed out waiting for Hermes Party server on port {target_port}."
    stop_server()
    return {**get_status(target_port), "ok": False, "error": _LAST_ERROR}


def stop_server() -> Dict[str, Any]:
    """Stop the plugin-managed Hermes Party server process if running."""
    global _PROC, _MANAGED_PORT, _LAST_ERROR
    with _LOCK:
        proc = _PROC
        port = _MANAGED_PORT or DEFAULT_PORT
        _PROC = None
        _MANAGED_PORT = None
        _LAST_ERROR = None

    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=2.5)
        except subprocess.TimeoutExpired:
            try:
                proc.kill()
                proc.wait(timeout=1.5)
            except OSError:
                pass
        except OSError:
            pass
    if proc is not None and proc.stderr is not None:
        try:
            proc.stderr.close()
        except OSError:
            pass
    return get_status(port)


# ---------------- in-app update ----------------
PLUGIN_NAME = "hermes-party"


def _git(*args: str, timeout: float = 30.0) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", str(APP_ROOT), *args], capture_output=True, text=True, timeout=timeout)


def _rev(ref: str) -> Optional[str]:
    res = _git("rev-parse", "--verify", "--quiet", ref)
    return res.stdout.strip() or None if res.returncode == 0 else None


def check_update(fetch: bool = True) -> Dict[str, Any]:
    """Compare the installed checkout with its upstream branch. `fetch=False` skips the network."""
    if not (APP_ROOT / ".git").exists():
        return {"ok": True, "git": False, "current": None, "latest": None, "behind": 0, "updateAvailable": False}
    error = None
    if fetch:
        try:
            res = _git("fetch", "--quiet", "origin", timeout=20.0)
            if res.returncode != 0:
                error = (res.stderr or "git fetch failed").strip()[:300]
        except (OSError, subprocess.TimeoutExpired) as exc:
            error = f"git fetch failed: {exc}"
    current = _rev("HEAD")
    latest = _rev("@{upstream}") or _rev("origin/main")
    behind = 0
    if current and latest and current != latest:
        res = _git("rev-list", "--count", f"{current}..{latest}")
        behind = int(res.stdout.strip() or 0) if res.returncode == 0 else 0
    return {"ok": error is None, "git": True, "current": current, "latest": latest, "behind": behind,
            "updateAvailable": behind > 0, "error": error}


def _hermes_update_cmd() -> Optional[List[str]]:
    """`hermes plugins update hermes-party` through the running Hermes python when it is importable."""
    try:
        import importlib.util
        if importlib.util.find_spec("hermes_cli") is not None:
            import sys
            return [sys.executable, "-m", "hermes_cli.main", "plugins", "update", PLUGIN_NAME]
    except (ImportError, ValueError):
        pass
    exe = shutil.which("hermes")
    return [exe, "plugins", "update", PLUGIN_NAME] if exe else None


def _refresh_desktop_half() -> Optional[str]:
    """Copy the new desktop/plugin.js into Hermes Desktop's plugin root (what the app does on a rescan)."""
    try:
        from hermes_constants import get_default_hermes_root  # type: ignore
        from hermes_cli.desktop_plugin_halves import reconcile_desktop_halves_report  # type: ignore
        from hermes_cli.desktop_plugin_install import desktop_plugins_root  # type: ignore
    except ImportError:
        return None
    try:
        report = reconcile_desktop_halves_report(get_default_hermes_root(), desktop_plugins_root())
        refused = [r for r in report.get("refused", []) if r.get("name") == PLUGIN_NAME]
        return f"desktop half refused: {refused[0].get('reason')}" if refused else None
    except Exception as exc:  # best effort: the app also reconciles on its next rescan
        return f"desktop half refresh failed: {exc}"


def apply_update() -> Dict[str, Any]:
    """Pull the latest release, refresh the desktop half, and restart a running managed server."""
    before = check_update(fetch=True)
    if not before.get("git"):
        return {**before, "ok": False, "error": "Not a git install; reinstall with `hermes plugins install rlaope/hermes-party`."}
    if not before.get("updateAvailable"):
        return {**before, "updated": False}
    with _LOCK:
        was_running = _PROC is not None and _PROC.poll() is None
        port = _MANAGED_PORT
    output, error = "", None
    cmd = _hermes_update_cmd()
    try:
        if cmd:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, stdin=subprocess.DEVNULL,
                                 env={**os.environ, "NO_COLOR": "1"})
            output = (res.stdout + res.stderr).strip()
            if res.returncode != 0:
                error = output[-400:] or f"hermes plugins update exited {res.returncode}"
        else:
            res = _git("pull", "--ff-only", "--quiet", timeout=120.0)
            output = (res.stdout + res.stderr).strip()
            if res.returncode != 0:
                error = output[-400:] or "git pull failed"
    except (OSError, subprocess.TimeoutExpired) as exc:
        error = f"update failed: {exc}"
    after = check_update(fetch=False)
    moved = after.get("current") != before.get("current")
    desktop_note = _refresh_desktop_half() if moved else None
    if moved and was_running:
        stop_server()
        start_server(port)
    return {**after, "ok": error is None and moved, "updated": moved, "previous": before.get("current"),
            "restartedServer": bool(moved and was_running), "desktopNote": desktop_note,
            "error": error if error or moved else "Update did not move the checkout.", "log": output[-1500:]}


atexit.register(stop_server)
