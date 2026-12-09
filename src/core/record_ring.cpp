#include "record_ring.h"

#include <string.h>

namespace core {

static constexpr uint32_t kRingMagic = 0x314E524A;  // "JRN1"
static constexpr uint32_t kHeaderSlot = 64;          // deux copies : [0, 64) et [64, 128)
static constexpr uint32_t kDataOffset = 2 * kHeaderSlot;
static constexpr size_t kHeaderBytes = 40;

uint32_t crc32(const uint8_t* data, size_t len, uint32_t seed) {
  uint32_t crc = ~seed;
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (int k = 0; k < 8; k++) crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
  }
  return ~crc;
}

static void put32(uint8_t* p, uint32_t v) {
  p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); p[2] = (uint8_t)(v >> 16); p[3] = (uint8_t)(v >> 24);
}
static uint32_t get32(const uint8_t* p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

uint32_t RecordRing::fileSize(uint32_t capacity, uint16_t recordLen) {
  return kDataOffset + capacity * (4u + recordLen + 4u);
}

bool RecordRing::loadHeader(uint32_t offset, Header& h) const {
  uint8_t raw[kHeaderBytes];
  if (!storage_->read(offset, raw, sizeof(raw))) return false;
  if (get32(raw) != kRingMagic) return false;
  if (crc32(raw, kHeaderBytes - 4) != get32(raw + kHeaderBytes - 4)) return false;
  h.generation = get32(raw + 4);
  h.journalId = get32(raw + 8);
  h.capacity = get32(raw + 12);
  h.recordLen = (uint16_t)get32(raw + 16);
  h.nextSeq = get32(raw + 20);
  h.count = get32(raw + 24);
  h.ackedSeq = get32(raw + 28);
  h.lost = get32(raw + 32);
  return h.nextSeq >= 1 && h.count <= h.capacity && h.count <= h.nextSeq - 1 && h.ackedSeq <= h.nextSeq - 1;
}

bool RecordRing::writeHeader() {
  generation_++;
  uint8_t raw[kHeaderBytes] = {};
  put32(raw, kRingMagic);
  put32(raw + 4, generation_);
  put32(raw + 8, journalId_);
  put32(raw + 12, capacity_);
  put32(raw + 16, recordLen_);
  put32(raw + 20, nextSeq_);
  put32(raw + 24, count_);
  put32(raw + 28, ackedSeq_);
  put32(raw + 32, lost_);
  put32(raw + kHeaderBytes - 4, crc32(raw, kHeaderBytes - 4));
  // Alternance A/B : la copie precedente reste valide si cette ecriture est interrompue.
  const uint32_t offset = (generation_ & 1u) ? 0 : kHeaderSlot;
  if (!storage_->write(offset, raw, sizeof(raw)) || !storage_->flush()) return false;
  dirty_ = false;
  return true;
}

bool RecordRing::begin(Storage* storage, uint32_t capacity, uint16_t recordLen, uint32_t freshJournalId) {
  if (!storage || capacity == 0 || recordLen == 0 || recordLen > kMaxRecordLen) return false;
  storage_ = storage;
  Header a = {}, b = {};
  const bool okA = loadHeader(0, a);
  const bool okB = loadHeader(kHeaderSlot, b);
  const Header* best = nullptr;
  if (okA && okB) best = (a.generation >= b.generation) ? &a : &b;
  else if (okA) best = &a;
  else if (okB) best = &b;

  if (best && best->capacity == capacity && best->recordLen == recordLen) {
    capacity_ = capacity;
    recordLen_ = recordLen;
    journalId_ = best->journalId;
    generation_ = best->generation;
    nextSeq_ = best->nextSeq;
    count_ = best->count;
    ackedSeq_ = best->ackedSeq;
    lost_ = best->lost;
    dirty_ = false;
    return true;
  }
  // Journal absent, illisible ou de format different : nouveau journal.
  capacity_ = capacity;
  recordLen_ = recordLen;
  journalId_ = freshJournalId;
  generation_ = 0;
  nextSeq_ = 1;
  count_ = 0;
  ackedSeq_ = 0;
  lost_ = 0;
  if (!writeHeader() || !writeHeader()) {  // initialise les deux copies
    storage_ = nullptr;
    return false;
  }
  return true;
}

uint32_t RecordRing::slotOffset(uint32_t seq) const {
  return kDataOffset + ((seq - 1) % capacity_) * slotSize();
}

bool RecordRing::append(const uint8_t* record, uint32_t* seqOut) {
  if (!storage_) return false;
  const uint32_t seq = nextSeq_;
  uint8_t slot[4 + kMaxRecordLen + 4];
  put32(slot, seq);
  memcpy(slot + 4, record, recordLen_);
  put32(slot + 4 + recordLen_, crc32(slot, 4u + recordLen_));
  if (!storage_->write(slotOffset(seq), slot, slotSize())) return false;

  if (count_ == capacity_) {
    const uint32_t overwritten = nextSeq_ - count_;  // le plus ancien
    if (overwritten > ackedSeq_) {
      lost_++;
      ackedSeq_ = overwritten;  // il ne pourra plus etre transmis
    }
  } else {
    count_++;
  }
  nextSeq_++;
  if (!writeHeader()) return false;
  if (seqOut) *seqOut = seq;
  return true;
}

bool RecordRing::readBySeq(uint32_t seq, uint8_t* record) const {
  if (!storage_ || count_ == 0 || seq < oldestSeq() || seq > headSeq()) return false;
  uint8_t slot[4 + kMaxRecordLen + 4];
  if (!storage_->read(slotOffset(seq), slot, slotSize())) return false;
  if (get32(slot) != seq) return false;
  if (crc32(slot, 4u + recordLen_) != get32(slot + 4 + recordLen_)) return false;
  memcpy(record, slot + 4, recordLen_);
  return true;
}

void RecordRing::ack(uint32_t upTo) {
  if (upTo > headSeq()) upTo = headSeq();
  if (upTo > ackedSeq_) {
    ackedSeq_ = upTo;
    dirty_ = true;
  }
}

bool RecordRing::persist() {
  if (!storage_ || !dirty_) return true;
  return writeHeader();
}

}  // namespace core
