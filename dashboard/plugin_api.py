"""Hermes Party dashboard/desktop plugin backend.

Mounted at `/api/plugins/hermes-party/*` by Hermes Agent.
"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Dict, Optional

_PLUGIN_DIR = Path(__file__).resolve().parent.parent
if str(_PLUGIN_DIR) not in sys.path:
    sys.path.insert(0, str(_PLUGIN_DIR))

from party_host import apply_update, check_update, get_status, start_server, stop_server  # noqa: E402

try:
    from fastapi import APIRouter, Body, HTTPException
except Exception:  # Allows standalone Python unit tests without FastAPI installed.
    class HTTPException(Exception):  # type: ignore[no-redef]
        def __init__(self, status_code: int, detail: str):
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail

    def Body(default: Any = None, **_kwargs: Any) -> Any:  # type: ignore[misc]
        return default

    class APIRouter:  # type: ignore[no-redef]
        def __init__(self) -> None:
            self.routes: Dict[str, Any] = {}

        def get(self, path: str, *_args: Any, **_kwargs: Any):
            def wrap(fn: Any) -> Any:
                self.routes[f"GET {path}"] = fn
                return fn
            return wrap

        def post(self, path: str, *_args: Any, **_kwargs: Any):
            def wrap(fn: Any) -> Any:
                self.routes[f"POST {path}"] = fn
                return fn
            return wrap


router = APIRouter()


@router.get("/status")
def api_status(port: Optional[int] = None) -> Dict[str, Any]:
    try:
        return get_status(port)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/start")
def api_start(payload: Optional[Dict[str, Any]] = Body(default=None)) -> Dict[str, Any]:
    raw_port = payload.get("port") if isinstance(payload, dict) else None
    try:
        res = start_server(raw_port)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not res.get("ok", True):
        raise HTTPException(status_code=500, detail=res.get("error") or "Failed to start server")
    return res


@router.post("/stop")
def api_stop() -> Dict[str, Any]:
    return stop_server()


@router.get("/update")
def api_update_check(fetch: bool = True) -> Dict[str, Any]:
    return check_update(fetch=fetch)


@router.post("/update")
def api_update_apply() -> Dict[str, Any]:
    res = apply_update()
    if res.get("error") and not res.get("updated"):
        raise HTTPException(status_code=500, detail=res["error"])
    return res
