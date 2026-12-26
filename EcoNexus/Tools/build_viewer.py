"""Package a portable WebGL version of the C++ terrain into a single HTML file."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import urllib.request

TOOLS = Path(__file__).resolve().parent
DATA = TOOLS.parent / "Content" / "MapData"
THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js"
THREE_SHA256 = "170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa"


def export_mesh(compiler):
    with tempfile.TemporaryDirectory() as temp:
        program = Path(temp) / "export_surface.exe"
        subprocess.run([compiler, "-std=c++17", "-O2", "-static",
                        "export_surface.cpp", "-o", program], cwd=TOOLS, check=True)
        raw = subprocess.check_output([program, "terrain.csv"], cwd=DATA)
    return json.loads(raw)


def validate_mesh(mesh, cells):
    corners = {}
    if len(mesh) != 1024 or len(cells) != len(mesh):
        raise ValueError("Expected 32 by 32 cells")
    for points, cell in zip(mesh, cells):
        center = [(cell["i"] - 58) * 20 + 10, (cell["j"] - 42) * 20 + 10, cell["elevation_m"]]
        if points[:3] != center or len(points) != 15:
            raise ValueError(f"Cell center mismatch at {center}")
        for k in range(3, 15, 3):
            x, y, z = points[k:k + 3]
            if corners.setdefault((x, y), z) != z:
                raise ValueError(f"Gap at {x}, {y}")
    if len(corners) != 33 * 33:
        raise ValueError("Missing grid corners")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--cxx", default="g++", help="Path to g++")
    parser.add_argument("--three", type=Path, help="Existing Three.js 0.160.0 minified library")
    args = parser.parse_args()
    mesh = export_mesh(args.cxx)
    cells = json.loads((DATA / "terrain.json").read_text(encoding="utf-8"))
    validate_mesh(mesh, cells)
    if args.three:
        library = args.three.read_bytes()
    else:
        with urllib.request.urlopen(THREE_URL, timeout=30) as response:
            library = response.read()
    if hashlib.sha256(library).hexdigest() != THREE_SHA256:
        raise ValueError("Three.js checksum mismatch")
    html = (TOOLS / "viewer.html").read_text(encoding="utf-8-sig")
    html = html.replace("/*STORM_CSS*/", (TOOLS / "storm.css").read_text(encoding="utf-8"))
    html = html.replace("/*DESIGN_CSS*/", (TOOLS / "design.css").read_text(encoding="utf-8-sig"))
    html = html.replace("/*CLIMATE_CSS*/", (TOOLS / "climate.css").read_text(encoding="utf-8-sig"))
    html = html.replace("<!--CLIMATE_HTML-->", (TOOLS / "climate.html").read_text(encoding="utf-8-sig"))
    for key, name in [("/*LAB_CSS*/","lab.css"), ("<!--LAB_HTML-->","lab.html"), ("<!--WEATHER_HTML-->","weather.html"),
                      ("/*AIR_CSS*/","air.css"), ("<!--AIR_HTML-->","air.html"), ("/*REGION_CSS*/","region.css"), ("/*METRO_CSS*/","metro.css"), ("<!--REGION_HTML-->","region.html")]:
        html = html.replace(key, (TOOLS / name).read_text(encoding="utf-8-sig"))
    for key, data in (("CELLS", cells), ("MESH", mesh)):
        payload = json.dumps(data, separators=(",", ":"), allow_nan=False)
        html = html.replace("/*" + key + "*/", payload.replace("<", r"\u003c"))
    modules = ["metro", "atlas", "coast", "marine", "encounter", "megalodon", "buildings", "trees", "roads", "city", "traffic", "people", "wind", "hydro", "rain", "pipeView", "stormReport", "storm", "region", "design", "climate", "environment", "lighting", "weather", "air", "planner", "lab", "scene"]
    source = "\n".join((TOOLS / f"{name}.js").read_text(encoding="utf-8-sig")
                       for name in modules)
    marine = DATA.parent / "Marine"
    for marker, asset in [("/*MEGA_GEOMETRY*/", "megalodon.bin"), ("/*MEGA_SKIN*/", "megalodon.jpg")]:
        source = source.replace(marker, base64.b64encode((marine / asset).read_bytes()).decode("ascii"))
    region = (DATA / "region.json").read_text(encoding="utf-8")
    properties, tags, heights = json.loads(region)
    assert len(tags) == len(heights) == 128*128
    for c in cells:
        k = c["i"] + c["j"]*128
        assert heights[k] == round(c["elevation_m"] * 10000)
        assert properties[ord(tags[k])-65][0] == c["land_type"]
    html = html.replace("/*VIEWER*/", source.replace("/*REGION*/", region))
    html = html.replace("/*THREE*/", library.decode("utf-8"))
    args.output.write_text(html, encoding="utf-8")
    print("Verified 1024 cell centres and 1089 shared corner heights.", args.output)


if __name__ == "__main__":
    main()
