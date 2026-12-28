#!/usr/bin/env python3
"""Find files with the same contents in a folder and say how much space they waste."""
import hashlib, os, sys
from collections import defaultdict


def find(root):
    groups = defaultdict(list)
    for folder, _, names in os.walk(root):
        for name in names:
            path = os.path.join(folder, name)
            with open(path, "rb") as f:
                groups[hashlib.sha256(f.read()).hexdigest()].append(path)
    return sorted((sorted(g) for g in groups.values() if len(g) > 1), key=lambda g: -os.path.getsize(g[0]) * (len(g) - 1))


def main(argv):
    root = argv[0] if argv else "."
    wasted = 0
    for group in find(root):
        size = os.path.getsize(group[0])
        wasted += size * (len(group) - 1)
        print(f"{size / 1000:.1f} kB, {len(group)} copies")
        for path in group:
            print("  " + os.path.relpath(path, root))
    print(f"{wasted / 1000:.1f} kB wasted" if wasted else "no duplicates")


if __name__ == "__main__":
    main(sys.argv[1:])
