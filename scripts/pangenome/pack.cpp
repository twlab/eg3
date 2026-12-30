// Turn the walker's little-endian spool into a sparse SQLite path index.
// The caller supplies a private, unpublished database with populated Paths.
#include <sqlite3.h>
#include <algorithm>
#include <charconv>
#include <chrono>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <numeric>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <vector>

namespace fs = std::filesystem;
using Clock = std::chrono::steady_clock;
using std::runtime_error;
using std::uint32_t;
using std::uint64_t;
using std::uint8_t;

constexpr unsigned BUCKET_BITS = 18;
constexpr uint32_t BUCKET_SIZE = 1u << BUCKET_BITS;

struct Anchor { uint32_t handle, offset, sequence, bp; };
struct Length { uint32_t handle, bp; };
static_assert(sizeof(Anchor) == 16 && sizeof(Length) == 8);

void execute(sqlite3* db, const char* sql) {
    if (sqlite3_exec(db, sql, nullptr, nullptr, nullptr) != SQLITE_OK)
        throw runtime_error(sqlite3_errmsg(db));
}

struct Statement {
    sqlite3* db;
    sqlite3_stmt* stmt;

    Statement(sqlite3* db, const char* sql) : db(db) {
        if (sqlite3_prepare_v2(db, sql, -1, &stmt, nullptr) != SQLITE_OK)
            throw runtime_error(sqlite3_errmsg(db));
    }
    Statement(const Statement&) = delete;
    Statement& operator=(const Statement&) = delete;
    ~Statement() { sqlite3_finalize(stmt); }

    void insert(uint32_t handle, int secondBinding) {
        if (secondBinding != SQLITE_OK || sqlite3_bind_int64(stmt, 1, handle) != SQLITE_OK ||
            sqlite3_step(stmt) != SQLITE_DONE || sqlite3_reset(stmt) != SQLITE_OK)
            throw runtime_error(sqlite3_errmsg(db));
        if (sqlite3_changes(db) != 1) throw runtime_error("Expected one inserted row");
    }
};

uint64_t number(const std::string& text) {
    uint64_t value;
    auto end = text.data() + text.size();
    auto result = std::from_chars(text.data(), end, value);
    if (result.ec != std::errc() || result.ptr != end) throw runtime_error("Invalid spool number: " + text);
    return value;
}

using Buckets = std::map<uint32_t, std::vector<fs::path>>;
Buckets findBuckets(const fs::path& dir) {
    Buckets buckets;
    for (const auto& item : fs::directory_iterator(dir)) {
        auto file = item.path();
        if (file.extension() != ".bin" || file.filename() == "lengths.bin") continue;
        auto name = file.stem().string();
        auto split = name.find('-');
        if (name.empty() || name.front() != 'b' || split == std::string::npos || !item.is_regular_file())
            throw runtime_error("Invalid spool file: " + file.string());
        auto bucket = number(name.substr(1, split - 1));
        number(name.substr(split + 1));
        if (bucket > (UINT32_MAX >> BUCKET_BITS)) throw runtime_error("Bucket number too large");
        buckets[uint32_t(bucket)].push_back(file);
    }
    return buckets;
}

template<typename T>
void appendFile(const fs::path& file, std::vector<T>& items) {
    auto bytes = fs::file_size(file);
    auto start = items.size();
    if (bytes % sizeof(T) || bytes / sizeof(T) > UINT32_MAX - start)
        throw runtime_error("Invalid spool size: " + file.string());
    if (!bytes) return;
    items.resize(start + bytes / sizeof(T));
    std::ifstream stream(file, std::ios::binary);
    if (!stream.read(reinterpret_cast<char*>(items.data() + start), bytes) || stream.peek() != EOF)
        throw runtime_error("Cannot read spool: " + file.string());
}

struct Path {
    uint32_t length = 0;
    unsigned starts = 0; // one bit per orientation
};
using Paths = std::unordered_map<uint32_t, Path>;

Paths loadLengths(sqlite3* db, const fs::path& dir) {
    Paths paths;
    Statement query(db, "SELECT handle FROM Paths");
    int rc;
    while ((rc = sqlite3_step(query.stmt)) == SQLITE_ROW) {
        auto id = sqlite3_column_int64(query.stmt, 0);
        if (id < 0 || id > INT32_MAX) throw runtime_error("Unsupported path handle");
        paths.emplace(uint32_t(id), Path{});
    }
    if (rc != SQLITE_DONE) throw runtime_error(sqlite3_errmsg(db));

    std::vector<Length> lengths;
    appendFile(dir / "lengths.bin", lengths);
    if (lengths.empty() || lengths.size() != paths.size()) throw runtime_error("Missing path lengths");
    Statement insert(db, "INSERT INTO eg3_path_lengths(path_handle,length_bp) VALUES(?,?)");
    for (auto entry : lengths) {
        auto it = paths.find(entry.handle);
        if (it == paths.end() || it->second.length || !entry.bp)
            throw runtime_error("Invalid or duplicate path length for " + std::to_string(entry.handle));
        it->second.length = entry.bp;
        insert.insert(entry.handle, sqlite3_bind_int64(insert.stmt, 2, entry.bp));
    }
    return paths;
}

unsigned width(uint32_t n) {
    return 1 + (n > 255) + (n > 65535) + (n > 16777215);
}

void put(uint8_t*& out, uint32_t value, unsigned bytes) {
    for (unsigned i = 0; i < bytes; ++i) {
        *out++ = uint8_t(value);
        value >>= 8;
    }
}

// Widths and bp base follow decodePathAnchors in gbz/codec.ts. Round-trip
// every entry before binding its blob, without another random SQL lookup.
void encode(const Anchor* rows, uint32_t count, std::vector<uint8_t>& blob) {
    uint32_t lo = UINT32_MAX, hi = 0, maxSeq = 0;
    for (uint32_t i = 0; i < count; ++i) {
        if (i && rows[i-1].offset >= rows[i].offset)
            throw runtime_error("Duplicate visit on node " + std::to_string(rows[i].handle));
        lo = std::min(lo, rows[i].bp);
        hi = std::max(hi, rows[i].bp);
        maxSeq = std::max(maxSeq, rows[i].sequence);
    }
    // Use a zero base when the savings do not pay for a longer varint.
    unsigned extra = 0;
    for (auto n = lo; n >= 128; n >>= 7) ++extra;
    if (count * (width(hi) - width(hi - lo)) <= extra) {
        lo = 0;
        extra = 0;
    }
    auto nw = width(rows[count-1].offset), sw = width(maxSeq), dw = width(hi - lo);
    blob.resize(4 + extra + count * (nw + sw + dw));
    auto out = blob.data();
    put(out, count, 2);
    *out++ = uint8_t((nw - 1) | ((sw - 1) << 2) | ((dw - 1) << 4));
    auto base = lo;
    while (base >= 128) {
        *out++ = uint8_t(base | 128);
        base >>= 7;
    }
    *out++ = uint8_t(base);
    for (uint32_t i = 0; i < count; ++i) {
        put(out, rows[i].offset, nw);
        put(out, rows[i].sequence, sw);
        put(out, rows[i].bp - lo, dw);
    }

    const uint8_t* in = blob.data();
    auto read = [&](unsigned n) {
        uint32_t value = 0;
        for (unsigned b = 0; b < n; ++b) value |= uint32_t(*in++) << (8 * b);
        return value;
    };
    if (read(2) != count) throw runtime_error("Anchor count overflow");
    auto widths = *in++;
    uint32_t decodedBase = 0;
    unsigned shift = 0;
    do {
        decodedBase |= uint32_t(*in & 127) << shift;
        shift += 7;
    } while (*in++ & 128);
    for (uint32_t i = 0; i < count; ++i) {
        if (read(1 + (widths & 3)) != rows[i].offset ||
            read(1 + ((widths >> 2) & 3)) != rows[i].sequence ||
            decodedBase + read(1 + (widths >> 4)) != rows[i].bp)
            throw runtime_error("Anchor encoding mismatch");
    }
    if (in != out || out != blob.data() + blob.size()) throw runtime_error("Invalid anchor blob length");
}

struct Stats { uint64_t anchors = 0, nodes = 0, bytes = 0; };

void pack(sqlite3* db, const fs::path& dir) {
    const auto start = Clock::now();
    auto last = start;
    std::string expectedText;
    std::ifstream countFile(dir / "anchor_count.txt");
    if (!(countFile >> expectedText)) throw runtime_error("Missing anchor_count.txt");
    if (!(countFile >> std::ws).eof()) throw runtime_error("Invalid anchor_count.txt");
    auto expected = number(expectedText);
    auto buckets = findBuckets(dir);
    execute(db, "PRAGMA trusted_schema=OFF; PRAGMA cache_size=-32768; BEGIN IMMEDIATE");
    Statement empty(db, "SELECT 1 WHERE EXISTS(SELECT 1 FROM eg3_anchors) "
                        "OR EXISTS(SELECT 1 FROM eg3_path_lengths)");
    if (sqlite3_step(empty.stmt) != SQLITE_DONE) throw runtime_error("Expected empty path index tables");
    auto paths = loadLengths(db, dir);
    Statement insert(db, "INSERT INTO eg3_anchors(handle,path_handles) VALUES(?,?)");
    Stats stats;
    std::vector<uint32_t> starts(BUCKET_SIZE);
    std::vector<Anchor> rows, ordered;
    std::vector<uint8_t> blob;
    for (const auto& [bucket, files] : buckets) {
        rows.clear();
        for (const auto& file : files) appendFile(file, rows);
        // Counting sort by node in this bounded range, then sort only the
        // (usually very few) visits sharing a node by their GBWT offsets.
        std::fill(starts.begin(), starts.end(), 0);
        for (const auto& row : rows) {
            if (row.handle < 2 || (row.handle >> BUCKET_BITS) != bucket)
                throw runtime_error("Node in wrong bucket: " + std::to_string(row.handle));
            auto it = paths.find(row.sequence >> 1);
            if (it == paths.end() || row.bp >= it->second.length)
                throw runtime_error("Invalid anchor on sequence " + std::to_string(row.sequence));
            if (row.bp == 0) {
                unsigned bit = 1u << (row.sequence & 1);
                if (it->second.starts & bit) throw runtime_error("Duplicate first path position");
                it->second.starts |= bit;
            }
            auto& n = starts[row.handle & (BUCKET_SIZE - 1)];
            if (++n > 65535) throw runtime_error("Too many anchors on node " + std::to_string(row.handle));
        }
        std::partial_sum(starts.begin(), starts.end(), starts.begin());
        ordered.resize(rows.size());
        for (const auto& row : rows) ordered[--starts[row.handle & (BUCKET_SIZE - 1)]] = row;
        for (uint32_t i = 0; i < BUCKET_SIZE; ++i) {
            auto begin = starts[i], end = i + 1 < BUCKET_SIZE ? starts[i+1] : uint32_t(rows.size());
            if (begin == end) continue;
            auto first = ordered.data() + begin;
            if (end - begin > 1) {
                std::sort(first, ordered.data() + end, [](const Anchor& a, const Anchor& b) {
                    return a.offset < b.offset;
                });
            }
            encode(first, end - begin, blob);
            insert.insert(first->handle, sqlite3_bind_blob(insert.stmt, 2, blob.data(),
                                                           int(blob.size()), SQLITE_TRANSIENT));
            ++stats.nodes;
            stats.bytes += blob.size();
        }
        stats.anchors += rows.size();
        auto now = Clock::now();
        if (now - last > std::chrono::seconds(5)) {
            std::cerr << "Packed " << stats.anchors << " / " << expected << " anchors\n";
            last = now;
        }
    }
    if (stats.anchors != expected) throw runtime_error("Spool anchor count differs from walk");
    for (const auto& [id, path] : paths) {
        if (path.starts != 3) throw runtime_error("Missing path orientation for " + std::to_string(id));
    }
    execute(db, "COMMIT");
    auto seconds = std::chrono::duration<double>(Clock::now() - start).count();
    std::cout << "{\"paths\":" << paths.size() << ",\"anchors\":" << stats.anchors
              << ",\"nodes\":" << stats.nodes << ",\"blobBytes\":" << stats.bytes
              << ",\"seconds\":" << seconds << "}\n";
}

int main(int argc, char** argv) {
    try {
        if (argc != 3) throw runtime_error("Usage: pack TEMP_DB SPOOL_DIR");
        const uint32_t one = 1;
        if (*reinterpret_cast<const uint8_t*>(&one) != 1) throw runtime_error("Requires little-endian data");
        sqlite3* raw = nullptr;
        auto status = sqlite3_open_v2(argv[1], &raw, SQLITE_OPEN_READWRITE, nullptr);
        std::unique_ptr<sqlite3, decltype(&sqlite3_close)> db(raw, sqlite3_close);
        if (status != SQLITE_OK) throw runtime_error("Cannot open temporary database");
        // Closing an uncommitted connection rolls back all inserts on error.
        pack(db.get(), argv[2]);
        return 0;
    } catch (const std::exception& error) {
        std::cerr << "pack: " << error.what() << "\n";
        return 1;
    }
}
