"""Interactive pages and 3D models: one HTML page from the dedicated prompt, and the check of whether a topic needs 3D."""

import json
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Optional

from ..prompts.widgets import HTML_SYSTEM, NEEDS_3D_SYSTEM
from . import llm
from .block_parser import clean_html
from ..utils.logger import get_logger

log = get_logger("ai")

# A rich 3D page is a long answer; the usual 90 s is not enough. The model is the same one as everywhere else
# (litellm_client.MODEL): there is no stronger or fallback model.
HTML_TIMEOUT_MS = 240_000
ATTEMPTS = 2  # the proxy is sometimes busy, or the page comes back unusable: one more try


def _call_end(code: str, open_at: int) -> int:
    """Index just after the ')' that closes the '(' at `open_at`, ignoring brackets inside strings; -1 if unbalanced."""
    depth, quote, i = 0, "", open_at
    while i < len(code):
        ch = code[i]
        if quote:
            if ch == "\\":
                i += 1
            elif ch == quote:
                quote = ""
        elif ch in "'\"`":
            quote = ch
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return -1


def unplaced_parts(code: str) -> list[str]:
    """3D parts put straight into the scene root with no position: they all pile up at the origin (the feet of a body).

    Only T3.blob and T3.part count (a lathe carries its height in its profile, a limb or tube in its points), and only
    when the parent is the scene root, since a part inside a positioned group is placed by the group."""
    roots = {"S.root", *re.findall(r"(?:const|let|var)\s+(\w+)\s*=\s*S\.root\b", code)}
    missing = []
    for m in re.finditer(r"T3\.(blob|part)\(\s*([\w.]+)\s*,", code):
        if m.group(2) not in roots:
            continue
        end = _call_end(code, m.end() - len(m.group(0)) + len("T3." + m.group(1)))
        if end < 0:
            continue
        call, after = code[m.start():end], code[end:end + 60]
        if re.search(r"\bpos\b", call) or re.match(r"\s*\.\s*position\b", after):
            continue
        name = re.search(r"['\"]([^'\"]{2,40})['\"]", call)
        missing.append(name.group(1) if name else call[:40])
    return missing


_PROBE = Path(__file__).with_name("t3_probe.js")
_HEAD = re.compile(r"skull|cranium|head|brain", re.I)


def misplaced_parts(code: str) -> list[str]:
    """Where a head-like part really ends up. The page's 3D code is run against a recording stand-in (t3_probe.js, needs
    Node; with no Node, or on any trouble, nothing is reported) and a skull, cranium, head or brain in the lower part of
    a model made of many parts is reported, since heads belong at the top."""
    node = shutil.which("node")
    if not node or not _PROBE.exists():
        return []
    try:
        out = subprocess.run([node, str(_PROBE)], input=code, capture_output=True, text=True, timeout=5, check=False).stdout
        seen = json.loads(out.strip().splitlines()[-1])
    except Exception:  # noqa: BLE001 - a check that cannot run is no reason to refuse a page
        return []
    named, low, high = seen.get("named") or [], seen.get("minY", 0), seen.get("maxY", 0)
    if seen.get("error") or len(named) < 8 or high - low <= 0:
        return []
    cutoff = low + 0.4 * (high - low)
    return [f"{p['name']} (y={p['y']:.2f}, the model runs from y={low:.2f} to y={high:.2f})" for p in named if _HEAD.search(p["name"]) and p["y"] < cutoff]


def placement_problems(code: str) -> list[str]:
    """Everything wrong with where the parts of a 3D page sit; empty for a page without the 3D kit."""
    if "T3." not in code:
        return []
    return [f"{n} has no pos" for n in unplaced_parts(code)] + [f"{m}: heads go at the top" for m in misplaced_parts(code)]


async def make_widget(prompt: str, current: str = "", three_d: bool = False) -> Optional[str]:
    """One interactive widget from the dedicated HTML prompt (bigger time budget than an inline block). None if unusable."""
    user = f"Teacher's request:\n{prompt.strip()}"
    if three_d:
        user += "\n\nThis must be a real 3D model built with the T3 kit, rich in detail, as described in the 3D rules."
    if current.strip():
        user += f"\n\n--- current code ---\n{current.strip()}\n--- end of current code ---"
    started = time.perf_counter()
    for attempt in range(1, ATTEMPTS + 1):
        try:
            answer = "".join([piece async for piece in llm.text_stream(HTML_SYSTEM, user, timeout_ms=HTML_TIMEOUT_MS)])
        except Exception:  # noqa: BLE001
            log.warning("widget attempt %d/%d failed", attempt, ATTEMPTS, exc_info=True)
            continue
        code = clean_html(answer)
        if code and attempt < ATTEMPTS and (problems := placement_problems(code)):
            # Parts with no position sit at the origin (a skull at the feet), or a head was put low. Ask again, saying what.
            log.warning("3D attempt %d/%d has %d misplaced parts, trying again", attempt, ATTEMPTS, len(problems))
            user += ("\n\nYour last answer put parts in the wrong place: " + "; ".join(problems[:6])
                     + ". Give every T3.blob and T3.part a pos [x, y, z] and put the head at the top of the body (+y is up).")
            continue
        if code:
            log.info("widget built (attempt %d): %d chars in %d ms", attempt, len(code), int((time.perf_counter() - started) * 1000))
            return code
        log.warning("widget attempt %d/%d gave an unusable page (%d chars)", attempt, ATTEMPTS, len(answer))
    return None


async def needs_3d(title: str, description: str) -> bool:
    """Whether the topic itself calls for a 3D model (the model's cheap, quick judgement on the topic)."""
    try:
        answer = "".join([p async for p in llm.text_stream(NEEDS_3D_SYSTEM, f"Topic: {title}\nDetails: {description}")])
    except Exception:  # noqa: BLE001 - no 3D is the safe answer
        log.warning("3D check failed", exc_info=True)
        return False
    return answer.strip().upper().startswith("YES")
