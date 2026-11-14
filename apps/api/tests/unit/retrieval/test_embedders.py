"""Unit tests for the local embedding adapters."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import numpy as np
import pytest

from fsrs_cards_api.composition import DEFAULT_EMBEDDING_MODEL_DIR
from fsrs_cards_api.infrastructure.retrieval.hashing import HashingTextEmbedder
from fsrs_cards_api.infrastructure.retrieval.onnx import (
    CPU_PROVIDER,
    OnnxTextEmbedder,
    open_session_with_cpu_fallback,
    resolve_provider_preference,
    select_execution_providers,
)

MODEL_DIR = Path("data/models") / DEFAULT_EMBEDDING_MODEL_DIR
MODEL_PRESENT = (MODEL_DIR / "model.onnx").is_file() and (
    MODEL_DIR / "tokenizer.json"
).is_file()
requires_model = pytest.mark.skipif(
    not MODEL_PRESENT,
    reason="multilingual ONNX embedding model is not downloaded",
)


@pytest.fixture(scope="module")
def embedder() -> Iterator[OnnxTextEmbedder]:
    # Pin CPU so quality assertions and timings never depend on the host GPU.
    yield OnnxTextEmbedder(MODEL_DIR, provider_preference="cpu")


def _dot(left: list[float], right: list[float]) -> float:
    return float(np.dot(left, right))


def test_hashing_embedder_is_deterministic_and_normalized() -> None:
    embedder = HashingTextEmbedder()
    first = embedder.embed(["cell division mitosis"])[0]
    second = embedder.embed(["cell division mitosis"])[0]
    assert first == second
    assert len(first) == embedder.dimension
    assert np.linalg.norm(first) == pytest.approx(1.0, abs=1e-5)
    unrelated = embedder.embed(["capital of France"])[0]
    assert float(np.dot(first, unrelated)) < 0.5


def test_onnx_model_identity_matches_the_default_directory() -> None:
    assert (
        OnnxTextEmbedder.model_id
        == f"{DEFAULT_EMBEDDING_MODEL_DIR}-onnx-v1"
    )
    assert OnnxTextEmbedder.dimension == 384


def test_provider_selection_prefers_the_gpu_and_keeps_cpu_fallback() -> None:
    assert select_execution_providers(
        ["DmlExecutionProvider", CPU_PROVIDER], "auto"
    ) == ["DmlExecutionProvider", CPU_PROVIDER]


def test_provider_selection_prefers_cuda_over_directml() -> None:
    assert select_execution_providers(
        ["DmlExecutionProvider", "CUDAExecutionProvider", CPU_PROVIDER],
        "auto",
    ) == ["CUDAExecutionProvider", "DmlExecutionProvider", CPU_PROVIDER]


def test_provider_selection_without_a_gpu_uses_cpu() -> None:
    assert select_execution_providers([CPU_PROVIDER], "auto") == [CPU_PROVIDER]


def test_cpu_preference_ignores_available_gpus() -> None:
    assert select_execution_providers(
        ["DmlExecutionProvider", CPU_PROVIDER], "cpu"
    ) == [CPU_PROVIDER]


def test_provider_preference_rejects_unknown_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("FSRS_EMBEDDING_PROVIDER", "gpu")
    assert resolve_provider_preference() == "auto"
    assert resolve_provider_preference("CPU") == "cpu"
    monkeypatch.setenv("FSRS_EMBEDDING_PROVIDER", "cpu")
    assert resolve_provider_preference() == "cpu"


def test_session_creation_retries_on_cpu() -> None:
    calls: list[list[str]] = []
    sentinel = object()

    def factory(providers: list[str]) -> object:
        calls.append(providers)
        if providers != [CPU_PROVIDER]:
            raise RuntimeError("the GPU is unavailable")
        return sentinel

    session = open_session_with_cpu_fallback(
        factory,
        ["DmlExecutionProvider", CPU_PROVIDER],
    )

    assert session is sentinel
    assert calls == [
        ["DmlExecutionProvider", CPU_PROVIDER],
        [CPU_PROVIDER],
    ]


def test_cpu_session_creation_failure_is_not_retried() -> None:
    def factory(providers: list[str]) -> object:
        raise RuntimeError("broken model")

    with pytest.raises(RuntimeError):
        open_session_with_cpu_fallback(factory, [CPU_PROVIDER])


class _FakeSession:
    def __init__(self, *, fail: bool) -> None:
        self.fail = fail
        self.calls = 0

    def run(
        self,
        output: list[str],
        feeds: dict[str, object],
    ) -> list[object]:
        self.calls += 1
        if self.fail:
            raise RuntimeError("the GPU device was lost")
        return [
            np.ones(
                (1, 2, OnnxTextEmbedder.dimension),
                dtype=np.float32,
            )
        ]


def test_inference_retries_on_cpu_after_a_gpu_failure() -> None:
    gpu = _FakeSession(fail=True)
    cpu = _FakeSession(fail=False)

    def cpu_session() -> _FakeSession:
        return cpu

    embedder = OnnxTextEmbedder.__new__(OnnxTextEmbedder)
    embedder._session = gpu
    embedder._output = "last_hidden_state"
    embedder._cpu_only = False
    embedder._cpu_session = cpu_session  # type: ignore[method-assign]

    output = embedder._run(
        {"input_ids": np.zeros((1, 2), dtype=np.int64)}
    )

    assert output.shape == (1, 2, OnnxTextEmbedder.dimension)
    assert embedder._session is cpu
    assert embedder._cpu_only is True
    assert gpu.calls == 1


@requires_model
def test_onnx_embedder_english_semantic_similarity(
    embedder: OnnxTextEmbedder,
) -> None:
    vectors = embedder.embed(
        [
            "The capital of France is Paris.",
            "Paris is the capital city of France.",
            "Mitosis is how a cell divides.",
        ]
    )
    assert len(vectors) == 3
    assert len(vectors[0]) == embedder.dimension
    paraphrase = _dot(vectors[0], vectors[1])
    unrelated = _dot(vectors[0], vectors[2])
    assert paraphrase > 0.85
    assert unrelated < 0.4


@requires_model
def test_onnx_embedder_spanish_paraphrase(
    embedder: OnnxTextEmbedder,
) -> None:
    vectors = embedder.embed(
        [
            "La mitosis es la división celular que produce dos células "
            "hijas idénticas.",
            "La mitosis produce dos células hijas idénticas.",
            "La fotosíntesis convierte la luz solar en energía química.",
        ]
    )
    paraphrase = _dot(vectors[0], vectors[1])
    unrelated = _dot(vectors[0], vectors[2])
    assert paraphrase > 0.85
    assert unrelated < 0.4
    assert paraphrase > unrelated + 0.3


@requires_model
def test_onnx_embedder_cross_lingual_paraphrase(
    embedder: OnnxTextEmbedder,
) -> None:
    vectors = embedder.embed(
        [
            "Mitosis is how a cell divides into two identical cells.",
            "La mitosis es cómo una célula se divide en dos células idénticas.",
            "A mitose é como uma célula se divide em duas células idênticas.",
            "Paris is the capital of France.",
        ]
    )
    english, spanish, portuguese, unrelated = vectors
    cross_spanish = _dot(english, spanish)
    cross_portuguese = _dot(english, portuguese)
    unrelated_score = _dot(english, unrelated)
    assert cross_spanish > 0.7
    assert cross_portuguese > 0.7
    assert cross_spanish > unrelated_score + 0.4
    assert cross_portuguese > unrelated_score + 0.4
