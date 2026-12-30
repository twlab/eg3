# Pangenome reader fixtures

These two small indexes target the [bundled MICB and KIR3DL1 graph](../../../eg-browser/src/components/pangenome/example/README.md) from GBZ-base. Keep the [upstream MIT notice](../../../eg-browser/src/components/pangenome/example/LICENSE.txt) with the example. The files are used only in tests. Running EG3 or its test suite does not require an indexer installation.

The browser opens both versions, compares the resulting intervals and tests stale or damaged copies. For legacy embedded files, the tests copy the existing format 1 positions into a temporary copy of the graph. Format 1 uses a mock ETag of `"one"`. Format 2 is the [tutorial's prebuilt index](https://github.com/twlab/eg-pangenome-demo/tree/ce96e4252490c06efe1a8aeaf6a403f5682bdc6a/example).

To regenerate the fixtures, follow the [gbz-pathindex prerequisites](https://github.com/twlab/gbz-pathindex#try-the-included-graph). From the EG3 root, point `tool` at a checkout of [the tested indexer](https://github.com/twlab/gbz-pathindex/tree/4ef7454de742c103a3a68140add72699971dbd01).

```sh
tool=../gbz-pathindex/gbz-pathindex.mjs
graph=eg-browser/src/components/pangenome/example/micb-kir3dl1.gbz.db
out=$(mktemp -d)
node "$tool" build "$graph" "$out/format1.pathindex.db" --format=1 '--etag="one"'
node "$tool" build "$graph" "$out/format2.pathindex.db"
node "$tool" check "$out/format1.pathindex.db" "$graph"
node "$tool" check "$out/format2.pathindex.db" "$graph"
```

SQLite builds can produce different file bytes. After replacing the two fixtures with verified outputs, run `yarn workspace eg-next test src/components/pangenome` and the Full browser panel tests.
