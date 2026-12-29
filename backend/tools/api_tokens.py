"""Create, list and revoke karaoke request tokens.

    python -m backend.tools.api_tokens create --name tesla
    python -m backend.tools.api_tokens list
    python -m backend.tools.api_tokens revoke tok_…

The raw token is printed once. Store it where the caller can read it; the server keeps
only a hash.
"""

from __future__ import annotations

import argparse
import json
import sys

from backend import api_tokens


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="cmd", required=True)
    create = sub.add_parser("create", help="Make a token and print it once")
    create.add_argument("--name", required=True, help="Who the token is for")
    sub.add_parser("list", help="List tokens without their secrets")
    revoke = sub.add_parser("revoke", help="Revoke a token by id")
    revoke.add_argument("token_id")
    args = parser.parse_args(argv)

    if args.cmd == "create":
        made = api_tokens.create_token(args.name)
        json.dump(made, sys.stdout, indent=2)
        sys.stdout.write("\n")
        return 0
    if args.cmd == "list":
        json.dump({"tokens": api_tokens.list_tokens()}, sys.stdout, indent=2)
        sys.stdout.write("\n")
        return 0
    if not api_tokens.revoke_token(args.token_id):
        print("No token with that id.", file=sys.stderr)
        return 1
    print("Revoked.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
