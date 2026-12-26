"""Build the 640 m synthetic terrain and two equal-area green layouts.

Run with Python 3.10+ and the original ECO-NEXUS plan ZIP as the argument.
Original grid indices and land properties are preserved for every layout.
"""

import argparse
import csv
import hashlib
import io
import json
import math
import random
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile


WEST, SOUTH = 58, 42
SIZE = 32
BLOCK = 8
GREEN_COUNT = 160
SEED = 42
DATA_DIR = Path(__file__).resolve().parents[1] / "Content" / "MapData"


def read_crop(archive_path: Path) -> list[dict]:
    with ZipFile(archive_path) as archive:
        source, = [name for name in archive.namelist() if name.endswith("/terrain_cells.csv")]
        metadata_path = source.rsplit("/", 1)[0] + "/terrain_metadata.json"
        metadata = json.loads(archive.read(metadata_path))
        contents = archive.read(source)

    if hashlib.sha256(contents).hexdigest() != metadata["files"]["terrain_cells.csv"]:
        raise ValueError("Terrain CSV and package metadata do not match.")
    if metadata["dx_m"] != 20 or metadata["terrain_csv_j0"] != "south":
        raise ValueError("Expected 20 m cells with j increasing northward.")

    cells = {}
    for row in csv.DictReader(io.StringIO(contents.decode("utf-8-sig"))):
        i, j = int(row["i"]), int(row["j"])
        if not (WEST <= i < WEST + SIZE and SOUTH <= j < SOUTH + SIZE):
            continue
        if (i, j) in cells:
            raise ValueError(f"Duplicate terrain cell at {(i, j)}.")
        values = {
            name: float(row[name])
            for name in ("elevation_m", "impervious_fraction", "manning_n", "ksat_mm_h")
        }
        if not all(math.isfinite(value) for value in values.values()):
            raise ValueError(f"Non-finite parameter at {(i, j)}.")
        cells[i, j] = {
            "i": i,
            "j": j,
            "elevation_m": values["elevation_m"],
            "land_type": row["land_type"],
            "impervious_fraction": values["impervious_fraction"],
            "manning_n": values["manning_n"],
            "ksat_mm_h": values["ksat_mm_h"],
            "residential": int(70 <= i <= 77 and 58 <= j <= 65),
        }
    if len(cells) != SIZE * SIZE:
        raise ValueError("Incomplete terrain crop.")
    return [
        cells[i, j]
        for j in range(SOUTH, SOUTH + SIZE)
        for i in range(WEST, WEST + SIZE)
    ]


def dispersed_layout(candidates: list[tuple[int, int]]) -> set[tuple[int, int]]:
    blocks = defaultdict(list)
    for i, j in candidates:
        block = ((j - SOUTH) // BLOCK, (i - WEST) // BLOCK)
        blocks[block].append((i, j))

    # Allocate whole cells proportionally, then assign the largest remainders.
    counts = {}
    remainders = {}
    for block, points in blocks.items():
        counts[block], remainders[block] = divmod(GREEN_COUNT * len(points), len(candidates))
    ranked = sorted(blocks, key=lambda block: (-remainders[block], block))
    for block in ranked[:GREEN_COUNT - sum(counts.values())]:
        counts[block] += 1

    rng = random.Random(SEED)
    chosen = set()
    for block in sorted(blocks):
        chosen.update(rng.sample(blocks[block], counts[block]))
    return chosen


def add_layouts(cells: list[dict]) -> None:
    candidates = []
    rivers = []
    for cell in cells:
        point = cell["i"], cell["j"]
        if cell["residential"] and cell["land_type"] != "urban":
            raise ValueError(f"Residential area extends beyond urban land at {point}.")
        if cell["land_type"] == "river":
            rivers.append(point)
        if cell["land_type"] == "urban" and not cell["residential"]:
            candidates.append(point)
    if not rivers or len(candidates) < GREEN_COUNT:
        raise ValueError("A river and sufficient eligible urban land are required.")

    def river_priority(point):
        i, j = point
        distance = min(abs(i - x) + abs(j - y) for x, y in rivers)
        return distance, i, j

    corridor = set(sorted(candidates, key=river_priority)[:GREEN_COUNT])
    dispersed = dispersed_layout(candidates)
    if len(corridor) != GREEN_COUNT or len(dispersed) != GREEN_COUNT:
        raise ValueError("Both scenarios must have the requested area.")
    for cell in cells:
        point = cell["i"], cell["j"]
        cell["green_a"] = int(point in corridor)
        cell["green_b"] = int(point in dispersed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Original ECO-NEXUS plan ZIP")
    args = parser.parse_args()
    cells = read_crop(args.archive)
    add_layouts(cells)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with (DATA_DIR / "terrain.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(cells[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(cells)
    with (DATA_DIR / "terrain.json").open("w", encoding="utf-8", newline="\n") as stream:
        json.dump(cells, stream, allow_nan=False, separators=(",", ":"))
        stream.write("\n")
    print(f"Wrote {len(cells)} cells with {GREEN_COUNT} green cells in each layout.")


if __name__ == "__main__":
    main()
