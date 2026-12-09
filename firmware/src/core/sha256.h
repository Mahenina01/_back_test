#pragma once
// SHA-256 / HMAC-SHA256 portables (sans dependance Arduino) : utilises pour
// authentifier les trames ESP-NOW et testables sur l'ordinateur hote.
#include <stddef.h>
#include <stdint.h>

namespace core {

class Sha256 {
 public:
  Sha256();
  void update(const uint8_t* data, size_t len);
  void finish(uint8_t out[32]);

 private:
  void block(const uint8_t* chunk);
  uint32_t state_[8];
  uint64_t bitLength_;
  uint8_t buffer_[64];
  size_t bufferLen_;
};

// HMAC-SHA256 sur la concatenation de plusieurs fragments.
struct Fragment {
  const uint8_t* data;
  size_t len;
};
void hmacSha256(const uint8_t* key, size_t keyLen, const Fragment* parts, size_t count, uint8_t out[32]);

// Comparaison en temps constant.
bool constantTimeEqual(const uint8_t* a, const uint8_t* b, size_t len);

}  // namespace core
