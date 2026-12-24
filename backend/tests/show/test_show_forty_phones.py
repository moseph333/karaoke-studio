"""A scripted night of forty phones behind one address: the limits are sized for that room."""

from fastapi.testclient import TestClient

from backend.main import app
from backend.services import show_search

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}


def test_forty_phones_behind_one_address_can_sign_up_and_search(client, monkeypatch):
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    assert saved.status_code == 200, saved.text
    code = saved.json()["signup"]["code"]

    monkeypatch.setattr(
        show_search,
        "find",
        lambda *_a, **_k: [
            {
                "id": "dQw4w9WgXcQ",
                "title": "Dancing Queen Karaoke",
                "artist": "KaraFun",
                "duration": 231,
                "thumbnail": "",
                "stage": "embed",
            }
        ],
    )

    refused = []
    for i in range(40):
        phone = TestClient(app, client=("203.0.113.40", 40000 + i))
        phone.headers["X-Join-Code"] = code
        device = f"phone-{i:04d}"
        if phone.get(f"/api/show/line?device={device}").status_code != 200:
            refused.append(("line", i))
        if (
            phone.post(
                "/api/show/search", json={"query": "dancing queen", "device": device}
            ).status_code
            != 200
        ):
            refused.append(("search", i))
        if (
            phone.post(
                "/api/show/signups",
                json={
                    "singer": f"Guest {i}",
                    "device": device,
                    "source": VIDEO,
                    "request": f"req-{i:04d}",
                },
            ).status_code
            != 200
        ):
            refused.append(("signup", i))

    assert refused == []
