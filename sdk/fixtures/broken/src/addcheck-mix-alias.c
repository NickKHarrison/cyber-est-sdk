/*
 * A planted fault for the add-time checks (1.1007): the signal fixture with MX_ALIAS (addcheck-mix.c says what it breaks).
 */
#define FIXTURE_ID "org.cyber.est.addcheck-mix-alias"
#define FIXTURE_NAME "Add Check Mix (aliasing)"
#define MX_ALIAS
#include "addcheck-mix.c"
