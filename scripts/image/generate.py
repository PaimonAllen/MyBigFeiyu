#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
MyBigFeiyu 本地二次元绘图工作进程（单次任务）：
从 stdin 读取 JSON 任务 -> 用 diffusers 加载本地 SDXL 权重（默认 NoobAI-XL V-Pred 1.0）-> 生成 PNG。
允许长时间后台渲染；进度/日志写 stderr，最终结果 JSON 写 stdout 最后一行。
"""

import base64
import json
import os
import sys
import time
import traceback

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
# 某些 Windows + torch 2.3.1 环境多线程 CPU pow/linalg 会触发 access violation；限制为单线程最稳
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")


def log(message):
    print(f"[image] {message}", file=sys.stderr, flush=True)


def emit(payload, code=0):
    print(json.dumps(payload, ensure_ascii=False), flush=True)
    sys.exit(code)


def gb(n):
    return round(float(n) / (1024 ** 3), 2)


def query_os_free_vram_bytes():
    """Windows WDDM 下 torch.cuda.mem_get_info 常高估空闲显存；优先参考 nvidia-smi 的真实空闲量取较小值。"""
    import shutil
    import subprocess

    exe = shutil.which("nvidia-smi")
    if not exe:
        return None
    try:
        out = subprocess.check_output(
            [exe, "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            stderr=subprocess.DEVNULL,
            timeout=10,
            text=True,
        )
        values = []
        for line in out.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                values.append(int(float(line)) * 1024 * 1024)
            except ValueError:
                continue
        return max(values) if values else None
    except Exception:
        return None


def select_gpu_mode(requested):
    import torch

    if requested == "cpu" or not torch.cuda.is_available():
        return "cpu"
    if requested in ("resident", "cuda"):
        return "resident"
    if requested in ("offload", "model-offload"):
        return "offload"
    if requested in ("sequential", "sequential-offload"):
        return "sequential"
    free_bytes, _total = torch.cuda.mem_get_info()
    os_free = query_os_free_vram_bytes()
    if os_free is not None:
        free_bytes = min(free_bytes, os_free)
    free_gb = free_bytes / (1024 ** 3)
    if free_gb >= 10.0:
        return "resident"
    if free_gb >= 7.5:
        return "offload"
    return "sequential"


def main():
    raw = sys.stdin.read()
    if not raw.strip():
        emit({"ok": False, "error": "缺少任务 JSON（stdin 为空）"}, 1)
    try:
        job = json.loads(raw)
    except Exception as err:
        emit({"ok": False, "error": f"任务 JSON 无法解析：{err}"}, 1)

    model_dir = os.path.abspath(os.path.expanduser(str(job.get("model_dir") or "")))
    prompt = str(job.get("prompt") or "").strip()
    negative_prompt = str(job.get("negative_prompt") or "").strip()
    output_path = os.path.abspath(os.path.expanduser(str(job.get("output") or "")))
    width = int(job.get("width") or 832)
    height = int(job.get("height") or 1216)
    steps = int(job.get("steps") or 30)
    cfg_scale = float(job.get("cfg_scale") or 4.5)
    seed = int(job.get("seed") or 0)
    scheduler_name = str(job.get("scheduler") or "euler").lower()
    prediction_type = str(job.get("prediction_type") or "epsilon").lower()
    rescale_zero_snr = bool(job.get("rescale_zero_snr", False))
    requested_mode = str(job.get("gpu_mode") or "auto").lower()
    emit_base64 = bool(job.get("emit_base64", False))
    delete_output = bool(job.get("delete_output", False))

    if not model_dir or not os.path.isdir(model_dir):
        emit({"ok": False, "error": f"模型目录不存在：{model_dir}"}, 1)
    if not prompt:
        emit({"ok": False, "error": "提示词为空"}, 1)
    if not output_path:
        emit({"ok": False, "error": "缺少输出路径"}, 1)
    if width % 8 != 0 or height % 8 != 0 or width < 256 or height < 256:
        emit({"ok": False, "error": f"分辨率无效：{width}x{height}"}, 1)

    try:
        import torch
        from diffusers import EulerDiscreteScheduler, StableDiffusionXLPipeline
        try:
            torch.set_num_threads(1)
        except Exception:
            pass
        try:
            torch.set_num_interop_threads(1)
        except Exception:
            pass
    except Exception as err:
        emit({"ok": False, "error": f"Python 绘图依赖缺失：{err}"}, 1)

    started = time.time()
    try:
        # 注意：Windows + torch 2.3.1 下，若先初始化 CUDA（torch.cuda.* / mem_get_info / get_device_name）
        # 再让 diffusers 用 safetensors 内存映射加载 SDXL，极易在 load_state_dict 触发 access violation。
        # 因此必须先在 CPU 上加载模型，之后才探测显存/选择 GPU 模式；请求 cpu 时直接按 float32 加载。
        requested_cpu = requested_mode == "cpu"
        dtype = torch.float32 if requested_cpu else torch.float16
        log(
            f"加载模型 {model_dir}（{requested_mode} / {'cpu' if requested_cpu else 'cpu-load'} / "
            f"{str(dtype).replace('torch.', '')}）"
        )
        pipe = StableDiffusionXLPipeline.from_pretrained(
            model_dir,
            torch_dtype=dtype,
            use_safetensors=True,
            local_files_only=True,
            low_cpu_mem_usage=True,
        )

        if scheduler_name == "euler":
            scheduler_kwargs = {}
            if prediction_type == "v_prediction":
                scheduler_kwargs["prediction_type"] = "v_prediction"
                scheduler_kwargs["rescale_betas_zero_snr"] = rescale_zero_snr
            pipe.scheduler = EulerDiscreteScheduler.from_config(
                pipe.scheduler.config, **scheduler_kwargs
            )

        try:
            pipe.set_progress_bar_config(disable=True)
        except Exception:
            pass

        effective_mode = select_gpu_mode(requested_mode)
        device_label = "cpu" if effective_mode == "cpu" else torch.cuda.get_device_name(0)
        if effective_mode == "cpu" and not requested_cpu:
            log("CUDA 不可用，将使用 CPU（非常慢，请耐心等待）")
            pipe.to(dtype=torch.float32)
            dtype = torch.float32
        log(
            f"模型加载完成（{effective_mode} / {device_label} / {str(dtype).replace('torch.', '')}）"
        )

        if effective_mode == "resident":
            pipe.to("cuda")
        elif effective_mode == "offload":
            pipe.enable_model_cpu_offload()
        elif effective_mode == "sequential":
            pipe.enable_sequential_cpu_offload()
        # CPU 模式保持在 CPU

        if effective_mode != "resident":
            try:
                pipe.enable_vae_slicing()
            except Exception:
                pass
            try:
                pipe.enable_attention_slicing()
            except Exception:
                pass
        else:
            try:
                pipe.enable_vae_slicing()
            except Exception:
                pass

        total_steps = max(1, steps)
        progress_every = max(1, total_steps // 6)

        def on_step_end(_pipe, step, _timestep, callback_kwargs):
            if step == 1 or step == total_steps or step % progress_every == 0:
                elapsed = time.time() - started
                log(f"step {step}/{total_steps}（{elapsed:.1f}s）")
            return callback_kwargs

        generator = torch.Generator(device="cpu").manual_seed(seed)
        if effective_mode != "cpu":
            torch.cuda.empty_cache()

        log(
            f"开始生成 {width}x{height} steps={steps} cfg={cfg_scale} seed={seed} scheduler={scheduler_name}/{prediction_type}"
        )
        gen_started = time.time()
        result = pipe(
            prompt=prompt,
            negative_prompt=negative_prompt or None,
            width=width,
            height=height,
            num_inference_steps=steps,
            guidance_scale=cfg_scale,
            generator=generator,
            callback_on_step_end=on_step_end,
        )
        image = result.images[0].convert("RGB")
        gen_elapsed = time.time() - gen_started

        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        tmp_path = f"{output_path}.{os.getpid()}.tmp"
        image.save(tmp_path, format="PNG", optimize=True)
        os.replace(tmp_path, output_path)
        total_elapsed = time.time() - started
        file_bytes = os.path.getsize(output_path)
        result_payload = {
            "ok": True,
            "output": output_path,
            "width": width,
            "height": height,
            "seed": seed,
            "steps": steps,
            "cfg_scale": cfg_scale,
            "gpu_mode": effective_mode,
            "file_bytes": file_bytes,
            "generate_seconds": round(gen_elapsed, 2),
            "elapsed_seconds": round(total_elapsed, 2),
        }
        if emit_base64:
            with open(output_path, "rb") as fh:
                result_payload["image_base64"] = base64.b64encode(fh.read()).decode("ascii")
            if delete_output:
                try:
                    os.remove(output_path)
                except OSError:
                    pass
        log(f"完成：{output_path}（生成 {gen_elapsed:.1f}s，总计 {total_elapsed:.1f}s）")
        emit(result_payload, 0)
    except Exception as err:
        if "out of memory" in str(err).lower():
            try:
                import torch

                torch.cuda.empty_cache()
            except Exception:
                pass
            message = (
                "CUDA 显存不足（Out of Memory）。可关闭占显存的程序后重试，"
                "或设置 IMAGE_GPU_MODE=sequential 使用更省显存的后台慢速渲染。"
            )
        else:
            message = str(err) or err.__class__.__name__
        log(f"生成失败：{message}")
        traceback.print_exc(file=sys.stderr)
        emit({"ok": False, "error": message}, 1)


if __name__ == "__main__":
    main()
