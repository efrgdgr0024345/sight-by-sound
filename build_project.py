"""Build the public project record using only reviewed documentation."""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = "https://github.com/efrgdgr0024345/sight-by-sound"
RAW = "https://raw.githubusercontent.com/efrgdgr0024345/sight-by-sound/main/"


def read(name):
    return (ROOT / name).read_text(encoding="utf-8")


def plain(text):
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return text.replace("**", "").replace("`", "").removeprefix("- ").strip()


def sections(text):
    groups = []
    for line in text.splitlines():
        if line.startswith(("## ", "### ")):
            groups.append({"heading": line.split(" ", 1)[1], "items": []})
        elif line.strip() and groups:
            if line.startswith("|"):
                # Retain the observation alongside its scene and expected behaviour.
                cells = [plain(c) for c in line.strip("|").split("|")]
                if len(cells) != 3:
                    raise ValueError("Expected a three-column observation table")
                if cells[0] not in ("Recorded scene", "---"):
                    groups[-1]["items"].append(" · ".join(cells))
            else:
                groups[-1]["items"].append(plain(line))
    return groups


def lessons_for_record(text):
    parts = re.split(r"(?=^## )", text, flags=re.M)
    return "".join(part for part in parts if not part.startswith("## Reproduce the test"))


def build():
    rules = read("PROJECT_RULES.md")
    title, testing, goal, _ = rules.split("\n\n", 3)
    lessons = lessons_for_record(read("LESSONS_LEARNED.md"))
    guide = read("README.md").split("## Optional PHP installer")[0]
    return {
        "schema_version": 1,
        "name": "Sight by Sound",
        "status": "Experimental prototype for supervised seated tests. Warnings can arrive late or be missed. Never rely on it for navigation.",
        "goals": plain(goal),
        "overview": "A phone camera tracks image growth. Stereo audio taps through Shokz OpenMove S661 headphones indicate left, ahead or right. The app cannot verify physical vibration. Live video automatically starts 300 Hz warnings and a local point map. The viewer follows the feed in the same browser. Matching areas can be revisited. A separate room map combines anchored metric surveys on supported phones.",
        "testing_rule": plain(testing),
        "rules_version": title.split("·")[-1].strip(),
        "rules": sections(rules),
        "lessons_learned": sections(lessons),
        "implementation": sections(guide),
        "links": {
            "Live prototype": "https://easyai.com.au/sightBYsound/index.html",
            "GitHub repository": REPO,
            "Read first": REPO + "/blob/main/READ_FIRST.md",
            "Island index": RAW + "islands.json",
            "Shared interface rules": REPO + "/blob/main/docs/INTERFACES.md",
            "World map contract": REPO + "/blob/main/docs/WORLD_MAP.md",
            "Laptop mapping contracts": REPO + "/blob/main/docs/RECONSTRUCTION.md",
            "Point map and handheld scans": REPO + "/blob/main/docs/POINTS.md",
            "iPhone measurement experiment": REPO + "/blob/main/ios/README.md",
            "Room integration": REPO + "/blob/main/docs/ROOMS.md",
            "Project rules": REPO + "/blob/main/PROJECT_RULES.md",
            "Lessons and replay instructions": REPO + "/blob/main/LESSONS_LEARNED.md",
            "Review script": REPO + "/blob/main/review_session.py",
            "Video test script": REPO + "/blob/main/test_video.py",
            "Project JSON": RAW + "project.json",
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    output = json.dumps(build(), indent=2, ensure_ascii=False) + "\n"
    if parser.parse_args().check:
        if read("project.json") != output:
            raise SystemExit("Refresh project.json with python3 build_project.py")
    else:
        (ROOT / "project.json").write_text(output, encoding="utf-8")
