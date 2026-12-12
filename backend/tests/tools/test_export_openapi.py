"""The committed OpenAPI schema the frontend's API types are generated from."""

import json

from backend.tools import export_openapi


def test_the_committed_schema_is_the_apps_schema():
    committed = export_openapi.SNAPSHOT_PATH.read_text(encoding="utf-8")
    current = export_openapi.render(export_openapi.current_schema())
    assert committed == current, (
        "frontend/src/generated/openapi.json is out of date with the API. "
        "Run `cd frontend && npm run gen:api` and commit both generated files."
    )


def test_the_schema_does_not_follow_the_commit():
    schema = export_openapi.current_schema()
    assert schema["info"]["version"] == "snapshot"


def test_it_writes_the_schema_where_asked(tmp_path):
    out = tmp_path / "schema.json"
    assert export_openapi.main(["--out", str(out)]) == 0
    written = json.loads(out.read_text(encoding="utf-8"))
    assert written["openapi"].startswith("3.")
    assert "LyricLineSchema" in written["components"]["schemas"]
