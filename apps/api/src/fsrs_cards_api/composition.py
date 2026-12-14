"""Composition root for the FSRS Cards API."""

from __future__ import annotations

import importlib.util
import logging
import os
from dataclasses import dataclass
from pathlib import Path

from fsrs_core.adapters.fsrs.engine import PyFsrsEngine
from fsrs_core.adapters.fsrs.optimizer import RustOptimizer
from fsrs_core.adapters.fsrs.simulation import RustSimulationEngine
from fsrs_core.kernel.clock import Clock, SystemClock
from fsrs_core.kernel.ids import UserId
from fsrs_core.ports.unit_of_work import UnitOfWorkFactory
from sqlalchemy import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.assistant.unit_of_work import (
    SqlAssistantUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.backup.service import BackupService
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.infrastructure.fsrs_adapter.unit_of_work import (
    SqlUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.identity.rate_limit import FixedWindowRateLimiter
from fsrs_cards_api.infrastructure.local_profile import LocalProfileLock
from fsrs_cards_api.infrastructure.media.store import (
    MediaStore,
    build_media_store,
    read_library_id,
)
from fsrs_cards_api.infrastructure.media.unit_of_work import (
    SqlMediaUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.pronunciation.cache import DiskAudioCache
from fsrs_cards_api.infrastructure.pronunciation.catalog import FileVoiceCatalog
from fsrs_cards_api.infrastructure.pronunciation.custom_words import (
    CUSTOM_WORDS_FILE,
    FileCustomWords,
)
from fsrs_cards_api.infrastructure.pronunciation.engine import PiperSpeechEngine
from fsrs_cards_api.infrastructure.pronunciation.locator import (
    resolve_cache_root,
    resolve_model_root,
)
from fsrs_cards_api.infrastructure.retrieval.adaptive import (
    AdaptiveOnnxTextEmbedder,
)
from fsrs_cards_api.infrastructure.retrieval.hashing import HashingTextEmbedder
from fsrs_cards_api.infrastructure.retrieval.media_tag_suggestions import (
    RetrievalMediaSemantic,
)
from fsrs_cards_api.infrastructure.retrieval.repositories import SqlRetrievalStore
from fsrs_cards_api.infrastructure.retrieval.sidecar import SqliteSidecarStore
from fsrs_cards_api.infrastructure.reviews.unit_of_work import (
    SqlPresentationUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.sessions.unit_of_work import (
    SqlSessionReviewFactory,
    SqlSessionUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.statistics.repository import (
    SqlStatisticsRepository,
)
from fsrs_cards_api.modules.assistant.automation_service import AutomationTokenService
from fsrs_cards_api.modules.assistant.service import ProposalService
from fsrs_cards_api.modules.content.media_usage import ContentMediaUsageService
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.documents.service import DocumentsService
from fsrs_cards_api.modules.identity.service import IdentityService, IdentitySettings
from fsrs_cards_api.modules.import_export.progress import ImportProgressRegistry
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.modules.maintenance.service import MaintenanceService
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.modules.media.tag_suggestions import (
    MediaTagSuggestionService,
)
from fsrs_cards_api.modules.pronunciation.service import PronunciationService
from fsrs_cards_api.modules.recycle_bin.service import RecycleBinService
from fsrs_cards_api.modules.retrieval.ports import RetrievalStore, TextEmbedder
from fsrs_cards_api.modules.retrieval.service import RetrievalService
from fsrs_cards_api.modules.reviews.presentation_service import PresentationService
from fsrs_cards_api.modules.reviews.reschedule_progress import (
    PresetRescheduleRegistry,
)
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.revision_simulator.service import (
    RevisionSimulationService,
)
from fsrs_cards_api.modules.sessions.service import SessionService
from fsrs_cards_api.modules.simulation.service import SimulationService
from fsrs_cards_api.modules.statistics.service import GraphicsStatisticsService

DEFAULT_LIBRARY_PATH = "data/library.sqlite"
DEFAULT_DATABASE_URL = "sqlite+pysqlite:///data/library.sqlite"
DEFAULT_EMBEDDING_MODEL_DIR = "paraphrase-multilingual-MiniLM-L12-v2"

logger = logging.getLogger(__name__)


def default_database_url() -> str:
    """Build an absolute SQLite URL so Windows drive letters and backslashes are safe."""
    library_path = Path(os.environ.get("LIBRARY_PATH", DEFAULT_LIBRARY_PATH)).expanduser().resolve()
    library_path.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite+pysqlite:///{library_path.as_posix()}"


def _ensure_sqlite_parent(url: str) -> None:
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite":
        return
    database = parsed.database
    if not database or database == ":memory:":
        return
    Path(database).expanduser().parent.mkdir(parents=True, exist_ok=True)


@dataclass
class AppContext:
    """Everything the HTTP layer needs, assembled once at startup."""

    environment: str
    database_url: str
    library_file: str | None
    profile_archive_dir: Path | None
    db_engine: Engine
    session_factory: sessionmaker[Session]
    clock: Clock
    local_profile_lock: LocalProfileLock
    uow_factory: UnitOfWorkFactory
    content_service: ContentService
    documents_service: DocumentsService
    recycle_bin_service: RecycleBinService
    proposal_service: ProposalService
    retrieval_service: RetrievalService
    pronunciation_service: PronunciationService
    automation_token_service: AutomationTokenService
    rate_limiter: FixedWindowRateLimiter
    session_service: SessionService
    review_service: ReviewSubmissionService
    presentation_service: PresentationService
    statistics_service: GraphicsStatisticsService
    transfer_service: TransferService
    simulation_service: SimulationService
    revision_simulation_service: RevisionSimulationService
    identity_settings: IdentitySettings
    identity_service: IdentityService
    media_store: MediaStore
    media_service: MediaService
    media_tag_suggestion_service: MediaTagSuggestionService
    backup_service: BackupService | None
    auth_mode: str
    cors_origins: tuple[str, ...]
    local_api_token: str | None = None

    @property
    def dev_auth_enabled(self) -> bool:
        return self.environment == "development"

    @property
    def maintenance_service(self) -> MaintenanceService:
        """Backup policy for this request; reflects a replaced backup service."""
        return MaintenanceService(
            self.session_factory,
            self.clock,
            self.backup_service,
        )

    def local_profile_id(self) -> UserId:
        """Resolve (and lazily create) the single local profile."""
        return self.local_profile_lock.user_id()

    def dispose(self) -> None:
        self.revision_simulation_service.dispose()
        self.db_engine.dispose()
        if self.media_store.owns_engine:
            self.media_store.engine.dispose()


def _piper_runtime_available() -> bool:
    """Detect the optional speech runtime without importing its native DLLs."""

    try:
        return importlib.util.find_spec("piper") is not None
    except (ImportError, ValueError):
        return False


def _embedding_model_dir(library_file: str | None) -> Path:
    configured = os.environ.get("FSRS_EMBEDDING_MODEL_DIR")
    if configured:
        return Path(configured).expanduser()
    if library_file:
        return (
            Path(library_file).expanduser().resolve().parent
            / "models"
            / DEFAULT_EMBEDDING_MODEL_DIR
        )
    return Path("data/models") / DEFAULT_EMBEDDING_MODEL_DIR


def _select_embedder(
    environment: str,
    library_file: str | None,
) -> TextEmbedder | None:
    # Tests use a deterministic bag-of-words embedder so retrieval behaviour
    # can be verified without downloading a model. Production uses the local
    # ONNX model when it is present and reports retrieval as unavailable
    # otherwise.
    if environment == "test":
        return HashingTextEmbedder()
    model_dir = _embedding_model_dir(library_file)
    try:
        return AdaptiveOnnxTextEmbedder(model_dir)
    except FileNotFoundError:
        logger.info(
            "Local embedding model not available at %s; retrieval is off.",
            model_dir,
        )
        legacy = model_dir.parent / "all-MiniLM-L6-v2"
        if legacy.is_dir():
            logger.warning(
                "Found the legacy English model at %s; run "
                "scripts/download_embedding_model.py and restart to "
                "re-enable semantic retrieval.",
                legacy,
            )
        return None
    except Exception as exc:
        logger.warning(
            "Local embedding model at %s could not be loaded: %s",
            model_dir,
            exc,
        )
        return None


def create_app_context(
    database_url: str | None = None,
    *,
    environment: str | None = None,
    clock: Clock | None = None,
    auth_mode: str | None = None,
    cors_origins: tuple[str, ...] | None = None,
    local_api_token: str | None = None,
    identity_settings: IdentitySettings | None = None,
    rate_limiter: FixedWindowRateLimiter | None = None,
    embedder: TextEmbedder | None = None,
    pronunciation_service: PronunciationService | None = None,
    profile_archive_dir: str | Path | None = None,
    defer_media_sweep: bool = False,
) -> AppContext:
    url = database_url or os.environ.get("DATABASE_URL") or default_database_url()
    _ensure_sqlite_parent(url)
    env = environment or os.environ.get("APP_ENV", "development")
    if identity_settings is not None:
        if auth_mode is not None and auth_mode != identity_settings.auth_mode:
            raise ValueError("auth_mode and identity_settings disagree")
        mode = identity_settings.auth_mode
    else:
        mode = auth_mode or os.environ.get("AUTH_MODE", "local")
    if mode not in ("local", "bearer"):
        raise ValueError("AUTH_MODE must be 'local' or 'bearer'")
    settings = identity_settings or IdentitySettings.from_env(mode)
    if mode == "bearer" and settings.storage_key_secret is None:
        logger.warning(
            "STORAGE_KEY_SECRET is unset; hosted accounts cannot seal browser "
            "storage on sign-out. Set 32+ random bytes before deployment."
        )
    token = (
        local_api_token
        if local_api_token is not None
        else os.environ.get("FSRS_API_TOKEN") or None
    )
    if (
        mode == "local"
        and not token
        and env not in ("test", "development")
        and os.environ.get("FSRS_ALLOW_UNAUTHENTICATED_LOCAL", "").lower()
        not in ("1", "true", "yes")
    ):
        raise ValueError(
            "local mode without FSRS_API_TOKEN requires "
            "FSRS_ALLOW_UNAUTHENTICATED_LOCAL=1 outside development."
        )
    origins = cors_origins
    if origins is None:
        origins = tuple(
            origin.strip()
            for origin in os.environ.get("CORS_ORIGINS", "").split(",")
            if origin.strip()
        )
    engine = create_db_engine(url)
    parsed = make_url(url)
    library_file = parsed.database if parsed.get_backend_name() == "sqlite" else None
    archive_setting = (
        profile_archive_dir or os.environ.get("FSRS_PROFILE_ARCHIVE_DIR")
    )
    profile_archive_path = (
        Path(archive_setting).expanduser().resolve()
        if archive_setting
        else None
    )
    session_factory = create_session_factory(engine)
    app_clock = clock or SystemClock()
    local_profile_lock = LocalProfileLock(
        session_factory,
        now=app_clock.now_utc,
        display_name=os.environ.get("FSRS_PROFILE_NAME"),
    )
    media_store = build_media_store(
        url,
        engine,
        session_factory,
        app_clock,
        library_id=read_library_id(engine),
        defer_sweep=defer_media_sweep,
    )
    backup_service = None
    if (
        mode == "local"
        and parsed.get_backend_name() == "sqlite"
        and library_file not in (None, ":memory:")
    ):
        backup_service = BackupService(
            Path(library_file).expanduser().resolve(),
            app_clock,
            media_library_path=media_store.library_path,
            media_blob_root=media_store.blob_root,
            media_blob_lock=(
                media_store.blob_store.lock
                if media_store.blob_store is not None
                else None
            ),
        )
    limiter = rate_limiter or FixedWindowRateLimiter(app_clock)
    identity_service = IdentityService(
        session_factory,
        app_clock,
        settings,
        limiter,
    )
    fsrs_uow_factory = SqlUnitOfWorkFactory(session_factory)
    reschedule_uow_factory = SqlUnitOfWorkFactory(
        session_factory, current_episode_only=True
    )
    fsrs_engine = PyFsrsEngine()
    content_uow_factory = SqlContentUnitOfWorkFactory(session_factory)
    content_service = ContentService(
        content_uow_factory,
        app_clock,
        browser_search_backend=os.environ.get(
            "FSRS_BROWSER_SEARCH_BACKEND",
            "auto",
        ),
        engine=fsrs_engine,
        optimizer=RustOptimizer(),
    )
    simulation_service = SimulationService(
        content_uow_factory,
        content_service,
        app_clock,
        fsrs_engine,
        simulation_engine=RustSimulationEngine(),
    )
    revision_simulation_service = RevisionSimulationService(
        session_factory,
        app_clock,
        url,
    )
    media_uow_factory = SqlMediaUnitOfWorkFactory(
        media_store.session_factory,
        media_store.blob_store,
    )
    media_usage = ContentMediaUsageService(content_uow_factory)
    media_service = MediaService(
        media_uow_factory,
        app_clock,
        media_usage,
        media_store.blob_store,
    )
    proposal_service = ProposalService(
        SqlAssistantUnitOfWorkFactory(session_factory),
        content_service,
        app_clock,
    )
    selected_embedder = embedder or _select_embedder(env, library_file)
    retrieval_store: RetrievalStore
    if parsed.get_backend_name() == "sqlite" and library_file not in (
        None,
        ":memory:",
    ):
        sidecar_path = Path(
            str(Path(library_file).expanduser().resolve())
            + ".assistant-index.sqlite"
        )
        retrieval_store = SqliteSidecarStore(sidecar_path)
    else:
        retrieval_store = SqlRetrievalStore(session_factory)
    retrieval_service = RetrievalService(
        content_service,
        retrieval_store,
        selected_embedder,
        app_clock,
    )
    if pronunciation_service is None:
        pronunciation_root = resolve_model_root(library_file)
        pronunciation_catalog = FileVoiceCatalog(pronunciation_root)
        pronunciation_service = PronunciationService(
            pronunciation_catalog,
            PiperSpeechEngine(pronunciation_catalog),
            DiskAudioCache(resolve_cache_root(library_file)),
            runtime_available=_piper_runtime_available(),
            custom_words=FileCustomWords(
                pronunciation_root / CUSTOM_WORDS_FILE
            ),
        )
    documents_service = DocumentsService(session_factory, app_clock)
    recycle_bin_service = RecycleBinService(
        content_uow_factory,
        app_clock,
        retrieval_store,
    )
    media_tag_suggestion_service = MediaTagSuggestionService(
        media_uow_factory,
        media_usage,
        (
            None
            if selected_embedder is None
            else RetrievalMediaSemantic(retrieval_service)
        ),
    )
    automation_token_service = AutomationTokenService(
        session_factory,
        app_clock,
    )
    session_uow_factory = SqlSessionUnitOfWorkFactory(session_factory)
    session_service = SessionService(
        session_uow_factory,
        content_service,
        app_clock,
        engine=fsrs_engine,
    )
    presentation_service = PresentationService(
        SqlPresentationUnitOfWorkFactory(session_factory),
        session_uow_factory,
        content_service,
        app_clock,
    )
    transfer_service = TransferService(
        session_factory,
        content_service,
        app_clock,
        media_service,
        ImportProgressRegistry(),
    )
    statistics_service = GraphicsStatisticsService(
        content_service,
        SqlStatisticsRepository(session_factory),
        app_clock,
        engine=fsrs_engine,
    )
    review_service = ReviewSubmissionService(
        fsrs_unit_of_work=fsrs_uow_factory,
        reschedule_unit_of_work=reschedule_uow_factory,
        session_unit_of_work=session_uow_factory,
        session_review_factory=SqlSessionReviewFactory(session_factory),
        engine=fsrs_engine,
        content=content_service,
        sessions=session_service,
        presentations=presentation_service,
        reschedule_progress=PresetRescheduleRegistry(),
        clock=app_clock,
    )
    return AppContext(
        environment=env,
        database_url=url,
        library_file=library_file,
        profile_archive_dir=profile_archive_path,
        db_engine=engine,
        session_factory=session_factory,
        clock=app_clock,
        local_profile_lock=local_profile_lock,
        uow_factory=fsrs_uow_factory,
        content_service=content_service,
        documents_service=documents_service,
        recycle_bin_service=recycle_bin_service,
        proposal_service=proposal_service,
        retrieval_service=retrieval_service,
        pronunciation_service=pronunciation_service,
        automation_token_service=automation_token_service,
        rate_limiter=limiter,
        session_service=session_service,
        review_service=review_service,
        presentation_service=presentation_service,
        statistics_service=statistics_service,
        transfer_service=transfer_service,
        simulation_service=simulation_service,
        revision_simulation_service=revision_simulation_service,
        identity_settings=settings,
        identity_service=identity_service,
        media_store=media_store,
        media_service=media_service,
        media_tag_suggestion_service=media_tag_suggestion_service,
        backup_service=backup_service,
        auth_mode=mode,
        cors_origins=origins,
        local_api_token=token,
    )
