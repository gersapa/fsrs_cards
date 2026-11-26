"""Write the committed OpenAPI snapshot used to generate the TypeScript client."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps" / "api" / "src"))

from fsrs_cards_api.composition import create_app_context  # noqa: E402
from fsrs_cards_api.app_factory import create_app  # noqa: E402


def main() -> None:
    context = create_app_context(
        database_url="sqlite+pysqlite:///:memory:",
        environment="test",
    )
    try:
        schema = create_app(context).openapi()
    finally:
        context.dispose()
    output = ROOT / "docs" / "contracts" / "openapi.v1.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(schema, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(output)


if __name__ == "__main__":
    main()
