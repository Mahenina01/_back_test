#pragma once
// Journal local en anneau (portable) : chaque module enregistre ses mesures
// en flash et ne les oublie qu'une fois confirmees par le serveur (ackedSeq).
//
// - L'enregistrement de sequence s occupe l'emplacement (s - 1) % capacite.
// - Deux copies de l'en-tete (A/B) avec numero de generation et CRC : une
//   coupure de courant pendant une ecriture laisse toujours une copie valide.
// - Chaque emplacement porte sa sequence et un CRC : un emplacement corrompu
//   est ignore au lieu d'etre transmis.
// - Anneau plein : le plus ancien est ecrase ; s'il n'etait pas encore
//   confirme, il est compte dans lost().
// - L'identifiant de journal est tire au hasard a la creation : apres un
//   effacement de la flash, les sequences repartent de 1 sans etre prises
//   pour des doublons par le serveur.
#include <stddef.h>
#include <stdint.h>

namespace core {

class Storage {
 public:
  virtual ~Storage() {}
  virtual bool read(uint32_t offset, void* buffer, size_t len) = 0;
  virtual bool write(uint32_t offset, const void* buffer, size_t len) = 0;
  virtual bool flush() { return true; }
};

uint32_t crc32(const uint8_t* data, size_t len, uint32_t seed = 0);

class RecordRing {
 public:
  static constexpr uint16_t kMaxRecordLen = 64;

  // Charge le journal existant, ou en cree un nouveau (identifiant freshJournalId).
  bool begin(Storage* storage, uint32_t capacity, uint16_t recordLen, uint32_t freshJournalId);
  bool append(const uint8_t* record, uint32_t* seqOut = nullptr);
  bool readBySeq(uint32_t seq, uint8_t* record) const;
  // Confirme tous les enregistrements jusqu'a upTo inclus (persistance differee).
  void ack(uint32_t upTo);
  bool persist();  // ecrit l'en-tete si modifie

  bool ready() const { return storage_ != nullptr; }
  uint32_t journalId() const { return journalId_; }
  uint32_t headSeq() const { return nextSeq_ - 1; }          // 0 si vide
  uint32_t oldestSeq() const { return nextSeq_ - count_; }    // valide si count() > 0
  uint32_t ackedSeq() const { return ackedSeq_; }
  uint32_t pending() const { return headSeq() - ackedSeq_; }
  uint32_t count() const { return count_; }
  uint32_t capacity() const { return capacity_; }
  uint32_t lost() const { return lost_; }
  bool dirty() const { return dirty_; }

  static uint32_t fileSize(uint32_t capacity, uint16_t recordLen);

 private:
  struct Header {
    uint32_t generation;
    uint32_t journalId;
    uint32_t capacity;
    uint16_t recordLen;
    uint32_t nextSeq;
    uint32_t count;
    uint32_t ackedSeq;
    uint32_t lost;
  };
  bool loadHeader(uint32_t offset, Header& h) const;
  bool writeHeader();
  uint32_t slotOffset(uint32_t seq) const;
  uint32_t slotSize() const { return 4u + recordLen_ + 4u; }

  Storage* storage_ = nullptr;
  uint32_t capacity_ = 0;
  uint16_t recordLen_ = 0;
  uint32_t journalId_ = 0;
  uint32_t generation_ = 0;
  uint32_t nextSeq_ = 1;
  uint32_t count_ = 0;
  uint32_t ackedSeq_ = 0;
  uint32_t lost_ = 0;
  bool dirty_ = false;
};

}  // namespace core
