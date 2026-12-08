/*
 * A planted fault for the add-time checks (1.1007): the signal fixture with MX_CEILING (addcheck-mix.c says what it breaks).
 */
#define FIXTURE_ID "org.cyber.est.addcheck-mix-ceiling"
#define FIXTURE_NAME "Add Check Mix (ceiling)"
#define MX_CEILING
#include "addcheck-mix.c"
