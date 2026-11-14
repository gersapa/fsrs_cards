"""Persisted execution-provider policy and hardware fingerprint.

The policy is derived data: it can be deleted at any time and is rebuilt by the
next indexing calibration. It is stored beside the model assets, not in the
library or its backups.
"""

from __future__ import annotations

import ctypes
import hashlib
import importlib
import json
import logging
import os
import platform
import sys
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Final, Literal

logger = logging.getLogger(__name__)

POLICY_VERSION = 1
CACHE_VERSION = 1
PROVIDER_ENV = "FSRS_EMBEDDING_PROVIDER"
CALIBRATE_ENV = "FSRS_EMBEDDING_CALIBRATE"
Provider = Literal["cpu", "gpu"]
CalibrationMode = Literal["auto", "off", "force"]
CPU: Final[Provider] = "cpu"
GPU: Final[Provider] = "gpu"

QUERY_PROVIDER_MARGIN = 0.85
INDEX_PROVIDER_MARGIN = 0.90
QUERY_SAMPLE_LIMIT = 500
INDEX_TEXT_LIMIT = 500
SAMPLE_BUDGET_SECONDS = 20.0
CALIBRATION_HARD_CAP_SECONDS = 90.0
MIN_SAMPLES = 3
CALIBRATION_BATCH_SIZE = 16

GPU_PROVIDER_NAMES = ("CUDAExecutionProvider", "DmlExecutionProvider")
CPU_PROVIDER_NAME = "CPUExecutionProvider"

CALIBRATION_CONFIG: dict[str, object] = {
    "query_sample_limit": QUERY_SAMPLE_LIMIT,
    "index_text_limit": INDEX_TEXT_LIMIT,
    "sample_budget_seconds": SAMPLE_BUDGET_SECONDS,
    "hard_cap_seconds": CALIBRATION_HARD_CAP_SECONDS,
    "batch_size": CALIBRATION_BATCH_SIZE,
    "query_margin": QUERY_PROVIDER_MARGIN,
    "index_margin": INDEX_PROVIDER_MARGIN,
}


@dataclass(frozen=True, slots=True)
class EmbeddingPolicy:
    query_provider: Provider
    index_provider: Provider
    calibrated: bool = False
    fingerprint: str = ""
    measured_at: str = ""
    query_cpu_ms: float | None = None
    query_gpu_ms: float | None = None
    index_cpu_ms_per_text: float | None = None
    index_gpu_ms_per_text: float | None = None
    query_samples: int = 0
    index_samples: int = 0


@dataclass(frozen=True, slots=True)
class HardwareInfo:
    platform_name: str
    machine: str
    os_version: str
    cpu: str | None
    ram_bytes: int | None
    disks: tuple[str, ...]
    gpus: tuple[str, ...]
    ort_version: str | None
    providers: tuple[str, ...]


class CacheTooNew(Exception):
    """The policy file was written by a newer application version."""

    def __init__(self, path: Path, version: int) -> None:
        super().__init__(f"{path} has policy cache version {version}")
        self.path = path
        self.version = version


def default_policy(gpu_available: bool) -> EmbeddingPolicy:
    """Defaults used before calibration: CPU search, GPU indexing when possible."""
    return EmbeddingPolicy(
        query_provider=CPU,
        index_provider=GPU if gpu_available else CPU,
    )


def provider_override_from_env() -> Provider | None:
    raw = os.environ.get(PROVIDER_ENV, "auto").strip().lower()
    if raw == CPU:
        return CPU
    if raw == GPU:
        return GPU
    if raw in {"", "auto"}:
        return None
    logger.warning(
        "Unknown %s value %r; expected 'auto', 'cpu', or 'gpu', using auto.",
        PROVIDER_ENV,
        raw,
    )
    return None


def calibration_mode_from_env() -> CalibrationMode:
    raw = os.environ.get(CALIBRATE_ENV, "1").strip().lower()
    if raw in {"0", "false", "off", "no"}:
        return "off"
    if raw in {"force", "always"}:
        return "force"
    if raw in {"", "1", "true", "on", "yes"}:
        return "auto"
    logger.warning(
        "Unknown %s value %r; expected 1, 0, or force, using 1.",
        CALIBRATE_ENV,
        raw,
    )
    return "auto"


def gpu_available(providers: Sequence[str]) -> bool:
    return any(name in providers for name in GPU_PROVIDER_NAMES)


def choose_query_provider(cpu_ms: float, gpu_ms: float | None) -> Provider:
    """Pick CPU unless the GPU is clearly faster for one-off queries."""
    if gpu_ms is None or cpu_ms <= 0:
        return CPU
    return GPU if gpu_ms <= cpu_ms * QUERY_PROVIDER_MARGIN else CPU


def choose_index_provider(cpu_ms_per_text: float, gpu_ms_per_text: float | None) -> Provider:
    """Pick CPU unless the GPU is clearly faster for batched note indexing."""
    if gpu_ms_per_text is None or cpu_ms_per_text <= 0:
        return CPU
    return GPU if gpu_ms_per_text <= cpu_ms_per_text * INDEX_PROVIDER_MARGIN else CPU


def _registry_value(path: str, name: str) -> str | None:
    if sys.platform != "win32":
        return None
    try:
        winreg = importlib.import_module("winreg")
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, path) as key:
            value, _ = winreg.QueryValueEx(key, name)
            return str(value)
    except (ImportError, OSError):
        return None


def _cpu_name() -> str | None:
    if sys.platform == "win32":
        name = _registry_value(
            r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            "ProcessorNameString",
        )
        if name:
            return name
    try:
        for line in Path("/proc/cpuinfo").read_text(
            encoding="utf-8",
            errors="ignore",
        ).splitlines():
            if line.lower().startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or None


class _MemoryStatus(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def _total_ram_bytes() -> int | None:
    if sys.platform == "win32":
        try:
            windll = ctypes.windll
            status = _MemoryStatus()
            status.dwLength = ctypes.sizeof(_MemoryStatus)
            if windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return int(status.ullTotalPhys)
        except (AttributeError, OSError):
            return None
    try:
        if sys.platform.startswith("linux"):
            for line in Path("/proc/meminfo").read_text(
                encoding="utf-8",
                errors="ignore",
            ).splitlines():
                if line.startswith("MemTotal:"):
                    return int(line.split()[1]) * 1024
        sysconf = getattr(os, "sysconf", None)
        if sysconf is not None:
            return int(sysconf("SC_PAGE_SIZE")) * int(sysconf("SC_PHYS_PAGES"))
    except (OSError, ValueError, AttributeError):
        pass
    return None


def _disk_ids() -> tuple[str, ...]:
    if sys.platform == "win32":
        try:
            winreg = importlib.import_module("winreg")
            values: list[str] = []
            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"SYSTEM\CurrentControlSet\Services\disk\Enum",
            ) as key:
                index = 0
                while True:
                    try:
                        name, value, _ = winreg.EnumValue(key, index)
                    except OSError:
                        break
                    index += 1
                    if name in {"Count", "NextInstance"}:
                        continue
                    text = str(value)
                    if "USBSTOR" in text.upper():
                        continue
                    values.append(text)
            return tuple(sorted(values))
        except (ImportError, OSError):
            return ()
    values = []
    try:
        for path in sorted(Path("/sys/block").glob("*/device/model")):
            try:
                values.append(path.read_text(encoding="utf-8").strip())
            except OSError:
                continue
    except OSError:
        return ()
    return tuple(sorted(values))


def _gpu_adapters() -> tuple[str, ...]:
    if sys.platform != "win32":
        return ()
    try:
        winreg = importlib.import_module("winreg")
        root_path = r"SYSTEM\CurrentControlSet\Control\Video"
        adapters: set[str] = set()
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, root_path) as root:
            index = 0
            while True:
                try:
                    guid = winreg.EnumKey(root, index)
                except OSError:
                    break
                index += 1
                try:
                    with winreg.OpenKey(root, rf"{guid}\0000") as key:
                        description = _query_registry(key, "DriverDesc", winreg)
                        version = _query_registry(key, "DriverVersion", winreg)
                except OSError:
                    continue
                if description:
                    adapters.add(f"{description} {version or ''}".strip())
        return tuple(sorted(adapters))
    except (ImportError, OSError):
        return ()


def _query_registry(key: Any, name: str, winreg: Any) -> str | None:
    try:
        value, _ = winreg.QueryValueEx(key, name)
        return str(value)
    except OSError:
        return None


def _ort_info() -> tuple[str | None, tuple[str, ...]]:
    try:
        onnxruntime = importlib.import_module("onnxruntime")
        version = str(getattr(onnxruntime, "__version__", "")) or None
        providers = tuple(str(name) for name in onnxruntime.get_available_providers())
        return version, providers
    except (ImportError, AttributeError, OSError):
        return None, ()


def collect_hardware_info(
    providers: Sequence[str] | None = None,
) -> HardwareInfo:
    ort_version, detected_providers = _ort_info()
    return HardwareInfo(
        platform_name=sys.platform,
        machine=platform.machine(),
        os_version=platform.version(),
        cpu=_cpu_name(),
        ram_bytes=_total_ram_bytes(),
        disks=_disk_ids(),
        gpus=_gpu_adapters(),
        ort_version=ort_version,
        providers=tuple(providers) if providers is not None else detected_providers,
    )


def build_fingerprint_payload(
    *,
    info: HardwareInfo,
    model_id: str,
    batch_size: int,
    calibration: Mapping[str, object],
) -> dict[str, object]:
    return {
        "policy_version": POLICY_VERSION,
        "platform": info.platform_name,
        "machine": info.machine,
        "os_version": info.os_version,
        "cpu": info.cpu,
        "ram_bytes": info.ram_bytes,
        "disks": list(info.disks),
        "gpus": list(info.gpus),
        "ort_version": info.ort_version,
        "providers": list(info.providers),
        "model_id": model_id,
        "batch_size": batch_size,
        "calibration": dict(calibration),
    }


def compute_fingerprint(payload: Mapping[str, object]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def fingerprint_for(
    *,
    model_id: str,
    batch_size: int,
    providers: Sequence[str] | None = None,
) -> str:
    info = collect_hardware_info(providers=providers)
    payload = build_fingerprint_payload(
        info=info,
        model_id=model_id,
        batch_size=batch_size,
        calibration=CALIBRATION_CONFIG,
    )
    return compute_fingerprint(payload)


def policy_to_dict(policy: EmbeddingPolicy) -> dict[str, object]:
    return {"version": CACHE_VERSION, **asdict(policy)}


def _string(raw: Mapping[str, object], key: str) -> str:
    value = raw.get(key)
    if not isinstance(value, str):
        raise ValueError(f"policy field {key} must be a string")
    return value


def _optional_float(raw: Mapping[str, object], key: str) -> float | None:
    value = raw.get(key)
    if value is None:
        return None
    if not isinstance(value, (int, float)):
        raise ValueError(f"policy field {key} must be a number or null")
    return float(value)


def _optional_int(raw: Mapping[str, object], key: str) -> int:
    value = raw.get(key)
    if value is None:
        return 0
    if not isinstance(value, int):
        raise ValueError(f"policy field {key} must be an integer")
    return int(value)


def policy_from_dict(raw: Mapping[str, object]) -> EmbeddingPolicy:
    query = _string(raw, "query_provider")
    index = _string(raw, "index_provider")
    if query not in {CPU, GPU} or index not in {CPU, GPU}:
        raise ValueError("policy providers must be 'cpu' or 'gpu'")
    calibrated = raw.get("calibrated", False)
    return EmbeddingPolicy(
        query_provider=query,
        index_provider=index,
        calibrated=bool(calibrated),
        fingerprint=_string(raw, "fingerprint") if raw.get("fingerprint") else "",
        measured_at=_string(raw, "measured_at") if raw.get("measured_at") else "",
        query_cpu_ms=_optional_float(raw, "query_cpu_ms"),
        query_gpu_ms=_optional_float(raw, "query_gpu_ms"),
        index_cpu_ms_per_text=_optional_float(raw, "index_cpu_ms_per_text"),
        index_gpu_ms_per_text=_optional_float(raw, "index_gpu_ms_per_text"),
        query_samples=_optional_int(raw, "query_samples"),
        index_samples=_optional_int(raw, "index_samples"),
    )


def load_policy(path: Path) -> EmbeddingPolicy | None:
    """Read a cached policy; missing or corrupt files return ``None``."""
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as exc:
        logger.warning("Could not read embedding policy cache %s: %s", path, exc)
        return None
    if not isinstance(raw, dict):
        logger.warning("Embedding policy cache %s is not an object", path)
        return None
    version = raw.get("version")
    if not isinstance(version, int):
        logger.warning("Embedding policy cache %s has no version", path)
        return None
    if version > CACHE_VERSION:
        raise CacheTooNew(path, version)
    if version != CACHE_VERSION:
        logger.warning(
            "Embedding policy cache %s has unsupported version %s; re-measuring",
            path,
            version,
        )
        return None
    try:
        policy = policy_from_dict(raw)
    except (TypeError, ValueError) as exc:
        logger.warning("Embedding policy cache %s is invalid: %s", path, exc)
        return None
    if not policy.calibrated:
        return None
    return policy


def save_policy(path: Path, policy: EmbeddingPolicy) -> bool:
    """Atomically write a policy; returns False when the directory is read-only."""
    payload = policy_to_dict(policy)
    temporary = path.with_suffix(path.suffix + ".tmp")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary.write_text(
            json.dumps(payload, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )
        os.replace(temporary, path)
        return True
    except OSError as exc:
        logger.warning("Could not write embedding policy cache %s: %s", path, exc)
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            pass
        return False


def measured_at_now() -> str:
    return datetime.now(UTC).isoformat()
