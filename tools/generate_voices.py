#!/usr/bin/env python3
"""Turns the game's dialogue into voice clips with Microsoft Edge's free neural voices.

    pip install edge-tts
    python tools/generate_voices.py --dry-run          # check the scripts, no network
    python tools/generate_voices.py --chapter ch3      # one part of the story
    python tools/generate_voices.py                    # everything that has no clip yet

Writes assets/audio/voices/<line_id>.mp3 and lists every clip in data/audio.json, which is what the game reads.
Never loaded by the game itself.
"""
import argparse
import asyncio
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOICES = ROOT / "assets" / "audio" / "voices"
INDEX = ROOT / "data" / "audio.json"
CHAPTERS = ("ambient", "ch1", "ch2", "ch3")
AT_ONCE = 4  # Requests in flight.
TRIES = 4

# speaker: (voice, rate, pitch)
CAST = {
    "mathew": ("en-US-AndrewNeural", "+0%", "+0Hz"),
    "ellie": ("en-US-AvaNeural", "+0%", "+0Hz"),
    "ray": ("en-US-BrianNeural", "+0%", "-6Hz"),
    "dex": ("en-US-ChristopherNeural", "+8%", "+0Hz"),
    "rookie": ("en-US-EricNeural", "+5%", "+0Hz"),
    "lou": ("en-US-RogerNeural", "+0%", "-4Hz"),
    "viktor": ("en-US-SteffanNeural", "+0%", "-4Hz"),
    "halvorsen": ("en-GB-RyanNeural", "+0%", "+0Hz"),
    "hale": ("en-US-DavisNeural", "+0%", "-5Hz"),
    "dispatch": ("en-US-JennyNeural", "+6%", "+0Hz"),
    "clerk": ("en-US-MichelleNeural", "+4%", "+0Hz"),
    "guard": ("en-US-ChristopherNeural", "+4%", "-8Hz"),
    "officer": ("en-US-RogerNeural", "+8%", "+4Hz"),
    "driver": ("en-US-AriaNeural", "+8%", "+0Hz"),
}
# Used in this order when Edge does not offer a voice for free. Rate and pitch stay the same.
STAND_INS = {"en-US-DavisNeural": ("en-US-GuyNeural",), "en-GB-RyanNeural": ("en-GB-ThomasNeural", "en-GB-OliverNeural")}
LAST_RESORT = "en-US-GuyNeural"


def read_lines(chapters):
    """Returns ([(chapter, line)], [problem])."""
    lines, problems, seen = [], [], {}
    for chapter in CHAPTERS:  # Always all of them, so ids are unique across the whole game.
        path = ROOT / "data" / f"dialogue_{chapter}.json"
        try:
            rows = json.loads(path.read_text(encoding="utf-8"))["lines"]
        except (OSError, ValueError, KeyError) as error:
            problems.append(f"{path.name}: cannot be read ({error})")
            continue
        for line in rows:
            name, speaker, text = (str(line.get(key, "")).strip() for key in ("id", "speaker", "text"))
            if not name or not text:
                problems.append(f"{path.name}: a line has no id or text: {line}")
            elif name in seen:
                problems.append(f"duplicate id {name} in {seen[name]} and {path.name}")
            elif speaker.lower() not in CAST:
                problems.append(f"{path.name}: {name} has an unmapped speaker: {speaker}")
            seen.setdefault(name, path.name)
            if chapter in chapters:
                lines.append((chapter, {"id": name, "speaker": speaker.lower(), "text": text}))
    return lines, problems


def write_index():
    """Lists exactly the clips that exist, so the game never asks for a missing file."""
    known = [line["id"] for _, line in read_lines(CHAPTERS)[0]]
    clips = {name: f"assets/audio/voices/{name}.mp3" for name in known if is_clip(VOICES / f"{name}.mp3")}
    INDEX.write_text(json.dumps(clips, indent=2) + "\n", encoding="utf-8")
    return len(clips)


def is_clip(path):
    return path.is_file() and path.stat().st_size > 0


async def pick_voices(edge_tts):
    """speaker -> (voice, rate, pitch), with stand-ins for voices that are not on offer."""
    offered = {voice["ShortName"] for voice in await edge_tts.list_voices()}
    cast = {}
    for speaker, (voice, rate, pitch) in CAST.items():
        choice = next((v for v in (voice, *STAND_INS.get(voice, ()), LAST_RESORT) if v in offered), None)
        if choice is None:
            raise RuntimeError("Edge offers none of the voices this script knows")
        if choice != voice:
            print(f"note: {voice} is not on offer, so {speaker} uses {choice}")
        cast[speaker] = (choice, rate, pitch)
    return cast


async def speak(edge_tts, line, voice, gate):
    """Returns an error message, or None."""
    target = VOICES / f"{line['id']}.mp3"
    part = target.with_suffix(".part")
    name, rate, pitch = voice
    async with gate:
        for attempt in range(TRIES):
            try:
                await edge_tts.Communicate(line["text"], name, rate=rate, pitch=pitch).save(str(part))
                if not is_clip(part):
                    raise RuntimeError("empty clip")
                part.replace(target)
                return None
            except Exception as error:  # Anything the service or the network throws is worth another try.
                part.unlink(missing_ok=True)
                if attempt == TRIES - 1:
                    return f"{line['id']}: {error}"
                await asyncio.sleep(2 ** (attempt + 1))


async def generate(lines):
    import edge_tts

    cast = await pick_voices(edge_tts)
    VOICES.mkdir(parents=True, exist_ok=True)
    gate = asyncio.Semaphore(AT_ONCE)
    jobs = [asyncio.create_task(speak(edge_tts, line, cast[line["speaker"]], gate)) for _, line in lines]
    failed = []
    for done, job in enumerate(asyncio.as_completed(jobs), 1):
        error = await job
        if error:
            failed.append(error)
        if done % 25 == 0 or done == len(jobs):
            print(f"{done}/{len(jobs)}")
    return failed


def main():
    parser = argparse.ArgumentParser(description="Generate voice clips for Hit Solara.")
    parser.add_argument("--chapter", choices=(*CHAPTERS, "all"), default="all")
    parser.add_argument("--skip-existing", action=argparse.BooleanOptionalAction, default=True, help="keep clips that are already there (default)")
    parser.add_argument("--dry-run", action="store_true", help="only check the dialogue files, without the network")
    args = parser.parse_args()

    lines, problems = read_lines(CHAPTERS if args.chapter == "all" else (args.chapter,))
    for problem in problems:
        print(f"error: {problem}", file=sys.stderr)
    for title, counts in (("chapter", Counter(c for c, _ in lines)), ("speaker", Counter(line["speaker"] for _, line in lines))):
        print(f"Lines per {title}: " + ", ".join(f"{name} {n}" for name, n in counts.items()))
    print(f"Total: {len(lines)} lines, {sum(len(line['text']) for _, line in lines)} characters")
    if problems:
        return 1
    if args.dry_run:
        print("Dry run: no duplicate ids, no unmapped speakers.")
        return 0

    todo = [(c, line) for c, line in lines if not (args.skip_existing and is_clip(VOICES / f"{line['id']}.mp3"))]
    print(f"To generate: {len(todo)}")
    failed = asyncio.run(generate(todo)) if todo else []
    print(f"data/audio.json lists {write_index()} clips")
    for error in failed:
        print(f"error: {error}", file=sys.stderr)
    return 1 if failed else 0  # What did work is kept. Run it again for the rest.


if __name__ == "__main__":
    sys.exit(main())
