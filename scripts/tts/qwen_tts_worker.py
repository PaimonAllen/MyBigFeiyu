#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
大肥鱼「肥鱼娘」TTS 说话工作进程（Qwen3-TTS-12Hz-1.7B-Base 零样本声音克隆 + jingjing-voice 参考音）。

参考音与声线来源：B站 @萌音nya / https://github.com/mynya/jingjing-voice （非商业署名使用）
协议：stdin/stdout 每行一个 JSON；库日志/进度全部走 stderr，stdout 只输出协议 JSON。
请求：{"id":"1","text":"...","voice_id":"feiyuniang|dafeiyu","style":"清晰","seed":42} / {"action":"exit"}
响应：{"id":"1","ok":true,"audio_base64":"...","duration_sec":..,"voice_id":"...","style":"清晰",...}
"""

import argparse
import base64
import io
import json
import os
import sys
import time
import traceback
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("OMP_NUM_THREADS", "8")
os.environ.setdefault("MKL_NUM_THREADS", "8")

PROTOCOL_OUT = sys.stdout
# 避免模型/库的 print 污染协议 stdout
sys.stdout = sys.stderr

REFS = {
    "清晰": ("B01_669.wav", "好想你能天天陪着我。"),
    "撒娇": ("05_408.wav", "来来来，让我抱一抱！"),
    "温柔": ("07_434.wav", "昨天晚上干什么了，把自己搞得那么累？"),
    "吃醋": ("05_690.wav", "出去跟谁鬼混了？"),
    "轻声": ("12_1247.wav", "好像都挺喜欢被爱着的感觉吧。"),
}
# “大肥鱼”说话声线：参考音提取/派生自视频 BV1AFpB6TEaR 分离人声（HALO 翻唱片段），
# 仅本地个人非商用；五种说话风格共用同一参考音（Qwen3-TTS 零样本克隆）。
DAFEIYU_REFS = {
    "清晰": ("dafeiyu_ref.wav", "今天天气真好呀，我们一起出去玩吧！"),
    "撒娇": ("dafeiyu_ref.wav", "今天天气真好呀，我们一起出去玩吧！"),
    "温柔": ("dafeiyu_ref.wav", "今天天气真好呀，我们一起出去玩吧！"),
    "吃醋": ("dafeiyu_ref.wav", "今天天气真好呀，我们一起出去玩吧！"),
    "轻声": ("dafeiyu_ref.wav", "今天天气真好呀，我们一起出去玩吧！"),
}
VOICE_ALIASES = {
    "feiyuniang": {
        "feiyuniang",
        "肥鱼娘",
        "鲸鱼娘",
        "鲸鲸",
        "feiyuniang声线",
        "jingjing",
        "jingjing-voice",
    },
    "dafeiyu": {
        "dafeiyu",
        "da-fei-yu",
        "feiyu-tts",
        "大肥鱼",
        "大肥鱼声线",
        "大肥鱼说话",
        "大肥鱼tts",
        "video-halo",
    },
}
STYLE_ALIASES = {
    "default": "清晰",
    "clear": "清晰",
    "自然": "清晰",
    "自然清晰": "清晰",
    "sweet": "撒娇",
    "gentle": "温柔",
    "soft": "轻声",
    "jealous": "吃醋",
    "whisper": "轻声",
}


def emit(payload):
    PROTOCOL_OUT.write(json.dumps(payload, ensure_ascii=False) + "\n")
    PROTOCOL_OUT.flush()


def log(message):
    print(f"[tts-worker] {message}", file=sys.stderr, flush=True)


def normalize_style(value, default_style):
    raw = str(value or default_style or "清晰").strip()
    raw = STYLE_ALIASES.get(raw.lower(), raw)
    if raw in REFS:
        return raw
    return default_style if default_style in REFS else "清晰"


def normalize_voice(value, default_voice="feiyuniang"):
    raw = str(value or default_voice or "feiyuniang").strip().lower().replace(" ", "").replace("_", "")
    for voice_id, aliases in VOICE_ALIASES.items():
        if raw == voice_id or raw in aliases:
            return voice_id
    fallback = str(default_voice or "feiyuniang").strip().lower()
    return fallback if fallback in VOICE_ALIASES else "feiyuniang"


def resolve_ref(voice_id, style, refs_dir, dafeiyu_refs_dir):
    if voice_id == "dafeiyu":
        filename, ref_text = DAFEIYU_REFS[style]
        ref_path = dafeiyu_refs_dir / filename
        if not ref_path.is_file():
            raise FileNotFoundError(f"缺少大肥鱼声线参考音 {filename}（目录 {dafeiyu_refs_dir}）")
        return ref_path, ref_text
    filename, ref_text = REFS[style]
    ref_path = refs_dir / filename
    if not ref_path.is_file():
        raise FileNotFoundError(f"缺少参考音 {filename}（{style}）")
    return ref_path, ref_text


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--refs-dir", required=True)
    parser.add_argument("--dafeiyu-refs-dir", default="")
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--dtype", default="float16", choices=["float16", "bfloat16", "float32"])
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--default-style", default="清晰")
    parser.add_argument("--default-voice", default="feiyuniang")
    args = parser.parse_args()

    model_dir = Path(args.model_dir).expanduser().resolve()
    refs_dir = Path(args.refs_dir).expanduser().resolve()
    if args.dafeiyu_refs_dir:
        dafeiyu_refs_dir = Path(args.dafeiyu_refs_dir).expanduser().resolve()
    else:
        dafeiyu_refs_dir = refs_dir.parent.parent / "dafeiyu" / "refs"
    if not model_dir.is_dir():
        emit({"event": "fatal", "error": f"Qwen3-TTS 模型目录不存在：{model_dir}"})
        return 1
    if not refs_dir.is_dir():
        emit({"event": "fatal", "error": f"参考音目录不存在：{refs_dir}"})
        return 1
    for key, (filename, _prompt) in REFS.items():
        if not (refs_dir / filename).is_file():
            emit({"event": "fatal", "error": f"缺少参考音 {filename}（{key}）"})
            return 1
    dafeiyu_available = (dafeiyu_refs_dir / DAFEIYU_REFS["清晰"][0]).is_file()
    if dafeiyu_available:
        log(f"大肥鱼声线参考音就绪：{dafeiyu_refs_dir}")
    else:
        log(f"提示：未找到大肥鱼声线参考音（{dafeiyu_refs_dir}），/切换声线 大肥鱼 暂不可用")

    started = time.time()
    try:
        import numpy as np
        import soundfile as sf
        import torch
        from qwen_tts import Qwen3TTSModel

        if args.threads > 0:
            torch.set_num_threads(args.threads)
        try:
            torch.set_num_interop_threads(1)
        except Exception:
            pass
        dtypes = {"float16": torch.float16, "bfloat16": torch.bfloat16, "float32": torch.float32}
        device = args.device if str(args.device).startswith("cuda") and torch.cuda.is_available() else "cpu"
        log(f"加载 Qwen3-TTS：{model_dir}（device={device} / dtype={args.dtype} / threads={torch.get_num_threads()}）")
        model = Qwen3TTSModel.from_pretrained(
            str(model_dir),
            device_map=device,
            dtype=dtypes[args.dtype],
            attn_implementation="sdpa",
        )
        model.model.speech_tokenizer.model.float()
        log(f"模型加载完成，耗时 {time.time() - started:.1f}s")
    except Exception as err:
        log(f"模型加载失败：{err}")
        traceback.print_exc(file=sys.stderr)
        emit({"event": "fatal", "error": f"Qwen3-TTS 加载失败：{err}"})
        return 1

    emit(
        {
            "event": "ready",
            "engine": "qwen3-tts",
            "model": "Qwen3-TTS-12Hz-1.7B-Base",
            "device": device,
            "load_seconds": round(time.time() - started, 2),
            "styles": list(REFS.keys()),
            "voices": ["feiyuniang"] + (["dafeiyu"] if dafeiyu_available else []),
        }
    )

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except Exception as err:
            emit({"id": "", "ok": False, "error": f"请求 JSON 无法解析：{err}"})
            continue
        if request.get("action") in ("exit", "quit"):
            break
        req_id = str(request.get("id") or "")
        text = str(request.get("text") or "").strip()
        if not text:
            emit({"id": req_id, "ok": False, "error": "文本为空"})
            continue
        style = normalize_style(request.get("style") or args.default_style, args.default_style)
        voice_id = normalize_voice(
            request.get("voice_id") or request.get("voiceId") or args.default_voice,
            args.default_voice,
        )
        try:
            seed = int(request.get("seed") or 42)
        except Exception:
            seed = 42
        try:
            ref_path, ref_text = resolve_ref(voice_id, style, refs_dir, dafeiyu_refs_dir)
            ref_audio, ref_sr = sf.read(str(ref_path), dtype="float32")
            torch.manual_seed(seed)
            t0 = time.time()
            max_tokens = min(600, 24 + len(text) * 6)
            wavs, rate = model.generate_voice_clone(
                text=text,
                language="Chinese",
                ref_audio=(ref_audio, ref_sr),
                ref_text=ref_text,
                non_streaming_mode=True,
                max_new_tokens=max_tokens,
                temperature=0.8,
                top_p=0.95,
            )
            y = np.asarray(wavs[0]).flatten()
            if not np.isfinite(y).all() or float(y.std()) <= 0.001:
                raise ValueError("生成音频无效（静音或 NaN）")
            y = y * min(0.93 / max(float(abs(y).max()), 1e-6), 0.085 / float(y.std()))
            buf = io.BytesIO()
            sf.write(buf, y, rate, format="WAV")
            data = buf.getvalue()
            elapsed = time.time() - t0
            emit(
                {
                    "id": req_id,
                    "ok": True,
                    "audio_base64": base64.b64encode(data).decode("ascii"),
                    "audio_bytes": len(data),
                    "sample_rate": int(rate),
                    "duration_sec": round(len(y) / float(rate), 2),
                    "voice_id": voice_id,
                    "style": style,
                    "elapsed_sec": round(elapsed, 2),
                }
            )
        except Exception as err:
            log(f"合成失败（{req_id}）：{err}")
            traceback.print_exc(file=sys.stderr)
            emit({"id": req_id, "ok": False, "error": str(err) or err.__class__.__name__})
    return 0


if __name__ == "__main__":
    sys.exit(main())
