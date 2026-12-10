#pragma once
// JSON echange avec l'API (portable, teste sur l'hote contre le vrai backend) :
//  - champs d'une mesure attendus par web/server/validation.js (readingFromDevice) ;
//  - corps de POST /gateway/sync construit par le MASTER.
#include <stddef.h>
#include <stdint.h>

#include "mesh_nodes.h"

namespace core {

// Ecriture JSON bornee dans un tampon fixe (pas de document intermediaire).
class JsonOut {
 public:
  JsonOut(char* buffer, size_t size);
  void put(const char* fmt, ...)
#if defined(__GNUC__)
      __attribute__((format(printf, 2, 3)))
#endif
      ;
  size_t length() const { return len_; }
  bool overflow() const { return overflow_; }
  size_t mark() const { return len_; }
  void rewind(size_t mark);

 private:
  char* buffer_;
  size_t size_;
  size_t len_ = 0;
  bool overflow_ = false;
};

// Champs `"temperature":..,"humidity":..,...` (sans accolades). Sonde en
// defaut : temperature/humidity a null (jamais de 0 fictif).
// compact : booleens faux omis (enregistrements du journal).
size_t readingFields(const CompactReading& r, char* out, size_t size, bool compact = false);

constexpr size_t kRecordMaxJson = 700;     // borne d'un enregistrement compact
constexpr size_t kUpdatesReserve = 4096;   // etats de commande (24 au plus)

struct SyncBodyResult {
  size_t records = 0;       // enregistrements inclus
  size_t recordLimit = 0;   // maximum autorise pour ce cycle (place restante)
  bool ok = false;          // false : tampon trop petit, ne rien accuser
};

// Construit le corps de POST /gateway/sync et remplit `plan` (a confirmer par
// MasterCore::uploadSucceeded apres reponse du serveur).
SyncBodyResult buildSyncBody(MasterCore& master, const MacAddr& self, const CompactReading& ownLive,
                             const char* fwVersion, size_t maxRecords, MasterCore::UploadPlan& plan, char* buffer,
                             size_t size,
                             int wifiRssi = 0);  // force du Wi-Fi du MASTER (dBm, 0 = inconnue)

}  // namespace core
