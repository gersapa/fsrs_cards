"""FastAPI application factory.

Kept separate from ``main`` so the desktop sidecar can build an application after
running migrations without the module-level app construction in ``main``.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import Response

from fsrs_cards_api.composition import AppContext, create_app_context
from fsrs_cards_api.logging_config import configure_logging
from fsrs_cards_api.modules.assistant.api import router as assistant_router
from fsrs_cards_api.modules.assistant.tokens_api import router as tokens_router
from fsrs_cards_api.modules.bridge.api import router as bridge_router
from fsrs_cards_api.modules.content.api import router as content_router
from fsrs_cards_api.modules.documents.api import (
    folders_router as document_folders_router,
)
from fsrs_cards_api.modules.documents.api import router as documents_router
from fsrs_cards_api.modules.health.api import router as health_router
from fsrs_cards_api.modules.identity.api import router as identity_router
from fsrs_cards_api.modules.import_export.api import router as transfer_router
from fsrs_cards_api.modules.maintenance.api import router as maintenance_router
from fsrs_cards_api.modules.media.api import router as media_router
from fsrs_cards_api.modules.profiles.api import router as profiles_router
from fsrs_cards_api.modules.pronunciation.api import router as pronunciation_router
from fsrs_cards_api.modules.recycle_bin.api import router as recycle_bin_router
from fsrs_cards_api.modules.retrieval.api import router as retrieval_router
from fsrs_cards_api.modules.reviews.api import router as reviews_router
from fsrs_cards_api.modules.revision_simulator.api import (
    router as revision_simulator_router,
)
from fsrs_cards_api.modules.sessions.api import router as sessions_router
from fsrs_cards_api.modules.simulation.api import router as simulation_router
from fsrs_cards_api.modules.statistics.api import router as statistics_router
from fsrs_cards_api.shared.errors import envelope, install_error_handlers


def _loopback_host(host: str) -> bool:
    return host in {"127.0.0.1", "localhost", "::1"}


def _loopback_origin(origin: str) -> bool:
    try:
        return _loopback_host(urlsplit(origin).hostname or "")
    except ValueError:
        return False


def create_app(context: AppContext | None = None) -> FastAPI:
    configure_logging()
    app_context = context or create_app_context()
    application = FastAPI(title="FSRS Cards API", version="0.1.0")
    application.state.context = app_context
    if app_context.cors_origins:
        application.add_middleware(
            CORSMiddleware,
            allow_origins=list(app_context.cors_origins),
            allow_methods=["*"],
            allow_headers=["*"],
        )
    if app_context.auth_mode == "local" and not app_context.local_api_token:
        application.add_middleware(
            TrustedHostMiddleware,
            allowed_hosts=[
                "127.0.0.1",
                "localhost",
                "::1",
                "[::1]",
                "testserver",
            ],
        )

        @application.middleware("http")
        async def local_origin_guard(
            request: Request,
            call_next: Callable[[Request], Awaitable[Response]],
        ) -> Response:
            origin = request.headers.get("origin")
            if origin and not (
                _loopback_origin(origin)
                or origin in app_context.cors_origins
            ):
                return JSONResponse(
                    status_code=403,
                    content=envelope(
                        "forbidden_origin",
                        "Cross-origin local requests are not allowed.",
                    ),
                )
            return await call_next(request)
    application.include_router(health_router)
    application.include_router(identity_router)
    if app_context.auth_mode == "local":
        application.include_router(profiles_router)
    application.include_router(maintenance_router)
    application.include_router(content_router)
    application.include_router(documents_router)
    application.include_router(document_folders_router)
    application.include_router(recycle_bin_router)
    application.include_router(media_router)
    application.include_router(assistant_router)
    application.include_router(tokens_router)
    application.include_router(bridge_router)
    application.include_router(retrieval_router)
    application.include_router(pronunciation_router)
    application.include_router(sessions_router)
    application.include_router(reviews_router)
    application.include_router(statistics_router)
    application.include_router(simulation_router)
    application.include_router(revision_simulator_router)
    application.include_router(transfer_router)
    install_error_handlers(application)
    return application
