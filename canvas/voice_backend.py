"""Local speech services for the voice classroom."""
import base64
import io
import os
import shutil
import subprocess
import tempfile
import threading
import wave
from functools import lru_cache
from pathlib import Path

MODEL_NAME = os.environ.get("STUDY_ASR_MODEL", "tiny")
recognizer = None
asr_lock = threading.Lock()


@lru_cache(maxsize=24)
def synthesize(text):
    if not shutil.which("say"):
        raise ValueError("当前语音课堂的中文朗读需要 macOS 的 say。")
    if not text.strip() or len(text) > 1700:
        raise ValueError("朗读文字长度不合适。")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "speech.wav"
        result = subprocess.run(
            ["say", "-v", "Tingting", "-r", "205", "--file-format=WAVE",
             "--data-format=LEI16@22050", "-o", str(path), "-f", "-"],
            input=text.encode("utf-8"), capture_output=True, timeout=25)
        if result.returncode or not path.exists() or path.stat().st_size <= 100:
            raise ValueError("中文朗读未生成，请检查 macOS 普通话声音 Tingting。")
        return path.read_bytes()


def transcribe(encoded, vocabulary=""):
    import numpy as np
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise ValueError("当前 Python 缺少 faster-whisper。请用启动讲习室.command 开启服务。") from exc
    raw = base64.b64decode(encoded, validate=True)
    if len(raw) > 1_100_000:
        raise ValueError("请将一次追问控制在 30 秒以内。")
    try:
        with wave.open(io.BytesIO(raw)) as wav:
            if (wav.getsampwidth(), wav.getnchannels(), wav.getframerate()) != (2, 1, 16000):
                raise ValueError("语音格式应为 16 kHz 单声道 PCM。")
            samples = np.frombuffer(wav.readframes(500_000), dtype="<i2").astype(np.float32) / 32768
    except (wave.Error, EOFError) as exc:
        raise ValueError("录音不完整，请再说一次。") from exc
    if len(samples) < 3200 or not np.any(np.abs(samples) > 0.005):
        return ""
    global recognizer
    with asr_lock:
        if recognizer is None:
            try:
                recognizer = WhisperModel(MODEL_NAME, device="cpu", compute_type="int8", local_files_only=True)
            except (OSError, ValueError) as exc:
                raise ValueError("本机没有完整的转写模型 " + MODEL_NAME + "，请查看项目说明。") from exc
        parts, _ = recognizer.transcribe(samples, language="zh", beam_size=3,
                                         condition_on_previous_text=False, temperature=0,
                                         initial_prompt="以下是简体中文课堂提问。"+vocabulary[:140] if vocabulary else None)
        return "".join(p.text.strip() for p in parts if p.no_speech_prob < 0.85)[:450]
