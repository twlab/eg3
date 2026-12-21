"""Sent to the WashU host over SSH. No installed agent or remote dependencies."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

ROOT = Path("/var/www/html/browser")
LAST = ("index.html", "version.json")


def require(condition, message):
    if not condition:
        raise SystemExit("WashU: " + message)


def resolved(path):
    # Python 3.5 Path.resolve() fails on a new staging directory or asset.
    # Resolve existing ancestors too, so a symlink cannot redirect a write.
    return Path(os.path.realpath(str(path)))


def digest(path):
    require(not path.is_symlink() and resolved(path) == path, "unexpected symbolic link")
    if not path.exists():
        return None
    require(path.is_file(), "expected a regular file")
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def tree(folder):
    require(folder.is_dir() and folder.resolve() == folder, "invalid folder")
    return {str(path.relative_to(folder)): digest(path) for path in folder.rglob("*")
            if path.is_symlink() or not path.is_dir()}


def verify(expected):
    for name, sha in expected.items():
        require(digest(ROOT / name) == sha, "live file mismatch: " + name)


def install(source, name, sha):
    dest = ROOT / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    # Keep the temporary file on the destination filesystem for atomic rename.
    with tempfile.NamedTemporaryFile(dir=str(dest.parent), prefix=".eg3-", delete=False) as stream:
        temp = Path(stream.name)
    try:
        shutil.copyfile(str(source / name), str(temp))
        require(digest(temp) == sha, "copy failed verification: " + name)
        temp.chmod(0o644)
        os.replace(str(temp), str(dest))
    finally:
        if temp.exists():
            temp.unlink()


def run(request):
    try:
        deploy(request)
    except (OSError, RuntimeError):
        raise SystemExit("WashU: filesystem operation failed, check permissions and free space")


def deploy(request):
    action, tag = request["action"], request["id"]
    require(re.fullmatch("[a-f0-9]{24}", tag), "invalid transaction ID")
    stage = Path.home() / ("eg3-release-" + tag)
    require(ROOT.parent not in resolved(stage).parents, "staging must be outside the web root")
    if action == "reserve":
        stage.mkdir(mode=0o700)
        return
    require(stage.resolve() == stage and stage.stat().st_mode & 0o077 == 0, "unsafe staging directory")
    candidate, backup = stage / "candidate", stage / "before"
    files, before = request["files"], request["before"]
    for manifest in (files, before):
        require(all(name in manifest for name in LAST), "missing release metadata")
        for name, sha in manifest.items():
            require(re.fullmatch(r"[\w-][\w.-]*(/[\w-][\w.-]*)*", name)
                    and re.fullmatch("[a-f0-9]{64}", sha), "invalid manifest")
    require("config.json" in before and "config.json" not in files, "invalid configuration manifest")
    preserved = {k: v for k, v in before.items() if k not in LAST}
    require(all(files.get(k, v) == v for k, v in preserved.items()), "would overwrite previous entry")

    # Serialize with other releases, including ones started from a different Mac.
    fcntl.flock(os.open(str(ROOT), os.O_RDONLY), fcntl.LOCK_EX)
    restoring = action == "restore"
    if not restoring:
        require(tree(candidate) == files, "staged files differ from release")
        verify(before)
    if action == "prepare":
        live = tree(ROOT)
        shutil.copytree(str(ROOT), str(backup), symlinks=True)
    old = tree(backup)
    require(all(old.get(k) == v for k, v in before.items()), "backup differs from previous release")
    receipt = hashlib.sha256(json.dumps([tag, files, before, old], sort_keys=True).encode()).hexdigest()
    if action == "prepare":
        require(live == old, "backup verification failed")
        print(receipt)
        return
    require(action in ("publish", "restore") and request["backup"] == receipt, "backup verification failed")

    # Roll back only overwritten files. Keep new hashed assets for already-open tabs.
    source, target = candidate, files
    if restoring:
        previous_entry = {k: v for k, v in preserved.items() if k != "config.json"}
        verify(previous_entry)
        source = backup
        target = {k: old[k] for k in files if k in old and (k in LAST or old[k] != files[k])}

    def current(name):
        sha = digest(ROOT / name)
        require(sha == old.get(name) or (restoring and sha == files[name]),
                "live file changed since staging: " + name)
        return sha

    for name in target:
        current(name)
    os.umask(0o022)
    assets = {k: v for k, v in target.items() if k not in LAST}
    for name, sha in assets.items():
        if current(name) != sha:
            install(source, name, sha)
    verify(assets)
    if restoring:
        verify(previous_entry)
        for name in LAST:
            current(name)
    else:
        verify(before)
    for name in LAST:
        if current(name) != target[name]:
            install(source, name, target[name])
    verify(target)
    if not restoring:
        verify(preserved)
