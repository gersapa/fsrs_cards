"""Unit tests for the local embedding adapters."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import numpy as np
import pytest

from fsrs_cards_api.composition import DEFAULT_EMBEDDING_MODEL_DIR
from fsrs_cards_api.infrastructure.retrieval.hashing import HashingTextEmbedder
from fsrs_cards_api.infrastructure.retrieval.onnx import OnnxTextEmbedder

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
    yield OnnxTextEmbedder(MODEL_DIR)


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
