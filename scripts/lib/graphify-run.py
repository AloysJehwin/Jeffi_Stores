# `graphify update`, corrected in three places. scripts/graphify.mjs runs it with graphify's own Python.
# - all source is graphed: also under names like build output or secrets, and where .gitignore re-includes it
#   with `!`. Gitignored files never are.
# - ids and paths are repo-relative, so every checkout gives the same graph
# - the AST cache is stored the same way
# Worker processes import this file too, so the patches apply at import.
import copy
import functools
import importlib
import subprocess
import sys
from pathlib import Path

detect = importlib.import_module('graphify.detect')
extract = importlib.import_module('graphify.extract')
watch = importlib.import_module('graphify.watch')

ROOT = Path.cwd().resolve()
# Data formats stay under graphify's own filter: that is where real keys live.
SOURCE = detect.CODE_EXTENSIONS - {'.json', '.tfvars'}
KEY_DIRS = {'.ssh', '.gnupg', '.aws', '.gcloud'}


def git(*args, cwd=ROOT):
    return subprocess.run(['git', *args], cwd=cwd, capture_output=True, text=True, check=True).stdout


def relative(path):
    try:
        return Path(path).relative_to(ROOT).as_posix()
    except ValueError:
        return None


# ── What is read ─────────────────────────────────────────────────────────────

# A Jeffi-ERP workspace has one repository per folder, hidden from the outer one (oss/assemble.mjs).
def checkouts():
    folders = ['ai-platform', 'packages', 'packages/store-core', *(p.name for p in ROOT.glob('*-service'))]
    return ['', *(f'{f}/' for f in folders if (ROOT / f / '.git').exists())]


@functools.cache
def listed():
    return frozenset(
        prefix + name
        for prefix in checkouts()
        for name in git('ls-files', '-co', '--exclude-standard', '-z', cwd=ROOT / prefix).split('\0') if name
    )


@functools.cache
def source_dirs():
    return {d.as_posix() for f in listed() if Path(f).suffix.lower() in SOURCE for d in Path(f).parents} - {'.'}


is_sensitive, is_noise_dir, is_ignored = detect._is_sensitive, detect._is_noise_dir, detect._is_ignored
OWN_RULES = (ROOT / '.graphifyignore').exists()


# graphify reads .gitignore its own way and drops files git re-includes. A .graphifyignore still counts.
def ignored(path, root, patterns, **kwargs):
    name = None if OWN_RULES else relative(path)
    if name is not None and (name in source_dirs() or (path.suffix.lower() in SOURCE and name in listed())):
        return False
    return is_ignored(path, root, patterns, **kwargs)


def sensitive(path):
    name = relative(path)
    if name is None or name.startswith('graphify-out/'):
        return is_sensitive(path)
    if name not in listed():
        return True
    if path.suffix.lower() in SOURCE:
        return path.name.startswith('.env') or bool(KEY_DIRS & set(Path(name).parts))
    return is_sensitive(path)


def noise_dir(part, parent=None):
    if parent is not None and part != 'graphify-out' and relative(parent / part) in source_dirs():
        return False
    return is_noise_dir(part, parent)


# ── Repo-relative ids ────────────────────────────────────────────────────────

make_id = extract._make_id
ROOT_ID, DIR_ID, HOME_ID = make_id(str(ROOT)), make_id(ROOT.name), make_id(str(Path.home()))
# A linked worktree sits inside the main checkout, and module resolution can walk up into it.
MAIN_ID = make_id(str(Path(git('rev-parse', '--path-format=absolute', '--git-common-dir').strip()).parent))


def portable_id(value):
    for prefix in sorted({ROOT_ID, MAIN_ID}, key=len, reverse=True):
        value = value.replace(f'{prefix}_', '')
    return value.replace(f'{HOME_ID}_', 'home_')


def repo_file(value):
    return relative(value) or value


def rewrite(result, ids, files):
    for items in result.values():
        for item in items if isinstance(items, list) else []:
            if not isinstance(item, dict):
                continue
            for key in ('id', 'source', 'target', 'caller_nid'):
                if isinstance(item.get(key), str):
                    item[key] = ids(item[key])
            if item.get('source_file'):
                item['source_file'] = files(str(item['source_file']))


run_extract = extract.extract


def portable_extract(*args, **kwargs):
    result = run_extract(*args, **kwargs)
    rewrite(result, portable_id, repo_file)
    return result


# ── AST cache ────────────────────────────────────────────────────────────────

# Entries are read before graphify remaps absolute ids, so a marker stands in for this checkout's prefix.
ROOT_MARK, DIR_MARK = '@root/', '@dir/'
load_cached, save_cached = extract.load_cached, extract.save_cached


def save_portable(path, result, root=Path('.'), kind='ast'):
    at_root = Path(path).resolve().parent == ROOT

    def ids(value):
        value = portable_id(value.replace(f'{ROOT_ID}_', ROOT_MARK))
        # A file at the root takes the checkout folder's name into its symbol ids.
        if at_root and value.startswith(f'{DIR_ID}_'):
            value = DIR_MARK + value[len(DIR_ID) + 1:]
        return value

    stored = copy.deepcopy(result)
    rewrite(stored, ids, repo_file)
    save_cached(path, {**stored, 'portable': True}, root, kind)


def load_portable(path, root=Path('.'), kind='ast'):
    result = load_cached(path, root, kind)
    # An entry written by a bare graphify run holds that machine's paths: extract again.
    if result is None or not result.pop('portable', False):
        return None
    rewrite(result, lambda v: v.replace(ROOT_MARK, f'{ROOT_ID}_').replace(DIR_MARK, f'{DIR_ID}_'), lambda f: str(ROOT / f))
    return result


detect._is_sensitive, detect._is_noise_dir, detect._is_ignored = sensitive, noise_dir, ignored
extract.extract, extract.load_cached, extract.save_cached = portable_extract, load_portable, save_portable
watch._report_root_label = lambda _: 'jeffi-stores'

if __name__ == '__main__':
    from graphify.__main__ import main

    sys.argv[0] = 'graphify'
    sys.exit(main())
