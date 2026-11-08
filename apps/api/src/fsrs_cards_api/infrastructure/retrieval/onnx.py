"""Local multilingual sentence-transformer inference through ONNX Runtime."""

from __future__ import annotations

import threading
from collections.abc import Sequence
from pathlib import Path

import numpy as np

MAX_TOKENS = 256
BATCH_SIZE = 16
MIN_MULTILINGUAL_VOCAB = 200_000


class OnnxTextEmbedder:
    """Mean-pooled, L2-normalized 384-dimension embeddings.

    The model directory must contain ``model.onnx`` and ``tokenizer.json``.
    The asset is downloaded rather than bundled; see
    ``scripts/download_embedding_model.py``.
    """

    model_id = "paraphrase-multilingual-MiniLM-L12-v2-onnx-v1"
    dimension = 384

    def __init__(self, model_dir: Path) -> None:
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
        self._session = ort.InferenceSession(
            str(model_path),
            providers=["CPUExecutionProvider"],
        )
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

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        vectors: list[list[float]] = []
        with self._lock:
            for start in range(0, len(texts), BATCH_SIZE):
                batch = list(texts[start : start + BATCH_SIZE])
                vectors.extend(self._embed_batch(batch))
        return vectors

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
        hidden = np.asarray(
            self._session.run([self._output], feeds)[0],
            dtype=np.float32,
        )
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

    def __init__(self, model_dir: Path) -> None:
        model_path = model_dir / "model.onnx"
        tokenizer_path = model_dir / "tokenizer.json"
        if not model_path.is_file() or not tokenizer_path.is_file():
            raise FileNotFoundError(
                f"embedding model files are missing in {model_dir}"
            )
        self._model_dir = model_dir
        self._embedder: OnnxTextEmbedder | None = None
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._embedder is not None

    def _load(self) -> OnnxTextEmbedder:
        if self._embedder is None:
            with self._lock:
                if self._embedder is None:
                    self._embedder = OnnxTextEmbedder(self._model_dir)
        return self._embedder

    def embed(self, texts: Sequence[str]) -> list[list[float]]:
        return self._load().embed(texts)
