"""Collect the two Poppler utilities and their non-system shared libraries."""
import shutil
import subprocess
from pathlib import Path


def mac_poppler(folder):
    def output(*args):
        return subprocess.check_output(args, text=True).strip()

    def copy(source, destination):
        if destination.exists():
            return
        shutil.copyfile(source, destination)
        destination.chmod(0o755)
        options = []
        if destination.suffix == ".dylib":
            options += ["-id", "@loader_path/" + destination.name]
        for line in output("otool", "-L", source).splitlines()[1:]:
            dep = line.strip().split(" (compatibility")[0]
            if dep.startswith(("/System/", "/usr/lib/")):
                continue
            resolved = Path(dep.replace("@rpath", str(source.parent if source.suffix == ".dylib" else prefix / "lib")).replace("@loader_path", str(source.parent)))
            if resolved.resolve() == source.resolve():
                continue
            copy(resolved, folder / "lib" / resolved.name)
            options += ["-change", dep, "@loader_path/../lib/" + resolved.name]
        if options:
            subprocess.run(["install_name_tool", *options, destination], check=True, capture_output=True)
        subprocess.run(["codesign", "--force", "--sign", "-", destination], check=True, capture_output=True)
        for parent in source.resolve().parents:
            if parent.parent.parent.name == "Cellar":
                for license_file in [*parent.glob("LICENSE*"), *parent.glob("COPYING*")]:
                    if license_file.is_file():
                        shutil.copyfile(license_file, folder / "licenses" / (parent.parent.name + "-" + license_file.name))

    for name in ["bin", "lib", "licenses"]:
        (folder / name).mkdir(parents=True)
    prefix = Path(output("brew", "--prefix", "poppler"))
    for name in ["pdfinfo", "pdftotext"]:
        copy(prefix / "bin" / name, folder / "bin" / name)
        subprocess.run([folder / "bin" / name, "-v"], check=True)
