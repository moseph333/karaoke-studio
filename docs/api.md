# Karaoke request API

Ask Karaoke Studio for a song in plain language. The studio resolves the song, runs the
same pipeline as the web app, and can wake the caller when it is done. Callers stay thin:
a Grok Bot, a Tesla voice request that reaches a bot, or a laptop hotkey that transcribes
speech and POSTs the text.

Interactive schema: [`/api/docs`](http://localhost:8000/api/docs). Raw OpenAPI:
`/api/openapi.json`.

There is no MCP server. The HTTP API is the stable surface: OpenAPI, curl, and a signed
callback. An MCP process would be a second protocol to keep in step with these routes,
with its own auth and process, and the callers named above already speak HTTP.

## Set a token on the server

Tokens are separate from the studio passphrase. The server stores only a hash.

From the checkout, with the same `KARAOKE_DATA_DIR` the server uses:

```bash
python -m backend.tools.api_tokens create --name tesla
```

The answer includes `token` (`ks_…`) and `callback_secret`. Copy both once; they are not
shown again. With `ADMIN_PASSWORD` set, the owner can also `POST /api/admin/api-tokens`
after unlocking Server settings.

List or revoke:

```bash
python -m backend.tools.api_tokens list
python -m backend.tools.api_tokens revoke tok_…
```

Send the token as `Authorization: Bearer ks_…` or `X-Api-Token: ks_…`. It opens only
`/api/karaoke-requests`, the finished song, its status, `.lrc` / `.ass` exports, and
`/static/output/` files. It cannot edit the library or start `/api/process`.

Optional: `REQUEST_CALLBACK_URL` in `.env` is the default callback when a request sends
none.

## Ask for a song

```bash
curl -sS -X POST "$STUDIO/api/karaoke-requests" \
  -H "Authorization: Bearer $KARAOKE_REQUEST_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: brightside-down-2" \
  -d '{"text":"Mr. Brightside by the Killers, down a whole step"}'
```

Structured fields, all optional beside `text`: `title`, `artist`, `source_url`, `lyrics`,
`semitones` (or `key_shift`, −12 to 12), `duet`, `separation_quality`, `callback_url`,
`on_ambiguous` (`pick` or `ask`), `make_video` (default true: render a 16:9 MP4 when the
song is ready).

The studio changes key without changing tempo. `tempo` other than `1` is refused.

`202` with a request:

```json
{
  "id": "req_…",
  "status": "queued",
  "progress": 0,
  "resolved": {
    "title": "Mr. Brightside",
    "artist": "The Killers",
    "source_url": "https://www.deezer.com/track/…",
    "metadata_url": "https://www.deezer.com/track/…",
    "audio_url": "https://www.youtube.com/watch?v=…",
    "confidence": 0.91,
    "reason": "Picked Mr. Brightside by The Killers.",
    "picked": true
  },
  "links": { "app": "/?project=…", "mp4": null, "lrc": "/api/project/…/export/lrc", "ass": "/api/project/…/export/ass" }
}
```

`metadata_url` (also sent as `source_url`) is the catalog listing used to identify the song.
`audio_url` is the recording the studio downloads, usually a YouTube upload matched to that
listing. `audio_url` is filled in once the download has matched; until then it is null.

States: `resolving`, `needs_choice`, `queued`, `making`, `ready`, `failed`. With
`make_video` true (the default), `making` includes rendering the MP4, and `ready` means
`links.mp4` is set. After a restart the studio picks unfinished requests up again: a
ready song with no video queues the missing render, and a request never stays `making`
once the song is ready.

When `on_ambiguous` is `ask` and two songs are close, `status` is `needs_choice` and
`candidates` lists them. Pick one:

```bash
curl -sS -X POST "$STUDIO/api/karaoke-requests/$ID/choice" \
  -H "Authorization: Bearer $KARAOKE_REQUEST_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"index":0}'
```

## Poll

```bash
curl -sS "$STUDIO/api/karaoke-requests/$ID" \
  -H "Authorization: Bearer $KARAOKE_REQUEST_TOKEN"
```

When `status` is `ready`, open `links.app` in the studio, or download with the same token:

```bash
curl -sS -OJ "$STUDIO${LRC_PATH}" -H "Authorization: Bearer $KARAOKE_REQUEST_TOKEN"
curl -sS -OJ "$STUDIO${ASS_PATH}" -H "Authorization: Bearer $KARAOKE_REQUEST_TOKEN"
curl -sS -OJ "$STUDIO${MP4_PATH}" -H "Authorization: Bearer $KARAOKE_REQUEST_TOKEN"
```

`links.mp4` is set once the video exists. Failures put a sentence in `error`.

The same `Idempotency-Key` returns the first request. A song already in the library with
the same key is reused (`reused: true`) instead of made again. New songs wait in the
normal job queue (`MAX_CONCURRENT_JOBS`). Creates are limited to 20 per token per 10
minutes; polls to 120 per minute.

## Callback

When the request becomes `ready` or `failed`, the studio POSTs the same JSON as the poll
to `callback_url` (or `REQUEST_CALLBACK_URL`). Headers:

- `X-Karaoke-Timestamp`: Unix seconds
- `X-Karaoke-Signature`: `v1=` plus hex HMAC-SHA256 of `{timestamp}.{body}` keyed with
  the token's `callback_secret`
- `X-Karaoke-Request-Id`: the request id

Reject a callback whose timestamp is more than five minutes old, or whose signature does
not match. Failed deliveries retry with backoff (2, 8, 32, 128 seconds).

```python
import hmac, hashlib

def valid(secret: str, timestamp: str, body: bytes, signature: str) -> bool:
    expected = "v1=" + hmac.new(
        secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature)
```

## Hotkey on a Linux laptop

Record speech, transcribe locally with Whisper, POST `text`. The studio does the rest.

```bash
# example: a short recording, then Whisper, then the API
arecord -d 5 -f cd /tmp/request.wav
whisper /tmp/request.wav --model base --output_format txt --output_dir /tmp
TEXT=$(cat /tmp/request.txt)
curl -sS -X POST "$STUDIO/api/karaoke-requests" \
  -H "Authorization: Bearer $KARAOKE_REQUEST_TOKEN" \
  -H "Content-Type: application/json" \
  -d "$(jq -n --arg text "$TEXT" '{text:$text}')"
```
