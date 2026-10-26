"""Short-lived picture checks for the sign-in form.

The picture is a simple sum. The answer stays on the server, each picture works
once, and only large digits are drawn so the sum can be read at a glance.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
import zlib

TTL_SECONDS = 180
_challenges: dict[str, tuple[str, float]] = {}
_GLYPHS = {
    "0": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "1": ("00100", "01100", "00100", "00100", "00100", "00100", "01110"),
    "2": ("01110", "10001", "00001", "00010", "00100", "01000", "11111"),
    "3": ("01110", "10001", "00001", "00110", "00001", "10001", "01110"),
    "4": ("00100", "01100", "10100", "10100", "11111", "00100", "00100"),
    "5": ("11111", "10000", "11110", "00001", "00001", "10001", "01110"),
    "6": ("01110", "10000", "11110", "10001", "10001", "10001", "01110"),
    "7": ("11111", "00001", "00010", "00100", "01000", "01000", "01000"),
    "8": ("01110", "10001", "10001", "01110", "10001", "10001", "01110"),
    "9": ("01110", "10001", "10001", "01111", "00001", "00001", "01110"),
    "+": ("00000", "00100", "00100", "11111", "00100", "00100", "00000"),
    " ": ("000", "000", "000", "000", "000", "000", "000"),
}


def _purge(now: float) -> None:
    expired = [key for key, (_digest, exp) in _challenges.items() if exp <= now]
    for key in expired:
        _challenges.pop(key, None)


def issue() -> tuple[str, str, str]:
    now = time.time()
    _purge(now)
    left = secrets.randbelow(8) + 2
    right = secrets.randbelow(8) + 2
    answer = str(left + right)
    challenge_id = secrets.token_urlsafe(18)
    _challenges[challenge_id] = (hashlib.sha256(answer.encode()).hexdigest(), now + TTL_SECONDS)
    return challenge_id, answer, _png(f"{left} + {right}")


def verify(challenge_id: str, guess: str) -> bool:
    now = time.time()
    _purge(now)
    stored = _challenges.pop(str(challenge_id or ""), None)
    if stored is None:
        return False
    digest, expires = stored
    if expires <= now:
        return False
    attempt = "".join(char for char in guess if char.isdigit())
    if not attempt:
        return False
    return hmac.compare_digest(digest, hashlib.sha256(attempt.encode()).hexdigest())


def _png(text: str) -> str:
    scale, gap, pad = 6, 14, 18
    glyphs = [_GLYPHS[char] for char in text]
    width = pad * 2 + sum(len(glyph[0]) * scale for glyph in glyphs) + gap * (len(glyphs) - 1)
    height = pad * 2 + 7 * scale
    background = (255, 255, 255)
    ink = (11, 61, 145)
    pixels = [[background for _ in range(width)] for _ in range(height)]
    cursor = pad
    for glyph in glyphs:
        for row_index, row in enumerate(glyph):
            for col_index, bit in enumerate(row):
                if bit != "1":
                    continue
                for y_offset in range(scale):
                    for x_offset in range(scale):
                        pixels[pad + row_index * scale + y_offset][cursor + col_index * scale + x_offset] = ink
        cursor += len(glyph[0]) * scale + gap
    raw = b"".join(b"\x00" + bytes(channel for pixel in row for channel in pixel) for row in pixels)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    return base64.b64encode(png).decode("ascii")
