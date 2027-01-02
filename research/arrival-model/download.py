"""Download the feed files some service days need into the accuracy project's cache. Read-only on Cloudflare.

    python download.py 2026-12-27 2026-12-31     # first and last day
"""
import sys

import common
from common import A

import r2       # the accuracy project's downloader: it can only list and read, and checks every file's checksum


def main(first, last):
    A.AFTER = 5 * 3600          # service days run on to 5 AM the next morning
    r2.download(common.days_between(first, last))


if __name__ == "__main__":
    main(*sys.argv[1:3])
