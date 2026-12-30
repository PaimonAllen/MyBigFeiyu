#!/usr/bin/env python3
"""大肥鱼 /唱歌 离线歌声转换工作进程（协议入口与 RVC 路径 + 子任务入口）。

协议：从 stdin 逐行读取 JSON 任务，把结果逐行写回 **原始 stdout**；第三方库打印的
日志全部重定向到 stderr，避免污染协议。
    -> {"id": "...", "inputPath": "...", "outputPath": "...", "maxSeconds": 45}
       full=true 时忽略 maxSeconds，处理整首完整音频（不截断、不挑选副歌窗口）。
    <- {"id": "...", "ok": true, ...} / {"id": "...", "ok": false, "error": "..."}

路径：
- RVC 声线（feiyu / hanser）：HTDemucs 分离 → 选段 → RVC 换声 → 混音，模型常驻 GPU。
- So-VITS 声线（yousa 等）：本入口为轻量常驻父进程（SoVitsSingingWorker），
  按任务调用同一脚本的 `--task separate`（HTDemucs 子进程）与 `--task sovits-convert`
  （So-VITS 子进程），每阶段结束立即释放显存；详见 scripts/voice/sovits_worker.py。
- 模型/素材仅用于个人非商业用途，详见仓库 CREDITS.md、bot/assets/voice/ATTRIBUTION.md 与各模型 NOTICE。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
import traceback
from pathlib import Path

# 在 Windows 上 torch 多线程 MKL 可能触发访问冲突；必须在导入 numpy/torch 前设置。
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("NUMEXPR_NUM_THREADS", "1")


def setup_protocol():
    """把原始 stdout 留给 JSON 协议，其余 print/日志全部走 stderr。"""
    protocol_fd = os.dup(1)
    protocol = os.fdopen(protocol_fd, "w", encoding="utf-8", buffering=1)
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    try:
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    return protocol


def send(protocol, payload):
    protocol.write(json.dumps(payload, ensure_ascii=False) + "\n")
    protocol.flush()


def log(message):
    print(f"[voice-worker] {message}", file=sys.stderr, flush=True)


class SingingWorker:
    """RVC 常驻工作进程（feiyu / hanser）；So-VITS 声线走 sovits_worker.SoVitsSingingWorker 分阶段子进程。"""

    def __init__(
        self,
        model_path: str,
        index_path: str,
        device: str = "cuda:0",
        version: str = "v2",
        rvc_params: dict | None = None,
        backend: str = "rvc",
        config_path: str = "",
        cluster_path: str = "",
        sovits_root: str = "",
        sovits_params: dict | None = None,
    ):
        import numpy as np
        import soundfile as sf
        import soxr
        import torch

        self.np = np
        self.sf = sf
        self.soxr = soxr
        self.torch = torch
        self.backend = "sovits" if str(backend).lower() == "sovits" else "rvc"
        self.rvc_params = {
            "f0_method": "rmvpe",
            "f0_up_key": 0,
            "index_rate": 0.3,
            "filter_radius": 3,
            "rms_mix_rate": 1.0,
            "protect": 0.33,
        }
        if rvc_params:
            self.rvc_params.update({key: value for key, value in rvc_params.items() if value is not None})
        self.sovits_params = sovits_params or {}

        torch.set_num_threads(1)
        self.device = "cuda:0" if device.startswith("cuda") and torch.cuda.is_available() else "cpu"
        if self.device == "cpu" and device.startswith("cuda"):
            log("CUDA 不可用，回退到 CPU（会明显变慢）")

        t0 = time.time()
        from demucs.apply import apply_model
        from demucs.pretrained import get_model

        self.apply_model = apply_model
        self.demucs = get_model("htdemucs")
        self.demucs.eval()
        for param in self.demucs.parameters():
            param.requires_grad_(False)
        # So-VITS 声线在 sing() 里按需把 Demucs 搬到 GPU，空闲时放 CPU 省显存；RVC 保持原有常驻 GPU 行为
        self.demucs.to("cpu" if self.backend == "sovits" else self.device)
        self.demucs_sr = int(self.demucs.samplerate)
        self.vocals_idx = list(self.demucs.sources).index("vocals")
        log(f"HTDemucs 已加载 ({self.demucs_sr}Hz, {time.time() - t0:.1f}s)")

        self.rvc = None
        self.sovits = None
        self.rvc_sr = None
        if self.backend == "sovits":
            t1 = time.time()
            from sovits_engine import SoVitsEngine

            self.sovits = SoVitsEngine(
                model_path=model_path,
                config_path=config_path,
                cluster_path=cluster_path,
                sovits_root=sovits_root,
                device=self.device,
                params=self.sovits_params,
            )
            self.model_path = model_path
            self.config_path = config_path
            # 初始化完成后先把 So-VITS 挪到 CPU，等真正换声时再上 GPU（避免和 Demucs 同时占用显存）
            self.sovits.to("cpu")
            self._emptyCuda()
            log(f"So-VITS 声线工作进程初始化完成 ({time.time() - t1:.1f}s)")
        else:
            t1 = time.time()
            import rvc_python.infer as rvc_infer

            # rvc_python 默认会在初始化时联网下载 3 个基础模型（含用不到的 rmvpe.onnx）。
            # 基础模型由 scripts/setup-voice.ps1 预置，这里跳过在线下载。
            rvc_infer.download_rvc_models = lambda *_: None
            self.rvc = rvc_infer.RVCInference(device=self.device)
            self.rvc.load_model(model_path, version=version, index_path=index_path)
            self.model_path = model_path
            self.index_path = index_path
            self.rvc_sr = int(self.rvc.vc.tgt_sr)
            log(f"RVC 模型已加载 {os.path.basename(model_path)} ({self.rvc_sr}Hz, {time.time() - t1:.1f}s)")
            log(
                "RVC 参数：f0_method={f0_method} index_rate={index_rate} filter_radius={filter_radius} "
                "rms_mix_rate={rms_mix_rate} protect={protect} f0_up_key={f0_up_key}".format(
                    f0_method=self.rvc_params["f0_method"],
                    index_rate=self.rvc_params["index_rate"],
                    filter_radius=self.rvc_params["filter_radius"],
                    rms_mix_rate=self.rvc_params["rms_mix_rate"],
                    protect=self.rvc_params["protect"],
                    f0_up_key=self.rvc_params["f0_up_key"],
                )
            )

    def _read_audio(self, input_path: str, max_seconds: float, full: bool = False):
        """读取并统一为 44.1kHz 双声道 float32；片段模式只保留候选窗口（多留 10 秒）。"""
        np, sf, soxr = self.np, self.sf, self.soxr
        wav, sr = sf.read(input_path, dtype="float32", always_2d=True)
        if wav.shape[0] == 0:
            raise RuntimeError("输入音频为空")
        if wav.shape[1] == 1:
            wav = np.repeat(wav, 2, axis=1)
        elif wav.shape[1] > 2:
            wav = wav[:, :2]
        if sr != self.demucs_sr:
            wav = soxr.resample(wav, sr, self.demucs_sr, quality="HQ").astype(np.float32)
            sr = self.demucs_sr
        if not full and max_seconds > 0:
            # 片段模式：最多多留 10 秒，供挑选人声最饱满的一段
            limit = int((max_seconds + 10.0) * sr)
            if len(wav) > limit:
                wav = wav[:limit]
        return np.ascontiguousarray(wav, dtype=np.float32), sr

    def _emptyCuda(self):
        try:
            if self.torch.cuda.is_available():
                self.torch.cuda.empty_cache()
        except Exception:
            pass

    def _separate(self, wav):
        torch = self.torch
        mix = torch.from_numpy(wav.T.copy())
        ref = mix.mean(0)
        mean = ref.mean()
        std = ref.std() + 1e-8
        normalized = ((mix - mean) / std).unsqueeze(0).to(self.device)
        with torch.inference_mode():
            out = self.apply_model(
                self.demucs,
                normalized,
                device=self.device,
                shifts=1,
                split=True,
                overlap=0.25,
                progress=False,
            )[0]
        out = (out * std + mean).to("cpu")
        vocals = out[self.vocals_idx]
        accompaniment = torch.zeros_like(vocals)
        for idx in range(len(self.demucs.sources)):
            if idx != self.vocals_idx:
                accompaniment = accompaniment + out[idx]
        return vocals, accompaniment

    def _pick_window(self, vocals, sr: int, max_seconds: float):
        """在候选窗口里挑人声 RMS 能量最高的一段（通常落在副歌）。"""
        np = self.np
        total = int(vocals.shape[1])
        max_samples = int(max_seconds * sr)
        if total <= max_samples:
            return 0, total
        mono = vocals.mean(0).numpy().astype(np.float64)
        cumulative = np.concatenate(([0.0], np.cumsum(mono * mono)))
        hop = max(1, sr // 2)
        starts = list(range(0, total - max_samples + 1, hop))
        tail = total - max_samples
        if starts[-1] != tail:
            starts.append(tail)
        starts_arr = np.asarray(starts, dtype=np.int64)
        energies = cumulative[starts_arr + max_samples] - cumulative[starts_arr]
        best_start = int(starts_arr[int(np.argmax(energies))])
        return best_start, min(total, best_start + max_samples)

    def sing(self, input_path: str, output_path: str, max_seconds: float, full: bool = False):
        np, sf, torch = self.np, self.sf, self.torch
        timings = {}
        t_start = time.time()

        wav, sr = self._read_audio(input_path, max_seconds, full=full)
        t0 = time.time()
        if self.backend == "sovits":
            # 分阶段用 GPU：Demucs 和 So-VITS 不同时驻留显存，避免显存紧张时 OOM/崩溃
            self.sovits.to("cpu")
            self._emptyCuda()
            self.demucs.to(self.device)
            try:
                vocals, accompaniment = self._separate(wav)
            finally:
                self.demucs.to("cpu")
                self._emptyCuda()
        else:
            vocals, accompaniment = self._separate(wav)
        timings["demucsSec"] = round(time.time() - t0, 2)

        if full:
            start, end = 0, int(vocals.shape[1])
        else:
            start, end = self._pick_window(vocals, sr, max_seconds)
        vocals_seg = vocals[:, start:end].contiguous()
        accompaniment_seg = accompaniment[:, start:end].contiguous()
        if vocals_seg.shape[1] < int(3 * sr):
            raise RuntimeError("有效人声片段太短")

        with tempfile.TemporaryDirectory(prefix="mbf-voice-") as tmp:
            vocal_wav = os.path.join(tmp, "vocals.wav")
            sf.write(vocal_wav, vocals_seg.T.cpu().numpy(), sr, subtype="PCM_16")
            t1 = time.time()
            if self.backend == "sovits":
                self.sovits.to(self.device)
                try:
                    converted, out_sr, convert_elapsed = self.sovits.convert(vocal_wav)
                finally:
                    self.sovits.to("cpu")
                    self._emptyCuda()
                conv = np.asarray(converted, dtype=np.float32).reshape(-1)
                timings["sovitsSec"] = convert_elapsed
            else:
                def run_rvc(file_index: str, index_rate: float):
                    result = self.rvc.vc.vc_single(
                        sid=0,
                        input_audio_path=vocal_wav,
                        f0_up_key=int(self.rvc_params["f0_up_key"]),
                        f0_file="",
                        f0_method=str(self.rvc_params["f0_method"]),
                        file_index=file_index,
                        file_index2="",
                        index_rate=index_rate,
                        filter_radius=int(self.rvc_params["filter_radius"]),
                        resample_sr=0,
                        rms_mix_rate=float(self.rvc_params["rms_mix_rate"]),
                        protect=float(self.rvc_params["protect"]),
                    )
                    # rvc_python 的 vc_single 失败时会吞掉异常并返回 (traceback字符串, (None, None)) 元组；
                    # 成功时返回音频数组。这里必须显式识别失败元组，否则 np.asarray(tuple) 会抛出
                    # “inhomogeneous shape” 的误导性 ValueError，把真正的错误盖掉。
                    if isinstance(result, tuple):
                        detail_lines = [line.strip() for line in str(result[0] or '').splitlines() if line.strip()]
                        detail = ' | '.join(detail_lines[-3:])[:600] if detail_lines else '未知错误'
                        return None, detail
                    if isinstance(result, str) or result is None:
                        return None, (str(result)[:500] if result else '未知错误')
                    return result, None

                wanted_index_rate = float(self.rvc_params["index_rate"])
                converted, rvc_error = run_rvc(self.index_path, wanted_index_rate)
                # 索引特征混合（faiss big_npy）会额外创建数十 MB 的 numpy 临时数组；主机/显存紧张时
                # 这一步容易失败。失败后回退到无索引 RVC 再试一次（音色仍为目标声线，只少索引检索）。
                if rvc_error is not None and wanted_index_rate > 0 and self.index_path:
                    log(f"RVC 索引特征换声失败，回退无索引模式重试：{rvc_error}")
                    self._emptyCuda()
                    converted, fallback_error = run_rvc("", 0.0)
                    if fallback_error is None:
                        rvc_error = None
                        timings["rvcIndexFallback"] = True
                    else:
                        rvc_error = f"{rvc_error}；无索引回退也失败：{fallback_error}"
                if rvc_error is not None:
                    raise RuntimeError(f"RVC 换声失败：{rvc_error}")
                # rvc_python 的 vc_single 返回的是缩放到 int16 量级的 float 数组
                conv = np.asarray(converted, dtype=np.float32).reshape(-1) / 32768.0
                out_sr = self.rvc_sr
                timings["rvcSec"] = round(time.time() - t1, 2)

        t2 = time.time()
        conv = np.nan_to_num(conv, nan=0.0, posinf=0.0, neginf=0.0)
        orig = vocals_seg.mean(0).cpu().numpy().astype(np.float32)
        acc = accompaniment_seg.mean(0).cpu().numpy().astype(np.float32)

        orig_rms = float(np.sqrt(np.mean(orig * orig) + 1e-12))
        conv_rms = float(np.sqrt(np.mean(conv * conv) + 1e-12))
        gain = float(np.clip(orig_rms / max(conv_rms, 1e-4), 0.25, 4.0))
        vocal_out = conv * gain

        acc_resampled = self.soxr.resample(acc, sr, out_sr, quality="HQ").astype(np.float32)
        length = min(len(vocal_out), len(acc_resampled))
        if length <= 0:
            raise RuntimeError("混音结果为空")
        mix = vocal_out[:length] + acc_resampled[:length] * 0.85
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
            "sampleRate": out_sr,
            "durationSec": round(length / out_sr, 2),
            "sourceDurationSec": round(wav.shape[0] / sr, 2),
            "vocalStartSec": round(start / sr, 2),
            "rms": round(rms, 4),
            "peak": round(peak, 4),
            "vocalGain": round(gain, 3),
            "backend": self.backend,
            "timings": timings,
        }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--task", choices=["worker", "separate", "sovits-convert"], default="worker")
    parser.add_argument("--backend", choices=["rvc", "sovits"], default="rvc")
    parser.add_argument("--model-path", default="")
    parser.add_argument("--index-path", default="")
    parser.add_argument("--config-path", default="")
    parser.add_argument("--cluster-path", default="")
    parser.add_argument("--sovits-root", default="")
    parser.add_argument("--f0-method", default="rmvpe")
    parser.add_argument("--f0-predictor", default="rmvpe")
    parser.add_argument("--index-rate", type=float, default=0.3)
    parser.add_argument("--cluster-infer-ratio", type=float, default=0.3)
    parser.add_argument("--noice-scale", type=float, default=0.4)
    parser.add_argument("--pad-seconds", type=float, default=0.5)
    parser.add_argument("--slice-db", type=float, default=-40)
    parser.add_argument("--clip-seconds", type=float, default=20)
    parser.add_argument("--auto-predict-f0", action="store_true", default=False)
    parser.add_argument("--filter-radius", type=int, default=3)
    parser.add_argument("--rms-mix-rate", type=float, default=1.0)
    parser.add_argument("--protect", type=float, default=0.33)
    parser.add_argument("--f0-up-key", type=int, default=0)
    parser.add_argument("--device", default="cuda:0")
    parser.add_argument("--version", default="v2")
    # 供 --task separate / sovits-convert 子进程使用的路径参数
    parser.add_argument("--input-wav", default="")
    parser.add_argument("--vocals-out", default="")
    parser.add_argument("--acc-out", default="")
    parser.add_argument("--output-wav", default="")
    args = parser.parse_args()

    if args.task == "separate":
        try:
            from sovits_worker import run_separate_task

            run_separate_task(args)
            return 0
        except Exception:
            traceback.print_exc()
            return 1
    if args.task == "sovits-convert":
        try:
            from sovits_worker import run_sovits_convert_task

            run_sovits_convert_task(args)
            return 0
        except Exception:
            traceback.print_exc()
            return 1

    protocol = setup_protocol()
    try:
        if not args.model_path:
            raise RuntimeError("缺少 --model-path")
        if args.backend == "sovits":
            from sovits_worker import SoVitsSingingWorker

            worker = SoVitsSingingWorker(
                model_path=args.model_path,
                config_path=args.config_path,
                cluster_path=args.cluster_path,
                sovits_root=args.sovits_root,
                device=args.device,
                sovits_params={
                    "f0Predictor": args.f0_predictor,
                    "clusterInferRatio": args.cluster_infer_ratio,
                    "noiceScale": args.noice_scale,
                    "f0UpKey": args.f0_up_key,
                    "autoPredictF0": args.auto_predict_f0,
                    "padSeconds": args.pad_seconds,
                    "sliceDb": args.slice_db,
                    "clipSeconds": args.clip_seconds,
                },
                worker_script=os.path.abspath(__file__),
            )
        else:
            worker = SingingWorker(
                args.model_path,
                args.index_path,
                args.device,
                args.version,
                rvc_params={
                    "f0_method": args.f0_method,
                    "index_rate": args.index_rate,
                    "filter_radius": args.filter_radius,
                    "rms_mix_rate": args.rms_mix_rate,
                    "protect": args.protect,
                    "f0_up_key": args.f0_up_key,
                },
                backend="rvc",
            )
        send(protocol, {"event": "ready"})
    except Exception as exc:
        traceback.print_exc()
        send(protocol, {"event": "fatal", "error": str(exc)})
        return 1

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        job_id = None
        try:
            job = json.loads(line)
            job_id = job.get("id")
            if job.get("action") == "exit":
                send(protocol, {"id": job_id, "ok": True})
                break
            input_path = str(job["inputPath"])
            output_path = str(job["outputPath"])
            max_seconds = float(job.get("maxSeconds") or 45)
            max_seconds = min(60.0, max(5.0, max_seconds))
            full = bool(job.get("full"))
            if not os.path.isfile(input_path):
                raise FileNotFoundError(f"输入文件不存在：{input_path}")
            Path(output_path).parent.mkdir(parents=True, exist_ok=True)
            result = worker.sing(input_path, output_path, max_seconds, full=full)
            send(protocol, {"id": job_id, "ok": True, **result})
        except Exception as exc:
            log(f"任务 {job_id} 失败：{exc}")
            traceback.print_exc()
            try:
                if worker.device.startswith("cuda"):
                    worker.torch.cuda.empty_cache()
            except Exception:
                pass
            send(protocol, {"id": job_id, "ok": False, "error": str(exc), "traceback": traceback.format_exc()[-2000:]})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
