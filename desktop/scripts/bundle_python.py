"""Puts a small Windows Python with everything CageScore needs into desktop/bundle.

Needs uv (pip install uv). Works on Windows, Mac or Linux, because it only
downloads ready-made Windows files.
"""
import compileall
import py_compile
import shutil
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
OUT, TMP = HERE / "bundle" / "python", HERE / "bundle" / "tmp"
# not used when running: test suites, the installer, a maths package only needed to build AI models
DROP = ["Lib/test", "Lib/idlelib", "Lib/tkinter", "Lib/turtledemo", "Lib/ensurepip", "Lib/site-packages/pip", "tcl", "include", "libs", "Scripts",
        "Lib/site-packages/sympy", "Lib/site-packages/mpmath", "Lib/site-packages/isympy.py", "Lib/site-packages/bin", "Lib/site-packages/share", "Lib/site-packages/Scripts",
        "Lib/site-packages/onnxruntime/transformers", "Lib/site-packages/onnxruntime/quantization", "Lib/site-packages/onnxruntime/tools"]


def run(*a):
    subprocess.run(a, check=True)


def main():
    shutil.rmtree(HERE / "bundle", ignore_errors=True)
    run("uv", "python", "install", "--no-bin", "--install-dir", str(TMP), "cpython-3.13-windows-x86_64-none")
    shutil.copytree(next(p for p in TMP.iterdir() if p.name.startswith("cpython") and p.is_dir()), OUT, ignore_dangling_symlinks=True)
    site = OUT / "Lib" / "site-packages"
    run("uv", "pip", "install", "--python-platform", "x86_64-pc-windows-msvc", "--python-version", "3.13", "--only-binary", ":all:",
        "--target", str(site), "-r", str(HERE.parent / "requirements.txt"), "msvc-runtime")
    for dll in site.glob("*.dll"):              # Microsoft's C++ files, which some PCs don't have
        if not (OUT / dll.name).exists():
            shutil.move(dll, OUT / dll.name)
    for d in DROP:
        p = OUT / d
        shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
    for p in [*site.rglob("tests")]:
        if p.is_dir():
            shutil.rmtree(p, ignore_errors=True)
    for p in OUT.rglob("*.pdb"):
        p.unlink()
    # ready-compiled files make it open faster
    compileall.compile_dir(str(OUT / "Lib"), quiet=2, workers=0, invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)
    shutil.rmtree(TMP)
    print("Python bundle ready:", round(sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file()) / 1e6), "MB")


if __name__ == "__main__":      # compiling uses several processes, which need this
    main()
