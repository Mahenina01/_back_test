#pragma once
// Execution unifiee des commandes de la couveuse locale, quelle que soit leur
// origine (serveur via le MASTER, MASTER pour un SLAVE, page web locale).
// Regles de validation identiques a software/server/validation.js (COMMAND_RULES).
#include <Arduino.h>

#include "core/mesh_nodes.h"

namespace Commands {

class LocalIncubator : public core::IExecutor, public core::IReadingSource {
 public:
  core::CmdResult execute(core::Actuator actuator, const char* action, uint8_t& detail) override;
  core::CmdResult poll(uint8_t& detail) override;
  core::CompactReading reading() override;

 private:
  bool turnPending_ = false;
  bool turnStarted_ = false;
  uint32_t turnRequestedMs_ = 0;
  uint32_t turnEpochBefore_ = 0;
  int8_t turnDirBefore_ = 0;
};

extern LocalIncubator incubator;

}  // namespace Commands
