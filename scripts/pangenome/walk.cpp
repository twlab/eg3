// Optional offline GBZ-base v4 path sampler. The wire formats are described
// in eg-browser/src/components/pangenome/gbz/codec.ts. Compare the reference
// implementation in scripts/index-pangenome.mjs. No base strings are retained.
#include <sqlite3.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <limits>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <unordered_map>
#include <vector>

using namespace std;
using U = uint32_t;
using Wide = uint64_t;
namespace fs = std::filesystem;

static void require(bool ok, const char *reason) {
    if (!ok) throw runtime_error(reason);
}

struct Rows {
    sqlite3_stmt *s = nullptr;
    Rows(sqlite3 *db, const char *sql) {
        if (sqlite3_prepare_v2(db, sql, -1, &s, nullptr) != SQLITE_OK) throw runtime_error(sqlite3_errmsg(db));
    }
    ~Rows() { sqlite3_finalize(s); }
    bool next() {
        int rc = sqlite3_step(s);
        if (rc == SQLITE_ROW) return true;
        if (rc == SQLITE_DONE) return false;
        throw runtime_error(sqlite3_errmsg(sqlite3_db_handle(s)));
    }
    U number(int i) {
        auto n = sqlite3_column_int64(s, i);
        require(sqlite3_column_type(s, i) == SQLITE_INTEGER && n >= 0 && n <= UINT32_MAX,
                "Native indexing requires unsigned 32-bit coordinates and handles");
        return U(n);
    }
};

struct Bytes {
    const uint8_t *at, *end;
    Bytes(Rows &r, int column) {
        require(sqlite3_column_type(r.s, column) == SQLITE_BLOB, "Expected GBZ-base BLOB");
        at = static_cast<const uint8_t *>(sqlite3_column_blob(r.s, column));
        require(at && sqlite3_column_bytes(r.s, column) > 0, "Empty GBZ-base record");
        end = at + sqlite3_column_bytes(r.s, column);
    }
    U varint() {
        Wide n = 0;
        for (U shift = 0; shift <= 28 && at != end; shift += 7) {
            U b = *at++;
            n |= Wide(b & 127) << shift;
            if (b < 128 && n <= UINT32_MAX) return U(n);
        }
        throw runtime_error("Invalid GBWT integer");
    }
    U bases() {
        U length = 0;
        while (at != end) {
            U b = *at++;
            for (int i = 0; i < 3; ++i) {
                if (b % 6 == 0) return length;
                ++length;
                b /= 6;
            }
        }
        return length;
    }
};

// Fixed-size chunks avoid repeatedly copying the run array as it grows.
// A record's transitions must fit in a single chunk.
template<typename T> struct Pool {
    static constexpr U bits = 20, capacity = 1 << bits;
    vector<unique_ptr<T[]>> chunks;
    U used = capacity;
    U reserve(U size, U limit) {
        require(size && size <= capacity, "Unsupported run count");
        if (used + size > capacity) {
            require(chunks.size() < (limit >> bits), "Native run table capacity exceeded");
            chunks.emplace_back(new T[capacity]);
            used = 0;
        }
        U pos = (U(chunks.size() - 1) << bits) + used;
        used += size;
        return pos;
    }
    T *get(U pos) const { return chunks[pos >> bits].get() + (pos & (capacity - 1)); }
};

struct Pos { U node, offset; };
struct Run { U end, node, shift; };
struct Node { U link; uint16_t count, length; };
constexpr U packed = 1u << 31, general = 1u << 30;
struct Graph {
    vector<Node> nodes;
    Pool<U> compact;
    Pool<Run> other;
    Wide visits = 0;

    void load(sqlite3 *db) {
        Rows maxRow(db, "SELECT MAX(handle) FROM Nodes");
        require(maxRow.next(), "Missing Nodes");
        U maxId = maxRow.number(0);
        require(maxId > 0 && maxId < general, "Unsupported node handle");
        nodes.resize(size_t(maxId) + 1);
        Rows rows(db, "SELECT handle,edges,bwt,sequence FROM Nodes ORDER BY handle");
        vector<Pos> edges;
        vector<Run> runs;
        U loaded = 0;
        while (rows.next()) {
            U id = rows.number(0);
            require(id > 0 && id <= maxId && !nodes[id].length, "Invalid node handle");
            Bytes e(rows, 1), bwt(rows, 2), dna(rows, 3);
            U length = dna.bases(), sigma = e.varint();
            require(length && length <= UINT16_MAX && sigma && sigma <= 1000000, "Unsupported sequence length or alphabet");
            edges.clear();
            U dest = 0;
            for (U i = 0; i < sigma; ++i) {
                U delta = e.varint();
                require(delta <= maxId - dest, "Out-of-bounds graph edge");
                dest += delta;
                edges.push_back({dest, e.varint()});
            }
            require(e.at == e.end, "Invalid edge list");
            U threshold = 256 / sigma;
            runs.clear();
            U count = 0;
            bool small = true;
            while (bwt.at != bwt.end) {
                U code = sigma < 255 ? *bwt.at++ : 0;
                U edge = sigma < 255 ? code % sigma : bwt.varint();
                Wide len = sigma < 255 ? code / sigma + 1 : Wide(bwt.varint()) + 1;
                if (sigma < 255 && len == threshold) len += bwt.varint();
                require(edge < sigma && count + len <= UINT16_MAX, "Unsupported GBWT run or visit count");
                Pos &p = edges[edge];
                if (!p.node) p.offset = 0;
                require(p.offset + len <= UINT32_MAX, "Invalid edge offset");
                U end = count + U(len);
                // Within a run, the successor's offset is the current rank
                // plus a constant (unsigned subtraction wraps intentionally).
                runs.push_back({end, p.node, p.offset - count});
                small &= end < 1024 && p.offset + len <= 1024 && p.node - id + 2048 < 4096;
                p.offset += U(len);
                count = end;
            }
            U link;
            if (runs.size() == 1 && runs[0].shift == 0) {
                link = runs[0].node;
            } else if (small) {
                // 12 bits for a nearby handle, 10 each for rank and run end.
                U index = compact.reserve(U(runs.size()), packed);
                U *out = compact.get(index);
                for (auto r : runs) *out++ = ((r.node - id + 2048) << 20) | ((r.shift & 1023) << 10) | r.end;
                link = packed | index;
            } else {
                U index = other.reserve(U(runs.size()), general);
                copy(runs.begin(), runs.end(), other.get(index));
                link = general | index;
            }
            nodes[id] = {link, uint16_t(count), uint16_t(length)};
            visits += count;
            if (++loaded % 20000000 == 0) cerr << "Read " << loaded << " oriented nodes\n";
        }
        cerr << "Loaded " << loaded << " oriented nodes with " << visits << " visits\n";
    }

    // One GBWT LF step. The caller checked offset < count, so every scan
    // stops at or before the last run of this record.
    Pos next(Pos p, U link) const {
        if (link < general) return {link, p.offset};
        if (link & packed) {
            const U *r = compact.get(link ^ packed);
            while ((*r & 1023) <= p.offset) ++r;
            return {p.node + (*r >> 20) - 2048, (p.offset + (*r >> 10)) & 1023};
        }
        const Run *r = other.get(link ^ general);
        while (r->end <= p.offset) ++r;
        return {r->node, p.offset + r->shift};
    }
};

struct Checkpoint { U bp; Pos pos; };
struct Path {
    U id, fragment;
    bool indexed;
    Pos forward, reverse;
    vector<Checkpoint> checks;
    U length = 0;
};

vector<Path> readPaths(sqlite3 *db) {
    vector<Path> paths;
    Rows rows(db, "SELECT handle,fragment,is_indexed,fw_node,fw_offset,rev_node,rev_offset FROM Paths ORDER BY handle");
    Rows ref(db, "SELECT path_offset,node_handle,node_offset FROM ReferenceIndex WHERE path_handle=? ORDER BY path_offset");
    size_t refs = 0;
    while (rows.next()) {
        Path path{rows.number(0), rows.number(1), rows.number(2) != 0, {rows.number(3), rows.number(4)},
                  {rows.number(5), rows.number(6)}, {}};
        require(path.id <= INT32_MAX && path.forward.node && path.reverse.node, "Invalid path");
        if (path.indexed) {
            sqlite3_reset(ref.s);
            sqlite3_bind_int64(ref.s, 1, path.id);
            while (ref.next()) path.checks.push_back({ref.number(0), {ref.number(1), ref.number(2)}});
            require(!path.checks.empty() && path.checks.front().bp == 0, "Missing reference start");
            ++refs;
        }
        paths.push_back(std::move(path));
    }
    require(refs > 0, "An indexed reference path is required");
    // Neighboring path starts usually share many records in the node table.
    sort(paths.begin(), paths.end(), [](const Path &a, const Path &b) { return a.forward.node < b.forward.node; });
    return paths;
}

struct Anchor { U node, offset, seqId, bp; };
static_assert(sizeof(Anchor) == 16);

void writeFile(const fs::path &file, const void *data, size_t length) {
    ofstream out(file, ios::binary | ios::app);
    out.write(static_cast<const char *>(data), length);
    out.close();
    require(bool(out), "Failed to write temporary path data");
}

// Disjoint files for each worker. The packer combines one node range at a time.
struct Sampler {
    const Graph &graph;
    const fs::path &dir;
    U worker;
    bool compact;
    Wide visits = 0, anchors = 0;
    unordered_map<U, vector<Anchor>> buckets;

    void flush(U bucket, vector<Anchor> &data) {
        if (data.empty()) return;
        auto name = "b" + to_string(bucket) + "-" + to_string(worker) + ".bin";
        writeFile(dir / name, data.data(), sizeof(Anchor) * data.size());
        data.clear();
    }

    void walk(Path &path) {
        Wide bp = 0;
        const bool sparse = compact && !path.indexed;
        for (U reverse = 0; reverse < 2; ++reverse) {
            Pos p = reverse ? path.reverse : path.forward;
            U seqId = path.id * 2 + reverse;
            size_t check = 0;
            U distance = 0, bases = 0;
            // Brent's cycle check bounds malformed walks without a visit set.
            Pos previous = p;
            Wide interval = 1, since = 0;
            while (p.node) {
                require(p.node < graph.nodes.size(), "Unknown node");
                auto record = graph.nodes[p.node];
                require(p.offset < record.count, "Invalid graph visit");
                if (!reverse && check < path.checks.size() && bp >= path.checks[check].bp) {
                    auto point = path.checks[check++];
                    require(point.bp == bp && point.pos.node == p.node && point.pos.offset == p.offset,
                            "Reference index mismatch");
                }
                Pos next = graph.next(p, record.link);
                if (reverse) {
                    require(bp >= record.length, "Invalid reverse length");
                    bp -= record.length;
                }
                // Shared paths often traverse the same node at different step
                // numbers. Prefer a common handle near the next checkpoint so
                // many visits share one SQLite row. Use both halves of the ID
                // (the low bit is orientation) and cap the gap even in repeats.
                bool checkpoint = distance == 100;
                if (sparse) {
                    const U fingerprint = (p.node >> 1) * 2654435761u;
                    checkpoint = distance >= 512 || bases >= 24576 ||
                        ((distance >= 384 || bases >= 16384) && (fingerprint >> 27) == 0);
                }
                if (distance == 0 || checkpoint || !next.node) {
                    U bucket = p.node >> 18;
                    auto &v = buckets[bucket];
                    v.push_back({p.node, p.offset, seqId, U(bp)});
                    if (v.size() == 1024) flush(bucket, v);
                    ++anchors;
                    distance = bases = 0;
                }
                ++distance;
                bases += record.length;
                if (!reverse) {
                    bp += record.length;
                    require(bp <= UINT32_MAX, "Native indexing supports path lengths up to 2^32-1");
                }
                ++visits;
                require(previous.node != next.node || previous.offset != next.offset, "Cyclic path");
                if (++since == interval) {
                    previous = next;
                    interval *= 2;
                    since = 0;
                }
                p = next;
            }
            if (!reverse) {
                require(check == path.checks.size(), "Unreachable reference checkpoint");
                path.length = U(bp);
            }
        }
        require(bp == 0, "Forward and reverse lengths disagree");
    }
};

void sample(const Graph &graph, const fs::path &dir, vector<Path> &paths, bool compact) {
    atomic<size_t> queue{0};
    atomic<Wide> visits{0}, anchors{0};
    mutex output;
    exception_ptr failure;
    auto worker = [&](U id) {
        try {
            Sampler job{graph, dir, id, compact, 0, 0, {}};
            for (size_t i; (i = queue++) < paths.size();) {
                Wide old = job.visits;
                job.walk(paths[i]);
                Wide delta = job.visits - old;
                Wide last = visits.fetch_add(delta);
                if (last / 1000000000 != (last + delta) / 1000000000) {
                    lock_guard<mutex> guard(output);
                    cerr << "Walked " << last + delta << " / " << graph.visits << " visits\n";
                }
            }
            for (auto &[n, data] : job.buckets) job.flush(n, data);
            anchors += job.anchors;
        } catch (...) {
            lock_guard<mutex> guard(output);
            if (!failure) failure = current_exception();
            queue = paths.size();
        }
    };
    U threads = min<U>(8, max(1u, thread::hardware_concurrency()));
    vector<thread> jobs;
    for (U n = 1; n < threads; ++n) jobs.emplace_back(worker, n);
    worker(0);
    for (auto &t : jobs) t.join();
    if (failure) rethrow_exception(failure);
    require(visits == graph.visits, "Visit count does not match graph");
    vector<array<U, 2>> lengths;
    for (auto &path : paths) lengths.push_back({path.id, path.length});
    writeFile(dir / "lengths.bin", lengths.data(), lengths.size() * sizeof(lengths[0]));
    string count = to_string(anchors.load());
    writeFile(dir / "anchor_count.txt", count.data(), count.size());
    cout << "{\"paths\":" << paths.size() << ",\"visits\":" << visits.load() << ",\"anchors\":" << count << "}\n";
}

int main(int argc, char **argv) {
    try {
        require(argc == 3 || (argc == 4 && string(argv[3]) == "--compact"),
                "Usage: walk input.gbz.db work-directory [--compact]");
        U one = 1;
        require(*reinterpret_cast<unsigned char *>(&one), "Expected little-endian machine");
        sqlite3 *raw = nullptr;
        int status = sqlite3_open_v2(argv[1], &raw, SQLITE_OPEN_READONLY, nullptr);
        unique_ptr<sqlite3, decltype(&sqlite3_close)> db(raw, sqlite3_close);
        require(status == SQLITE_OK, "Cannot open graph");
        require(sqlite3_exec(raw, "PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN", nullptr, nullptr, nullptr) == SQLITE_OK,
                "Cannot open graph snapshot");
        auto paths = readPaths(raw);
        Graph graph;
        graph.load(raw);
        db.reset();
        sample(graph, fs::path(argv[2]), paths, argc == 4);
    } catch (exception &e) {
        cerr << "Graph traversal failed: " << e.what() << '\n';
        return 1;
    }
}
