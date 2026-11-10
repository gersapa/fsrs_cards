"""Composition root for the FSRS Cards API."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass, field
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
from fsrs_cards_api.infrastructure.local_profile import ensure_local_profile
from fsrs_cards_api.infrastructure.media.store import (
    MediaStore,
    build_media_store,
    read_library_id,
)
from fsrs_cards_api.infrastructure.media.unit_of_work import (
    SqlMediaUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.planning.reader import SqlPlanningReader
from fsrs_cards_api.infrastructure.planning.repositories import SqlPlanRepository
from fsrs_cards_api.infrastructure.retrieval.hashing import HashingTextEmbedder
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
from fsrs_cards_api.modules.identity.service import IdentityService, IdentitySettings
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.modules.planning.service import PlanningService
from fsrs_cards_api.modules.retrieval.ports import RetrievalStore, TextEmbedder
from fsrs_cards_api.modules.retrieval.service import RetrievalService
from fsrs_cards_api.modules.reviews.presentation_service import PresentationService
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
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
    db_engine: Engine
    session_factory: sessionmaker[Session]
    clock: Clock
    uow_factory: UnitOfWorkFactory
    content_service: ContentService
    proposal_service: ProposalService
    retrieval_service: RetrievalService
    automation_token_service: AutomationTokenService
    rate_limiter: FixedWindowRateLimiter
    session_service: SessionService
    review_service: ReviewSubmissionService
    presentation_service: PresentationService
    statistics_service: GraphicsStatisticsService
    planning_service: PlanningService
    transfer_service: TransferService
    simulation_service: SimulationService
    identity_settings: IdentitySettings
    identity_service: IdentityService
    media_store: MediaStore
    media_service: MediaService
    backup_service: BackupService | None
    auth_mode: str
    cors_origins: tuple[str, ...]
    local_api_token: str | None = None
    _local_user_id: UserId | None = field(default=None, init=False, repr=False)

    @property
    def dev_auth_enabled(self) -> bool:
        return self.environment == "development"

    def local_profile_id(self) -> UserId:
        """Resolve (and lazily create) the single local profile.

        Later modules call this once per request or service construction and
        scope every repository call by the returned ID.
        """
        if self._local_user_id is None:
            self._local_user_id = ensure_local_profile(
                self.session_factory,
                now=self.clock.now_utc(),
            )
        return self._local_user_id

    def dispose(self) -> None:
        self.db_engine.dispose()
        if self.media_store.owns_engine:
            self.media_store.engine.dispose()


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
        from fsrs_cards_api.infrastructure.retrieval.onnx import (
            LazyOnnxTextEmbedder,
        )

        return LazyOnnxTextEmbedder(model_dir)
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
    token = (
        local_api_token
        if local_api_token is not None
        else os.environ.get("FSRS_API_TOKEN") or None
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
    session_factory = create_session_factory(engine)
    app_clock = clock or SystemClock()
    media_store = build_media_store(
        url,
        engine,
        session_factory,
        app_clock,
        library_id=read_library_id(engine),
    )
    backup_service = None
    if parsed.get_backend_name() == "sqlite" and library_file not in (
        None,
        ":memory:",
    ):
        backup_service = BackupService(
            Path(library_file).expanduser().resolve(),
            app_clock,
            media_library_path=media_store.library_path,
        )
    limiter = rate_limiter or FixedWindowRateLimiter(app_clock)
    identity_service = IdentityService(
        session_factory,
        app_clock,
        settings,
        limiter,
    )
    fsrs_uow_factory = SqlUnitOfWorkFactory(session_factory)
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
    media_service = MediaService(
        SqlMediaUnitOfWorkFactory(media_store.session_factory),
        app_clock,
        ContentMediaUsageService(content_uow_factory),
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
    automation_token_service = AutomationTokenService(
        session_factory,
        app_clock,
    )
    session_uow_factory = SqlSessionUnitOfWorkFactory(session_factory)
    session_service = SessionService(
        session_uow_factory,
        content_service,
        app_clock,
    )
    presentation_service = PresentationService(
        SqlPresentationUnitOfWorkFactory(session_factory),
        session_uow_factory,
        content_service,
        app_clock,
    )
    planning_service = PlanningService(
        SqlPlanningReader(session_factory, fsrs_uow_factory, content_service),
        SqlPlanRepository(session_factory),
        content_service,
        app_clock,
    )
    transfer_service = TransferService(
        session_factory,
        content_service,
        app_clock,
    )
    statistics_service = GraphicsStatisticsService(
        content_service,
        SqlStatisticsRepository(session_factory),
        app_clock,
    )
    review_service = ReviewSubmissionService(
        fsrs_unit_of_work=fsrs_uow_factory,
        session_unit_of_work=session_uow_factory,
        session_review_factory=SqlSessionReviewFactory(session_factory),
        engine=fsrs_engine,
        content=content_service,
        sessions=session_service,
        presentations=presentation_service,
        clock=app_clock,
        staleness=planning_service,
    )
    return AppContext(
        environment=env,
        database_url=url,
        library_file=library_file,
        db_engine=engine,
        session_factory=session_factory,
        clock=app_clock,
        uow_factory=fsrs_uow_factory,
        content_service=content_service,
        proposal_service=proposal_service,
        retrieval_service=retrieval_service,
        automation_token_service=automation_token_service,
        rate_limiter=limiter,
        session_service=session_service,
        review_service=review_service,
        presentation_service=presentation_service,
        statistics_service=statistics_service,
        planning_service=planning_service,
        transfer_service=transfer_service,
        simulation_service=simulation_service,
        identity_settings=settings,
        identity_service=identity_service,
        media_store=media_store,
        media_service=media_service,
        backup_service=backup_service,
        auth_mode=mode,
        cors_origins=origins,
        local_api_token=token,
    )
