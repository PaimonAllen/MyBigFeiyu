#!/usr/bin/env python3
"""So-VITS-SVC 4.1 歌声转换包装器（供 /唱歌 的 yousa 等声线使用）。

说明：
- 本文件只做“加载外部 So-VITS 源码 + 调用其官方推理 API”的胶水逻辑，不包含 So-VITS 源码；
  运行时从 gitignored 的 runtime/voice-sovits/so-vits-svc-4.1-Stable/（由 fetch-voice-assets.mjs 下载）
  导入 So-VITS-SVC 4.1-Stable（AGPL-3.0）。
- 模型权重位于 bot/assets/voice/models/<音色>/：
    <model>.pth + config.json + kmeans_*.pt（可选；用于聚类检索增强相似度）
- 模型仅限个人本地非商业使用；详见 CREDITS.md 与各模型目录 NOTICE.md。
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from pathlib import Path

DEFAULT_PARAMS = {
    "f0Predictor": "rmvpe",
    "clusterInferRatio": 0.3,
    "noiceScale": 0.4,
    "f0UpKey": 0,
    "autoPredictF0": False,
    "padSeconds": 0.5,
    "sliceDb": -40,
    "clipSeconds": 20,
}
VALID_F0_PREDICTORS = {"rmvpe", "fcpe", "crepe", "harvest", "pm", "dio"}


def _clamp(value, low, high, fallback):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return fallback
    if number != number:  # NaN
        return fallback
    return max(low, min(high, number))


def normalize_sovits_params(raw=None):
    """校验 worker 传入的 So-VITS 参数，防止越界值导致推理异常。"""
    merged = dict(DEFAULT_PARAMS)
    if isinstance(raw, dict):
        merged.update({key: value for key, value in raw.items() if value is not None})
    f0 = str(merged.get("f0Predictor") or merged.get("f0Method") or "").strip().lower()
    if f0 not in VALID_F0_PREDICTORS:
        f0 = DEFAULT_PARAMS["f0Predictor"]
    return {
        "f0Predictor": f0,
        "clusterInferRatio": _clamp(merged.get("clusterInferRatio"), 0.0, 1.0, DEFAULT_PARAMS["clusterInferRatio"]),
        "noiceScale": _clamp(merged.get("noiceScale"), 0.0, 1.0, DEFAULT_PARAMS["noiceScale"]),
        "f0UpKey": int(round(_clamp(merged.get("f0UpKey"), -24, 24, DEFAULT_PARAMS["f0UpKey"]))),
        "autoPredictF0": bool(merged.get("autoPredictF0")),
        "padSeconds": _clamp(merged.get("padSeconds"), 0.0, 2.0, DEFAULT_PARAMS["padSeconds"]),
        "sliceDb": _clamp(merged.get("sliceDb"), -60.0, -20.0, DEFAULT_PARAMS["sliceDb"]),
        "clipSeconds": int(round(_clamp(merged.get("clipSeconds"), 0.0, 120.0, DEFAULT_PARAMS["clipSeconds"]))),
    }


def _log(message):
    print(f"[voice-worker] {message}", file=sys.stderr, flush=True)


class SoVitsEngine:
    """加载 So-VITS-SVC 4.1 模型并做歌声转换。"""

    def __init__(
        self,
        model_path: str,
        config_path: str,
        cluster_path: str = "",
        sovits_root: str = "",
        device: str = "cuda:0",
        params: dict | None = None,
    ):
        self.model_path = os.path.abspath(model_path)
        self.config_path = os.path.abspath(config_path) if config_path else ""
        self.cluster_path = os.path.abspath(cluster_path) if cluster_path else ""
        self.sovits_root = os.path.abspath(sovits_root) if sovits_root else ""
        self.params = normalize_sovits_params(params)

        if not os.path.isfile(self.model_path):
            raise RuntimeError(f"So-VITS 模型权重不存在：{self.model_path}")
        if not self.config_path or not os.path.isfile(self.config_path):
            raise RuntimeError(f"So-VITS 配置文件不存在：{config_path or '(空)'}")
        if not self.sovits_root or not os.path.isfile(os.path.join(self.sovits_root, "inference", "infer_tool.py")):
            raise RuntimeError(
                f"So-VITS 运行环境缺失：{sovits_root or '(未配置 VOICE_SOVITS_DIR)'}，"
                "请运行 node scripts/fetch-voice-assets.mjs 下载/准备"
            )

        # So-VITS 4.1-Stable 内部用相对路径读取 pretrain/ 下的 ContentVec 与 F0 模型；
        # worker 处理的任务路径均为绝对路径，因此切换工作目录到 So-VITS 根目录。
        os.chdir(self.sovits_root)
        if self.sovits_root not in sys.path:
            sys.path.insert(0, self.sovits_root)

        pretrain_dir = Path(self.sovits_root) / "pretrain"
        required_pretrain = [pretrain_dir / "checkpoint_best_legacy_500.pt"]
        f0 = self.params["f0Predictor"]
        if f0 == "rmvpe":
            required_pretrain.append(pretrain_dir / "rmvpe.pt")
        elif f0 == "fcpe":
            required_pretrain.append(pretrain_dir / "fcpe.pt")
        missing_pretrain = [str(p) for p in required_pretrain if not p.is_file()]
        if missing_pretrain:
            raise RuntimeError(
                "So-VITS 基础模型缺失："
                + ", ".join(missing_pretrain)
                + "（请运行 node scripts/fetch-voice-assets.mjs 自动准备）"
            )

        import numpy as np
        import soundfile as sf
        import torch

        torch.set_num_threads(1)
        self.np = np
        self.sf = sf
        self.torch = torch
        self.device = "cuda:0" if str(device).startswith("cuda") and torch.cuda.is_available() else "cpu"
        if str(device).startswith("cuda") and self.device == "cpu":
            _log("CUDA 不可用，So-VITS 回退到 CPU（会明显变慢）")

        t0 = time.time()
        config_for_svc = self._prepare_config()
        try:
            from inference.infer_tool import Svc

            cluster = self.cluster_path if self.cluster_path and os.path.isfile(self.cluster_path) else ""
            self._cluster_available = bool(cluster)
            if not cluster and self.params["clusterInferRatio"] > 0:
                _log("未找到 kmeans 聚类模型，clusterInferRatio 自动降为 0")
                self.params["clusterInferRatio"] = 0.0
            self.svc = Svc(
                net_g_path=self.model_path,
                config_path=config_for_svc,
                device=self.device,
                cluster_model_path=cluster,
                nsf_hifigan_enhance=False,
                shallow_diffusion=False,
                only_diffusion=False,
                spk_mix_enable=False,
                feature_retrieval=False,
            )
        finally:
            if config_for_svc != self.config_path:
                try:
                    os.unlink(config_for_svc)
                except OSError:
                    pass

        self.target_sr = int(self.svc.target_sample)
        spk2id = self.svc.spk2id
        try:
            speaker_keys = list(spk2id.keys())
        except Exception:
            speaker_keys = []
        self.speaker = "yousa" if "yousa" in speaker_keys else (speaker_keys[0] if speaker_keys else "yousa")
        _log(
            f"So-VITS 模型已加载 {os.path.basename(self.model_path)} "
            f"({self.target_sr}Hz, encoder={getattr(self.svc, 'speech_encoder', '?')}, "
            f"speaker={self.speaker}, cluster={'yes' if self._cluster_available else 'no'}, "
            f"{time.time() - t0:.1f}s)"
        )
        _log(
            "So-VITS 参数：f0_predictor={f0Predictor} cluster_infer_ratio={clusterInferRatio} "
            "noice_scale={noiceScale} f0_up_key={f0UpKey} auto_predict_f0={autoPredictF0} "
            "pad_seconds={padSeconds} slice_db={sliceDb} clip_seconds={clipSeconds}".format(**self.params)
        )

    def to(self, device: str):
        """按需在 GPU / CPU 间搬运 So-VITS 各子模型，降低与 HTDemucs 同时驻留的显存峰值。"""
        target = str(device or "cpu")
        if target.startswith("cuda") and not self.torch.cuda.is_available():
            target = "cpu"
        dev = self.torch.device(target)
        svc = getattr(self, "svc", None)
        if svc is None:
            return
        net = getattr(svc, "net_g_ms", None)
        if net is not None and hasattr(net, "to"):
            net.to(dev)
        # fairseq 的 ContentVec/HuBERT 反复 CPU↔GPU 容易触发 native 崩溃，且只占约 0.2GB；
        # 让它保持在初始化时的设备（GPU 可用时就在 GPU），不随换声阶段来回搬运。
        f0p = getattr(svc, "f0_predictor_object", None)
        if f0p is not None:
            rm = getattr(f0p, "rmvpe", None)
            if rm is not None:
                model = getattr(rm, "model", None)
                if model is not None and hasattr(model, "to"):
                    model.to(dev)
                if hasattr(rm, "device"):
                    rm.device = dev
                if target == "cpu":
                    # 释放缓存的 GPU 重采样 kernel，下次上 GPU 时重建
                    try:
                        rm.resample_kernel = {}
                    except Exception:
                        pass
            if hasattr(f0p, "device"):
                f0p.device = dev
        for attr in ("audio16k_resample_transform", "audio_resample_transform"):
            transform = getattr(svc, attr, None)
            if transform is not None and hasattr(transform, "to"):
                transform.to(dev)
        svc.dev = dev

    def _prepare_config(self):
        """兼容 4.0 模型：config.json 缺少 speech_encoder 时按 ssl_dim 推断并写临时配置。"""
        try:
            with open(self.config_path, "r", encoding="utf-8") as handle:
                data = json.load(handle)
        except Exception as exc:
            raise RuntimeError(f"读取 So-VITS 配置失败：{exc}") from exc
        model_cfg = data.get("model") if isinstance(data.get("model"), dict) else {}
        if model_cfg.get("speech_encoder"):
            return self.config_path
        try:
            ssl_dim = int(model_cfg.get("ssl_dim") or 768)
        except (TypeError, ValueError):
            ssl_dim = 768
        model_cfg["speech_encoder"] = "vec256l9" if ssl_dim <= 256 else "vec768l12"
        data["model"] = model_cfg
        fd, tmp_path = tempfile.mkstemp(prefix="mbf-sovits-config-", suffix=".json")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(data, handle, ensure_ascii=False)
        except Exception:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
            raise
        return tmp_path

    def convert(self, input_wav_path: str):
        """转换单声道/双声道 WAV 人声，返回 (float32 numpy 一维音频, 采样率, 耗时秒)。"""
        started = time.time()
        params = self.params
        audio = self.svc.slice_inference(
            raw_audio_path=input_wav_path,
            spk=self.speaker,
            tran=int(params["f0UpKey"]),
            slice_db=float(params["sliceDb"]),
            cluster_infer_ratio=float(params["clusterInferRatio"]) if self._cluster_available else 0.0,
            auto_predict_f0=bool(params["autoPredictF0"]),
            noice_scale=float(params["noiceScale"]),
            pad_seconds=float(params["padSeconds"]),
            clip_seconds=float(params["clipSeconds"]),
            f0_predictor=str(params["f0Predictor"]),
        )
        audio = self.np.asarray(audio, dtype=self.np.float32).reshape(-1)
        audio = self.np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)
        return audio, self.target_sr, round(time.time() - started, 2)
