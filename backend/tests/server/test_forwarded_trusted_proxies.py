"""X-Forwarded-For is believed only from the proxy, once FORWARDED_TRUSTED_PROXIES says
which addresses that is.

The rate limits key on the address the proxy wrote into the header. A client that reaches the
app's port without the proxy writes the header itself, so it could give each wrong passphrase
an address of its own and never be limited. With the setting, such a client is known by the
address it came from; without it, everything is as it was.
"""

import logging

import pytest
from starlette.requests import Request
from starlette.testclient import TestClient

from backend import auth, config
from backend.main import app, get_client_ip

PASSPHRASE = "trusted-proxy-passphrase"
PROXY = "172.18.0.3"
STRANGER = "192.168.1.77"


@pytest.fixture(autouse=True)
def limits(monkeypatch):
    monkeypatch.setattr(config, "APP_PASSWORD", PASSPHRASE)
    monkeypatch.setattr(config, "LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 5)
    monkeypatch.setattr(config, "LOGIN_RATE_LIMIT_WINDOW_SECONDS", 60.0)
    monkeypatch.setattr(config, "FORWARDED_TRUSTED_HOPS", 1)


def _trust(monkeypatch, setting: str) -> None:
    monkeypatch.setattr(config, "FORWARDED_TRUSTED_PROXIES", config.parse_trusted_proxies(setting))


def _request(peer: str | None, forwarded: str | None = None) -> Request:
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    scope = {"type": "http", "headers": headers}
    if peer is not None:
        scope["client"] = (peer, 40000)
    return Request(scope)


def _from(peer: str) -> TestClient:
    return TestClient(app, client=(peer, 40000))


def _wrong_guesses(client: TestClient, count: int = 5) -> list[int]:
    """One wrong passphrase after another, each claiming an address of its own."""
    return [
        client.get(
            "/api/projects",
            headers={"X-App-Password": f"wrong-{i}", "X-Forwarded-For": f"203.0.113.{i + 1}"},
        ).status_code
        for i in range(count)
    ]


# ---------------------------------------------------------------------------
# The setting
# ---------------------------------------------------------------------------


def test_unset_or_empty_is_no_list():
    assert config.parse_trusted_proxies(None) is None
    assert config.parse_trusted_proxies("") is None
    assert config.parse_trusted_proxies(" , ") is None


def test_takes_addresses_and_networks_of_both_families():
    networks = config.parse_trusted_proxies("172.18.0.3, 10.0.0.0/8 ,fd00::/8,::1")

    assert [str(network) for network in networks] == [
        "172.18.0.3/32",
        "10.0.0.0/8",
        "fd00::/8",
        "::1/128",
    ]


def test_a_network_written_with_host_bits_is_taken_as_the_network():
    (network,) = config.parse_trusted_proxies("172.18.0.1/16")

    assert str(network) == "172.18.0.0/16"


def test_an_entry_that_cannot_be_read_is_left_out_and_logged(caplog):
    with caplog.at_level(logging.WARNING, logger="karaoke_backend"):
        networks = config.parse_trusted_proxies("npm.lan, 10.0.0.5")

    assert [str(network) for network in networks] == ["10.0.0.5/32"]
    assert "'npm.lan' is not an address or a network" in caplog.text


def test_a_setting_nobody_can_read_trusts_nobody(monkeypatch):
    # Not "unset": somebody meant to narrow it, so a typo must not open it to everybody
    _trust(monkeypatch, "the-proxy")

    assert config.FORWARDED_TRUSTED_PROXIES == ()
    assert get_client_ip(_request(PROXY, "198.51.100.10")) == PROXY


# ---------------------------------------------------------------------------
# Whose address a request is counted under
# ---------------------------------------------------------------------------


def test_without_the_setting_the_header_is_believed_from_anybody():
    assert config.FORWARDED_TRUSTED_PROXIES is None
    assert get_client_ip(_request(STRANGER, "198.51.100.10")) == "198.51.100.10"


def test_the_proxy_is_believed(monkeypatch):
    _trust(monkeypatch, PROXY)

    assert get_client_ip(_request(PROXY, "198.51.100.10")) == "198.51.100.10"


def test_anybody_else_is_known_by_the_address_they_came_from(monkeypatch):
    _trust(monkeypatch, PROXY)

    assert get_client_ip(_request(STRANGER, "198.51.100.10")) == STRANGER
    assert get_client_ip(_request(STRANGER)) == STRANGER


def test_a_proxy_inside_a_trusted_network_is_believed(monkeypatch):
    _trust(monkeypatch, "172.16.0.0/12")

    assert get_client_ip(_request("172.18.0.3", "198.51.100.10")) == "198.51.100.10"
    assert get_client_ip(_request("172.32.0.1", "198.51.100.10")) == "172.32.0.1"


def test_an_ipv4_proxy_seen_through_a_dual_stack_socket_is_believed(monkeypatch):
    _trust(monkeypatch, PROXY)

    assert get_client_ip(_request(f"::ffff:{PROXY}", "198.51.100.10")) == "198.51.100.10"


def test_an_ipv6_proxy_is_believed(monkeypatch):
    _trust(monkeypatch, "fd00::/8")

    assert get_client_ip(_request("fd00::3", "2001:db8::7")) == "2001:db8::7"
    assert get_client_ip(_request("2001:db8::1", "2001:db8::7")) == "2001:db8::1"


def test_a_peer_that_is_no_address_is_not_believed(monkeypatch):
    # A unix socket, or a test client: there is no address to find in the list
    _trust(monkeypatch, PROXY)

    assert get_client_ip(_request("testclient", "198.51.100.10")) == "testclient"
    assert get_client_ip(_request(None, "198.51.100.10")) == "127.0.0.1"


def test_the_hops_still_pick_the_entry_the_outermost_proxy_wrote(monkeypatch):
    _trust(monkeypatch, PROXY)
    monkeypatch.setattr(config, "FORWARDED_TRUSTED_HOPS", 2)

    forwarded = "6.6.6.6, 198.51.100.10, 172.18.0.2"
    assert get_client_ip(_request(PROXY, forwarded)) == "198.51.100.10"


def test_no_hops_still_ignores_the_header_from_the_proxy(monkeypatch):
    _trust(monkeypatch, PROXY)
    monkeypatch.setattr(config, "FORWARDED_TRUSTED_HOPS", 0)

    assert get_client_ip(_request(PROXY, "198.51.100.10")) == PROXY


# ---------------------------------------------------------------------------
# The rate limit
# ---------------------------------------------------------------------------


def test_a_client_on_the_port_cannot_dodge_the_limit_with_a_header_of_its_own(monkeypatch):
    _trust(monkeypatch, PROXY)
    stranger = _from(STRANGER)

    assert _wrong_guesses(stranger) == [401] * 5

    # Every guess was counted under the address it came from, whatever it claimed
    assert len(auth._login_failures.get(STRANGER, [])) == 5
    assert not any(ip.startswith("203.0.113.") for ip in auth._login_failures)
    limited = stranger.get(
        "/api/projects",
        headers={"X-App-Password": PASSPHRASE, "X-Forwarded-For": "203.0.113.99"},
    )
    assert limited.status_code == 429


def test_the_same_guesses_through_the_proxy_are_counted_per_visitor(monkeypatch):
    _trust(monkeypatch, PROXY)
    proxy = _from(PROXY)

    assert _wrong_guesses(proxy) == [401] * 5

    # Five visitors, one wrong try each: nobody is limited, and the proxy itself is not
    assert PROXY not in auth._login_failures
    assert all(len(auth._login_failures[f"203.0.113.{i + 1}"]) == 1 for i in range(5))
    ok = proxy.get(
        "/api/projects",
        headers={"X-App-Password": PASSPHRASE, "X-Forwarded-For": "203.0.113.1"},
    )
    assert ok.status_code == 200


def test_without_the_setting_the_port_is_as_open_as_it_was():
    # What the setting is for: left unset, a header of the client's own is still believed
    stranger = _from(STRANGER)

    assert _wrong_guesses(stranger) == [401] * 5

    assert STRANGER not in auth._login_failures
    ok = stranger.get(
        "/api/projects",
        headers={"X-App-Password": PASSPHRASE, "X-Forwarded-For": "203.0.113.99"},
    )
    assert ok.status_code == 200
