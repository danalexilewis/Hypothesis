"""Build self-contained Electron archives from one Next production build."""
import argparse
import platform
import base64
import hashlib
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path
from zipfile import ZipFile
from poppler import mac_poppler
from torrent_prebuild import install_torrent_prebuild

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CACHE = ROOT / "library/portable/cache"
OUT = Path(os.environ.get("HYPOTHESIS_DESKTOP_OUT", ROOT / "library/desktop")).resolve()
ELECTRON = "45.8.2"
TARGETS = {
    "mac": ("darwin-arm64", "4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e"),
    "linux": ("linux-x64", "fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3"),
    "windows": ("win32-x64", "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3"),
}


def run(*args, cwd=ROOT, **env):
    subprocess.run(args, cwd=cwd, env={**os.environ, **env}, check=True)


def download(name, url, digest):
    file = CACHE / name
    if not file.exists():
        run("curl", "--fail", "--location", "--retry", "3", "--output", file, url)
    value = file.read_bytes()
    valid = (base64.b64encode(hashlib.sha512(value).digest()).decode() == digest[7:]
             if digest.startswith("sha512-") else hashlib.sha256(value).hexdigest() == digest)
    if not valid:
        file.unlink()
        raise ValueError(f"Checksum mismatch for {name}")
    return file


def unpack_npm(archive, dest):
    with tempfile.TemporaryDirectory(dir=CACHE) as directory:
        with tarfile.open(archive) as package:
            package.extractall(directory, filter="data")
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(Path(directory) / "package", dest)


def native_module(lockfile, name, modules):
    package = json.loads(lockfile.read_text())["packages"]["node_modules/" + name]
    archive = download(package["resolved"].split("/")[-1], package["resolved"], package["integrity"])
    unpack_npm(archive, modules / name)


def web_app(app, target):
    src = ROOT / ".next/standalone"
    # Copy only server output. File tracing can include unrelated workspace files.
    shutil.copy2(src / "package.json", app)
    for rel in [".next", "node_modules"]:
        shutil.copytree(src / rel, app / rel, ignore=shutil.ignore_patterns("sharp-*", "*.map", "*.dylib"))
    # Next traces the build host's native addon; replace it with the pinned N-API
    # binary for this archive's target. Never silently ship a host-only addon.
    install_torrent_prebuild(app, target, download)
    # Optional ws accelerators may contain only host prebuilds; ws falls back to JS.
    for name in ["bufferutil", "utf-8-validate"]:
        shutil.rmtree(app / "node_modules" / name, ignore_errors=True)
    shutil.copytree(ROOT / ".next/static", app / ".next/static", ignore=shutil.ignore_patterns("*.map"))
    native_module(ROOT / "package-lock.json", "@img/sharp-" + target, app / "node_modules")
    if not target.startswith("win32"):
        native_module(ROOT / "package-lock.json", "@img/sharp-libvips-" + target, app / "node_modules")
    for file in [app / ".next/required-server-files.json"]:
        file.write_text(file.read_text().replace(json.dumps(str(ROOT))[1:-1], "."))
    for manifest in (app / "node_modules").rglob("package.json"):
        source = ROOT / manifest.parent.relative_to(app)
        for license_file in source.glob("LICENSE*"):
            if license_file.is_file():
                shutil.copy2(license_file, manifest.parent)
    shutil.copy2(HERE.parent / "layout_pymupdf.py", app)
    shutil.copy2(HERE / "backend.cjs", app)
    shutil.copy2(HERE / "mcp-control.cjs", app)
    shutil.copy2(HERE / "devices.cjs", app)
    shutil.copytree(ROOT / "content/handbook", app / "handbook")
    shutil.copy2(ROOT / "LICENSE", app)
    run(ROOT / "node_modules/.bin/esbuild", "src/core/doctor.ts", "--bundle", "--platform=node",
        "--format=cjs", "--target=node22", "--outfile=" + str(app / "doctor.cjs"))
    run(ROOT / "node_modules/.bin/esbuild", "tools/desktop/scheduler-runner.ts", "--bundle", "--platform=node",
        "--format=cjs", "--target=node22", "--outfile=" + str(app / "scheduler.cjs"))
    run(ROOT / "node_modules/.bin/esbuild", "src/core/research-pdf.ts", "--bundle", "--platform=node",
        "--format=cjs", "--target=node22", "--outfile=" + str(app / "research-pdf.cjs"))
    run(ROOT / "node_modules/.bin/esbuild", "src/mcp.ts", "--bundle", "--platform=node",
        "--format=cjs", "--target=node22", "--outfile=" + str(app / "mcp.cjs"))


def search(app, target):
    # Keyword search needs SQLite and globbing. Omit model and embedding runtimes.
    directory = app / "search"
    directory.mkdir()
    for name in ["package.json", "package-lock.json"]:
        shutil.copy2(HERE / name, directory)
    run("npm", "ci", "--omit=optional", "--ignore-scripts", "--no-fund", "--no-audit", cwd=directory)
    modules = directory / "node_modules"
    native_module(HERE / "package-lock.json", "sqlite-vec-" + target.replace("win32", "windows"), modules)
    for binary in modules.rglob("*.node"):
        if binary.name != target + ".node":
            binary.unlink()
    unpack_npm(download("qmd.tgz", "https://registry.npmjs.org/@tobilu/qmd/-/qmd-2.9.0.tgz",
        "436ce43f4dd9e64ee734c86964195aa049f0abc34ab9ed6d90608ad4b20665d4"), directory / "qmd")


def windows_pdf_tools(app):
    dist = download("poppler.zip",
        "https://github.com/oschwartz10612/poppler-windows/releases/download/v26.09.0-0/Release-26.09.0-0.zip",
        "7a6f256a0ddf7536182246a5733331bf4677cbcc34f4663774947ad34556c8d0")
    with ZipFile(dist) as zip_file:
        zip_file.extractall(app)
    poppler = app / "poppler"
    (app / "poppler-26.09.0").rename(poppler)
    shutil.copy2(download("gpl.txt", "https://www.gnu.org/licenses/old-licenses/gpl-2.0.txt",
        "edaef632cbb643e4e7a221717a6c441a4c1a7c918e6e4d56debc3d8739b233f6"), poppler)
    python = app / "python"
    with ZipFile(download("python.zip", "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip",
            "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3")) as zip_file:
        zip_file.extractall(python)
    run("uv", "pip", "install", "--target", python, "--python-version", "3.12",
        "--python-platform", "x86_64-pc-windows-msvc", "--only-binary", ":all:", "-r", HERE / "requirements.txt")
    # uv's console scripts contain the build host's interpreter path.
    shutil.rmtree(python / "bin", ignore_errors=True)
    (python / ".lock").unlink(missing_ok=True)
    for dll in (poppler / "Library/bin").glob("*140*.dll"):
        if not (python / dll.name).exists():
            shutil.copy2(dll, python)


def unix_pdf_tools(app, target):
    if target == "darwin-arm64":
        arch = "aarch64-apple-darwin"
        digest = "2f11b8aa3726bdbd87dd9eb76568412faddf4f47e26913fa45d6a2e424972acd"
        mac_poppler(app / "poppler")
    else:
        arch = "x86_64-unknown-linux-gnu"
        digest = "6a9e62dad033790aef722dbd370e0ce76ce17b73627ba3ae679f537049350b39"
        run("docker", "build", "--platform", "linux/amd64", "-f", HERE / "linux.Dockerfile",
            "-o", app / "poppler", HERE)
    name = f"cpython-3.12.16%2B20261110-{arch}-install_only_stripped.tar.gz"
    archive = download(name, "https://releases.astral.sh/github/python-build-standalone/releases/download/20261110/" + name, digest)
    with tarfile.open(archive) as python:
        # Terminal database aliases collide on case-insensitive build filesystems.
        members = (f for f in python if not f.name.startswith("python/share/terminfo"))
        python.extractall(app, members=members, filter="data")
    packages = app / "python/lib/python3.12/site-packages"
    flags = [] if target == "darwin-arm64" else ["--python-platform", "x86_64-manylinux_2_28"]
    run("uv", "pip", "install", "--target", packages, "--python-version", "3.12", *flags,
        "--only-binary", ":all:", "-r", HERE / "requirements.txt")
    shutil.rmtree(packages / "bin", ignore_errors=True)
    (packages / ".lock").unlink(missing_ok=True)


def build(name):
    target, digest = TARGETS[name]
    system, arch = target.split("-")
    if name == "mac" and (platform.system(), platform.machine()) != ("Darwin", "arm64"):
        raise RuntimeError("Build the Mac app on Apple Silicon with Homebrew Poppler installed.")
    filename = f"electron-v{ELECTRON}-{target}.zip"
    download(filename, f"https://github.com/electron/electron/releases/download/v{ELECTRON}/" + filename, digest)
    with tempfile.TemporaryDirectory(dir=CACHE) as work:
        shell = Path(work) / "shell"
        shell.mkdir()
        (shell / "package.json").write_text(json.dumps({
            "name": "hypothesis", "productName": "Hypothesis", "version": "1.0.0", "main": "main.cjs",
        }))
        shutil.copy2(HERE / "main.cjs", shell)
        shutil.copy2(HERE / "article-links.cjs", shell)
        shutil.copy2(HERE / "preload.cjs", shell)
        shutil.copy2(HERE / "open-pdf.cjs", shell)
        shutil.copy2(HERE / "devices.cjs", shell)
        (shell / "research").mkdir()
        for module in ("bridge.cjs", "library-link.cjs", "library-url.cjs", "providers.cjs", "repositories.cjs", "vault.cjs"):
            shutil.copy2(HERE / "research" / module, shell / "research")
        shutil.copy2(ROOT / "src/core/open-source.cjs", shell)
        run("node", HERE / "package.mjs", shell, OUT, CACHE, ELECTRON, system, arch)
    folder = OUT / ("Hypothesis-" + target)
    resources = folder / ("Hypothesis.app/Contents/Resources" if name == "mac" else "resources")
    app = resources / "hypothesis"
    app.mkdir()
    web_app(app, target)
    search(app, target)
    if name == "windows":
        windows_pdf_tools(app)
    else:
        unix_pdf_tools(app, target)
    for file in app.rglob("*"):
        if file.is_symlink() or not file.is_file():
            continue
        if file.name in {"mcp-token", ".env", ".env.local"} or file.suffix == ".pdf":
            raise ValueError(f"Unexpected private file: {file.relative_to(app)}")
        data = file.read_bytes()
        if bytes(ROOT) in data or bytes(Path.home()) + b"/" in data:
            raise ValueError(f"Build path leaked into {file.relative_to(app)}")
    archive = OUT / (folder.name + (".tar.gz" if name == "linux" else ".zip"))
    if name == "mac":
        run("codesign", "--force", "--deep", "--sign", "-", folder / "Hypothesis.app")
        run("ditto", "-c", "-k", "--norsrc", "--keepParent", folder / "Hypothesis.app", archive)
    elif name == "linux":
        with tarfile.open(archive, "w:gz", compresslevel=4) as output:
            def clean(info):
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                return info
            output.add(folder, arcname="Hypothesis", filter=clean)
    else:
        shutil.make_archive(str(OUT / folder.name), "zip", root_dir=OUT, base_dir=folder.name)
    print(archive, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=[*TARGETS, "all"], nargs="?", default="all")
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True, parents=True)
    OUT.mkdir(exist_ok=True, parents=True)
    run("npm", "run", "build", HYPOTHESIS_EXPORT="1", HYPOTHESIS_BASE_PATH="/hypothesis", NEXT_TELEMETRY_DISABLED="1")
    for name in TARGETS if args.target == "all" else [args.target]:
        build(name)


if __name__ == "__main__":
    main()
