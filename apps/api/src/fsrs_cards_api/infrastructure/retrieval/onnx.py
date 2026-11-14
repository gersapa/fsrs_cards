"""Local multilingual sentence-transformer inference through ONNX Runtime."""

from __future__ import annotations

import logging
import os
import threading
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any, TypeVar

import numpy as np

from fsrs_cards_api.modules.retrieval.ports import EmbeddingPurpose

MAX_TOKENS = 256
BATCH_SIZE = 16
MIN_MULTILINGUAL_VOCAB = 200_000

PROVIDER_ENV = "FSRS_EMBEDDING_PROVIDER"
CPU_PROVIDER = "CPUExecutionProvider"
GPU_PROVIDERS = ("CUDAExecutionProvider", "DmlExecutionProvider")

logger = logging.getLogger(__name__)

SessionT = TypeVar("SessionT")


def resolve_provider_preference(configured: str | None = None) -> str:
    """Resolve ``auto`` or ``cpu`` from an explicit value or the environment."""
    raw = (
        configured
        if configured is not None
        else os.environ.get(PROVIDER_ENV, "auto")
    )
    value = raw.strip().lower() or "auto"
    if value not in {"auto", "cpu"}:
        logger.warning(
            "Unknown %s value %r; expected 'auto' or 'cpu', using auto.",
            PROVIDER_ENV,
            raw,
        )
        return "auto"
    return value


def select_execution_providers(
    available: Sequence[str],
    preference: str,
) -> list[str]:
    """Pick a session's execution providers in preference order.

    A GPU provider is used only when the installed runtime exposes it, and CPU
    always comes last so ONNX Runtime can fall back per node.
    """
    if preference == "cpu":
        return [CPU_PROVIDER]
    installed = set(available)
    return [
        *[provider for provider in GPU_PROVIDERS if provider in installed],
        CPU_PROVIDER,
    ]


def open_session_with_cpu_fallback(
    factory: Callable[[list[str]], SessionT],
    providers: list[str],
) -> SessionT:
    """Create a session, retrying once on CPU when the GPU path fails."""
    try:
        return factory(providers)
    except Exception as exc:
        if providers == [CPU_PROVIDER]:
            raise
        logger.warning(
            "Embedding session could not start with %s (%s); "
            "falling back to CPU.",
            providers,
            exc,
        )
        return factory([CPU_PROVIDER])


class OnnxTextEmbedder:
    """Mean-pooled, L2-normalized 384-dimension embeddings.

    The model directory must contain ``model.onnx`` and ``tokenizer.json``.
    The asset is downloaded rather than bundled; see
    ``scripts/download_embedding_model.py``.

    A GPU execution provider is used when the installed ONNX Runtime exposes
    one; inference retries on CPU if the GPU session cannot start or run.
    """

    model_id = "paraphrase-multilingual-MiniLM-L12-v2-onnx-v1"
    dimension = 384

    def __init__(
        self,
        model_dir: Path,
        provider_preference: str | None = None,
    ) -> None:
        # Imported here so importing this module (for the lazy wrapper and its
        # class constants) does not pay the onnxruntime start-up cost.
        import onnxruntime as ort  # type: ignore[import-untyped]
        from tokenizers import Tokenizer

        model_path = model_dir / "model.onnx"
        tokenizer_path = model_dir / "tokenizer.json"
        if not model_path.is_file() or not tokenizer_path.is_file():
            raise FileNotFoundError(
                f"embedding model files are missing in {model_dir}"
            )
        preference = resolve_provider_preference(provider_preference)
        requested = select_execution_providers(
            ort.get_available_providers(),
            preference,
        )
        self._session = open_session_with_cpu_fallback(
            lambda providers: ort.InferenceSession(
                str(model_path),
                providers=providers,
            ),
            requested,
        )
        self._ort = ort
        self._model_path = model_path
        self._cpu_only = list(self._session.get_providers()) == [CPU_PROVIDER]
        self._inputs = [value.name for value in self._session.get_inputs()]
        missing = {"input_ids", "attention_mask"} - set(self._inputs)
        if missing:
            raise ValueError(
                "embedding model is missing required inputs: "
                + ", ".join(sorted(missing))
            )
        self._output = self._select_output()
        self._tokenizer = Tokenizer.from_file(str(tokenizer_path))
        vocab_size = self._tokenizer.get_vocab_size()
        if vocab_size < MIN_MULTILINGUAL_VOCAB:
            raise ValueError(
                f"embedding tokenizer has {vocab_size} tokens; the "
                "multilingual model requires at least "
                f"{MIN_MULTILINGUAL_VOCAB}. Check FSRS_EMBEDDING_MODEL_DIR."
            )
        self._tokenizer.enable_truncation(max_length=MAX_TOKENS)
        pad_id = self._tokenizer.token_to_id("<pad>")
        if pad_id is None:
            self._tokenizer.enable_padding()
        else:
            self._tokenizer.enable_padding(pad_id=pad_id, pad_token="<pad>")
        self._lock = threading.Lock()
        logger.info(
            "Embedding session ready: requested=%s active=%s",
            requested,
            self.active_providers,
        )

    @property
    def active_providers(self) -> tuple[str, ...]:
        """The execution providers attached to the live session."""
        return tuple(str(provider) for provider in self._session.get_providers())

    def _select_output(self) -> str:
        """Pick the token-level hidden state, not a pooled head."""
        outputs = self._session.get_outputs()
        selected = next(
            (output for output in outputs if output.name == "last_hidden_state"),
            None,
        )
        if selected is None:
            selected = next(
                (
                    output
                    for output in outputs
                    if output.shape is not None and len(output.shape) == 3
                ),
                None,
            )
        if selected is None:
            raise ValueError(
                "embedding model does not expose a token-level hidden state"
            )
        width = selected.shape[-1] if selected.shape else None
        if isinstance(width, int) and width != self.dimension:
            raise ValueError(
                f"embedding model output width {width} != {self.dimension}"
            )
        return str(selected.name)

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]:
        if not texts:
            return []
        vectors: list[list[float]] = []
        with self._lock:
            for start in range(0, len(texts), BATCH_SIZE):
                batch = list(texts[start : start + BATCH_SIZE])
                vectors.extend(self._embed_batch(batch))
        return vectors

    def _cpu_session(self) -> Any:
        return self._ort.InferenceSession(
            str(self._model_path),
            providers=[CPU_PROVIDER],
        )

    def _run(self, feeds: dict[str, np.ndarray]) -> np.ndarray:
        try:
            output = self._session.run([self._output], feeds)[0]
        except Exception as exc:
            if self._cpu_only:
                raise
            # A driver failure after a successful session start must not break
            # retrieval for the rest of the process.
            logger.warning(
                "GPU embedding inference failed (%s); retrying on CPU.",
                exc,
            )
            self._session = self._cpu_session()
            self._cpu_only = True
            output = self._session.run([self._output], feeds)[0]
        return np.asarray(output, dtype=np.float32)

    def _embed_batch(self, texts: list[str]) -> list[list[float]]:
        encodings = self._tokenizer.encode_batch(texts)
        feeds: dict[str, np.ndarray] = {}
        for name in self._inputs:
            if name == "input_ids":
                feeds[name] = np.asarray(
                    [encoding.ids for encoding in encodings],
                    dtype=np.int64,
                )
            elif name == "attention_mask":
                feeds[name] = np.asarray(
                    [encoding.attention_mask for encoding in encodings],
                    dtype=np.int64,
                )
            elif name == "token_type_ids":
                feeds[name] = np.asarray(
                    [encoding.type_ids for encoding in encodings],
                    dtype=np.int64,
                )
        hidden = self._run(feeds)
        if (
            hidden.ndim != 3
            or hidden.shape[0] != len(texts)
            or hidden.shape[-1] != self.dimension
        ):
            raise ValueError(
                f"unexpected embedding output shape {hidden.shape}; "
                f"expected (batch, tokens, {self.dimension})"
            )
        mask = np.asarray(feeds["attention_mask"], dtype=np.float32)[..., None]
        pooled = (hidden * mask).sum(axis=1) / np.clip(
            mask.sum(axis=1),
            1e-9,
            None,
        )
        norms = np.linalg.norm(pooled, axis=1, keepdims=True)
        pooled = pooled / np.clip(norms, 1e-9, None)
        return [row.tolist() for row in pooled]


class LazyOnnxTextEmbedder:
    """Defer ONNX session creation until the first embedding request.

    Building the session costs ~2 s and a large allocation; most app starts
    never use semantic retrieval. Missing model files still fail in the
    constructor, so the composition layer keeps its existing "retrieval is
    off" startup path. Only a present-but-corrupt model now fails on first use
    instead of at startup.
    """

    model_id = OnnxTextEmbedder.model_id
    dimension = OnnxTextEmbedder.dimension

    def __init__(
        self,
        model_dir: Path,
        provider_preference: str | None = None,
    ) -> None:
        model_path = model_dir / "model.onnx"
        tokenizer_path = model_dir / "tokenizer.json"
        if not model_path.is_file() or not tokenizer_path.is_file():
            raise FileNotFoundError(
                f"embedding model files are missing in {model_dir}"
            )
        self._model_dir = model_dir
        self._provider_preference = provider_preference
        self._embedder: OnnxTextEmbedder | None = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._embedder is not None

    def _load(self) -> OnnxTextEmbedder:
        if self._embedder is None:
            with self._lock:
                if self._embedder is None:
                    self._embedder = OnnxTextEmbedder(
                        self._model_dir,
                        self._provider_preference,
                    )
        return self._embedder

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]:
        return self._load().embed(texts, purpose=purpose)
