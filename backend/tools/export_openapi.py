"""Writes the API's OpenAPI schema to frontend/src/generated/openapi.json.

The frontend's API types (frontend/src/generated/api.ts) are generated from that file, so the
studio and the server describe a request or a response the same way. Run it after changing a
route or a model in backend/schemas.py, or let the frontend run it with the types::

    python -m backend.tools.export_openapi        # the schema alone
    cd frontend && npm run gen:api                # the schema and the types

backend/tests/meta/test_openapi_snapshot.py fails while the file is out of date. The schema is
built from the app itself, without starting the server. Its version is written as "snapshot":
the served one follows the commit and would change the file on every one.
"""

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SNAPSHOT_PATH = (
    Path(__file__).resolve().parents[2] / "frontend" / "src" / "generated" / "openapi.json"
)


def current_schema() -> dict[str, Any]:
    """The schema GET /api/openapi.json serves, with a fixed version."""
    from backend.main import app

    schema = json.loads(json.dumps(app.openapi()))
    schema["info"]["version"] = "snapshot"
    return schema


def render(schema: dict[str, Any]) -> str:
    return json.dumps(schema, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--out",
        type=Path,
        default=SNAPSHOT_PATH,
        help="Where to write the schema ('-' for standard output)",
    )
    args = parser.parse_args(argv)
    text = render(current_schema())
    if str(args.out) == "-":
        sys.stdout.write(text)
    else:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
