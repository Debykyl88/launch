import os, tempfile, unittest
from dupes import find

class Dupes(unittest.TestCase):
    def test_same_contents_different_names(self):
        with tempfile.TemporaryDirectory() as d:
            for n, b in (("a.txt", b"hi"), ("b.txt", b"hi"), ("c.txt", b"no")):
                with open(os.path.join(d, n), "wb") as f: f.write(b)
            self.assertEqual([[os.path.basename(p) for p in g] for g in find(d)], [["a.txt", "b.txt"]])

if __name__ == "__main__":
    unittest.main()
