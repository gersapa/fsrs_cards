"""One-time CPU-versus-GPU calibration for local embeddings.

The calibration uses a deterministic synthetic corpus, never library text. It
measures the two roles the retrieval service uses: one-off search queries and
batched note indexing.
"""

from __future__ import annotations

import logging
import random
import statistics
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol

from fsrs_cards_api.modules.retrieval.ports import EmbeddingPurpose

from .policy import (
    CALIBRATION_BATCH_SIZE,
    CPU,
    GPU,
    GPU_PROVIDER_NAMES,
    INDEX_TEXT_LIMIT,
    MIN_SAMPLES,
    QUERY_SAMPLE_LIMIT,
    SAMPLE_BUDGET_SECONDS,
    Provider,
    choose_index_provider,
    choose_query_provider,
)

logger = logging.getLogger(__name__)

TOPICS = [
    "mitral regurgitation",
    "aortic stenosis",
    "nephron physiology",
    "loop of Henle",
    "metabolic acidosis",
    "type 1 diabetes immunology",
    "brachial plexus anatomy",
    "beta blocker mechanism",
    "heart failure with preserved ejection fraction",
    "renin angiotensin system",
    "community acquired pneumonia",
    "acute pancreatitis",
    "fetal circulation",
    "sodium potassium pump",
    "mitosis and meiosis",
    "hypertension in pregnancy",
    "renal handling of glucose",
    "cardiac action potential",
    "pulmonary embolism",
    "hepatic drug metabolism",
    "antibiotic resistance",
    "thyroid hormone synthesis",
    "calcium homeostasis",
    "gastric acid secretion",
    "oxygen dissociation curve",
    "coagulation cascade",
    "adrenal steroidogenesis",
    "muscle contraction",
    "synaptic transmission",
    "cerebrospinal fluid",
    "bone remodeling",
    "bilirubin metabolism",
    "iron absorption",
    "vitamin B12 deficiency",
    "cell cycle checkpoints",
    "apoptosis pathways",
    "major histocompatibility complex",
    "complement system",
    "baroreceptor reflex",
    "thermoregulation",
]

QUERY_FORMS = [
    "what causes {topic}",
    "mechanism of {topic}",
    "clinical features of {topic}",
    "explain {topic}",
    "treatment of {topic}",
    "{topic} pathophysiology",
    "how does {topic} work",
    "difference between {topic} and its alternatives",
    "complications of {topic}",
    "diagnosis of {topic}",
]

class EmbedderLike(Protocol):
    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]: ...


@dataclass(frozen=True, slots=True)
class CalibrationOutcome:
    query_provider: Provider
    index_provider: Provider
    query_cpu_ms: float
    query_gpu_ms: float | None
    index_cpu_ms_per_text: float
    index_gpu_ms_per_text: float | None
    query_samples: int
    index_samples: int
    duration_s: float
    gpu_failed: bool = False


def query_corpus(count: int, seed: int = 7) -> list[str]:
    rng = random.Random(seed)
    return [
        rng.choice(QUERY_FORMS).format(topic=rng.choice(TOPICS))
        for _ in range(count)
    ]


def note_corpus(count: int, seed: int = 11) -> list[str]:
    """Note-like text with a realistic 40–80 word length."""
    rng = random.Random(seed)
    texts: list[str] = []
    for index in range(count):
        parts = [rng.choice(TOPICS) for _ in range(rng.randint(4, 7))]
        texts.append(
            f"Note {index}: " + "; ".join(parts) + ". "
            "Review the mechanism, clinical presentation, investigation, and "
            "management. Consider the relevant anatomy, physiology, "
            "pharmacology, and common complications. Explain the underlying "
            "pathology, diagnostic approach, and treatment options, including "
            "contraindications and follow-up."
        )
    return texts


def _measure_role(
    sessions: Mapping[str, EmbedderLike],
    texts: Sequence[str],
    *,
    purpose: EmbeddingPurpose,
    batch_size: int,
    budget_seconds: float,
    clock: Callable[[], float],
) -> tuple[dict[str, list[float]], set[str]]:
    samples: dict[str, list[float]] = {name: [] for name in sessions}
    failed: set[str] = set()
    started = {name: clock() for name in sessions}
    active: dict[str, EmbedderLike] = dict(sessions)
    offset = 0
    round_index = 0
    while offset < len(texts):
        names = [
            name
            for name in active
            if clock() - started[name] < budget_seconds
        ]
        if not names:
            break
        order = names if round_index % 2 == 0 else list(reversed(names))
        batch = list(texts[offset : offset + batch_size])
        consumed = False
        for name in order:
            if clock() - started[name] >= budget_seconds:
                continue
            begun = clock()
            try:
                active[name].embed(batch, purpose=purpose)
            except Exception as exc:
                failed.add(name)
                active.pop(name, None)
                logger.warning(
                    "Embedding calibration for %s failed: %s",
                    name,
                    exc,
                )
                continue
            elapsed = clock() - begun
            samples[name].append((elapsed * 1000) / len(batch))
            consumed = True
        if not consumed:
            break
        offset += len(batch)
        round_index += 1
    return samples, failed


def _median(samples: Sequence[float]) -> float | None:
    if len(samples) < MIN_SAMPLES:
        return None
    return float(statistics.median(samples))


def calibrate(
    sessions: Mapping[str, EmbedderLike],
    *,
    clock: Callable[[], float] = time.perf_counter,
    query_budget_seconds: float = SAMPLE_BUDGET_SECONDS,
    index_budget_seconds: float = SAMPLE_BUDGET_SECONDS,
    query_samples: int = QUERY_SAMPLE_LIMIT,
    index_texts: int = INDEX_TEXT_LIMIT,
) -> CalibrationOutcome | None:
    """Measure both roles on CPU and GPU; return ``None`` without enough data."""
    cpu = sessions.get(CPU)
    gpu = sessions.get(GPU)
    if cpu is None:
        return None

    queries = query_corpus(max(1, query_samples))
    notes = note_corpus(max(1, index_texts))
    warmup_notes = note_corpus(CALIBRATION_BATCH_SIZE, seed=13)

    # Warm every session and any GPU shader cache before timing.
    for name, session in sessions.items():
        try:
            session.embed(queries[:1], purpose="query")
            session.embed(warmup_notes, purpose="index")
        except Exception as exc:
            logger.warning("Embedding calibration warm-up for %s failed: %s", name, exc)
            return None

    started = clock()
    query_results, query_failed = _measure_role(
        sessions,
        queries,
        purpose="query",
        batch_size=1,
        budget_seconds=query_budget_seconds,
        clock=clock,
    )
    index_results, index_failed = _measure_role(
        sessions,
        notes,
        purpose="index",
        batch_size=CALIBRATION_BATCH_SIZE,
        budget_seconds=index_budget_seconds,
        clock=clock,
    )
    duration = clock() - started
    failed = query_failed | index_failed

    cpu_query = _median(query_results.get(CPU, []))
    cpu_index = _median(index_results.get(CPU, []))
    if cpu_query is None or cpu_index is None:
        logger.warning("Embedding calibration collected too few CPU samples")
        return None

    gpu_query = _median(query_results.get(GPU, []))
    gpu_index = _median(index_results.get(GPU, []))
    gpu_failed = GPU in failed
    gpu_session = sessions.get(GPU)
    if gpu_session is not None:
        active = getattr(gpu_session, "active_providers", None)
        if active is not None and not any(
            name in active for name in GPU_PROVIDER_NAMES
        ):
            logger.warning(
                "The GPU embedding session degraded to CPU during calibration",
            )
            gpu_failed = True
    if gpu_failed:
        gpu_query = None
        gpu_index = None
    elif gpu is not None and (gpu_query is None or gpu_index is None):
        logger.warning("Embedding calibration collected too few GPU samples")
        gpu_failed = True
        gpu_query = None
        gpu_index = None

    return CalibrationOutcome(
        query_provider=choose_query_provider(cpu_query, gpu_query),
        index_provider=choose_index_provider(cpu_index, gpu_index),
        query_cpu_ms=cpu_query,
        query_gpu_ms=gpu_query,
        index_cpu_ms_per_text=cpu_index,
        index_gpu_ms_per_text=gpu_index,
        query_samples=len(query_results.get(CPU, [])),
        index_samples=len(index_results.get(CPU, [])),
        duration_s=duration,
        gpu_failed=gpu_failed,
    )
