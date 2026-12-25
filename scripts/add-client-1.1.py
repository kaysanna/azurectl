"""Add the entries only the 1.1 client has to names.json, innates.json and static/images.

The app lists whatever the connected server knows, so these extra rows are unused on a 1.0 server. Existing rows
are never changed. Run it again after export-names.py, which rewrites both files from the 1.0 tables. The 1.1
client has only Chinese text and the English patch does not cover these entries: client-1.1.json translates them.
"""

import argparse
from collections import defaultdict
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import re
import sys

SPECIES = re.compile(r"\.config_id = (\d+), \.default = (\d+), \.listed = &\.\{ ([\d, ]+) \}")


def decrypt_key(key, data, secret):
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

    key = Cipher(algorithms.AES(secret), modes.ECB()).encryptor().update(key)
    return bytes(x ^ y for x, y in zip(data, key))


def write(path, data):
    path.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--server", type=Path, required=True, help="Azurepro 1.1 server folder")
    parser.add_argument("--table-data", type=Path, required=True)
    parser.add_argument("--vstrings", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True, help="default_package manifest (.bytes)")
    parser.add_argument("--bundles", type=Path, required=True, help="Folder with the default_package bundles")
    parser.add_argument("--manifest-reader", type=Path, required=True, help="parse-jp-manifest.py")
    args = parser.parse_args()
    sys.path.insert(0, str(args.server.resolve() / "scripts"))
    from native_mmap import Tables
    import UnityPy
    import UnityPy.config
    from UnityPy.helpers import ArchiveStorageManager

    extra = json.loads(Path(__file__).with_name("client-1.1.json").read_text("utf-8"))
    names = json.loads((root / "names.json").read_text("utf-8"))
    innates = json.loads((root / "innates.json").read_text("utf-8"))
    tables = Tables(args.table_data, args.vstrings)

    wanted = {}
    for table, key, group, icon in (("hero", "hero_names", "hero", None), ("soulessence", "soul_names", "soul", "icon"),
                                    ("pet", "pet_names", "pet", "petIcon"), ("accessory", "gear_names", "gear", "texture")):
        for row in tables.read(table)["rows"]:
            name = str(row["id"])
            if name not in extra["names"].get(key, {}):
                if name not in names[key] and row["id"] not in (104001, 199198, 199199):
                    raise ValueError(f"{table} {name} has no name")
                continue
            path = row[icon].split(",")[0] if icon else (f"UI/Icon/HeroS/tex_icon_hero_s_{name}_1.png" if name.startswith("199")
                                                else f"UI/Icon/HeroM/tex_icon_hero_m_{name}.png")
            if name in ("199011", "199012"):
                path = f"UI/Icon/KiboDuelAvatar/tex_icon_kiboduel_avatar_left_{name}.png"
            wanted[f"{group}/{name}"] = "Assets/Arts/" + path
    for key, rows in extra["names"].items():
        names[key] = dict(sorted({**rows, **names[key]}.items(), key=lambda row: int(row[0])))

    source = (args.server / "gamesv/src/logic/jp_pet_innates_data.zig").read_text("utf-8")
    innates["innates"] = dict(sorted({**extra["innates"], **innates["innates"]}.items(), key=lambda row: int(row[0])))
    for match in SPECIES.finditer(source):
        row = {"default": int(match[2]), "listed": [int(part) for part in match[3].split(",")]}
        old = innates["species"].setdefault(match[1], row)
        if old["default"] != row["default"] or set(old["listed"]) != set(row["listed"]):
            if match[1] not in extra["changed_innates"]:
                raise ValueError(f"1.0 and 1.1 list different Innates for {match[1]}: {old} {row}")
            old["listed"] = sorted({*old["listed"], *row["listed"]})
            old["varies"] = True
    innates["species"] = dict(sorted(innates["species"].items(), key=lambda row: int(row[0])))
    unknown = {i for row in innates["species"].values() for i in row["listed"]} - {int(i) for i in innates["innates"]}
    if unknown:
        raise ValueError(f"Innates without a name: {sorted(unknown)}")

    spec = importlib.util.spec_from_file_location("manifest", args.manifest_reader)
    reader = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reader)
    manifest = reader.parse(args.manifest)
    assets = {}
    for asset in manifest["assets"]:
        try:
            assets[tables.string(asset["path_key"]).lower()] = asset["bundle_index"]
        except ValueError:
            pass
    UnityPy.set_assetbundle_decrypt_key("z4l23bh5#35h&321")
    ArchiveStorageManager.decrypt_key = lambda key, data, _: decrypt_key(
        key, data, ArchiveStorageManager.DECRYPT_KEY)
    ArchiveStorageManager.UNITY3D_SIGNATURE = b"#$manjuuunity*!@"
    UnityPy.config.FALLBACK_UNITY_VERSION = "2022.3.0f1"
    bundles = defaultdict(list)
    missing = []
    for name, path in wanted.items():
        if path.lower() in assets:
            bundles[assets[path.lower()]].append((name, path))
        else:
            missing.append(f"{name}: not in the client ({path})")
    static = root / "static/images"
    record = json.loads((static / "manifest.json").read_text("utf-8"))
    images = {row["id"]: row for row in record["images"]}
    added = 0
    for index, rows in bundles.items():
        rows = [row for row in rows if row[0] not in images]
        if not rows:
            continue
        bundle = manifest["bundles"][index]
        file = args.bundles / bundle["pack_filename"]
        if not file.is_file():
            missing += [f"{name}: bundle not downloaded" for name, _ in rows]
            continue
        with file.open("rb") as stream:
            stream.seek(bundle["file_offset"])
            env = UnityPy.load(stream.read(bundle["size"]))
        textures = {}
        for item in env.objects:
            if item.type.name in ("Texture2D", "Sprite"):
                data = item.read()
                textures[data.m_Name.lower()] = data
        for name, path in rows:
            data = textures.get(Path(path).stem.lower())
            if data is None:
                missing.append(f"{name}: no picture in its bundle")
                continue
            image = data.image
            image.thumbnail((96, 96))
            target = static / (name + ".png")
            image.save(target, optimize=True)
            images[name] = {"id": name, "asset": path, "sha256": sha256(target.read_bytes()).hexdigest(),
                            "resource_revision": extra["revision"]}
            added += 1
    record["images"] = list(images.values())
    write(static / "manifest.json", record)
    write(root / "names.json", names)
    write(root / "innates.json", innates)
    print(json.dumps({"pictures": added, "missing": missing}, indent=2))


if __name__ == "__main__":
    main()
