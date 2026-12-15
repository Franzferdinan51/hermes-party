"""Hermes Agent plugin entry point for Hermes Party.

Registers:
- `hermes_party` tool: start/stop/inspect the local Hermes Party hosting server.
- `/party` slash command: quick start/stop/status from any Hermes chat surface.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict

_PLUGIN_DIR = Path(__file__).resolve().parent
if str(_PLUGIN_DIR) not in sys.path:
    sys.path.insert(0, str(_PLUGIN_DIR))

from party_host import get_status, start_server, stop_server  # noqa: E402


def _format_status(st: Dict[str, Any]) -> str:
    if not st.get("ok", True):
        return f"Hermes Party host error: {st.get('error', 'unknown error')}"
    if not st.get("running"):
        return "Hermes Party host is stopped. Run `/party start` or open the Hermes Party tab in Hermes Desktop."
    lines = [
        f"Hermes Party host is running on {st['localUrl']} (rooms: {st.get('rooms', 0)}, peers: {st.get('peers', 0)}).",
    ]
    lan = st.get("lanUrls") or []
    if lan:
        lines.append("LAN invite URLs (same Wi-Fi): " + ", ".join(lan))
    lines.append("Open Hermes Party in the sidebar (or the URL above) to CREATE ROOM or JOIN ROOM.")
    return "\n".join(lines)


def register(ctx: Any) -> None:
    schema = {
        "name": "hermes_party",
        "description": (
            "Start, stop, or check status of the local Hermes Party multiplayer board game host "
            "(node server/index.mjs) on this computer. Returns localUrl, LAN invite URLs, and room counts."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["status", "start", "stop"],
                    "description": "Whether to check status, start local hosting, or stop it.",
                },
                "port": {
                    "type": "integer",
                    "description": "Optional TCP port (1024-65535, default 8765).",
                },
            },
            "required": ["action"],
        },
    }

    def handle_tool(params: Dict[str, Any], **_kwargs: Any) -> str:
        action = (params or {}).get("action", "status")
        port = (params or {}).get("port")
        try:
            if action == "start":
                res = start_server(port)
            elif action == "stop":
                res = stop_server()
            else:
                res = get_status(port)
        except ValueError as exc:
            res = {"ok": False, "error": str(exc)}
        return json.dumps(res, ensure_ascii=False)

    ctx.register_tool(
        name="hermes_party",
        toolset="hermes_party",
        schema=schema,
        handler=handle_tool,
    )

    def handle_command(args: str = "", **_kwargs: Any) -> str:
        parts = (args or "").strip().split()
        verb = parts[0].lower() if parts else "start"
        port = None
        if len(parts) > 1:
            try:
                port = int(parts[1])
            except ValueError:
                return f"Invalid port: {parts[1]}"
        try:
            if verb in ("stop", "off", "down"):
                return _format_status(stop_server())
            if verb in ("status", "info"):
                return _format_status(get_status(port))
            if verb in ("start", "play", "open", "on"):
                return _format_status(start_server(port))
        except ValueError as exc:
            return f"Hermes Party error: {exc}"
        return "Usage: /party [start [port] | stop | status]"

    ctx.register_command(
        "party",
        handle_command,
        "Start, stop, or inspect the local Hermes Party game host.",
    )
