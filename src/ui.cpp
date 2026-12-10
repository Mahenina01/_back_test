// Ecran tactile ILI9341 320x240 (paysage) : theme clair, polices FreeSansBold,
// grandes zones tactiles. Uniquement l'affichage et la saisie : la regulation,
// les capteurs, les relais et les communications restent dans leurs modules.
#include <TFT_eSPI.h>
#include <Preferences.h>
#include <WiFi.h>
#include <math.h>
#include "ui.h"
#include "config.h"
#include "core.h"
#include "settings.h"
#include "sensors.h"
#include "control.h"
#include "turner.h"
#include "alarms.h"
#include "net.h"
#include "wifi_config.h"
#include "identity.h"
#include "profile.h"

// ---------------------------------------------------------------- Theme (maquette)
// Fond blanc encadre de bleu clair, cartes bleu ciel, valeurs en bleu,
// boutons de navigation (Menu, Retour) jaunes.
#define COL(r, g, b) ((((r) & 0xF8) << 8) | (((g) & 0xFC) << 3) | ((b) >> 3))
#define C_BG        COL(255, 255, 255)  // fond blanc
#define C_FRAME     COL(150, 220, 244)  // cadre de l'ecran
#define C_CARD      COL(236, 249, 254)  // cartes et boutons secondaires (bleu tres clair)
#define C_LINE      COL(186, 230, 246)  // bordures
#define C_INK       COL(40, 52, 66)     // titres
#define C_SOFT      COL(96, 110, 126)   // libelles
#define C_MUTED     COL(170, 178, 188)  // etat OFF / inactif
#define C_TRACK     COL(225, 240, 248)  // fond des interrupteurs
#define C_BLUE      COL(20, 121, 201)   // valeurs et action principale
#define C_BLUE_DK   COL(14, 84, 150)
#define C_BLUE_LT   COL(221, 243, 252)  // cartes principales
#define C_BLUE_BD   COL(143, 214, 240)
#define C_TEAL      COL(30, 170, 220)   // humidite, point d'acces
#define C_TEAL_LT   COL(221, 243, 252)
#define C_YELLOW    COL(253, 226, 140)  // Menu / Retour
#define C_ORANGE    COL(230, 112, 10)
#define C_ORANGE_LT COL(255, 238, 222)
#define C_AMBER     COL(242, 168, 5)
#define C_AMBER_LT  COL(255, 245, 210)
#define C_RED       COL(212, 44, 44)
#define C_RED_LT    COL(253, 230, 230)
#define C_GREEN     COL(29, 179, 107)
#define C_WHITE     COL(255, 255, 255)
#define C_SLEEP     COL(80, 86, 100)    // veille : ecran sombre

static constexpr int HEADER_H = 34;

namespace Ui {

static TFT_eSPI tft;

enum Scr : uint8_t { S_DASH, S_MENU, S_TEMP, S_HUM, S_TURN, S_WATER, S_RTC, S_WIFI, S_WIFI_SETUP, S_ALARM, S_INFO, S_SLEEP,
                     S_CYCLE, S_PROFILES, S_PROF_EDIT };
static Scr scr = S_DASH;
static Scr backTo = S_MENU;  // Temperature / Humidite / Reservoir ouverts depuis le Dashboard ou le menu

static uint32_t lastActivity = 0, lastTick = 0, lastPoll = 0, pressMs = 0, repMs = 0, confirmUntil = 0;
static bool wasT = false, repeatable = false, dirty = false;
static bool profEdited = false;  // profil actif modifie (ecran Modifier le profil)
static uint16_t tx = 0, ty = 0;
static uint16_t cal[5];
static char wifiEditSsid[33];
static char wifiEditPassword[64];
static bool wifiEditAp = false;  // editeur : point d'acces de la couveuse (sinon Wi-Fi de la ferme)
static bool wifiPasswordSelected = false;
static uint8_t wifiKeyboardMode = 0;
static const char* wifiSaveError = nullptr;

// ---------------------------------------------------------------- Polices
// Polices integrees (2 = 16 px, 4 = 26 px, 6 = chiffres 48 px) et polices
// grasses FreeSansBold (LOAD_GFXFF) pour les titres, valeurs et boutons.
enum : uint8_t { F_SMALL = 2, F_NUM = 4, F_BIGNUM = 6, F_BODY = 20, F_MED, F_LARGE, F_HUGE };

static uint8_t useFont(uint8_t f) {
  switch (f) {
    case F_BODY:  tft.setFreeFont(&FreeSansBold9pt7b);  return 1;
    case F_MED:   tft.setFreeFont(&FreeSansBold12pt7b); return 1;
    case F_LARGE: tft.setFreeFont(&FreeSansBold18pt7b); return 1;
    case F_HUGE:  tft.setFreeFont(&FreeSansBold24pt7b); return 1;
    default:      tft.setFreeFont(nullptr);             return f;
  }
}
static int tw(const char* s, uint8_t f) { return tft.textWidth(s, useFont(f)); }
static uint8_t smaller(uint8_t f) {
  switch (f) {
    case F_HUGE:  return F_LARGE;
    case F_LARGE: return F_MED;
    case F_MED:   return F_BODY;
    case F_BODY:  return F_SMALL;
    default:      return 0;
  }
}
// Plus grande police (a partir de f) dont le texte tient dans maxW pixels.
static uint8_t fit(const char* s, uint8_t f, int maxW) {
  for (;;) {
    if (tw(s, f) <= maxW) return f;
    const uint8_t next = smaller(f);
    if (!next) return f;
    f = next;
  }
}
// Texte sans fond (zone deja peinte).
static void putT(const char* s, int x, int y, uint8_t f, uint16_t fg, uint8_t datum = TL_DATUM) {
  const uint8_t n = useFont(f);
  tft.setTextDatum(datum);
  tft.setTextPadding(0);
  tft.setTextColor(fg);
  tft.drawString(s, x, y, n);
}
// Texte avec fond (efface l'ancien contenu).
static void put(const char* s, int x, int y, uint8_t f, uint16_t fg, uint16_t bg, uint8_t datum = TL_DATUM, int pad = 0) {
  const uint8_t n = useFont(f);
  tft.setTextDatum(datum);
  tft.setTextPadding(pad);
  tft.setTextColor(fg, bg);
  tft.drawString(s, x, y, n);
  tft.setTextPadding(0);
}

// Raccourcit s (point final) pour qu'il tienne dans maxW pixels.
static void clip(char* s, size_t cap, uint8_t f, int maxW) {
  if (tw(s, f) <= maxW) return;
  char tmp[48] = "";
  size_t n = strlen(s);
  while (n > 1) {
    size_t i = n - 1;
    while (i > 0 && ((uint8_t)s[i] & 0xC0) == 0x80) i--;  // debut du dernier caractere UTF-8
    s[i] = '\0';
    n = i;
    snprintf(tmp, sizeof tmp, "%s.", s);
    if (tw(tmp, f) <= maxW) break;
  }
  strlcpy(s, tmp, cap);
}

#define NCACHE 32
static char cacheS[NCACHE][40];
static uint16_t cacheC[NCACHE];
static void cacheClear() { memset(cacheS, 0, sizeof cacheS); memset(cacheC, 0, sizeof cacheC); }
static bool changed(uint8_t id, const char* s, uint16_t fg) {
  if (cacheC[id] == fg && strncmp(cacheS[id], s, 39) == 0) return false;
  strncpy(cacheS[id], s, 39);
  cacheS[id][39] = 0;
  cacheC[id] = fg;
  return true;
}

// Texte rafraichi : redessine seulement si le contenu ou la couleur change.
static void txt(uint8_t id, const char* s, int x, int y, uint8_t font, uint16_t fg, int pad,
                uint8_t datum = TL_DATUM, uint16_t bg = C_BG) {
  if (id < NCACHE && !changed(id, s, fg)) return;
  put(s, x, y, pad > 0 ? fit(s, font, pad) : font, fg, bg, datum, pad);
}

// ---------------------------------------------------------------- Formes et boutons
struct Btn { int16_t x, y, w, h; const char* label; uint16_t bg, fg; };

// Elements dessines a l'ecran (pour le retour visuel au toucher).
struct Drawn { int16_t x, y, w, h, r; uint16_t fill, border; };
static Drawn drawn[56];
static uint8_t nDrawn = 0;
static uint32_t drawGen = 0;  // change a chaque ecran redessine en entier

static void remember(int x, int y, int w, int h, int r, uint16_t fill, uint16_t border) {
  Drawn d;
  d.x = x; d.y = y; d.w = w; d.h = h; d.r = r; d.fill = fill; d.border = border;
  for (uint8_t i = 0; i < nDrawn; i++)
    if (drawn[i].x == x && drawn[i].y == y) { drawn[i] = d; return; }
  if (nDrawn < sizeof(drawn) / sizeof(drawn[0])) drawn[nDrawn++] = d;
}
static const Drawn* findDrawn(int x, int y) {
  for (uint8_t i = 0; i < nDrawn; i++)
    if (drawn[i].x == x && drawn[i].y == y) return &drawn[i];
  return nullptr;
}

static void panel(int x, int y, int w, int h, int r, uint16_t fill, uint16_t border, uint16_t bg) {
  tft.fillSmoothRoundRect(x, y, w, h, r, border, bg);
  if (border != fill) tft.fillSmoothRoundRect(x + 1, y + 1, w - 2, h - 2, r - 1, fill, border);
  remember(x, y, w, h, r, fill, border);
}

static void resetScreen(uint16_t bg) {
  useFont(F_SMALL);
  tft.fillScreen(bg);
  cacheClear();
  nDrawn = 0;
  drawGen++;
}

static uint16_t edge(uint16_t fill) { return fill == C_CARD ? C_LINE : fill == C_YELLOW ? C_YELLOW : fill; }

static void frame() {
  tft.drawRoundRect(0, 0, 320, 240, 8, C_FRAME);
  tft.drawRoundRect(1, 1, 318, 238, 7, C_FRAME);
}

static void drawBtn(const Btn& b, const char* label = nullptr) {
  const char* l = label ? label : b.label;
  panel(b.x, b.y, b.w, b.h, b.h < 24 ? 5 : 9, b.bg, edge(b.bg), C_BG);
  const uint8_t f = fit(l, b.h >= 30 ? F_MED : b.h >= 20 ? F_BODY : F_SMALL, b.w - 10);
  putT(l, b.x + b.w / 2, b.y + b.h / 2, f, b.fg, MC_DATUM);
}

static void dynBtn(uint8_t id, const Btn& b, const char* label) {
  if (!changed(id, label, b.bg)) return;
  drawBtn(b, label);
}

// Retour visuel : anneau autour de l'element touche tant que le doigt reste pose.
static Btn lastHit;
static bool lastHitValid = false;
static bool flashOn = false;
static int16_t flashX = 0, flashY = 0;
static uint32_t flashGen = 0;

static bool hit(const Btn& b, int x, int y, int pad = 0) {
  const bool in = x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;
  if (in) { lastHit = b; lastHitValid = true; }
  return in;
}
static bool light(uint16_t c) {
  const int r = (c >> 11) << 3, g = ((c >> 5) & 0x3F) << 2, b = (c & 0x1F) << 3;
  return r * 3 + g * 6 + b > 1900;
}
static void ring(const Drawn& d, bool on) {
  const uint16_t hi = light(d.fill) ? C_BLUE : C_INK;
  tft.drawRoundRect(d.x, d.y, d.w, d.h, d.r, on ? hi : d.border);
  tft.drawRoundRect(d.x + 1, d.y + 1, d.w - 2, d.h - 2, d.r - 1, on ? hi : d.fill);
  tft.drawRoundRect(d.x + 2, d.y + 2, d.w - 4, d.h - 4, max(1, d.r - 2), on ? hi : d.fill);
}

// ---------------------------------------------------------------- Icones
typedef void (*IconFn)(int cx, int cy, int r, uint16_t c, uint16_t bg);

static void icDrop(int cx, int cy, int r, uint16_t c, uint16_t) {
  const int w = (r * 3) / 4;
  tft.fillTriangle(cx, cy - r, cx - w, cy + r / 5, cx + w, cy + r / 5, c);
  tft.fillCircle(cx, cy + r / 4, w, c);
}
static void icEgg(int cx, int cy, int r, uint16_t c, uint16_t) { tft.fillEllipse(cx, cy, (r * 3) / 4, r, c); }
static void icTherm(int cx, int cy, int r, uint16_t c, uint16_t bg) {
  tft.fillRoundRect(cx - 3, cy - r, 7, r + r / 2, 3, c);
  tft.fillCircle(cx, cy + r / 2 + 1, r / 2 + 1, c);
  tft.drawFastVLine(cx, cy - r + 3, r - 2, bg);
}
static void icWifi(int cx, int cy, int r, uint16_t c, uint16_t bg) {
  tft.fillSmoothCircle(cx, cy, 2, c, bg);
  for (int k = 1; k <= 3; k++) {
    const int ro = 3 + (k * (r - 3)) / 3;
    tft.drawArc(cx, cy, ro, ro - 2, 135, 225, c, bg, true);  // 180 = vers le haut
  }
}
static void icBell(int cx, int cy, int r, uint16_t c, uint16_t) {
  const int w = (r * 2) / 3;
  tft.fillCircle(cx, cy - r / 3, w, c);
  tft.fillRect(cx - w, cy - r / 3, 2 * w + 1, w + 1, c);
  tft.fillRoundRect(cx - r, cy + r / 3, 2 * r + 1, 3, 1, c);
  tft.fillCircle(cx, cy + r / 3 + 5, 2, c);
  tft.fillRect(cx - 1, cy - r - 1, 3, 3, c);
}
static void icClock(int cx, int cy, int r, uint16_t c, uint16_t bg) {
  tft.fillSmoothCircle(cx, cy, r, c, bg);
  tft.fillSmoothCircle(cx, cy, r - 3, bg, c);
  tft.drawWideLine(cx, cy, cx, cy - r + 6, 2, c, bg);
  tft.drawWideLine(cx, cy, cx + r - 7, cy, 2, c, bg);
}
static void icGear(int cx, int cy, int r, uint16_t c, uint16_t bg) {
  for (int k = 0; k < 8; k++) {
    const float a = k * 0.785398f;
    tft.fillCircle(cx + (int)(cosf(a) * (r - 2)), cy + (int)(sinf(a) * (r - 2)), 3, c);
  }
  tft.fillCircle(cx, cy, r - 3, c);
  tft.fillCircle(cx, cy, r / 3, bg);
}
// Fleche circulaire : arc ouvert en haut a droite, pointe dans le sens horaire
// (drawArc : 0 deg en bas, sens horaire).
static void icTurn(int cx, int cy, int r, uint16_t c, uint16_t bg) {
  tft.drawArc(cx, cy, r, r - 3, 0, 200, c, bg, true);
  tft.drawArc(cx, cy, r, r - 3, 250, 360, c, bg, true);
  const int x = cx + (r * 34) / 100, y = cy - (r * 94) / 100 + 1;
  tft.fillTriangle(x + 7, y, x - 1, y - 6, x - 1, y + 6, c);
}
static void icList(int cx, int cy, int r, uint16_t c, uint16_t) {
  for (int i = -1; i <= 1; i++) {
    tft.fillCircle(cx - r + 2, cy + i * 8, 2, c);
    tft.fillRoundRect(cx - r + 8, cy + i * 8 - 1, 2 * r - 8, 3, 1, c);
  }
}
static void icTank(int cx, int cy, int r, uint16_t c, uint16_t) {
  tft.drawRoundRect(cx - r + 2, cy - r, 2 * r - 4, 2 * r, 4, c);
  tft.drawRoundRect(cx - r + 3, cy - r + 1, 2 * r - 6, 2 * r - 2, 3, c);
  tft.fillRect(cx - r + 6, cy, 2 * r - 12, r - 4, c);
}
static void icWarn(int cx, int cy, int, uint16_t c, uint16_t bg) {
  tft.fillTriangle(cx, cy - 9, cx - 10, cy + 8, cx + 10, cy + 8, c);
  tft.fillRect(cx - 1, cy - 3, 3, 7, bg);
  tft.fillRect(cx - 1, cy + 5, 3, 2, bg);
}
static void degree(int x, int y, int r, uint16_t c) {
  tft.drawCircle(x, y, r, c);
  tft.drawCircle(x, y, r - 1, c);
}

// Interrupteur ON/OFF (piste + curseur).
static void toggle(int x, int y, bool on, uint16_t onTrack, uint16_t onKnob, uint16_t bg) {
  tft.fillSmoothRoundRect(x, y, 34, 18, 9, on ? onTrack : C_TRACK, bg);
  tft.fillSmoothCircle(on ? x + 25 : x + 9, y + 9, 7, on ? onKnob : C_MUTED, on ? onTrack : C_TRACK);
}

// Bouton Point d'acces : etat reel (Net::apOn), turquoise quand il est ouvert.
static void drawApBtn(const Btn& b, bool on) {
  const uint16_t fill = on ? C_TEAL : C_CARD;
  panel(b.x, b.y, b.w, b.h, 10, fill, on ? C_TEAL : C_LINE, C_BG);
  const int cy = b.y + b.h / 2;
  icWifi(b.x + 20, cy + 7, 15, on ? C_WHITE : C_MUTED, fill);
  putT("POINT D'ACCES", b.x + 40, cy - 18, F_SMALL, on ? C_WHITE : C_SOFT);
  putT(on ? "ON" : "OFF", b.x + 40, cy - 1, F_MED, on ? C_WHITE : C_MUTED);
  toggle(b.x + b.w - 42, cy + 1, on, C_WHITE, C_TEAL, fill);
}

// ---------------------------------------------------------------- En-tete des ecrans
static void title(const char* t) {
  resetScreen(C_BG);
  frame();
  tft.fillSmoothRoundRect(8, 8, 5, 19, 2, C_BLUE, C_BG);
  put(t, 20, HEADER_H / 2, F_MED, C_INK, C_BG, ML_DATUM);
  tft.drawFastHLine(8, HEADER_H, 304, C_LINE);
}

// ---------------------------------------------------------------- Lignes de reglage (- valeur +)
enum RT : uint8_t { R_F, R_U8, R_U16, R_I, R_FAN };
struct Row { const char* label; void* p; RT type; float mn, mx, step; uint8_t dec; };

static int edDay, edMon, edYear, edHour, edMin;

static const Row ROWS_TEMP[] = {
  {"Consigne (C)",   &S.tempSet, R_F, 30.0f, 40.0f, 0.1f, 1},
  {"Hysteresis (C)", &S.tempHyst, R_F, 0.1f, 3.0f, 0.1f, 1},
  {"Kp",             &S.kp, R_F, 0.0f, 100.0f, 1.0f, 1},
  {"Ki",             &S.ki, R_F, 0.0f, 5.0f, 0.01f, 2},
  {"Kd",             &S.kd, R_F, 0.0f, 200.0f, 1.0f, 0},
};
static const Row ROWS_HUM[] = {
  {"Consigne (%)",   &S.humSet, R_F, 30.0f, 90.0f, 1.0f, 0},
  {"Hysteresis (%)", &S.humHyst, R_F, 1.0f, 15.0f, 1.0f, 0},
  {"Pompe max (s)",  &S.pumpMaxSec, R_U16, 10, 300, 5, 0},
  {"Ventilation",    &S.fanMode, R_FAN, 0, 2, 1, 0},
};
static const Row ROWS_TURN[] = {
  {"Intervalle (h)", &S.turnIntervalH, R_U8, 1, 24, 1, 0},  // meme plage que l'API (turn_interval)
};
static const Row ROWS_RTC[] = {
  {"Jour",   &edDay,  R_I, 1, 31, 1, 0},
  {"Mois",   &edMon,  R_I, 1, 12, 1, 0},
  {"Annee",  &edYear, R_I, 2024, 2099, 1, 0},
  {"Heure",  &edHour, R_I, 0, 23, 1, 0},
  {"Minute", &edMin,  R_I, 0, 59, 1, 0},
};

static const Row* rows = nullptr;
static uint8_t nrows = 0;
static int rowY0 = 40, rowPitch = 32;
static bool rowSave = true;

// Colonnes : libelle | valeur (alignee a droite en ROW_VAL_X) | - | +
static constexpr int ROW_VAL_X = 190, ROW_MINUS_X = 198, ROW_PLUS_X = 258, ROW_BTN_W = 54;

static void setRows(const Row* r, uint8_t n, int y0, int pitch, bool save) {
  rows = r; nrows = n; rowY0 = y0; rowPitch = pitch; rowSave = save;
}

static void rowVal(const Row& r, char* o, size_t n) {
  switch (r.type) {
    case R_F:   snprintf(o, n, "%.*f", r.dec, *(float*)r.p); break;
    case R_U8:  snprintf(o, n, "%u", *(uint8_t*)r.p); break;
    case R_U16: snprintf(o, n, "%u", *(uint16_t*)r.p); break;
    case R_I:   snprintf(o, n, "%d", *(int*)r.p); break;
    case R_FAN: { static const char* m[] = {"AUTO", "ON", "OFF"}; snprintf(o, n, "%s", m[*(uint8_t*)r.p % 3]); } break;
  }
}

static bool rowAdjust(const Row& r, int dir) {
  switch (r.type) {
    case R_F: {
      float f = powf(10.0f, r.dec);
      float v = constrain(*(float*)r.p + dir * r.step, r.mn, r.mx);
      v = roundf(v * f) / f;
      if (v == *(float*)r.p) return false;
      *(float*)r.p = v; return true;
    }
    case R_U8:  { int v = constrain((int)*(uint8_t*)r.p + dir * (int)r.step, (int)r.mn, (int)r.mx);
                  if (v == *(uint8_t*)r.p) return false; *(uint8_t*)r.p = v; return true; }
    case R_U16: { int v = constrain((int)*(uint16_t*)r.p + dir * (int)r.step, (int)r.mn, (int)r.mx);
                  if (v == *(uint16_t*)r.p) return false; *(uint16_t*)r.p = v; return true; }
    case R_I:   { int v = constrain(*(int*)r.p + dir * (int)r.step, (int)r.mn, (int)r.mx);
                  if (v == *(int*)r.p) return false; *(int*)r.p = v; return true; }
    case R_FAN: { *(uint8_t*)r.p = (*(uint8_t*)r.p + dir + 3) % 3; return true; }
  }
  return false;
}

static void refreshRows() {
  for (uint8_t i = 0; i < nrows; i++) {
    const int cy = rowY0 + i * rowPitch + rowPitch / 2;
    char b[16];
    rowVal(rows[i], b, sizeof b);
    txt(i, b, ROW_VAL_X, cy, F_MED, C_BLUE, 66, MR_DATUM);
  }
}

static Btn rowBtn(uint8_t i, int dir) {
  const int y = rowY0 + i * rowPitch;
  Btn b = {static_cast<int16_t>(dir < 0 ? ROW_MINUS_X : ROW_PLUS_X), static_cast<int16_t>(y + 2), ROW_BTN_W,
           static_cast<int16_t>(rowPitch - 4), dir < 0 ? "-" : "+",
           static_cast<uint16_t>(dir < 0 ? C_CARD : C_BLUE_LT), C_BLUE};
  return b;
}

static void drawRows() {
  for (uint8_t i = 0; i < nrows; i++) {
    const int y = rowY0 + i * rowPitch;
    if (i) tft.drawFastHLine(10, y, 180, C_LINE);
    put(rows[i].label, 12, y + rowPitch / 2, fit(rows[i].label, F_BODY, 116), C_INK, C_BG, ML_DATUM);
    drawBtn(rowBtn(i, -1));
    drawBtn(rowBtn(i, 1));
  }
  refreshRows();
}

static bool rowTouch(int x, int y) {
  for (uint8_t i = 0; i < nrows; i++) {
    const int ry = rowY0 + i * rowPitch;
    if (y < ry || y > ry + rowPitch) continue;
    const int dir = (x >= ROW_MINUS_X - 4 && x < ROW_PLUS_X - 3) ? -1 : (x >= ROW_PLUS_X - 3) ? 1 : 0;
    if (!dir) continue;
    hit(rowBtn(i, dir), x, y, 6);
    if (rowAdjust(rows[i], dir)) { if (rowSave) dirty = true; if (scr == S_PROF_EDIT) profEdited = true; refreshRows(); }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- Calibration tactile
static const char* calKey() {
  static char k[8];
  snprintf(k, sizeof k, "calr%d", UI_ROTATION);
  return k;
}

static bool loadCal() {
  Preferences p;
  if (!p.begin("touch", false)) return false;
  bool ok = p.isKey(calKey()) && p.getBytesLength(calKey()) == sizeof(cal);
  if (ok) p.getBytes(calKey(), cal, sizeof(cal));
  p.end();
  return ok;
}

// Calibration absente (carte neuve ou memoire entierement effacee) : la
// calibration par defaut ne correspond pas a l'ecran, chaque appui tomberait
// ailleurs. Le premier appui, ou qu'il soit, lance donc la calibration.
static bool calMissing = false;

// La calibration bloque la boucle principale (regulation comprise) jusqu'au
// dernier coin touche : chauffage, humidificateur, pompe et moteur coupes
// pendant ce temps. La regulation les reprend des la fin.
static void outputsSafe() {
  digitalWrite(PIN_HEATER, OUT_OFF);
  digitalWrite(PIN_HUMIDIFIER, OUT_OFF);
#if FEATURE_PUMP
  digitalWrite(PIN_PUMP, OUT_OFF);
#endif
  digitalWrite(PIN_MOTOR_IN1, OUT_OFF);
  digitalWrite(PIN_MOTOR_IN2, OUT_OFF);
}

static void runCal() {
  Core::wdtPause();
  outputsSafe();
  resetScreen(C_BG);
  put("Touchez les coins", 160, 120, F_MED, C_INK, C_BG, MC_DATUM);
  useFont(F_SMALL);
  tft.calibrateTouch(cal, C_BLUE, C_BG, 15);
  Preferences p;
  p.begin("touch", false);
  p.putBytes(calKey(), cal, sizeof(cal));
  p.end();
  tft.setTouch(cal);
  calMissing = false;
  Core::wdtResume();
}

// ---------------------------------------------------------------- Dashboard
//  0   [ Jour restant : 5   (o) Poule   13:21 / 12-12-26             [Menu] ]
//  36  [ Temperature           (therm) ] [ Humidite  Brumisateur : OFF  (eau) ]
//      [ 29,3 C                         ] [ 79 %                               ]
//      [ Consigne 37,8 C          [rg] ] [ Consigne 59 %                 [rg] ]
//  133 [ Chauffage ] [ Brassage ] [ Plateau ] [ Retournement ]
//  183 [ Niveau d'eau : OK    Alarme :          ]    Wi-Fi
//      [ Pompe : OFF          Oeufs en bon etat ]    [ AP ]
#define D_BG       C_BG
#define D_FRAME    C_FRAME
#define D_CARD     C_BLUE_LT  // cartes temperature / humidite
#define D_CARD_BD  C_BLUE_BD
#define D_TILE_BG  C_CARD     // equipements et bandeau du bas
#define D_TILE_BD  C_LINE
#define D_BLUE     C_BLUE
#define D_INK      C_INK
#define D_SOFT     C_SOFT
#define D_YELLOW   C_YELLOW
#define D_CYAN     COL(64, 200, 240)   // point d'acces ouvert
#define D_GREEN    C_GREEN
#define D_AMBER    C_AMBER
#define D_GREY     C_MUTED
#define D_EGG      COL(222, 150, 70)

static const Btn D_TEMP = {8, 36, 148, 92, "Temperature", D_CARD, D_INK};
static const Btn D_HUM  = {164, 36, 148, 92, "Humidite", D_CARD, D_INK};
static const Btn D_TILE[4] = {
  {8, 133, 70, 44, "Chauffage", D_TILE_BG, D_INK},
  {82, 133, 64, 44, "Brassage", D_TILE_BG, D_INK},
  {150, 133, 66, 44, "Plateau", D_TILE_BG, D_INK},
  {220, 133, 92, 44, "Retournement", D_BG, D_INK},
};
static const Btn D_BOTTOM = {8, 183, 250, 52, "", D_TILE_BG, D_INK};
static const Btn D_WATER  = {8, 183, 124, 52, "Eau", D_TILE_BG, D_INK};     // zone tactile
static const Btn D_ALARM  = {132, 183, 126, 52, "Alarme", D_TILE_BG, D_INK};  // zone tactile
static const Btn B_AP     = {264, 200, 48, 35, "AP", D_CYAN, D_BG};
static const Btn B_MENU   = {260, 5, 52, 26, "Menu", D_YELLOW, D_BLUE};
static const Btn B_BACK   = {8, 204, 304, 32, "Retour", C_YELLOW, C_BLUE};


enum : uint8_t {
  K_DAYMODE, K_HEAT, K_FAN, K_TRAY, K_BOTTOM, K_AP, K_LINK, K_COUNT
};
static int32_t dashKey[K_COUNT];

// Valeur principale en grands caracteres, unite a la suite.
static void cardValue(uint8_t id, const Btn& c, const char* v, bool celsius, uint16_t col) {
  if (!changed(id, v, col)) return;
  tft.fillRect(c.x + 8, c.y + 34, c.w - 36, 36, c.bg);
  putT(v, c.x + 10, c.y + 36, F_LARGE, col);
  int ux = c.x + 10 + tw(v, F_LARGE) + 3;
  if (celsius) { degree(ux + 3, c.y + 40, 3, col); ux += 9; }
  putT(celsius ? "C" : "%", ux, c.y + 36, F_MED, col);
}

static void cardTarget(uint8_t id, const Btn& c, const char* v, bool celsius) {
  if (!changed(id, v, D_INK)) return;
  const int y = c.y + 80;
  tft.fillRect(c.x + 8, y - 9, c.w - 36, 18, c.bg);
  putT("Consigne", c.x + 10, y, F_SMALL, D_SOFT, ML_DATUM);
  int x = c.x + 10 + tw("Consigne ", F_SMALL);
  putT(v, x, y, F_SMALL, D_INK, ML_DATUM);
  x += tw(v, F_SMALL) + 1;
  if (celsius) { tft.drawCircle(x + 2, y - 4, 2, D_INK); x += 6; }
  putT(celsius ? "C" : "%", x, y, F_SMALL, D_INK, ML_DATUM);
}

// Carte temperature / humidite : titre, icone, petit bouton de reglage.
static void drawCard(const Btn& c, IconFn ic, int iconR) {
  panel(c.x, c.y, c.w, c.h, 14, D_CARD, D_CARD_BD, D_BG);
  putT(c.label, c.x + 10, c.y + 14, F_BODY, D_INK, ML_DATUM);
  ic(c.x + c.w - 18, c.y + 22, iconR, D_BLUE, D_CARD);
  tft.fillSmoothRoundRect(c.x + c.w - 26, c.y + 71, 17, 17, 4, D_GREY, D_CARD);
  icGear(c.x + c.w - 18, c.y + 79, 6, D_BG, D_GREY);
}

static void drawTileFrame(uint8_t i) {
  const Btn& t = D_TILE[i];
  panel(t.x, t.y, t.w, t.h, 9, t.bg, D_TILE_BD, D_BG);
  putT(t.label, t.x + 5, t.y + 12, F_SMALL, D_SOFT, ML_DATUM);
}

// Valeur d'un equipement et voyant d'etat (vert = en marche).
static void tileValue(uint8_t id, uint8_t key, uint8_t i, const char* v, uint16_t col, int32_t dot) {
  const Btn& t = D_TILE[i];
  const bool hasDot = dot >= 0;
  txt(id, v, t.x + 5, t.y + 31, F_BODY, col, t.w - (hasDot ? 19 : 10), ML_DATUM, t.bg);
  if (!hasDot || dashKey[key] == dot) return;
  dashKey[key] = dot;
  tft.fillSmoothCircle(t.x + t.w - 8, t.y + 31, 4, (uint16_t)dot, t.bg);
}

static void drawBottom(bool alarm) {
  const Btn& b = D_BOTTOM;
  panel(b.x, b.y, b.w, b.h, 10, alarm ? C_RED_LT : D_TILE_BG, alarm ? C_RED : D_TILE_BD, D_BG);
  const uint16_t bg = alarm ? C_RED_LT : D_TILE_BG;
  putT("Niveau d'eau :", b.x + 8, b.y + 15, F_SMALL, D_SOFT, ML_DATUM);
  putT("Pompe :", b.x + 8, b.y + 36, F_SMALL, D_SOFT, ML_DATUM);
  if (alarm) icWarn(D_ALARM.x + 10, b.y + 15, 0, C_RED, bg);
  putT("Alarme :", D_ALARM.x + (alarm ? 24 : 4), b.y + 15, F_SMALL, alarm ? C_RED : D_SOFT, ML_DATUM);
  for (uint8_t id = 13; id <= 15; id++) cacheS[id][0] = 0, cacheC[id] = 0;
}

static const char* alarmText(AlarmId a) {
  switch (a) {
    case AL_TEMP_HIGH:   return "Trop chaud";
    case AL_TEMP_LOW:    return "Trop froid";
    case AL_WATER_EMPTY: return "Reservoir vide";
    case AL_MOTOR:       return "Moteur bloque";
    case AL_DHT_LOST:    return "Sonde en panne";
    default:             return "Oeufs en bon etat";
  }
}

static void drawApButton(bool on) {
  const Btn& b = B_AP;
  const uint16_t fill = on ? D_CYAN : D_BG;
  panel(b.x, b.y, b.w, b.h, 8, fill, on ? D_CYAN : D_GREY, D_BG);
  icWifi(b.x + b.w / 2, b.y + 17, 11, on ? D_BG : D_GREY, fill);
  putT("AP", b.x + b.w / 2, b.y + 27, F_SMALL, on ? D_BG : D_SOFT, MC_DATUM);
}

static void drawDash() {
  resetScreen(D_BG);
  for (int32_t& k : dashKey) k = -1;
  frame();
  panel(B_MENU.x, B_MENU.y, B_MENU.w, B_MENU.h, 8, D_YELLOW, D_YELLOW, D_BG);
  putT(B_MENU.label, B_MENU.x + B_MENU.w / 2, B_MENU.y + B_MENU.h / 2, F_BODY, D_BLUE, MC_DATUM);
  icEgg(132, 18, 6, D_EGG, D_BG);
  tft.drawCircle(195, 11, 5, D_INK);    // horloge
  tft.drawFastVLine(195, 8, 4, D_INK);
  tft.drawFastHLine(195, 11, 3, D_INK);
  tft.fillRect(190, 21, 11, 9, D_INK);   // calendrier
  tft.fillRect(191, 24, 9, 5, D_BG);
  drawCard(D_TEMP, icTherm, 11);
  drawCard(D_HUM, icDrop, 10);
  for (uint8_t i = 0; i < 4; i++) drawTileFrame(i);
}

static void refreshDash() {
  char b[28];
  int y, mo, d, h, mi;
  Sensors::getTime(y, mo, d, h, mi);

  // En-tete : jours restants (programme automatique) ou jour d'incubation.
  const bool countdown = S.phaseAuto;
  const Profile& prof = Profiles::active;
  if (dashKey[K_DAYMODE] != countdown) {
    dashKey[K_DAYMODE] = countdown;
    tft.fillRect(8, 6, 116, 24, D_BG);
    putT(countdown ? "Jour restant :" : "Jour :", 10, 18, F_SMALL, D_INK, ML_DATUM);
    cacheS[2][0] = 0;
  }
  const int labelW = tw(countdown ? "Jour restant : " : "Jour : ", F_SMALL);
  if (Control::day <= 0) snprintf(b, sizeof b, "--");
  else snprintf(b, sizeof b, "%d", countdown ? max(0, (int)prof.days - Control::day) : Control::day);
  txt(2, b, 10 + labelW, 18, F_BODY, D_BLUE, 116 - labelW, ML_DATUM, D_BG);
  if (S.phaseAuto) {
    strlcpy(b, prof.name, sizeof b);
    clip(b, sizeof b, F_SMALL, 44);
  } else strlcpy(b, "Perso", sizeof b);
  txt(3, b, 141, 18, F_SMALL, D_BLUE, 44, ML_DATUM, D_BG);
  snprintf(b, sizeof b, "%02d:%02d", h, mi);
  txt(0, b, 203, 11, F_SMALL, D_INK, 40, ML_DATUM, D_BG);
  snprintf(b, sizeof b, "%02d-%02d-%02d", d, mo, y % 100);
  txt(1, b, 203, 26, 1, D_INK, 50, ML_DATUM, D_BG);

  // Temperature
  const uint16_t tcol = (Control::critHigh || Control::critLow) ? C_RED : D_BLUE;
  if (isnan(Sensors::temp)) snprintf(b, sizeof b, "--,-");
  else { snprintf(b, sizeof b, "%.1f", Sensors::temp); if (char* p = strchr(b, '.')) *p = ','; }
  cardValue(4, D_TEMP, b, true, tcol);
  snprintf(b, sizeof b, "%.1f", Control::effTemp);
  if (char* p = strchr(b, '.')) *p = ',';
  cardTarget(5, D_TEMP, b, true);

  // Humidite et brumisateur
  if (isnan(Sensors::hum)) snprintf(b, sizeof b, "--"); else snprintf(b, sizeof b, "%.0f", Sensors::hum);
  cardValue(6, D_HUM, b, false, D_BLUE);
  snprintf(b, sizeof b, "%.0f", Control::effHum);
  cardTarget(7, D_HUM, b, false);
  txt(8, Control::humOn ? "Brumisateur : ON" : "Brumisateur : OFF", D_HUM.x + 10, D_HUM.y + 28, 1,
      Control::humOn ? D_BLUE : D_SOFT, 108, ML_DATUM, D_CARD);

  // Equipements
  snprintf(b, sizeof b, "%d%%", (int)constrain(lroundf(Control::pidOut), 0L, 100L));
  tileValue(9, K_HEAT, 0, b, D_BLUE, Control::heaterOn ? D_GREEN : D_GREY);
  tileValue(10, K_FAN, 1, Control::fanOn ? "Marche" : "Arret", D_BLUE, Control::fanOn ? D_GREEN : D_GREY);
  const bool tray = Turner::state == Turner::T_RUN;
  const char* pos = Turner::fault ? "Bloque" : tray ? "Bascule" : Sensors::limL ? "Gauche" : Sensors::limR ? "Droite" : "A plat";
  tileValue(11, K_TRAY, 2, pos, Turner::fault ? C_RED : D_BLUE, Turner::fault ? C_RED : tray ? D_AMBER : D_GREEN);
  const long next = Turner::secondsToNext();
  if (Turner::fault) snprintf(b, sizeof b, "Bloque");
  else if (tray) snprintf(b, sizeof b, "En cours");
  else if (next < 0) snprintf(b, sizeof b, "Arrete");
  else if (next >= 3600) snprintf(b, sizeof b, "%ldh%02ldmin", next / 3600, (next % 3600) / 60);
  else snprintf(b, sizeof b, "%ldmin%02lds", next / 60, next % 60);
  tileValue(12, 0, 3, b, Turner::fault ? C_RED : D_BLUE, -1);

  // Bandeau du bas : eau, pompe, alarme.
  const AlarmId a = Alarms::top();
  const bool alarm = a != AL_NONE;
  if (dashKey[K_BOTTOM] != alarm) {
    dashKey[K_BOTTOM] = alarm;
    drawBottom(alarm);
  }
  const uint16_t bbg = alarm ? C_RED_LT : D_TILE_BG;
  const int wx = D_BOTTOM.x + 8 + tw("Niveau d'eau : ", F_SMALL);
  const uint16_t wcol = Control::water == Control::WTR_OK ? D_BLUE : Control::water == Control::WTR_LOW ? D_AMBER : C_RED;
  txt(13, Control::water == Control::WTR_OK ? "OK" : Control::water == Control::WTR_LOW ? "BAS" : "VIDE",
      wx, D_BOTTOM.y + 15, F_SMALL, wcol, D_ALARM.x - wx - 2, ML_DATUM, bbg);
  txt(14, Control::pumpOn ? "ON" : "OFF", D_BOTTOM.x + 8 + tw("Pompe : ", F_SMALL), D_BOTTOM.y + 36, F_SMALL,
      Control::pumpOn ? D_BLUE : D_SOFT, 50, ML_DATUM, bbg);
  txt(15, alarmText(a), D_ALARM.x + 4, D_BOTTOM.y + 36, F_SMALL, alarm ? C_RED : D_BLUE, D_ALARM.w - 10, ML_DATUM, bbg);

  // Point d'acces (etat reel) ; libelle Wi-Fi vert quand la couveuse est en ligne.
  if (dashKey[K_AP] != (int32_t)Net::apOn) {
    dashKey[K_AP] = Net::apOn;
    drawApButton(Net::apOn);
  }
  const bool online = WiFi.status() == WL_CONNECTED;
  if (dashKey[K_LINK] != online) {
    dashKey[K_LINK] = online;
    put("Wi-Fi", B_AP.x + B_AP.w / 2, 190, F_SMALL, online ? D_GREEN : D_SOFT, D_BG, MC_DATUM, 48);
  }
}

// ---------------------------------------------------------------- Menu
struct MItem { Btn b; Scr s; IconFn ic; uint16_t accent; };
static const MItem MENU[10] = {
  {{8,   42, 57, 76, "Temp.",   C_CARD, C_INK}, S_TEMP,     icTherm, C_BLUE},
  {{69,  42, 57, 76, "Humid.",  C_CARD, C_INK}, S_HUM,      icDrop,  C_TEAL},
  {{130, 42, 57, 76, "Retour.", C_CARD, C_INK}, S_TURN,     icTurn,  C_AMBER},
  {{191, 42, 57, 76, "Incub.",  C_CARD, C_INK}, S_CYCLE,    icEgg,   C_ORANGE},
  {{252, 42, 60, 76, "Profils", C_CARD, C_INK}, S_PROFILES, icList,  C_BLUE},
  {{8,  124, 57, 76, "Reserv.", C_CARD, C_INK}, S_WATER,    icTank,  C_BLUE},
  {{69, 124, 57, 76, "Heure",   C_CARD, C_INK}, S_RTC,      icClock, C_INK},
  {{130,124, 57, 76, "Wi-Fi",   C_CARD, C_INK}, S_WIFI,     icWifi,  C_TEAL},
  {{191,124, 57, 76, "Alarmes", C_CARD, C_INK}, S_ALARM,    icBell,  C_RED},
  {{252,124, 60, 76, "Systeme", C_CARD, C_INK}, S_INFO,     icGear,  C_SOFT},
};

static void drawMenu() {
  title("Menu");
  for (const MItem& m : MENU) {
    const Btn& b = m.b;
    panel(b.x, b.y, b.w, b.h, 12, C_BLUE_LT, C_BLUE_BD, C_BG);
    m.ic(b.x + b.w / 2, b.y + (m.ic == icWifi ? 38 : 30), m.ic == icWifi ? 15 : 13, m.accent, C_BLUE_LT);
    putT(b.label, b.x + b.w / 2, b.y + 60, fit(b.label, F_BODY, b.w - 6), C_INK, MC_DATUM);
  }
  drawBtn(B_BACK);
}

// ---------------------------------------------------------------- Temperature / Humidite
static void drawTemp() {
  title("Temperature");
  setRows(ROWS_TEMP, 5, 40, 32, true);
  drawRows();
  drawBtn(B_BACK);
}
static void drawHum() {
  title("Humidite");
  setRows(ROWS_HUM, 4, 40, 32, true);
  drawRows();
  drawBtn(B_BACK);
}

// ---------------------------------------------------------------- Retournement
static const Btn B_TMODE = {8, 80, 148, 44, "Mode", C_CARD, C_INK};
static const Btn B_TNOW  = {164, 80, 148, 44, "Tourner", C_GREEN, C_WHITE};

static void drawTurn() {
  title("Retournement");
  setRows(ROWS_TURN, 1, 40, 34, true);
  drawRows();
  drawBtn(B_TNOW);
  drawBtn(B_BACK);
}
static void refreshTurn() {
  dynBtn(8, B_TMODE, S.turnAuto ? "Mode: AUTO" : "Mode: MANUEL");
  char b[48];
  const char* st = Turner::state == Turner::T_RUN ? "EN COURS" : Turner::fault ? "DEFAUT MOTEUR" : "Repos";
  snprintf(b, sizeof b, "Etat : %s", st);
  txt(9, b, 12, 134, F_BODY, Turner::fault ? C_RED : C_GREEN, 300);
  long s = Turner::secondsToNext();
  if (s < 0) snprintf(b, sizeof b, "Prochain retournement : --");
  else snprintf(b, sizeof b, "Prochain retournement : %ldh%02ld", s / 3600, (s % 3600) / 60);
  txt(10, b, 12, 157, F_BODY, C_INK, 300);
  snprintf(b, sizeof b, "Fins de course   G : %s    D : %s", Sensors::limL ? "ON" : "-", Sensors::limR ? "ON" : "-");
  txt(11, b, 12, 180, F_BODY, C_SOFT, 300);
}

// ---------------------------------------------------------------- Reservoir
static const Btn B_PURGE = {8, 160, 304, 38, "Purge pompe 5 s", C_BLUE, C_WHITE};

static void drawWater() {
  title("Reservoir");
  drawBtn(B_PURGE);
  drawBtn(B_BACK);
}
static void refreshWater() {
  char b[48];
  const char* eau = Control::water == Control::WTR_OK ? "OK" : Control::water == Control::WTR_LOW ? "BASSE" : "VIDE";
  const uint16_t ec = Control::water == Control::WTR_OK ? C_BLUE : Control::water == Control::WTR_LOW ? C_AMBER : C_RED;
  snprintf(b, sizeof b, "Niveau : %s", eau);
  txt(8, b, 12, 44, F_LARGE, ec, 300);
  snprintf(b, sizeof b, "Pompe : %s", Control::pumpOn ? "ON" : "OFF");
  txt(9, b, 12, 82, F_LARGE, Control::pumpOn ? C_TEAL : C_MUTED, 300);
  snprintf(b, sizeof b, "Capteur : %s", Sensors::waterOk ? "eau detectee" : "pas d'eau");
  txt(10, b, 12, 120, F_BODY, C_INK, 300);
  snprintf(b, sizeof b, "Duree max pompe : %u s", S.pumpMaxSec);
  txt(11, b, 12, 140, F_BODY, C_SOFT, 300);
}

// ---------------------------------------------------------------- Horloge et demarrage
static const Btn B_RAPPLY = {8, 172, 92, 28, "Appliquer", C_GREEN, C_WHITE};
static const Btn B_RPHASE = {104, 172, 112, 28, "Phase", C_CARD, C_INK};
static const Btn B_RSTART = {220, 172, 92, 28, "Demarrer", C_CARD, C_INK};
static const Btn B_RSTART_CONFIRM = {220, 172, 92, 28, "Confirmer?", C_ORANGE, C_WHITE};

static int daysInMonth(int y, int m) {
  static const uint8_t d[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
  if (m == 2 && ((y % 4 == 0 && y % 100 != 0) || y % 400 == 0)) return 29;
  return d[m - 1];
}

static void drawRtc() {
  title("Horloge");
  int y, mo, d, h, mi;
  Sensors::getTime(y, mo, d, h, mi);
  edYear = y; edMon = mo; edDay = d; edHour = h; edMin = mi;
  setRows(ROWS_RTC, 5, 38, 26, false);
  drawRows();
  drawBtn(B_RAPPLY);
  drawBtn(B_BACK);
}
static void refreshRtc() {
  dynBtn(9, B_RPHASE, S.phaseAuto ? "Phase AUTO" : "Phase PERSO");
  const bool confirm = millis() < confirmUntil;
  dynBtn(10, confirm ? B_RSTART_CONFIRM : B_RSTART, confirm ? "Confirmer?" : (S.startEpoch ? "Redemarrer" : "Demarrer"));
}

// ---------------------------------------------------------------- Incubation
//  Profil, jour, phase, consignes du profil ; Profils | Phase AUTO | Demarrer
static const Btn B_CPROF  = {8, 152, 96, 44, "Profils", C_CARD, C_INK};
static const Btn B_CPHASE = {108, 152, 100, 44, "Phase", C_CARD, C_INK};
static const Btn B_CSTART = {212, 152, 100, 44, "Demarrer", C_GREEN, C_WHITE};
static const Btn B_CSTOP  = {212, 152, 100, 44, "Arreter", C_CARD, C_RED};
static const Btn B_CCONF  = {212, 152, 100, 44, "Confirmer?", C_ORANGE, C_WHITE};

static void drawCycle() {
  title("Incubation");
  drawBtn(B_CPROF);
  drawBtn(B_BACK);
}
static void refreshCycle() {
  const Profile& p = Profiles::active;
  char b[56], n[25];
  strlcpy(n, p.name, sizeof n);
  clip(n, sizeof n, F_BODY, 210);
  snprintf(b, sizeof b, "Profil : %s%s", n, p.builtin == PROFILE_CUSTOM ? " *" : "");
  txt(8, b, 12, 50, F_BODY, C_BLUE, 300, ML_DATUM);
  const int day = Control::day;
  if (day > 0) snprintf(b, sizeof b, "Jour %d / %u   (reste %d j)", day, p.days, max(0, (int)p.days - day));
  else snprintf(b, sizeof b, "Incubation non demarree");
  txt(9, b, 12, 72, F_BODY, day > 0 ? C_GREEN : C_AMBER, 300, ML_DATUM);
  const char* ph = !S.phaseAuto ? "Perso (consignes manuelles)" : day <= 0 ? "Auto, en attente du demarrage"
                 : Control::phase == 0 ? "Incubation (retournement)" : "Eclosion (sans retournement)";
  snprintf(b, sizeof b, "Phase : %s", ph);
  txt(10, b, 12, 94, F_SMALL, C_INK, 300, ML_DATUM);
  snprintf(b, sizeof b, "Incub. %.1f C  %u %%    Eclos. %.1f C  %u %%", p.temp, p.hum1, p.tempHatch, p.hum2);
  txt(11, b, 12, 114, F_SMALL, C_SOFT, 300, ML_DATUM);
  snprintf(b, sizeof b, "Retournement toutes les %u h, arret jour %u", p.turnH, p.stopDay);
  txt(12, b, 12, 134, F_SMALL, C_SOFT, 300, ML_DATUM);
  dynBtn(13, B_CPHASE, S.phaseAuto ? "Phase AUTO" : "Phase PERSO");
  const bool confirm = (int32_t)(confirmUntil - millis()) > 0;
  const Btn& sb = confirm ? B_CCONF : S.startEpoch ? B_CSTOP : B_CSTART;
  dynBtn(14, sb, sb.label);
}
// Demarrage : jour 1 maintenant, phases et retournement du profil actif.
static void startCycle() {
  S.startEpoch = Sensors::nowEpoch();
  S.lastTurnEpoch = S.startEpoch;
  S.phaseAuto = true;
  S.turnAuto = true;
  S.turnIntervalH = Profiles::active.turnH;
  settingsSave();
}

// ---------------------------------------------------------------- Profils
//  Liste (gauche) | details du profil touche (droite) ; Choisir, Modifier
static constexpr int PROF_Y0 = 38, PROF_PITCH = 20;
static const Btn B_PCHOOSE = {160, 160, 152, 36, "Choisir", C_GREEN, C_WHITE};
static const Btn B_PEDIT   = {8, 204, 148, 32, "Modifier", C_CARD, C_INK};
static const Btn B_PBACK   = {164, 204, 148, 32, "Retour", C_YELLOW, C_BLUE};
static uint8_t profSel = 0;  // index integre, ou Profiles::count() = profil actif modifie

static uint8_t profRows() { return Profiles::count() + (Profiles::active.builtin == PROFILE_CUSTOM ? 1 : 0); }
static const Profile& profAt(uint8_t i) { return i < Profiles::count() ? Profiles::builtin(i) : Profiles::active; }

static void drawProfileList() {
  for (uint8_t i = 0; i < profRows(); i++) {
    const int y = PROF_Y0 + i * PROF_PITCH;
    const bool sel = i == profSel;
    const bool act = i < Profiles::count() ? Profiles::active.builtin == i : true;
    tft.fillSmoothRoundRect(8, y + 1, 146, PROF_PITCH - 2, 5, sel ? C_BLUE_LT : C_BG, C_BG);
    if (sel) tft.drawRoundRect(8, y + 1, 146, PROF_PITCH - 2, 5, C_BLUE_BD);
    char n[25];
    strlcpy(n, profAt(i).name, sizeof n);
    clip(n, sizeof n, F_SMALL, 122);
    putT(n, 14, y + PROF_PITCH / 2, F_SMALL, act ? C_BLUE : C_INK, ML_DATUM);
    if (act) tft.fillCircle(146, y + PROF_PITCH / 2, 3, C_GREEN);
  }
}
static void drawProfiles() {
  title("Profils");
  if (Profiles::active.builtin != PROFILE_CUSTOM) profSel = Profiles::active.builtin;
  else profSel = Profiles::count();
  tft.drawFastVLine(156, 40, 156, C_LINE);
  drawProfileList();
  drawBtn(B_PCHOOSE);
  drawBtn(B_PEDIT);
  drawBtn(B_PBACK);
}
static void refreshProfiles() {
  const Profile& p = profAt(profSel);
  char b[40];
  snprintf(b, sizeof b, "Duree : %u jours", p.days);
  txt(8, b, 164, 48, F_SMALL, C_INK, 146, ML_DATUM);
  snprintf(b, sizeof b, "Temp. : %.1f C", p.temp);
  txt(9, b, 164, 66, F_SMALL, C_INK, 146, ML_DATUM);
  snprintf(b, sizeof b, "Eclosion : %.1f C", p.tempHatch);
  txt(10, b, 164, 84, F_SMALL, C_INK, 146, ML_DATUM);
  snprintf(b, sizeof b, "Humidite : %u / %u %%", p.hum1, p.hum2);
  txt(11, b, 164, 102, F_SMALL, C_INK, 146, ML_DATUM);
  snprintf(b, sizeof b, "Arret retourn. : J%u", p.stopDay);
  txt(12, b, 164, 120, F_SMALL, C_INK, 146, ML_DATUM);
  snprintf(b, sizeof b, "Retourn. : %u h", p.turnH);
  txt(13, b, 164, 138, F_SMALL, C_INK, 146, ML_DATUM);
}

// Modifier le profil actif : tous ses parametres (- valeur +).
static const Row ROWS_PROF[] = {
  {"Duree (jours)",     &Profiles::active.days,      R_U8, 1, 60, 1, 0},
  {"Temperature (C)",   &Profiles::active.temp,      R_F, 30.0f, 40.0f, 0.1f, 1},
  {"Eclosion (C)",      &Profiles::active.tempHatch, R_F, 30.0f, 40.0f, 0.1f, 1},
  {"Humidite incub. %", &Profiles::active.hum1,      R_U8, 30, 90, 1, 0},
  {"Humidite eclos. %", &Profiles::active.hum2,      R_U8, 30, 90, 1, 0},
  {"Arret retourn. (j)",&Profiles::active.stopDay,   R_U8, 1, 60, 1, 0},
  {"Retournement (h)",  &Profiles::active.turnH,     R_U8, 1, 24, 1, 0},
};
static void drawProfEdit() {
  title("Modifier le profil");
  setRows(ROWS_PROF, 7, 38, 23, false);
  drawRows();
  drawBtn(B_BACK);
}
// Fin de modification : profil personnel, enregistre ; cycle en cours :
// nouvel intervalle de retournement applique.
static void profEditDone() {
  if (!profEdited) return;
  profEdited = false;
  Profiles::active.builtin = PROFILE_CUSTOM;
  Profiles::sanitize(Profiles::active);
  Profiles::save();
  if (S.startEpoch) { S.turnIntervalH = Profiles::active.turnH; settingsSave(); }
}

// ---------------------------------------------------------------- Wi-Fi
//  Reseau, etat, IP, point d'acces ; [Reseau Wi-Fi] [Point d'acces] ; interrupteur AP
static const Btn B_WIFI_CONFIG = {8, 114, 148, 38, "Reseau Wi-Fi", C_BLUE, C_WHITE};
static const Btn B_AP_CONFIG   = {164, 114, 148, 38, "Point d'acces", C_BLUE, C_WHITE};
static const Btn B_WTOG        = {8, 157, 304, 43, "POINT D'ACCES", C_CARD, C_INK};
static const Btn B_WIFI_MODE   = {6, 198, 60, 36, "abc", C_CARD, C_INK};
static const Btn B_WIFI_SPACE  = {70, 198, 70, 36, "Espace", C_CARD, C_INK};
static const Btn B_WIFI_DELETE = {144, 198, 58, 36, "<-", C_CARD, C_INK};
static const Btn B_WIFI_SAVE   = {206, 198, 108, 36, "Sauver", C_GREEN, C_WHITE};
static const Btn B_WIFI_CANCEL = {232, 5, 80, 26, "Annuler", C_YELLOW, C_BLUE};

static void drawWifi() {
  title("Wi-Fi");
  char b[112];  // nom et mot de passe actuels (choisis ici, dans l'application, ou ceux du firmware)
  snprintf(b, sizeof b, "Point d'acces : %.32s  /  %.32s", Net::apName().c_str(), Net::apKey().c_str());
  clip(b, sizeof b, F_SMALL, 300);
  put(b, 12, 95, F_SMALL, C_SOFT, C_BG);
  drawBtn(B_WIFI_CONFIG);
  drawBtn(B_AP_CONFIG);
  drawBtn(B_BACK);
}
static void refreshWifi() {
  char b[56];
  const char* activeSsid = WifiConfig::configured() ? WifiConfig::ssid() : "non configure";
  snprintf(b, sizeof b, "Reseau : %.32s", activeSsid);
  txt(11, b, 12, 37, F_BODY, C_INK, 300);
  const bool up = WiFi.status() == WL_CONNECTED;
  snprintf(b, sizeof b, "Etat : %s", up ? "connecte (en ligne)" : "deconnecte");
  txt(12, b, 12, 57, F_BODY, up ? C_GREEN : C_AMBER, 300);
  snprintf(b, sizeof b, "IP %s  -  %d client(s)", Net::ip().c_str(), Net::clients());
  txt(8, b, 12, 78, F_SMALL, C_SOFT, 300);
  const char* ap = Net::apOn ? "1" : "0";
  if (changed(10, ap, 0)) drawApBtn(B_WTOG, Net::apOn);
}

static void initWifiEditor(bool ap) {
  wifiEditAp = ap;
  strlcpy(wifiEditSsid, ap ? Net::apName().c_str() : WifiConfig::ssid(), sizeof(wifiEditSsid));
  strlcpy(wifiEditPassword, ap ? Net::apKey().c_str() : WifiConfig::password(), sizeof(wifiEditPassword));
  wifiPasswordSelected = false;
  wifiKeyboardMode = 0;
  wifiSaveError = nullptr;
}

static void drawWifiField(int y, const char* label, const char* value, bool selected, bool mask) {
  panel(8, y, 304, 22, 5, C_CARD, selected ? C_BLUE : C_LINE, C_BG);
  if (selected) tft.drawRoundRect(9, y + 1, 302, 20, 4, C_BLUE);
  putT(label, 14, y + 11, F_SMALL, selected ? C_BLUE : C_SOFT, ML_DATUM);
  char shown[30];
  const size_t len = strlen(value);
  const char* tail = len > 26 ? value + (len - 26) : value;  // fin du texte saisi
  const size_t n = strlen(tail);
  if (mask) { memset(shown, '*', n); shown[n] = '\0'; }
  else strlcpy(shown, tail, sizeof(shown));
  putT(shown, 110, y + 11, F_SMALL, C_INK, ML_DATUM);
}

static const char* wifiKeys(uint8_t row) {
  static const char* lower[] = {"1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm-._"};
  static const char* upper[] = {"1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM-._"};
  static const char* symbols[] = {"!@#$%^&*()", "-_=+[]{}<>", ";:'\",/?\\|", "~`%&*+-_."};
  if (wifiKeyboardMode == 1) return upper[row];
  if (wifiKeyboardMode == 2) return symbols[row];
  return lower[row];
}

static void drawWifiEditor() {
  title(wifiEditAp ? "Point d'acces" : "Wi-Fi");
  drawBtn(B_WIFI_CANCEL);
  drawWifiField(40, wifiEditAp ? "Nom" : "Reseau", wifiEditSsid, !wifiPasswordSelected, false);
  // Mot de passe du point d'acces en clair : c'est celui affiche sur l'ecran Wi-Fi.
  drawWifiField(65, "Mot de passe", wifiEditPassword, wifiPasswordSelected, !wifiEditAp);
  put(wifiSaveError ? wifiSaveError : wifiEditAp ? "Nom 1-32, mot de passe 8-63 caracteres." : "Touchez un champ puis saisissez.", 12, 88,
      F_SMALL, wifiSaveError ? C_RED : C_SOFT, C_BG);

  for (uint8_t row = 0; row < 4; ++row) {
    const char* keys = wifiKeys(row);
    const int count = strlen(keys);
    const int keyWidth = 28;
    const int gap = 2;
    const int totalWidth = count * keyWidth + (count - 1) * gap;
    const int startX = (320 - totalWidth) / 2;
    for (int i = 0; i < count; ++i) {
      char label[2] = {keys[i], '\0'};
      Btn key = {static_cast<int16_t>(startX + i * (keyWidth + gap)),
                 static_cast<int16_t>(102 + row * 23), keyWidth, 21, label, C_CARD, C_INK};
      drawBtn(key);
    }
  }

  const char* modeLabel = wifiKeyboardMode == 0 ? "abc" : wifiKeyboardMode == 1 ? "ABC" : "#+=";
  drawBtn(B_WIFI_MODE, modeLabel);
  drawBtn(B_WIFI_SPACE);
  drawBtn(B_WIFI_DELETE);
  drawBtn(B_WIFI_SAVE);
}

static void addWifiCharacter(char value) {
  char* field = wifiPasswordSelected ? wifiEditPassword : wifiEditSsid;
  const size_t capacity = wifiPasswordSelected ? sizeof(wifiEditPassword) : sizeof(wifiEditSsid);
  const size_t length = strlen(field);
  if (length + 1 < capacity) {
    field[length] = value;
    field[length + 1] = '\0';
  }
  drawWifiEditor();
}

static void deleteWifiCharacter() {
  char* field = wifiPasswordSelected ? wifiEditPassword : wifiEditSsid;
  const size_t length = strlen(field);
  if (length > 0) field[length - 1] = '\0';
  drawWifiEditor();
}

static bool wifiKeyboardTouch(int x, int y) {
  if (y < 102 || y >= 194) return false;
  const uint8_t row = static_cast<uint8_t>((y - 102) / 23);
  if (row >= 4) return false;
  const char* keys = wifiKeys(row);
  const int count = strlen(keys);
  const int keyWidth = 28;
  const int gap = 2;
  const int totalWidth = count * keyWidth + (count - 1) * gap;
  const int startX = (320 - totalWidth) / 2;
  const int offset = x - startX;
  if (offset < 0) return false;
  const int index = offset / (keyWidth + gap);
  if (index >= count || offset % (keyWidth + gap) >= keyWidth) return false;
  addWifiCharacter(keys[index]);
  return true;
}

// ---------------------------------------------------------------- Alarmes
static const Btn B_ACK   = {8, 204, 148, 32, "Acquitter", C_RED, C_WHITE};
static const Btn B_ABACK = {164, 204, 148, 32, "Retour", C_YELLOW, C_BLUE};

static void drawAlarm() {
  title("Alarmes");
  drawBtn(B_ACK);
  drawBtn(B_ABACK);
}
static void refreshAlarm() {
  uint8_t n = Alarms::journalCount();
  if (n == 0) { txt(8, "Aucune alarme enregistree", 12, 48, F_BODY, C_SOFT, 300); return; }
  if (n > 8) n = 8;
  for (uint8_t i = 0; i < n; i++) {
    AlarmEntry e = Alarms::journalEntry(i);
    int y, mo, d, h, mi;
    Sensors::splitEpoch(e.epoch, y, mo, d, h, mi);
    char b[48];
    snprintf(b, sizeof b, "%02d/%02d  %02d:%02d    %s", d, mo, h, mi, Alarms::shortName((AlarmId)e.id));
    txt(8 + i, b, 12, 42 + i * 20, F_BODY, Alarms::active((AlarmId)e.id) ? C_RED : C_INK, 300);
  }
}

// ---------------------------------------------------------------- Systeme
static const Btn B_RECAL   = {8, 152, 96, 44, "Calibrer", C_CARD, C_INK};
static const Btn B_REBOOT  = {112, 152, 96, 44, "Redemarrer", C_CARD, C_INK};
static const Btn B_REBOOT_CONFIRM = {112, 152, 96, 44, "Confirmer ?", C_ORANGE, C_WHITE};
static uint32_t rebootConfirmUntil = 0;
// Remise a l'etat d'usine : deux appuis (le second dans les 5 s, bouton rouge
// « Confirmer ? ») pour eviter un effacement par erreur.
static const Btn B_FACTORY = {216, 152, 96, 44, "Etat d'usine", C_CARD, C_RED};
static const Btn B_FACTORY_CONFIRM = {216, 152, 96, 44, "Confirmer ?", C_RED, C_WHITE};
static bool factoryStarted = false;

static void drawInfo() {
  title("Systeme");
  tft.drawFastVLine(160, 44, 92, C_LINE);
  drawBtn(B_RECAL);
  drawBtn(B_BACK);
}
static void refreshInfo() {
  if (factoryStarted) return;  // ecran d'effacement affiche jusqu'au redemarrage
  const bool confirm = (int32_t)(confirmUntil - millis()) > 0;
  dynBtn(16, confirm ? B_FACTORY_CONFIRM : B_FACTORY, confirm ? "Confirmer ?" : "Etat d'usine");
  const bool rconfirm = (int32_t)(rebootConfirmUntil - millis()) > 0;
  dynBtn(17, rconfirm ? B_REBOOT_CONFIRM : B_REBOOT, rconfirm ? "Confirmer ?" : "Redemarrer");
  char b[40];
  snprintf(b, sizeof b, "Firmware v%s", FW_VERSION);
  txt(8, b, 12, 44, F_BODY, C_INK, 144);
  uint32_t up = millis() / 1000;
  snprintf(b, sizeof b, "Uptime %lud%02luh%02lum", (unsigned long)(up / 86400), (unsigned long)((up % 86400) / 3600), (unsigned long)((up % 3600) / 60));
  txt(9, b, 12, 68, F_BODY, C_SOFT, 144);
  snprintf(b, sizeof b, "Heap %u o", (unsigned)ESP.getFreeHeap());
  txt(10, b, 12, 92, F_BODY, C_SOFT, 144);
  snprintf(b, sizeof b, "DHT22 : %s", Sensors::dhtOk ? "OK" : "ERREUR");
  txt(11, b, 12, 116, F_BODY, Sensors::dhtOk ? C_GREEN : C_RED, 144);
  snprintf(b, sizeof b, "RTC : %s", Sensors::rtcOk ? "OK" : "ABSENTE");
  txt(12, b, 170, 44, F_BODY, Sensors::rtcOk ? C_GREEN : C_RED, 142);
  snprintf(b, sizeof b, "Fin course G:%s D:%s", Sensors::limL ? "ON" : "-", Sensors::limR ? "ON" : "-");
  txt(13, b, 170, 68, F_BODY, C_SOFT, 142);
  snprintf(b, sizeof b, "Capteur eau : %s", Sensors::waterOk ? "eau" : "VIDE");
  txt(14, b, 170, 92, F_BODY, C_SOFT, 142);
  // Role et numero (INCUB-XXXXXX) : celui a saisir dans l'espace en ligne.
  snprintf(b, sizeof b, "%s %s", !Identity::configured() ? "A CONFIGURER" : Identity::isMaster() ? "MASTER" : "SLAVE",
           Identity::number());
  txt(15, b, 170, 116, F_BODY, Identity::isMaster() ? C_GREEN : C_INK, 142);
}

// ---------------------------------------------------------------- Veille (ecran sombre)
static void drawSleep() { resetScreen(TFT_BLACK); }
static void refreshSleep() {
  int y, mo, d, h, mi;
  Sensors::getTime(y, mo, d, h, mi);
  char b[32];
  snprintf(b, sizeof b, "%02d:%02d", h, mi);
  txt(0, b, 160, 70, F_BIGNUM, C_SLEEP, 0, TC_DATUM, TFT_BLACK);
  if (isnan(Sensors::temp)) snprintf(b, sizeof b, "-- C    -- %%");
  else snprintf(b, sizeof b, "%.1f C    %.0f %%", Sensors::temp, Sensors::hum);
  txt(1, b, 160, 140, F_NUM, C_SLEEP, 260, TC_DATUM, TFT_BLACK);
}

// ---------------------------------------------------------------- Navigation
static void refresh() {
  if (scr != S_DASH && scr != S_SLEEP && scr != S_WIFI_SETUP) {
    int y, mo, d, h, mi;
    Sensors::getTime(y, mo, d, h, mi);
    char hb[8];
    snprintf(hb, sizeof hb, "%02d:%02d", h, mi);
    txt(23, hb, 308, HEADER_H / 2, F_BODY, C_SOFT, 52, MR_DATUM, C_BG);
  }
  switch (scr) {
    case S_DASH:  refreshDash(); break;
    case S_TEMP:
    case S_HUM:   refreshRows(); break;
    case S_TURN:  refreshRows(); refreshTurn(); break;
    case S_WATER: refreshWater(); break;
    case S_RTC:   refreshRows(); refreshRtc(); break;
    case S_WIFI:  refreshWifi(); break;
    case S_WIFI_SETUP: break;
    case S_ALARM: refreshAlarm(); break;
    case S_INFO:  refreshInfo(); break;
    case S_SLEEP: refreshSleep(); break;
    case S_CYCLE: refreshCycle(); break;
    case S_PROFILES: refreshProfiles(); break;
    case S_PROF_EDIT: refreshRows(); break;
    default: break;
  }
}

static void go(Scr s) {
  if (dirty) { settingsSave(); dirty = false; }
  profEditDone();
  scr = s;
  confirmUntil = 0;
  if (PIN_TFT_BL >= 0) digitalWrite(PIN_TFT_BL, s == S_SLEEP ? LOW : HIGH);
  switch (s) {
    case S_DASH:  drawDash(); break;
    case S_MENU:  drawMenu(); break;
    case S_TEMP:  drawTemp(); break;
    case S_HUM:   drawHum(); break;
    case S_TURN:  drawTurn(); break;
    case S_WATER: drawWater(); break;
    case S_RTC:   drawRtc(); break;
    case S_WIFI:  drawWifi(); break;
    case S_WIFI_SETUP: drawWifiEditor(); break;
    case S_ALARM: drawAlarm(); break;
    case S_INFO:  drawInfo(); break;
    case S_SLEEP: drawSleep(); break;
    case S_CYCLE: drawCycle(); break;
    case S_PROFILES: drawProfiles(); break;
    case S_PROF_EDIT: drawProfEdit(); break;
  }
  refresh();
}

static void openFrom(Scr s, Scr from) { backTo = from; go(s); }

static bool onTouch(int x, int y) {
  switch (scr) {
    case S_DASH:
      if (hit(B_MENU, x, y, 3)) go(S_MENU);
      else if (hit(B_AP, x, y, 3)) { Net::setAp(!Net::apOn); refreshDash(); }  // vrai point d'acces ESP32
      else if (hit(D_TEMP, x, y) || hit(D_TILE[0], x, y)) openFrom(S_TEMP, S_DASH);
      else if (hit(D_HUM, x, y) || hit(D_TILE[1], x, y)) openFrom(S_HUM, S_DASH);
      else if (hit(D_TILE[2], x, y) || hit(D_TILE[3], x, y)) openFrom(S_TURN, S_DASH);
      else if (hit(D_ALARM, x, y)) go(S_ALARM);
      else if (y < 34 && x < 190) openFrom(S_CYCLE, S_DASH);  // jour restant / profil
      else if (hit(D_WATER, x, y)) openFrom(S_WATER, S_DASH);
      break;
    case S_MENU:
      for (const MItem& m : MENU) if (hit(m.b, x, y)) { openFrom(m.s, S_MENU); return false; }
      if (hit(B_BACK, x, y)) go(S_DASH);
      break;
    case S_TEMP:
    case S_HUM:
      if (rowTouch(x, y)) return true;
      if (hit(B_BACK, x, y)) go(backTo);
      break;
    case S_TURN:
      if (rowTouch(x, y)) return true;
      if (hit(B_TMODE, x, y)) { S.turnAuto = !S.turnAuto; settingsSave(); refreshTurn(); }
      else if (hit(B_TNOW, x, y)) Turner::requestTurn();
      else if (hit(B_BACK, x, y)) go(backTo);
      break;
    case S_WATER:
      if (hit(B_PURGE, x, y)) Control::pumpPurge(5);
      else if (hit(B_BACK, x, y)) go(backTo);
      break;
    case S_RTC:
      if (rowTouch(x, y)) return true;
      if (hit(B_RAPPLY, x, y)) {
        int d = min(edDay, daysInMonth(edYear, edMon));
        Sensors::setTime(edYear, edMon, d, edHour, edMin);
        edDay = d;
        refreshRows();
      } else if (hit(B_RPHASE, x, y)) { S.phaseAuto = !S.phaseAuto; settingsSave(); refreshRtc(); }
      else if (hit(B_RSTART, x, y)) {
        if ((int32_t)(confirmUntil - millis()) > 0) {
          startCycle();  // phases et retournement du profil actif
          confirmUntil = 0;
        } else confirmUntil = millis() + 5000;
        refreshRtc();
      } else if (hit(B_BACK, x, y)) go(S_MENU);
      break;
    case S_WIFI:
      if (hit(B_WIFI_CONFIG, x, y)) { initWifiEditor(false); go(S_WIFI_SETUP); }
      else if (hit(B_AP_CONFIG, x, y)) { initWifiEditor(true); go(S_WIFI_SETUP); }
      else if (hit(B_WTOG, x, y)) { Net::setAp(!Net::apOn); refreshWifi(); }
      else if (hit(B_BACK, x, y)) go(S_MENU);
      break;
    case S_WIFI_SETUP:
      if (hit(B_WIFI_CANCEL, x, y)) go(S_WIFI);
      else if (y >= 40 && y <= 62) { wifiPasswordSelected = false; drawWifiEditor(); }
      else if (y >= 65 && y <= 87) { wifiPasswordSelected = true; drawWifiEditor(); }
      else if (hit(B_WIFI_MODE, x, y)) {
        wifiKeyboardMode = (wifiKeyboardMode + 1) % 3;
        drawWifiEditor();
      } else if (hit(B_WIFI_SPACE, x, y)) addWifiCharacter(' ');
      else if (hit(B_WIFI_DELETE, x, y)) {
        deleteWifiCharacter();
        return true;
      } else if (hit(B_WIFI_SAVE, x, y)) {
        if (wifiEditAp) {
          // Point d'acces : relance avec le nouveau nom (clients a reconnecter).
          wifiSaveError = Net::saveApCredentials(wifiEditSsid, wifiEditPassword);
          if (wifiSaveError) drawWifiEditor();
          else go(S_WIFI);
        } else if (!WifiConfig::save(wifiEditSsid, wifiEditPassword)) {
          wifiSaveError = "Reseau : 1-32 car. ; mot de passe : vide ou 8-63.";
          drawWifiEditor();
        } else {
          wifiSaveError = nullptr;
          WifiConfig::connect();
          go(S_WIFI);
        }
      } else if (wifiKeyboardTouch(x, y)) {
        return false;
      }
      break;
    case S_CYCLE:
      if (hit(B_CPROF, x, y)) openFrom(S_PROFILES, S_CYCLE);
      else if (hit(B_CPHASE, x, y)) { S.phaseAuto = !S.phaseAuto; settingsSave(); refreshCycle(); }
      else if (hit(B_CSTART, x, y)) {
        if ((int32_t)(confirmUntil - millis()) > 0) {
          confirmUntil = 0;
          if (S.startEpoch) { S.startEpoch = 0; settingsSave(); }  // arret de l'incubation
          else startCycle();
        } else confirmUntil = millis() + 5000;
        refreshCycle();
      } else if (hit(B_BACK, x, y)) go(backTo == S_DASH ? S_DASH : S_MENU);
      break;
    case S_PROFILES:
      if (x < 156 && y >= PROF_Y0 && y < PROF_Y0 + profRows() * PROF_PITCH) {
        profSel = (uint8_t)((y - PROF_Y0) / PROF_PITCH);
        drawProfileList();
        refreshProfiles();
      } else if (hit(B_PCHOOSE, x, y)) {
        if (profSel < Profiles::count()) Profiles::select(profSel);
        if (S.startEpoch) { S.turnIntervalH = Profiles::active.turnH; settingsSave(); }
        drawProfileList();
        refreshProfiles();
      } else if (hit(B_PEDIT, x, y)) {
        if (profSel < Profiles::count()) Profiles::select(profSel);  // modifier part du profil touche
        go(S_PROF_EDIT);
      } else if (hit(B_PBACK, x, y)) go(backTo == S_CYCLE ? S_CYCLE : S_MENU);
      break;
    case S_PROF_EDIT:
      if (rowTouch(x, y)) return true;
      if (hit(B_BACK, x, y)) go(S_PROFILES);
      break;
    case S_ALARM:
      if (hit(B_ACK, x, y)) Alarms::ack();
      else if (hit(B_ABACK, x, y)) go(S_DASH);
      break;
    case S_INFO:
      if (factoryStarted) break;
      if (hit(B_RECAL, x, y)) { runCal(); go(S_INFO); }
      else if (hit(B_REBOOT, x, y)) {
        if ((int32_t)(rebootConfirmUntil - millis()) > 0) {
          rebootConfirmUntil = 0;
          resetScreen(C_BG);
          putT("Redemarrage...", 160, 120, F_MED, C_INK, MC_DATUM);
          Net::scheduleRestart(800);
        } else {
          rebootConfirmUntil = millis() + 5000;
          refreshInfo();
        }
      }
      else if (hit(B_FACTORY, x, y)) {
        if ((int32_t)(confirmUntil - millis()) > 0) {
          confirmUntil = 0;
          factoryStarted = true;
          resetScreen(C_BG);
          putT("Remise a l'etat d'usine", 160, 100, F_MED, C_INK, MC_DATUM);
          putT("Redemarrage en couveuse neuve...", 160, 136, F_BODY, C_SOFT, MC_DATUM);
          Net::scheduleFactoryReset(1500);
        } else {
          confirmUntil = millis() + 5000;
          refreshInfo();
        }
      } else if (hit(B_BACK, x, y)) go(S_MENU);
      break;
    default: break;
  }
  return false;
}

// Appui : action puis anneau de retour visuel sur l'element touche (s'il est
// toujours a l'ecran) ; il disparait au relachement.
static bool press(int x, int y) {
  lastHitValid = false;
  const uint32_t gen = drawGen;
  const bool rep = onTouch(x, y);
  if (lastHitValid && gen == drawGen) {
    if (const Drawn* d = findDrawn(lastHit.x, lastHit.y)) {
      ring(*d, true);
      flashOn = true;
      flashX = lastHit.x;
      flashY = lastHit.y;
      flashGen = drawGen;
    }
  }
  return rep;
}
static void release() {
  if (!flashOn) return;
  flashOn = false;
  if (flashGen != drawGen) return;
  if (const Drawn* d = findDrawn(flashX, flashY)) ring(*d, false);
}

// Port USB : 'c' relance la calibration tactile.
static void serialTools() {
  if (Serial.available() && Serial.read() == 'c') { runCal(); go(S_DASH); }
}

void begin() {
  if (PIN_TFT_BL >= 0) { pinMode(PIN_TFT_BL, OUTPUT); digitalWrite(PIN_TFT_BL, HIGH); }
  tft.init();
  tft.setRotation(UI_ROTATION);
  if (loadCal()) {
    tft.setTouch(cal);
  } else {
    calMissing = true;
    Serial.println("Calibration tactile absente : touchez l'ecran n'importe ou pour la lancer "
                   "(ou envoyez 'c' au moniteur serie).");
  }
  lastActivity = millis();
  go(S_DASH);
}

void update() {
  uint32_t now = millis();

  serialTools();

  if (now - lastPoll >= 20) {
    lastPoll = now;
    uint16_t x, y;
    bool t = tft.getTouch(&x, &y, TOUCH_Z_MIN);
    static uint32_t lastDbg = 0;
    if (!t && now - lastDbg > 300) {
      uint16_t z = tft.getTouchRawZ();
      if (z > 100) { lastDbg = now; Serial.printf("Tactile Z=%u (seuil %u)\n", z, (unsigned)TOUCH_Z_MIN); }
    }
    if (t && !wasT && calMissing) {
      // Ecran jamais calibre : cet appui lance la calibration, il n'actionne rien.
      lastActivity = now;
      runCal();
      go(S_DASH);
      wasT = false;
      return;
    }
    if (t && !wasT) {
      lastActivity = now;
      Serial.printf("Appui x=%u y=%u\n", x, y);
      if (scr == S_SLEEP) go(S_DASH);
      else { tx = x; ty = y; pressMs = repMs = now; repeatable = press(x, y); }
    } else if (t && wasT && repeatable && scr != S_SLEEP) {
      lastActivity = now;
      if (now - pressMs > 500 && now - repMs >= 150) { repMs = now; onTouch(tx, ty); }
    } else if (!t && wasT) {
      if (dirty) { settingsSave(); dirty = false; }
      repeatable = false;
      release();
    }
    wasT = t;
  }

  if (Alarms::anyUnacked() && scr == S_SLEEP) { lastActivity = now; go(S_DASH); }

  if (scr != S_SLEEP && now - lastActivity > SLEEP_MS && !Alarms::anyUnacked()) go(S_SLEEP);

  if (now - lastTick >= 250) { lastTick = now; refresh(); }
}

}
