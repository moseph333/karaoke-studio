"""What a host can check before the doors open."""


def test_ready_says_disk_room_and_the_address(client):
    answer = client.get("/api/show/ready")
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert "disk_free_mb" in body
    assert "disk_ok" in body
    assert "downloads" in body
    assert isinstance(body["address"], str)
