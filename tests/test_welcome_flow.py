import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import welcome_flow as module


@pytest.mark.asyncio
@pytest.mark.parametrize("match", [True, False])
async def test_reply_precedes_camera_and_match_controls_access(monkeypatch, match):
    trace = []

    class Socket:
        async def emit(self, event, data, to):
            assert to == "primary"
            trace.append(data["phase"])

        async def call(self, event, data, to, timeout):
            assert event == "welcome_reply" and data["text"].startswith("Boa noite!")
            trace.append("spoken")

    class Face:
        reference_landmarks = object()
        authenticated = False

        def __init__(self, *args):
            trace.append("camera")

        async def start_authentication_loop(self):
            self.authenticated = match

        def stop(self):
            pass

    monkeypatch.setattr(module, "listen_greeting", lambda stop: "boa noite")
    monkeypatch.setattr(module, "FaceAuthenticator", Face)
    flow = module.WelcomeFlow(Socket(), AsyncMock(return_value=b"audio"))
    flow.begin("primary")
    first = flow.task
    flow.begin("primary")
    assert flow.task is first
    assert flow.begin("second")["phase"] == "busy"
    await first
    assert [event for event in trace if event != "spoken"] == ["listening", "reply", "face", "camera", "verified" if match else "error"]
    assert "spoken" in trace
    assert flow.verified("primary") == match
    assert not flow.verified("second")
    flow.close()
    assert not flow.verified()


@pytest.mark.asyncio
async def test_match_releases_dashboard_while_greeting_audio_is_pending(monkeypatch):
    voice_started = asyncio.Event()
    voice_cancelled = asyncio.Event()

    async def slow_voice(text):
        voice_started.set()
        try:
            await asyncio.Future()
        finally:
            voice_cancelled.set()

    class Face:
        reference_landmarks = object()
        authenticated = True

        def __init__(self, *args):
            pass

        async def start_authentication_loop(self):
            await voice_started.wait()

        def stop(self):
            pass

    monkeypatch.setattr(module, "FaceAuthenticator", Face)
    flow = module.WelcomeFlow(AsyncMock(), slow_voice)
    flow.begin("primary", greeting="bom dia")
    await asyncio.wait_for(flow.task, timeout=2)
    assert flow.verified("primary")
    assert voice_cancelled.is_set()


@pytest.mark.asyncio
async def test_lost_microphone_keeps_screen_locked(monkeypatch):
    def broken(stop):
        raise OSError("microfone ausente")
    monkeypatch.setattr(module, "listen_greeting", broken)
    face = AsyncMock()
    monkeypatch.setattr(module, "FaceAuthenticator", face)
    flow = module.WelcomeFlow(AsyncMock(), AsyncMock())
    flow.begin("primary")
    await flow.task
    assert flow.state["phase"] == "error" and flow.state["manual"]
    assert not flow.verified()
    face.assert_not_called()
