"""Check that summary.md keeps the verdict and limits, and only uses numbers from results.json.

python check_summary.py runs/<folder>
"""
import json
import re
import sys
from pathlib import Path

NUMBER = re.compile(r"\d+(?:,\d{3})*(?:\.\d+)?")


def numbers_in(value):
    """Every number in the results, including those inside text such as dates."""
    if isinstance(value, dict):
        return {n for v in value.values() for n in numbers_in(v)}
    if isinstance(value, list):
        return {n for v in value for n in numbers_in(v)}
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return {abs(value)}
    return {float(n.replace(",", "")) for n in NUMBER.findall(value)} if isinstance(value, str) else set()


def problems(summary, results):
    plain = " ".join(summary.split())
    found = []
    heading = summary.strip().splitlines()[0].lstrip("# ").strip() if summary.strip() else ""
    if heading != results["main"]["verdict"]:
        found.append(f"The heading must be exactly '{results['main']['verdict']}'.")
    found += [f"This limit is missing or reworded: {limit}" for limit in results["limits"] if " ".join(limit.split()) not in plain]
    known = numbers_in(results)
    for text in dict.fromkeys(NUMBER.findall(summary)):
        value, places = float(text.replace(",", "")), len(text.partition(".")[2])
        # A number counts if it is in the results, rounded the same way, or as a percentage.
        if not any(value in (round(n, places), round(n * 100, places)) for n in known):
            found.append(f"{text} isn't in results.json.")
    return found


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    found = problems((folder / "summary.md").read_text(encoding="utf-8"), json.loads((folder / "results.json").read_text(encoding="utf-8")))
    if found:
        sys.exit("Fix the summary:\n  " + "\n  ".join(found))
    print("The summary keeps the verdict and limits, and every number is in results.json.")
