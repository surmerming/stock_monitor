"""Aggregate the TDX daily package format documented in a-stock-data SKILL.md §1.3."""
import io
import json
import re
import struct
import sys
import urllib.error
import urllib.request
import zipfile
from datetime import date
from math import isfinite


def aggregate_package(content, day):
    ymd = day.replace("-", "")
    scopes = {
        key: dict(advancers=0, decliners=0, unchanged=0, noTrade=0,
                  unclassified=0, turnover=0, volume=0)
        for key in ("sh", "sz", "bj", "etf")
    }
    markets = {"sh": 10000, "sz": 3000, "bj": 50}
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        for market, minimum in markets.items():
            stem = market + ymd[2:]
            if market == "bj" and ymd < "20220506" and stem + ".cod" not in archive.namelist():
                continue
            codes = archive.read(stem + ".cod")
            bars = archive.read(stem + ".md1")
            if len(codes) % 150 or len(bars) % 512 or len(codes) // 150 != len(bars) // 512:
                raise ValueError(f"{market}: inconsistent record lengths")
            count = len(codes) // 150
            seen_codes, seen_seqs = set(), set()
            priced = 0
            for i in range(count):
                code = codes[i * 150:i * 150 + 6].decode("ascii")
                seq = struct.unpack_from("<H", codes, i * 150 + 32)[0]
                if not re.fullmatch(r"[0-9]{6}", code) or code in seen_codes or seq in seen_seqs or seq >= count:
                    raise ValueError(f"{market}: invalid or duplicate record")
                seen_codes.add(code)
                seen_seqs.add(seq)
                offset = seq * 512
                previous = struct.unpack_from("<d", bars, offset + 4)[0]
                close = struct.unpack_from("<d", bars, offset + 36)[0]
                volume = struct.unpack_from("<Q", bars, offset + 56)[0]
                amount = struct.unpack_from("<d", bars, offset + 72)[0]
                if not all(isfinite(n) and n >= 0 for n in (previous, close, amount)):
                    raise ValueError(f"{market}{code}: invalid price or amount")
                priced += close > 0
                etf = market == "sh" and code.startswith(("51", "56", "58")) or market == "sz" and code.startswith("159")
                stock = (
                    market == "sh" and code.startswith(("600", "601", "603", "605", "688", "689"))
                    or market == "sz" and code.startswith(("000", "001", "002", "003", "300", "301"))
                    or market == "bj" and code.startswith(("43", "83", "87", "88", "92"))
                )
                # Unpriced entries can include stale/unlisted codes. Count only entries with a reference price or a trade.
                if not (etf or stock) or not (previous or close or volume or amount):
                    continue
                row = scopes["etf" if etf else market]
                row["turnover"] += round(amount, 2)
                row["volume"] += volume
                if not volume and not amount:
                    row["noTrade"] += 1
                elif not previous or not close:
                    row["unclassified"] += 1
                else:
                    change = round(close, 4) - round(previous, 4)
                    row["advancers" if change > 0 else "decliners" if change < 0 else "unchanged"] += 1
            if priced < minimum:
                raise ValueError(f"{market}: too few priced records ({priced})")
    for row in scopes.values():
        row["turnover"] = round(row["turnover"], 2)
    return scopes


def main(day):
    if date.fromisoformat(day).isoformat() != day:
        raise ValueError("expected YYYY-MM-DD")
    url = f"https://www.tdx.com.cn/products/data/data/g4day/{day.replace('-', '')}.zip"
    try:
        with urllib.request.urlopen(url, timeout=20) as response:
            data = response.read(16 * 1024 * 1024 + 1)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            print("null")
            return
        raise
    if len(data) > 16 * 1024 * 1024:
        raise ValueError("unexpected archive size")
    print(json.dumps(aggregate_package(data, day)))


if __name__ == "__main__":
    main(sys.argv[1])
