"""Adaptive CPU/GPU embedding: CPU-friendly queries, GPU-friendly indexing."""

from __future__ import annotations

import gc
import logging
import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from pathlib import Path

from fsrs_cards_api.modules.retrieval.ports import EmbeddingPurpose

from .calibration import CalibrationOutcome, EmbedderLike, calibrate
from .onnx import BATCH_SIZE, OnnxTextEmbedder
from .policy import (
    CPU,
    GPU,
    GPU_PROVIDER_NAMES,
    CacheTooNew,
    EmbeddingPolicy,
    Provider,
    calibration_mode_from_env,
    default_policy,
    fingerprint_for,
    gpu_available,
    load_policy,
    measured_at_now,
    provider_override_from_env,
    save_policy,
)

logger = logging.getLogger(__name__)

SessionFactory = Callable[[Path, str], EmbedderLike]
Calibrator = Callable[[Mapping[str, EmbedderLike]], CalibrationOutcome | None]
FingerprintFn = Callable[[], str]
ProvidersFn = Callable[[], Sequence[str]]


def _open_session(model_dir: Path, preference: str) -> OnnxTextEmbedder:
    return OnnxTextEmbedder(model_dir, provider_preference=preference)


def _available_providers() -> tuple[str, ...]:
    import onnxruntime as ort  # type: ignore[import-untyped]

    return tuple(str(name) for name in ort.get_available_providers())


class AdaptiveOnnxTextEmbedder:
    """Route query embeddings and bulk indexing to their fastest provider.

    The policy is loaded from a hardware-keyed cache. On the first indexing
    call, when the cache is missing or stale, both roles are measured once
    against the real model and the result is cached.
    """

    model_id = OnnxTextEmbedder.model_id
    dimension = OnnxTextEmbedder.dimension

    def __init__(
        self,
        model_dir: Path,
        *,
        policy_path: Path | None = None,
        provider_override: Provider | None = None,
        calibration_mode: str | None = None,
        session_factory: SessionFactory | None = None,
        calibrator: Calibrator | None = None,
        fingerprint: FingerprintFn | None = None,
        providers: ProvidersFn | None = None,
        batch_size: int = BATCH_SIZE,
    ) -> None:
        model_path = model_dir / "model.onnx"
        tokenizer_path = model_dir / "tokenizer.json"
        if not model_path.is_file() or not tokenizer_path.is_file():
            raise FileNotFoundError(
                f"embedding model files are missing in {model_dir}"
            )
        self._model_dir = model_dir
        self._policy_path = (
            policy_path
            if policy_path is not None
            else model_dir.parent / "embedding-policy.json"
        )
        self._provider_override = (
            provider_override
            if provider_override is not None
            else provider_override_from_env()
        )
        self._calibration_mode = (
            calibration_mode
            if calibration_mode is not None
            else calibration_mode_from_env()
        )
        self._session_factory = session_factory or _open_session
        self._calibrator = calibrator or calibrate
        self._fingerprint_fn = fingerprint or self._default_fingerprint
        self._providers_fn = providers or _available_providers
        self._batch_size = batch_size

        self._policy: EmbeddingPolicy | None = None
        self._policy_loaded = False
        self._policy_lock = threading.Lock()
        self._calibration_lock = threading.Lock()
        self._session_lock = threading.Lock()
        self._sessions: dict[str, EmbedderLike] = {}
        self._calibrated_for_process = False
        self._cache_writable = True
        self._cache_too_new = False

    def _default_fingerprint(self) -> str:
        return fingerprint_for(
            model_id=self.model_id,
            batch_size=self._batch_size,
            providers=tuple(self._providers_fn()),
        )

    def _gpu_present(self) -> bool:
        try:
            return gpu_available(tuple(self._providers_fn()))
        except Exception as exc:
            logger.warning("Could not query ONNX execution providers: %s", exc)
            return False

    def _ensure_policy(self) -> EmbeddingPolicy:
        if self._policy_loaded:
            assert self._policy is not None
            return self._policy
        with self._policy_lock:
            if self._policy_loaded:
                assert self._policy is not None
                return self._policy
            if self._provider_override is not None:
                self._policy = EmbeddingPolicy(
                    query_provider=self._provider_override,
                    index_provider=self._provider_override,
                    calibrated=True,
                )
            else:
                loaded: EmbeddingPolicy | None = None
                try:
                    loaded = load_policy(self._policy_path)
                except CacheTooNew as exc:
                    self._cache_writable = False
                    self._cache_too_new = True
                    logger.warning(
                        "%s; using safe defaults without overwriting it",
                        exc,
                    )
                if loaded is not None:
                    self._policy = loaded
                    logger.info(
                        "Embedding policy loaded: query=%s index=%s "
                        "(measured %s)",
                        loaded.query_provider,
                        loaded.index_provider,
                        loaded.measured_at or "unknown",
                    )
                else:
                    self._policy = default_policy(self._gpu_present())
            self._policy_loaded = True
        assert self._policy is not None
        return self._policy

    def _set_policy(self, policy: EmbeddingPolicy) -> None:
        with self._policy_lock:
            self._policy = policy
            self._policy_loaded = True

    def _provider_for(self, purpose: EmbeddingPurpose) -> Provider:
        policy = self._ensure_policy()
        return policy.query_provider if purpose == "query" else policy.index_provider

    def _session(self, provider: Provider) -> EmbedderLike:
        with self._session_lock:
            existing = self._sessions.get(provider)
            if existing is not None:
                return existing
            preference = "cpu" if provider == CPU else "auto"
            session = self._session_factory(self._model_dir, preference)
            if provider == GPU:
                active = getattr(session, "active_providers", None)
                if active is not None and not any(
                    name in active for name in GPU_PROVIDER_NAMES
                ):
                    raise RuntimeError("the GPU session fell back to CPU")
            self._sessions[provider] = session
            return session

    def _trim_sessions(self, policy: EmbeddingPolicy) -> None:
        needed = {policy.query_provider, policy.index_provider}
        with self._session_lock:
            for name in list(self._sessions):
                if name not in needed:
                    self._sessions.pop(name, None)
        gc.collect()

    def _note_degradation(
        self,
        provider: Provider,
        session: EmbedderLike,
        purpose: EmbeddingPurpose,
    ) -> None:
        if provider != GPU:
            return
        active = getattr(session, "active_providers", None)
        if active is None:
            return
        if any(name in active for name in GPU_PROVIDER_NAMES):
            return
        logger.warning(
            "The GPU embedding session degraded to CPU; using CPU for %s "
            "in this process.",
            purpose,
        )
        policy = self._ensure_policy()
        if purpose == "query":
            updated = replace(policy, query_provider=CPU)
        else:
            updated = replace(policy, index_provider=CPU)
        self._set_policy(updated)
        self._trim_sessions(updated)

    def _ensure_calibrated(self) -> None:
        if self._calibrated_for_process:
            return
        with self._calibration_lock:
            if self._calibrated_for_process:
                return
            policy = self._ensure_policy()
            if (
                self._provider_override is not None
                or self._calibration_mode == "off"
                or self._cache_too_new
            ):
                self._calibrated_for_process = True
                return
            fingerprint = self._fingerprint_fn()
            if (
                self._calibration_mode != "force"
                and policy.calibrated
                and policy.fingerprint == fingerprint
            ):
                logger.info(
                    "Embedding policy is current for this hardware; "
                    "skipping calibration.",
                )
                self._calibrated_for_process = True
                return
            if not self._gpu_present():
                updated = replace(
                    default_policy(False),
                    calibrated=True,
                    fingerprint=fingerprint,
                    measured_at=measured_at_now(),
                )
                self._set_policy(updated)
                if self._cache_writable:
                    save_policy(self._policy_path, updated)
                self._calibrated_for_process = True
                return
            if policy.calibrated:
                logger.info(
                    "Embedding hardware changed; re-measuring CPU vs GPU.",
                )
            else:
                logger.info(
                    "Measuring CPU vs GPU for embeddings (one time)...",
                )
            sessions: dict[str, EmbedderLike] = {}
            try:
                sessions[CPU] = self._session(CPU)
                sessions[GPU] = self._session(GPU)
            except Exception as exc:
                logger.warning(
                    "GPU embedding session unavailable (%s); using CPU for "
                    "both roles without caching the result.",
                    exc,
                )
                self._set_policy(default_policy(False))
                self._trim_sessions(default_policy(False))
                self._calibrated_for_process = True
                return
            try:
                outcome = self._calibrator(sessions)
            except Exception as exc:
                logger.warning(
                    "Embedding calibration failed (%s); using defaults.",
                    exc,
                )
                outcome = None
            if outcome is None or outcome.gpu_failed:
                logger.warning(
                    "Embedding calibration incomplete; using CPU for both "
                    "roles without caching the result.",
                )
                fallback = default_policy(False)
                self._set_policy(fallback)
                self._trim_sessions(fallback)
                self._calibrated_for_process = True
                return
            updated = EmbeddingPolicy(
                query_provider=outcome.query_provider,
                index_provider=outcome.index_provider,
                calibrated=True,
                fingerprint=fingerprint,
                measured_at=measured_at_now(),
                query_cpu_ms=outcome.query_cpu_ms,
                query_gpu_ms=outcome.query_gpu_ms,
                index_cpu_ms_per_text=outcome.index_cpu_ms_per_text,
                index_gpu_ms_per_text=outcome.index_gpu_ms_per_text,
                query_samples=outcome.query_samples,
                index_samples=outcome.index_samples,
            )
            self._set_policy(updated)
            if self._cache_writable and save_policy(self._policy_path, updated):
                logger.info(
                    "Embedding policy cached at %s.",
                    self._policy_path,
                )
            logger.info(
                "Embedding calibration %.1fs: query CPU %.2f ms vs GPU %s; "
                "index CPU %.2f vs GPU %s ms/text; using query=%s index=%s.",
                outcome.duration_s,
                outcome.query_cpu_ms,
                (
                    f"{outcome.query_gpu_ms:.2f} ms"
                    if outcome.query_gpu_ms is not None
                    else "n/a"
                ),
                outcome.index_cpu_ms_per_text,
                (
                    f"{outcome.index_gpu_ms_per_text:.2f}"
                    if outcome.index_gpu_ms_per_text is not None
                    else "n/a"
                ),
                updated.query_provider,
                updated.index_provider,
            )
            self._calibrated_for_process = True
            self._trim_sessions(updated)

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]:
        self._ensure_policy()
        if purpose == "index":
            self._ensure_calibrated()
        provider = self._provider_for(purpose)
        try:
            session = self._session(provider)
            result = session.embed(texts, purpose=purpose)
        except Exception as exc:
            if provider == CPU:
                raise
            logger.warning(
                "Embedding with %s failed (%s); falling back to CPU for %s.",
                provider,
                exc,
                purpose,
            )
            policy = self._ensure_policy()
            if purpose == "query":
                updated = replace(policy, query_provider=CPU)
            else:
                updated = replace(policy, index_provider=CPU)
            self._set_policy(updated)
            self._trim_sessions(updated)
            return self._session(CPU).embed(texts, purpose=purpose)
        self._note_degradation(provider, session, purpose)
        return result
