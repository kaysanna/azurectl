"""Export AzureCTL's display names and Kibo Innate picker from verified JP tables and the Azur English patch.

Names are translated exactly as the English patch shows them in game: its JP catalog is rebuilt with the patch's
own tools/build-english-catalog.py and each official JP name is looked up in it. Text the patch leaves in
Japanese stays Japanese. Each species' Innate list and default come from Azurepro's generated
gamesv/src/logic/jp_pet_innates_data.zig, so AzureCTL offers exactly what the server accepts.
"""

import argparse
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import re
import sys


REVISION = 3273853
TABLE_SHA = "4fe29c385dd340027783d00b3e847977347bb5e00e04eabf8ee6c999ed4eced8"
VSTRINGS_SHA = "1e37739c5e8e3f018b88d3e26df91ab27a6907724289ffbd2bcc2f6d984183ad"
TAGS = re.compile(r"<[^<>]+>")
SPECIES = re.compile(r"\.config_id = (\d+), \.default = (\d+), \.listed = &\.\{ ([\d, ]+) \}")


class Captured(Exception):
    pass


def english_catalog(patch):
    """The patch's JP catalog (Japanese -> English), as compiled into english-jp.bin."""
    spec = importlib.util.spec_from_file_location("azur_en_catalog", patch / "tools" / "build-english-catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    captured = {}

    def capture(strings, out):
        captured.update(strings)
        raise Captured()

    module.compile_catalog = capture
    try:
        module.build_jp()
    except Captured:
        pass
    if not captured:
        raise ValueError("The English patch did not build its JP catalog")
    return captured


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--decoder", type=Path, required=True,
                        help="Azurepro server/scripts directory containing native_mmap.py")
    parser.add_argument("--table-data", type=Path, required=True)
    parser.add_argument("--vstrings", type=Path, required=True)
    parser.add_argument("--patch", type=Path, required=True, help="azur-en-patch checkout")
    parser.add_argument("--innates", type=Path, required=True,
                        help="Azurepro server/gamesv/src/logic/jp_pet_innates_data.zig")
    parser.add_argument("--names-output", type=Path, default=root / "names.json")
    parser.add_argument("--innates-output", type=Path, default=root / "innates.json")
    args = parser.parse_args()
    sys.path.insert(0, str(args.decoder.resolve()))
    from native_mmap import Tables

    tables = Tables(args.table_data, args.vstrings)
    if sha256(tables.data).hexdigest() != TABLE_SHA or sha256(tables.vstrings).hexdigest() != VSTRINGS_SHA:
        raise ValueError(f"Expected the official JP {REVISION} MMap export")
    catalog = english_catalog(args.patch.resolve())

    def language(name):
        return {str(row["id"]): row["value"] for row in tables.read(name, "jp")["rows"]}

    def english(text):
        return TAGS.sub("", catalog.get(text, text)).strip()

    names = {"revision": REVISION}
    for kind, table in (("pet_names", "pet"), ("gear_names", "accessory"), ("soul_names", "soulessence"),
                        ("hero_names", "hero")):
        text = language(table)
        rows = {}
        for row in sorted(tables.read(table)["rows"], key=lambda row: row["id"]):
            jp = text.get(str(row["name"]))
            # Unreleased placeholder characters carry no display name.
            rows[str(row["id"])] = english(jp) if jp else f"Hero {row['id']}"
        names[kind] = rows

    dna = {row["id"]: row for row in tables.read("pet_dna")["rows"]}
    dna_names = language("pet_dna")
    descriptions = language("skill_level")
    levels = {row["skillId"]: row for row in tables.read("skill_level")["rows"] if row["level"] == 1}
    species = {}
    for match in SPECIES.finditer(args.innates.read_text("utf-8")):
        listed = [int(part) for part in match[3].split(",")]
        species[match[1]] = {"default": int(match[2]), "listed": listed}
    if not species or any(row["default"] not in row["listed"] for row in species.values()):
        raise ValueError("Unrecognized Azurepro Innate table")
    innates = {}
    for innate in sorted({innate for row in species.values() for innate in row["listed"]}):
        row = dna[innate]
        if row["talentDnaType"] != 1:
            raise ValueError(f"{innate} is not an Innate")
        level = levels.get(innate)
        effect = english(descriptions[str(level["skillDescribe"])]) if level else ""
        innates[str(innate)] = {"name": english(dna_names[str(row["name"])]), "effect": effect,
                                "rarity": row["rarity"]}
    if any(not row["name"] or not row["effect"] for row in innates.values()):
        raise ValueError("An Innate has no name or effect")

    for path, data in ((args.names_output, names),
                       (args.innates_output, {"revision": REVISION, "species": species, "innates": innates})):
        path.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
