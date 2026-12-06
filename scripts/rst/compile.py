"""Compiles the Pyodide standard library and docutils to bytecode.

Runs inside Pyodide (scripts/build-rst.mts), so that the bytecode is of the
Python that loads it. Nothing is cut: only the form changes. With the source
files, Python compiles each module at each start of the worker, which takes
about one second more.

In:  /work/wheel (the unpacked docutils wheel)
Out: /work/python_stdlib.zip, /work/docutils.zip
"""
import importlib.util
import os
import sys
import zipfile
from importlib._bootstrap_external import _code_to_hash_pyc


def add(out, name, data):
    if name.endswith(".py"):
        try:
            code = compile(data, name, "exec", dont_inherit=True)
            name, data = name + "c", bytes(_code_to_hash_pyc(code, importlib.util.source_hash(data), False))
        except SyntaxError:
            pass  # stays as source
    # A fixed date: the same input gives the same file.
    out.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED, 9)


stdlib = zipfile.ZipFile(next(p for p in sys.path if p.endswith(".zip")))
with zipfile.ZipFile("/work/python_stdlib.zip", "w") as out:
    for name in sorted(stdlib.namelist()):
        if not name.endswith("/"):
            add(out, name, stdlib.read(name))

with zipfile.ZipFile("/work/docutils.zip", "w") as out:
    for root, _, files in os.walk("/work/wheel/docutils"):
        for f in sorted(files):
            full = os.path.join(root, f)
            add(out, os.path.relpath(full, "/work/wheel"), open(full, "rb").read())
