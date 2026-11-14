"""Unit tests for the adaptive embedding execution-provider policy."""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import replace
from pathlib import Path

import pytest

from fsrs_cards_api.infrastructure.retrieval.adaptive import (
    AdaptiveOnnxTextEmbedder,
)
from fsrs_cards_api.infrastructure.retrieval.calibration import (
    CalibrationOutcome,
    calibrate,
)
from fsrs_cards_api.infrastructure.retrieval.policy import (
    CPU,
    GPU,
    CacheTooNew,
    EmbeddingPolicy,
    HardwareInfo,
    build_fingerprint_payload,
    calibration_mode_from_env,
    choose_index_provider,
    choose_query_provider,
    compute_fingerprint,
    load_policy,
    provider_override_from_env,
    save_policy,
)
from fsrs_cards_api.modules.retrieval.ports import EmbeddingPurpose


class _Clock:
    def __init__(self, step: float = 0.0001) -> None:
        self.now = 0.0
        self.step = step

    def __call__(self) -> float:
        value = self.now
        self.now += self.step
        return value


class _FakeEmbedder:
    def __init__(
        self,
        clock: _Clock,
        *,
        query_ms: float,
        index_ms_per_text: float,
        fail_after: int | None = None,
        active: tuple[str, ...] | None = None,
    ) -> None:
        self.clock = clock
        self.query_ms = query_ms
        self.index_ms_per_text = index_ms_per_text
        self.fail_after = fail_after
        self.active_providers = active
        self.calls = 0

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]:
        self.calls += 1
        if self.fail_after is not None and self.calls > self.fail_after:
            raise RuntimeError("the provider failed")
        if purpose == "query":
            cost = self.query_ms / 1000
        else:
            cost = self.index_ms_per_text * len(texts) / 1000
        self.clock.now += cost
        return [[0.0, 1.0] for _ in texts]


class _Session:
    def __init__(self, name: str, active: tuple[str, ...]) -> None:
        self.name = name
        self.active_providers = active
        self.purposes: list[str] = []
        self.fail = False

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]:
        if self.fail:
            raise RuntimeError("session failed")
        self.purposes.append(purpose)
        return [[0.0, 1.0] for _ in texts]


def _new_session(preference: str) -> _Session:
    active = (
        ("DmlExecutionProvider", "CPUExecutionProvider")
        if preference == "auto"
        else ("CPUExecutionProvider",)
    )
    return _Session(preference, active)


def _model_dir(tmp_path: Path) -> Path:
    model_dir = tmp_path / "models" / "test-model"
    model_dir.mkdir(parents=True, exist_ok=True)
    (model_dir / "model.onnx").write_bytes(b"")
    (model_dir / "tokenizer.json").write_text("{}", encoding="utf-8")
    return model_dir


def _policy(
    query: str = CPU,
    index: str = GPU,
    *,
    calibrated: bool = True,
    fingerprint: str = "fp",
) -> EmbeddingPolicy:
    return EmbeddingPolicy(
        query_provider=query,  # type: ignore[arg-type]
        index_provider=index,  # type: ignore[arg-type]
        calibrated=calibrated,
        fingerprint=fingerprint,
        measured_at="2026-11-14T00:00:00+00:00",
        query_cpu_ms=7.0,
        query_gpu_ms=94.0,
        index_cpu_ms_per_text=15.0,
        index_gpu_ms_per_text=11.0,
        query_samples=10,
        index_samples=10,
    )


def _outcome(
    query: str = CPU,
    index: str = GPU,
    *,
    gpu_failed: bool = False,
) -> CalibrationOutcome:
    return CalibrationOutcome(
        query_provider=query,  # type: ignore[arg-type]
        index_provider=index,  # type: ignore[arg-type]
        query_cpu_ms=7.0,
        query_gpu_ms=None if gpu_failed else 94.0,
        index_cpu_ms_per_text=15.0,
        index_gpu_ms_per_text=None if gpu_failed else 11.0,
        query_samples=10,
        index_samples=10,
        duration_s=1.0,
        gpu_failed=gpu_failed,
    )


def test_provider_margins() -> None:
    assert choose_query_provider(10.0, 8.0) == GPU
    assert choose_query_provider(10.0, 9.0) == CPU
    assert choose_query_provider(10.0, None) == CPU
    assert choose_index_provider(10.0, 8.0) == GPU
    assert choose_index_provider(10.0, 9.5) == CPU
    assert choose_index_provider(10.0, None) == CPU


def test_fingerprint_changes_with_hardware() -> None:
    base = HardwareInfo(
        platform_name="win32",
        machine="AMD64",
        os_version="10.0.1",
        cpu="CPU A",
        ram_bytes=16_000,
        disks=("NVME A",),
        gpus=("GPU A 1.0",),
        ort_version="1.30.1",
        providers=("CPUExecutionProvider", "DmlExecutionProvider"),
    )

    def fingerprint(info: HardwareInfo, model_id: str = "model") -> str:
        return compute_fingerprint(
            build_fingerprint_payload(
                info=info,
                model_id=model_id,
                batch_size=16,
                calibration={"sample": 1},
            )
        )

    original = fingerprint(base)
    assert fingerprint(base) == original
    for changed in (
        replace(base, cpu="CPU B"),
        replace(base, ram_bytes=32_000),
        replace(base, disks=("NVME B",)),
        replace(base, gpus=("GPU B 2.0",)),
        replace(base, ort_version="1.31.1"),
    ):
        assert fingerprint(changed) != original
    assert fingerprint(base, model_id="other") != original


def test_policy_cache_round_trip(tmp_path: Path) -> None:
    path = tmp_path / "embedding-policy.json"
    policy = _policy()
    assert save_policy(path, policy)
    assert load_policy(path) == policy

    path.write_text("{not json", encoding="utf-8")
    assert load_policy(path) is None

    path.write_text(json.dumps({"version": 999}), encoding="utf-8")
    with pytest.raises(CacheTooNew):
        load_policy(path)

    path.write_text(json.dumps({"version": 0}), encoding="utf-8")
    assert load_policy(path) is None


def test_policy_cache_read_only_returns_false(tmp_path: Path) -> None:
    blocker = tmp_path / "blocker"
    blocker.write_text("x", encoding="utf-8")
    assert save_policy(blocker / "embedding-policy.json", _policy()) is False


def test_environment_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FSRS_EMBEDDING_PROVIDER", "cpu")
    assert provider_override_from_env() == CPU
    monkeypatch.setenv("FSRS_EMBEDDING_PROVIDER", "gpu")
    assert provider_override_from_env() == GPU
    monkeypatch.setenv("FSRS_EMBEDDING_PROVIDER", "auto")
    assert provider_override_from_env() is None
    monkeypatch.setenv("FSRS_EMBEDDING_PROVIDER", "strange")
    assert provider_override_from_env() is None

    monkeypatch.setenv("FSRS_EMBEDDING_CALIBRATE", "0")
    assert calibration_mode_from_env() == "off"
    monkeypatch.setenv("FSRS_EMBEDDING_CALIBRATE", "force")
    assert calibration_mode_from_env() == "force"
    monkeypatch.setenv("FSRS_EMBEDDING_CALIBRATE", "1")
    assert calibration_mode_from_env() == "auto"


def test_calibration_chooses_per_role() -> None:
    clock = _Clock()
    sessions = {
        CPU: _FakeEmbedder(clock, query_ms=5.0, index_ms_per_text=10.0),
        GPU: _FakeEmbedder(clock, query_ms=50.0, index_ms_per_text=5.0),
    }

    outcome = calibrate(
        sessions,
        clock=clock,
        query_samples=100,
        index_texts=100,
    )

    assert outcome is not None
    assert outcome.query_provider == CPU
    assert outcome.index_provider == GPU
    assert outcome.query_cpu_ms < (outcome.query_gpu_ms or 0)
    assert outcome.index_gpu_ms_per_text is not None
    assert outcome.index_gpu_ms_per_text < outcome.index_cpu_ms_per_text
    assert not outcome.gpu_failed


def test_calibration_reports_a_failed_gpu() -> None:
    clock = _Clock()
    sessions = {
        CPU: _FakeEmbedder(clock, query_ms=5.0, index_ms_per_text=10.0),
        GPU: _FakeEmbedder(
            clock,
            query_ms=50.0,
            index_ms_per_text=5.0,
            fail_after=2,
        ),
    }

    outcome = calibrate(
        sessions,
        clock=clock,
        query_samples=100,
        index_texts=100,
    )

    assert outcome is not None
    assert outcome.gpu_failed is True
    assert outcome.query_provider == CPU
    assert outcome.index_provider == CPU


def test_calibration_detects_a_degraded_gpu() -> None:
    clock = _Clock()
    sessions = {
        CPU: _FakeEmbedder(
            clock,
            query_ms=5.0,
            index_ms_per_text=10.0,
            active=("CPUExecutionProvider",),
        ),
        GPU: _FakeEmbedder(
            clock,
            query_ms=50.0,
            index_ms_per_text=5.0,
            active=("CPUExecutionProvider",),
        ),
    }

    outcome = calibrate(
        sessions,
        clock=clock,
        query_samples=100,
        index_texts=100,
    )

    assert outcome is not None
    assert outcome.gpu_failed is True
    assert outcome.query_provider == CPU
    assert outcome.index_provider == CPU


def test_calibration_without_samples_returns_none() -> None:
    clock = _Clock()
    sessions = {
        CPU: _FakeEmbedder(clock, query_ms=5.0, index_ms_per_text=10.0),
        GPU: _FakeEmbedder(clock, query_ms=50.0, index_ms_per_text=5.0),
    }
    assert (
        calibrate(
            sessions,
            clock=clock,
            query_budget_seconds=0.0,
            index_budget_seconds=0.0,
        )
        is None
    )


def _adaptive(
    tmp_path: Path,
    factory,
    *,
    policy: EmbeddingPolicy | None = None,
    calibrator=None,
    fingerprint: str = "fp",
    providers: tuple[str, ...] = (
        "CPUExecutionProvider",
        "DmlExecutionProvider",
    ),
    provider_override: str | None = None,
    calibration_mode: str = "auto",
) -> AdaptiveOnnxTextEmbedder:
    model_dir = _model_dir(tmp_path)
    policy_path = model_dir.parent / "embedding-policy.json"
    if policy is not None:
        save_policy(policy_path, policy)
    return AdaptiveOnnxTextEmbedder(
        model_dir,
        policy_path=policy_path,
        provider_override=provider_override,  # type: ignore[arg-type]
        calibration_mode=calibration_mode,
        session_factory=factory,
        calibrator=calibrator,
        fingerprint=lambda: fingerprint,
        providers=lambda: providers,
    )


def test_adaptive_routes_query_and_index(tmp_path: Path) -> None:
    sessions: dict[str, _Session] = {}

    def factory(model_dir: Path, preference: str) -> _Session:
        session = _new_session(preference)
        sessions[preference] = session
        return session

    embedder = _adaptive(
        tmp_path,
        factory,
        policy=_policy(CPU, GPU),
        calibration_mode="off",
    )

    embedder.embed(["query"], purpose="query")
    embedder.embed(["note"], purpose="index")

    assert sessions["cpu"].purposes == ["query"]
    assert sessions["auto"].purposes == ["index"]


def test_adaptive_uses_one_session_when_roles_match(tmp_path: Path) -> None:
    calls: list[str] = []

    def factory(model_dir: Path, preference: str) -> _Session:
        calls.append(preference)
        return _new_session(preference)

    embedder = _adaptive(
        tmp_path,
        factory,
        policy=_policy(CPU, CPU),
        calibration_mode="off",
    )
    embedder.embed(["query"], purpose="query")
    embedder.embed(["note"], purpose="index")

    assert calls == ["cpu"]


def test_adaptive_calibrates_once_and_caches(tmp_path: Path) -> None:
    calls: list[str] = []

    def factory(model_dir: Path, preference: str) -> _Session:
        calls.append(preference)
        return _new_session(preference)

    def calibrator(sessions) -> CalibrationOutcome:
        return _outcome()

    embedder = _adaptive(
        tmp_path,
        factory,
        calibrator=calibrator,
        calibration_mode="auto",
    )

    # A query before indexing uses the safe CPU default and does not measure.
    embedder.embed(["query"], purpose="query")
    assert calls == ["cpu"]

    embedder.embed(["note"], purpose="index")
    embedder.embed(["note"], purpose="index")

    assert calls.count("auto") == 1
    cache = load_policy(_model_dir(tmp_path).parent / "embedding-policy.json")
    assert cache is not None
    assert cache.query_provider == CPU
    assert cache.index_provider == GPU


def test_adaptive_cache_hit_skips_calibration(tmp_path: Path) -> None:
    def factory(model_dir: Path, preference: str) -> _Session:
        return _new_session(preference)

    def calibrator(sessions) -> CalibrationOutcome:
        raise AssertionError("calibration should not run")

    embedder = _adaptive(
        tmp_path,
        factory,
        policy=_policy(CPU, CPU),
        calibrator=calibrator,
        calibration_mode="auto",
    )
    embedder.embed(["note"], purpose="index")
    cache = load_policy(_model_dir(tmp_path).parent / "embedding-policy.json")
    assert cache is not None
    assert cache.query_provider == CPU
    assert cache.index_provider == CPU


def test_adaptive_fingerprint_change_recalibrates(tmp_path: Path) -> None:
    measured = 0

    def factory(model_dir: Path, preference: str) -> _Session:
        return _new_session(preference)

    def calibrator(sessions) -> CalibrationOutcome:
        nonlocal measured
        measured += 1
        return _outcome(CPU, GPU)

    embedder = _adaptive(
        tmp_path,
        factory,
        policy=_policy(CPU, CPU, fingerprint="old"),
        calibrator=calibrator,
        fingerprint="new",
        calibration_mode="auto",
    )
    embedder.embed(["note"], purpose="index")
    assert measured == 1
    cache = load_policy(_model_dir(tmp_path).parent / "embedding-policy.json")
    assert cache is not None
    assert cache.fingerprint == "new"
    assert cache.index_provider == GPU


def test_adaptive_gpu_failure_falls_back_to_cpu(tmp_path: Path) -> None:
    def factory(model_dir: Path, preference: str) -> _Session:
        session = _Session(
            preference,
            ("DmlExecutionProvider", "CPUExecutionProvider"),
        )
        if preference == "auto":
            session.fail = True
        return session

    embedder = _adaptive(
        tmp_path,
        factory,
        policy=_policy(CPU, GPU),
        calibration_mode="off",
    )

    result = embedder.embed(["note"], purpose="index")

    assert result == [[0.0, 1.0]]
    # The next indexing call no longer tries the failed GPU role.
    embedder.embed(["note"], purpose="index")


def test_adaptive_provider_override_skips_calibration(tmp_path: Path) -> None:
    def factory(model_dir: Path, preference: str) -> _Session:
        return _new_session(preference)

    def calibrator(sessions) -> CalibrationOutcome:
        raise AssertionError("calibration should not run")

    embedder = _adaptive(
        tmp_path,
        factory,
        calibrator=calibrator,
        provider_override=CPU,
        calibration_mode="auto",
    )
    embedder.embed(["query"], purpose="query")
    embedder.embed(["note"], purpose="index")


def test_adaptive_refuses_to_overwrite_a_newer_cache(tmp_path: Path) -> None:
    model_dir = _model_dir(tmp_path)
    policy_path = model_dir.parent / "embedding-policy.json"
    policy_path.write_text(json.dumps({"version": 999}), encoding="utf-8")

    def factory(model_dir: Path, preference: str) -> _Session:
        return _new_session(preference)

    def calibrator(sessions) -> CalibrationOutcome:
        raise AssertionError("calibration should not run")

    embedder = AdaptiveOnnxTextEmbedder(
        model_dir,
        policy_path=policy_path,
        calibration_mode="auto",
        session_factory=factory,
        calibrator=calibrator,
        fingerprint=lambda: "fp",
        providers=lambda: ("CPUExecutionProvider", "DmlExecutionProvider"),
    )
    embedder.embed(["note"], purpose="index")

    assert json.loads(policy_path.read_text(encoding="utf-8"))["version"] == 999
