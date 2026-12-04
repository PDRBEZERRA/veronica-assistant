"""Reconhecimento local restrito às três saudações da inicialização."""
import hashlib
import json
import os
import tempfile
import urllib.request
import zipfile
from functools import lru_cache
from pathlib import Path

NAME = "vosk-model-small-pt-0.3"
SHA256 = "6e1ce909032e1afa7a88e68a3d628ecafff302bdf195befab308826c395e93b7"
GREETINGS = ("bom dia", "boa tarde", "boa noite")


@lru_cache(maxsize=1)
def speech_model():
    from vosk import Model, SetLogLevel
    root = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Veronica" / "models"
    target = root / NAME
    if not target.exists():
        root.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=root) as temp:
            archive = Path(temp) / "pt.zip"
            with urllib.request.urlopen(f"https://alphacephei.com/vosk/models/{NAME}.zip", timeout=40) as response:
                archive.write_bytes(response.read())
            if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
                raise ValueError("O modelo de voz recebido está incompleto.")
            with zipfile.ZipFile(archive) as z:
                z.extractall(temp)
            (Path(temp) / NAME).rename(target)
    SetLogLevel(-1)
    return Model(str(target))


def listen_greeting(stop):
    import pyaudio
    from vosk import KaldiRecognizer
    model = speech_model()
    if stop.is_set():
        return None
    mic = pyaudio.PyAudio()
    try:
        stream = mic.open(format=pyaudio.paInt16, channels=1, rate=16000, input=True, frames_per_buffer=2048)
        try:
            rec = KaldiRecognizer(model, 16000, json.dumps([*GREETINGS, "[unk]"]))
            rec.SetWords(True)
            while not stop.is_set():
                if rec.AcceptWaveform(stream.read(2048, exception_on_overflow=False)):
                    result = json.loads(rec.Result())
                    words = result.get("text", "").split()
                    for pair in zip(words, words[1:]):
                        phrase = " ".join(pair)
                        if phrase in GREETINGS:
                            return phrase
        finally:
            stream.close()
    finally:
        mic.terminate()
