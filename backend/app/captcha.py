"""Short-lived picture checks for the sign-in form.

The picture shows a short mix of letters and numbers. The answer stays on the
server, each picture works once, and glyphs are drawn large enough to read.
Ambiguous characters (0/O, 1/I/L) are omitted.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
import zlib

TTL_SECONDS = 180
CAPTCHA_LENGTH = 5
# Skip characters that look alike in a simple bitmap font.
_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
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
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "C": ("01110", "10001", "10000", "10000", "10000", "10001", "01110"),
    "D": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "F": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "G": ("01110", "10001", "10000", "10111", "10001", "10001", "01110"),
    "H": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "J": ("00111", "00001", "00001", "00001", "00001", "10001", "01110"),
    "K": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "M": ("10001", "11011", "10101", "10001", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "Q": ("01110", "10001", "10001", "10001", "10101", "10010", "01101"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "S": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
    "U": ("10001", "10001", "10001", "10001", "10001", "10001", "01110"),
    "V": ("10001", "10001", "10001", "10001", "10001", "01010", "00100"),
    "W": ("10001", "10001", "10001", "10001", "10101", "11011", "10001"),
    "X": ("10001", "10001", "01010", "00100", "01010", "10001", "10001"),
    "Y": ("10001", "10001", "01010", "00100", "00100", "00100", "00100"),
    "Z": ("11111", "00001", "00010", "00100", "01000", "10000", "11111"),
    " ": ("000", "000", "000", "000", "000", "000", "000"),
}


def _purge(now: float) -> None:
    expired = [key for key, (_digest, exp) in _challenges.items() if exp <= now]
    for key in expired:
        _challenges.pop(key, None)


def _normalize(value: str) -> str:
    return "".join(char for char in value.upper() if char.isalnum())


def issue() -> tuple[str, str, str]:
    now = time.time()
    _purge(now)
    answer = "".join(secrets.choice(_ALPHABET) for _ in range(CAPTCHA_LENGTH))
    challenge_id = secrets.token_urlsafe(18)
    _challenges[challenge_id] = (hashlib.sha256(answer.encode()).hexdigest(), now + TTL_SECONDS)
    return challenge_id, answer, _png(answer)


def verify(challenge_id: str, guess: str) -> bool:
    now = time.time()
    _purge(now)
    stored = _challenges.pop(str(challenge_id or ""), None)
    if stored is None:
        return False
    digest, expires = stored
    if expires <= now:
        return False
    attempt = _normalize(guess)
    if len(attempt) != CAPTCHA_LENGTH:
        return False
    return hmac.compare_digest(digest, hashlib.sha256(attempt.encode()).hexdigest())


def _png(text: str) -> str:
    scale, gap, pad = 5, 10, 16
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
