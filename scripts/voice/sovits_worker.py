#!/usr/bin/env python3
"""So-VITS-SVC 4.1 歌声转换的分阶段执行器（供 /唱歌 的 yousa 声线使用）。

设计目标：降低显存峰值并避开模型跨设备搬运/长期驻留造成的原生崩溃。
常驻 worker（父进程，仅 CPU 轻量调度）、HTDemucs 分离（子进程 A）、So-VITS 换声（子进程 B）
按顺序运行；每个 GPU 阶段使用独立进程，结束后立即释放显存与内存。

- 父进程：SoVitsSingingWorker.sing() 读取输入 → 调子进程 A 分离 → 选段 → 调子进程 B 换声 → 混音落盘。
- 子进程 A：`--task separate` → run_separate_task()（HTDemucs）。
- 子进程 B：`--task sovits-convert` → run_sovits_convert_task()（SoVitsEngine）。
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

from sovits_engine import SoVitsEngine, normalize_sovits_params


def _log(message):
    print(f"[voice-worker] {message}", file=sys.stderr, flush=True)


def _tail(text, limit=1200):
    value = str(text or "").strip()
    if len(value) <= limit:
        return value
    return value[-limit:]


def _child_env():
    return {
        **os.environ,
        "OMP_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
        "OPENBLAS_NUM_THREADS": "1",
        "KMP_DUPLICATE_LIB_OK": os.environ.get("KMP_DUPLICATE_LIB_OK") or "TRUE",
        "PYTHONUNBUFFERED": "1",
        "PYTHONIOENCODING": "utf-8",
    }


def _read_stereo_44k(path):
    wav, sr = sf.read(path, dtype="float32", always_2d=True)
    if wav.shape[0] == 0:
        raise RuntimeError("输入音频为空")
    if wav.shape[1] == 1:
        wav = np.repeat(wav, 2, axis=1)
    elif wav.shape[1] > 2:
        wav = wav[:, :2]
    if sr != 44100:
        wav = soxr.resample(wav, sr, 44100, quality="HQ").astype(np.float32)
        sr = 44100
    return np.ascontiguousarray(wav, dtype=np.float32), sr


def run_separate_task(args):
    """子进程 A：HTDemucs 分离人声/伴奏，写出两个 44.1kHz 单声道 float WAV。"""
    input_wav = os.path.abspath(args.input_wav)
    vocals_out = os.path.abspath(args.vocals_out)
    acc_out = os.path.abspath(args.acc_out)
    if not os.path.isfile(input_wav):
        raise RuntimeError(f"输入文件不存在：{input_wav}")

    import torch

    torch.set_num_threads(1)
    device = "cuda:0" if str(args.device).startswith("cuda") and torch.cuda.is_available() else "cpu"
    wav, sr = _read_stereo_44k(input_wav)

    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    t0 = time.time()
    model = get_model("htdemucs")
    model.eval()
    for param in model.parameters():
        param.requires_grad_(False)
    model.to(device)
    vi = list(model.sources).index("vocals")
    mix = torch.from_numpy(wav.T.copy())
    ref = mix.mean(0)
    mean = ref.mean()
    std = ref.std() + 1e-8
    normalized = ((mix - mean) / std).unsqueeze(0).to(device)
    with torch.inference_mode():
        out = apply_model(
            model,
            normalized,
            device=device,
            shifts=1,
            split=True,
            overlap=0.25,
            progress=False,
        )[0]
    out = (out * std + mean).to("cpu")
    vocals = out[vi].mean(0).numpy().astype(np.float32)
    acc = sum(out[i] for i in range(len(model.sources)) if i != vi).mean(0).numpy().astype(np.float32)
    sf.write(vocals_out, vocals, sr, subtype="FLOAT")
    sf.write(acc_out, acc, sr, subtype="FLOAT")
    _log(f"分阶段分离完成 Demucs={round(time.time() - t0, 2)}s 输入={round(wav.shape[0] / sr, 2)}s")


def run_sovits_convert_task(args):
    """子进程 B：加载 So-VITS 模型并转换一段人声，写出 float WAV。"""
    input_wav = os.path.abspath(args.input_wav)
    output_wav = os.path.abspath(args.output_wav)
    if not os.path.isfile(input_wav):
        raise RuntimeError(f"输入人声不存在：{input_wav}")
    params = normalize_sovits_params(
        {
            "f0Predictor": args.f0_predictor,
            "clusterInferRatio": args.cluster_infer_ratio,
            "noiceScale": args.noice_scale,
            "f0UpKey": args.f0_up_key,
            "autoPredictF0": args.auto_predict_f0,
            "padSeconds": args.pad_seconds,
            "sliceDb": args.slice_db,
            "clipSeconds": args.clip_seconds,
        }
    )
    engine = SoVitsEngine(
        model_path=args.model_path,
        config_path=args.config_path,
        cluster_path=args.cluster_path,
        sovits_root=args.sovits_root,
        device=args.device,
        params=params,
    )
    audio, sr, convert_elapsed = engine.convert(input_wav)
    sf.write(output_wav, audio, sr, subtype="FLOAT")
    print(
        json.dumps({"sampleRate": sr, "samples": int(len(audio)), "convertSec": convert_elapsed}, ensure_ascii=False),
        flush=True,
    )


def _pick_window_np(vocals_mono, sr, max_seconds):
    """按人声 RMS 能量挑选 max_seconds 窗口（与原 torch 版本逻辑一致）。"""
    total = len(vocals_mono)
    max_samples = int(max_seconds * sr)
    if total <= max_samples:
        return 0, total
    cumulative = np.concatenate(([0.0], np.cumsum(vocals_mono.astype(np.float64) ** 2)))
    hop = max(1, sr // 2)
    starts = list(range(0, total - max_samples + 1, hop))
    tail = total - max_samples
    if starts[-1] != tail:
        starts.append(tail)
    starts_arr = np.asarray(starts, dtype=np.int64)
    energies = cumulative[starts_arr + max_samples] - cumulative[starts_arr]
    best_start = int(starts_arr[int(np.argmax(energies))])
    return best_start, min(total, best_start + max_samples)


class SoVitsSingingWorker:
    """轻量常驻父进程：只调度独立 GPU 子进程并做混音，不导入 torch。"""

    def __init__(
        self,
        model_path: str,
        config_path: str,
        cluster_path: str = "",
        sovits_root: str = "",
        device: str = "cuda:0",
        sovits_params: dict | None = None,
        worker_script: str = "",
    ):
        self.model_path = os.path.abspath(model_path)
        self.config_path = os.path.abspath(config_path) if config_path else ""
        self.cluster_path = os.path.abspath(cluster_path) if cluster_path else ""
        self.sovits_root = os.path.abspath(sovits_root) if sovits_root else ""
        self.device = str(device or "cuda:0")
        self.params = normalize_sovits_params(sovits_params or {})
        self.worker_script = os.path.abspath(worker_script or Path(__file__).with_name("sing_worker.py"))
        self.script_path = self.worker_script

        if not os.path.isfile(self.model_path):
            raise RuntimeError(f"So-VITS 模型权重不存在：{self.model_path}")
        if not self.config_path or not os.path.isfile(self.config_path):
            raise RuntimeError(f"So-VITS 配置文件不存在：{config_path or '(空)'}")
        if not self.sovits_root or not os.path.isfile(os.path.join(self.sovits_root, "inference", "infer_tool.py")):
            raise RuntimeError(f"So-VITS 运行环境缺失：{sovits_root or '(未配置)'}")
        pretrain = Path(self.sovits_root) / "pretrain"
        required = [pretrain / "checkpoint_best_legacy_500.pt"]
        if self.params["f0Predictor"] == "rmvpe":
            required.append(pretrain / "rmvpe.pt")
        elif self.params["f0Predictor"] == "fcpe":
            required.append(pretrain / "fcpe.pt")
        missing = [str(item) for item in required if not item.is_file()]
        if missing:
            raise RuntimeError("So-VITS 基础模型缺失：" + ", ".join(missing))
        self.cluster_available = bool(self.cluster_path and os.path.isfile(self.cluster_path))
        if not self.cluster_available and self.params["clusterInferRatio"] > 0:
            _log("未找到 kmeans 聚类模型，clusterInferRatio 自动降为 0")
            self.params["clusterInferRatio"] = 0.0
        _log(
            "So-VITS 分阶段工作进程就绪：脱离 torch 常驻，按任务启动独立 Demucs / So-VITS 子进程；"
            "f0_predictor={f0Predictor} cluster_infer_ratio={clusterInferRatio} noice_scale={noiceScale} "
            "f0_up_key={f0UpKey} auto_predict_f0={autoPredictF0} pad_seconds={padSeconds} "
            "slice_db={sliceDb} clip_seconds={clipSeconds}".format(**self.params)
        )

    def _run_child(self, extra_args, label: str, timeout: float = 600.0):
        command = [sys.executable, "-u", self.script_path, *extra_args]
        last_error = ""
        for attempt in range(1, 3):
            started = time.time()
            try:
                proc = subprocess.run(
                    command,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=timeout,
                    env=_child_env(),
                )
            except subprocess.TimeoutExpired as exc:
                raise RuntimeError(f"{label}超时（{timeout}s）：{_tail(exc.stderr)}") from exc
            elapsed = round(time.time() - started, 2)
            if proc.returncode == 0:
                return elapsed, proc.stdout
            last_error = f"{label}子进程异常退出 code={proc.returncode}：{_tail(proc.stderr)}"
            _log(f"{label} 第 {attempt} 次失败（{elapsed}s）：{_tail(proc.stderr, 500)}")
            deterministic_failure = bool(re.search(r"out of memory|OutOfMemoryError|cannot allocate|bad allocation", str(proc.stderr or ""), re.I))
            if attempt == 1 and elapsed < 45.0 and not deterministic_failure:
                time.sleep(1.0)
                continue
            break
        raise RuntimeError(last_error)

    def sing(self, input_path: str, output_path: str, max_seconds: float, full: bool = False):
        t_start = time.time()
        timings = {}
        tmp = tempfile.mkdtemp(prefix="mbf-sovits-")
        try:
            vocals_full = os.path.join(tmp, "vocals_full.wav")
            acc_full = os.path.join(tmp, "acc_full.wav")
            t0 = time.time()
            self._run_child(
                [
                    "--task",
                    "separate",
                    "--input-wav",
                    os.path.abspath(input_path),
                    "--vocals-out",
                    vocals_full,
                    "--acc-out",
                    acc_full,
                    "--device",
                    self.device,
                ],
                "HTDemucs 分离",
                timeout=300.0 if not full else 360.0,
            )
            timings["demucsSec"] = round(time.time() - t0, 2)

            vocals, sr = sf.read(vocals_full, dtype="float32", always_2d=False)
            acc, _ = sf.read(acc_full, dtype="float32", always_2d=False)
            vocals = np.asarray(vocals, dtype=np.float32).reshape(-1)
            acc = np.asarray(acc, dtype=np.float32).reshape(-1)
            if len(vocals) < int(3 * sr):
                raise RuntimeError("有效人声片段太短")
            if full:
                start, end = 0, min(len(vocals), len(acc))
            else:
                start, end = _pick_window_np(vocals, sr, max_seconds)
            # 若伴奏/人声长度因文件写入有细微差异，按最小长度截断
            end = min(end, len(vocals), len(acc))
            if end - start < int(3 * sr):
                raise RuntimeError("有效人声片段太短")
            vocals_seg = vocals[start:end].copy()
            acc_seg = acc[start:end].copy()

            vocal_seg_wav = os.path.join(tmp, "vocal_seg.wav")
            sf.write(vocal_seg_wav, vocals_seg, sr, subtype="FLOAT")

            converted_wav = os.path.join(tmp, "converted.wav")
            convert_args = [
                "--task",
                "sovits-convert",
                "--model-path",
                self.model_path,
                "--config-path",
                self.config_path,
                "--cluster-path",
                self.cluster_path,
                "--sovits-root",
                self.sovits_root,
                "--device",
                self.device,
                "--f0-predictor",
                str(self.params["f0Predictor"]),
                "--cluster-infer-ratio",
                str(self.params["clusterInferRatio"] if self.cluster_available else 0.0),
                "--noice-scale",
                str(self.params["noiceScale"]),
                "--f0-up-key",
                str(self.params["f0UpKey"]),
                "--pad-seconds",
                str(self.params["padSeconds"]),
                "--slice-db",
                str(self.params["sliceDb"]),
                "--clip-seconds",
                str(self.params["clipSeconds"]),
                "--input-wav",
                vocal_seg_wav,
                "--output-wav",
                converted_wav,
            ]
            if self.params["autoPredictF0"]:
                convert_args.append("--auto-predict-f0")
            t1 = time.time()
            self._run_child(convert_args, "So-VITS 换声", timeout=560.0)
            timings["sovitsSec"] = round(time.time() - t1, 2)

            conv, out_sr = sf.read(converted_wav, dtype="float32", always_2d=False)
            conv = np.asarray(conv, dtype=np.float32).reshape(-1)
            conv = np.nan_to_num(conv, nan=0.0, posinf=0.0, neginf=0.0)

            t2 = time.time()
            orig_rms = float(np.sqrt(np.mean(vocals_seg * vocals_seg) + 1e-12))
            conv_rms = float(np.sqrt(np.mean(conv * conv) + 1e-12))
            gain = float(np.clip(orig_rms / max(conv_rms, 1e-4), 0.25, 4.0))
            vocal_out = conv * gain
            if out_sr != sr:
                acc_seg = soxr.resample(acc_seg, sr, out_sr, quality="HQ").astype(np.float32)
            length = min(len(vocal_out), len(acc_seg))
            if length <= 0:
                raise RuntimeError("混音结果为空")
            mix = vocal_out[:length] + acc_seg[:length] * 0.85
            mix -= float(np.mean(mix))
            peak = float(np.max(np.abs(mix)))
            if peak > 0.95:
                mix *= 0.95 / peak
                peak = 0.95
            fade = min(int(0.04 * out_sr), length // 4)
            if fade > 1:
                ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
                mix[:fade] *= ramp
                mix[-fade:] *= ramp[::-1]
            sf.write(output_path, mix.astype(np.float32), out_sr, subtype="PCM_16")
            timings["mixSec"] = round(time.time() - t2, 2)
            timings["totalSec"] = round(time.time() - t_start, 2)
            rms = float(np.sqrt(np.mean(mix * mix) + 1e-12))
            return {
                "outputPath": output_path,
                "sampleRate": int(out_sr),
                "durationSec": round(length / out_sr, 2),
                "sourceDurationSec": round(len(vocals) / sr, 2),
                "vocalStartSec": round(start / sr, 2),
                "rms": round(rms, 4),
                "peak": round(peak, 4),
                "vocalGain": round(gain, 3),
                "backend": "sovits",
                "timings": timings,
            }
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
