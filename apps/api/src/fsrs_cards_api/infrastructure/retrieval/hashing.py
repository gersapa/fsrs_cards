"""Deterministic bag-of-words embedder for tests and offline fallback.

This is not a semantic model. It exists so retrieval logic, indexing, and
ranking can be tested without a downloaded ONNX model; production uses
``OnnxTextEmbedder`` when the model is present.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Sequence

import numpy as np

from fsrs_cards_api.modules.retrieval.ports import EmbeddingPurpose

_TOKEN = re.compile(r"[a-z0-9]+")


class HashingTextEmbedder:
    model_id = "fsrs-test-hash-384-v1"
    dimension = 384

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]:
        return [self._embed_one(text) for text in texts]

    def _embed_one(self, text: str) -> list[float]:
        vector = np.zeros(self.dimension, dtype=np.float32)
        for token in _TOKEN.findall(text.lower()):
            digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
            value = int.from_bytes(digest, "little")
            bucket = value % self.dimension
            sign = 1.0 if (value >> 63) & 1 else -1.0
            vector[bucket] += sign
        norm = float(np.linalg.norm(vector))
        if norm > 0:
            vector /= norm
        return [float(value) for value in vector]
