from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from espresso_mod import api as api_module
from espresso_mod.hal.sim import SimPlant
from espresso_mod.main import app
from espresso_mod.services.runtime import Runtime


@pytest.fixture
def runtime(monkeypatch, fake_clock):
    rt = Runtime(clock=fake_clock)
    monkeypatch.setattr(api_module, "_runtime", rt)
    yield rt
    rt.stop()


@pytest.fixture
def client(runtime):
    return TestClient(app)


# ---- /ws/kiosk ----


def test_ws_kiosk_pushes_initial_status_and_refreshes_on_message(client, runtime):
    with client.websocket_connect("/ws/kiosk") as ws:
        first = ws.receive_json()
        assert first["temp_ok"] is True
        assert first["tank_ok"] is True
        assert first["tank_has_water"] is True
        assert first["pour"]["state"] == "idle"
        assert first["grind"]["state"] == "idle"

        assert isinstance(runtime.tank, SimPlant)
        runtime.tank.has_water = False
        runtime.control.set_setpoint(95.0)
        ws.send_json({"type": "refresh"})

        updated = ws.receive_json()
        assert updated["tank_has_water"] is False
        assert updated["setpoint_c"] == 95.0
        assert updated["ready"] is False


def test_ws_kiosk_streams_periodically_on_idle_timer(client, monkeypatch):
    monkeypatch.setattr(api_module, "_WS_IDLE_INTERVAL_S", 0.01)

    with client.websocket_connect("/ws/kiosk") as ws:
        first = ws.receive_json()
        second = ws.receive_json()
        assert first["temp_ok"] is True
        assert second["temp_ok"] is True


# ---- /ws/dashboard ----


def test_ws_dashboard_pushes_full_snapshot_and_handles_window_updates(client, runtime):
    with client.websocket_connect("/ws/dashboard?seconds=30") as ws:
        snap = ws.receive_json()
        assert set(snap) == {"state", "shot", "pour", "grind", "telemetry"}
        assert snap["state"]["temp_ok"] is True
        assert snap["state"]["tank_has_water"] is True
        assert snap["shot"]["state"] == "idle"
        assert snap["pour"]["state"] == "idle"
        assert snap["grind"]["state"] == "idle"
        assert isinstance(snap["telemetry"]["points"], list)

        # Updating window or sending refresh wakes the stream immediately.
        runtime.control.set_enabled(True)
        runtime.valve.set_open(1.0)
        ws.send_json({"type": "window", "seconds": 120})

        updated = ws.receive_json()
        assert updated["state"]["control_enabled"] is True
        assert updated["state"]["valve_open"] == 1.0


def test_ws_dashboard_ignores_malformed_client_messages(client):
    with client.websocket_connect("/ws/dashboard") as ws:
        ws.receive_json()
        ws.send_text("not-json")
        snap = ws.receive_json()
        assert snap["state"]["temp_ok"] is True


def test_parse_window_update_clamps_and_validates():
    assert api_module._parse_window_update('{"type":"window","seconds":120}', 60.0) == 120.0
    assert api_module._parse_window_update('{"type":"window","seconds":0}', 60.0) == 0.1
    assert api_module._parse_window_update('{"type":"window","seconds":9999}', 60.0) == 3600.0
    assert api_module._parse_window_update('{"type":"window","seconds":true}', 60.0) == 60.0
    assert api_module._parse_window_update('{"type":"refresh"}', 60.0) == 60.0
    assert api_module._parse_window_update("garbage", 60.0) == 60.0
